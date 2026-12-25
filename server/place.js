/**
 * Compact place payload for the main screen: every year and all four futures in one small response,
 * so scrubbing, playing and clip-making never touch the server again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS, interpSeries } from './grid.js';
import { computePillars, observedShift } from './synthesize.js';
import { getBundle } from './research.js';
import { warmingFor } from './cooked.js';
import { nearbyHistoricalDisasters } from './historicalDisasters.js';
import { cycloneChance } from './extreme.js';
import { stormLevels } from './lowland.js';
import { haversineKm } from './geo.js';
import { riverCategory } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const YEARS = Array.from({ length: 16 }, (_, i) => 2025 + i * 5);
const ANALOGUES = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'analogues.json'), 'utf8'));

// Distance scales: roughly one "you would notice" step per variable. Counts and rainfall are compared on
// compressed scales so 0→10 hot days matters more than 100→110.
const feature = {
  tas: (v) => v / 1.5,
  txx: (v) => v / 2.5,
  hd30: (v) => Math.sqrt(Math.max(0, v)) / 2,
  tr: (v) => Math.sqrt(Math.max(0, v)) / 2.5,
  fd: (v) => Math.sqrt(Math.max(0, v)) / 2,
  pr: (v) => Math.log(Math.max(30, v)) / 0.35,
  cdd: (v) => Math.log(Math.max(5, v)) / 0.5,
};
const CITY = ANALOGUES.cities.map(([name, country, cc, lat, lon, pop, ...raw]) => ({
  name, country, cc, lat, lon, pop, vec: ANALOGUES.vars.map((v, i) => feature[v](raw[i])),
}));
const MATCH_LIMIT = 1.0; // root-mean-square step; beyond this no large city is honestly comparable

/** Large city whose 1995–2014 climate is closest to the given annual climate, or null if nothing matches. */
export function climateAnalogue(values, lat, lon) {
  const vec = ANALOGUES.vars.map((v) => (Number.isFinite(values[v]) ? feature[v](values[v]) : null));
  if (vec.some((v) => v === null)) return null;
  let best = null;
  for (const c of CITY) {
    let sum = 0;
    for (let i = 0; i < vec.length; i++) sum += (vec[i] - c.vec[i]) ** 2;
    const rms = Math.sqrt(sum / vec.length);
    if (rms > MATCH_LIMIT) continue;
    // Among near-equal matches prefer a city people know.
    const cost = rms - 0.15 * Math.log10(Math.max(1, c.pop / 3e5));
    if (!best || cost < best.cost) best = { c, rms, cost };
  }
  if (!best) return { none: true };
  const { c, rms } = best;
  return { name: c.name, country: c.country, cc: c.cc, lat: c.lat, lon: c.lon, fit: Math.round(rms * 100) / 100, km: Math.round(haversineKm(lat, lon, c.lat, c.lon)) };
}

const r = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
const DIGITS = { tx95p: 0, wsdi: 0, hd30: 0, hd35: 1, hd40: 1, tr: 0, tas: 1, txx: 1, cdd: 0, pr: 0, rx5day: 0, rx1day: 0, r95p: 0, spei12: 2 };

