import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIO_META, SCENARIOS, PERIODS, manifest } from './grid.js';
import { randomCity, placeName, poolStats, searchPlaces } from './geo.js';
import { researchAndSynthesize, reportFor, STEP_DEFS } from './research.js';
import { crossBorderMapData } from './crossborder.js';
import { getSymptomsPayload } from './symptoms.js';
import { localRelativeAtPoint, localRelativeAvailable } from './localRelative.js';
import { populationAtPoint, populationAvailable } from './population.js';
import { lookupFireWeather, fireWeatherAvailable } from './fireWeather.js';
import { locate } from './geo.js';
import { extractLocation } from './grid.js';
import { interpSeries } from './grid.js';
import { wildfireWeather } from './extreme.js';
import { foodSecurityFor } from './foodSecurity.js';
import { lookupCoastalContext } from './coastalContext.js';
import { getHistoricalDisasters, historicalDisastersAvailable, HISTORICAL_META } from './historicalDisasters.js';
import { HISTORY_START, historyEndYear } from './observed.js';
import { placeFor } from './place.js';
import { bundleIsCached } from './research.js';
import { cardPng, injectMeta } from './og.js';
import ideas from './ideas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN ?? 600);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY !== 'false');

// Small, dependency-free public-launch guardrails: basic headers + per-IP API rate limit.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
const rateBuckets = new Map();
function apiRateLimit(req, res, next) {
  const pathName = req.originalUrl.split('?')[0];
  if (!(RATE_LIMIT_PER_MIN > 0) || pathName === '/api/health') return next();
  const now = Date.now();
  const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
  let bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 60_000 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  const remaining = Math.max(0, RATE_LIMIT_PER_MIN - bucket.count);
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_PER_MIN));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
  if (bucket.count > RATE_LIMIT_PER_MIN) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
    return res.status(429).json({ error: 'rate_limited', message: 'Too many requests — please retry shortly.' });
  }
  next();
}
setInterval(() => { const now = Date.now(); for (const [k, v] of rateBuckets) if (now >= v.resetAt) rateBuckets.delete(k); }, 60_000).unref();
app.use('/api', apiRateLimit);
app.use('/og.png', apiRateLimit);
// Live event streams must flush immediately, so they are never compressed.
app.use(compression({ filter: (req, res) => !String(res.getHeader('Content-Type') || '').includes('event-stream') && compression.filter(req, res) }));

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/meta', (_req, res) => {
  res.json({
    scenarios: SCENARIOS.map((key) => ({ key, ...SCENARIO_META[key], warming2100: { ssp126: '~1.8°C', ssp245: '~2.7°C', ssp370: '~3.6°C', ssp585: '~4.4°C' }[key] })),
    periods: PERIODS,
    steps: STEP_DEFS,
    pool: poolStats(),
    dataVersion: '2026-12',
    yearRange: { min: HISTORY_START, max: 2100 },
    history: { start: HISTORY_START, end: historyEndYear() },
    projectionStartYear: 2025,
    sources: {
      cckp: 'World Bank Climate Change Knowledge Portal — CMIP6 downscaled (0.25°), NEX-GDDP-CMIP6',
      aqueduct: 'WRI Aqueduct 4.0',
      slr: 'IPCC AR6 WGI global sea-level projections via NASA Sea Level Change Portal',
      river: 'GloFAS v4 via Open-Meteo Flood API',
      rpc: 'GloFAS v4 via Open-Meteo Flood API',
      elevation: 'Open-Meteo Elevation API (Copernicus DEM 90 m)',
      migration: 'World Bank Groundswell spatial population & migration projections (SEDAC; 1/8°, 2030–2050)',
      crossborder: 'UN DESA International Migrant Stock 2024 bilateral matrix + World Bank Groundswell country totals (corridor-weighted ceiling, not a forecast)',
      extreme: 'CHAZ 0.5° tropical cyclones via CCKP + CMIP6 indicators + IPCC AR6 AMOC assessment (wildfire-weather proxy; low-likelihood/high-impact AMOC watch)',
      observed: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis) observed daily max/min/mean temperature, precipitation and apparent temperature, 2020–present',
      observedHistory: 'Observed 2020–present history compared with CMIP6 same-year and 2050/2100 projections; observed mode scores heat and rain extremes only, excluding unobserved SPEI-12/water/coast pillars',
      symptoms: 'Baked 0.5° symptom-threshold timeline from CCKP CMIP6 medians, Extreme Weather Index archive and Groundswell internal-migration grid',
      slrRegional: 'IPCC AR6 regional sea-level projections (medium-confidence total, 1° grid, CC BY 4.0, DOI 10.5281/zenodo.6382554) with AR6 global-mean fallback',
      localRelative: 'CCKP CMIP6 0.25° local-relative indicators: tx95p, WSDI, r95p, growing season length, frost days (1995–2014 local reference)',
      population: 'CCKP population count — GPWv4 Rev11 historical + Jones & O\'Neill (2020) SSP-consistent projections (DOI 10.7927/m30p-j498)',
      fireWeather: 'NASA NEX-GDDP-FWI MME50 pilot (provisional; experimental backend comparison only; legacy wildfire-weather proxy remains in public EWI)',
      foodSecurity: 'FAOSTAT Suite of Food Security Indicators (FS) — cereal import dependency, food insecurity, undernourishment (national context)',
      coastalExtremes: 'Kirezci et al. global extreme sea levels (DOI 10.26188/25874179.v1) + Oelsmann et al. (2025) vertical land motion (Zenodo 10.19830370)',
      localCloseup: 'Local close-up: Natural Earth 1:10m rivers/coastline, OpenFreeMap/OpenStreetMap landcover, GloFAS/WRI, AR6 regional SLR, Kirezci/Oelsmann, CCKP CMIP6, local-relative indicators and observed 2020–2026 disasters',
      historicalDisasters: 'Observed climate-related disasters 2020–2026 from GDACS (Orange/Red), EFFIS/JRC MODIS burnt areas, NIFC WFPI, NASA EONET/IRWIN and curated official-source heat records (selected events; points approximate; not exhaustive)',
    },
  });
});

