/** The pictures in the video: real satellite photos of the place, and the danger painted onto them step by step. Plain canvas, no WebGL. */
import { demTile } from './dem';
import { SAT_MAX, satTile } from './satellite';

export const W = 1080, H = 1920, FX = W / 2, FY = 800; // the place sits above the middle, clear of the words
const PW = W / 2, PH = H / 2, STEPS = 6; // dangers are painted at half size and scaled up smoothly
export type Look = 'heat' | 'sea' | 'fire' | 'dry' | 'rain' | 'storm' | 'none';
/** `frames` grow from first signs to full strength. `drift` is a cloud layer that moves over the photo. */
export interface Danger { frames: HTMLCanvasElement[]; drift?: HTMLCanvasElement; spin?: boolean }

const sheet = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })!] as const; };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const step = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a)); return u * u * (3 - 2 * u); };

/** Smooth random hills, 0 to 1. */
const dice = (x: number, y: number) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const hill = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (dice(i, j) * (1 - a) + dice(i + 1, j) * a) * (1 - b) + (dice(i, j + 1) * (1 - a) + dice(i + 1, j + 1) * a) * b; };
const hills = (x: number, y: number, octaves = 5) => { let s = 0, k = 0.5, n = 0; for (let o = 0; o < octaves; o++) { s += hill(x, y) * k; n += k; k *= 0.52; x = x * 2.03 + 17; y = y * 2.03 + 31; } return s / n; };

/** Aborts with `signal`, or by itself after `ms`, so one slow server never holds up the video. */
const within = (signal: AbortSignal, ms: number) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); signal.addEventListener('abort', () => { clearTimeout(t); c.abort(); }, { once: true }); return c.signal; };
async function tile(url: string, signal: AbortSignal): Promise<ImageBitmap | null> {
  for (let go = 0; go < 2; go++) try {
    const r = await fetch(url, { signal: within(signal, 6000) });
    if (r.ok && r.headers.get('content-type')?.startsWith('image/')) return await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    if (r.status === 404) return null;
  } catch { if (signal.aborted) return null; }
  return null;
}
/** Map tiles joined into one picture with (lat, lon) at (fx, fy). `zoom` sets the scale, `tz` which tiles are used. Null when too many are missing. */
async function mosaic(load: (z: number, x: number, y: number, signal: AbortSignal) => Promise<ImageBitmap | HTMLCanvasElement | null>, lat: number, lon: number, zoom: number, tz: number, [w, h, fx, fy]: number[], signal: AbortSignal) {
  const s = 256 * 2 ** (zoom - tz), n = 2 ** tz, r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const x0 = ((lon + 180) / 360) * n * s - fx, y0 = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * s - fy;
  const [c, g] = sheet(w, h), jobs: (() => Promise<void>)[] = []; let bad = 0;
  signal = within(signal, 15000);
  g.imageSmoothingQuality = 'high';
  for (let j = Math.floor(y0 / s); j * s < y0 + h; j++) for (let i = Math.floor(x0 / s); i * s < x0 + w; i++) {
    if (j < 0 || j >= n) continue;
    jobs.push(async () => { const t = await load(tz, ((i % n) + n) % n, j, signal); if (!t) { bad++; return; } const a = Math.round(i * s - x0), b = Math.round(j * s - y0); g.drawImage(t, a, b, Math.round((i + 1) * s - x0) - a, Math.round((j + 1) * s - y0) - b); if ('close' in t) t.close(); });
  }
  const total = jobs.length;
  await Promise.all(Array.from({ length: 10 }, async () => { for (let q = jobs.shift(); q; q = jobs.shift()) { if (signal.aborted) { bad += jobs.length + 1; return; } await q(); } }));
  return bad > total * 0.15 || !total ? null : c;
}

