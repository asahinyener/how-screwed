/** Climate danger grids in the browser: load once per scenario, recolour any year locally in a few ms. */
import { dangerRgb, type Sc } from '../../shared/story.js';

export type FieldMode = 'overall' | 'heat' | 'dry' | 'wet' | 'water' | 'fire' | 'sea' | 'flood' | 'storm';
interface Meta { version: string; nlat: number; nlon: number; cells: number; years: number[]; landShareByBand: Record<string, number[]> }
export interface Field { key: string; planes: Uint8Array[]; years: number[] }

let metaP: Promise<Meta> | null = null;
export const loadMeta = (): Promise<Meta> => (metaP ??= fetch('/fields/meta.json').then((r) => r.json()).catch((e) => { metaP = null; throw e; }));

export async function loadPacked(name: string): Promise<ArrayBuffer> {
  const { version } = await loadMeta();
  const res = await fetch(`/fields/${name}.fld?v=${version}`);
  if (!res.ok || !res.body) throw new Error(`Map data unavailable (${res.status})`);
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
export const loadJson = async <T,>(name: string): Promise<T> => JSON.parse(new TextDecoder().decode(await loadPacked(name)));

const fields = new Map<string, Promise<Field>>();
export function loadField(mode: FieldMode, sc: Sc): Promise<Field> {
  const key = `${mode}-${sc}`;
  let p = fields.get(key);
  if (!p) {
    p = Promise.all([loadMeta(), loadPacked(key)]).then(([m, buf]) => {
      const raw = new Uint8Array(buf);
      const planes = m.years.map((_, i) => raw.subarray(i * m.cells, (i + 1) * m.cells));
      for (let i = 1; i < m.cells; i++) planes[0][i] += planes[0][i - 1];
      for (let k = 1; k < planes.length; k++) for (let i = 0; i < m.cells; i++) planes[k][i] += planes[k - 1][i];
      return { key, planes, years: m.years };
    });
    p.catch(() => fields.delete(key));
    fields.set(key, p);
  }
  return p;
}

/** Grid position -> index into the land-only planes, or -1. `padded` includes a coastal margin. */
const grids = new Map<string, Promise<{ index: Int32Array; land: Uint8Array; nlat: number; nlon: number }>>();
export function loadGrid() {
  let p = grids.get('g');
  if (!p) {
    p = Promise.all([loadMeta(), loadPacked('mask'), loadPacked('land')]).then(([m, a, b]) => {
      const n = m.nlat * m.nlon, mask = new Uint8Array(a), lb = new Uint8Array(b);
      const index = new Int32Array(n), land = new Uint8Array(n);
      let c = 0;
      for (let i = 0; i < n; i++) {
        index[i] = (mask[i >> 3] >> (7 - (i & 7))) & 1 ? c++ : -1;
        land[i] = (lb[i >> 3] >> (7 - (i & 7))) & 1;
      }
      return { index, land, nlat: m.nlat, nlon: m.nlon };
    });
    p.catch(() => grids.delete('g'));
    grids.set('g', p);
  }
  return p;
}
export type Grid = Awaited<ReturnType<typeof loadGrid>>;

/** Danger (0–100) for every land cell at a year. */
export function valuesAt(f: Field, year: number, out?: Uint8Array): Uint8Array {
  const n = f.planes[0].length;
  const dst = out && out.length === n ? out : new Uint8Array(n);
  const y = Math.max(f.years[0], Math.min(f.years[f.years.length - 1], year));
  let i = 0;
  while (i < f.years.length - 2 && y > f.years[i + 1]) i++;
  const w = Math.round(((y - f.years[i]) / (f.years[i + 1] - f.years[i])) * 128);
  const a = f.planes[i], b = f.planes[i + 1];
  for (let k = 0; k < n; k++) dst[k] = (a[k] * (128 - w) + b[k] * w) >> 6; // planes store score/2
  return dst;
}

/** ABGR lookup for canvas ImageData. */
export const LUT = new Uint32Array(256);
for (let v = 0; v < 256; v++) { const [r, g, b] = dangerRgb(Math.min(100, v)); LUT[v] = (255 << 24) | (b << 16) | (g << 8) | r; }

export function sample(f: Field, g: Grid, lat: number, lon: number, year: number): number | null {
  const row = Math.round((84 - lat) / 0.25), col = ((Math.round((lon + 180) / 0.25) % 1440) + 1440) % 1440;
  if (row < 0 || row >= g.nlat) return null;
  const cell = row * g.nlon + col;
  if (!g.land[cell]) return null;
  const c = g.index[cell];
  const y = Math.max(f.years[0], Math.min(f.years[f.years.length - 1], year));
  let i = 0;
  while (i < f.years.length - 2 && y > f.years[i + 1]) i++;
  const w = (y - f.years[i]) / (f.years[i + 1] - f.years[i]);
  return 2 * (f.planes[i][c] * (1 - w) + f.planes[i + 1][c] * w);
}

/** Paint the field into a Web-Mercator canvas (84°N–60°S). `step` 2 halves the size for phones. */
export const MERC = { north: 84.125, south: -60.125 };
export class MercatorPainter {
  canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private map: Int32Array;
  private vals?: Uint8Array;
  private W: number; private H: number; private fineImg?: ImageData;
  constructor(private g: Grid, step: 1 | 2) {
    const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const y0 = y(MERC.north), y1 = y(MERC.south);
    const W = g.nlon / step, H = Math.round((W * (y0 - y1)) / (2 * Math.PI));
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(W, H);
    this.map = new Int32Array(W * H);
    for (let j = 0; j < H; j++) {
      const lat = ((2 * Math.atan(Math.exp(y0 + ((y1 - y0) * (j + 0.5)) / H)) - Math.PI / 2) * 180) / Math.PI;
      const row = Math.max(0, Math.min(g.nlat - 1, Math.round((84 - lat) / 0.25)));
      for (let i = 0; i < W; i++) this.map[j * W + i] = g.index[row * g.nlon + i * step];
    }
  }
  /** Double resolution with values blended between grid points: smooth shapes instead of blocks. About 0.1 s, so only at rest. */
  paintFine(f: Field, year: number) {
    const { g } = this, W = g.nlon * 2, v = (this.vals = valuesAt(f, year, this.vals)), ix = g.index;
    const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), y0 = y(MERC.north), y1 = y(MERC.south), H = Math.round((W * (y0 - y1)) / (2 * Math.PI));
    if (this.canvas.width !== W) { this.canvas.width = W; this.canvas.height = H; }
    const img = (this.fineImg ??= this.ctx.createImageData(W, H)), px = new Uint32Array(img.data.buffer);
    for (let j = 0, o = 0; j < H; j++) {
      const r = (84 - ((2 * Math.atan(Math.exp(y0 + ((y1 - y0) * (j + 0.5)) / H)) - Math.PI / 2) * 180) / Math.PI) / 0.25;
      const r0 = Math.max(0, Math.min(g.nlat - 1, Math.floor(r))), r1 = Math.min(g.nlat - 1, r0 + 1), fy = Math.max(0, Math.min(1, r - r0)), a = r0 * g.nlon, b = r1 * g.nlon;
      for (let i = 0; i < W; i++, o++) {
        const c = (i - 0.5) / 2, c0 = (Math.floor(c) + g.nlon) % g.nlon, c1 = (c0 + 1) % g.nlon, fx = c - Math.floor(c);
        const A = ix[a + c0], B = ix[a + c1], C = ix[b + c0], D = ix[b + c1];
        let s = 0, w = 0, q;
        if (A >= 0) { q = (1 - fx) * (1 - fy); s += q * v[A]; w += q; } if (B >= 0) { q = fx * (1 - fy); s += q * v[B]; w += q; }
        if (C >= 0) { q = (1 - fx) * fy; s += q * v[C]; w += q; } if (D >= 0) { q = fx * fy; s += q * v[D]; w += q; }
        px[o] = w > 0.01 ? LUT[Math.round(s / w)] : 0;
      }
    }
    this.ctx.putImageData(img, 0, 0);
  }
  paint(f: Field, year: number) {
    if (this.canvas.width !== this.W) { this.canvas.width = this.W; this.canvas.height = this.H; }
    const v = (this.vals = valuesAt(f, year, this.vals));
    const px = new Uint32Array(this.img.data.buffer), m = this.map;
    for (let i = 0; i < px.length; i++) px[i] = m[i] < 0 ? 0 : LUT[v[m[i]]];
    this.ctx.putImageData(this.img, 0, 0);
  }
}

