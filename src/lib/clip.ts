/** Vertical share video: one town, photographed from space, and what the warming does to it. Drawn on canvas, encoded in the browser to MP4 (WebM where H.264 is missing). */
import '@fontsource/instrument-serif/400.css';
import { NOW, TITLE, WORLDS, at, dangerLabel, endings, facts, life, timeline, type PlaceData, type Sc } from '../../shared/story.js';
import { getLang, isRtl, t as tr } from '../../shared/i18n.js';
import { loadField, loadGrid } from './fields';
import { SAT_CREDIT } from './satellite';
import { LAST, Spread } from './spread';
import { FX, FY, H, W, danger, photo, seam, type Danger, type Look } from './stills';

export { H, W };
export const FPS = 30;
const OPEN = 2.8, SCENE = 3.7, COUNT = 1.1, ENDS = 3.8, END = 2.7, SINCE = 2000, WHEN = 2070;
export const clipLength = (scenes: number) => OPEN + SCENE * scenes + ENDS + END;
const SANS = '"Bricolage Grotesque Variable", system-ui, sans-serif', SERIF = '"Instrument Serif", "Noto Naskh Arabic", "Geeza Pro", "Noto Serif", "Songti SC", "Noto Serif SC", Georgia, serif';
const INK = '#fbf6ec', SOFT = 'rgba(251,246,236,.82)', BG = '#0b0f11', MAX = 900;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out3 = (u: number) => 1 - (1 - clamp(u)) ** 3;
const smooth = (u: number) => { u = clamp(u); return u * u * (3 - 2 * u); };
const ltr = (s: string) => `\u2066${s}\u2069`; // keeps 2.7°C in order inside Arabic and Urdu
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** One thing that happens here: a year, one big number, one line. `count` gives the number while the years run. */
export interface Scene { from: number; year: number; today: boolean; big: string; text: string; note: string | null; look: Look; power: number; count?: (year: number) => string; twin?: { lat: number; lon: number } }
type Pic = { image: HTMLCanvasElement; danger: Danger };
export interface ClipAssets { scenes: Scene[]; home: HTMLCanvasElement; pics: Pic[]; hot: Danger; old: Spread | null }

