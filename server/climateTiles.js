/**
 * Fast point lookups in the native 0.25° archives.
 *
 * climate_0p25.bin / heat_0p25.bin store 459 whole-globe grids, so one new place used to inflate all of
 * them (~1 s of blocking CPU). scripts/bake_tiles.py re-tiles the same integers so a place needs one
 * ~23 KB tile. Bilinear maths is unchanged; scripts/test_fields.mjs asserts identical values.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
let man = null;
let fds = [];
try {
  man = JSON.parse(fs.readFileSync(path.join(DATA, 'climate_tiles.json'), 'utf8'));
  fds = [0, 1].map((i) => fs.openSync(path.join(DATA, `climate_tiles_${i}.bin`), 'r'));
} catch { man = null; }

export const tilesAvailable = () => Boolean(man);

const cache = new Map();
const MAX_TILES = 48; // ~75 KB each once inflated

function tileAt(ti, tj) {
  const id = ti * 180 + tj;
  const hit = cache.get(id);
  if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
  const entry = man.index[id];
  if (!entry) return null;
  const [file, offset, len] = entry;
  const comp = Buffer.allocUnsafe(len);
  fs.readSync(fds[file], comp, 0, len, offset);
  const raw = zlib.inflateSync(comp);
  const n = raw.length / 2;
  const out = new Uint16Array(n);
  for (let s = 0; s < n; s += 81) {
    let q = 0;
    for (let i = s; i < s + 81; i++) { q = (q + raw[i] + raw[i + n] * 256) & 0xffff; out[i] = q; }
  }
  if (cache.size >= MAX_TILES) cache.delete(cache.keys().next().value);
  cache.set(id, out);
  return out;
}

/** Bilinear sample; undefined = not in the tile archive (caller may fall back), null = missing data. */
export function sampleTile(varName, sliceKey, lat, lon) {
  if (!man) return undefined;
  const meta = man.slices[`${varName}|${sliceKey}`];
  if (!meta) return undefined;
  const la = Math.max(-89.9999, Math.min(89.9999, Number(lat)));
  const lo = ((Number(lon) + 180) % 360 + 360) % 360 - 180;
  const fi = (la + 90) / 0.25, fj = (lo + 180) / 0.25;
  const i0 = Math.min(719, Math.floor(fi)), j0 = Math.floor(fj) % 1440;
  const tile = tileAt(i0 >> 3, j0 >> 3);
  if (!tile) return undefined;
  const di = Math.max(0, Math.min(1, fi - i0)), dj = Math.max(0, Math.min(1, fj - Math.floor(fj)));
  const o = meta[0] * 81 + (i0 & 7) * 9 + (j0 & 7);
  let sum = 0, wsum = 0;
  for (const [k, w] of [[o, (1 - di) * (1 - dj)], [o + 9, di * (1 - dj)], [o + 1, (1 - di) * dj], [o + 10, di * dj]]) {
    const q = tile[k];
    if (q === 65535) continue;
    sum += (meta[2] + q * meta[1]) * w;
    wsum += w;
  }
  return wsum > 0 ? sum / wsum : null;
}
