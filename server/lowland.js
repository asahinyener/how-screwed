/**
 * How much land around a place the sea can reach.
 *
 * One pin says little about a coastal town: Plymouth's centre is 31 m up while its waterfront is at sea level.
 * We read public terrain tiles (AWS Terrain Tiles, ~100 m pixels) within 10 km and work out, for each water
 * level, how many km² are below it AND connected to the sea. Defences are not known, so none are assumed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { cycloneChance } from './extreme.js';
import { lookupCoastalExtremes } from './coastalContext.js';
import { interp } from './scoring.js';
import { heights, terrain, tileUrl } from '../shared/terrain.js';

const DIR = process.env.CACHE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'cache');
const Z = 10, N = 2 ** Z, RADIUS = 10, STEP = 0.25, MAX = 12;
const VERSION = 2; // 2: US squares stored in feet are converted
const US = (lat, lon) => lat > 23 && lat < 51 && lon > -127 && lon < -65;
/** Results saved before the feet fix are wrong in the US only. */
export const lowlandIsOld = (low, lat, lon) => Boolean(low) && low.v !== VERSION && US(lat, lon);
const mem = new Map();

const read = async (z, x, y) => {
  const res = await fetch(tileUrl(z, x, y), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`terrain ${res.status}`);
  return heights(PNG.sync.read(Buffer.from(await res.arrayBuffer())).data);
};
const tile = async (x, y) => (y < 0 || y >= N ? null : terrain(read, Z, ((x % N) + N) % N, y));

/** Cumulative km² reachable by the sea at 0, 0.25 … 12 m; null when terrain could not be read. */
export async function lowlandAround(lat, lon) {
  const key = `${lat.toFixed(3)}_${lon.toFixed(3)}`, file = path.join(DIR, `lowland_${key}.json`);
  if (mem.has(key)) return mem.get(key);
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); if (!lowlandIsOld(v, lat, lon)) { mem.set(key, v); return v; } } catch { /* not cached yet */ }
  try {
    const r = (lat * Math.PI) / 180, px = ((lon + 180) / 360) * N * 256, py = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * N * 256;
    const kmPx = (40075.017 * Math.cos(r)) / (N * 256), R = Math.ceil(RADIUS / kmPx), W = 2 * R + 1, x0 = Math.floor(px) - R, y0 = Math.floor(py) - R;
    const jobs = [];
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + W) / 256); ty++) for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W) / 256); tx++) jobs.push(tile(tx, ty).then((d) => [tx, ty, d]));
    const tiles = new Map((await Promise.all(jobs)).map(([x, y, d]) => [`${x},${y}`, d]));
    const el = new Float32Array(W * W).fill(9999);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      if ((i - R) ** 2 + (j - R) ** 2 > R * R) continue;
      const X = x0 + i, Y = y0 + j, d = tiles.get(`${Math.floor(X / 256)},${Math.floor(Y / 256)}`);
      if (!d) continue;
      el[j * W + i] = d[(Y & 255) * 256 + (X & 255)];
    }
    // Flood outward from the sea, lowest barrier first: each cell gets the level at which water reaches it.
    const levels = MAX / STEP + 1, buckets = Array.from({ length: levels }, () => []), seen = new Uint8Array(W * W), km2 = new Array(levels).fill(0);
    for (let k = 0; k < el.length; k++) if (el[k] <= 0) { seen[k] = 1; buckets[0].push(k); }
    for (let b = 0; b < levels; b++) for (let q = 0; q < buckets[b].length; q++) {
      const k = buckets[b][q];
      if (el[k] > 0) km2[b] += kmPx * kmPx;
      for (const n of [k % W ? k - 1 : -1, (k + 1) % W ? k + 1 : -1, k - W, k + W]) {
        if (n < 0 || n >= el.length || seen[n]) continue;
        const need = Math.max(b, Math.ceil(el[n] / STEP));
        if (need < levels) { seen[n] = 1; buckets[need].push(n); }
      }
    }
    for (let b = 1; b < levels; b++) km2[b] += km2[b - 1];
    const out = { v: VERSION, step: STEP, radiusKm: RADIUS, km2: km2.map((v) => Math.round(v * 100) / 100) };
    mem.set(key, out); if (mem.size > 1000) mem.delete(mem.keys().next().value);
    try { fs.writeFileSync(file, JSON.stringify(out)); } catch { /* read-only disk */ }
    return out;
  } catch { return null; }
}

export const landBelow = (low, level) => (low ? interp(level, low.km2.map((v, i) => [i * low.step, v])) : null);

/**
 * The surge model misses most hurricane surge (short record, coarse winds). In cyclone regions we therefore use at
 * least the 1.5 m surge freeboard already used by coastalScore(), and a spread of at least 0.3 m per e-fold, close to
 * tide-gauge fits such as New York's, so floods are neither missed nor claimed to become yearly too soon.
 *
 * Modelled 1-in-10 and 1-in-100-year sea flood levels near a place, metres above mean sea level. */
const esl = new Map();
export function stormLevels(lat, lon) {
  const key = `${lat},${lon}`;
  if (!esl.has(key)) {
    const e = lookupCoastalExtremes({ lat, lon, scenario: 'ssp245', year: 2020 })?.returnPeriods;
    esl.set(key, Number.isFinite(e?.rp100?.baseline) && Number.isFinite(e?.rp10?.baseline) ? (cycloneChance(lat, lon) ? { rp100: Math.max(1.5, e.rp100.baseline), scale: Math.max(0.3, (e.rp100.baseline - e.rp10.baseline) / Math.LN10), cyclone: true } : { rp100: e.rp100.baseline, scale: Math.max(0.06, (e.rp100.baseline - e.rp10.baseline) / Math.LN10) }) : null);
    if (esl.size > 1000) esl.delete(esl.keys().next().value);
  }
  return esl.get(key);
}

/** Average years between floods as high as today's 1-in-100-year one once the sea is `rise` m higher (Gumbel tail). */
export function returnYears(storm, rise) {
  if (!storm) return null;
  return 100 * Math.exp(-Math.max(0, rise) / storm.scale);
}

/** 0–100 for the shoreline around a place, not only its pin. */
export const shoreScore = (km2) => interp(km2, [[0, 0], [0.3, 20], [1, 35], [3, 50], [8, 63], [20, 76], [50, 88], [120, 100]]);
