import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractLocation, SCENARIO_META } from './grid.js';
import { locate, elevationAt, haversineKm } from './geo.js';
import { lowlandAround, lowlandIsOld } from './lowland.js';
import { fetchAqueduct } from './aqueduct.js';
import { fetchRiver } from './river.js';
import { synthesizeReport, slrAt } from './synthesize.js';
import { migrationStepDetail } from './migration.js';
import { extremeStepDetail } from './extreme.js';
import { fetchObservedHeat, observedStepDetail, OBSERVED_SCHEMA_VERSION, isObservedYear } from './observed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Durable cache can live on a mounted volume (e.g. CACHE_DIR=/data/cache on a VM); defaults to server/cache.
export const CACHE_DIR = process.env.CACHE_DIR ? path.resolve(process.env.CACHE_DIR) : path.join(__dirname, 'cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });
const memory = new Map();
const MAX_MEMORY = 100; // ~100 KB each; the rest is read back from disk in about a millisecond
const MAX_FILES = Number(process.env.CACHE_MAX_FILES || 20000); // ~35 KB each, so ~700 MB
const OBSERVED_TTL_MS = 30 * 24 * 3600 * 1000;

/** Keep the disk cache bounded: when it is over the limit, drop the least recently written tenth. */
async function pruneDisk() {
  try {
    const names = (await fs.promises.readdir(CACHE_DIR)).filter((n) => /^(bundle|lowland)_.*\.json$/.test(n));
    if (names.length <= MAX_FILES) return;
    const files = [];
    for (const n of names) files.push([n, (await fs.promises.stat(path.join(CACHE_DIR, n))).mtimeMs]);
    files.sort((a, b) => a[1] - b[1]);
    for (const [n] of files.slice(0, names.length - Math.floor(MAX_FILES * 0.9))) await fs.promises.unlink(path.join(CACHE_DIR, n));
  } catch (e) { console.warn('cache pruning failed', e.message); }
}
pruneDisk();
setInterval(pruneDisk, 3600e3).unref();

export const STEP_DEFS = [
  { id: 'locate', title: 'Pinpoint the place' },
  { id: 'climate', title: 'Pull local CMIP6 projections' },
  { id: 'observed', title: 'Reality-check observed 2020–2026 history' },
  { id: 'water', title: 'Check the water basin' },
  { id: 'river', title: 'Read the river record' },
  { id: 'migration', title: 'Check climate migration (Groundswell)' },
  { id: 'coast', title: 'Check sea level & coastal exposure' },
  { id: 'extreme', title: 'Check extreme weather & tipping points' },
  { id: 'verdict', title: 'Weigh the evidence' },
];

export class ResearchError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.extra = extra;
  }
}

function cachePath(lat, lon) {
  return path.join(CACHE_DIR, `bundle_${Number(lat).toFixed(3)}_${Number(lon).toFixed(3)}.json`);
}
function readCache(lat, lon) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  const mem = memory.get(key);
  if (mem) return mem;
  try {
    const b = JSON.parse(fs.readFileSync(cachePath(lat, lon), 'utf8'));
    remember(key, b);
    return b;
  } catch {
    return null; // not cached, or a broken file
  }
}
function remember(key, bundle) {
  if (memory.size >= MAX_MEMORY) memory.delete(memory.keys().next().value);
  memory.set(key, bundle);
}

