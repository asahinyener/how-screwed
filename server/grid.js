import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heatHighResAvailable, sampleHeatHighRes } from './heatHighRes.js';
import { climateHighResAvailable, sampleClimateHighRes, climateHighResVars } from './climateHighRes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const ARCHIVE_DIR = path.join(__dirname, '..', 'data', 'baked');
const DEFAULT_ARCHIVE = 'cckp_0p5.bin';

export const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'cckp_manifest.json'), 'utf8'));
export const GRID = manifest.grid;
export const SCENARIOS = manifest.scenarios;
export const PERIODS = manifest.periods; // label -> key
export const ANCHORS = [2030, 2050, 2070, 2090];
export const BASELINE_ANCHOR = 2005;
export const SCENARIO_META = {
  ssp126: { name: 'Low emissions', code: 'SSP1-2.6', blurb: 'Rapid cuts. Roughly 1.8°C of warming by 2100 (IPCC AR6).' },
  ssp245: { name: 'Intermediate', code: 'SSP2-4.5', blurb: 'Emissions plateau, then fall. About 2.7°C by 2100 (IPCC AR6).' },
  ssp370: { name: 'High emissions', code: 'SSP3-7.0', blurb: 'Slow, fragmented action. About 3.6°C by 2100 (IPCC AR6).' },
  ssp585: { name: 'Very high emissions', code: 'SSP5-8.5', blurb: 'Fossil-fuel intensive. About 4.4°C by 2100 (IPCC AR6).' },
};

const archiveFds = new Map();
function fdFor(meta) {
  const name = meta?.archive || DEFAULT_ARCHIVE;
  if (!archiveFds.has(name)) archiveFds.set(name, fs.openSync(path.join(ARCHIVE_DIR, name), 'r'));
  return archiveFds.get(name);
}
const metaCache = new Map();
let LAND = null;
try { LAND = fs.readFileSync(path.join(__dirname, 'data', 'land_0p5.bin')); } catch { /* optional */ }
let COUNTRY_BUF = null;
let COUNTRY_CODES = [];
try {
  COUNTRY_BUF = fs.readFileSync(path.join(__dirname, 'data', 'country_grid_0p5.bin'));
  COUNTRY_CODES = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'country_grid_0p5.json'), 'utf8')).codes || [];
} catch { /* optional */ }
function cellCountryIso(row, col) {
  if (!COUNTRY_BUF) return null;
  const cc = ((col % GRID.nlon) + GRID.nlon) % GRID.nlon;
  const v = COUNTRY_BUF.readUInt16LE((row * GRID.nlon + cc) * 2);
  return v ? (COUNTRY_CODES[v - 1] || null) : null;
}

export function latLonToRowCol(lat, lon) {
  let la = Math.max(-89.75, Math.min(89.75, Number(lat)));
  let lo = ((Number(lon) + 180) % 360 + 360) % 360 - 180;
  const row = Math.max(0, Math.min(GRID.nlat - 1, Math.round((la - GRID.lat_min) / GRID.res)));
  const col = ((Math.round((lo - GRID.lon_min) / GRID.res) % GRID.nlon) + GRID.nlon) % GRID.nlon;
  return { row, col };
}

/**
 * Pick the grid cell used for point sampling. A 0.5° cell can land on water for coastal cities
 * (e.g. Lagos, Manila), where values are ocean-moderated and not representative of the city.
 * Fallback is country-aware: prefer the nearest land cell in the same country, never silently
 * sample a neighbouring country's cell, and flag water-only/no-land cases for disclosure.
 */
