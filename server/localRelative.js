/**
 * Local-relative climate indicators from CCKP CMIP6 (native 0.25° point samples; 0.5° maps).
 *
 * These complement the app's absolute danger thresholds. Every indicator is defined relative
 * to the location's own 1995–2014 baseline, so temperate and high-latitude places show real
 * change without lowering absolute danger cutoffs.
 *
 * Variables (median; CCKP 0.25° multi-model ensemble, 1995–2014 reference):
 *   tx95p  days with Tmax above local 1995–2014 95th percentile (baseline 18.25 days/yr)
 *   wsdi   Warm Spell Duration Index: days in warm spells (≥6 days above local p90)
 *   r95p   precipitation above local 95th-percentile wet day (mm/yr)
 *   gsl    growing season length (days/yr)
 *   fd     frost days, Tmin < 0°C (days/yr)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GRID, pickClimateCell, interpSeries } from './grid.js';
import { round1, round2 } from './scoring.js';
import { climateHighResAvailable, sampleClimateHighRes } from './climateHighRes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const ARCHIVE_LOCAL = path.join(DATA, 'local_relative_0p5.bin');
const ARCHIVE_FALLBACK = path.join(__dirname, '..', 'data', 'baked', 'local_relative_0p5.bin');
const ARCHIVE = fs.existsSync(ARCHIVE_LOCAL) ? ARCHIVE_LOCAL : ARCHIVE_FALLBACK;
let MAN = null;
let FD = null;
try {
  MAN = JSON.parse(fs.readFileSync(path.join(DATA, 'local_relative_manifest.json'), 'utf8'));
  FD = fs.openSync(ARCHIVE, 'r');
} catch {
  MAN = null;
  FD = null;
}

export const LOCAL_VARS = ['tx95p', 'wsdi', 'r95p', 'gsl', 'fd'];
const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const PERIODS = ['2030', '2050', '2070', '2090'];
const sliceCache = new Map();

export function localRelativeAvailable() {
  return Boolean(MAN && FD);
}

export function readLocalRelativeGrid(varName, scenario, periodKey) {
  return readSliceRaw(varName, scenario, periodKey);
}

function readSliceRaw(varName, scenario, periodKey) {
  if (!MAN || !FD) return null;
  const vm = MAN.vars?.[varName];
  if (!vm) return null;
  const key = scenario === 'baseline' ? 'baseline|median' : `${scenario}|${periodKey}|median`;
  const meta = vm.slices?.[key];
  if (!meta) return null;
  const ck = `${varName}|${key}`;
  if (sliceCache.has(ck)) return sliceCache.get(ck);
  const buf = Buffer.allocUnsafe(meta.nbytes);
  fs.readSync(FD, buf, 0, meta.nbytes, meta.offset);
  const out = new Float32Array(meta.nbytes / 2);
  for (let i = 0; i < out.length; i++) {
    const q = buf.readInt16LE(i * 2);
    out[i] = q === -32768 ? NaN : meta.zero + q * meta.scale;
  }
  if (sliceCache.size > 60) sliceCache.delete(sliceCache.keys().next().value);
  sliceCache.set(ck, out);
  return out;
}

/** One cell of a slice: a place needs two bytes, not the whole globe. */
const cell = Buffer.alloc(2);
function readCell(varName, scenario, periodKey, idx) {
  const meta = MAN.vars?.[varName]?.slices?.[scenario === 'baseline' ? 'baseline|median' : `${scenario}|${periodKey}|median`];
  if (!meta) return NaN;
  fs.readSync(FD, cell, 0, 2, meta.offset + idx * 2);
  const q = cell.readInt16LE(0);
  return q === -32768 ? NaN : Math.fround(meta.zero + q * meta.scale);
}

