import type { CrossBorderMapData, ProgressionChapter, Report } from '../types';

export const CLIP_W = 1280;
export const CLIP_H = 720;

export interface ClipScene {
  id: 'intro' | 'local' | 'extreme' | 'migration' | 'inbound' | 'outro';
  label: string;
  short: string;
  start: number;
  duration: number;
}
const SPECS: { id: ClipScene['id']; label: string; short: string; duration: number }[] = [
  { id: 'intro', label: 'Intro', short: 'Where this is', duration: 3.4 },
  { id: 'local', label: 'Place progression', short: 'How it fares', duration: 8.4 },
  { id: 'extreme', label: 'Extreme weather', short: 'Extremes', duration: 5.2 },
  { id: 'migration', label: 'Internal migration', short: 'Within countries', duration: 6.2 },
  { id: 'inbound', label: 'Into rich countries', short: 'Honest ceiling', duration: 8.2 },
  { id: 'outro', label: 'Outro', short: 'Takeaway', duration: 2.8 },
];
let acc = 0;
export const CLIP_SCENES: ClipScene[] = SPECS.map((s) => {
  const out = { ...s, start: acc };
  acc += s.duration;
  return out;
});
export const CLIP_DURATION = acc;

export interface ClipAssets {
  base: HTMLImageElement;
  frames: { land: { year: number; img: HTMLImageElement }[]; extreme: { year: number; img: HTMLImageElement }[]; migration: { year: number; img: HTMLImageElement }[] };
  inbound: Record<number, CrossBorderMapData>;
}