export function pickClimateCell(lat, lon, maxRadius = 2, preferredIso3 = null) {
  const base = latLonToRowCol(lat, lon);
  const preferred = preferredIso3 ? String(preferredIso3).toLowerCase() : null;
  const baseCountry = cellCountryIso(base.row, base.col);
  if (!LAND) return { ...base, fallbackToLand: false, fallbackDeg: 0, cellCountry: baseCountry, waterCell: false, noLandCell: false, countryMismatch: false };
  const isLand = (r, c) => {
    const cc = ((c % GRID.nlon) + GRID.nlon) % GRID.nlon;
    return r >= 0 && r < GRID.nlat && Boolean(LAND[r * GRID.nlon + cc]);
  };
  const la = Number(lat);
  const lo = Number(lon);
  const cellDistKm = (r, c) => {
    const cellLat = GRID.lat_min + r * GRID.res;
    const cellLon = GRID.lon_min + ((c % GRID.nlon) + GRID.nlon) % GRID.nlon * GRID.res;
    const dLat = la - cellLat;
    let dLon = lo - cellLon;
    dLon = ((dLon + 180) % 360 + 360) % 360 - 180;
    return Math.sqrt(dLat * dLat + (dLon * Math.cos((la * Math.PI) / 180)) ** 2) * 111.32;
  };
  const baseLand = isLand(base.row, base.col);
  const baseOwn = !preferred || !baseCountry || baseCountry === preferred;
  if (baseLand && baseOwn) {
    return {
      row: base.row, col: base.col, fallbackToLand: false, fallbackDeg: 0,
      cellCountry: baseCountry, waterCell: false, noLandCell: false, countryMismatch: false,
    };
  }
  let bestAny = null, bestSame = null;
  for (let dr = -maxRadius; dr <= maxRadius; dr++) {
    for (let dc = -maxRadius; dc <= maxRadius; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = base.row + dr;
      if (r < 0 || r >= GRID.nlat) continue;
      const c = ((base.col + dc) % GRID.nlon + GRID.nlon) % GRID.nlon;
      if (!isLand(r, c)) continue;
      const dist = cellDistKm(r, c);
      const iso = cellCountryIso(r, c);
      const cand = { row: r, col: c, dist, iso };
      if (!bestAny || dist < bestAny.dist) bestAny = cand;
      if (preferred && iso === preferred && (!bestSame || dist < bestSame.dist)) bestSame = cand;
    }
  }
  if (preferred) {
    if (bestSame) return {
      row: bestSame.row, col: bestSame.col, fallbackToLand: true,
      fallbackDeg: Math.round(bestSame.dist * 10) / 10,
      cellCountry: bestSame.iso, waterCell: false, noLandCell: false, countryMismatch: false,
    };
    // No same-country land cell within the search radius. If the base cell itself is the right
    // country (or unlabelled), keep it and disclose that it is a water cell rather than silently
    // moving to a different country.
    if (baseLand) return {
      row: base.row, col: base.col, fallbackToLand: false, fallbackDeg: 0,
      cellCountry: baseCountry, waterCell: false, noLandCell: false,
      countryMismatch: Boolean(preferred && baseCountry && baseCountry !== preferred),
      noSameCountryLand: true,
    };
    if (baseOwn) return {
      row: base.row, col: base.col, fallbackToLand: false, fallbackDeg: 0,
      cellCountry: baseCountry, waterCell: true, noLandCell: true, noSameCountryLand: true, countryMismatch: false,
    };
    // Base cell belongs to another country and no same-country land is in range: only fall back
    // to nearest land with an explicit country-mismatch flag (never silent).
    if (bestAny) return {
      row: bestAny.row, col: bestAny.col, fallbackToLand: true,
      fallbackDeg: Math.round(bestAny.dist * 10) / 10,
      cellCountry: bestAny.iso, waterCell: false, noLandCell: false,
      countryMismatch: Boolean(preferred && bestAny.iso && bestAny.iso !== preferred),
    };
    return {
      row: base.row, col: base.col, fallbackToLand: false, fallbackDeg: 0,
      cellCountry: baseCountry, waterCell: !baseLand, noLandCell: true, countryMismatch: Boolean(baseCountry && baseCountry !== preferred),
    };
  }
  if (bestAny) return {
    row: bestAny.row, col: bestAny.col, fallbackToLand: true,
    fallbackDeg: Math.round(bestAny.dist * 10) / 10,
    cellCountry: bestAny.iso, waterCell: false, noLandCell: false, countryMismatch: false,
  };
  return {
    row: base.row, col: base.col, fallbackToLand: false, fallbackDeg: 0,
    cellCountry: baseCountry, waterCell: !baseLand, noLandCell: true, countryMismatch: false,
  };
}

