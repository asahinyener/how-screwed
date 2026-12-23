/**
 * SSP-consistent population-count exposure context at 0.5°.
 *
 * Source: CCKP population count (GPWv4 Revision 11 historical 1995–2014 + Jones & O'Neill 2020
 * SSP-consistent projections via NASA SEDAC, DOI 10.7927/m30p-j498), aggregated by summing 2x2
 * native 0.25° cells per 0.5° cell (scripts/bake_population.py).
 *
 * This is exposure context (people living in a grid cell), not deaths, damages or migration.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GRID, pickClimateCell } from './grid.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
let MAN = null;
let FD = null;
try {
  MAN = JSON.parse(fs.readFileSync(path.join(DATA, 'population_manifest.json'), 'utf8'));
  FD = fs.openSync(path.join(DATA, 'population_0p5.bin'), 'r');
} catch {
  MAN = null;
  FD = null;
}
const ANCHORS = [2005, 2030, 2050, 2070, 2090];
const cache = new Map();

export function populationAvailable() {
  return Boolean(MAN && FD);
}

/** Read a population slice as Int32Array (people per 0.5° cell). */
export function readPopulationSlice(scenario, anchor) {
  if (!MAN || !FD) return null;
  const sc = scenario === 'baseline' ? 'baseline' : (['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370');
  const key = sc === 'baseline' ? 'baseline' : `${sc}|${anchor}`;
  const meta = MAN.slices[key];
  if (!meta) return null;
  const ck = `${key}`;
  if (cache.has(ck)) return cache.get(ck);
  const buf = Buffer.allocUnsafe(meta.bytes);
  fs.readSync(FD, buf, 0, meta.bytes, meta.offset);
  const out = new Int32Array(meta.bytes / 4);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt32LE(i * 4);
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  cache.set(ck, out);
  return out;
}

/** People in one cell of a slice, without loading the whole globe; null when the slice is not in the archive. */
const one = Buffer.alloc(4);
function readCell(key, idx) {
  const meta = MAN.slices[key];
  if (!meta) return null;
  fs.readSync(FD, one, 0, 4, meta.offset + idx * 4);
  return one.readInt32LE(0);
}

/** Interpolated population (people) in one 0.5° cell for scenario/year. */
export function populationAtCell(row, col, scenario, year) {
  if (!MAN || !FD) return null;
  const idx = row * GRID.nlon + col;
  const y = Math.max(2005, Math.min(2100, Number(year) || 2050));
  const sc = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370';
  const points = [];
  for (const [year0, key] of [[2005, 'baseline'], ...[2030, 2050, 2070, 2090].map((a) => [a, `${sc}|${a}`])]) {
    const v = readCell(key, idx);
    if (v !== null) points.push([year0, v]);
  }
  if (!points.length) return null;
  if (y <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, v0] = points[i];
    const [x1, v1] = points[i + 1];
    if (y <= x1) return v0 + ((v1 - v0) * (y - x0)) / (x1 - x0 || 1);
  }
  return points[points.length - 1][1];
}

/** Interpolated population grid as Float64Array for scenario/year (cached by scenario|year). */
const gridYearCache = new Map();
export function populationGridAtYear(scenario, year) {
  if (!MAN || !FD) return null;
  const sc = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(2005, Math.min(2100, Number(year) || 2050));
  const key = `${sc}|${y}`;
  if (gridYearCache.has(key)) return gridYearCache.get(key);
  const N = GRID.nlat * GRID.nlon;
  const out = new Float64Array(N);
  const pts = [];
  const base = readPopulationSlice('baseline', null);
  if (base) pts.push([2005, base]);
  for (const a of [2030, 2050, 2070, 2090]) {
    const g = readPopulationSlice(sc, a);
    if (g) pts.push([a, g]);
  }
  if (pts.length) {
    let i0 = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      if (y >= pts[i][0]) i0 = i;
    }
    if (y >= pts[pts.length - 1][0]) {
      out.set(pts[pts.length - 1][1]);
    } else if (y <= pts[0][0]) {
      out.set(pts[0][1]);
    } else {
      const [x0, a] = pts[i0];
      const [x1, b] = pts[i0 + 1];
      const t = (y - x0) / (x1 - x0 || 1);
      for (let i = 0; i < N; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    }
  }
  if (gridYearCache.size > 12) gridYearCache.delete(gridYearCache.keys().next().value);
  gridYearCache.set(key, out);
  return out;
}

export function populationAtPoint(lat, lon, scenario, year, preferredIso3 = null) {
  if (!MAN || !FD) return null;
  const picked = pickClimateCell(lat, lon, 2, preferredIso3);
  const sc = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(2020, Math.min(2100, Math.round(Number(year) || 2050)));
  const current = populationAtCell(picked.row, picked.col, sc, y);
  const base = populationAtCell(picked.row, picked.col, 'baseline', 2005);
  if (current === null) return null;
  return {
    people: Math.round(current),
    baselinePeople: base === null ? null : Math.round(base),
    changePct: base && base > 0 ? Math.round(((current - base) / base) * 1000) / 10 : null,
    cellLat: Math.round((GRID.lat_min + picked.row * GRID.res) * 1000) / 1000,
    cellLon: Math.round((GRID.lon_min + picked.col * GRID.res) * 1000) / 1000,
    cellResolutionDeg: 0.5,
    scenario: sc,
    year: y,
    waterCell: Boolean(picked.waterCell),
    noLandCell: Boolean(picked.noLandCell),
    countryMismatch: Boolean(picked.countryMismatch),
    cellCountry: picked.cellCountry || null,
    source: 'CCKP population count — GPWv4 Rev11 historical (1995–2014) + Jones & O\'Neill (2020) SSP-consistent projections (DOI 10.7927/m30p-j498)',
    note: 'People living in the ~0.5° (~50 km) grid cell for the selected SSP/year (baseline 1995–2014). Population exposure context only — not deaths, damages or migration; SSP population pathways are not forecasts, and grid cells smooth settlements.',
  };
}
