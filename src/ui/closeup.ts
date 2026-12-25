/** The town close-up, shared by the live map and the video: every danger painted on the thing it harms. */
import { getLang, k } from '../../shared/i18n.js';
import type { Map as MlMap } from 'maplibre-gl';
import { SAT_PAINT, SAT_SOURCE } from '../lib/satellite';
import { at, dangerColor, type PlaceData, type Sc } from '../../shared/story.js';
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
  m.addSource('dem', { type: 'raster-dem', tiles: ['dem://{z}/{x}/{y}'], tileSize: 256, maxzoom: 13, encoding: 'terrarium', attribution: 'Terrain: Mapzen/AWS' });
  m.addLayer({ id: 'l-sea', type: 'color-relief', source: 'dem', minzoom: CLOSE, layout: { visibility: 'none' }, paint: { 'color-relief-opacity': 0.9 } } as any, under);
  m.addLayer({ id: 'l-lake', type: 'fill', ...v, 'source-layer': 'water', filter: cls('lake', 'pond', 'reservoir'), paint: { 'fill-opacity': fade(0.8) } }, over);
  m.addLayer({ id: 'l-riverbed', type: 'fill', ...v, 'source-layer': 'water', filter: cls('river'), paint: { 'fill-opacity': fade(0.85) } }, over);
  m.addLayer({ id: 'l-river-glow', type: 'line', ...v, 'source-layer': 'waterway', filter: cls('river'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-opacity': fade(0.22) } });
  m.addLayer({ id: 'l-river', type: 'line', ...v, 'source-layer': 'waterway', filter: cls('river', 'canal'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-opacity': fade(0.95), 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.2, 10, 2.4, 14, 5] } });
  for (const id of ['l-river-glow', 'l-river']) { const first = m.getStyle().layers.find((l) => l.type === 'symbol')?.id; if (first) m.moveLayer(id, first); }
}

/** Zooms where the satellite photo takes over from the dark map. */
const PHOTO_IN = 5.6, PHOTO_FULL = CLOSE + 0.4;
const photoFade = (from: number, to: number) => ['interpolate', ['linear'], ['zoom'], PHOTO_IN, from, PHOTO_FULL, to] as any;
const SMALL_NAMES = /place_(suburb|village|other|neighbourhood|hamlet)/;

/** Lay a real photo under the close-up layers and keep the map drawing off it. Returns a function that puts the dark map back. */
export function addPhoto(m: MlMap): () => void {
  m.addSource('sat', SAT_SOURCE);
  m.addLayer({ id: 'sat', type: 'raster', source: 'sat', minzoom: PHOTO_IN, paint: { ...SAT_PAINT, 'raster-opacity': photoFade(0, 1), 'raster-fade-duration': 250 } }, 'l-farm');
  m.addLayer({ id: 'l-wash', type: 'background', minzoom: PHOTO_IN, paint: { 'background-opacity': 0 } }, 'l-farm');
  const layers = m.getStyle().layers, above = layers.slice(layers.findIndex((l) => l.id === 'sat') + 1), back: (() => void)[] = [];
  for (const l of above) {
    const town = SMALL_NAMES.test(l.id), drawing = !l.id.startsWith('l-') && l.id !== 'water' && ((l.type === 'line' && !l.id.startsWith('boundary')) || l.type === 'fill' || (l.type === 'symbol' && !l.id.startsWith('place_')));
    if (!town && !drawing) continue;
    const lo = l.minzoom ?? 0, hi = l.maxzoom ?? 24;
    back.push(() => m.setLayerZoomRange(l.id, lo, hi));
    if (town) m.setLayerZoomRange(l.id, Math.max(lo, 12.6), hi); else m.setLayerZoomRange(l.id, Math.min(lo, CLOSE), Math.min(hi, CLOSE));
  }
  for (const id of ['place_city', 'place_city_large']) if (m.getLayer(id)) { m.setLayoutProperty(id, 'text-anchor', 'top'); m.setLayoutProperty(id, 'text-offset', [0, 0.8]); } // clear of the pin
  m.setPaintProperty('water', 'fill-opacity', photoFade(1, 0));
  return () => { back.forEach((f) => f()); m.setPaintProperty('water', 'fill-opacity', 1); m.setPaintProperty('water', 'fill-color', '#121e24'); for (const id of ['l-wash', 'sat']) if (m.getLayer(id)) m.removeLayer(id); if (m.getSource('sat')) m.removeSource('sat'); };
}

/** Colours of the close-up on the photo, and the key that explains them. */
export const ON_PHOTO: { key: FieldMode; score: string; label: string; color: string }[] = [
  { key: 'heat', score: 'heat', label: k('Heat'), color: '#ff3f5e' }, { key: 'fire', score: 'fire', label: k('Wildfire'), color: '#ff7a1f' }, { key: 'sea', score: 'coast', label: k('Rising sea'), color: '#4fe3f5' },
  { key: 'flood', score: 'flood', label: k('River floods'), color: '#55a4ff' }, { key: 'dry', score: 'dry', label: k('Drought'), color: '#f0c04a' },
];
/** Dangers painted here: those that reach moderate in any year, so the key never changes while the years play; the sea only where there is a coast. */
export const present = (data: PlaceData, sc: Sc) => ON_PHOTO.filter((h) => Math.max(...(data.sc[sc][h.score] || [0]).map((v: any) => v ?? 0)) >= 20 && (h.key !== 'sea' || data.seaFlood));

/** On the photo every danger is laid over the thing it harms, see-through so the town stays recognisable. Choosing one danger shows it alone and stronger. `laid` false leaves the plain photo. */
function paintPhoto(m: MlMap, data: PlaceData, sc: Sc, year: number, layer: string, laid: boolean) {
  const score = (s: string) => (at(data, data.sc[sc][s] || [], year) as number | null) ?? 0, on = (v: number) => Math.min(1, Math.max(0, v) / 80);
  const all = layer === 'overall', here = new Set(all && laid ? present(data, sc).map((h) => h.key as string) : []);
  /** Strength of a danger: alone, among all, or not shown. */
  const pick = (key: string, alone: number, among: number) => (layer === key ? alone : here.has(key) ? among * Math.min(1, Math.max(0, score(key === 'sea' ? 'coast' : key) - 8) / 16) : 0); // grows in from nothing
  const color = Object.fromEntries(ON_PHOTO.map((h) => [h.key, h.color])), heat = score('heat'), fire = score('fire'), dry = score('dry'), river = score('flood');
  for (const id of ['l-city', 'l-farm', 'l-forest', 'l-embers', 'l-riverbed', 'l-lake']) m.setPaintProperty(id, 'fill-opacity-transition', { duration: 900, delay: 0 });
  for (const id of ['l-river', 'l-river-glow']) m.setPaintProperty(id, 'line-opacity-transition', { duration: 900, delay: 0 });
  const fill = (id: string, c: string, v: number) => { m.setPaintProperty(id, 'fill-color', c); m.setPaintProperty(id, 'fill-opacity', fade(v)); };
  const line = (id: string, c: string, v: number) => { m.setPaintProperty(id, 'line-color', c); m.setPaintProperty(id, 'line-opacity', fade(v)); };
  const wash = layer === 'heat' || layer === 'storm' || layer === 'wet';
  // Heat, storms and downpours reach everyone, so alone they wash the whole view; heat is stronger where it is built up.
  // Among all dangers heat is a light tint too: town outlines in the map data have gaps, so painting only those would leave hard edges.
  m.setPaintProperty('l-wash', 'background-opacity-transition', { duration: 900, delay: 0 });
  m.setPaintProperty('l-wash', 'background-color', all ? color.heat : dangerColor(score(layer))); m.setPaintProperty('l-wash', 'background-opacity', photoFade(0, wash ? 0.2 : pick('heat', 0, 0.03 + 0.15 * on(heat))));
  fill('l-city', all ? color.heat : dangerColor(heat), pick('heat', 0.1 + 0.16 * on(heat), 0.02 + 0.07 * on(heat)));
  fill('l-farm', '#e0a63c', pick('dry', 0.28 + 0.3 * on(dry), 0.16 + 0.24 * on(dry)));
  m.setPaintProperty('l-green', 'fill-opacity', 0);
  fill('l-forest', color.fire, pick('fire', 0.14 + 0.34 * on(fire), 0.12 + 0.28 * on(fire)));
  m.setPaintProperty('l-embers', 'fill-opacity', fade(pick('fire', emberLevel(fire), 0.8 * emberLevel(fire))));
  const supply = layer === 'water', blue = supply ? '#8fd0ff' : color.flood;
  fill('l-lake', blue, supply ? 0.75 : pick('flood', 0.35, 0)); fill('l-riverbed', blue, supply ? 0.8 : pick('flood', 0.8, 0.6));
  line('l-river', blue, supply ? 0.95 : pick('flood', 0.95, 0.85)); line('l-river-glow', blue, pick('flood', 0.34, 0.26));
  m.setPaintProperty('l-river-glow', 'line-width', ['interpolate', ['linear'], ['zoom'], 7, 4 + river / 10, 12, 12 + river / 2.6]);
  const sea = pick('sea', 0.8, 0.62), flood = sea ? data.seaFlood : null;
  m.setLayoutProperty('l-sea', 'visibility', flood ? 'visible' : 'none');
  // The height data covers the sea floor too, so the sea itself is drawn flat while flooded land is shown.
  m.setPaintProperty('water', 'fill-color', flood ? '#0f2740' : '#121e24'); m.setPaintProperty('water', 'fill-opacity', photoFade(1, flood ? 1 : 0));
  if (flood) seaRelief(m, flood.rp100, at(data, data.sc[sc].sea, year, 2) ?? 0, sea);
}
function seaRelief(m: MlMap, now: number, rise: number, opacity: number) {
  const then = now + Math.max(0.02, rise);
  m.setPaintProperty('l-sea', 'color-relief-opacity', opacity);
  m.setPaintProperty('l-sea', 'color-relief-color', ['interpolate', ['linear'], ['elevation'], -16, 'rgba(0,0,0,0)', -15, 'rgba(24,150,190,.8)', now, 'rgba(24,150,190,.8)', now + 0.01, 'rgba(120,250,255,1)', then, 'rgba(120,250,255,1)', then + 0.01, 'rgba(0,0,0,0)'] as any);
}

/** Colour each layer for a year. `solo` keeps one danger bright and dims the others. `photo` names the chosen map layer when a satellite photo lies underneath. */
export function paintCloseUp(m: MlMap, data: PlaceData, sc: Sc, year: number, solo: string | null, vivid = false, photo: string | null = null, laid = true) {
  if (photo) return paintPhoto(m, data, sc, year, photo, laid);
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
  if (flood) seaRelief(m, flood.rp100, rise ?? 0, 0.92 * (solo && solo !== 'sea' ? 0.15 : 1));
}
