#!/usr/bin/env node
/**
 * Compare observed 2020–2026 climate-related disasters (open-source compilation) with the
 * forecast screening layers before/after the 20 Dec 2026 additions.
 *
 * Before: absolute heat35/hi39/heat40, drought SPEI-12, flood rx5day +30% & +15 mm, EWI >=40.
 * After: + wildfire-weather proxy >=40, local extreme heat (tx95p >=60 d/yr),
 *        local extreme-rain intensification (r95p >=1.25x & +10 mm).
 *
 * Diagnostic only — historical event locations are approximate and the future projection is not
 * a claim that any specific historical event was caused by climate change. Forecast coverage is
 * evaluated at the event cell and within a 3x3-cell (~75 km) neighbourhood (to absorb coarse-grid
 * and approximate event-point location error) for 2050 and 2100 under SSP5-8.5.
 *
 * Output: validation/historical_validation.json (not in git)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGrid, GRID } from '../server/grid.js';
import { readLocalRelativeGrid } from '../server/localRelative.js';
import { wildfireWeather } from '../server/extreme.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'server', 'data');
const OUT_JSON = path.join(ROOT, 'validation', 'historical_validation.json');
const NLAT = GRID.nlat, NLON = GRID.nlon, N = NLAT * NLON;
const PERIODS = ['2030', '2050', '2070', '2090'];
const SC = 'ssp585';

function loadExtreme() {
  const man = JSON.parse(fs.readFileSync(path.join(DATA, 'extreme_manifest.json'), 'utf8'));
  const buf = fs.readFileSync(path.join(DATA, 'extreme_0p5.bin'));
  const out = {};
  for (const p of PERIODS) {
    const meta = man.slices[`${SC}|${p}`];
    const arr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const q = buf.readInt16LE(meta.offset + i * 2);
      arr[i] = q === -32768 ? NaN : q * meta.scale;
    }
    out[p] = arr;
  }
  return out;
}

const hist = JSON.parse(fs.readFileSync(path.join(DATA, 'historical_disasters.json'), 'utf8'));
const events = hist.events.filter((e) => Number(e.year) >= 2020 && Number(e.year) <= 2026);

const grids = {};
for (const v of ['hd35', 'hi39', 'hd40', 'spei12', 'rx5day', 'cdd', 'pr']) {
  grids[v] = { base: readGrid(v, 'baseline', '', 'median'), fut: {} };
  for (const p of PERIODS) grids[v].fut[p] = readGrid(v, SC, p, 'median');
}
for (const v of ['tx95p', 'r95p']) {
  grids[v] = { base: readLocalRelativeGrid(v, 'baseline', null), fut: {} };
  for (const p of PERIODS) grids[v].fut[p] = readLocalRelativeGrid(v, SC, p, null);
}
grids.extreme = loadExtreme();

function interp(base, fut, i, y) {
  if (y <= 2030) {
    const b = Number.isFinite(base?.[i]) ? base[i] : fut['2030']?.[i];
    if (!Number.isFinite(fut['2030']?.[i])) return NaN;
    return b + (fut['2030'][i] - b) * (Math.max(0, y - 2005) / 25);
  }
  if (y >= 2090) return fut['2090']?.[i] ?? NaN;
  const a = y < 2050 ? '2030' : y < 2070 ? '2050' : '2070';
  const b = String(Number(a) + 20);
  const v0 = fut[a]?.[i], v1 = fut[b]?.[i];
  return Number.isFinite(v0) && Number.isFinite(v1) ? v0 + ((v1 - v0) * (y - Number(a))) / 20 : NaN;
}
function gridAt(name, i, y) {
  if (name === 'extreme') return interp(null, grids.extreme, i, y);
  return interp(grids[name].base, grids[name].fut, i, y);
}
function fireAt(i, y) {
  const hd35 = gridAt('hd35', i, y), spei12 = gridAt('spei12', i, y), cdd = gridAt('cdd', i, y), pr = gridAt('pr', i, y);
  return wildfireWeather(hd35, spei12, cdd, pr).score;
}
function cellOf(lat, lon) {
  const r = Math.max(0, Math.min(NLAT - 1, Math.round((lat - GRID.lat_min) / GRID.res)));
  const c = ((Math.round((lon - GRID.lon_min) / GRID.res) % NLON) + NLON) % NLON;
  return { r, c, i: r * NLON + c };
}
const evalCache = new Map();
function evalCell(i, y) {
  const key = `${i}|${y}`;
  if (evalCache.has(key)) return evalCache.get(key);
  const hd35 = gridAt('hd35', i, y), hd40 = gridAt('hd40', i, y), hi39 = gridAt('hi39', i, y);
  const spei = gridAt('spei12', i, y), rx5 = gridAt('rx5day', i, y), rx5b = grids.rx5day.base[i];
  const ext = gridAt('extreme', i, y), tx95 = gridAt('tx95p', i, y);
  const r95 = gridAt('r95p', i, y), r95b = grids.r95p.base[i];
  const fire = fireAt(i, y);
  const v = {
    hd35, hd40, hi39, spei12: spei, rx5day: rx5, rx5dayBase: rx5b,
    rx5dayRatio: Number.isFinite(rx5b) && rx5b > 0 ? rx5 / rx5b : null,
    rx5dayDelta: Number.isFinite(rx5b) ? rx5 - rx5b : null,
    extreme: ext, tx95p: tx95, r95p: r95, r95pBase: r95b,
    r95pRatio: Number.isFinite(r95b) && r95b > 0 ? r95 / r95b : null,
    r95pDelta: Number.isFinite(r95b) ? r95 - r95b : null,
    wildfireProxy: fire,
  };
  const out = {
    values: v,
    old: {
      heat35: hd35 >= 10 || false,
      hi39: hi39 >= 10 || false,
      heat40: hd40 >= 5 || false,
      drought: spei <= -1.5,
      flood: Number.isFinite(rx5b) && rx5b > 0 && rx5 / rx5b >= 1.3 && rx5 - rx5b >= 15,
      extreme: ext >= 40 || false,
    },
    newOnly: {
      wildfire: fire >= 40,
      local_extreme_heat: tx95 >= 60 || false,
      local_extreme_rain: Number.isFinite(r95b) && r95b > 0 && r95 / r95b >= 1.25 && r95 - r95b >= 10,
    },
  };
  if (evalCache.size > 80000) evalCache.clear();
  evalCache.set(key, out);
  return out;
}

const axes = JSON.parse(fs.readFileSync(path.join(DATA, 'country_axes.json'), 'utf8'));
const regionByIso = {};
for (const c of Object.values(axes.countries || {})) if (c?.iso3 && c?.region) regionByIso[String(c.iso3).toUpperCase()] = c.region;
function regionFor(e) {
  const iso = String(e.iso3 || '').toUpperCase();
  if (iso && regionByIso[iso]) return regionByIso[iso];
  const c = String(e.country || '');
  if (/europe|spain|france|germany|italy|greece|portugal|bulgaria|romania|croatia|austria|belgium|netherlands|poland|sweden|norway|finland|united kingdom|ireland/i.test(c) || (e.lon > -25 && e.lon < 45 && e.lat > 34 && e.lat < 72 && !/turkey|türkiye|syria|iraq|iran|israel|lebanon|jordan/i.test(c))) return 'Europe & Central Asia';
  if (/united states|canada|mexico|alabama|alaska|arizona|arkansas|california|colorado|florida|georgia|idaho|kansas|kentucky|montana|nebraska|nevada|new mexico|oklahoma|oregon|south dakota|texas|utah|washington|wyoming/i.test(c)) return 'North America';
  return 'Other';
}
const REGION_LABEL = {
  'Europe & Central Asia': 'Europe', 'North America': 'North America', 'Sub-Saharan Africa': 'Africa',
  'Latin America & Caribbean': 'Latin America', 'East Asia & Pacific': 'Asia-Pacific',
  'South Asia': 'South Asia', 'Middle East, North Africa, Afghanistan & Pakistan': 'MENA/Asia', Other: 'Other',
};
const HAZ_MAP = {
  wildfire: { oldKeys: ['heat35', 'heat40', 'hi39', 'drought', 'extreme'], newKeys: ['wildfire'] },
  flood: { oldKeys: ['flood', 'extreme'], newKeys: ['local_extreme_rain'] },
  heat: { oldKeys: ['heat35', 'heat40', 'hi39'], newKeys: ['local_extreme_heat'] },
  drought: { oldKeys: ['drought', 'extreme'], newKeys: ['local_extreme_heat'] },
  cyclone: { oldKeys: ['extreme', 'flood'], newKeys: ['local_extreme_rain'] },
};
const ALL_OLD = ['heat35', 'hi39', 'heat40', 'drought', 'flood', 'extreme'];
const ALL_NEW = ['wildfire', 'local_extreme_heat', 'local_extreme_rain'];

function aggNeighborhood(r, c, y) {
  const oldHit = {}, newHit = {};
  const sites = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr; if (rr < 0 || rr >= NLAT) continue;
    const cc = (c + dc + NLON) % NLON;
    const e = evalCell(rr * NLON + cc, y);
    sites.push(e);
    for (const k of Object.keys(e.old)) if (e.old[k]) oldHit[k] = true;
    for (const k of Object.keys(e.newOnly)) if (e.newOnly[k]) newHit[k] = true;
  }
  return { old: oldHit, newOnly: newHit, sites };
}
function matches(evType, oldHit, newHit, includeNew) {
  const hm = HAZ_MAP[evType] || { oldKeys: ALL_OLD, newKeys: [] };
  const keys = includeNew ? [...hm.oldKeys, ...hm.newKeys] : hm.oldKeys;
  return keys.some((k) => (hm.oldKeys.includes(k) ? oldHit[k] : newHit[k]));
}
function anyHit(keysOld, keysNew, oldHit, newHit) {
  return keysOld.some((k) => oldHit[k]) || keysNew.some((k) => newHit[k]);
}

const rows = [];
for (const e of events) {
  const { r, c, i } = cellOf(e.lat, e.lon);
  const exact2050 = evalCell(i, 2050), exact2100 = evalCell(i, 2100);
  const a2050 = aggNeighborhood(r, c, 2050), a2100 = aggNeighborhood(r, c, 2100);
  const region = regionFor(e);
  rows.push({
    id: e.id, type: e.type, title: e.title, country: e.country, region: REGION_LABEL[region] || region, year: e.year,
    lat: e.lat, lon: e.lon, source: e.source, curated: Boolean(e.curated), sourceUrl: e.sourceUrl || null,
    values2100: exact2100.values,
    matchedOld2050: matches(e.type, a2050.old, a2050.newOnly, false),
    matchedNew2050: matches(e.type, a2050.old, a2050.newOnly, true),
    matchedOld2100: matches(e.type, a2100.old, a2100.newOnly, false),
    matchedNew2100: matches(e.type, a2100.old, a2100.newOnly, true),
    anyOld2050: anyHit(ALL_OLD, [], a2050.old, a2050.newOnly),
    anyNew2050: anyHit(ALL_OLD, ALL_NEW, a2050.old, a2050.newOnly),
    anyOld2100: anyHit(ALL_OLD, [], a2100.old, a2100.newOnly),
    anyNew2100: anyHit(ALL_OLD, ALL_NEW, a2100.old, a2100.newOnly),
    exactOld2100: Object.values(exact2100.old).some(Boolean),
    exactNew2100: Object.values(exact2100.old).some(Boolean) || Object.values(exact2100.newOnly).some(Boolean),
    hitKeys2050: [...Object.keys(a2050.old), ...Object.keys(a2050.newOnly)],
    hitKeys2100: [...Object.keys(a2100.old), ...Object.keys(a2100.newOnly)],
  });
}

function summarize(list, field) {
  if (!list.length) return { n: 0, hit: 0, pct: 0 };
  const hit = list.filter((x) => x[field]).length;
  return { n: list.length, hit, pct: Math.round((hit / list.length) * 100) };
}
function median(arr) {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const fmtPct = (s) => `${s.pct}% (${s.hit}/${s.n})`;
const round = (v, d = 2) => v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d;
const countsByType = Object.fromEntries(Object.keys(HAZ_MAP).map((t) => [t, rows.filter((r) => r.type === t).length]));
const countsByYear = {};
for (const r of rows) countsByYear[String(r.year)] = (countsByYear[String(r.year)] || 0) + 1;
const countsByRegion = {};
for (const r of rows) countsByRegion[r.region] = (countsByRegion[r.region] || 0) + 1;

const byType = {};
for (const t of Object.keys(HAZ_MAP)) {
  const list = rows.filter((r) => r.type === t);
  byType[t] = {
    n: list.length,
    matchedOld2050: summarize(list, 'matchedOld2050'),
    matchedNew2050: summarize(list, 'matchedNew2050'),
    matchedOld2100: summarize(list, 'matchedOld2100'),
    matchedNew2100: summarize(list, 'matchedNew2100'),
    anyOld2050: summarize(list, 'anyOld2050'),
    anyNew2050: summarize(list, 'anyNew2050'),
    anyOld2100: summarize(list, 'anyOld2100'),
    anyNew2100: summarize(list, 'anyNew2100'),
    exactOld2100: summarize(list, 'exactOld2100'),
    exactNew2100: summarize(list, 'exactNew2100'),
    anyOld2050: summarize(list, 'anyOld2050'),
    anyNew2050: summarize(list, 'anyNew2050'),
    anyOld2100: summarize(list, 'anyOld2100'),
    anyNew2100: summarize(list, 'anyNew2100'),
  };
}
const byRegion = {};
for (const region of [...new Set(rows.map((r) => r.region))]) {
  const list = rows.filter((r) => r.region === region);
  byRegion[region] = {
    n: list.length,
    anyOld2050: summarize(list, 'anyOld2050'),
    anyNew2050: summarize(list, 'anyNew2050'),
    anyOld2100: summarize(list, 'anyOld2100'),
    anyNew2100: summarize(list, 'anyNew2100'),
    byType: Object.fromEntries(Object.keys(HAZ_MAP).map((t) => {
      const l = list.filter((r) => r.type === t);
      return [t, {
        n: l.length,
        old2100: summarize(l, 'matchedOld2100'),
        new2100: summarize(l, 'matchedNew2100'),
      }];
    })),
  };
}

// Diagnose still-missed and newly-caught examples
const missedByType = {};
const caughtNewByType = {};
for (const t of Object.keys(HAZ_MAP)) {
  const list = rows.filter((r) => r.type === t);
  missedByType[t] = list.filter((r) => !r.matchedNew2100);
  caughtNewByType[t] = list.filter((r) => !r.matchedOld2100 && r.matchedNew2100);
}

const floods = rows.filter((r) => r.type === 'flood');
const fires = rows.filter((r) => r.type === 'wildfire');
const heats = rows.filter((r) => r.type === 'heat');
const diagnosis = {
  flood: {
    n: floods.length,
    oldFloodHit2050: floods.filter((r) => r.hitKeys2050.includes('flood')).length,
    oldFloodHit2100: floods.filter((r) => r.hitKeys2100.includes('flood')).length,
    newLocalRainHit2050: floods.filter((r) => r.hitKeys2050.includes('local_extreme_rain')).length,
    newLocalRainHit2100: floods.filter((r) => r.hitKeys2100.includes('local_extreme_rain')).length,
    oldMissNewCaught2050: floods.filter((r) => !r.matchedOld2050 && r.matchedNew2050).length,
    oldMissNewCaught: floods.filter((r) => !r.matchedOld2100 && r.matchedNew2100).length,
    stillMissed: missedByType.flood.length,
    medianRx5Ratio: round(median(floods.map((r) => r.values2100.rx5dayRatio))),
    medianRx5Delta: round(median(floods.map((r) => r.values2100.rx5dayDelta)), 1),
    medianR95Ratio: round(median(floods.map((r) => r.values2100.r95pRatio))),
    medianR95Delta: round(median(floods.map((r) => r.values2100.r95pDelta)), 1),
  },
  wildfire: {
    n: fires.length,
    oldAnyMatched2050: fires.filter((r) => r.matchedOld2050).length,
    oldAnyMatched2100: fires.filter((r) => r.matchedOld2100).length,
    newWildfireProxyMatched2050: fires.filter((r) => r.hitKeys2050.includes('wildfire')).length,
    newWildfireProxyMatched2100: fires.filter((r) => r.hitKeys2100.includes('wildfire')).length,
    oldMissProxyNew2050: fires.filter((r) => !r.matchedOld2050 && r.hitKeys2050.includes('wildfire')).length,
    oldMissProxyNew2100: fires.filter((r) => !r.matchedOld2100 && r.hitKeys2100.includes('wildfire')).length,
    oldMissNewCaught: fires.filter((r) => !r.matchedOld2100 && r.matchedNew2100).length,
    stillMissed: missedByType.wildfire.length,
    medianProxy: round(median(fires.map((r) => r.values2100.wildfireProxy)), 1),
    medianEwi: round(median(fires.map((r) => r.values2100.extreme)), 1),
  },
  heat: {
    n: heats.length,
    oldAnyMatched: heats.filter((r) => r.matchedOld2100).length,
    newLocalHeatMatched: heats.filter((r) => r.hitKeys2100.includes('local_extreme_heat')).length,
    oldMissNewCaught: heats.filter((r) => !r.matchedOld2100 && r.matchedNew2100).length,
    stillMissed: missedByType.heat.length,
    medianHd35: round(median(heats.map((r) => r.values2100.hd35)), 1),
    medianTx95: round(median(heats.map((r) => r.values2100.tx95p)), 1),
  },
  drought: {
    n: rows.filter((r) => r.type === 'drought').length,
    oldMatched: rows.filter((r) => r.type === 'drought' && r.matchedOld2100).length,
    newMatched: rows.filter((r) => r.type === 'drought' && r.matchedNew2100).length,
    stillMissed: missedByType.drought.length,
  },
  cyclone: {
    n: rows.filter((r) => r.type === 'cyclone').length,
    oldMatched: rows.filter((r) => r.type === 'cyclone' && r.matchedOld2100).length,
    newMatched: rows.filter((r) => r.type === 'cyclone' && r.matchedNew2100).length,
    stillMissed: missedByType.cyclone.length,
  },
};

function example(r) {
  const v = r.values2100;
  return {
    id: r.id, type: r.type, title: r.title, country: r.country, region: r.region, year: r.year,
    lat: r.lat, lon: r.lon, source: r.source,
    values: {
      wildfireProxy: round(v.wildfireProxy, 1), extreme: round(v.extreme, 1),
      hd35: round(v.hd35, 1), hd40: round(v.hd40, 1), tx95p: round(v.tx95p, 1),
      spei12: round(v.spei12, 2),
      rx5dayRatio: round(v.rx5dayRatio, 2), rx5dayDelta: round(v.rx5dayDelta, 1),
      r95pRatio: round(v.r95pRatio, 2), r95pDelta: round(v.r95pDelta, 1),
    },
    hitKeys2100: r.hitKeys2100,
  };
}
const sortBySize = (list) => [...list].sort((a, b) => (Math.abs(b.lat) - Math.abs(a.lat)) || 0);
const examples = {
  flood_oldMissNewCaught: floods.filter((r) => !r.matchedOld2100 && r.matchedNew2100).slice(0, 12).map(example),
  flood_stillMissed: missedByType.flood.slice(0, 12).map(example),
  wildfire_oldMissNewCaught: fires.filter((r) => !r.matchedOld2100 && r.matchedNew2100).slice(0, 12).map(example),
  wildfire_stillMissed: missedByType.wildfire.slice(0, 12).map(example),
  heat_oldMissNewCaught: heats.filter((r) => !r.matchedOld2100 && r.matchedNew2100).map(example),
  heat_stillMissed: missedByType.heat.map(example),
  europeNorthAmericaFloodOldMissNewCaught: floods.filter((r) => ['Europe', 'North America'].includes(r.region) && !r.matchedOld2100 && r.matchedNew2100).slice(0, 16).map(example),
  europeNorthAmericaWildfireOldMissNewCaught: fires.filter((r) => ['Europe', 'North America'].includes(r.region) && !r.matchedOld2100 && r.matchedNew2100).slice(0, 16).map(example),
  europeNorthAmericaWildfireHighProxy: fires.filter((r) => ['Europe', 'North America'].includes(r.region) && r.values2100.wildfireProxy >= 40).sort((a, b) => b.values2100.wildfireProxy - a.values2100.wildfireProxy).slice(0, 14).map(example),
  europeNorthAmericaWildfireStillMissed: missedByType.wildfire.filter((r) => ['Europe', 'North America'].includes(r.region)).slice(0, 16).map(example),
  europeNorthAmericaFloodStillMissed: missedByType.flood.filter((r) => ['Europe', 'North America'].includes(r.region)).slice(0, 16).map(example),
};

const summary = {
  generatedAt: new Date().toISOString(),
  scenario: SC,
  horizon: '2050/2100',
  coverageDefinition: 'Hazard-matched forecast hit = at least one relevant symptom/screening threshold crosses by the selected year at the event cell or within its 3x3 (~75 km) neighbourhood. Diagnosis uses exact cell values. This is a screening-layer completeness test, not event attribution.',
  dataset: {
    eventCount: rows.length,
    period: { start: '2020-01-01', end: '2026-12-20' },
    eventLayerBakedAt: hist.meta.generatedAt,
    countsByType, countsByYear, countsByRegion,
    sources: hist.meta.sources, caveats: hist.meta.caveats,
  },
  newSymptomDefinitions: {
    wildfire: 'Wildfire-weather proxy (0.34 heat + 0.40 SPEI-12 aridity + 0.14 dry spell + 0.12 low rainfall) >= 40/100; transparent proxy, not an ignition/fuel/wind model.',
    local_extreme_heat: 'TX95p >= 60 days/yr above local 1995–2014 95th-percentile Tmax (ETCCDI; baseline 18.25 days/yr).',
    local_extreme_rain: 'R95p >= 1.25x local 1995–2014 baseline and >= 10 mm heavier (ETCCDI).',
  },
  byType, byRegion, diagnosis, examples,
  topResidualGapReasons: [
    'Coastal/storm-surge and riverine floods are not represented by a rainfall-extreme symptom; historical GDACS flood points in dry or small-basin regions can still miss the r95p threshold.',
    'Wildfire-weather proxy has no wind, ignition, fuel-type/land-management or boreal peat/forest physics; many observed fires in temperate/boreal regions occur under wind-driven or fuel-limited conditions even when the heat/drought proxy is below 40.',
    'Cyclones stress wind, storm surge and coastal flood exposure; the EWI cyclone component is modest at many landfall points and CHAZ future data are fixed at SSP2-4.5 2035–2064.',
    'Historical records are selected events with approximate points; EFFIS ≥1000 ha (Europe/MENA 2020–2025), NIFC/EONET ≥5000 acres (US 2020–2026), GDACS Orange/Red alerts and curated heat records are not an exhaustive inventory, and 2026 is partial.',
    'Future 2050/2100 median projections are not expected to flag every historical event at the same location (natural variability, event-scale weather, land use, exposure and defences are not resolved at 0.5°).',
  ],
};
const outJson = { summary, rows: rows.map((r) => ({
  id: r.id, type: r.type, title: r.title, country: r.country, region: r.region, year: r.year, lat: r.lat, lon: r.lon,
  source: r.source, curated: r.curated,
  matchedOld2050: r.matchedOld2050, matchedNew2050: r.matchedNew2050,
  matchedOld2100: r.matchedOld2100, matchedNew2100: r.matchedNew2100,
  anyOld2050: r.anyOld2050, anyNew2050: r.anyNew2050, anyOld2100: r.anyOld2100, anyNew2100: r.anyNew2100,
  exactOld2100: r.exactOld2100, exactNew2100: r.exactNew2100, hitKeys2100: r.hitKeys2100,
})) };
fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(outJson, null, 1));

console.log(`Wrote ${OUT_JSON}`);
console.log('byType summaries:');
for (const t of Object.keys(byType)) {
  const s = byType[t];
  console.log(' ', t, 'n', s.n, 'old2100', fmtPct(s.matchedOld2100), 'new2100', fmtPct(s.matchedNew2100), 'oldMissNewCaught', diagnosis[t]?.oldMissNewCaught);
}
console.log('regions:', Object.fromEntries(Object.entries(byRegion).map(([k, v]) => [k, { n: v.n, old: fmtPct(v.anyOld2100), new: fmtPct(v.anyNew2100) }])));