/** What happens in this place, strongest first. */
export function pick(d: PlaceData, sc: Sc): Scene[] {
  const s = d.sc[sc], b = d.base, pool: (Scene & { key: string; w: number })[] = [], days = (v: number) => tr('{n} days', { n: Math.round(v), count: Math.round(v) });
  const run = (x: string, was: number) => (y: number) => { const first = at(d, s[x], NOW, 2) ?? was; return y <= NOW ? mix(was, first, clamp((y - SINCE) / (NOW - SINCE))) : (at(d, s[x], y, 2) ?? first); };
  const add = (key: string, w: number, look: Look, e: Partial<Scene> & { year: number; big: string; text: string }) => pool.push({ key, w, look, from: NOW, today: false, note: null, power: clamp((at(d, s[key] || [], e.year) ?? 60) / 100), ...e });
  const heat = facts(d, sc, WHEN).find((f) => f.key === 'heat'), T = heat?.T, x = T ? `hd${T}` : 'tx95p', was = b[x] ?? (T ? 0 : 18), end = at(d, s[x] || [], WHEN, 2);
  if (heat && end !== null && end - was >= 5) { const v = run(x, was); add('heat', 70 + heat.score / 2, 'heat', { from: SINCE, year: WHEN, big: T ? heat.big : days(end), text: T ? heat.short : tr('of heat that was rare here around 2000'), note: tr('{v} around 2000', { v: days(was) }), count: (y) => days(v(y)) }); }
  const storm = life(d, sc, NOW, 9).find((l) => l.key === 'storm');
  if (storm && (d.storm?.any ?? 0) >= 2) add('storm', 130, 'storm', { year: NOW, today: true, big: storm.big, text: storm.text });
  const yrs = s.floodYears ? at(d, s.floodYears, WHEN, 1) : null, often = (v: number) => (v <= 1.5 ? tr('Every year') : tr('Every {n} years', { n: Math.round(v) }));
  if (d.seaFlood && (s.floodKm?.at(-1) ?? 0) >= 0.3 && yrs !== null && yrs <= 60) { const v = run('floodYears', 100); add('coast', 75 + (at(d, s.coast, WHEN) ?? 0) / 2, 'sea', { from: SINCE, year: WHEN, big: often(yrs), text: tr('a sea flood that used to come once in 100 years'), note: tr('If sea walls do not hold it back'), count: (y) => often(v(y)) }); }
  for (const m of timeline(d, sc, 12)) {
    if (m.when !== 'future' || m.key === 'heat' || m.key === 'flood' || pool.some((q) => q.key === m.key)) continue;
    const base = { year: m.year, big: m.big, text: m.text, note: null };
    if (m.key === 'twin') { if (m.twin?.lat !== undefined) add('twin', (m.twin.km ?? 0) > 800 ? 84 : 50, 'none', { ...base, twin: { lat: m.twin.lat, lon: m.twin.lon! } }); }
    else if (m.key === 'fire') add('fire', m.score + 20, 'fire', { ...base, big: tr(TITLE.fire), text: dangerLabel(m.score), note: m.text });
    else add(m.key, m.score + (m.key === 'wet' ? 15 : m.key === 'coast' ? 25 : 20), ({ coast: 'sea', dry: 'dry', water: 'dry', wet: 'rain' } as Record<string, Look>)[m.key] ?? 'none', base);
  }
  // Dangers that are already high have no year to cross, so they are told as today's.
  for (const f of facts(d, sc, NOW)) if (f.score >= 50 && ['fire', 'dry', 'water'].includes(f.key) && !pool.some((q) => q.key === f.key)) add(f.key, f.score + 5, f.key === 'fire' ? 'fire' : 'dry', { year: NOW, today: true, ...(f.key === 'fire' ? { big: tr(TITLE.fire), text: dangerLabel(f.score), note: f.detail } : { big: f.big, text: f.detail }) });
  return pool.sort((p, q) => q.w - p.w).filter((p, i, l) => l.findIndex((q) => q.look === p.look) === i);
}

export async function loadClip(d: PlaceData, sc: Sc, tick: (p: number) => void, signal: AbortSignal): Promise<ClipAssets> {
  const { lat, lon, coastKm } = d.place, ranked = pick(d, sc); let done = 0, scenes = ranked.slice(0, 3);
  const step = () => tick(Math.min(1, ++done / (scenes.length + 3)));
  const fonts = Promise.all([document.fonts.load(`400 100px "Instrument Serif"`, d.place.name + 'aş'), document.fonts.load(`600 40px ${SANS}`, 'aş')]).then(step);
  const shots = new Map<string, Promise<HTMLCanvasElement | null>>(), shot = (a: number, o: number, z: number) => { const k = `${a},${o},${z}`; if (!shots.has(k)) shots.set(k, photo(a, o, z, signal)); return shots.get(k)!; };
  const home = await shot(lat, lon, 13); step(); await fonts;
  if (!home) {
    scenes.sort((p, q) => p.year - q.year);
    // No photos: the danger map from the globe, which needs no other server.
    const [grid, all] = await Promise.all([loadGrid(), loadField('overall', sc)]), blank = document.createElement('canvas'); tick(1);
    return { scenes, home: blank, pics: [], hot: { frames: [] }, old: new Spread(grid, all, Math.max(-55, Math.min(58, lat)), lon, 1150, W, H, FX, FY) };
  }
  // A twin city is only worth showing with a clean photo.
  const twin = scenes.find((s) => s.twin), view = twin && (await shot(twin.twin!.lat, twin.twin!.lon, 13));
  if (twin && (!view || seam(view))) scenes = ranked.filter((s) => s !== twin).slice(0, 3);
  scenes.sort((p, q) => p.year - q.year);
  const flood = (year: number) => (d.seaFlood?.rp100 ?? 0) + Math.max(0.1, at(d, d.sc[sc].sea || [], year, 2) ?? 0);
  const pics = await Promise.all(scenes.map(async (s): Promise<Pic> => {
    const zoom = s.twin || s.look === 'heat' ? 13 : s.look === 'sea' ? ((coastKm ?? 0) > 6 ? 11 : 12) : s.look === 'storm' ? 8 : 11, spot = s.twin ?? { lat, lon };
    const image = (await shot(spot.lat, spot.lon, zoom)) ?? home, own = image !== home || zoom === 13;
    const pic = { image, danger: await danger(own && !(s.look === 'sea' && !d.seaFlood) ? s.look : 'none', image, { ...spot, zoom }, s.power, flood(s.year), signal) }; step(); return pic;
  }));
  const h = scenes.findIndex((s) => s.look === 'heat'), hot = h >= 0 ? pics[h].danger : await danger('heat', home, { lat, lon, zoom: 13 }, 0.8, 0, signal); step();
  return { scenes, home, pics, hot, old: null };
}