export function sliceKey(scenario, periodKey, pct = 'median') {
  if (scenario === 'baseline') return `baseline|${pct}`;
  return `${scenario}|${periodKey}|${pct}`;
}

export function getSliceMeta(varName, scenario, periodKey, pct = 'median') {
  const v = manifest.vars[varName];
  if (!v) return null;
  const key = sliceKey(scenario, periodKey, pct);
  const m = v.slices[key];
  return m || null;
}

/** Read one raw value from a stored slice (no derived correction). */
function readCellRaw(varName, scenario, periodKey, pct, row, col) {
  const meta = getSliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const idx = row * GRID.nlon + col;
  const buf = Buffer.allocUnsafe(2);
  fs.readSync(fdFor(meta), buf, 0, 2, meta.offset + idx * 2);
  const q = buf.readInt16LE(0);
  if (q === -32768) return null;
  return meta.zero + q * meta.scale;
}

// CCKP heat-index (hi35/hi39) future files are anomalies relative to 1995–2014, while the
// historical file is a climatology. The archive stored baseline_pct + anomaly_pct, which:
//   (a) can exceed 365 days or go negative (e.g. hi35 p90 max 436.65, p10 min -3.90), and
//   (b) double-counts baseline model spread in p10/p90 tails: the 10th/90th percentile of
//       (baseline + anomaly) is not the sum of the baseline and anomaly percentiles.
// Correct at read time: future median = clamp(baseline_median + anomaly_median, 0, 365);
// future pct = clamp(baseline_median + anomaly_pct, 0, 365) = clamp(stored_pct - baseline_pct + baseline_median).
// This treats the 1995–2014 median climatology as the fixed baseline reference and preserves
// anomaly percentile spread without impossible annual counts. The same logic is in
// scripts/bake_grids.py for reproducible re-bakes.
const HEAT_INDEX_VARS = new Set(['hi35', 'hi39']);
const MAX_DAYS_PER_YEAR = 365;
const clampDays = (v) => Math.max(0, Math.min(MAX_DAYS_PER_YEAR, v));
const isAbsPct = (pct) => pct === 'p10' || pct === 'p90';

/** Read one value from a specific slice. Returns null for missing / no slice. */
export function readCell(varName, scenario, periodKey, pct, row, col) {
  const val = readCellRaw(varName, scenario, periodKey, pct, row, col);
  if (val === null) return null;
  if (!HEAT_INDEX_VARS.has(varName)) return val;
  if (scenario === 'baseline' || !isAbsPct(pct)) return clampDays(val);
  if (pct === 'median') return clampDays(val);
  const basePct = readCellRaw(varName, 'baseline', '', pct, row, col);
  const baseMed = readCellRaw(varName, 'baseline', '', 'median', row, col);
  const futMedRaw = readCellRaw(varName, scenario, periodKey, 'median', row, col);
  if (basePct === null || baseMed === null) return clampDays(val);
  const corrected = clampDays(val - basePct + baseMed);
  if (futMedRaw === null) return corrected;
  const med = clampDays(futMedRaw);
  return pct === 'p10' ? Math.min(corrected, med) : Math.max(corrected, med);
}