function assembleLocalRelative(variables, sc, y) {
  // Local-relative change thresholds (complementary to absolute danger thresholds; not damage forecasts)
  const v = (k) => variables[k]?.value;
  const b = (k) => variables[k]?.baseline;
  function seriesValue(varName, yy) {
    const s = variables[varName]?.series;
    if (!s) return null;
    return interpSeries(s, yy);
  }
  const thresholds = [
    {
      key: 'local_extreme_heat', label: 'Days above local 1995–2014 95th-percentile temperature',
      thresholdText: '≥60 days/yr (more than 3× the 18.25-day local-tail baseline)', met: (val) => val >= 60,
      get: (yy) => seriesValue('tx95p', yy), value2100: null,
    },
    {
      key: 'local_heatwave_load', label: 'Warm-spell days (WSDI)',
      thresholdText: '≥60 days/yr in warm spells (≥6-day spells above local p90)', met: (val) => val >= 60,
      get: (yy) => seriesValue('wsdi', yy), value2100: null,
    },
    {
      key: 'local_extreme_rain', label: 'Extreme-rain amount above local p95 wet-day threshold',
      thresholdText: '≥1.25× local 1995–2014 baseline and ≥10 mm heavier', met: (val, base) => base > 0 && val / base >= 1.25 && (val - base) >= 10,
      get: (yy) => seriesValue('r95p', yy), base: b('r95p'), value2100: null,
    },
    {
      key: 'growing_season_shift', label: 'Growing-season length change',
      thresholdText: '+20 days vs 1995–2014 baseline', met: (val, base) => val - base >= 20,
      get: (yy) => seriesValue('gsl', yy), base: b('gsl'), value2100: null,
    },
    {
      key: 'frost_loss', label: 'Frost-day loss',
      thresholdText: '−20 frost days/yr vs 1995–2014 baseline', met: (val, base) => base - val >= 20,
      get: (yy) => seriesValue('fd', yy), base: b('fd'), value2100: null,
    },
  ];
  const evaluated = thresholds.map((t) => {
    const baseVal = t.base ?? b(t.key === 'local_extreme_heat' ? 'tx95p' : t.key === 'local_heatwave_load' ? 'wsdi' : 'gsl');
    let crossedYear = null;
    for (let yy = 2025; yy <= 2100; yy++) {
      const val = t.get(yy);
      if (val === null || !Number.isFinite(val)) continue;
      if (t.met(val, baseVal ?? NaN)) { crossedYear = yy; break; }
    }
    const val2100 = t.get(2100);
    return {
      key: t.key, label: t.label, thresholdText: t.thresholdText,
      crossedYear, already: crossedYear === 2025,
      value: val2100 === null ? null : round2(val2100),
      baseline: baseVal === null || baseVal === undefined || !Number.isFinite(baseVal) ? null : round2(baseVal),
      ratio: t.key === 'local_extreme_rain' && baseVal > 0 && val2100 !== null ? round2(val2100 / baseVal) : null,
    };
  });
  return {
    scenario: sc, year: y,
    reference: '1995–2014', source: 'World Bank CCKP CMIP6 0.25° multi-model median (local-relative indicators; native 0.25° bilinear medians)',
    variables,
    indicators: evaluated,
    derived: {
      extremeHeatDays: v('tx95p'),
      extremeHeatMultiplier: b('tx95p') > 0 && v('tx95p') !== null ? round1(v('tx95p') / b('tx95p')) : null,
      warmSpellDays: v('wsdi'),
      extremeRainMm: v('r95p'),
      extremeRainRatio: b('r95p') > 0 && v('r95p') !== null ? round2(v('r95p') / b('r95p')) : null,
      growingSeasonDays: v('gsl'),
      growingSeasonChangeDays: v('gsl') !== null && b('gsl') !== null ? round1(v('gsl') - b('gsl')) : null,
      frostDays: v('fd'),
      frostDaysChange: v('fd') !== null && b('fd') !== null ? round1(v('fd') - b('fd')) : null,
    },
  };
}