/** The mosaic is dark and flat. Each photo is stretched to daylight, then all get the same film colours: cool shadows, warm light. */
function grade(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!, im = g.getImageData(0, 0, W, H), p = im.data, count = new Uint32Array(256);
  for (let o = 0; o < p.length; o += 64) count[(p[o] * 54 + p[o + 1] * 183 + p[o + 2] * 19) >> 8]++;
  const total = p.length / 64, cut = (q: number) => { let s = 0, i = 0; while (i < 255 && (s += count[i]) < total * q) i++; return i; };
  const lo = cut(0.01) * 0.8, gain = Math.max(1, Math.min(2.6, 224 / Math.max(1, cut(0.97) - lo)));
  // Tone is set by brightness, so bright sand keeps its colour instead of burning out.
  const tone = new Float32Array(256); for (let i = 0; i < 256; i++) { const v = Math.max(0, (i - lo) * gain) / 255; tone[i] = v < 0.55 ? v : 0.55 + 0.37 * (1 - Math.exp((0.55 - v) / 0.4)); }
  for (let o = 0; o < p.length; o += 4) {
    const l0 = (p[o] * 54 + p[o + 1] * 183 + p[o + 2] * 19) >> 8, l = tone[l0], k = l / Math.max(1, l0), sat = 1.32 - 0.55 * step(0.5, 0.9, l);
    let r = l + (p[o] * k - l) * sat, v = l + (p[o + 1] * k - l) * sat, b = l + (p[o + 2] * k - l) * sat;
    const leaf = Math.max(0, v - Math.max(r, b)), deep = Math.max(0, b - Math.max(r, v) - 0.05), shoal = Math.max(0, Math.min(v, b) - r - 0.18); // the mosaic's greens and seas are too loud
    r += leaf * 0.3 + shoal * 0.5; v += deep * 0.12 - leaf * 0.2 - shoal * 0.12; b -= deep * 0.55 + shoal * 0.15;
    p[o] = 255 * (r + 0.03 * l - 0.01); p[o + 1] = 255 * (v + 0.002); p[o + 2] = 255 * (b + 0.03 * (1 - l) - 0.02 * l);
  }
  g.putImageData(im, 0, 0); return c;
}
/** True when two satellite passes meet in a straight line across the photo, one bright and one dark. */
export function seam(c: HTMLCanvasElement) {
  const n = 160, [, g] = sheet(n, n); g.drawImage(c, 0, 0, n, n); const p = g.getImageData(0, 0, n, n).data, lum = (x: number, y: number) => p[(y * n + x) * 4 + 1];
  for (const flip of [false, true]) for (let j = 6; j < n - 6; j++) { let all = 0, same = 0; for (let i = 0; i < n; i++) { let d = 0; for (let k = 1; k <= 3; k++) d += flip ? lum(j + k, i) - lum(j - k, i) : lum(i, j + k) - lum(i, j - k); all += d / 3; same += Math.sign(d); } if (Math.abs(all) / n > 22 && Math.abs(same) / n > 0.72) return true; }
  return false;
}
export async function photo(lat: number, lon: number, zoom: number, signal: AbortSignal) {
  const c = await mosaic((z, x, y, stop) => tile(satTile(z, x, y), stop), lat, lon, zoom, Math.min(SAT_MAX, zoom), [W, H, FX, FY], signal);
  return c && grade(c);
}

function blur(a: Float32Array, r: number) {
  const b = new Float32Array(a.length), n = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < PH; y++) { let s = 0; const o = y * PW; for (let x = -r; x <= r; x++) s += a[o + Math.max(0, x)]; for (let x = 0; x < PW; x++) { b[o + x] = s / n; s += a[o + Math.min(PW - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < PW; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, y) * PW + x]; for (let y = 0; y < PH; y++) { a[y * PW + x] = s / n; s += b[Math.min(PH - 1, y + r + 1) * PW + x] - b[Math.max(0, y - r) * PW + x]; } }
  }
  return a;
}
type Paint = (o: number, x: number, y: number, out: Uint8ClampedArray, q: number) => void;
const paint = (f: Paint) => { const [c, g] = sheet(PW, PH), im = g.createImageData(PW, PH); for (let y = 0, o = 0; y < PH; y++) for (let x = 0; x < PW; x++, o++) f(o, x, y, im.data, o * 4); g.putImageData(im, 0, 0); return c; };
const put = (d: Uint8ClampedArray, q: number, r: number, g: number, b: number, a: number) => { d[q] = r; d[q + 1] = g; d[q + 2] = b; d[q + 3] = 255 * a; };