/** Bilinear sample on the 0.5° archive (used for percentile ranges / non-native fields). */
export function readCellBilinear(varName, scenario, periodKey, pct, lat, lon) {
  const la = Math.max(-89.9999, Math.min(89.9999, Number(lat)));
  const lo = ((Number(lon) + 180) % 360 + 360) % 360 - 180;
  const fi = (la - GRID.lat_min) / GRID.res;
  const fj = (lo - GRID.lon_min) / GRID.res;
  const i0 = Math.max(0, Math.min(GRID.nlat - 1, Math.floor(fi)));
  const i1 = Math.min(GRID.nlat - 1, i0 + 1);
  const jf = Math.floor(fj);
  const j0 = ((jf % GRID.nlon) + GRID.nlon) % GRID.nlon;
  const j1 = (j0 + 1) % GRID.nlon;
  const di = Math.max(0, Math.min(1, fi - i0));
  const dj = Math.max(0, Math.min(1, fj - jf));
  const weights = [
    [readCell(varName, scenario, periodKey, pct, i0, j0), (1 - di) * (1 - dj)],
    [readCell(varName, scenario, periodKey, pct, i1, j0), di * (1 - dj)],
    [readCell(varName, scenario, periodKey, pct, i0, j1), (1 - di) * dj],
    [readCell(varName, scenario, periodKey, pct, i1, j1), di * dj],
  ];
  let sum = 0, wsum = 0;
  for (const [v, w] of weights) {
    if (v === null || v === undefined) continue;
    sum += v * w;
    wsum += w;
  }
  return wsum > 0 ? sum / wsum : null;
}

/** Read an entire raw grid slice as Float32Array. */
const gridCache = new Map();
function readGridRaw(varName, scenario, periodKey, pct = 'median') {
  const meta = getSliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const key = `raw|${varName}|${scenario}|${periodKey}|${pct}`;
  if (gridCache.has(key)) return gridCache.get(key);
  const buf = Buffer.allocUnsafe(meta.nbytes);
  fs.readSync(fdFor(meta), buf, 0, meta.nbytes, meta.offset);
  const out = new Float32Array(buf.length / 2);
  for (let i = 0; i < out.length; i++) {
    const q = buf.readInt16LE(i * 2);
    out[i] = q === -32768 ? NaN : meta.zero + q * meta.scale;
  }
  if (gridCache.size > 36) {
    const first = gridCache.keys().next().value;
    gridCache.delete(first);
  }
  gridCache.set(key, out);
  return out;
}

/** Read an entire grid slice as Float32Array (row-major, row 0 = southernmost). */
export function readGrid(varName, scenario, periodKey, pct = 'median') {
  const raw = readGridRaw(varName, scenario, periodKey, pct);
  if (!raw) return null;
  if (!HEAT_INDEX_VARS.has(varName)) return raw;
  const key = `fix|${varName}|${scenario}|${periodKey}|${pct}`;
  if (gridCache.has(key)) return gridCache.get(key);
  const out = new Float32Array(raw.length);
  if (scenario === 'baseline' || !isAbsPct(pct) || pct === 'median') {
    for (let i = 0; i < raw.length; i++) out[i] = Number.isFinite(raw[i]) ? clampDays(raw[i]) : NaN;
  } else {
    const basePct = readGridRaw(varName, 'baseline', '', pct);
    const baseMed = readGridRaw(varName, 'baseline', '', 'median');
    const futMed = readGridRaw(varName, scenario, periodKey, 'median');
    if (!basePct || !baseMed) {
      for (let i = 0; i < raw.length; i++) out[i] = Number.isFinite(raw[i]) ? clampDays(raw[i]) : NaN;
    } else {
      for (let i = 0; i < raw.length; i++) {
        if (!(Number.isFinite(raw[i]) && Number.isFinite(basePct[i]) && Number.isFinite(baseMed[i]))) { out[i] = NaN; continue; }
        let v = clampDays(raw[i] - basePct[i] + baseMed[i]);
        if (futMed && Number.isFinite(futMed[i])) {
          const med = clampDays(futMed[i]);
          v = pct === 'p10' ? Math.min(v, med) : Math.max(v, med);
        }
        out[i] = v;
      }
    }
  }
  if (gridCache.size > 36) {
    const first = gridCache.keys().next().value;
    gridCache.delete(first);
  }
  gridCache.set(key, out);
  return out;
}