// Weather records sit on a 9–25 km grid, so a saved record close by, at a similar height, is as good as a new request.
// File names carry the coordinates: the index needs no file to be opened.
const saved = new Map();
try { for (const n of fs.readdirSync(CACHE_DIR)) { const m = /^bundle_(-?[\d.]+)_(-?[\d.]+)\.json$/.exec(n); if (m) saved.set(`${m[1]},${m[2]}`, [Number(m[1]), Number(m[2])]); } } catch { /* empty cache */ }
/** Nearest saved weather record within maxKm and maxM of height, or null. Borrowed records are never lent on. */
async function nearbyObserved(lat, lon, elevation, maxKm, maxM) {
  const near = [];
  for (const [la, lo] of saved.values()) {
    if (Math.abs(la - lat) * 111 > maxKm) continue;
    const km = haversineKm(lat, lon, la, lo);
    if (km <= maxKm && km > 0) near.push([km, la, lo]);
  }
  if (!near.length) return null;
  const height = await elevation;
  if (height === null || height === undefined) return null;
  for (const [km, la, lo] of near.sort((a, b) => a[0] - b[0]).slice(0, 8)) {
    let b;
    try { b = memory.get(`${la.toFixed(3)},${lo.toFixed(3)}`) || JSON.parse(await fs.promises.readFile(cachePath(la, lo), 'utf8')); } catch { continue; }
    const o = b.observed;
    if (o?.ok && !o.borrowed && Number.isFinite(b.geo?.elevationM) && Math.abs(b.geo.elevationM - height) <= maxM) return { ...o, basic: true, borrowed: { km: Math.round(km * 10) / 10, lat: la, lon: lo } };
  }
  return null;
}
/**
 * Observed weather for a place. Without it, day counts fall back to the raw climate models, which can be ten times too
 * low (Cairo: 2 days above 40°C a year instead of about 30). So a refused request borrows the closest similar record until it can be repeated.
 */
async function observedFor(lat, lon, elevation, full) {
  const close = full ? null : await nearbyObserved(lat, lon, elevation, 8, 60);
  if (close) return close;
  const own = await settle(fetchObservedHeat(lat, lon, { full }));
  if (own.ok || full) return own;
  const wide = await nearbyObserved(lat, lon, elevation, 40, 150);
  return wide ? { ...wide, stopgap: true, error: own.error, failedAt: own.failedAt } : own;
}
export const bundleIsCached = (lat, lon) => Boolean(readCache(lat, lon));
function writeCache(lat, lon, bundle) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  remember(key, bundle);
  saved.set(key, [Number(Number(lat).toFixed(3)), Number(Number(lon).toFixed(3))]);
  try {
    fs.writeFileSync(cachePath(lat, lon), JSON.stringify(bundle));
  } catch (e) {
    console.warn('cache write failed', e.message);
  }
}

// Outside lookups fail now and then. Each part is retried on its own, soon after a rate limit and later after other
// errors, and a good answer is never thrown away for a failed one. "No record here" is an answer too: not repeated.
const NO_RECORD = /No Aqueduct basin|Too few complete years|no discharge record/;
const waiting = (part) => Date.now() - (part.failedAt || 0) < (/quota|rate limit/i.test(part.error) ? 90 : 600) * 1000;
const missing = (part) => !part || (part.ok === false && !NO_RECORD.test(part.error) && !waiting(part));
const settle = (p) => p.catch((e) => ({ ok: false, error: e?.message || 'lookup unavailable' })).then((r) => (r.ok === false ? { ...r, failedAt: Date.now() } : r));

/** A place page uses only complete years, which never change; the report also wants the year so far. */
function observedDue(o, full, year) {
  if (!o?.ok) return missing(o);
  if (o.stopgap && !waiting(o)) return true;
  if (!full || Date.now() - (o.triedAt || 0) < 600e3) return false;
  const old = Number(o.schemaVersion || 1) < OBSERVED_SCHEMA_VERSION && isObservedYear(Number(year));
  return Boolean(o.basic) || old || Date.now() - Date.parse(o.fetchedAt) > OBSERVED_TTL_MS;
}

function riverStepDetail(river) {
  if (river.ok) {
    return { status: 'done', detail: `GloFAS v4: ${river.years} complete years (${river.recordStart}–${river.recordEnd}) at nearest river cell ${river.distanceKm.toFixed(1)} km away · record peak ${Math.round(river.recordMax).toLocaleString('en-US')} m³/s in ${river.recordYear} · 10-yr estimate ${river.est10yr === null ? 'n/a' : Math.round(river.est10yr).toLocaleString('en-US') + ' m³/s'}` };
  }
  if (String(river.error || '').includes('Too few complete years')) {
    return { status: 'warn', detail: 'GloFAS returned too few complete years at the nearest river cell to model flood peaks — river signal left out; rainfall extremes and WRI basin risk still used.' };
  }
  return { status: 'warn', detail: `GloFAS river lookup unavailable — flood card uses rainfall extremes and WRI basin risk only (${river.error || 'no data'}).` };
}