export function buildPlace(bundle, name) {
  const g = bundle.geo;
  const med = (v, sc, y) => interpSeries(bundle.climate?.[v]?.median?.[sc], y);
  // Day counts are anchored to observed 2020–2025 weather (see observedShift); everything else is the model median.
  const shift = Object.fromEntries(SCENARIOS.map((s) => [s, Object.fromEntries(Object.keys(DIGITS).map((v) => [v, observedShift(bundle, v, s)]))]));
  const anchor = (v, s, x) => (x === null || x === undefined || !shift[s][v] ? x : Math.max(0, Math.min(365, x + shift[s][v])));
  const base = {};
  for (const [v, d] of Object.entries(DIGITS)) base[v] = r(anchor(v, 'ssp245', bundle.climate?.[v]?.median?.ssp245?.base), d);
  const rfr = bundle.aqueduct?.baseline?.rfrLabel || null, river = riverCategory(rfr);
  const RANGE = ['hd35', 'hd40', 'rx1day', 'rx5day'];
  const sc = {};
  for (const s of SCENARIOS) {
    const o = { overall: [], heat: [], dry: [], wet: [], water: [], coast: [], waterPct: [], sea: [], seaHigh: [], hd35High: [], fire: [], flood: [], storm: [], floodKm: [], floodYears: [], warming: [], like: [] };
    for (const v of Object.keys(DIGITS)) o[v] = [];
    for (const v of RANGE) { o[`${v}Lo`] = []; o[`${v}Hi`] = []; }
    for (const y of YEARS) {
      const p = computePillars(bundle, s, y);
      o.overall.push(r(p.overall)); o.heat.push(r(p.heat.score)); o.dry.push(r(p.dry.score)); o.wet.push(r(p.wet.score));
      o.water.push(r(p.pillars.water)); o.coast.push(r(p.pillars.coastal));
      o.waterPct.push(p.water?.ratio === undefined || p.water === null ? null : r(p.water.ratio * 100));
      o.sea.push(r(p.slr.target.median, 2)); o.seaHigh.push(r(p.slr.target.p95 ?? p.slr.target.high, 2));
      o.hd35High.push(r(anchor('hd35', s, interpSeries(bundle.climate?.hd35?.p90?.[s], y)), 1));
      o.fire.push(r(p.fire)); o.flood.push(r(p.flood)); o.storm.push(r(p.storm));
      o.floodKm.push(r(p.coastal.floodKm2, 1)); o.floodYears.push(r(p.coastal.returnYears, 2));
      o.warming.push(r(warmingFor(s, y), 1));
      for (const [v, d] of Object.entries(DIGITS)) o[v].push(r(anchor(v, s, med(v, s, y)), d));
      for (const v of RANGE) for (const [k, q] of [['Lo', 'p10'], ['Hi', 'p90']]) o[v + k].push(r(anchor(v, s, interpSeries(bundle.climate?.[v]?.[q]?.[s], y)), DIGITS[v]));
      const vals = Object.fromEntries(ANALOGUES.vars.map((v) => [v, med(v, s, y)]));
      o.like.push(climateAnalogue(vals, g.lat, g.lon));
    }
    sc[s] = o;
  }
  const obs = (bundle.observed?.years || []).filter((x) => x.complete).map((x) => ({ y: x.year, max: x.max, tas: x.tas, d30: x.days30, d35: x.days35, tr: x.tr, rx1: x.rx1day }));
  const near = nearbyHistoricalDisasters(g.lat, g.lon, { maxKm: 150, limit: 200 });
  const byType = {};
  for (const e of near) byType[e.type] = (byType[e.type] || 0) + 1;
  const coastal = g.coastDistKm !== null && g.coastDistKm !== undefined && g.coastDistKm <= 50;
  return {
    place: { name: name || g.name, country: g.country || '', cc: (g.iso2 || '').toLowerCase(), lat: g.lat, lon: g.lon, elevation: r(g.elevationM), coastKm: r(g.coastDistKm), coastal },
    years: YEARS,
    base, sc,
    river: river === null ? null : rfr.replace(/\s*\(.*/, ''),
    storm: cycloneChance(g.lat, g.lon),
    seaFlood: coastal && bundle.lowland ? stormLevels(g.lat, g.lon) : null,
    observed: obs,
    events: { radiusKm: 150, total: near.length, byType, closest: near.filter((e) => e.distanceKm <= 80).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))).slice(0, 1).map((e) => ({ type: e.type, title: e.title, date: e.startDate, km: Math.round(e.distanceKm), lat: r(e.lat, 3), lon: r(e.lon, 3) }))[0] || null, recent: near.sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))).slice(0, 4).map((e) => ({ type: e.type, title: e.title, date: e.startDate, km: Math.round(e.distanceKm), url: e.sourceUrl })) },
    anchored: Boolean(shift.ssp245.hd35 || shift.ssp245.tr || shift.ssp245.hd30),
    missing: { water: !bundle.aqueduct?.ok, observed: !bundle.observed?.ok, elevation: g.elevationM === null },
  };
}

const cache = new Map(), building = new Map();
/** live: false uses only what is already on disk and never starts a lookup. */
export function placeFor({ lat, lon, name, live = true }) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}|${name}`;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return Promise.resolve(hit.data);
  // A crowd arriving at once shares one build, not one each.
  const id = `${key}|${live}`;
  if (!building.has(id)) building.set(id, build(key, { lat, lon, name, live }).finally(() => building.delete(id)));
  return building.get(id);
}
async function build(key, { lat, lon, name, live }) {
  const { bundle } = await getBundle({ lat, lon, name, year: 2050, scenario: 'ssp245', replay: false, full: false, live });
  const data = buildPlace(bundle, name);
  const partial = Object.values(data.missing).some(Boolean) || bundle.observed?.stopgap; // these fill in soon, so keep them only briefly
  if (partial && !live) return data; // must not hold back the visitor's own request, which looks things up
  if (cache.size >= 400) cache.delete(cache.keys().next().value);
  cache.set(key, { until: Date.now() + (partial ? 60e3 : 6 * 3600e3), data });
  return data;
}