/** Paints one danger on a photo. `power` (0 to 1) comes from its score; `level` is the flood height in metres. */
export async function danger(look: Look, base: HTMLCanvasElement, at: { lat: number; lon: number; zoom: number }, power: number, level: number, signal: AbortSignal): Promise<Danger> {
  if (look === 'none') return { frames: [] };
  if (look === 'rain' || look === 'storm') return { frames: [], drift: clouds(look), spin: look === 'storm' };
  const n = PW * PH, list = [...Array(STEPS)].map((_, i) => (i + 1) / STEPS);
  if (look === 'sea') {
    const dem = await mosaic((z, x, y) => demTile(z, x, y).catch(() => null), at.lat, at.lon, at.zoom - 1, at.zoom - 1, [PW, PH, FX / 2, FY / 2], signal);
    if (!dem) return { frames: [] };
    const p = dem.getContext('2d')!.getImageData(0, 0, PW, PH).data, up = new Float32Array(n); for (let o = 0; o < n; o++) up[o] = p[o * 4 + 3] < 255 ? 9999 : p[o * 4] * 256 + p[o * 4 + 1] + p[o * 4 + 2] / 256 - 32768;
    const [, g] = sheet(PW, PH); g.drawImage(base, 0, 0, PW, PH); const c = g.getImageData(0, 0, PW, PH).data; // the height data has gaps at sea, the photo does not
    const blue = new Float32Array(n); for (let o = 0; o < n; o++) blue[o] = Math.min(c[o * 4 + 1], c[o * 4 + 2]) - c[o * 4];
    blur(blue, 5); for (let o = 0; o < n; o++) if (blue[o] > 15 && up[o] < 30) up[o] = Math.min(up[o], 0);
    return { frames: list.map((k) => {
      const wet = new Float32Array(n), top = level * k; for (let o = 0; o < n; o++) wet[o] = up[o] <= top ? 1 : 0;
      blur(wet, 2);
      return paint((o, x, y, d, q) => { const m = wet[o], a = step(0.42, 0.62, m), foam = a * (1 - step(0.56, 0.82, m)) * 0.62, s = hills(x / 26, y / 15, 3) * 26; put(d, q, 6 + s + 190 * foam, 88 + s + 140 * foam, 120 + s + 116 * foam, a * (0.74 + 0.24 * foam)); });
    }) };
  }
  const [, g] = sheet(PW, PH); g.drawImage(base, 0, 0, PW, PH);
  const p = g.getImageData(0, 0, PW, PH).data, lum = new Float32Array(n), green = new Float32Array(n), water = new Float32Array(n);
  for (let o = 0; o < n; o++) { const r = p[o * 4] / 255, v = p[o * 4 + 1] / 255, b = p[o * 4 + 2] / 255; lum[o] = r * 0.3 + v * 0.6 + b * 0.1; green[o] = step(-0.02, 0.05, v - Math.max(r, b)); water[o] = step(0.02, 0.09, b - r) * step(0.5, 0.3, lum[o]); }
  if (look === 'heat') {
    const hot = new Float32Array(n); for (let o = 0; o < n; o++) hot[o] = clamp(0.34 + lum[o] * 0.85 - green[o] * 0.22) * (1 - water[o]);
    blur(hot, 3);
    return { frames: list.map((k) => paint((o, x, y, d, q) => {
      const h = clamp(hot[o] * 1.1 + (hills(x / 90, y / 90, 3) - 0.5) * 0.35) * step(0, 0.5, k * 1.5 - (1 - hot[o])) * (0.55 + 0.45 * power);
      const u = step(0.25, 0.6, h), w = step(0.6, 0.95, h); put(d, q, 214 + 41 * u, 40 + 62 * u + 110 * w, 52 - 24 * u + 60 * w, h * 0.78 * k ** 0.5);
    })) };
  }
  if (look === 'fire') {
    blur(green, 2);
    const spots = new Float32Array(n);
    for (let y = 0, o = 0; y < PH; y++) for (let x = 0; x < PW; x++, o++) spots[o] = hills(x / 46, y / 46, 5);
    const wood = (o: number) => step(0.25, 0.6, green[o]) * step(0.5, 0.36, lum[o]);
    return { frames: list.map((k) => { const edge = 0.74 - 0.2 * k * (0.5 + 0.5 * power); return paint((o, _x, _y, d, q) => {
      const v = spots[o], f = wood(o), burnt = step(edge, edge + 0.015, v) * f, front = burnt * (1 - step(edge + 0.018, edge + 0.075, v)), halo = step(edge - 0.07, edge, v) * (1 - burnt) * f * 0.5, a = Math.max(burnt * 0.86, halo);
      put(d, q, 24 + 231 * Math.max(front, halo > 0 ? 1 : 0), 18 + 150 * front + (halo > 0 ? 78 * (1 - front) : 0), 16 + 40 * front, a);
    }); }) };
  }
  // Drought: whatever is green turns to straw, patch by patch.
  blur(green, 1);
  return { frames: list.map((k) => paint((o, x, y, d, q) => { const a = step(0, 0.35, k * 1.35 - hills(x / 70, y / 70, 4)) * (1 - water[o]) * (0.35 + 0.5 * green[o]) * (0.7 + 0.3 * power), l = Math.min(1.02, 0.5 + lum[o] * 0.85); put(d, q, 214 * l, 166 * l, 98 * l, a); })) };
}

