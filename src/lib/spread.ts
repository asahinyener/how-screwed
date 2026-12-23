/** The danger front: dark land that lights up in the year our data says it reaches high danger. Fixed camera, so a frame takes a few ms. */
import { LUT, valuesAt, type Field, type Grid } from './fields';

export const HIGH = 40, FIRST = 2005, LAST = 2090; // the danger grids cover these years
const FLASH = 7; // years the leading edge keeps glowing
export class Spread {
  canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D; private img: ImageData; private px: Uint32Array;
  private cell: Int32Array; private shade: Float32Array; private vals?: Uint8Array; private since: Float32Array;
  /** Sizes in canvas pixels of the video; drawn at half of that and scaled up smoothly. (fx, fy) is where the place sits. */
  constructor(g: Grid, private f: Field, private lat: number, private lon: number, private radius: number, public w: number, public h: number, private fx = w / 2, private fy = h / 2) {
    const W = w / 2, H = h / 2, R = radius / 2, D = 180 / Math.PI, s0 = Math.sin(lat / D), c0 = Math.cos(lat / D);
    this.canvas.width = W; this.canvas.height = H; this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(W, H); this.px = new Uint32Array(this.img.data.buffer);
    this.cell = new Int32Array(W * H).fill(-2); this.shade = new Float32Array(W * H);
    for (let j = 0, o = 0; j < H; j++) for (let i = 0; i < W; i++, o++) {
      const x = (i + 0.5 - fx / 2) / R, y = (fy / 2 - j - 0.5) / R, r2 = x * x + y * y;
      if (r2 >= 1) continue;
      const z = Math.sqrt(1 - r2), la = Math.asin(y * c0 + z * s0) * D, lo = (((lon + Math.atan2(x, z * c0 - y * s0) * D + 540) % 360) + 360) % 360;
      const row = Math.round((84 - la) / 0.25), k = row * g.nlon + (Math.round(lo / 0.25) % g.nlon);
      this.shade[o] = 0.6 + 0.4 * z; this.cell[o] = row >= 0 && row < g.nlat && g.land[k] ? g.index[k] : -1;
    }
    // The year each piece of land first reaches high danger; 0 if it already had, Infinity if it never does.
    const n = f.planes[0].length, T = HIGH / 2; this.since = new Float32Array(n).fill(Infinity);
    for (let c = 0; c < n; c++) {
      if (f.planes[0][c] >= T) { this.since[c] = 0; continue; }
      for (let k = 1; k < f.years.length; k++) { const a = f.planes[k - 1][c], b = f.planes[k][c]; if (b >= T) { this.since[c] = f.years[k - 1] + ((T - a) / (b - a)) * (f.years[k] - f.years[k - 1]); break; } }
    }
  }
  paint(year: number) {
    const v = (this.vals = valuesAt(this.f, year, this.vals)), { cell, shade, since, px } = this;
    for (let o = 0; o < px.length; o++) {
      const c = cell[o]; if (c === -2) { px[o] = 0; continue; }
      let r = 17, g = 27, b = 33; const s = shade[o];
      if (c >= 0) {
        const q = LUT[v[c]], on = Math.max(0, Math.min(1, (v[c] - HIGH + 2) / 3)), age = year - since[c], hot = age >= 0 && age < FLASH ? (1 - age / FLASH) * 0.85 : 0;
        r = 44 + ((q & 255) - 44) * on; g = 58 + (((q >> 8) & 255) - 58) * on; b = 64 + (((q >> 16) & 255) - 64) * on;
        r += (255 - r) * hot; g += (244 - g) * hot; b += (205 - b) * hot;
      }
      px[o] = ((255 << 24) | ((b * s) << 16) | ((g * s) << 8) | (r * s)) >>> 0;
    }
    this.ctx.putImageData(this.img, 0, 0);
    return this.canvas;
  }
  /** Where a point sits, in video pixels. */
  at(lat: number, lon: number) {
    const D = 180 / Math.PI, a = lat / D, b = (lon - this.lon) / D, s0 = Math.sin(this.lat / D), c0 = Math.cos(this.lat / D);
    return { x: this.fx + this.radius * Math.cos(a) * Math.sin(b), y: this.fy - this.radius * (c0 * Math.sin(a) - s0 * Math.cos(a) * Math.cos(b)) };
  }
}