app.get('/api/random', (req, res) => {
  const c = randomCity(req.query.exclude ? String(req.query.exclude) : undefined);
  res.json(c);
});

app.get('/api/search', async (req, res) => {
  try {
    const results = await searchPlaces(String(req.query.q || ''), /^[a-z]{2}$/.test(String(req.query.lang)) ? req.query.lang : 'en');
    if (results.length) res.set('Cache-Control', 'public, max-age=3600');
    res.json({ results });
  } catch (e) {
    res.status(500).json({ error: 'search_failed', message: e.message });
  }
});

// One place's name in the reader's language, for the panel and the video.
app.get('/api/name', async (req, res) => {
  const { q, lang } = req.query, lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (!q || !/^[a-z]{2}$/.test(String(lang)) || !Number.isFinite(lat) || !Number.isFinite(lon)) return res.status(400).json({ error: 'bad_request' });
  try { const name = await placeName(String(q).slice(0, 120), lat, lon, String(lang)); res.set('Cache-Control', 'public, max-age=604800').json({ name }); } catch { res.set('Cache-Control', 'no-store').json({ name: null }); }
});

function cleanParams(q) {
  return {
    lat: Number(q.lat),
    lon: Number(q.lon),
    name: q.name ? String(q.name).slice(0, 120) : '',
    year: Math.max(2020, Math.min(2100, Math.round(Number(q.year) || 2060))),
    scenario: SCENARIOS.includes(String(q.scenario)) ? String(q.scenario) : 'ssp370',
  };
}

function sendError(res, e) {
  const status = e.code === 'OCEAN' ? 422 : e.code === 'BAD_COORDS' ? 400 : 500;
  if (status === 500) console.error('place error', e);
  res.set('Cache-Control', 'no-store');
  res.status(status).json({ error: e.code || 'research_failed', message: status === 500 ? 'The lookup failed. Please try again.' : e.message, extra: e.extra || null });
}

