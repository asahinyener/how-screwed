import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractLocation, SCENARIO_META } from './grid.js';
import { locate, elevationAt } from './geo.js';
import { fetchAqueduct } from './aqueduct.js';
import { fetchRiver } from './river.js';
import { synthesizeReport, slrAt } from './synthesize.js';
import { migrationStepDetail } from './migration.js';
import { extremeStepDetail } from './extreme.js';
import { fetchObservedHeat, observedStepDetail } from './observed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, 'cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });
const memory = new Map();
const TTL_MS = 30 * 24 * 3600 * 1000;

export const STEP_DEFS = [
  { id: 'locate', title: 'Pinpoint the place' },
  { id: 'climate', title: 'Pull local CMIP6 projections' },
  { id: 'observed', title: 'Reality-check recent observed heat' },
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
  if (mem && Date.now() - mem._cachedAt < TTL_MS) return mem;
  try {
    const fp = cachePath(lat, lon);
    if (fs.existsSync(fp)) {
      const stat = fs.statSync(fp);
      if (Date.now() - stat.mtimeMs < TTL_MS) {
        const b = JSON.parse(fs.readFileSync(fp, 'utf8'));
        b._cachedAt = stat.mtimeMs;
        b._fromDisk = true;
        memory.set(key, b);
        return b;
      }
    }
  } catch {
    /* ignore broken cache */
  }
  return null;
}
function writeCache(lat, lon, bundle) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  bundle._cachedAt = Date.now();
  memory.set(key, bundle);
  try {
    fs.writeFileSync(cachePath(lat, lon), JSON.stringify(bundle));
  } catch (e) {
    console.warn('cache write failed', e.message);
  }
  if (memory.size > 500) memory.delete(memory.keys().next().value);
}

