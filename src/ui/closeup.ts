/** The town close-up, shared by the live map and the video: every danger painted on the thing it harms. */
import { getLang, k } from '../../shared/i18n.js';
import type { Map as MlMap } from 'maplibre-gl';
import { at, type PlaceData, type Sc } from '../../shared/story.js';
import type { FieldMode } from '../lib/fields';

/**
 * Close-up: every danger is painted on the thing it harms, and gets stronger with the chosen year.
 * calm/bad are the colours at danger 0 and 80+.
 */
type Rgb = [number, number, number];
export const HARM: { key: FieldMode; score: string; label: string; what: string; calm: Rgb; bad: Rgb; ids: string[] }[] = [
  { key: 'sea', score: 'coast', label: k('Rising sea'), what: k('Low shore'), calm: [38, 190, 214], bad: [70, 240, 255], ids: ['l-sea'] },
  { key: 'flood', score: 'flood', label: k('River floods'), what: k('Rivers'), calm: [58, 130, 230], bad: [96, 165, 255], ids: ['l-river-glow', 'l-river', 'l-riverbed'] },
  { key: 'fire', score: 'fire', label: k('Wildfire'), what: k('Forests'), calm: [52, 160, 84], bad: [52, 160, 84], ids: ['l-forest'] },
  { key: 'heat', score: 'heat', label: k('Heat'), what: k('Built-up areas'), calm: [128, 112, 122], bad: [232, 34, 92], ids: ['l-city'] },
  { key: 'dry', score: 'dry', label: k('Drought'), what: k('Farmland'), calm: [122, 134, 62], bad: [214, 160, 78], ids: ['l-farm'] },
  { key: 'water', score: 'water', label: k('Water supply'), what: k('Lakes'), calm: [64, 150, 214], bad: [206, 232, 250], ids: ['l-lake'] },
];
export const tint = (h: (typeof HARM)[number], v: number) => { const t = Math.min(1, Math.max(0, v) / 80); return `rgb(${h.calm.map((c, i) => Math.round(c + (h.bad[i] - c) * t)).join(',')})`; };
export const CLOSE = 7;
export const fade = (v: number) => ['interpolate', ['linear'], ['zoom'], CLOSE - 1, 0, CLOSE + 0.6, v] as any;

/** Forest stays green; fire danger shows as embers scattered over it. */
const embers = () => {
  const n = 40, d = new Uint8Array(n * n * 4);
  for (const [x, y, r] of [[7, 8, 2.6], [27, 4, 1.8], [18, 20, 3], [35, 25, 2.4], [5, 31, 2], [25, 35, 2.6]]) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(i - x, j - y))), o = (j * n + i) * 4; if (a * 255 > d[o + 3]) d.set([255, 138, 36, a * 255], o);
  }
  return { width: n, height: n, data: d };
};
export const emberLevel = (v: number) => Math.max(0, Math.min(1, (v - 12) / 55));