function climateStepDetail(climate) {
  const meta = climate.meta;
  let fb = meta?.fallbackToLand
    ? ` · nearest land cell sampled (${meta.fallbackDeg} km; the nearest 0.5° cell was water, common for coastal cities)`
    : '';
  if (meta?.noLandCell && meta?.waterCell) {
    fb += ` · no land cell within the 0.5° search radius (~110 km): the nearest-country ocean cell is used with a small-island/coast caveat${meta.preferredIso3 ? ` (${meta.preferredIso3})` : ''}`;
  }
  if (meta?.noSameCountryLand && !meta.waterCell) {
    fb += ` · kept the nearest-country water/coastal cell rather than silently moving to another country${meta.preferredIso3 ? ` (${meta.preferredIso3})` : ''}`;
  }
  if (meta?.countryMismatch) {
    fb += ` · country-cell mismatch: sampled cell belongs to ${meta.cellCountry || 'another country'} rather than ${meta.preferredIso3 || 'the selected country'}`;
  }
  const heatNote = meta?.climateHighRes
    ? ` Core medians and weather-swing indicators (including ≥30/35/40°C heat days, tropical nights, rain extremes, dry spells and local-relative extremes) are bilinearly sampled from the native 0.25° NEX-GDDP-CMIP6/CCKP grids; p10/p90 model ranges use 0.5° bilinear sampling; map/symptom grids remain 0.5° (lattice cell ${meta.row}:${meta.col}, ${meta.sampledLat}°, ${meta.sampledLon}°).`
    : meta?.heatHighRes
    ? ` Threshold-day heat metrics (≥30/35/40°C) are bilinearly sampled from the native 0.25° NEX-GDDP-CMIP6/CCKP grids; other indicators use the 0.5° lattice cell ${meta.row}:${meta.col} (${meta.sampledLat}°, ${meta.sampledLon}°).`
    : ` Cell ${meta.row}:${meta.col} on the 0.5° lattice (${meta.sampledLat}°, ${meta.sampledLon}°).`;
  return `Sampled 13 indicators × 4 emissions futures × 4 time windows (median + 10th/90th percentile where available) from the 0.25° CMIP6 multi-model ensemble.${heatNote}${fb}`;
}


