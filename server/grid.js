import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * If the nearest 0.5° cell is not flagged as land, fall back to the nearest land cell within 2 cells (~110 km).
 */
export function pickClimateCell(lat, lon, maxRadius = 2) {
  const base = latLonToRowCol(lat, lon);
  if (!LAND) return { ...base, fallbackToLand: false, fallbackDeg: 0 };
  const isLand = (r, c) => {
    const cc = ((c % GRID.nlon) + GRID.nlon) % GRID.nlon;
    return r >= 0 && r < GRID.nlat && Boolean(LAND[r * GRID.nlon + cc]);
  };
  if (isLand(base.row, base.col)) return { ...base, fallbackToLand: false, fallbackDeg: 0 };
  const la = Number(lat);
  const lo = Number(lon);
  let best = null;
  for (let dr = -maxRadius; dr <= maxRadius; dr++) {
    for (let dc = -maxRadius; dc <= maxRadius; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = base.row + dr;
      const c = base.col + dc;
      if (!isLand(r, c)) continue;
      const cellLat = GRID.lat_min + r * GRID.res;
      const cellLon = GRID.lon_min + ((c % GRID.nlon) + GRID.nlon) % GRID.nlon * GRID.res;
      const dLat = la - cellLat;
      let dLon = lo - cellLon;
      dLon = ((dLon + 180) % 360 + 360) % 360 - 180;
      const dist = Math.sqrt(dLat * dLat + (dLon * Math.cos((la * Math.PI) / 180)) ** 2);
      if (!best || dist < best.dist) best = { row: r, col: ((c % GRID.nlon) + GRID.nlon) % GRID.nlon, dist };
    }
  }
  if (!best) return { ...base, fallbackToLand: false, fallbackDeg: 0 };
  return { row: best.row, col: best.col, fallbackToLand: true, fallbackDeg: Math.round(best.dist * 111 * 10) / 10 };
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

/** Read one value from a specific slice. Returns null for missing / no slice. */
export function readCell(varName, scenario, periodKey, pct, row, col) {
  const meta = getSliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const idx = row * GRID.nlon + col;
  const buf = Buffer.allocUnsafe(2);
  fs.readSync(fdFor(meta), buf, 0, 2, meta.offset + idx * 2);
  const q = buf.readInt16LE(0);
  if (q === -32768) return null;
  return meta.zero + q * meta.scale;
}

/** Read an entire grid slice as Float32Array (row-major, row 0 = southernmost). */
const gridCache = new Map();
export function readGrid(varName, scenario, periodKey, pct = 'median') {
  const meta = getSliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const key = `${varName}|${scenario}|${periodKey}|${pct}`;
  if (gridCache.has(key)) return gridCache.get(key);
  const buf = Buffer.allocUnsafe(meta.nbytes);
  fs.readSync(fdFor(meta), buf, 0, meta.nbytes, meta.offset);
  const out = new Float32Array(buf.length / 2);
  for (let i = 0; i < out.length; i++) {
    const q = buf.readInt16LE(i * 2);
    out[i] = q === -32768 ? NaN : meta.zero + q * meta.scale;
  }
  if (gridCache.size > 24) {
    const first = gridCache.keys().next().value;
    gridCache.delete(first);
  }
  gridCache.set(key, out);
  return out;
}

/** Extract all anchor values for one location into a small object for the research cache. */
export function extractLocation(lat, lon) {
  const picked = pickClimateCell(lat, lon);
  const { row, col } = picked;
  const out = {};
  for (const [varName, v] of Object.entries(manifest.vars)) {
    if (varName.startsWith('score_')) continue;
    out[varName] = {};
    const pcts = [...new Set(Object.keys(v.slices).map((s) => s.split('|').pop()))];
    for (const pct of pcts) {
      out[varName][pct] = {};
      const base = readCell(varName, 'baseline', '', pct, row, col);
      for (const sc of SCENARIOS) {
        const series = { base };
        for (const [label, key] of Object.entries(PERIODS)) {
          // Keys in manifest use the period START/END label or short key? bake_grids stores short key
          series[key] = readCell(varName, sc, key, pct, row, col);
        }
        out[varName][pct][sc] = series;
      }
    }
  }
  out.meta = {
    row, col,
    sampleVersion: 2,
    fallbackToLand: Boolean(picked.fallbackToLand),
    fallbackDeg: picked.fallbackDeg || 0,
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
