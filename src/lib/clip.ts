/** Vertical share video: drawn on canvas, encoded in the browser to MP4 (WebM where H.264 is missing). */
import { NOW, WORLDS, at, dangerColor, endings, timeline, type Moment, type PlaceData, type Sc } from '../../shared/story.js';
import { getLang, isRtl, t as tr } from '../../shared/i18n.js';
import { loadField, loadGrid } from './fields';
import { FIRST, HIGH, LAST, Spread } from './spread';
import { FOCUS_Y, STILL_H, STILL_W, drawStills, type Still } from './stills';

export const W = 1080, H = 1920, FPS = 30;
const RUN = 4.8, INTRO = RUN + 1.6, STEP = 4, CHOICE = RUN + 3.4, END = 2.6, CUT = 0.14, PANE = 660, GAP = 12;
export const clipLength = (moments: number) => INTRO + STEP * moments + CHOICE + END;
const FONT = '"Bricolage Grotesque Variable", system-ui, sans-serif';
const INK = '#f6f1e7', DIM = '#b9c1bd', BG = '#0e1214';
const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface ClipAssets { moments: Moment[]; stills: Still[]; front: Spread; fast: Spread; worst: Spread }
export async function loadClip(d: PlaceData, sc: Sc, tick: (p: number) => void, signal: AbortSignal): Promise<ClipAssets> {
  const moments = timeline(d, sc);
  const [grid, overall, storm, low, top] = await Promise.all([loadGrid(), loadField('overall', sc), loadField('storm', sc), loadField('overall', 'ssp126'), loadField('overall', 'ssp585'), document.fonts.load(`800 100px ${FONT}`), document.fonts.load(`500 40px ${FONT}`)]);
  const lat = Math.max(-55, Math.min(58, d.place.lat)), pane = (f: typeof low) => new Spread(grid, f, lat, d.place.lon, 1050, W, PANE, W / 2, 310);
  return { moments, front: new Spread(grid, overall, lat, d.place.lon, 1050, STILL_W, STILL_H, W / 2, FOCUS_Y), fast: pane(low), worst: pane(top), stills: await drawStills(d, sc, moments, grid, { overall, storm }, tick, signal) };
}

/**
 * The place's own timeline: one sharp scene per moment, the choice, the question back.
 * Scenes cut hard. Only the year on a running map counts. Other words never move or fade while they are up, so there is time to read them.
 * They stay between y 200 and 1600, clear of the buttons social apps draw on top.
 */