/** Extract all anchor values for one location into a small object for the research cache. */
export function extractLocation(lat, lon, opts = {}) {
  const picked = pickClimateCell(lat, lon, opts.maxRadius ?? 2, opts.iso3 || null);
  const { row, col } = picked;
  // Preserve the coastal/island land-fallback fix: when a query fell back to a nearby land cell
  // (or an ocean cell for a small island), sample around that picked cell, not open water.
  const keepCell = Boolean(picked.fallbackToLand || picked.waterCell);
  const sampleLat = keepCell ? GRID.lat_min + row * GRID.res : Number(lat);
  const sampleLon = keepCell ? GRID.lon_min + col * GRID.res : Number(lon);
  const out = {};
  for (const [varName, v] of Object.entries(manifest.vars)) {
    if (varName.startsWith('score_')) continue;
    out[varName] = {};
    const pcts = [...new Set(Object.keys(v.slices).map((s) => s.split('|').pop()))];
    for (const pct of pcts) {
      out[varName][pct] = {};
      const base = readCellBilinear(varName, 'baseline', '', pct, sampleLat, sampleLon) ?? readCell(varName, 'baseline', '', pct, row, col);
      for (const sc of SCENARIOS) {
        const series = { base };
        for (const key of ['2030', '2050', '2070', '2090']) {
          series[key] = readCellBilinear(varName, sc, key, pct, sampleLat, sampleLon) ?? readCell(varName, sc, key, pct, row, col);
        }
        out[varName][pct][sc] = series;
      }
    }
  }
  // Threshold-day heat metrics are sampled from the native 0.25° CCKP/NEX-GDDP-CMIP6 grids
  // (bilinear over the four surrounding 0.25° cells) for all percentiles.
  let heatHighRes = false;
  if (heatHighResAvailable()) {
    for (const varName of ['hd30', 'hd35', 'hd40']) {
      if (!out[varName]) continue;
      for (const pct of Object.keys(out[varName])) {
        const baseHi = sampleHeatHighRes(varName, 'baseline', '', pct, sampleLat, sampleLon);
        for (const sc of SCENARIOS) {
          const series = out[varName][pct]?.[sc];
          if (!series) continue;
          if (baseHi !== null) { series.base = baseHi; heatHighRes = true; }
          for (const key of ['2030', '2050', '2070', '2090']) {
            const hi = sampleHeatHighRes(varName, sc, key, pct, sampleLat, sampleLon);
            if (hi !== null) { series[key] = hi; heatHighRes = true; }
          }
        }
      }
      // Preserve percentile ordering after interpolation.
      const p10 = out[varName].p10, med = out[varName].median, p90 = out[varName].p90;
      if (p10 && med && p90) {
        for (const sc of SCENARIOS) {
          for (const key of ['base', '2030', '2050', '2070', '2090']) {
            const m = med[sc]?.[key];
            if (m === null || m === undefined) continue;
            if (p10[sc]?.[key] !== undefined && p10[sc][key] !== null) p10[sc][key] = Math.min(p10[sc][key], m);
            if (p90[sc]?.[key] !== undefined && p90[sc][key] !== null) p90[sc][key] = Math.max(p90[sc][key], m);
          }
        }
      }
    }
  }
  // Native 0.25° medians for every other core report variable plus weather-swing indicators.
  let climateHighRes = false;
  const highResVars = [];
  if (climateHighResAvailable()) {
    const sampleSeries = (varName) => {
      const base = sampleClimateHighRes(varName, 'baseline', '', 'median', sampleLat, sampleLon);
      const bySc = {};
      let any = base !== null;
      for (const sc of SCENARIOS) {
        const series = { base };
        for (const key of ['2030', '2050', '2070', '2090']) {
          const v = sampleClimateHighRes(varName, sc, key, 'median', sampleLat, sampleLon);
          series[key] = v;
          if (v !== null) any = true;
        }
        bySc[sc] = series;
      }
      return { base, bySc, any };
    };
    for (const varName of Object.keys(out)) {
      if (!out[varName]?.median) continue;
      const s = sampleSeries(varName);
      if (!s.any) continue;
      for (const sc of SCENARIOS) {
        if (out[varName].median[sc]) {
          out[varName].median[sc].base = s.bySc[sc].base;
          for (const key of ['2030', '2050', '2070', '2090']) out[varName].median[sc][key] = s.bySc[sc][key];
        }
      }
      highResVars.push(varName);
      climateHighRes = true;
    }
    for (const varName of ['txx', 'r20mm', 'cwd', 'tx95p', 'wsdi', 'r95p', 'gsl', 'fd']) {
      const s = sampleSeries(varName);
      if (!s.any) continue;
      // TX95p baseline is definitionally 5% of days (18.25 days/yr).
      if (varName === 'tx95p') for (const sc of SCENARIOS) if (s.bySc[sc].base !== null) s.bySc[sc].base = 18.25;
      out[varName] = { median: s.bySc };
      highResVars.push(varName);
      climateHighRes = true;
    }
  }
  out.meta = {
    row, col,
    sampleVersion: 6,
    heatSampling: heatHighRes ? 'native 0.25° bilinear (CCKP/NEX-GDDP-CMIP6 hd30/hd35/hd40)' : '0.5° lattice fallback',
    heatHighRes,
    climateSampling: climateHighRes
      ? 'native 0.25° bilinear medians (all core + swing variables); 0.5° bilinear model percentiles'
      : '0.5° lattice bilinear fallback',
    climateHighRes,
    highResVars: climateHighRes ? [...new Set([...highResVars, ...climateHighResVars()])] : [],
    fallbackToLand: Boolean(picked.fallbackToLand),
    fallbackDeg: picked.fallbackDeg || 0,
    cellCountry: picked.cellCountry || null,
    preferredIso3: opts.iso3 ? String(opts.iso3).toUpperCase() : null,
    countryMismatch: Boolean(picked.countryMismatch),
    waterCell: Boolean(picked.waterCell),
    noLandCell: Boolean(picked.noLandCell),
    noSameCountryLand: Boolean(picked.noSameCountryLand),
    sampledLat: Math.round((GRID.lat_min + row * GRID.res) * 1000) / 1000,
    sampledLon: Math.round((GRID.lon_min + col * GRID.res) * 1000) / 1000,
  };
  return out;
}