function climateStepDetail(climate) {
  const meta = climate.meta;
  const fb = meta?.fallbackToLand
    ? ` · nearest land cell sampled (${meta.fallbackDeg} km; the nearest 0.5° cell was water, common for coastal cities)`
    : '';
  return `Sampled 13 indicators × 4 emissions futures × 4 time windows (median + 10th/90th percentile where available) from the 0.25° CMIP6 multi-model grid — cell ${meta.row}:${meta.col} on the 0.5° lattice (${meta.sampledLat}°, ${meta.sampledLon}°)${fb}.`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Run (or reuse) the full research bundle for a coordinate.
 * onEvent receives: {type:'step', id, title, status:'running'|'done'|'warn', detail, ms, cached}
 * Returns { bundle, cached }.
 */
export async function getBundle({ lat, lon, name, year, scenario, onEvent = () => {}, replay = true } = {}) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
    throw new ResearchError('BAD_COORDS', 'Those coordinates do not look right.');
  }
  const titleOf = (id) => STEP_DEFS.find((s) => s.id === id)?.title || id;
  const cached = readCache(la, lo);
  if (cached) {
    // Don't pin partial lookups (transient Aqueduct/GloFAS failures) for the full TTL.
    const partial = cached.aqueduct?.ok === false || cached.river?.ok === false;
    if (!partial || Date.now() - cached._cachedAt < 60 * 60 * 1000) {
      if (name) cached.geo.name = String(name).trim();
      let dirty = false;
      // Bundles cached before hd30 or before nearest-land coastal sampling existed: refresh climate.
      if (!cached.climate?.hd30 || cached.climate?.meta?.sampleVersion !== 2) {
        cached.climate = extractLocation(la, lo);
        dirty = true;
      }
      // Bundles cached before the observed-heat reality check existed: fetch and attach once.
      if (cached.observed === undefined) {
        cached.observed = await fetchObservedHeat(la, lo);
        dirty = true;
      }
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
  }

  const started = Date.now();
  const workflow = [];
  async function step(id, fn) {
    const t0 = Date.now();
    onEvent({ type: 'step', id, title: titleOf(id), status: 'running', detail: '' });
    await sleep(120);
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

  // 1. Locate + elevation
  let geo;
  await step('locate', async () => {
    const loc = locate(la, lo, name);
    if (!loc.isLand) {
      throw new ResearchError('OCEAN', 'That point is ocean. Pick land — or spin for a random city.', { lat: la, lon: lo, nearestPlace: loc.nearestPlace });
    }
    const elev = await elevationAt(la, lo);
    loc.elevationM = elev;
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
    climate = extractLocation(la, lo);
    return { detail: climateStepDetail(climate) };
  });

  // 2b. Recent observed heat (reality check)
  let observed;
  await step('observed', async () => {
    observed = await fetchObservedHeat(la, lo);
    return observedStepDetail(observed);
  });

  // 3. WRI Aqueduct
  let aqueduct;
  await step('water', async () => {
    try {
      aqueduct = await fetchAqueduct(la, lo);
    } catch (e) {
      aqueduct = { ok: false, error: e.message || 'Aqueduct unavailable' };
    }
    if (aqueduct.ok) {
      const b = aqueduct.baseline;
      const stress = b?.bwsRaw !== null && b?.bwsRaw !== undefined ? `${Math.round(b.bwsRaw * 100)}% of renewable supply (${b.bwsLabel})` : 'no baseline value';
      return { detail: `WRI Aqueduct basin ${aqueduct.pfafId}: baseline water stress ${stress} · riverine flood: ${b?.rfrLabel || 'no data'} · coastal flood: ${b?.cfrLabel || 'no data'}` };
    }
    if (String(aqueduct.error || '').includes('No Aqueduct basin')) {
      return { status: 'warn', detail: 'WRI Aqueduct has no basin polygon at this point (common for small islands) — water stress left out of the score.' };
    }
    return { status: 'warn', detail: `WRI Aqueduct lookup unavailable — water stress left out of the score (${aqueduct.error || 'no data'}).` };
  });

  // 4. GloFAS river
  let river;
  await step('river', async () => {
    try {
      river = await fetchRiver(la, lo);
    } catch (e) {
      river = { ok: false, error: e.message || 'Flood API unavailable' };
    }
    if (river.ok) {
      return { detail: `GloFAS v4: ${river.years} complete years (${river.recordStart}–${river.recordEnd}) at nearest river cell ${river.distanceKm.toFixed(1)} km away · record peak ${Math.round(river.recordMax).toLocaleString('en-US')} m³/s in ${river.recordYear} · 10-yr estimate ${river.est10yr === null ? 'n/a' : Math.round(river.est10yr).toLocaleString('en-US') + ' m³/s'}` };
    }
    if (String(river.error || '').includes('Too few complete years')) {
      return { status: 'warn', detail: 'GloFAS returned too few complete years at the nearest river cell to model flood peaks — river signal left out; rainfall extremes and WRI basin risk still used.' };
    }
    return { status: 'warn', detail: `GloFAS river lookup unavailable — flood card uses rainfall extremes and WRI basin risk only (${river.error || 'no data'}).` };
  });

  // 5. Climate migration (Groundswell, local baked data)
  await step('migration', async () => migrationStepDetail({ geo }, Number(year) || 2060, scenario || 'ssp370'));

  // 6. Coast + sea level
  await step('coast', async () => {
    const slr = slrAt('ssp370', 2100);
    const slrT = slrAt('ssp370', 2050);
    const elev = geo.elevationM;
    const dist = geo.coastDistKm;
    const near = dist !== null && dist !== undefined && dist <= 50 && (elev === null || elev <= 50);
    if (near) {
      return { detail: `Low coastal point: ${elev === null ? 'elevation n/a' : Math.round(elev) + ' m'} elevation, ${dist.toFixed(1)} km from coast. IPCC AR6 global sea level: +${slrT.median.toFixed(2)} m by 2050 and +${slr.median.toFixed(2)} m by 2100 (SSP3-7.0, likely ${slr.low.toFixed(2)}–${slr.high.toFixed(2)} m). Coastal exposure included.` };
    }
    return { detail: `Not in the low-lying coastal band (${dist === null ? 'coast distance n/a' : dist.toFixed(1) + ' km inland'}, ${elev === null ? 'elevation n/a' : Math.round(elev) + ' m'} elevation). Coastal exposure excluded; IPCC AR6 sea level (+${slr.median.toFixed(2)} m by 2100, SSP3-7.0) kept for context.` };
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
    detail: `Recomputed for ${year} under ${SCENARIO_META[scenario]?.code || scenario}; refreshed 10 axis agents on the country × axis matrix (${report.axisMatrix?.coverage?.countryAxes ?? 0}/${report.axisMatrix?.coverage?.totalAxes ?? 10} country-specific); compared all four emissions futures.`,
    ms: 1, cached: true,
  });
  report.workflow = wf;
  return { report, cached };
}