// Everything the main screen needs for one place: all years, all four futures. Cacheable by browsers and CDNs.
app.get('/api/place', async (req, res) => {
  const p = cleanParams(req.query);
  if (!req.query.lat || !req.query.lon || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return res.status(400).json({ error: 'BAD_COORDS', message: 'lat and lon are required' });
  try {
    const data = await placeFor(p);
    const partial = Object.values(data.missing).some(Boolean);
    res.set('Cache-Control', partial ? 'public, max-age=60' : 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    res.json(data);
  } catch (e) { sendError(res, e); }
});

app.use('/api/ideas', ideas);

app.get('/og.png', async (req, res) => {
  const p = cleanParams(req.query);
  try {
    const png = cardPng(await placeFor(p), p.scenario, Math.max(2025, p.year));
    res.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    res.type('png').send(png);
  } catch { res.redirect(302, '/og-default.png'); }
});

app.get('/api/report', async (req, res) => {
  const p = cleanParams(req.query);
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return res.status(400).json({ error: 'bad_coords', message: 'lat and lon are required' });
  try {
    const { report, cached } = await reportFor(p);
    res.set('Cache-Control', 'no-store');
    res.json({ report, cached });
  } catch (e) {
    const status = e.code === 'OCEAN' ? 422 : e.code === 'BAD_COORDS' ? 400 : 500;
    res.status(status).json({ error: e.code || 'research_failed', message: e.message || 'Research failed', extra: e.extra || null });
  }
});

app.get('/api/research/stream', async (req, res) => {
  const p = cleanParams(req.query);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (obj) => {
    try {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    } catch {
      /* client disconnected */
    }
  };
  let closed = false;
  req.on('close', () => {
    closed = true;
  });
  try {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      send({ type: 'error', code: 'BAD_COORDS', message: 'lat and lon are required' });
      return res.end();
    }
    const report = await researchAndSynthesize({ ...p, onEvent: (ev) => { if (!closed) send(ev); } });
    if (!closed) send({ type: 'result', report });
  } catch (e) {
    send({ type: 'error', code: e.code || 'research_failed', message: e.message || 'Research failed', extra: e.extra || null });
  }
  res.end();
});

app.get('/api/symptoms', (req, res) => {
  try {
    const raw = String(req.query.scenario || 'ssp370');
    const sc = SCENARIOS.includes(raw) ? raw : 'ssp370';
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(getSymptomsPayload(sc));
  } catch (e) {
    console.error('symptoms error', e);
    res.status(500).json({ error: 'symptoms_failed', message: e.message });
  }
});

app.get('/api/local-relative', (req, res) => {
  try {
    const scenario = SCENARIOS.includes(String(req.query.scenario)) ? String(req.query.scenario) : 'ssp370';
    const year = Math.max(2020, Math.min(2100, Math.round(Number(req.query.year) || 2050)));
    const lat = Number(req.query.lat), lon = Number(req.query.lon);
    if (!localRelativeAvailable()) return res.status(503).json({ error: 'local_relative_unavailable', message: 'Local-relative archive not baked; run scripts/download_local_relative.py && scripts/bake_local_relative.py' });
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      const data = localRelativeAtPoint(lat, lon, scenario, year);
      if (!data) return res.status(404).json({ error: 'no_data', message: 'No local-relative data at this point' });
      return res.json({ scenario, year, ...data });
    }
    // Global summary is baked separately when available
    try {
      const summary = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'local_relative_events.json'), 'utf8'));
      const sc = summary.scenarios?.[scenario];
      return res.json({
        scenario, meta: summary.meta, indicators: summary.indicators,
        byYear: sc?.byYear || null,
        countries: sc?.countries || null,
        note: 'Local-relative indicators complement absolute danger thresholds; query with lat & lon for point values.',
      });
    } catch {
      return res.json({ scenario, available: true, note: 'Point query available with lat & lon; global summary archive not present.' });
    }
  } catch (e) {
    res.status(500).json({ error: 'local_relative_failed', message: e.message });
  }
});

