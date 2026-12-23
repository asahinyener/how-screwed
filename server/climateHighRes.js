/**
 * Native 0.25° CCKP/NEX-GDDP-CMIP6 climate point lookup (medians).
 *
 * The original 0.5° archive was built by point-subsampling every other native 0.25° cell.
 * That produced large cell-boundary errors (up to several °C / 40% for threshold days, dry
 * spells, heavy rain and local-relative extremes). This module reads the compressed
 * tiles, or the archive `server/data/climate_0p25.bin` where it exists (not in git, see CLIMATE_0P25.md), and bilinearly samples the four surrounding native
 * 0.25° cells at the query point. Heat days have their own archive (heat_0p25.bin) with
 * p10/median/p90; this archive supplies native medians for the rest of the report variables.
 *
 * Encoding: uint16-le quantised values, horizontally delta-encoded modulo 65536 per row,
 * zlib-compressed per slice. 65535 is missing. Each sample decodes only the two grid rows it
 * needs, so point lookups stay fast. If the archive is absent every sampler returns null and
 * callers fall back to the 0.5° archive.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { sampleTile, tilesAvailable } from './climateTiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const BIN = path.join(DATA, 'climate_0p25.bin');
const MAN = path.join(DATA, 'climate_0p25_manifest.json');

let loaded = false;
let manifest = null;
let fd = null;
let available = false;
const rawCache = new Map();
const MAX_CACHE = 16;

function init() {
  if (loaded) return available;
  loaded = true;
  try {
    if (!fs.existsSync(MAN) || !fs.existsSync(BIN)) return false;
    manifest = JSON.parse(fs.readFileSync(MAN, 'utf8'));
    fd = fs.openSync(BIN, 'r');
    available = Boolean(manifest?.grid && manifest?.vars);
  } catch (e) {
    console.warn('climate_0p25 archive unavailable:', e?.message || e);
    available = false;
    manifest = null;
    fd = null;
  }
  return available;
}

export function climateHighResAvailable() {
  return tilesAvailable() || init();
}

const VARS = ['tas', 'tr', 'wbt', 'spei12', 'cdd', 'pr', 'rx5day', 'rx1day', 'txx', 'r20mm', 'cwd', 'hi35', 'hi39', 'tx95p', 'wsdi', 'r95p', 'gsl', 'fd'];
export function climateHighResVars() {
  return climateHighResAvailable() ? VARS : [];
}

function sliceMeta(varName, scenario, periodKey, pct = 'median') {
  if (!init()) return null;
  const v = manifest.vars?.[varName];
  if (!v) return null;
  const key = scenario === 'baseline' ? `baseline|${pct}` : `${scenario}|${periodKey}|${pct}`;
  return v.slices?.[key] || null;
}

function inflateSlice(key, meta) {
  if (rawCache.has(key)) {
    const hit = rawCache.get(key);
    rawCache.delete(key);
    rawCache.set(key, hit);
    return hit;
  }
  const comp = Buffer.allocUnsafe(meta.clen);
  fs.readSync(fd, comp, 0, meta.clen, meta.offset);
  const raw = zlib.inflateSync(comp);
  if (rawCache.size >= MAX_CACHE) rawCache.delete(rawCache.keys().next().value);
  rawCache.set(key, raw);
  return raw;
}

/** Decode one row only up to the two target columns. Returns [valueAtJ0, valueAtJ1]. */
function rowValues(raw, grid, meta, row, j0, j1) {
  const missing = meta.missing ?? 65535;
  const nlon = grid.nlon;
  const base = row * nlon;
  const maxCol = Math.max(j0, j1);
  let prev = 0;
  let v0 = null;
  let v1 = null;
  for (let c = 0; c <= maxCol; c++) {
    const d = raw.readUInt16LE((base + c) * 2);
    let q;
    if (c === 0) q = d;
    else if (d === missing) q = missing;
    else q = (d - 32768 + prev) & 0xffff;
    prev = q;
    if (c === j0 || c === j1) {
      const val = q === missing ? null : (meta.valueOffset || 0) + q * meta.scale;
      if (c === j0) v0 = val;
      if (c === j1) v1 = val;
    }
  }
  return [v0, v1];
}

/**
 * Bilinear point sample from a native 0.25° climate slice. Returns null if unavailable or
 * all four surrounding cells are missing.
 */
export function sampleClimateHighRes(varName, scenario, periodKey, pct, lat, lon) {
  const tiled = sampleTile(varName, scenario === 'baseline' ? `baseline|${pct || 'median'}` : `${scenario}|${periodKey}|${pct || 'median'}`, lat, lon);
  if (tiled !== undefined) return tiled;
  return sampleClimateGrid(varName, scenario, periodKey, pct, lat, lon);
}

/** Original whole-grid path: fallback outside the tile archive, and the reference for tests. */
export function sampleClimateGrid(varName, scenario, periodKey, pct, lat, lon) {
  const meta = sliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const grid = manifest.grid;
  const key = `${varName}|${scenario}|${periodKey || ''}|${pct || 'median'}`;
  const raw = inflateSlice(key, meta);
  const la = Math.max(-89.9999, Math.min(89.9999, Number(lat)));
  const lo = ((Number(lon) + 180) % 360 + 360) % 360 - 180;
  const fi = (la - grid.lat_min) / grid.res;
  const fj = (lo - grid.lon_min) / grid.res;
  const i0 = Math.max(0, Math.min(grid.nlat - 1, Math.floor(fi)));
  const i1 = Math.min(grid.nlat - 1, i0 + 1);
  const jf = Math.floor(fj);
  const j0 = ((jf % grid.nlon) + grid.nlon) % grid.nlon;
  const j1 = (j0 + 1) % grid.nlon;
  const di = Math.max(0, Math.min(1, fi - i0));
  const dj = Math.max(0, Math.min(1, fj - jf));
  const [a00, a01] = rowValues(raw, grid, meta, i0, j0, j1);
  const [a10, a11] = i1 === i0 ? [a00, a01] : rowValues(raw, grid, meta, i1, j0, j1);
  const weights = [
    [a00, (1 - di) * (1 - dj)],
    [a10, di * (1 - dj)],
    [a01, (1 - di) * dj],
    [a11, di * dj],
  ];
  let sum = 0;
  let wsum = 0;
  for (const [v, w] of weights) {
    if (v === null) continue;
    sum += v * w;
    wsum += w;
  }
  if (wsum <= 0) return null;
  return sum / wsum;
}

export function climateHighResInfo() {
  if (!init()) return null;
  return {
    grid: manifest.grid,
    source: manifest.source,
    archive: 'climate_0p25.bin',
    sampling: 'bilinear on native 0.25° grid (medians)',
    vars: Object.keys(manifest.vars || {}),
  };
}
