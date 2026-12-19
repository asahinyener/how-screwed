import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIO_META, SCENARIOS, PERIODS, manifest } from './grid.js';
import { randomCity, poolStats, searchPlaces } from './geo.js';
import { researchAndSynthesize, reportFor, STEP_DEFS } from './research.js';
import { renderMapPng, renderMapFlatPng, MAP_CORNERS } from './mapRaster.js';
import { crossBorderMapData } from './crossborder.js';
import { getSymptomsPayload } from './symptoms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/meta', (_req, res) => {
  res.json({
    scenarios: SCENARIOS.map((key) => ({ key, ...SCENARIO_META[key], warming2100: { ssp126: '~1.8°C', ssp245: '~2.7°C', ssp370: '~3.6°C', ssp585: '~4.4°C' }[key] })),
    periods: PERIODS,
    steps: STEP_DEFS,
    pool: poolStats(),
    dataVersion: '2026-12',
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
      observed: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis) recent observed daily max temperature',
      symptoms: 'Baked 0.5° symptom-threshold timeline from CCKP CMIP6 medians, Extreme Weather Index archive and Groundswell internal-migration grid',
    },
  });
});

app.get('/api/random', (req, res) => {
  const c = randomCity(req.query.exclude ? String(req.query.exclude) : undefined);
  res.json(c);
});

app.get('/api/search', async (req, res) => {
  try {
    const results = await searchPlaces(String(req.query.q || ''));
    res.json({ results });
  } catch (e) {
    res.status(500).json({ error: 'search_failed', message: e.message });
  }
});

function cleanParams(q) {
  return {
    lat: Number(q.lat),
    lon: Number(q.lon),
    name: q.name ? String(q.name).slice(0, 120) : '',
    year: Math.max(2025, Math.min(2100, Math.round(Number(q.year) || 2060))),
    scenario: SCENARIOS.includes(String(q.scenario)) ? String(q.scenario) : 'ssp370',
  };
}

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

app.get('/api/map.png', (req, res) => {
  try {
    const scenario = String(req.query.scenario || 'ssp370');
    const year = Number(req.query.year || 2060);
    const mode = String(req.query.mode || 'land');
    const buf = renderMapPng({ scenario, year, mode });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.send(buf);
  } catch (e) {
    console.error('map png error', e);
    res.status(500).json({ error: 'map_failed', message: e.message });
  }
});

app.get('/api/map-flat.png', (req, res) => {
  try {
    const buf = renderMapFlatPng({
      scenario: String(req.query.scenario || 'ssp370'),
      year: Number(req.query.year || 2060),
      mode: String(req.query.mode || 'land'),
    });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.send(buf);
  } catch (e) {
    console.error('flat map png error', e);
    res.status(500).json({ error: 'map_failed', message: e.message });
  }
});

app.get('/api/map-corners', (_req, res) => res.json({ corners: MAP_CORNERS }));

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

// Static frontend (production build)
const DIST = path.join(ROOT, 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '1h', index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`HOW COOKED server listening on http://0.0.0.0:${PORT}`);
  console.log('pool', poolStats());
  console.log('grid vars', Object.keys(manifest.vars).length);
});