/** Orthographic globe in plain canvas: used for the clip and when WebGL is unavailable. */
export class SoftGlobe {
  canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private vals?: Uint8Array;
  constructor(private g: Grid, public w: number, public h: number) {
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(w, h);
  }
  /** `radius` in canvas px; larger than the canvas means zoomed in. */
  paint(f: Field, year: number, lat0: number, lon0: number, radius: number) {
    const v = (this.vals = valuesAt(f, year, this.vals));
    const { w, h, g } = this, px = new Uint32Array(this.img.data.buffer);
    const D = 180 / Math.PI, s0 = Math.sin(lat0 / D), c0 = Math.cos(lat0 / D), cx = w / 2, cy = h / 2;
    const OCEAN = [18, 30, 36], ICE = [58, 70, 74];
    for (let j = 0; j < h; j++) {
      const y = (cy - j - 0.5) / radius;
      for (let i = 0; i < w; i++) {
        const o = j * w + i, x = (i + 0.5 - cx) / radius, r2 = x * x + y * y;
        if (r2 >= 1) { const d = (Math.sqrt(r2) - 1) * radius; px[o] = d < 10 ? ((Math.round(70 * (1 - d / 10)) << 24) | 0xb8a890) >>> 0 : 0; continue; }
        const z = Math.sqrt(1 - r2);
        const lat = Math.asin(y * c0 + z * s0) * D;
        let lon = lon0 + Math.atan2(x, z * c0 - y * s0) * D;
        lon = ((lon + 540) % 360 + 360) % 360 - 180;
        const row = Math.round((84 - lat) / 0.25), col = Math.round((lon + 180) / 0.25) % 1440;
        const cell = row * g.nlon + col, shade = radius > w ? 1 : 0.55 + 0.45 * z;
        let R, G, B;
        if (row >= 0 && row < g.nlat && g.land[cell]) { const c = LUT[v[g.index[cell]]]; R = c & 255; G = (c >> 8) & 255; B = (c >> 16) & 255; }
        else [R, G, B] = row >= g.nlat && lat < -70 ? ICE : OCEAN;
        px[o] = ((255 << 24) | ((B * shade) << 16) | ((G * shade) << 8) | (R * shade)) >>> 0;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
  }
  project(lat: number, lon: number, lat0: number, lon0: number, radius: number) {
    const D = 180 / Math.PI, a = lat / D, b = (lon - lon0) / D, s0 = Math.sin(lat0 / D), c0 = Math.cos(lat0 / D);
    const cosc = s0 * Math.sin(a) + c0 * Math.cos(a) * Math.cos(b);
    return { x: this.w / 2 + radius * Math.cos(a) * Math.sin(b), y: this.h / 2 - radius * (c0 * Math.sin(a) - s0 * Math.cos(a) * Math.cos(b)), visible: cosc > 0 };
  }
}