app.get('/api/population', (req, res) => {
  try {
    const scenario = SCENARIOS.includes(String(req.query.scenario)) ? String(req.query.scenario) : 'ssp370';
    const year = Math.max(2020, Math.min(2100, Math.round(Number(req.query.year) || 2050)));
    const lat = Number(req.query.lat), lon = Number(req.query.lon);
    if (!populationAvailable()) return res.status(503).json({ error: 'population_unavailable', message: 'Population archive not baked; run scripts/download_population.py && scripts/bake_population.py' });
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return res.status(400).json({ error: 'bad_coords', message: 'lat and lon are required' });
    const data = populationAtPoint(lat, lon, scenario, year);
    if (!data) return res.status(404).json({ error: 'no_data' });
    res.json({ scenario, year, ...data });
  } catch (e) {
    res.status(500).json({ error: 'population_failed', message: e.message });
  }
});

app.get('/api/coastal-context', (req, res) => {
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return res.status(400).json({ error: 'bad_coords', message: 'lat and lon are required' });
  const scenario = SCENARIOS.includes(String(req.query.scenario)) ? String(req.query.scenario) : 'ssp370';
  const year = Math.max(2020, Math.min(2100, Math.round(Number(req.query.year) || 2050)));
  const data = lookupCoastalContext({ lat, lon, scenario, year, coastalApplicable: true });
  if (!data) return res.status(404).json({ error: 'no_data', message: 'No coastal extreme/VLM point within range' });
  res.json({ scenario, year, ...data });
});

app.get('/api/food-security', (req, res) => {
  const iso = String(req.query.iso3 || '').toLowerCase();
  if (!/^[a-z]{3}$/.test(iso)) return res.status(400).json({ error: 'bad_iso3', message: 'iso3 3-letter code required' });
  const data = foodSecurityFor(iso);
  if (!data) return res.status(404).json({ error: 'no_data', message: 'No FAOSTAT food-security record for this country code' });
  res.json({ iso3: iso.toUpperCase(), ...data });
});

app.get('/api/fire-weather', (req, res) => {
  try {
    if (!fireWeatherAvailable()) return res.status(503).json({ error: 'fire_weather_unavailable', message: 'Fire-weather pilot archive not baked; run scripts/download_fire_weather_pilot.py && scripts/bake_fire_weather_pilot.py' });
    const scenario = SCENARIOS.includes(String(req.query.scenario)) ? String(req.query.scenario) : 'ssp370';
    const year = Math.max(2020, Math.min(2100, Math.round(Number(req.query.year) || 2050)));
    const lat = Number(req.query.lat), lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return res.status(400).json({ error: 'bad_coords', message: 'lat and lon are required' });
    const loc = locate(lat, lon, req.query.name ? String(req.query.name).slice(0, 120) : null);
    const fireWeather = lookupFireWeather({ lat, lon, year, scenario, iso3: loc.iso3 });
    let legacyProxy = null;
    if (loc.isLand) {
      const climate = extractLocation(lat, lon, { iso3: loc.iso3 });
      const v = (name) => interpSeries(climate?.[name]?.median?.[scenario], year) ?? 0;
      const w = wildfireWeather(v('hd35'), v('spei12'), v('cdd'), v('pr'));
      legacyProxy = { score: w.score, ...w, note: 'Legacy transparent heat/SPEI/dry-spell/rainfall proxy used in the public EWI.' };
    }
    res.json({ scenario, year, location: { lat, lon, name: loc.name, country: loc.country, iso3: loc.iso3, isLand: loc.isLand }, fireWeather, legacyProxy });
  } catch (e) {
    res.status(500).json({ error: 'fire_weather_failed', message: e.message });
  }
});