/** Linear interpolation of an anchor series {base, 2030, 2050, 2070, 2090} to a target year. */
export function interpSeries(series, year) {
  if (!series) return null;
  const points = [
    [BASELINE_ANCHOR, series.base],
    [2030, series['2030']],
    [2050, series['2050']],
    [2070, series['2070']],
    [2090, series['2090']],
  ].filter(([, v]) => v !== null && v !== undefined && Number.isFinite(v));
  if (!points.length) return null;
  const y = Math.max(points[0][0], Math.min(points[points.length - 1][0], Number(year)));
  if (y <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    if (y <= x1) return y0 + ((y1 - y0) * (y - x0)) / (x1 - x0 || 1);
  }
  return points[points.length - 1][1];
}

/** Text window covering the requested year (IPCC-style 20-year slices). */
export function windowForYear(year) {
  const y = Math.round(Number(year));
  if (y < 2040) return { label: '2020–2039', key: '2030', center: 2030 };
  if (y < 2060) return { label: '2040–2059', key: '2050', center: 2050 };
  if (y < 2080) return { label: '2060–2079', key: '2070', center: 2070 };
  return { label: '2080–2099', key: '2090', center: 2090 };
}

/** Bilinear-in-time interpolation across 20-year period anchors (2030, 2050, 2070, 2090).
 *  Before 2030 we use the 2030 window; after 2090 the 2090 window. */
export function periodBlend(year) {
  const y = Math.max(2030, Math.min(2090, Number(year)));
  const idx = Math.min(2, Math.floor((y - 2030) / 20));
  const a = ANCHORS[idx];
  const b = ANCHORS[idx + 1];
  const t = (y - a) / (b - a);
  return { a, b, t, keyA: String(a), keyB: String(b) };
}
