/**
 * Native 0.25° NEX-GDDP-CMIP6 / CCKP heat-day point lookup.
 *
 * The core baked archive is 0.5° (created by subsampling the 0.25° CCKP grids). That is too
 * coarse for threshold-day metrics near cell boundaries: Konya, for example, fell into a cooler
 * neighbouring 0.25° cell and showed far too few days ≥35/40°C. This module reads compressed
 * native-0.25° hd30/hd35/hd40 slices and bilinearly interpolates the four surrounding cells at the
 * exact query coordinate. If the archive is absent it returns null and callers fall back to the
 * 0.5° bundle values (disclosed in climate.meta.heatSampling).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { sampleTile, tilesAvailable } from './climateTiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const BIN = path.join(DATA, 'heat_0p25.bin');
const MAN = path.join(DATA, 'heat_0p25_manifest.json');

let loaded = false;
let manifest = null;
let fd = null;
let available = false;

function init() {
  if (loaded) return available;
  loaded = true;
  try {
    if (!fs.existsSync(MAN) || !fs.existsSync(BIN)) return false;
    manifest = JSON.parse(fs.readFileSync(MAN, 'utf8'));
    fd = fs.openSync(BIN, 'r');
    available = Boolean(manifest?.grid && manifest?.vars);
  } catch (e) {
    console.warn('heat_0p25 archive unavailable:', e?.message || e);
    available = false;
    manifest = null;
    fd = null;
  }
  return available;
}

export function heatHighResAvailable() {
  return tilesAvailable() || init();
}

function sliceMeta(varName, scenario, periodKey, pct) {
  if (!init()) return null;
  const v = manifest.vars?.[varName];
  if (!v) return null;
  const key = scenario === 'baseline' ? `baseline|${pct}` : `${scenario}|${periodKey}|${pct}`;
  return v.slices?.[key] || null;
}

function validVal(q, scale) {
  return q === 65535 ? null : q * scale;
}

/**
 * Bilinear point sample from a native 0.25° heat slice. Returns null if the archive/slice is
 * unavailable or all four surrounding cells are missing.
 */
export function sampleHeatHighRes(varName, scenario, periodKey, pct, lat, lon) {
  const tiled = sampleTile(varName, scenario === 'baseline' ? `baseline|${pct}` : `${scenario}|${periodKey}|${pct}`, lat, lon);
  if (tiled !== undefined) return tiled;
  return sampleHeatGrid(varName, scenario, periodKey, pct, lat, lon);
}

/** Original whole-grid path: fallback outside the tile archive, and the reference for tests. */
export function sampleHeatGrid(varName, scenario, periodKey, pct, lat, lon) {
  const meta = sliceMeta(varName, scenario, periodKey, pct);
  if (!meta) return null;
  const grid = manifest.grid;
  const la = Math.max(-89.9999, Math.min(89.9999, Number(lat)));
  const lo = ((Number(lon) + 180) % 360 + 360) % 360 - 180;
  const fi = (la - grid.lat_min) / grid.res;
  const fj = (lo - grid.lon_min) / grid.res;
  const i0 = Math.max(0, Math.min(grid.nlat - 1, Math.floor(fi)));
  const i1 = Math.min(grid.nlat - 1, i0 + 1);
  const j0 = ((Math.floor(fj) % grid.nlon) + grid.nlon) % grid.nlon;
  const j1 = (j0 + 1) % grid.nlon;
  const di = Math.max(0, Math.min(1, fi - i0));
  const dj = Math.max(0, Math.min(1, fj - Math.floor(fj)));
  const comp = Buffer.allocUnsafe(meta.clen);
  fs.readSync(fd, comp, 0, meta.clen, meta.offset);
  const raw = zlib.inflateSync(comp);
  const at = (r, c) => {
    const idx = (r * grid.nlon + c) * 2;
    return validVal(raw.readUInt16LE(idx), meta.scale);
  };
  const v00 = at(i0, j0), v10 = at(i1, j0), v01 = at(i0, j1), v11 = at(i1, j1);
  const weights = [
    [v00, (1 - di) * (1 - dj)],
    [v10, di * (1 - dj)],
    [v01, (1 - di) * dj],
    [v11, di * dj],
  ];
  let sum = 0, wsum = 0;
  for (const [v, w] of weights) {
    if (v === null) continue;
    sum += v * w;
    wsum += w;
  }
  if (wsum <= 0) return null;
  return sum / wsum;
}

export function heatHighResInfo() {
  if (!init()) return null;
  return { grid: manifest.grid, source: manifest.source, archive: 'heat_0p25.bin', sampling: 'bilinear on native 0.25° grid' };
}