/** Dark basemap tweaks: crisp dark sea, quiet borders, readable English place names. */
// MapLibre draws these scripts correctly by itself; Arabic, Urdu, Hindi and Bengali would come out broken, so they get Latin names.
const DRAWS = ['es', 'fr', 'pt', 'de', 'id', 'tr', 'ru', 'zh'];
export function labels(m: MlMap) {
  const own = DRAWS.includes(getLang()) ? [['get', `name:${getLang()}`]] : [];
  for (const l of m.getStyle().layers) if (l.type === 'symbol' && l.id.startsWith('place_')) m.setLayoutProperty(l.id, 'text-field', ['coalesce', ...own, ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']] as any);
}
export function restyle(m: MlMap) {
  labels(m);
    // Vector water above the grid gives a crisp coast at every zoom.
    if (m.getLayer('water')) { m.moveLayer('water', m.getLayer('waterway') ? 'waterway' : undefined); m.setPaintProperty('water', 'fill-color', '#121e24'); }
    for (const l of m.getStyle().layers) if (/place_(state|province)/.test(l.id)) m.setLayerZoomRange(l.id, 4, 24);
  for (const l of m.getStyle().layers) if (/country_(minor|other)/.test(l.id)) m.setLayerZoomRange(l.id, 2.6, 24); // fewer names on the whole globe
  for (const l of m.getStyle().layers) if (l.type === 'line' && l.id.startsWith('boundary')) { m.setPaintProperty(l.id, 'line-color', '#0e1214'); m.setPaintProperty(l.id, 'line-opacity', 0.55); }
    for (const l of m.getStyle().layers) if (l.type === 'symbol' && l.id.startsWith('place_')) { m.setPaintProperty(l.id, 'text-color', '#f6f1e7'); m.setPaintProperty(l.id, 'text-halo-color', 'rgba(14,18,20,.85)'); m.setPaintProperty(l.id, 'text-halo-width', 1.4); }
}

export function addCloseUp(m: MlMap) {
  const under = m.getLayer('water') ? 'water' : undefined, over = m.getLayer('waterway') ? 'waterway' : undefined;
  const v = { source: 'openmaptiles', minzoom: CLOSE - 1 };
  const cls = (...c: string[]) => ['in', ['get', 'class'], ['literal', c]] as any;
  m.addLayer({ id: 'l-farm', type: 'fill', ...v, 'source-layer': 'landcover', filter: cls('farmland'), paint: { 'fill-opacity': fade(0.5), 'fill-antialias': false } }, under);
  m.addLayer({ id: 'l-city', type: 'fill', ...v, 'source-layer': 'landuse', filter: cls('residential', 'suburb', 'quarter', 'neighbourhood', 'commercial', 'industrial', 'retail'), paint: { 'fill-opacity': fade(0.55), 'fill-antialias': false } }, under);
  m.addLayer({ id: 'l-forest', type: 'fill', ...v, 'source-layer': 'landcover', filter: cls('wood'), paint: { 'fill-opacity': fade(0.85), 'fill-antialias': false } }, under);
  m.addLayer({ id: 'l-green', type: 'fill', ...v, 'source-layer': 'landcover', filter: cls('grass', 'wetland'), paint: { 'fill-color': '#3f7f52', 'fill-opacity': fade(0.4), 'fill-antialias': false } }, 'l-forest');
  m.addImage('embers', embers(), { pixelRatio: 2 });
  m.addLayer({ id: 'l-embers', type: 'fill', ...v, 'source-layer': 'landcover', filter: cls('wood'), paint: { 'fill-pattern': 'embers', 'fill-opacity': 0 } }, under);
  m.addSource('dem', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 13, encoding: 'terrarium', attribution: 'Terrain: Mapzen/AWS' });
  m.addLayer({ id: 'l-sea', type: 'color-relief', source: 'dem', minzoom: CLOSE, layout: { visibility: 'none' }, paint: { 'color-relief-opacity': 0.9 } } as any, under);
  m.addLayer({ id: 'l-lake', type: 'fill', ...v, 'source-layer': 'water', filter: cls('lake', 'pond', 'reservoir'), paint: { 'fill-opacity': fade(0.8) } }, over);
  m.addLayer({ id: 'l-riverbed', type: 'fill', ...v, 'source-layer': 'water', filter: cls('river'), paint: { 'fill-opacity': fade(0.85) } }, over);
  m.addLayer({ id: 'l-river-glow', type: 'line', ...v, 'source-layer': 'waterway', filter: cls('river'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-opacity': fade(0.22) } });
  m.addLayer({ id: 'l-river', type: 'line', ...v, 'source-layer': 'waterway', filter: cls('river', 'canal'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-opacity': fade(0.95), 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.2, 10, 2.4, 14, 5] } });
  for (const id of ['l-river-glow', 'l-river']) { const first = m.getStyle().layers.find((l) => l.type === 'symbol')?.id; if (first) m.moveLayer(id, first); }
}

/** Colour each layer for a year. `solo` keeps one danger bright and dims the others. */
export function paintCloseUp(m: MlMap, data: PlaceData, sc: Sc, year: number, solo: string | null, vivid = false) {
  const rise = data.seaFlood ? at(data, data.sc[sc].sea, year, 2) : 0;
  const supply = HARM.find((h) => h.key === 'water')!;
  for (const h of HARM) {
    // Rivers are water supply too: they light up with the lakes when water is singled out.
    const src = solo === 'water' && h.key === 'flood' ? supply : h;
    const v = (at(data, data.sc[sc][src.score] || [], year) as number | null) ?? 0, dim = solo && solo !== src.key ? (h.key === 'fire' ? 0.5 : vivid ? 0.3 : 0.18) : 1, c = tint(src, v);
    for (const id of h.ids) {
      if (id === 'l-sea') continue;
      const line = id.startsWith('l-river') && id !== 'l-riverbed', full = { 'l-farm': 0.5, 'l-city': 0.55, 'l-forest': 0.85, 'l-lake': 0.8, 'l-riverbed': 0.85, 'l-river-glow': 0.22, 'l-river': 0.95 }[id]!;
      m.setPaintProperty(id, line ? 'line-color' : 'fill-color', c);
      m.setPaintProperty(id, line ? 'line-opacity' : 'fill-opacity', fade(vivid && solo === src.key ? Math.min(1, full * 1.6) : full * dim));
    }
    if (h.key === 'fire') m.setPaintProperty('l-embers', 'fill-opacity', fade(emberLevel(v) * (dim < 1 ? 0 : 1)));
    if (h.key === 'flood') m.setPaintProperty('l-river-glow', 'line-width', ['interpolate', ['linear'], ['zoom'], 7, 3 + v / 14, 11, 7 + v / 5]);
  }
  const flood = data.seaFlood;
  m.setLayoutProperty('l-sea', 'visibility', flood ? 'visible' : 'none');
  if (flood) {
    const now = flood.rp100, then = now + Math.max(0.02, rise), k = solo && solo !== 'sea' ? 0.15 : 1;
    m.setPaintProperty('l-sea', 'color-relief-opacity', 0.92 * k);
    m.setPaintProperty('l-sea', 'color-relief-color', ['interpolate', ['linear'], ['elevation'], -16, 'rgba(0,0,0,0)', -15, 'rgba(24,150,190,.8)', now, 'rgba(24,150,190,.8)', now + 0.01, 'rgba(120,250,255,1)', then, 'rgba(120,250,255,1)', then + 0.01, 'rgba(0,0,0,0)'] as any);
  }
}