/** Extract all anchor values for one 0.5° cell (map/symptom archive) and interpolate to a year. */
export function localRelativeAtCell(row, col, scenario, year) {
  if (!MAN || !FD) return null;
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(2020, Math.min(2100, Number(year) || 2050));
  const idx = row * GRID.nlon + col;
  const variables = {};
  for (const v of LOCAL_VARS) {
    const vm = MAN.vars[v];
    const base = readCell(v, 'baseline', null, idx);
    const series = { base: Number.isFinite(base) ? base : null };
    for (const p of PERIODS) {
      const val = readCell(v, sc, p, idx);
      series[p] = Number.isFinite(val) ? val : null;
    }
    const value = interpSeries(series, y);
    variables[v] = {
      label: vm.label,
      units: vm.units,
      baseline: base === null || !Number.isFinite(base) ? null : round2(base),
      value: value === null ? null : round2(value),
      delta: value === null || !Number.isFinite(base) ? null : round2(value - base),
      series,
    };
  }
  return assembleLocalRelative(variables, sc, y);
}

/** Point-query using native 0.25° bilinear medians where available, with country-aware fallback flags. */
export function localRelativeAtPoint(lat, lon, scenario, year, preferredIso3 = null, climate = null) {
  if (!MAN || !FD) return null;
  const picked = pickClimateCell(lat, lon, 2, preferredIso3);
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(2020, Math.min(2100, Number(year) || 2050));
  const keepCell = Boolean(picked.fallbackToLand || picked.waterCell);
  const sampleLat = keepCell ? GRID.lat_min + picked.row * GRID.res : Number(lat);
  const sampleLon = keepCell ? GRID.lon_min + picked.col * GRID.res : Number(lon);
  const native = climateHighResAvailable();
  const idx = picked.row * GRID.nlon + picked.col;
  const variables = {};
  for (const v of LOCAL_VARS) {
    const vm = MAN.vars[v];
    const baseOld = readCell(v, 'baseline', null, idx);
    let series = { base: Number.isFinite(baseOld) ? baseOld : null };
    for (const p of PERIODS) {
      const val = readCell(v, sc, p, idx);
      series[p] = Number.isFinite(val) ? val : null;
    }
    // Reuse the native series already extracted into the research bundle when present.
    const fromClimate = climate?.[v]?.median?.[sc];
    if (fromClimate && fromClimate.base !== undefined) {
      series = {
        base: fromClimate.base,
        2030: fromClimate['2030'] ?? null, 2050: fromClimate['2050'] ?? null,
        2070: fromClimate['2070'] ?? null, 2090: fromClimate['2090'] ?? null,
      };
      if (v === 'tx95p' && series.base !== null) series.base = 18.25;
    } else if (native) {
      const baseN = sampleClimateHighRes(v, 'baseline', '', 'median', sampleLat, sampleLon);
      const nativeSeries = { base: baseN };
      for (const p of PERIODS) nativeSeries[p] = sampleClimateHighRes(v, sc, p, 'median', sampleLat, sampleLon);
      // TX95p baseline is definitionally 5% of days (18.25 days/yr); preserve exact precision after quantization.
      if (v === 'tx95p' && baseN !== null) nativeSeries.base = 18.25;
      if ([nativeSeries.base, ...PERIODS.map((p) => nativeSeries[p])].some((x) => x !== null)) series = nativeSeries;
    }
    const base = series.base;
    const value = interpSeries(series, y);
    variables[v] = {
      label: vm.label,
      units: vm.units,
      baseline: base === null || base === undefined || !Number.isFinite(base) ? null : round2(base),
      value: value === null ? null : round2(value),
      delta: value === null || base === null || base === undefined || !Number.isFinite(base) ? null : round2(value - base),
      series,
    };
  }
  const res = assembleLocalRelative(variables, sc, y);
  if (!res) return null;
  return {
    ...res,
    cell: {
      row: picked.row, col: picked.col,
      lat: round2(GRID.lat_min + picked.row * GRID.res),
      lon: round2(GRID.lon_min + picked.col * GRID.res),
      fallbackToLand: Boolean(picked.fallbackToLand),
      fallbackDeg: picked.fallbackDeg || 0,
      cellCountry: picked.cellCountry || null,
      waterCell: Boolean(picked.waterCell),
      noLandCell: Boolean(picked.noLandCell),
      countryMismatch: Boolean(picked.countryMismatch),
    },
    note: 'Local-relative indicators measure change against this location’s own 1995–2014 climate. They complement — do not replace — absolute danger thresholds; threshold crossing years are first interpolated 20-year multi-model medians, not event forecasts.',
  };
}
