#!/usr/bin/env node
/**
 * Bake global counts for local-relative climate change indicators (complementary to the absolute
 * danger symptom layer). Output: server/data/local_relative_events.json
 *
 * Indicators (all relative to each location's own 1995–2014 climate; median projection):
 *   local_warming_2c      annual mean temperature ≥ +2.0°C above 1995–2014
 *   local_extreme_heat    ≥60 days/yr above local 1995–2014 95th-percentile Tmax (tx95p; baseline 18.25 days)
 *   local_heatwave_load   ≥60 warm-spell days/yr (WSDI: days in ≥6-day spells above local p90)
 *   local_extreme_rain    r95p ≥1.25× local 1995–2014 baseline (extreme-rain amount above local p95)
 *   growing_season_shift  growing season ≥20 days longer than 1995–2014 (gsl)
 *   frost_loss            ≥20 fewer frost days/yr than 1995–2014 (fd)
 *
 * These are local-relative change indicators, not damage thresholds; they light up temperate and
 * high-latitude places legitimately without lowering the absolute danger cutoffs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGrid, GRID } from '../server/grid.js';
import { readLocalRelativeGrid, localRelativeAvailable } from '../server/localRelative.js';
import { populationGridAtYear, populationAvailable } from '../server/population.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'server', 'data');
const OUT = path.join(DATA, 'local_relative_events.json');
const NLAT = GRID.nlat, NLON = GRID.nlon, N = NLAT * NLON;
const LAND = fs.readFileSync(path.join(DATA, 'land_0p5.bin'));
const LAND_IDXS = [];
for (let i = 0; i < N; i++) if (LAND[i]) LAND_IDXS.push(i);
const YEARS = 76, START_YEAR = 2025;
const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const PERIODS = ['2030', '2050', '2070', '2090'];
const INDICATORS = [
  { key: 'local_warming_2c', label: 'Local warming ≥2°C', thresholdText: '+2.0°C annual mean vs 1995–2014', description: 'Annual mean temperature crosses 2.0°C above the location’s own 1995–2014 baseline.' },
  { key: 'local_extreme_heat', label: 'Local extreme-heat days spread', thresholdText: '≥60 days/yr above local 1995–2014 95th-percentile Tmax', description: 'Days above the location’s historical 95th-percentile maximum temperature exceed 60 a year (baseline 18.25 days = 5% of the year).' },
  { key: 'local_heatwave_load', label: 'Warm-spell load', thresholdText: '≥60 warm-spell days/yr (WSDI)', description: 'Days belonging to warm spells (≥6 consecutive days above the local 1995–2014 90th percentile) reach 60 a year.' },
  { key: 'local_extreme_rain', label: 'Extreme-rain intensification', thresholdText: '≥1.25× local 1995–2014 extreme-rain amount and ≥10 mm heavier (r95p)', description: 'Annual precipitation falling above the location’s 1995–2014 95th-percentile wet-day threshold rises at least 25% and at least 10 mm above its local baseline.' },
  { key: 'growing_season_shift', label: 'Growing season lengthens', thresholdText: '+20 days vs 1995–2014', description: 'Growing season length increases at least 20 days relative to the local 1995–2014 baseline (ecosystem/agriculture shift; not inherently a damage threshold).' },
  { key: 'frost_loss', label: 'Frost-day loss', thresholdText: '−20 frost days/yr vs 1995–2014', description: 'Frost days (daily minimum below 0°C) fall at least 20 days below the local 1995–2014 baseline (snow/frost-dependent systems shift).' },
];
const SOURCE_LINKS = {
  cckp: { label: 'World Bank CCKP CMIP6 0.25° multi-model median (local-relative indicators)', url: 'https://climateknowledgeportal.worldbank.org/' },
  population: { label: 'CCKP population count — GPWv4 Rev11 + Jones & O\'Neill (2020) SSP projections', url: 'https://climateknowledgeportal.worldbank.org/' },
  ar6wg2: { label: 'IPCC AR6 WGII (2022) — impacts, adaptation and vulnerability', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
};

if (!localRelativeAvailable()) {
  console.error('Local-relative archive missing: run scripts/download_local_relative.py && scripts/bake_local_relative.py');
  process.exit(1);
}

const countryGrid = JSON.parse(fs.readFileSync(path.join(DATA, 'country_grid_0p5.json'), 'utf8'));
const codes = countryGrid.codes;
const COUNTRY_BUF = fs.readFileSync(path.join(DATA, 'country_grid_0p5.bin'));
function countryAtCell(i) {
  const v = COUNTRY_BUF.readUInt16LE(i * 2);
  return v ? (codes[v - 1] || null) : null;
}
function countryForCell(i, lat) {
  const c = countryAtCell(i);
  if (c) return c;
  const r = Math.floor(i / NLON), col = i % NLON;
  let best = null;
  for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
    const rr = r + dr, cc = (col + dc + NLON) % NLON;
    if (rr < 0 || rr >= NLAT) continue;
    const v = COUNTRY_BUF.readUInt16LE((rr * NLON + cc) * 2);
    if (!v) continue;
    const d = Math.abs(dr) + Math.abs(dc);
    if (!best || d < best.d) best = { d, code: codes[v - 1] || null };
  }
  if (best && best.d <= 6) return best.code;
  if (lat < -60) return 'ata';
  return null;
}
const CELL_LAT = new Float32Array(N), CELL_AREA = new Float32Array(N);
for (let r = 0; r < NLAT; r++) {
  const lat = GRID.lat_min + r * GRID.res;
  const area = (111.32 * GRID.res) ** 2 * Math.cos((lat * Math.PI) / 180) / 1e6;
  for (let c = 0; c < NLON; c++) {
    const i = r * NLON + c;
    CELL_LAT[i] = lat;
    CELL_AREA[i] = area;
  }
}
const COUNTRY_CACHE = new Map();
for (const i of LAND_IDXS) COUNTRY_CACHE.set(i, countryForCell(i, CELL_LAT[i]));

function interpGridAtYear(base, fut, y) {
  if (!base) return null;
  if (y <= 2030) {
    const g = fut['2030'];
    if (!g) return base;
    const t = Math.max(0, (y - 2005) / 25);
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const b = base[i], f = g[i];
      out[i] = Number.isFinite(b) && Number.isFinite(f) ? b + (f - b) * t : NaN;
    }
    return out;
  }
  if (y >= 2090) return fut['2090'];
  const a = y < 2050 ? '2030' : y < 2070 ? '2050' : '2070';
  const b = String(Number(a) + 20);
  const ga = fut[a], gb = fut[b];
  if (!ga || !gb) return null;
  const t = (y - Number(a)) / 20;
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v0 = ga[i], v1 = gb[i];
    out[i] = Number.isFinite(v0) && Number.isFinite(v1) ? v0 + (v1 - v0) * t : NaN;
  }
  return out;
}

const OUT_SCENARIOS = {};
for (const sc of SCENARIOS) {
  const t0 = Date.now();
  // baseline + future grids for local variables
  const bases = {}, futs = {};
  for (const v of ['tx95p', 'wsdi', 'r95p', 'gsl', 'fd']) {
    bases[v] = readLocalRelativeGrid(v, 'baseline', null);
    futs[v] = {};
    for (const p of PERIODS) futs[v][p] = readLocalRelativeGrid(v, sc, p);
  }
  bases.tas = readGrid('tas', 'baseline', '', 'median');
  futs.tas = {};
  for (const p of PERIODS) futs.tas[p] = readGrid('tas', sc, p, 'median');

  const firstYear = {};
  for (const ind of INDICATORS) firstYear[ind.key] = new Int16Array(N).fill(-1);
  const check = {
    local_warming_2c: (i, g) => Number.isFinite(g.tas[i]) && Number.isFinite(bases.tas[i]) && g.tas[i] - bases.tas[i] >= 2.0,
    local_extreme_heat: (i, t) => Number.isFinite(t.tx95p[i]) && t.tx95p[i] >= 60,
    local_heatwave_load: (i, t) => Number.isFinite(t.wsdi[i]) && t.wsdi[i] >= 60,
    local_extreme_rain: (i, t) => Number.isFinite(t.r95p[i]) && Number.isFinite(bases.r95p[i]) && bases.r95p[i] > 0 && t.r95p[i] / bases.r95p[i] >= 1.25 && t.r95p[i] - bases.r95p[i] >= 10,
    growing_season_shift: (i, t) => Number.isFinite(t.gsl[i]) && Number.isFinite(bases.gsl[i]) && t.gsl[i] - bases.gsl[i] >= 20,
    frost_loss: (i, t) => Number.isFinite(t.fd[i]) && Number.isFinite(bases.fd[i]) && bases.fd[i] - t.fd[i] >= 20,
  };
  let remaining = new Array(INDICATORS.length).fill(null);
  for (let y = START_YEAR; y <= 2100; y++) {
    const grids = {};
    for (const v of ['tx95p', 'wsdi', 'r95p', 'gsl', 'fd', 'tas']) grids[v] = interpGridAtYear(bases[v], futs[v], y);
    for (let ii = 0; ii < INDICATORS.length; ii++) {
      const ind = INDICATORS[ii];
      if (!remaining[ii]) remaining[ii] = LAND_IDXS.filter((i) => firstYear[ind.key][i] < 0);
      if (!remaining[ii].length) continue;
      const next = [];
      const fn = check[ind.key];
      const fy = firstYear[ind.key];
      for (const i of remaining[ii]) {
        if (fn(i, grids)) fy[i] = y; else next.push(i);
      }
      remaining[ii] = next;
    }
  }

  const byYear = {}, countries = {};
  for (const ind of INDICATORS) {
    byYear[ind.key] = {
      cells: new Array(YEARS).fill(0), areaMkm2: new Array(YEARS).fill(0), countries: new Array(YEARS).fill(0),
      newCells: new Array(YEARS).fill(0), newAreaMkm2: new Array(YEARS).fill(0),
      population: new Array(YEARS).fill(0), newPopulation: new Array(YEARS).fill(0),
    };
    const newC = new Array(YEARS).fill(0), newA = new Array(YEARS).fill(0);
    const countryMin = new Map();
    const firstList = Array.from({ length: YEARS }, () => []);
    const fy = firstYear[ind.key];
    for (const i of LAND_IDXS) {
      const y = fy[i];
      if (y < 0) continue;
      const k = y - START_YEAR;
      newC[k]++; newA[k] += CELL_AREA[i];
      firstList[k].push(i);
      const c = COUNTRY_CACHE.get(i);
      if (c) {
        const prev = countryMin.get(c);
        if (prev === undefined || y < prev) countryMin.set(c, y);
      }
    }
    countries[ind.key] = Object.fromEntries([...countryMin.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])));
    for (let k = 0; k < YEARS; k++) {
      byYear[ind.key].newCells[k] = newC[k];
      byYear[ind.key].newAreaMkm2[k] = Math.round(newA[k] * 10) / 10;
    }
    if (populationAvailable()) {
      const cum = [];
      for (let k = 0; k < YEARS; k++) {
        const pg = populationGridAtYear(sc, START_YEAR + k);
        let newP = 0;
        for (const i of firstList[k]) { newP += pg[i]; cum.push(i); }
        let cumP = 0;
        for (const i of cum) cumP += pg[i];
        byYear[ind.key].newPopulation[k] = Math.round(newP);
        byYear[ind.key].population[k] = Math.round(cumP);
      }
    }
    let cCum = 0, aCum = 0;
    const countryVals = [...countryMin.values()];
    for (let k = 0; k < YEARS; k++) {
      cCum += newC[k]; aCum += newA[k];
      byYear[ind.key].cells[k] = cCum;
      byYear[ind.key].areaMkm2[k] = Math.round(aCum * 10) / 10;
      byYear[ind.key].countries[k] = countryVals.filter((v) => v <= START_YEAR + k).length;
    }
  }
  OUT_SCENARIOS[sc] = { byYear, countries };
  console.log(`${sc}: local-relative indicators baked in ${((Date.now() - t0) / 1000).toFixed(1)}s ·`,
    INDICATORS.map((i) => `${i.key}:${byYear[i.key].cells[YEARS - 1]}`).join(' '));
}

const out = {
  meta: {
    generatedAt: new Date().toISOString(),
    grid: GRID,
    years: { start: START_YEAR, end: 2100, count: YEARS },
    landCells: LAND_IDXS.length,
    reference: '1995–2014',
    note: 'Local-relative change indicators from CCKP CMIP6 20-year multi-model medians (0.5° lattice; baseline treated as 2005 anchor, linearly interpolated to 2030 and between windows, held after 2090). Complementary to the absolute danger symptom layer: they show change relative to each location’s own 1995–2014 climate. First-crossing years are interpolated median years, not forecasts or event dates. Population is SSP-consistent projected population in crossed cells — exposure, not deaths or damages.',
    sources: SOURCE_LINKS,
  },
  indicators: INDICATORS.map((i) => ({ ...i, source: 'CCKP CMIP6 0.25° multi-model median; 1995–2014 local reference', sources: [SOURCE_LINKS.cckp, SOURCE_LINKS.ar6wg2] })),
  scenarios: OUT_SCENARIOS,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`Wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