function cleanAqueductNum(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return null;
  const n = Number(v);
  if (n === 9999 || n === -9999 || Math.abs(n) >= 1000) return null;
  return n;
}
function waterStepDetail(aqueduct) {
  if (!aqueduct?.ok) {
    if (String(aqueduct?.error || '').includes('No Aqueduct basin')) {
      return { status: 'warn', detail: 'WRI Aqueduct has no basin polygon at this point (common for small islands) — water stress left out of the score.' };
    }
    return { status: 'warn', detail: `WRI Aqueduct lookup unavailable — water stress left out of the score (${aqueduct?.error || 'no data'}).` };
  }
  const b = aqueduct.baseline;
  const bws = cleanAqueductNum(b?.bwsRaw);
  const stress = bws !== null ? `${Math.round(bws * 100)}% of renewable supply (${b?.bwsLabel || b?.bwsLabel === '' ? '' : ''}${b?.bwsLabel || 'rating'})` : 'no valid baseline value (source sentinel/missing rejected)';
  const rfr = b?.rfrLabel || 'no data';
  const cfr = b?.cfrLabel || 'no data';
  return { status: 'done', detail: `WRI Aqueduct basin ${aqueduct.pfafId}: baseline water stress ${stress} · riverine flood: ${rfr} · coastal flood: ${cfr}` };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Run (or reuse) the full research bundle for a coordinate.
 * onEvent receives: {type:'step', id, title, status:'running'|'done'|'warn', detail, ms, cached}
 * Returns { bundle, cached }.
 */
const inFlight = new Map();
export async function getBundle(opts = {}) {
  // One shared lookup per place: when a shared link takes off, hundreds of simultaneous first visits
  // must not each query the public climate APIs. Streaming callers with live events run on their own.
  const key = `${Number(opts.lat).toFixed(3)},${Number(opts.lon).toFixed(3)}`;
  if (opts.onEvent) return withShore(await loadBundle(opts));
  if (opts.live === false && bundleIsCached(opts.lat, opts.lon)) return withShore({ bundle: readCache(opts.lat, opts.lon), cached: true });
  // A report also needs the river record and this year's weather; a place page (full: false) does not wait for them.
  const full = opts.full !== false, id = full ? `${key}|full` : key;
  if (inFlight.has(id)) return inFlight.get(id);
  const other = inFlight.get(full ? key : `${key}|full`);
  // Whichever kind is already loading a new place does the shared part; the second one builds on it.
  const job = (other && !bundleIsCached(opts.lat, opts.lon) ? other.catch(() => {}) : Promise.resolve())
    .then(() => loadBundle(opts)).then(withShore).finally(() => inFlight.delete(id));
  inFlight.set(id, job);
  return job;
}

/** Coastal places also carry how much nearby land the sea can reach (cached for good: terrain does not change). */
async function withShore(res) {
  const g = res.bundle.geo;
  if ((!res.bundle.lowland || lowlandIsOld(res.bundle.lowland, g.lat, g.lon)) && g.coastDistKm !== null && g.coastDistKm !== undefined && g.coastDistKm <= 50) res.bundle.lowland = await lowlandAround(g.lat, g.lon);
  return res;
}

async function loadBundle({ lat, lon, name, year, scenario, onEvent = () => {}, replay = true, full = true } = {}) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
    throw new ResearchError('BAD_COORDS', 'Those coordinates do not look right.');
  }
  const titleOf = (id) => STEP_DEFS.find((s) => s.id === id)?.title || id;
  let cached = readCache(la, lo);
  if (cached) {
    if (name) cached.geo.name = String(name).trim();
    let dirty = false;
    // Refresh geography cached before accurate coast distances, 10m borders, lake detection and
    // country-aware sampling existed.
    if (!cached.geo || cached.geo._geoVersion !== 2) {
      const oldGeo = cached.geo || {};
      const loc = locate(la, lo, oldGeo.name || name);
      loc.elevationM = oldGeo.elevationM ?? null;
      loc.elevationTriedAt = oldGeo.elevationTriedAt;
      cached.geo = loc;
      dirty = true;
    }
    // Bundles cached before hd30, coastal nearest-land sampling or the heat-index/percentile
    // correction existed: refresh climate.
    if (!cached.climate?.hd30 || cached.climate?.meta?.sampleVersion !== 6) {
      cached.climate = extractLocation(la, lo, { iso3: cached.geo?.iso3 || null });
      dirty = true;
    }
    // Fill in or refresh only the parts that need it, side by side.
    const needObserved = observedDue(cached.observed, full, year), needWater = missing(cached.aqueduct), needRiver = full && missing(cached.river);
    const needElevation = cached.geo.elevationM === null && Date.now() - (cached.geo.elevationTriedAt || 0) > 90e3;
    if (needObserved || needWater || needRiver || needElevation) {
      const height = needElevation ? elevationAt(la, lo) : Promise.resolve(cached.geo.elevationM);
      const [observed, aqueduct, river, elevation] = await Promise.all([
        needObserved && observedFor(la, lo, height, full), needWater && settle(fetchAqueduct(la, lo)),
        needRiver && settle(fetchRiver(la, lo)), needElevation && height,
      ]);
      cached = { ...cached }; // scores are remembered per object, so new data needs a new one
      if (observed) { if (observed.ok || !cached.observed?.ok) cached.observed = observed; else cached.observed.triedAt = Date.now(); }
      if (aqueduct) cached.aqueduct = aqueduct;
      if (river) cached.river = river;
      if (needElevation) Object.assign(cached.geo, { elevationM: elevation, elevationTriedAt: Date.now() });
      dirty = true;
    }
    const observedRefreshed = needObserved;
    let wf = (cached.workflow || []).filter((s) => s.id !== 'verdict');
    // Keep climate detail aligned with the 13-indicator sample and nearest-land note.
    const newClimateDetail = climateStepDetail(cached.climate);
    const oldClimateDetail = wf.find((s) => s.id === 'climate')?.detail;
    if (oldClimateDetail && oldClimateDetail !== newClimateDetail) dirty = true;
    wf = wf.map((s) => s.id === 'climate' ? { ...s, detail: newClimateDetail } : s);
    // Bundles cached before the migration feature existed: replay/inject the new step.
    if (!wf.some((s) => s.id === 'migration')) {
      const md = migrationStepDetail(cached, Number(year) || 2060, scenario || 'ssp370');
      const migStep = { id: 'migration', title: titleOf('migration'), status: md.status, detail: md.detail, ms: 1, cached: true };
      const coastIdx = wf.findIndex((s) => s.id === 'coast');
      if (coastIdx >= 0) wf = [...wf.slice(0, coastIdx), migStep, ...wf.slice(coastIdx)];
      else wf = [...wf, migStep];
      cached.workflow = wf;
      dirty = true;
    }
    if (!wf.some((s) => s.id === 'observed')) {
      const od = observedStepDetail(cached.observed);
      const obsStep = { id: 'observed', title: titleOf('observed'), status: od.status, detail: od.detail, ms: 1, cached: true };
      const climateIdx = wf.findIndex((s) => s.id === 'climate');
      if (climateIdx >= 0) wf = [...wf.slice(0, climateIdx + 1), obsStep, ...wf.slice(climateIdx + 1)];
      else wf = [obsStep, ...wf];
      cached.workflow = wf;
      dirty = true;
    } else if (observedRefreshed) {
      const od = observedStepDetail(cached.observed);
      wf = wf.map((s) => s.id === 'observed' ? { ...s, title: titleOf('observed'), status: od.status, detail: od.detail } : s);
      cached.workflow = wf;
      dirty = true;
    }
    if (wf.some((s) => s.id === 'observed' && s.title !== titleOf('observed'))) {
      wf = wf.map((s) => s.id === 'observed' ? { ...s, title: titleOf('observed') } : s);
      dirty = true;
    }
    if (!wf.some((s) => s.id === 'extreme')) {
      const ed = extremeStepDetail(cached, Number(year) || 2060, scenario || 'ssp370');
      const extStep = { id: 'extreme', title: titleOf('extreme'), status: ed.status, detail: ed.detail, ms: 1, cached: true };
      const coastIdx = wf.findIndex((s) => s.id === 'coast');
      const insertAt = coastIdx >= 0 ? coastIdx + 1 : wf.length;
      wf = [...wf.slice(0, insertAt), extStep, ...wf.slice(insertAt)];
      cached.workflow = wf;
      dirty = true;
    }
    if (cached.river && !wf.some((s) => s.id === 'river')) {
      const at = wf.findIndex((s) => s.id === 'water') + 1;
      wf = [...wf.slice(0, at), { id: 'river', title: titleOf('river'), ...riverStepDetail(cached.river), ms: 1, cached: true }, ...wf.slice(at)];
    }
    for (const [id, d] of [['water', waterStepDetail(cached.aqueduct)], ['river', cached.river && riverStepDetail(cached.river)]]) {
      const old = wf.find((s) => s.id === id);
      if (d && old && (old.detail !== d.detail || old.status !== d.status)) {
        wf = wf.map((s) => (s.id === id ? { ...s, ...d } : s));
        dirty = true;
      }
    }
    if (dirty) {
      cached.workflow = wf;
      writeCache(la, lo, cached);
    }
    if (replay) {
      for (const s of wf) {
        onEvent({ type: 'step', id: s.id, title: titleOf(s.id), status: 'running', detail: '', cached: true });
        await sleep(45);
        onEvent({ type: 'step', id: s.id, title: titleOf(s.id), status: s.status, detail: s.detail, ms: s.ms, cached: true });
      }
    }
    return { bundle: cached, cached: true };
  }

  const started = Date.now();
  const workflow = [];
  async function step(id, fn) {
    const t0 = Date.now();
    onEvent({ type: 'step', id, title: titleOf(id), status: 'running', detail: '' });
    let res;
    try {
      res = await fn();
    } catch (e) {
      if (e instanceof ResearchError) throw e;
      res = { status: 'warn', detail: `Lookup problem: ${e.message || e}` };
    }
    const ms = Date.now() - t0;
    const status = res.status || 'done';
    onEvent({ type: 'step', id, title: titleOf(id), status, detail: res.detail, ms });
    workflow.push({ id, title: titleOf(id), status, detail: res.detail, ms });
    return res;
  }

  // 1. Locate + elevation. The four public APIs are independent, so all start together once the point is
  // known to be land; the steps below just report them in order.
  let geo;
  let pElev, pObserved, pAqueduct, pRiver;
  await step('locate', async () => {
    const loc = locate(la, lo, name);
    if (!loc.isLand) {
      throw new ResearchError('OCEAN', loc.waterType === 'lake' ? 'That point is an inland lake, not land. Pick land — or spin for a random city.' : 'That point is ocean. Pick land — or spin for a random city.', { lat: la, lon: lo, nearestPlace: loc.nearestPlace, waterType: loc.waterType || 'ocean' });
    }
    pElev = elevationAt(la, lo);
    pObserved = observedFor(la, lo, pElev, full);
    pAqueduct = settle(fetchAqueduct(la, lo));
    if (full) pRiver = settle(fetchRiver(la, lo));
    const elev = await pElev;
    loc.elevationM = elev;
    loc.elevationTriedAt = Date.now();
    if (name) loc.name = String(name).trim();
    geo = loc;
    const bits = [loc.country || loc.nearestPlace?.country || 'land'];
    bits.push(elev === null ? 'elevation n/a' : `${Number(elev).toFixed(0)} m elevation`);
    bits.push(loc.coastDistKm === null || loc.coastDistKm === undefined ? 'coast distance n/a' : `${Number(loc.coastDistKm).toFixed(1)} km from coast`);
    return { detail: `Resolved to ${loc.name}, ${loc.country || '—'} · ${bits.slice(1).join(' · ')}` };
  });

  // 2. Climate grids
  let climate;
  await step('climate', async () => {
    climate = extractLocation(la, lo, { iso3: geo?.iso3 || null });
    return { detail: climateStepDetail(climate) };
  });

  // 2b. Recent observed heat (reality check)
  let observed;
  await step('observed', async () => {
    observed = await pObserved;
    return observedStepDetail(observed);
  });

  // 3. WRI Aqueduct
  let aqueduct;
  await step('water', async () => {
    aqueduct = await pAqueduct;
    return waterStepDetail(aqueduct);
  });

  // 4. GloFAS river
  let river;
  if (full) await step('river', async () => {
    river = await pRiver;
    return riverStepDetail(river);
  });

  // 5. Climate migration (Groundswell, local baked data)
  await step('migration', async () => migrationStepDetail({ geo }, Number(year) || 2060, scenario || 'ssp370'));

  // 6. Coast + sea level
  await step('coast', async () => {
    const sc = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370';
    const slr = slrAt(sc, 2100, la, lo);
    const slrT = slrAt(sc, 2050, la, lo);
    const elev = geo.elevationM;
    const dist = geo.coastDistKm;
    const near = dist !== null && dist !== undefined && dist <= 50 && (elev === null || elev <= 50);
    const code = SCENARIO_META[sc]?.code || sc;
    const slr2150 = slrAt(sc, 2150, la, lo);
    const scope = slr.regional ? `IPCC AR6 regional sea level (1° grid, includes background vertical land motion, cell ${slr.cellLat}, ${slr.cellLon}, ${slr.distanceKm} km from query)` : 'IPCC AR6 global-mean sea level';
    if (near) {
      return { detail: `Low coastal point: ${elev === null ? 'elevation n/a' : Math.round(elev) + ' m'} elevation, ${dist.toFixed(1)} km from coast. ${scope}: +${slrT.median.toFixed(2)} m by 2050 and +${slr.median.toFixed(2)} m by 2100 (${code}, 17–83% range ${slr.low.toFixed(2)}–${slr.high.toFixed(2)} m; p95 +${(slr.p95 ?? slr.high).toFixed(2)} m; +${slr2150.median.toFixed(2)} m by 2150). Coastal exposure included.` };
    }
    return { detail: `Not in the low-lying coastal band (${dist === null ? 'coast distance n/a' : dist.toFixed(1) + ' km inland'}, ${elev === null ? 'elevation n/a' : Math.round(elev) + ' m'} elevation). Coastal exposure excluded; ${scope} (+${slr.median.toFixed(2)} m by 2100, ${code}, p95 +${(slr.p95 ?? slr.high).toFixed(2)} m; +${slr2150.median.toFixed(2)} m by 2150) kept for context.` };
  });

  // 7. Extreme weather & tipping points (CHAZ + wildfire proxy + AMOC watch)
  await step('extreme', async () => extremeStepDetail({ geo, climate }, Number(year) || 2060, scenario || 'ssp370'));

  const bundle = {
    lat: la, lon: lo,
    createdAt: new Date().toISOString(),
    geo,
    climate,
    observed,
    aqueduct,
    river,
    workflow,
  };
  writeCache(la, lo, bundle);
  // also record onEvent for timing (not currently needed)
  void started;
  return { bundle, cached: false };
}

