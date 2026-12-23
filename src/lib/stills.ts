/** Every picture in the video, drawn sharp before it starts: the globe scenes and the real town, one danger lit up at a time. */
import { Map as MlMap, setWorkerUrl, type CanvasSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { NOW, at, dangerColor, type Moment, type PlaceData, type Sc } from '../../shared/story.js';
import { t } from '../../shared/i18n.js';
import { HARM, addCloseUp, paintCloseUp, restyle, tint } from '../ui/closeup';
import { MERC, MercatorPainter, SoftGlobe, type Field, type Grid } from './fields';

setWorkerUrl(workerUrl);
export const STILL_W = 1080, STILL_H = 1240, FOCUS_Y = 500; // the subject sits above the words
const CW = STILL_W / 2, CH = STILL_H / 2, PAD = CH - FOCUS_Y; // css pixels; bottom padding puts the centre at FOCUS_Y / 2
const LAYER: Record<string, string> = { heat: 'heat', coast: 'sea', fire: 'fire', dry: 'dry', water: 'water', flood: 'flood', wet: 'flood' };
interface Spot { x: number; y: number; name: string; up: boolean }
export interface Still { image: HTMLCanvasElement; chip: { label: string; color: string } | null; pins: Spot[]; event: { x: number; y: number } | null }
interface Ask { lat: number; lon: number; year: number; radius?: number; zoom?: number; field: 'overall' | 'storm'; solo?: string; chip: Still['chip']; names: { lat: number; lon: number; name: string }[]; event?: { lat: number; lon: number } }

/** What each scene should show: intro, one per moment, ending. `radius` is the globe's, in css pixels. */
function asks(d: PlaceData, sc: Sc, moments: Moment[]): Ask[] {
  const p = d.place, home = { lat: p.lat, lon: p.lon, name: p.name };
  const world = (year: number, radius: number): Ask => ({ lat: Math.max(-50, Math.min(50, p.lat)), lon: p.lon, year, radius, field: 'overall', chip: null, names: [home] });
  return [world(NOW, 330), ...moments.map((e): Ask => {
    const solo = LAYER[e.key], year = Math.max(NOW, e.year);
    if (solo && !(solo === 'sea' && !d.seaFlood)) {
      const h = HARM.find((x) => x.key === solo)!, v = (at(d, d.sc[sc][h.score] || [], year) as number | null) ?? 0;
      const c = e.at ? { lat: (p.lat + e.at.lat) / 2, lon: (p.lon + e.at.lon) / 2 } : p;
      const far = e.at ? Math.hypot((e.at.lon - p.lon) * Math.cos((c.lat * Math.PI) / 180), e.at.lat - p.lat) * 111 : 0;
      return { lat: c.lat, lon: c.lon, year, zoom: e.at ? Math.max(7.7, Math.min(10.5, 14.6 - Math.log2(Math.max(8, far)))) : solo === 'sea' ? 11.6 : solo === 'heat' ? 10.6 : solo === 'water' ? 9.3 : 9.9, field: 'overall', solo, chip: { label: e.key === 'wet' ? t('Heavier rain feeds these rivers') : e.key === 'water' ? t(h.label) : `${t(h.label)}: ${t(h.what)}`, color: solo === 'fire' ? '#ff8a24' : tint(h, v) }, names: [home], event: e.at };
    }
    if (e.twin?.lat !== undefined) {
      const w = e.twin, dl = ((w.lon! - p.lon + 540) % 360) - 180, km = w.km ?? 3000;
      return { lat: (p.lat + w.lat!) / 2, lon: p.lon + dl / 2, year, radius: Math.max(225, Math.min(1100, 1150000 / km)), field: 'overall', chip: null, names: [home, { lat: w.lat!, lon: w.lon!, name: w.name! }] };
    }
    if (e.key === 'storm') return { ...home, year, radius: 700, field: 'storm', chip: { label: t('Hurricanes'), color: dangerColor(e.score) }, names: [home] };
    return { ...world(year, 700), lat: p.lat };
  }), world(2100, 235)];
}
const spots = (names: Ask['names'], to: (q: { lat: number; lon: number }) => { x: number; y: number }): Spot[] => {
  const pts = names.map((q) => ({ ...to(q), name: q.name })), top = Math.min(...pts.map((q) => q.y));
  return pts.map((q) => ({ ...q, up: q.y === top && q.y > 420 }));
};
const settle = (m: MlMap, ms: number) => new Promise<void>((done) => { const t = setTimeout(done, ms); m.once('idle', () => { clearTimeout(t); done(); }); });
const sheet = () => { const c = document.createElement('canvas'); c.width = STILL_W; c.height = STILL_H; const x = c.getContext('2d')!; x.fillStyle = '#0e1214'; x.fillRect(0, 0, STILL_W, STILL_H); return [c, x] as const; };
const grab = (m: MlMap) => new Promise<HTMLCanvasElement>((done) => {
  // The WebGL buffer is only readable inside the render call.
  m.once('render', () => { const [c, x] = sheet(); x.drawImage(m.getCanvas(), 0, 0, STILL_W, STILL_H); done(c); });
  m.triggerRepaint();
});

export async function drawStills(d: PlaceData, sc: Sc, moments: Moment[], grid: Grid, fields: Record<Ask['field'], Field>, tick: (done: number) => void, signal: AbortSignal): Promise<Still[]> {
  const list = asks(d, sc, moments), out: Still[] = [];
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:-3000px;top:0;width:${CW}px;height:${CH}px`;
  box.setAttribute('aria-hidden', 'true'); box.inert = true;
  document.body.append(box);
  let m: MlMap | undefined;
  try {
    m = new MlMap({ container: box, style: 'https://tiles.openfreemap.org/styles/dark', center: [d.place.lon, d.place.lat], zoom: 2, minZoom: -1, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 2 });
    m.on('error', () => { /* a missing tile is not fatal */ });
    await new Promise<void>((done, fail) => { m!.once('load', () => done()); setTimeout(() => fail(new Error('map timeout')), 15000); });
    m.setProjection({ type: 'globe' });
    const painter = new MercatorPainter(grid, 1);
    m.addSource('danger', { type: 'canvas', canvas: painter.canvas, animate: false, coordinates: [[-180, MERC.north], [180, MERC.north], [180, MERC.south], [-180, MERC.south]] });
    m.addLayer({ id: 'danger', type: 'raster', source: 'danger', paint: { 'raster-fade-duration': 0 } }, m.getLayer('waterway') ? 'waterway' : undefined);
    restyle(m); addCloseUp(m); m.setPadding({ top: 0, left: 0, right: 0, bottom: PAD });
    for (const a of list) {
      if (signal.aborted) break;
      // On the globe, MapLibre's zoom is relative to the latitude in the middle.
      const zoom = a.zoom ?? Math.log2((2 * Math.PI * a.radius! * Math.cos((a.lat * Math.PI) / 180)) / 512);
      m.setPaintProperty('danger', 'raster-opacity', a.solo ? 0.08 : 1);
      if (!a.solo) { painter.paintFine(fields[a.field], a.year); const s = m.getSource('danger') as CanvasSource; s.play(); s.pause(); }
      paintCloseUp(m, d, sc, a.year, a.solo ?? null, true);
      m.jumpTo({ center: [a.lon, a.lat], zoom });
      await settle(m, 7000);
      const px = (q: { lat: number; lon: number }) => { const v = m!.project([q.lon, q.lat]); return { x: v.x * 2, y: v.y * 2 }; };
      out.push({ image: await grab(m), chip: a.chip, pins: spots(a.names, px), event: a.event ? px(a.event) : null });
      tick(out.length / list.length);
    }
  } catch { /* no WebGL or no network: the rest is drawn in software below */ }
  m?.remove(); box.remove();
  if (signal.aborted) return out;
  const soft = new SoftGlobe(grid, STILL_W, STILL_H);
  for (const a of list.slice(out.length)) {
    const r = (a.radius ?? 900) * 2, shift = (STILL_H / 2 - FOCUS_Y) / r * 57.3, lat = Math.max(-85, a.lat - shift);
    soft.paint(fields[a.field], a.year, lat, a.lon, r);
    const [c, x] = sheet(); x.drawImage(soft.canvas, 0, 0);
    out.push({ image: c, chip: a.solo ? null : a.chip, pins: spots(a.names, (q) => soft.project(q.lat, q.lon, lat, a.lon, r)), event: null });
    tick(out.length / list.length);
  }
  return out;
}