/** Opening, scenes, two endings, question. Hard cuts; the photo pushes in slowly; words hold still. All words stay between y 200 and 1600, clear of the buttons social apps draw on top. */
export class ClipRenderer {
  length: number;
  private card = document.createElement('canvas'); private said = '';
  private shade = new Map<string, HTMLCanvasElement>(); private whole: { of: Danger; image: HTMLCanvasElement } | null = null;
  constructor(private ctx: CanvasRenderingContext2D, private a: ClipAssets, private d: PlaceData, private sc: Sc, private host: string) { this.length = clipLength(a.scenes.length); this.card.width = W; this.card.height = H; }

  /** Words are drawn once with their shadow, then laid over every frame until they change. */
  private words(key: string, alpha: number, write: (c: CanvasRenderingContext2D) => void) {
    if (key !== this.said) { const c = this.card.getContext('2d')!; c.clearRect(0, 0, W, H); c.direction = isRtl() ? 'rtl' : 'ltr'; c.textAlign = 'center'; c.shadowColor = 'rgba(5,9,11,.55)'; c.shadowBlur = 26; c.shadowOffsetY = 2; write(c); this.said = key; }
    this.ctx.globalAlpha = clamp(alpha); this.ctx.drawImage(this.card, 0, 160, W, 1460, 0, 160, W, 1460); this.ctx.globalAlpha = 1;
  }
  private bits(s: string) { return getLang() === 'zh' ? [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(s)].map((q) => q.segment) : s.split(/(?<= )/); }
  private lines(c: CanvasRenderingContext2D, s: string, max: number) {
    const fill = (room: number) => { const rows: string[] = []; let line = ''; for (const w of this.bits(s)) { if (line && !/^[，。、：？！）]/.test(w) && c.measureText((line + w).trimEnd()).width > room) { rows.push(line.trim()); line = w; } else line += w; } rows.push(line.trim()); return rows; };
    // Even lines read better than one long and one short.
    let rows = fill(max); for (let m = max * 0.92; m > max * 0.5; m *= 0.94) { const r = fill(m); if (r.length > rows.length || r.some((x) => c.measureText(x).width > max)) break; rows = r; }
    return rows;
  }
  /** Centred words starting with their first baseline at y. Shrinks until they fit. Returns the last baseline. */
  private say(c: CanvasRenderingContext2D, s: string, y: number, size: number, font = SANS, weight = 500, color = INK, rows = 1, lh = 1.16, max = MAX): number {
    let l: string[];
    for (;; size *= 0.95) { c.font = `${font === SERIF ? 400 : weight} ${Math.round(size)}px ${font}`; l = rows > 1 ? this.lines(c, s, max) : [s]; if ((l.length <= rows && l.every((x) => c.measureText(x).width <= max)) || size < 26) break; }
    c.fillStyle = color; l.forEach((x, i) => c.fillText(x, W / 2, y + i * size * lh)); return y + (l.length - 1) * size * lh;
  }
  /** Darkens the top and bottom so the words stand out. */
  private veil(top: number, bottom: number) {
    const key = `${top} ${bottom}`; let v = this.shade.get(key);
    if (!v) {
      v = document.createElement('canvas'); v.width = 4; v.height = H; const c = v.getContext('2d')!;
      for (const [from, to, k] of [[0, 620, top], [H, 900, bottom]] as const) { const g = c.createLinearGradient(0, from, 0, to); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(8,13,16,${k * (1 - smooth(i / 8))})`); c.fillStyle = g; c.fillRect(0, Math.min(from, to), 4, Math.abs(to - from)); }
      this.shade.set(key, v);
    }
    this.ctx.drawImage(v, 1, 0, 2, H, 0, 0, W, H);
  }
  /** Photo and full danger in one picture: most frames show this, and it draws twice as fast. */
  private full(image: HTMLCanvasElement, f: Danger) {
    if (this.whole?.of !== f) { const c = this.whole?.image ?? document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!; g.drawImage(image, 0, 0); g.drawImage(f.frames[f.frames.length - 1], 0, 0, W, H); this.whole = { of: f, image: c }; }
    return this.whole.image;
  }
  /** A photo at scale z around the place, with its danger grown to `k` (0 to 1). */
  private scene(image: HTMLCanvasElement, f: Danger, z: number, k: number, t: number) {
    const c = this.ctx, x = FX - FX * z, y = FY - FY * z;
    const n = f.frames.length, q = clamp(k) * n;
    if (n && q >= n) { c.drawImage(this.full(image, f), x, y, W * z, H * z); return; }
    c.drawImage(image, x, y, W * z, H * z);
    if (n && q > 0) { const i = Math.floor(q), u = q - i; if (i > 0) { c.globalAlpha = 1; c.drawImage(f.frames[i - 1], x, y, W * z, H * z); } c.globalAlpha = u; c.drawImage(f.frames[i], x, y, W * z, H * z); c.globalAlpha = 1; }
    if (f.drift && f.spin) { c.fillStyle = 'rgba(8,20,30,.38)'; c.fillRect(0, 0, W, H); const s = mix(1250, 1120, out3(t / 1.4)); c.save(); c.globalAlpha = smooth(t / 0.5); c.translate(FX + mix(420, 60, out3(t / 2.4)), FY + mix(260, -60, out3(t / 2.4))); c.rotate(-(this.d.place.lat >= 0 ? 1 : -1) * (0.4 + t * 0.16)); if (this.d.place.lat < 0) c.scale(-1, 1); c.drawImage(f.drift, -s / 2, -s / 2, s, s); c.restore(); }
    else if (f.drift) { c.globalAlpha = 0.45 * k; c.fillStyle = '#0c1a24'; c.fillRect(0, 0, W, H); c.globalAlpha = 0.9 * k; const s = 2300; c.drawImage(f.drift, -760 + t * 60, -240 + t * 22, s, s); c.globalAlpha = 1; }
  }
  private old(year: number) { const f = this.a.old!; this.ctx.drawImage(f.paint(year), 0, 0, W, H); }

  draw(t: number) {
    const { ctx: c, d, sc, a } = this, p = d.place, n = a.scenes.length, all = OPEN + SCENE * n;
    c.globalAlpha = 1; c.fillStyle = BG; c.fillRect(0, 0, W, H);
    if (t < OPEN) {
      const z = 1.02 + 0.16 * smooth(t / (OPEN * 1.25));
      if (a.old) this.old(SINCE + 5); else this.scene(a.home, { frames: [] }, z, 0, t);
      this.veil(0.35, 0.8);
      return this.words('open', 1, (x) => { const y = this.say(x, p.name, 1310, 250, SERIF); this.say(x, tr('What climate change does here'), y + 108, 50, SANS, 550, SOFT, 2); });
    }
    if (t < all) {
      const i = Math.min(n - 1, Math.floor((t - OPEN) / SCENE)), s = t - OPEN - i * SCENE, m = a.scenes[i], k = out3((s - 0.15) / COUNT), year = m.today ? NOW : Math.round(mix(m.from, m.year, k));
      const z = (m.look === 'heat' ? 1.2 : 1.03) + 0.07 * (s / SCENE);
      if (a.old) this.old(year);
      else if (m.twin) { this.scene(a.home, { frames: [] }, 1.2 + 0.03 * s, 0, s); c.globalAlpha = smooth((s - 0.35) / 0.7); this.scene2(a.pics[i].image, z); c.globalAlpha = 1; }
      else this.scene(a.pics[i].image, a.pics[i].danger, z, k, s);
      this.veil(0.72, 0.94);
      const big = k < 1 && m.count ? m.count(year) : m.big, wait = m.count ? 1 : smooth((s - 0.1) / 0.3);
      return this.words(`${i}|${year}|${big}`, wait, (x) => {
        this.say(x, m.today ? tr('Today') : String(year), 340, 190, SERIF); this.say(x, m.today ? p.name : `${p.name} · ${tr('{temp} world', { temp: ltr(WORLDS[sc].temp) })}`, 430, 42, SANS, 650, INK);
        const y = this.say(x, big, 1310, 230, SERIF, 400, INK, 1), l = this.say(x, m.text, y + 104, 54, SANS, 600, INK, 3); if (m.note) this.say(x, m.note, l + 72, 42, SANS, 500, SOFT, 2);
      });
    }
    if (t < all + ENDS) {
      // The same town twice: the world that acted and the one that did not.
      const s = t - all, e = endings(d, sc, LAST), mid = H / 2 - 20, z = 1.05 + 0.02 * s, score = /\/100$/.test(e.fast.label);
      if (a.old) this.old(LAST);
      else for (const [y, h, hot] of [[0, mid, 0.0], [mid, H - mid, 1]] as const) { c.save(); c.beginPath(); c.rect(0, y, W, h); c.clip(); c.translate(0, y + h / 2 - FY); this.scene(a.home, hot ? a.hot : { frames: [] }, z, 1, s); c.restore(); }
      c.fillStyle = 'rgba(8,13,16,.34)'; c.fillRect(0, 0, W, H); this.veil(0.6, 0.7); c.fillStyle = INK; c.fillRect(0, mid - 3, W, 6);
      return this.words('ends', 1, (x) => {
        this.say(x, tr('{place} in {year}', { place: p.name, year: LAST }), 268, 96, SERIF); this.say(x, score ? tr('danger, out of 100') : e.text, 334, 42, SANS, 550, SOFT, 2);
        this.say(x, `${tr(WORLDS.ssp126.name)} · ${ltr(WORLDS.ssp126.temp)}`, 580, 50, SANS, 650); this.say(x, e.fast.label, 790, 230, SERIF);
        this.say(x, `${tr(WORLDS.ssp585.name)} · ${ltr(WORLDS.ssp585.temp)}`, 1150, 50, SANS, 650); this.say(x, e.worst.label, 1360, 230, SERIF);
      });
    }
    const s = t - all - ENDS;
    if (a.old) this.old(LAST); else this.scene(a.home, { frames: [] }, 1.18 - 0.03 * s, 0, s);
    c.fillStyle = 'rgba(8,13,16,.74)'; c.fillRect(0, 0, W, H);
    this.words('end', 1, (x) => {
      const y = this.say(x, tr('What happens where you live?'), 820, 168, SERIF, 400, INK, 3, 1.02); this.say(x, this.host, y + 130, 62, SANS, 650, INK);
      this.say(x, `NASA, World Bank, IPCC, WRI, CHAZ${a.scenes.some((m) => m.look === 'sea') && !a.old ? '. Terrain: Mapzen/AWS' : ''}`, 1530, 28, SANS, 500, SOFT); if (!a.old) this.say(x, `${SAT_CREDIT}, CC BY 4.0`, 1570, 28, SANS, 500, SOFT);
    });
  }
  private scene2(image: HTMLCanvasElement, z: number) { this.ctx.drawImage(image, FX - FX * z, FY - FY * z, W * z, H * z); }
}

export async function encodeClip(draw: (ctx: CanvasRenderingContext2D) => ClipRenderer, onProgress: (p: number, frame: HTMLCanvasElement) => void, signal: AbortSignal): Promise<{ blob: Blob; ext: string }> {
  const { Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, CanvasSource, canEncodeVideo } = await import('mediabunny');
  const opts = { width: W, height: H, bitrate: 4_500_000 };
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