app.get('/api/historical-disasters', (req, res) => {
  try {
    if (!historicalDisastersAvailable()) {
      return res.status(503).json({ error: 'historical_disasters_unavailable', message: 'Run scripts/download_historical_disasters.py && scripts/bake_historical_disasters.py' });
    }
    const from = Math.max(2020, Math.min(2026, Number(req.query.from) || 2020));
    const to = Math.max(from, Math.min(2026, Number(req.query.to) || 2026));
    const types = req.query.type ? String(req.query.type).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) : null;
    const limit = req.query.limit ? Math.max(1, Math.min(5000, Number(req.query.limit) || 2000)) : null;
    const data = getHistoricalDisasters({ from, to, types, limit });
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ meta: HISTORICAL_META, ...data });
  } catch (e) {
    res.status(500).json({ error: 'historical_disasters_failed', message: e.message });
  }
});

app.get('/api/local-closeup', async (req, res) => {
  const p = cleanParams(req.query);
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return res.status(400).json({ error: 'bad_coords', message: 'lat and lon are required' });
  try {
    const { report, cached } = await reportFor(p);
    if (!report.localCloseup) return res.status(404).json({ error: 'no_local_closeup', message: 'No local close-up context for this point' });
    res.json({ scenario: p.scenario, year: p.year, cached, ...report.localCloseup });
  } catch (e) {
    res.status(e.code === 'OCEAN' ? 422 : 500).json({ error: e.code || 'local_closeup_failed', message: e.message || 'Local close-up failed', extra: e.extra || null });
  }
});

app.get('/api/crossborder-map', (req, res) => {
  try {
    const scenario = SCENARIOS.includes(String(req.query.scenario)) ? String(req.query.scenario) : 'ssp370';
    const year = Math.max(2030, Math.min(2050, Number(req.query.year) || 2050));
    const flowLimit = Math.max(10, Math.min(200, Number(req.query.flows) || 100));
    const data = crossBorderMapData({ scenario, year, flowLimit });
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(data);
  } catch (e) {
    console.error('crossborder map error', e);
    res.status(500).json({ error: 'crossborder_map_failed', message: e.message });
  }
});

// Static frontend (production build). Hashed assets and versioned map fields never change, so they are
// cached for a year; the build also writes .br files, which are sent as-is instead of compressing per request.
const DIST = process.env.DIST_DIR ? path.resolve(process.env.DIST_DIR) : path.join(ROOT, 'dist');
if (fs.existsSync(DIST)) {
  const INDEX = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(dir, f.name)) : [path.join(dir, f.name)]));
  const brotli = new Set(walk(DIST).filter((f) => f.endsWith('.br')).map((f) => `/${path.relative(DIST, f).split(path.sep).join('/').slice(0, -3)}`));
  app.use((req, res, next) => {
    if (req.method === 'GET' && brotli.has(req.path)) {
      res.setHeader('Vary', 'Accept-Encoding');
      if (req.acceptsEncodings('br')) {
        res.type(path.extname(req.path));
        res.setHeader('Content-Encoding', 'br');
        req.url = `${req.path}.br`;
      }
    }
    next();
  });
  app.use(express.static(DIST, {
    index: false,
    setHeaders(res, file) {
      const fixed = file.includes(`${path.sep}assets${path.sep}`) || file.endsWith('.fld');
      res.setHeader('Cache-Control', fixed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    },
  }));
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    const origin = process.env.PUBLIC_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    const hasPlace = req.query.lat && req.query.lon;
    let html = null;
    if (hasPlace) {
      const p = cleanParams(req.query);
      const year = Math.max(2025, p.year);
      if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) {
        const query = new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), ...(p.name ? { name: p.name } : {}), year: String(year), scenario: p.scenario }).toString();
        // Only use numbers already on disk here: opening a page must never wait on outside APIs.
        const data = bundleIsCached(p.lat, p.lon) ? await placeFor({ ...p, live: false }).catch(() => null) : null;
        html = injectMeta(INDEX, { origin, query, data, scenario: p.scenario, year, place: p.name });
      }
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(html || injectMeta(INDEX, { origin, query: '' }));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`HOW COOKED server listening on http://0.0.0.0:${PORT}`);
  console.log('pool', poolStats());
  console.log('grid vars', Object.keys(manifest.vars).length);
});