const IMG_CACHE = new Map<string, Promise<HTMLImageElement>>();
const JSON_CACHE = new Map<string, Promise<CrossBorderMapData>>();
function loadImg(url: string): Promise<HTMLImageElement> {
  if (!IMG_CACHE.has(url)) {
    IMG_CACHE.set(url, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Could not load ${url}`));
      img.src = url;
    }));
  }
  return IMG_CACHE.get(url)!;
}
function loadJson(url: string): Promise<CrossBorderMapData> {
  if (!JSON_CACHE.has(url)) {
    JSON_CACHE.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return r.json();
    }));
  }
  return JSON_CACHE.get(url)!;
}

export async function loadClipAssets(report: Report, onProgress?: (done: number, total: number) => void): Promise<ClipAssets> {
  const sc = report.meta.scenario;
  const landYears = [2025, 2035, 2045, 2055, 2065, 2075, 2085, 2095, 2100];
  const migYears = [2030, 2035, 2040, 2045, 2050];
  const inboundYears = [2030, 2040, 2050];
  const total = 1 + landYears.length * 2 + migYears.length + inboundYears.length;
  let done = 0;
  const bump = () => { done += 1; onProgress?.(done, total); };
  if (document.fonts?.ready) { try { await document.fonts.ready; } catch { /* ignore */ } }

  const assets: ClipAssets = {
    base: null as unknown as HTMLImageElement,
    frames: { land: [], extreme: [], migration: [] },
    inbound: {},
  };
  const tasks: Promise<void>[] = [];
  tasks.push(loadImg('/world-fallback.png').then((img) => { assets.base = img; bump(); }));
  for (const y of landYears) {
    tasks.push(loadImg(`/api/map-flat.png?scenario=${sc}&year=${y}&mode=land`).then((img) => { assets.frames.land.push({ year: y, img }); bump(); }));
    tasks.push(loadImg(`/api/map-flat.png?scenario=${sc}&year=${y}&mode=extreme`).then((img) => { assets.frames.extreme.push({ year: y, img }); bump(); }));
  }
  for (const y of migYears) {
    tasks.push(loadImg(`/api/map-flat.png?scenario=${sc}&year=${y}&mode=migration`).then((img) => { assets.frames.migration.push({ year: y, img }); bump(); }));
  }
  for (const y of inboundYears) {
    tasks.push(loadJson(`/api/crossborder-map?scenario=${sc}&year=${y}`).then((d) => { assets.inbound[y] = d; bump(); }));
  }
  await Promise.all(tasks);
  for (const key of ['land', 'extreme', 'migration'] as const) {
    assets.frames[key].sort((a, b) => a.year - b.year);
  }
  return assets;
}

interface Cam { lon: number; lat: number; zoom: number }
interface Plan {
  cams: Cam[];
  selDest: CrossBorderMapData['destinations'][number] | null;
  selDestIsHighIncome: boolean;
  inbound2050: CrossBorderMapData;
  inboundFlowMap: Map<string, CrossBorderMapData['flows'][number]>;
  inboundDestMap: Map<string, CrossBorderMapData['destinations'][number]>;
  amocActive: boolean;
  chapters: ProgressionChapter[];
}

const normLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
const shortDelta = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const easeInOut = (t: number) => { const u = clamp(t, 0, 1); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
const simplifyName = (name: string) => name.replace(/ of America$/, '').replace('United Kingdom', 'UK').replace('United Arab Emirates', 'UAE').replace('Saudi Arabia', 'Saudi Arabia');
function fmtM(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function fmtSigned(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const v = Math.round(n);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US')}`;
}
function fmtRel(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n) < 1 ? Math.abs(n).toFixed(2) : Math.abs(n).toFixed(1)}%`;
}
function cameraBetween(a: Cam, b: Cam, t: number): Cam {
  const u = ease(t);
  const dLon = shortDelta(b.lon, a.lon);
  return { lon: normLon(a.lon + dLon * u), lat: lerp(a.lat, b.lat, u), zoom: Math.exp(lerp(Math.log(a.zoom), Math.log(b.zoom), u)) };
}

function buildPlan(report: Report, assets: ClipAssets): Plan {
  const p = report.location;
  const place: Cam = { lon: normLon(p.lon), lat: clamp(p.lat, -66, 66), zoom: 2.75 };
  const inbound2050 = assets.inbound[2050];
  const iso = p.iso3 ? p.iso3.toLowerCase() : null;
  const selDest = iso ? inbound2050.destinations.find((d) => d.code === iso) || null : null;
  const selDestIsHighIncome = Boolean(selDest && selDest.highIncome);
  const amoc = report.extreme?.components?.find((c) => c.key === 'amoc');
  const chapters = report.progression.chapters.filter((c) => c.kind !== 'start' && c.pillar !== 'migration');
  const inboundFlowMap = new Map<string, CrossBorderMapData['flows'][number]>();
  for (const y of [2030, 2040, 2050]) for (const f of assets.inbound[y]?.flows || []) inboundFlowMap.set(`${f.originCode}>${f.destCode}`, f);
  const inboundDestMap = new Map<string, CrossBorderMapData['destinations'][number]>();
  for (const d of inbound2050.destinations) inboundDestMap.set(d.code, d);
  return { cams: [], selDest, selDestIsHighIncome, inbound2050, inboundFlowMap, inboundDestMap, amocActive: Boolean(amoc?.active && (amoc.score ?? 0) >= 38), chapters };
}

function sceneCamera(sceneId: ClipScene['id'], lt: number, dur: number, plan: Plan, report: Report): Cam {
  const p = report.location;
  const place: Cam = { lon: normLon(p.lon), lat: clamp(p.lat, -66, 66), zoom: 2.75 };
  const world: Cam = { lon: 10, lat: 22, zoom: 1.04 };
  const introEnd: Cam = { lon: place.lon, lat: place.lat, zoom: 2.05 };
  const extremeEnd: Cam = { lon: place.lon, lat: place.lat, zoom: 2.35 };
  const migCovered = report.migration.covered && report.migration.local?.found;
  const migEnd: Cam = migCovered ? { lon: place.lon, lat: place.lat, zoom: 2.35 } : { lon: 15, lat: 14, zoom: 1.12 };
  const inbWorld: Cam = { lon: 10, lat: 22, zoom: 1.13 };
  const destCam: Cam | null = plan.selDest && plan.selDestIsHighIncome ? { lon: plan.selDest.lon, lat: clamp(plan.selDest.lat, -55, 62), zoom: plan.selDest.code === 'usa' || plan.selDest.code === 'can' || plan.selDest.code === 'aus' ? 1.72 : 2.05 } : null;
  if (sceneId === 'intro') return cameraBetween(world, introEnd, easeInOut(lt / dur));
  if (sceneId === 'local') return cameraBetween(introEnd, place, easeInOut(lt / dur));
  if (sceneId === 'extreme') return cameraBetween(place, extremeEnd, easeInOut(clamp(lt / 1.5, 0, 1)));
  if (sceneId === 'migration') return cameraBetween(extremeEnd, migEnd, easeInOut(clamp(lt / 1.6, 0, 1)));
  if (sceneId === 'inbound') {
    const out = cameraBetween(migEnd, inbWorld, easeInOut(clamp(lt / 1.7, 0, 1)));
    if (destCam && lt > durationFor('inbound') * 0.42) {
      const u = easeInOut(clamp((lt - durationFor('inbound') * 0.42) / (durationFor('inbound') * 0.42), 0, 1));
      return cameraBetween(inbWorld, destCam, u);
    }
    // gentle drift while watching flows
    return { lon: out.lon + lt * 0.15, lat: out.lat, zoom: out.zoom + lt * 0.004 };
  }
  if (sceneId === 'outro') {
    const prev = destCam || inbWorld;
    return cameraBetween(prev, { lon: place.lon, lat: place.lat, zoom: 2.15 }, easeInOut(clamp(lt / (dur * 0.9), 0, 1)));
  }
  return world;
}
function durationFor(id: ClipScene['id']): number {
  return CLIP_SCENES.find((s) => s.id === id)?.duration || 1;
}
function stateCam(t: number, plan: Plan, report: Report): { scene: ClipScene; idx: number; lt: number; cam: Cam } {
  let idx = 0;
  for (let i = 0; i < CLIP_SCENES.length; i++) {
    if (t >= CLIP_SCENES[i].start) idx = i;
  }
  const scene = CLIP_SCENES[idx];
  const lt = clamp(t - scene.start, 0, scene.duration);
  return { scene, idx, lt, cam: sceneCamera(scene.id, lt, scene.duration, plan, report) };
}

function drawBase(ctx: CanvasRenderingContext2D, cam: Cam, base: HTMLImageElement) {
  const worldW = CLIP_W * cam.zoom;
  const worldH = worldW / 2;
  const topY = CLIP_H / 2 - ((90 - cam.lat) / 180) * worldH;
  const leftX = CLIP_W / 2 + (shortDelta(-180, cam.lon) / 360) * worldW;
  for (let k = -2; k <= 2; k++) {
    const x = leftX + k * worldW;
    if (x + worldW < 0 || x > CLIP_W) continue;
    ctx.drawImage(base, x, topY, worldW, worldH);
  }
}
function drawOverlayImage(ctx: CanvasRenderingContext2D, cam: Cam, img: HTMLImageElement, alpha: number) {
  if (alpha <= 0.002) return;
  const worldW = CLIP_W * cam.zoom;
  const worldH = worldW / 2;
  const topY = CLIP_H / 2 - ((90 - cam.lat) / 180) * worldH;
  const leftX = CLIP_W / 2 + (shortDelta(-180, cam.lon) / 360) * worldW;
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * alpha;
  ctx.imageSmoothingEnabled = true;
  for (let k = -2; k <= 2; k++) {
    const x = leftX + k * worldW;
    if (x + worldW < 0 || x > CLIP_W) continue;
    ctx.drawImage(img, x, topY, worldW, worldH);
  }
  ctx.globalAlpha = prevAlpha;
}
function drawRasterAtYear(ctx: CanvasRenderingContext2D, cam: Cam, frames: { year: number; img: HTMLImageElement }[], year: number, alpha: number) {
  if (!frames.length || alpha <= 0.002) return;
  let a = frames[0], b = frames[0];
  for (let i = 0; i < frames.length - 1; i++) {
    if (year >= frames[i].year && year <= frames[i + 1].year) { a = frames[i]; b = frames[i + 1]; break; }
    if (year > frames[frames.length - 1].year) { a = frames[frames.length - 1]; b = a; }
  }
  if (year <= frames[0].year) { a = frames[0]; b = frames[0]; }
  if (a === b || a.year === b.year) { drawOverlayImage(ctx, cam, a.img, alpha); return; }
  const f = clamp((year - a.year) / (b.year - a.year), 0, 1);
  drawOverlayImage(ctx, cam, a.img, alpha * (1 - f * 0.65));
  drawOverlayImage(ctx, cam, b.img, alpha * (0.35 + f * 0.65));
}
function project(lon: number, lat: number, cam: Cam) {
  const worldW = CLIP_W * cam.zoom;
  const worldH = worldW / 2;
  return {
    x: CLIP_W / 2 + (shortDelta(lon, cam.lon) / 360) * worldW,
    y: CLIP_H / 2 - ((lat - cam.lat) / 180) * worldH,
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !cur) cur = next;
    else { lines.push(cur); cur = w; if (lines.length >= maxLines) break; }
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines) {
    let joined = lines.join(' ');
    if (joined.length < String(text || '').length) {
      const last = lines[maxLines - 1];
      let trimmed = last;
      while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) trimmed = trimmed.slice(0, -1);
      lines[maxLines - 1] = `${trimmed.replace(/\s+\S*$/, '')}…`;
    }
  }
  return lines;
}

function CHAPTER_AT(chapters: ProgressionChapter[], year: number, startChapter: ProgressionChapter | null): ProgressionChapter | null {
  let best: ProgressionChapter | null = startChapter;
  for (const c of chapters) {
    const cy = c.already ? 2025 : c.year;
    if (cy <= year) best = c;
  }
  return best;
}
function scoreAt(report: Report, year: number): number {
  const tl = report.timeline;
  const ys = tl.years;
  const vals = tl.selected;
  if (!ys?.length) return report.score.value;
  if (year <= ys[0]) return vals[0];
  if (year >= ys[ys.length - 1]) return vals[vals.length - 1];
  for (let i = 0; i < ys.length - 1; i++) {
    if (year >= ys[i] && year <= ys[i + 1]) {
      const f = (year - ys[i]) / (ys[i + 1] - ys[i] || 1);
      return vals[i] + (vals[i + 1] - vals[i]) * f;
    }
  }
  return report.score.value;
}
function tierColorLocal(score: number): string {
  if (score < 20) return '#7fe3b6';
  if (score < 40) return '#f4df5a';
  if (score < 60) return '#ff9d45';
  if (score < 80) return '#ff5b3d';
  return '#ff3d8b';
}
function tailShort(c: ProgressionChapter): string {
  if (!c.tailPct) return '';
  if (c.tailOnly) return 'Hot-tail only — median never crosses by 2100';
  if (c.tailYear === null || c.tailYear === undefined) return 'Tail does not cross by 2100';
  if (c.tailYear <= 2025) return 'Tail already crossed in 2025';
  return `${c.tailLabel || 'Tail'}: crosses ${c.tailYear}`;
}

function inboundSnapshotAt(assets: ClipAssets, year: number) {
  const ys = [2030, 2040, 2050];
  const y = clamp(year, 2030, 2050);
  let a = 2030, b = 2050;
  if (y <= 2030) { a = 2030; b = 2030; }
  else if (y >= 2050) { a = 2050; b = 2050; }
  else if (y <= 2040) { a = 2030; b = 2040; }
  else { a = 2040; b = 2050; }
  const da = assets.inbound[a], db = assets.inbound[b];
  const f = a === b ? 0 : (y - a) / (b - a);
  const flowPotential = (key: string) => {
    const fa = da.flows.find((x) => `${x.originCode}>${x.destCode}` === key);
    const fb = db.flows.find((x) => `${x.originCode}>${x.destCode}` === key);
    return lerp(fa?.potential || 0, fb?.potential || 0, f);
  };
  return { da, db, f, flowPotential };
}

export function buildClipPlan(report: Report, assets: ClipAssets): Plan {
  return buildPlan(report, assets);
}

export function drawClip(ctx: CanvasRenderingContext2D, t: number, report: Report, assets: ClipAssets, plan: Plan) {
  const W = CLIP_W, H = CLIP_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#080b0a';
  ctx.fillRect(0, 0, W, H);
  const { scene, idx, lt, cam } = stateCam(clamp(t, 0, CLIP_DURATION), plan, report);
  const u = clamp(lt / scene.duration, 0, 1);
  const place = report.meta.place;
  const sc = report.meta.scenarioCode;
  const loc = report.location;

  drawBase(ctx, cam, assets.base);

  let yearFloat: number | null = null;
  let caption: { kicker: string; title: string; lines: string[]; tiny: string };
  let legendKind: 'land' | 'extreme' | 'migration' | 'inbound' | null = null;
  let yearBig: string | null = null;
  let yearSub: string | null = null;
  let pinLabel: string | null = null;
  const pin = project(loc.lon, loc.lat, cam);
  const pinVisible = pin.x > -40 && pin.x < W + 40 && pin.y > -40 && pin.y < H + 40;

  if (scene.id === 'intro') {
    yearFloat = 2025;
    legendKind = 'land';
    drawRasterAtYear(ctx, cam, assets.frames.land, 2025, 0.68 * ease(clamp(lt / 1.3, 0, 1)));
    yearBig = '2025 → 2100';
    yearSub = `${sc} · selected pathway`;
    caption = {
      kicker: 'HOW THIS PLACE FARES',
      title: `${place}, ${loc.country || 'the world'}`,
      lines: [
        `A ${report.meta.scenarioName.toLowerCase()} pathway (${sc}) story: how the local hazard index, extreme weather and migration pressure change over the century.`,
        `Snapshot in ${report.meta.year}: Screwed Index ${Math.round(report.score.value)}/100 — ${report.score.tier.label}.`,
      ],
      tiny: 'Animated from public climate projections, Groundswell, CHAZ, Open-Meteo and UN DESA data. Screening tool, not a forecast for one year.',
    };
    pinLabel = place;
  } else if (scene.id === 'local') {
    yearFloat = lerp(2025, 2100, u);
    legendKind = 'land';
    const fade = ease(clamp(lt / 0.7, 0, 1));
    drawRasterAtYear(ctx, cam, assets.frames.land, yearFloat, 0.9 * fade);
    const ch = CHAPTER_AT(plan.chapters, yearFloat, report.progression.chapters.find((c) => c.kind === 'start') || null);
    const scoreNow = scoreAt(report, yearFloat);
    yearBig = String(Math.round(yearFloat));
    yearSub = `${sc} · Screwed Index ${Math.round(scoreNow)}/100`;
    const tail = ch ? tailShort(ch) : '';
    caption = {
      kicker: `PLACE PROGRESSION · ${Math.round(yearFloat)}`,
      title: ch ? ch.title : `Where ${place} starts`,
      lines: [
        ...(ch?.metricLine ? [ch.metricLine] : []),
        ...(ch?.detail ? [ch.detail] : []),
        ...(tail ? [tail] : []),
      ],
      tiny: 'Land climate stress = heat + drying + rain-flood (65% weighted blend + 35% worst hazard), model median. Place reports add water stress & coastal exposure.',
    };
    pinLabel = `${place} · ${Math.round(scoreNow)}/100`;
  } else if (scene.id === 'extreme') {
    yearFloat = lerp(2025, 2100, u);
    legendKind = 'extreme';
    drawRasterAtYear(ctx, cam, assets.frames.extreme, yearFloat, 0.9 * ease(clamp(lt / 0.6, 0, 1)));
    yearBig = String(Math.round(yearFloat));
    yearSub = `${sc} · Extreme Weather Index`;
    caption = {
      kicker: 'EXTREME WEATHER & TIPPING POINTS',
      title: 'The weather gets weirder — not just warmer',
      lines: [
        `Extreme Weather Index for 2025→2100: extreme heat, wildfire-weather proxy, extreme rain, CHAZ tropical cyclones${plan.amocActive ? ' and the AMOC collapse watch' : ''}.`,
        plan.amocActive
          ? `AMOC collapse watch is active for this point: a low-likelihood, high-impact watch score — not a collapse probability. Selected year ${report.meta.year}: EWI ${Math.round(report.extreme.index)}/100 (${report.extreme.level}).`
          : `Selected year ${report.meta.year}: EWI ${Math.round(report.extreme.index)}/100 (${report.extreme.level}). Wildfire weather is a transparent heat/drought/dry-spell proxy, not an ignition or fuel model.`,
      ],
      tiny: 'CHAZ 0.5° tropical-cyclone exceedance probabilities (historical + SSP2-4.5 2035–2064) · CMIP6 indicators · IPCC AR6 AMOC assessment. Screening heuristic, not an official warning.',
    };
    pinLabel = `${place} · EWI ${Math.round(report.extreme.index)}`;
  } else if (scene.id === 'migration') {
    yearFloat = lerp(2030, 2050, u);
    legendKind = 'migration';
    drawRasterAtYear(ctx, cam, assets.frames.migration, yearFloat, 0.92 * ease(clamp(lt / 0.6, 0, 1)));
    yearBig = String(Math.round(yearFloat));
    yearSub = 'Groundswell horizon · ends 2050';
    const m = report.migration;
    if (m.covered) {
      const localLine = m.local?.found
        ? `${place}: ${m.local.label} — about ${fmtSigned(m.local.net)} people (${fmtRel(m.local.relPct)} vs. a no-climate world) in this 1/8° cell by 2050.`
        : `Country-wide: about ${fmtM(m.country?.migrants)} internal climate migrants by 2050.`;
      caption = {
        kicker: 'CLIMATE MIGRATION · WITHIN COUNTRIES',
        title: 'People on the move — inside their own countries',
        lines: [
          localLine,
          `Groundswell projects internal climate migration in 112 low- and middle-income countries under ${m.scenario?.mixLabel || 'the selected pathway'}.`,
        ],
        tiny: 'Blue = projected population loss vs. a no-climate world; pink = gain. 1/8° data binned to 0.5°. Groundswell models internal movement only and stops at 2050.',
      };
    } else {
      caption = {
        kicker: 'CLIMATE MIGRATION · RICH-COUNTRY BLIND SPOT',
        title: 'Internal migration data stops at the border',
        lines: [
          `${loc.country || place} is outside Groundswell's 112-country model — no invented internal-migration number. That is a blind spot, not a clean bill of health.`,
          'Groundswell projects internal climate migration only, in 112 low- and middle-income countries, to 2050.',
        ],
        tiny: 'Blue = projected population loss vs. a no-climate world; pink = gain. Rich-country border crossings are not counted by Groundswell — next scene shows the honest corridor ceiling.',
      };
    }
    pinLabel = m.covered && m.local?.found ? `${place} · ${m.local.label.toLowerCase()}` : place;
  } else if (scene.id === 'inbound') {
    yearFloat = lerp(2030, 2050, u);
    legendKind = 'inbound';
    const fade = ease(clamp(lt / 0.7, 0, 1));
    const snap = inboundSnapshotAt(assets, yearFloat);
    const topFlows = [...snap.db.flows].sort((a, b) => b.potential - a.potential);
    // arcs
    for (const f of topFlows) {
      const key = `${f.originCode}>${f.destCode}`;
      const pot = snap.flowPotential(key);
      if (pot <= 0) continue;
      const a = project(f.originLon, f.originLat, cam);
      let b = project(f.destLon, f.destLat, cam);
      if (b.x - a.x > CLIP_W * cam.zoom / 2) b = { x: b.x - CLIP_W * cam.zoom, y: b.y };
      if (a.x - b.x > CLIP_W * cam.zoom / 2) b = { x: b.x + CLIP_W * cam.zoom, y: b.y };
      if ((a.x < -200 && b.x < -200) || (a.x > W + 200 && b.x > W + 200) || (a.y > H + 120 && b.y > H + 120) || (a.y < -120 && b.y < -120)) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const bow = Math.min(160, len * 0.18);
      const cx = mx - (dy / len) * bow, cy = my + (dx / len) * bow;
      const alpha = fade * clamp(0.16 + Math.sqrt(pot / 5e6) * 0.45, 0.18, 0.74);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 138, 166, ${alpha})`;
      ctx.lineWidth = clamp(0.5 + Math.sqrt(pot / 1e5) * 0.42, 0.6, 3.4);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
    // moving particles along major corridors — people moving along existing diaspora ties (schematic)
    const particleFlows = [...topFlows].slice(0, 18);
    particleFlows.forEach((f, i) => {
      const key = `${f.originCode}>${f.destCode}`;
      const pot = snap.flowPotential(key);
      if (pot <= 0) return;
      const a = project(f.originLon, f.originLat, cam);
      let b = project(f.destLon, f.destLat, cam);
      if (b.x - a.x > CLIP_W * cam.zoom / 2) b = { x: b.x - CLIP_W * cam.zoom, y: b.y };
      if (a.x - b.x > CLIP_W * cam.zoom / 2) b = { x: b.x + CLIP_W * cam.zoom, y: b.y };
      if ((a.x < -200 && b.x < -200) || (a.x > W + 200 && b.x > W + 200)) return;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const bow = Math.min(160, len * 0.18);
      const cx = mx - (dy / len) * bow, cy = my + (dx / len) * bow;
      const r = clamp(1.8 + Math.sqrt(pot / 1e6) * 0.9, 2, 5.5);
      for (let k = 0; k < 2; k++) {
        const u = ((t * 0.34 + i * 0.137 + k * 0.5) % 1);
        const px = (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * cx + u * u * b.x;
        const py = (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * cy + u * u * b.y;
        if (px < 0 || px > W || py < 0 || py > 512) continue;
        const al = fade * Math.sin(Math.PI * u) * clamp(0.35 + Math.sqrt(pot / 5e6) * 0.5, 0.35, 0.9);
        ctx.save();
        ctx.globalAlpha = al;
        ctx.fillStyle = '#fff0f5';
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    });
    // destination bubbles: interpolate migrant values from bracket snapshots
    const destVal = (code: string) => {
      const dA = snap.da.destinations.find((x) => x.code === code);
      const dB = snap.db.destinations.find((x) => x.code === code);
      const mag = lerp(dA?.migrants || 0, dB?.migrants || 0, snap.f);
      const sh = lerp(dA?.sharePct || 0, dB?.sharePct || 0, snap.f);
      return { migrants: mag, sharePct: sh };
    };
    const dests = [...snap.db.destinations].map((d) => ({ ...d, ...destVal(d.code) })).filter((d) => d.migrants > 0);
    for (const d of dests.filter((x) => !x.highIncome)) {
      const p = project(d.lon, d.lat, cam);
      if (p.x < -30 || p.x > W + 30 || p.y < -30 || p.y > H + 30) continue;
      const r = Math.max(1.8, Math.min(8, Math.sqrt(d.migrants / 1e5) * 0.55));
      ctx.save();
      ctx.globalAlpha = fade * 0.28;
      ctx.fillStyle = '#63c7f2';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    const hiDests = dests.filter((x) => x.highIncome).sort((a, b) => b.migrants - a.migrants);
    for (const d of hiDests) {
      const p = project(d.lon, d.lat, cam);
      if (p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) continue;
      const r = Math.max(3, Math.min(22, Math.sqrt(d.migrants / 1e5) * 0.86));
      const isSel = plan.selDest?.code === d.code;
      ctx.save();
      ctx.globalAlpha = fade * 0.82;
      ctx.fillStyle = '#ff6fa0';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = isSel ? '#d6ff4b' : '#ffe6ee';
      ctx.lineWidth = isSel ? 3 : 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    // labels for top 4 high-income destinations (offset to limit collisions)
    const labelSpots = [
      { dx: 14, dy: -24 }, { dx: -14, dy: -28 }, { dx: 16, dy: 20 }, { dx: -16, dy: 24 }, { dx: 18, dy: -4 }, { dx: -18, dy: 2 },
    ];
    const top4 = hiDests.slice(0, 5);
    ctx.save();
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    top4.forEach((d, i) => {
      const p = project(d.lon, d.lat, cam);
      if (p.x < 10 || p.x > W - 10 || p.y < 30 || p.y > H - 180) return;
      const spot = labelSpots[i % labelSpots.length];
      const txt1 = simplifyName(d.name);
      const txt2 = `${fmtM(d.migrants)} · ${d.sharePct.toFixed(1)}% of pop.`;
      const w1 = ctx.measureText(txt1).width;
      const w2 = ctx.measureText(txt2).width;
      const w = Math.max(w1, w2) + 16;
      let x = p.x + spot.dx; let y = p.y + spot.dy;
      if (x + w > W - 10) x = p.x - w - Math.abs(spot.dx);
      if (x < 10) x = 10;
      y = clamp(y, 80, H - 205 - 44);
      ctx.fillStyle = 'rgba(8, 12, 11, 0.84)';
      roundRect(ctx, x, y, w, 40, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 111, 160, 0.45)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f6f2e7'; ctx.textAlign = 'left';
      ctx.fillText(txt1, x + 8, y + 16);
      ctx.fillStyle = '#ffb3c5'; ctx.font = '500 11.5px "IBM Plex Mono", monospace';
      ctx.fillText(txt2, x + 8, y + 32);
      ctx.font = '600 13px "IBM Plex Mono", monospace';
    });
    ctx.restore();
    yearBig = String(Math.round(yearFloat));
    yearSub = 'corridor-weighted ceiling · NOT a forecast';
    const hiByM = hiDests.slice(0, 4).map((d) => `${simplifyName(d.name)} ${fmtM(d.migrants)}${d.sharePct ? ` (${d.sharePct.toFixed(1)}% pop.)` : ''}`);
    let line2: string;
    if (plan.selDest && plan.selDestIsHighIncome) {
      const d = destVal(plan.selDest.code);
      const originNames = [...snap.db.flows].filter((f) => f.destCode === plan.selDest!.code).sort((a, b) => b.potential - a.potential).slice(0, 3).map((f) => f.originName).join(', ');
      line2 = `${plan.selDest.name}: corridor-weighted ceiling ≈ ${fmtM(d.migrants)} (${d.sharePct.toFixed(1)}% of 2024 population)${originNames ? ` — top existing corridors: ${originNames}` : ''}.`;
    } else {
      line2 = `Largest ceilings: ${hiByM.join(' · ')}.`;
    }
    caption = {
      kicker: 'MIGRATION INTO RICH COUNTRIES · SCIENTIFICALLY HONEST CEILING',
      title: 'What can we honestly say about migration into rich countries?',
      lines: [
        "Groundswell projects internal migration only. Routing each origin country's projected internal climate migrants along existing 2024 UN DESA diaspora shares gives an upper-bound corridor ceiling — not a forecast.",
        line2,
      ],
      tiny: 'Ceiling assumes every projected internal climate migrant could move abroad and fixed 2024 diaspora shares; ignores policy, cost, return and future corridors. Gulf states show high shares because existing migrant stocks are already a large share of population.',
    };
    pinLabel = null;
  } else {
    // outro
    yearFloat = 2100;
    legendKind = 'land';
    drawRasterAtYear(ctx, cam, assets.frames.land, 2100, 0.82);
    yearBig = String(report.meta.year);
    yearSub = `${sc} · selected snapshot`;
    caption = {
      kicker: 'HOW SCREWED? · THE TAKEAWAY',
      title: `${place} · ${sc}`,
      lines: [
        `In ${report.meta.year}: Screwed Index ${Math.round(report.score.value)}/100 — ${report.score.tier.label}. Extreme Weather Index ${Math.round(report.extreme.index)}/100 (${report.extreme.level}).`,
        'Read the chapters, inspect any year, and share the progression link — or this clip — with someone who should see it.',
      ],
      tiny: 'Scenario-conditional 20-year medians with hot-tail model ranges; recent observed heat is reanalysis, not a forecast. Educational screening tool — not insurance, medical, property or evacuation advice.',
    };
    pinLabel = place;
  }

  // Vignette + top/bottom gradients for legibility
  const topGrad = ctx.createLinearGradient(0, 0, 0, 150);
  topGrad.addColorStop(0, 'rgba(4,7,6,0.88)');
  topGrad.addColorStop(1, 'rgba(4,7,6,0)');
  ctx.fillStyle = topGrad; ctx.fillRect(0, 0, W, 150);
  const botGrad = ctx.createLinearGradient(0, H - 300, 0, H);
  botGrad.addColorStop(0, 'rgba(4,7,6,0)');
  botGrad.addColorStop(0.7, 'rgba(4,7,6,0.72)');
  botGrad.addColorStop(1, 'rgba(4,7,6,0.92)');
  ctx.fillStyle = botGrad; ctx.fillRect(0, H - 300, W, 300);

  // Selected place pin
  if (pinVisible && scene.id !== 'inbound') {
    ctx.save();
    ctx.fillStyle = 'rgba(214,255,75,0.2)';
    ctx.beginPath(); ctx.arc(pin.x, pin.y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d6ff4b';
    ctx.beginPath(); ctx.arc(pin.x, pin.y, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(10,14,12,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(pin.x, pin.y, 5.2, 0, Math.PI * 2); ctx.stroke();
    if (pinLabel) {
      ctx.font = '700 15px "Bricolage Grotesque", "Arial", sans-serif';
      const tw = ctx.measureText(pinLabel).width;
      const bw = tw + 20;
      const bx = clamp(pin.x + 12, 12, W - bw - 12);
      const by = clamp(pin.y - 38, 84, H - 230);
      ctx.fillStyle = 'rgba(8,12,11,0.86)';
      roundRect(ctx, bx, by, bw, 30, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(214,255,75,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f4f0e5'; ctx.textAlign = 'left';
      ctx.fillText(pinLabel, bx + 10, by + 21);
    }
    ctx.restore();
  }

  // Top brand + scene info
  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#d6ff4b';
  ctx.beginPath(); ctx.arc(46, 38, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0a0d0c';
  ctx.font = '800 15px "Bricolage Grotesque", "Arial", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('H', 46, 43);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f6f2e7';
  ctx.font = '800 24px "Bricolage Grotesque", "Arial", sans-serif';
  ctx.fillText('HOW SCREWED?', 68, 45);
  ctx.font = '500 10.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(214,255,75,0.92)';
  ctx.fillText(`HOW ${place.toUpperCase()} FARES · ${sc}`, 68, 62);
  // scene counter
  ctx.font = '600 10px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(244,240,229,0.8)';
  ctx.fillText(`SCENE ${idx + 1}/${CLIP_SCENES.length} · ${scene.label.toUpperCase()}`, 68, 80);
  // top right year
  if (yearBig) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f6f2e7';
    ctx.font = '800 46px "Bricolage Grotesque", "Arial", sans-serif';
    ctx.fillText(yearBig, W - 42, 56);
    if (yearSub) {
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = 'rgba(244,240,229,0.75)';
      ctx.fillText(yearSub.toUpperCase(), W - 42, 75);
    }
  }
  ctx.restore();

  // Legend chip (top-left under brand)
  if (legendKind) {
    ctx.save();
    const lx = 36, ly = 96, lw = 246, lh = 44;
    ctx.fillStyle = 'rgba(8,12,11,0.76)';
    roundRect(ctx, lx, ly, lw, lh, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = '600 9.2px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(244,240,229,0.85)';
    ctx.textAlign = 'left';
    let title = 'SCREWED INDEX · LAND STRESS · 0–100';
    if (legendKind === 'extreme') title = 'EXTREME WEATHER INDEX · 0–100';
    if (legendKind === 'migration') title = 'CLIMATE MIGRATION · NET CHANGE';
    if (legendKind === 'inbound') title = 'INBOUND CEILING · RICH COUNTRIES';
    ctx.fillText(title, lx + 10, ly + 16);
    if (legendKind === 'inbound') {
      ctx.fillStyle = '#ff6fa0'; ctx.beginPath(); ctx.arc(lx + 14, ly + 31, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b9c5be'; ctx.font = '500 8px "IBM Plex Mono", monospace'; ctx.fillText('High-income destination', lx + 23, ly + 34);
      ctx.strokeStyle = '#ff8aa6'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx + 148, ly + 31); ctx.lineTo(lx + 162, ly + 31); ctx.stroke();
      ctx.fillStyle = '#b9c5be'; ctx.fillText('Corridor flow', lx + 167, ly + 34);
    } else {
      const grad = ctx.createLinearGradient(lx + 10, 0, lx + lw - 10, 0);
      if (legendKind === 'land') {
        grad.addColorStop(0, 'rgba(120,232,158,0)'); grad.addColorStop(0.25, '#d6ff4b'); grad.addColorStop(0.55, '#ff9536'); grad.addColorStop(0.8, '#ff2e66'); grad.addColorStop(1, '#e440dc');
      } else if (legendKind === 'extreme') {
        grad.addColorStop(0, 'rgba(96,224,196,0)'); grad.addColorStop(0.25, '#ffe454'); grad.addColorStop(0.55, '#ff563a'); grad.addColorStop(0.8, '#ff2e76'); grad.addColorStop(1, '#d64af6');
      } else {
        grad.addColorStop(0, '#3e6eff'); grad.addColorStop(0.35, '#4ec6fa'); grad.addColorStop(0.5, 'rgba(11,17,20,0.6)'); grad.addColorStop(0.65, '#ff7068'); grad.addColorStop(1, '#ff40aa');
      }
      ctx.fillStyle = grad;
      roundRect(ctx, lx + 10, ly + 26, lw - 20, 7, 4); ctx.fill();
      if (legendKind === 'migration') {
        ctx.font = '500 7.5px "IBM Plex Mono", monospace'; ctx.fillStyle = 'rgba(244,240,229,0.7)';
        ctx.fillText('← leaving', lx + 10, ly + 42); ctx.textAlign = 'right'; ctx.fillText('arriving →', lx + lw - 10, ly + 42); ctx.textAlign = 'left';
      }
    }
    ctx.restore();
  }

  // Caption card
  ctx.save();
  const cx = 36, cy = 500, cw = W - 72, ch = 192;
  ctx.fillStyle = 'rgba(8,12,11,0.9)';
  roundRect(ctx, cx, cy, cw, ch, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 1; ctx.stroke();
  // left accent
  const accent = scene.id === 'inbound' ? '#ff6fa0' : scene.id === 'migration' ? '#5b9cff' : scene.id === 'extreme' ? '#ff5e7a' : '#d6ff4b';
  ctx.fillStyle = accent;
  roundRect(ctx, cx + 1, cy + 16, 3, ch - 32, 2); ctx.fill();
  ctx.textAlign = 'left';
  ctx.font = '600 9.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = accent;
  ctx.fillText(caption.kicker, cx + 20, cy + 24);
  ctx.fillStyle = '#f6f2e7';
  ctx.font = '800 26px "Bricolage Grotesque", "Arial", sans-serif';
  ctx.fillText(wrapLines(ctx, caption.title, cw - 40, 1)[0] || caption.title, cx + 20, cy + 53);
  // body lines
  ctx.font = '500 15.5px "Bricolage Grotesque", "Arial", sans-serif';
  let by = cy + 77;
  const bodyText = caption.lines.filter(Boolean).join(' ');
  const bodyLines = wrapLines(ctx, bodyText, cw - 40, 4);
  ctx.fillStyle = 'rgba(232,240,235,0.94)';
  for (const line of bodyLines) {
    ctx.fillText(line, cx + 20, by);
    by += 20;
  }
  // tiny footnote (up to 2 lines)
  ctx.font = '500 10.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(154,166,159,0.95)';
  const tinyLines = wrapLines(ctx, caption.tiny, cw - 40, 2);
  ctx.fillText(tinyLines[0] || '', cx + 20, cy + ch - 26);
  if (tinyLines[1]) ctx.fillText(tinyLines[1], cx + 20, cy + ch - 13);
  ctx.restore();

  // Progress bar at very bottom
  ctx.save();
  const px = 36, py = H - 8, pw = W - 72;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, px, py, pw, 3, 2); ctx.fill();
  ctx.fillStyle = '#d6ff4b';
  roundRect(ctx, px, py, Math.max(1, pw * clamp(t / CLIP_DURATION, 0, 1)), 3, 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const s of CLIP_SCENES) {
    if (s.start <= 0) continue;
    const sx = px + pw * (s.start / CLIP_DURATION);
    ctx.fillRect(sx, py - 2, 1, 7);
  }
  ctx.restore();
}