export class ClipRenderer {
  length: number;
  /** Year this place first reaches high danger, or null if it does not by the last mapped year. */
  private since: number | null = null;
  constructor(private ctx: CanvasRenderingContext2D, private a: ClipAssets, private d: PlaceData, private sc: Sc, private host: string) { this.length = clipLength(a.moments.length); for (let y = FIRST; y <= LAST; y++) if ((at(d, d.sc[sc].overall, y, 1) ?? 0) >= HIGH) { this.since = y; break; } }
  private text(s: string, x: number, y: number, size: number, color = INK, weight = 800, max = W - 140, align: CanvasTextAlign = 'left', fixed = false) {
    const c = this.ctx;
    c.direction = isRtl() ? 'rtl' : 'ltr';
    if (isRtl() && !fixed) { x = W - x; align = align === 'left' ? 'right' : 'left'; } // right-to-left languages mirror the words, not the map
    c.font = `${weight} ${size}px ${FONT}`;
    const w = c.measureText(s).width;
    if (w > max) c.font = `${weight} ${Math.floor((size * max) / w)}px ${FONT}`;
    c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y);
  }
  private wrap(s: string, x: number, y: number, size: number, lh: number, color = INK, weight = 800, max = W - 140, lines = 3): number {
    const c = this.ctx, out: string[] = [];
    c.font = `${weight} ${size}px ${FONT}`;
    let line = '';
    const bits = getLang() === 'zh' ? [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(s)].map((q) => q.segment) : s.split(/(?<= )/);
    for (const w of bits) { if (line && !/^[，。、：？！）]/.test(w) && c.measureText((line + w).trimEnd()).width > max) { out.push(line); line = w; } else line += w; }
    out.push(line);
    if (out.length > lines && size > 40) return this.wrap(s, x, y, size * 0.9, lh * 0.9, color, weight, max, lines); // smaller words rather than missing words
    if (out.length > lines) { out.length = lines; out[lines - 1] += '…'; }
    for (const l of out) { this.text(l.trim(), x, y, size, color, weight, max); y += lh; }
    return y;
  }
  private pin(X: number, Y: number, label: string, up = true) {
    const c = this.ctx;
    c.beginPath(); c.arc(X, Y, 17, 0, 7); c.fillStyle = INK; c.fill(); c.lineWidth = 7; c.strokeStyle = BG; c.stroke();
    c.font = `800 42px ${FONT}`; const w = c.measureText(label).width + 40, bx = Math.max(24, Math.min(W - w - 24, X - w / 2)), by = up ? Y - 102 : Y + 34;
    c.fillStyle = BG; c.beginPath(); c.roundRect(bx, by, w, 66, 14); c.fill(); this.text(label, bx + 20, by + 48, 42, INK, 800, 900, 'left', true);
  }
  /** Darkens the top and bottom of a picture so the words stand out. */
  private veil() {
    const c = this.ctx;
    for (const [from, to2, k] of [[0, 380, 0.94], [STILL_H, 860, 1]] as const) {
      const g = c.createLinearGradient(0, from, 0, to2); g.addColorStop(0, `rgba(14,18,20,${k})`); g.addColorStop(0.5, `rgba(14,18,20,${k * 0.8})`); g.addColorStop(1, 'rgba(14,18,20,0)');
      c.fillStyle = g; c.fillRect(0, Math.min(from, to2), W, Math.abs(to2 - from) + 1);
    }
  }
  /** Two rings leaving the place the moment danger arrives. `s` is seconds since then. */
  private ring(q: { x: number; y: number }, s: number) {
    const c = this.ctx;
    for (const wait of [0, 0.35]) { const u = (s - wait) / 1.1; if (u <= 0 || u >= 1) continue; c.globalAlpha = 1 - u; c.lineWidth = 12 * (1 - u) + 2; c.strokeStyle = INK; c.beginPath(); c.arc(q.x, q.y, 20 + 190 * ease(u), 0, 7); c.stroke(); c.globalAlpha = 1; }
  }
  private tag(label: string, x: number, y: number, color: string) {
    const c = this.ctx; c.font = `700 40px ${FONT}`; const w = c.measureText(label).width + 44, bx = Math.max(24, Math.min(W - w - 24, x - w / 2));
    c.fillStyle = color; c.beginPath(); c.roundRect(bx, y, w, 68, 14); c.fill(); this.text(label, bx + 22, y + 48, 40, INK, 700, 900, 'left', true);
  }
  /** One picture with its pins. `u` runs 0 to 1 over the scene: a slow push in, with a quick punch at the cut. */
  private shot(s: Still, u: number, punch: number) {
    const c = this.ctx, z = 1 + 0.03 * u + 0.05 * (1 - ease(punch)), cx = W / 2, cy = FOCUS_Y, to = (q: { x: number; y: number }) => [cx + (q.x - cx) * z, cy + (q.y - cy) * z] as const;
    c.save(); c.beginPath(); c.rect(0, 0, STILL_W, STILL_H); c.clip(); // never slide under the words
    c.drawImage(s.image, cx - cx * z, cy - cy * z, STILL_W * z, STILL_H * z); c.restore();
    this.veil();
    if (s.event) { const [x, y] = to(s.event); c.fillStyle = 'rgba(255,140,60,.28)'; c.beginPath(); c.arc(x, y, 52, 0, 7); c.fill(); c.fillStyle = '#ff8c3c'; c.beginPath(); c.arc(x, y, 21, 0, 7); c.fill(); c.lineWidth = 6; c.strokeStyle = INK; c.stroke(); }
    for (const q of s.pins) { const [x, y] = to(q); this.pin(x, y, q.name, q.up); }
  }

  /** Every moment on one line, filling up as the years pass. */
  private rail(year: number, active: number) {
    const c = this.ctx, ms = this.a.moments, L = 90, R = W - 90, y = 1660, x = (yr: number) => mix(L, R, (Math.max(2020, Math.min(2100, yr)) - 2020) / 80);
    c.lineCap = 'round'; c.lineWidth = 10; c.strokeStyle = '#33424a'; c.beginPath(); c.moveTo(L, y); c.lineTo(R, y); c.stroke();
    c.strokeStyle = INK; c.beginPath(); c.moveTo(L, y); c.lineTo(x(year), y); c.stroke();
    const spotOf = (m: Moment) => (m.when === 'now' ? NOW + 1.5 : m.year);
    ms.map((m, i) => ({ m, i })).sort((p, q) => Number(p.i === active) - Number(q.i === active)).forEach(({ m, i }) => { const on = i <= active, big = i === active; c.beginPath(); c.arc(x(spotOf(m)), y, big ? 24 : 15, 0, 7); c.fillStyle = on ? (m.key === 'twin' ? '#c9d3cf' : dangerColor(Math.max(34, m.score))) : '#56676e'; c.fill(); c.lineWidth = 6; c.strokeStyle = BG; c.stroke(); });
    this.text('2020', L - 10, y + 62, 34, DIM, 500, 200, 'left', true); this.text('2100', R + 10, y + 62, 34, DIM, 500, 200, 'right', true);
  }

  draw(t: number) {
    const { ctx: c, d, sc, a } = this, p = d.place, ms = a.moments, n = ms.length, chaptersEnd = INTRO + STEP * n;
    c.globalAlpha = 1; c.fillStyle = BG; c.fillRect(0, 0, W, H);
    if (t < INTRO) {
      // The danger front crosses the region, and marks the year it gets here.
      const year = mix(FIRST, LAST, Math.min(1, t / RUN)), f = a.front, q = f.at(p.lat, p.lon), here = this.since, hit = here !== null && year >= here;
      c.drawImage(f.paint(year), 0, 0, f.w, f.h); this.veil();
      if (hit) this.ring(q, t - ((Math.max(FIRST, here!) - FIRST) / (LAST - FIRST)) * RUN);
      this.pin(q.x, q.y, p.name);
      const note = hit ? (here! <= FIRST ? tr('High danger already') : tr('High danger from {year}', { year: Math.ceil(here!) })) : t >= RUN ? tr('Still below high danger in {year}', { year: LAST }) : '';
      if (note) this.tag(note, q.x, q.y + 44, hit ? '#e84832' : '#33424a');
      this.text(String(Math.floor(year)), 62, 1180, 230);
      const end = this.wrap(tr('What climate change does here'), 70, 1290, 76, 86, INK, 800, W - 140, 2); this.text(p.name, 68, end + 50, 130);
      this.wrap(tr('Land lights up the year it reaches high danger.'), 70, end + 126, 42, 48, DIM, 500, W - 140, 2);
      return this.foot();
    }
    if (t < chaptersEnd) {
      const i = Math.floor((t - INTRO) / STEP), s = t - INTRO - i * STEP, m = ms[i], still = a.stills[i + 1];
      this.shot(still, s / STEP, s / CUT / 1.6);
      this.text(p.name, 70, 210, 60, INK, 800, 560); this.text(tr('{temp} world', { temp: WORLDS[sc].temp }), W - 70, 210, 44, DIM, 500, 300, 'right');
      if (still.chip) { c.font = `600 36px ${FONT}`; const w = c.measureText(still.chip.label).width + 78; c.fillStyle = 'rgba(14,18,20,.92)'; c.beginPath(); const x0 = isRtl() ? W - 70 - w : 70; c.roundRect(x0, 244, w, 58, 12); c.fill(); c.fillStyle = still.chip.color; c.beginPath(); c.roundRect(isRtl() ? W - 112 : 84, 259, 28, 28, 6); c.fill(); this.text(still.chip.label, 126, 286, 36, INK, 600); }
      this.text(m.when === 'now' ? tr('Today') : String(m.year), 62, 1180, 230);
      this.text(m.big, 68, 1318, 112, m.key === 'twin' ? INK : dangerColor(Math.max(38, m.score)));
      const end = this.wrap(m.text, 70, 1396, 52, 60, INK, 500);
      if (m.note && end < 1560) this.wrap(m.note, 70, end + 6, 42, 48, DIM, 500, W - 140, 1);
      const at0 = (k: Moment) => (k.when === 'now' ? NOW + 1.5 : k.year);
      this.rail(mix(i ? at0(ms[i - 1]) : 2020, at0(m), ease(s / 0.35)), i);
    } else if (t < chaptersEnd + CHOICE) {
      // One clock, one map, two futures.
      const s = t - chaptersEnd, year = mix(NOW, LAST, Math.min(1, s / RUN)), e = endings(d, sc, LAST);
      ([[a.fast, e.fast, 'ssp126', 0, '#4a8e76'], [a.worst, e.worst, 'ssp585', PANE + GAP, '#e84832']] as const).forEach(([f, v, k, y, color]) => {
        c.drawImage(f.paint(year), 0, y, f.w, f.h);
        const g = c.createLinearGradient(0, y + PANE - 250, 0, y + PANE); g.addColorStop(0, 'rgba(14,18,20,0)'); g.addColorStop(0.6, 'rgba(14,18,20,.88)'); g.addColorStop(1, 'rgba(14,18,20,.96)'); c.fillStyle = g; c.fillRect(0, y + PANE - 250, W, 250);
        const q = f.at(p.lat, p.lon); this.pin(q.x, y + q.y, p.name);
        c.fillStyle = color; c.fillRect(0, y + PANE - 10, W, 10);
        this.text(tr(WORLDS[k].name), 70, y + PANE - 48, 60, INK, 750, 460);
        if (s >= RUN) this.text(v.label, W - 70, y + PANE - 48, 84, INK, 800, 460, 'right'); // the answer, once the clock stops
      });
      this.text(s >= RUN ? tr('{place} in {year}', { place: p.name, year: LAST }) : String(Math.floor(year)), 66, 1450, s >= RUN ? 96 : 150);
      this.wrap(s >= RUN ? e.text : tr('Two endings. We are choosing now.'), 70, 1530, 50, 56, s >= RUN ? INK : DIM, 500, W - 140, 2);
    } else {
      this.shot({ ...a.stills[n + 1], pins: [] }, (t - chaptersEnd) / (CHOICE + END), 1);
      this.wrap(tr('What happens where you live?'), 70, 1270, 112, 124, INK, 800, W - 140, 2); this.text(this.host, 70, 1510, 70, DIM, 650);
    }
    this.foot();
  }
  private foot() { this.text('NASA, World Bank, IPCC, WRI. OpenFreeMap © OpenMapTiles © OpenStreetMap', 70, H - 130, 25, DIM, 500); }
}