/** Synthesize with a live verdict step event. */
export async function researchAndSynthesize({ lat, lon, name, year, scenario, onEvent = () => {} }) {
  const { bundle } = await getBundle({ lat, lon, name, year, scenario, onEvent });
  const title = STEP_DEFS.find((s) => s.id === 'verdict').title;
  onEvent({ type: 'step', id: 'verdict', title, status: 'running', detail: '' });
  const t0 = Date.now();
  await sleep(140);
  // name may be overridden by search; pass name to report
  const report = synthesizeReport(bundle, { year, scenario, name: name || bundle.geo.name });
  // persist latest workflow with verdict
  const wf = [
    ...(bundle.workflow || []).filter((s) => s.id !== 'verdict'),
    { id: 'verdict', title, status: 'done', detail: `Built ${Math.round(report.score.value)}/100 direct local physical hazard (local only) from ${report.score.breakdown.length} weighted pillars; full-picture How Cooked? band: ${report.cooked.level} (worst of local ${report.cooked.localLevel} and systemic ${report.cooked.systemicLevel}); ran 10 axis agents on a country × axis matrix (${report.axisMatrix?.coverage?.countryAxes ?? 0}/${report.axisMatrix?.coverage?.totalAxes ?? 10} country-specific); added systemic chain risk ${Math.round(report.systemic.score)}/100, human-toll band ${report.humanToll.level}, Extreme Weather Index ${Math.round(report.extreme.index)}/100, Groundswell migration + cross-border corridor proxy, ${report.thresholds.events.length} threshold crossings and an observed-heat reality check; attached ${report.receipts.length} receipts.`, ms: Date.now() - t0 },
  ];
  report.workflow = wf.map(({ id, title, status, detail, ms, cached }) => ({ id, title, status, detail, ms, cached: Boolean(cached) }));
  onEvent({ type: 'step', id: 'verdict', title, status: 'done', detail: report.workflow[report.workflow.length - 1].detail, ms: Date.now() - t0 });
  return report;
}

/** Non-streaming report (used for year/scenario changes on a cached location). */
export async function reportFor({ lat, lon, name, year, scenario }) {
  const { bundle, cached } = await getBundle({ lat, lon, name, year, scenario, replay: false });
  const report = synthesizeReport(bundle, { year, scenario, name: name || bundle.geo.name });
  const wf = (bundle.workflow || []).map((s) => ({ ...s, cached }));
  wf.push({
    id: 'verdict', title: 'Weigh the evidence', status: 'done',
    detail: `Recomputed for ${year} under ${SCENARIO_META[scenario]?.code || scenario}; refreshed the ten impact areas (${report.axisMatrix?.coverage?.countryAxes ?? 0}/${report.axisMatrix?.coverage?.totalAxes ?? 10} country-specific); compared all four emissions futures.`,
    ms: 1, cached: true,
  });
  report.workflow = wf;
  return { report, cached };
}