function clouds(look: 'rain' | 'storm') {
  const S = 640, [c, g] = sheet(S, S), im = g.createImageData(S, S), d = im.data;
  for (let y = 0, q = 0; y < S; y++) for (let x = 0; x < S; x++, q += 4) {
    const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2), r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    if (look === 'storm') {
      // Cloud noise wound around a clear eye, denser towards it.
      const wind = th + 2.6 * Math.log(r + 0.06), u = r * Math.cos(wind), v = r * Math.sin(wind), n = hills(u * 4.2 + 20, v * 4.2 + 20, 6), fine = hills(u * 13 + 60, v * 13 + 60, 4), wide = hills(u * 1.7 + 5, v * 1.7 + 5, 3);
      const core = step(0.62, 0.2, r + (wide - 0.5) * 0.3), arms = step(0.2 + r * 0.34, 0.5 + r * 0.32, n * 0.62 + wide * 0.38 + 0.12 * (fine - 0.5)), dens = Math.max(core * (0.86 + 0.14 * fine), arms * step(1, 0.55, r + (wide - 0.5) * 0.3)) * step(0.03, 0.062, r + (fine - 0.5) * 0.012);
      const l = 138 + 128 * (n * 0.45 + fine * 0.55) + 34 * core - 60 * step(0.12, 0.05, r);
      put(d, q, l, l + 3, l + 8, clamp(dens * 0.97));
    } else { const n = hills(x / 105 + 3, y / 105 + 8, 6), l = 92 + 120 * step(0.45, 0.8, n), e = Math.min(x, y, S - x, S - y) / S; put(d, q, l, l + 5, l + 12, step(0.37, 0.62, n) * 0.92 * step(0, 0.16, e)); }
  }
  g.putImageData(im, 0, 0); return c;
}