export async function encodeClip(draw: (ctx: CanvasRenderingContext2D) => ClipRenderer, onProgress: (p: number, frame: HTMLCanvasElement) => void, signal: AbortSignal): Promise<{ blob: Blob; ext: string }> {
  const { Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, CanvasSource, canEncodeVideo } = await import('mediabunny');
  const opts = { width: W, height: H, bitrate: 3_500_000 };
  const mp4 = await canEncodeVideo('avc', opts).catch(() => false);
  const webm = !mp4 && ((await canEncodeVideo('vp9', opts).catch(() => false)) ? 'vp9' : (await canEncodeVideo('vp8', opts).catch(() => false)) ? 'vp8' : null);
  if (!mp4 && !webm) throw new Error('This browser cannot create video. Copy the link instead, or try Chrome or Safari.');
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const r = draw(canvas.getContext('2d', { alpha: false })!);
  const target = new BufferTarget();
  const out = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target });
  const src = new CanvasSource(canvas, { codec: mp4 ? 'avc' : (webm as 'vp9' | 'vp8'), bitrate: opts.bitrate, keyFrameInterval: 2 });
  out.addVideoTrack(src, { frameRate: FPS });
  await out.start();
  const n = Math.round(r.length * FPS);
  for (let i = 0; i < n; i++) {
    if (signal.aborted) { await out.cancel(); throw new DOMException('cancelled', 'AbortError'); }
    r.draw(i / FPS);
    await src.add(i / FPS, 1 / FPS);
    if (i % 6 === 0) { onProgress(i / n, canvas); await new Promise((f) => setTimeout(f)); }
  }
  await out.finalize();
  return { blob: new Blob([target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm' };
}
