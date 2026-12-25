/**
 * Terrain heights from the public AWS Terrain Tiles, in metres.
 *
 * Some squares along the US coast (Miami, Tampa, Norfolk …) are stored in feet, but not at every zoom. That puts low land
 * three times too high and hides floods. In the US each tile is therefore compared, block by block, with zoom 11,
 * and blocks about 3.28 times too high are converted.
 */
export const tileUrl = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const S = 256, B = 32, REF = 11;
const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];

/** RGBA pixels of a terrain tile to metres. */
export function heights(px) {
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  return h;
}
export function mayBeFeet(z, x, y) {
  if (z !== 10 && z < 12) return false;
  const n = 2 ** z, lon = (x / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return lat > 24 && lat < 50 && lon > -126 && lon < -66;
}
/** Converts blocks stored in feet, in place. `ref` holds the same area from zoom 11. Returns how many were converted. */
export function feetToMetres(h, ref) {
  const n = S / B, state = new Int8Array(n * n); // 1 feet, -1 fine, 0 cannot tell (sea)
  for (let b = 0; b < state.length; b++) {
    const own = [], other = [], ratio = [];
    for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const k = (((b / n) | 0) * B + j) * S + (b % n) * B + i;
      if (h[k] > 0.5 && ref[k] > 0.5) { own.push(h[k]); other.push(ref[k]); ratio.push(h[k] / ref[k]); }
    }
    if (own.length < 60) continue;
    const r = median(ratio);
    state[b] = r > 2.4 && r < 4.4 && median(own) - median(other) > 1.5 ? 1 : -1;
  }
  const feet = state.filter((s) => s === 1).length, known = state.filter(Boolean).length;
  if (!feet) return 0;
  for (let k = 0; k < h.length; k++) { const s = state[((k / S / B) | 0) * n + (((k % S) / B) | 0)]; if (s === 1 || (!s && feet * 2 > known)) h[k] *= 0.3048; }
  return feet;
}
/** One tile in metres. `get(z, x, y)` returns its heights, or throws. */
export async function terrain(get, z, x, y) {
  if (!mayBeFeet(z, x, y)) return get(z, x, y);
  const ref = new Float32Array(S * S);
  const reference = async () => {
    if (z === 10) return Promise.all([0, 1, 2, 3].map(async (q) => { const a = q & 1, b = q >> 1, d = await get(REF, x * 2 + a, y * 2 + b); for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) ref[(b * 128 + j) * S + a * 128 + i] = d[j * 2 * S + i * 2]; }));
    const k = 2 ** (z - REF), X = Math.floor(x / k), Y = Math.floor(y / k), d = await get(REF, X, Y), w = S / k;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) ref[j * S + i] = d[Math.floor((y - Y * k) * w + j / k) * S + Math.floor((x - X * k) * w + i / k)];
  };
  const [h, ok] = await Promise.all([get(z, x, y), reference().then(() => true, () => false)]);
  if (ok) feetToMetres(h, ref);
  return h;
}
