import { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { addProtocol, AttributionControl, Map as MlMap, Marker, Popup, setWorkerUrl, type CanvasSource, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { EVENT_WORD, at, dangerColor, dangerLabel, dangerWord, facts, type PlaceData, type Sc, type Twin } from '../../shared/story.js';
import { MERC, MercatorPainter, SoftGlobe, loadField, loadGrid, loadJson, sample, type Field, type FieldMode, type Grid } from '../lib/fields';
import { CLOSE, HARM, addCloseUp, addPhoto, labels, paintCloseUp, present, restyle } from './closeup';
import { demProtocol } from '../lib/dem';
import '../map.css';

addProtocol('dem', demProtocol);
import { country, date as day, k, t as tr } from '../../shared/i18n.js';

setWorkerUrl(workerUrl);

export type Layer = FieldMode | 'events';
interface Props {
  lang: string; layer: Layer; sc: Sc; year: number; place: PlaceData['place'] | null; pending: { lat: number; lon: number } | null;
  data: PlaceData | null; onLayer: (l: Layer) => void; twin: Twin | null; idle: boolean; onPick: (lat: number, lon: number) => void; onReady: () => void; focus?: { lat: number; lon: number } | null;
}
interface Tip { x: number; y: number; title: string; score?: number; lines: [string, number | null][]; foot?: string }
const HAZARDS: [FieldMode, string][] = [['heat', 'Heat'], ['dry', 'Drought'], ['fire', 'Wildfire'], ['wet', 'Downpours'], ['flood', 'River floods'], ['water', 'Water supply'], ['storm', 'Hurricanes']];
/** What each thing on the close-up is, and which danger it stands for. */
const THING: Record<string, [string, string]> = { 'l-forest': [k('Forest'), 'fire'], 'l-green': [k('Grass or wetland'), 'dry'], 'l-farm': [k('Farmland'), 'dry'], 'l-city': [k('Built-up area'), 'heat'], 'l-lake': [k('Lake'), 'water'], 'l-river': [k('River'), 'flood'], 'l-riverbed': [k('River'), 'flood'], water: [k('Sea'), 'coast'] };
const EVENT_COLOR: Record<string, string> = { wildfire: '#ff9d4d', flood: '#5db7ff', drought: '#e2c268', cyclone: '#c79bff', heat: '#ff6f7d' };
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => window.innerWidth < 820;

type View = 'close' | 'region' | 'world';
const viewOf = (z: number): View => (z >= CLOSE ? 'close' : z >= 2.6 ? 'region' : 'world');
const WASH = ['interpolate', ['linear'], ['zoom'], 3, 1, 6, 0.8, 8, 0.16, 12, 0.06] as any;

function arc(a: [number, number], b: [number, number]) {
  const pts: [number, number][] = [], D = Math.PI / 180;
  const v = ([lo, la]: [number, number]) => [Math.cos(la * D) * Math.cos(lo * D), Math.cos(la * D) * Math.sin(lo * D), Math.sin(la * D)];
  const p = v(a), q = v(b), w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) || 1e-6;
  let prev = a[0];
  for (let i = 0; i <= 64; i++) {
    const t = i / 64, k = Math.sin((1 - t) * w) / Math.sin(w), l = Math.sin(t * w) / Math.sin(w);
    const [x, y, z] = [0, 1, 2].map((n) => k * p[n] + l * q[n]);
    let lon = Math.atan2(y, x) / D;
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    prev = lon;
    pts.push([lon, Math.asin(z) / D]);
  }
  return pts;
}

export default function Globe(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const state = useRef(props); state.current = props;
  const painter = useRef<MercatorPainter | null>(null);
  const grid = useRef<Grid | null>(null);
  const field = useRef<Field | null>(null);
  const [ready, setReady] = useState(false);
  const [noGl, setNoGl] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);
  const all = useRef<{ sc: Sc; f: Partial<Record<FieldMode, Field>>; towns: [string, string, number, number][] } | null>(null);
  const over = useRef(false);
  const hot = useRef<number | string | null>(null);
  const marker = useRef<Marker | null>(null);
  const { layer, sc, year, place, pending, twin, idle, data } = props;
  const [view, setView] = useState<View>('world');
  const [photo, setPhoto] = useState(false);
  const [laid, setLaid] = useState(false); // first the plain photo, so people see their town; then the dangers fade in
  const flying = useRef(false), aim = useRef<{ lat: number; lon: number } | null>(null);
  const visited = useRef(false), hadTwin = useRef(false);

  useEffect(() => {
    let m: MlMap;
    let dead = false, dropPhoto: (() => void) | null = null, missed = 0;
    try {
      m = new MlMap({
        container: box.current!, style: 'https://tiles.openfreemap.org/styles/dark', center: [18, 24], zoom: small() ? 0.7 : 1.7,
        minZoom: 0.3, maxZoom: 15, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 100,
      });
    } catch { setNoGl(true); return; }
    map.current = m;
    // Keep the subject in the clear area above the controls.
    if (!small()) m.setPadding({ top: 20, bottom: 240, left: 0, right: 0 });
    m.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    m.on('style.load', () => { try { m.setProjection({ type: 'globe' }); } catch { /* flat map is fine */ } });
    // A tapped view button shows its choice at once; the zoom only decides while the reader moves the map by hand.
    m.on('zoom', () => { if (!flying.current) setView(viewOf(m.getZoom())); });
    m.on('moveend', () => { flying.current = false; setView(viewOf(m.getZoom())); });
    m.on('load', async () => {
      try {
        const g = await loadGrid();
        if (dead) return;
        grid.current = g;
        const p = (painter.current = new MercatorPainter(g, small() ? 2 : 1));
        m.addSource('danger', { type: 'canvas', canvas: p.canvas, animate: false, coordinates: [[-180, MERC.north], [180, MERC.north], [180, MERC.south], [-180, MERC.south]] });
        m.addLayer({ id: 'danger', type: 'raster', source: 'danger', paint: { 'raster-resampling': 'linear', 'raster-fade-duration': 0, 'raster-opacity': WASH } }, m.getLayer('waterway') ? 'waterway' : undefined);
        restyle(m);
        addCloseUp(m);
        dropPhoto = addPhoto(m); setPhoto(true);
        m.addSource('arc', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        m.addLayer({ id: 'arc', type: 'line', source: 'arc', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#f6f1e7', 'line-width': 2, 'line-dasharray': [1, 2] } });
        m.addSource('events', { type: 'geojson', generateId: true, data: { type: 'FeatureCollection', features: [] } });
        m.addLayer({ id: 'events', type: 'circle', source: 'events', layout: { visibility: 'none' }, paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['case', ['boolean', ['feature-state', 'hot'], false], 7, 3], 4, ['case', ['boolean', ['feature-state', 'hot'], false], 10, 5], 9, 9] as any, 'circle-stroke-width': 1, 'circle-stroke-color': '#0e1214',
          'circle-color': ['match', ['get', 't'], ...Object.entries(EVENT_COLOR).flat(), '#f6f1e7'] as any } });
        m.addLayer({ id: 'events-near', type: 'circle', source: 'events', minzoom: CLOSE - 1, paint: { 'circle-radius': 7, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#f6f1e7', 'circle-color': ['match', ['get', 't'], ...Object.entries(EVENT_COLOR).flat(), '#f6f1e7'] as any } });
        if (small()) box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
        setReady(true);
      } catch { if (!dead) setFailed(true); }
    });
    m.on('click', (e) => {
      if (m.getLayer('events') && (state.current.layer === 'events' || m.getZoom() >= CLOSE - 1)) {
        const r = 7, hit = m.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['events', 'events-near'] })[0];
        if (hit) {
          const { t, d, n, u } = hit.properties as Record<string, string>;
          const el = document.createElement('div');
          const b = document.createElement('b'); b.textContent = `${tr(EVENT_WORD[t] || t)}, ${day(d)}`;
          const s = document.createElement('span'); s.textContent = n;
          el.append(b, s);
          if (/^https?:/.test(u)) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noreferrer'; a.textContent = tr('Source'); el.append(a); }
          new Popup({ closeButton: true, maxWidth: '260px', className: 'evt' }).setLngLat((hit.geometry as any).coordinates).setDOMContent(el).addTo(m);
          return;
        }
      }
      state.current.onPick(e.lngLat.lat, ((e.lngLat.lng + 540) % 360 + 360) % 360 - 180);
    });
    // Everything on the map explains itself: disasters, forests, rivers, streets, and any point on the globe.
    const heat = (id: number | string | null) => { if (hot.current === id) return; if (hot.current !== null) m.setFeatureState({ source: 'events', id: hot.current }, { hot: false }); if (id !== null) m.setFeatureState({ source: 'events', id }, { hot: true }); hot.current = id; };
    let raf = 0;
    m.on('mousemove', (e) => { over.current = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      if (dead || !m.getLayer('events-near')) return;
      const { layer: ly, year: yr, sc: s, data: d } = state.current, { x, y } = e.point, y5 = Math.round(yr), show = (t: Omit<Tip, 'x' | 'y'> | null) => setTip(t && { x, y, ...t });
      const ev = m.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: ['events', 'events-near'] })[0];
      heat(ev?.id ?? null); m.getCanvas().style.cursor = ev ? 'pointer' : '';
      if (ev) { const q = ev.properties as Record<string, string>; show({ title: q.n, lines: [], foot: `${tr(EVENT_WORD[q.t] || q.t)}, ${day(q.d)}. ${tr('Click for the source.')}` }); return; }
      if (m.getZoom() >= CLOSE && d) {
        const ids = Object.keys(THING).filter((k) => m.getLayer(k)), hit = m.queryRenderedFeatures([[x - 2, y - 2], [x + 2, y + 2]], { layers: ids }).sort((a, b) => Number(b.layer.id.startsWith('l-river')) - Number(a.layer.id.startsWith('l-river')))[0];
        if (!hit) { const o = at(d, d.sc[s].overall, yr); show({ title: d.place.name, score: o, lines: [], foot: `${tr('All dangers')}, ${y5}` }); return; }
        const [thing, key] = THING[hit.layer.id], f = facts(d, s, y5).find((k) => k.key === key), name = hit.properties?.['name:latin'] || hit.properties?.name;
        show(f ? { title: name && hit.layer.id === 'l-river' ? `${name} (${tr(thing)})` : tr(thing), score: f.score, lines: [], foot: `${f.title}, ${y5}: ${f.big} ${f.short}` } : { title: tr(thing), lines: [] }); return;
      }
      const G = grid.current, f = field.current;
      if (!G || !f || ly === 'events' || small()) { show(null); return; }
      const la = e.lngLat.lat, lo = ((e.lngLat.lng + 540) % 360 + 360) % 360 - 180, v = sample(f, G, la, lo, yr);
      if (v === null) { show(null); return; }
      if (all.current?.sc !== s) {
        const box: NonNullable<typeof all.current> = (all.current = { sc: s, f: {}, towns: all.current?.towns || [] });
        for (const [k] of HAZARDS) loadField(k, s).then((q) => { box.f[k] = q; }).catch(() => {});
        if (!box.towns.length) loadJson<[string, string, number, number][]>('places').then((t) => { box.towns = t; }).catch(() => {});
      }
      const c = Math.cos((la * Math.PI) / 180), near = all.current!.towns.reduce<[number, string] | null>((b, t) => { const q = Math.hypot(t[2] - la, (t[3] - lo) * c); return !b || q < b[0] ? [q, `${t[0]}, ${country(t[1])}`] : b; }, null);
      const parts = HAZARDS.map(([k, n]) => [tr(n), all.current!.f[k] ? sample(all.current!.f[k]!, G, la, lo, yr) : null] as [string, number | null]); // always the same rows in the same order
      show({ title: near && near[0] < 2.5 ? tr('Near {place}', { place: near[1] }) : tr('Here'), score: v, lines: ly === 'overall' ? parts : [], foot: `${y5}. ${tr('Click to open this place.')}` });
    }); });
    m.on('mouseout', () => { over.current = false; cancelAnimationFrame(raf); heat(null); setTip(null); });
    m.on('movestart', () => setTip(null));
    // Missing basemap tiles are not fatal: the danger grid is ours. Without photos the drawn close-up comes back.
    m.on('error', (e) => { if ((e as { sourceId?: string }).sourceId === 'sat' && dropPhoto && ++missed >= 4) { dropPhoto(); dropPhoto = null; setPhoto(false); } });
    m.on('sourcedata', (e) => { if (e.sourceId === 'sat' && e.tile) missed = 0; });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(box.current!);
    return () => { dead = true; ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Load the active field, then repaint for every year change without touching the network.
  const [loaded, setLoaded] = useState(0), begun = useRef(false);
  useEffect(() => {
    if (layer === 'events') return;
    let live = true;
    setFailed(false);
    loadField(layer, sc).then((f) => { if (live) { field.current = f; setLoaded((n) => n + 1); } }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [layer, sc, retry]);
  useEffect(() => {
    const m = map.current, p = painter.current, f = field.current;
    if (!ready || !m || !p || !f) return;
    p.paint(f, year);
    const src = m.getSource('danger') as CanvasSource | undefined;
    const push = () => { if (src) { src.play(); src.pause(); m.triggerRepaint(); } };
    push();
    if (!begun.current) { begun.current = true; props.onReady(); }
    const t = small() ? 0 : window.setTimeout(() => { p.paintFine(f, year); push(); }, 220);
    return () => window.clearTimeout(t);
  }, [ready, loaded, year]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const on = layer === 'events';
    m.setLayoutProperty('events', 'visibility', on ? 'visible' : 'none');
    m.setPaintProperty('danger', 'raster-opacity', on ? 0.22 : WASH);
    if (on || (view === 'close' && place)) loadJson<[number, number, string, string, string, string][]>('events').then((ev) => {
      (m.getSource('events') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: ev.map(([la, lo, t, d, n, u]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lo, la] }, properties: { t, d, n, u } })) });
    }).catch(() => setFailed(true));
  }, [ready, layer, view === 'close' && Boolean(place)]);

  // Close-up colours follow the year; picking one danger singles it out.
  const solo = HARM.some((h) => h.key === layer) ? layer : null;
  const y5 = Math.round(year);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !m.getLayer('l-forest')) return;
    if (data) paintCloseUp(m, data, sc, year, solo, false, photo ? layer : null, laid);
    marker.current?.getElement().style.setProperty('--c', data && !pending ? dangerColor(Math.max(20, at(data, data.sc[sc].overall, year) as number)) : '#f6f1e7');
  }, [ready, data, sc, y5, layer, photo, pending, laid]);

  useEffect(() => { if (ready && map.current) labels(map.current); }, [ready, props.lang]);
  // Slow drift on the landing globe; any interaction or chosen place stops it.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !idle || visited.current || calm()) return;
    let raf = 0, last = performance.now(), stop = false;
    const halt = () => { stop = true; };
    const evs = ['mousedown', 'touchstart', 'wheel'] as const;
    evs.forEach((e) => m.once(e, halt));
    const tick = (t: number) => {
      if (stop || visited.current) return;
      if (over.current) { last = t; raf = requestAnimationFrame(tick); return; } // hold still while someone is pointing
      const c = m.getCenter();
      m.jumpTo({ center: [c.lng + ((t - last) / 1000) * 4, c.lat] });
      last = t; raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { stop = true; cancelAnimationFrame(raf); evs.forEach((e) => m.off(e, halt)); };
  }, [ready, idle]);

  // A disaster picked from the list: fly there and stay.
  const { focus } = props;
  useEffect(() => { const m = map.current; if (!m || !focus) return; visited.current = true; m.flyTo({ center: [focus.lon, focus.lat], zoom: 4.2, duration: calm() ? 0 : 1600, essential: true }); }, [focus]);
  const target = pending || place;
  const go = (v: View) => {
    const m = map.current;
    if (!m) return;
    const c: [number, number] = target ? [target.lon, target.lat] : [m.getCenter().lng, 20];
    m.flyTo({ center: v === 'world' ? [c[0], Math.max(-35, Math.min(35, c[1]))] : c, zoom: v === 'close' ? (state.current.layer === 'sea' ? 12 : Math.max(small() ? 11 : 11.4, Math.min(m.getZoom(), 12.5))) : v === 'region' ? 4.8 : small() ? 0.7 : 1.7, duration: calm() ? 0 : v === 'close' && m.getZoom() < 6 ? 2600 : 1800, essential: true });
    flying.current = !calm(); setView(v);
  };
  // The pin lands and the flight starts the moment a place is chosen, before any data arrives.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!target) { marker.current?.remove(); marker.current = null; aim.current = null; return; }
    const was = aim.current, at0: [number, number] = [target.lon, target.lat];
    aim.current = target;
    if (was && marker.current && Math.hypot(was.lat - target.lat, was.lon - target.lon) < 0.03) { marker.current.setLngLat(at0); return; } // the same place, with its data
    marker.current?.remove();
    const el = document.createElement('div'); el.className = 'drop-pin';
    el.innerHTML = '<svg width="34" height="44" viewBox="0 0 34 44" aria-hidden="true"><path d="M17 42C17 42 31 26.5 31 16A14 14 0 0 0 3 16C3 26.5 17 42 17 42Z"/><circle cx="17" cy="16" r="5"/></svg>';
    marker.current = new Marker({ element: el, anchor: 'bottom' }).setLngLat(at0).addTo(m);
    visited.current = true;
    go('close');
  }, [target?.lat, target?.lon]);
  useEffect(() => {
    const m = map.current;
    setLaid(false);
    if (!m || !ready || !data || !photo) return;
    let t = 0;
    const land = () => { t = window.setTimeout(() => setLaid(true), calm() ? 0 : 1100); };
    if (m.isMoving()) m.once('moveend', land); else land();
    return () => { window.clearTimeout(t); m.off('moveend', land); };
  }, [ready, photo, data?.place.lat, data?.place.lon]);
  // The threatened shore is thin: singling out the sea moves in to street scale.
  useEffect(() => { const m = map.current; if (m && ready && data?.seaFlood && layer === 'sea' && m.getZoom() >= CLOSE) go('close'); }, [layer, ready, Boolean(data)]);
  // Leaving a place zooms back out to the whole globe and stays put.
  useEffect(() => { if (idle && visited.current) go('world'); }, [idle]);

  useEffect(() => {
    const m = map.current;
    const src = ready ? (m?.getSource('arc') as GeoJSONSource | undefined) : undefined;
    if (!m || !src) return;
    let mk: Marker | null = null;
    if (!twin && hadTwin.current && place) go('close');
    hadTwin.current = Boolean(twin);
    if (place && twin?.lat !== undefined && twin.lon !== undefined) {
      const pts = arc([place.lon, place.lat], [twin.lon, twin.lat]);
      src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} });
      const el = document.createElement('div'); el.className = 'pin twin'; el.dataset.name = twin.name || '';
      mk = new Marker({ element: el }).setLngLat([twin.lon, twin.lat]).addTo(m);
      const mid = pts[32];
      m.flyTo({ center: mid, zoom: Math.max(0.6, Math.min(4.5, Math.log2(26000 / Math.max(400, twin.km || 1000)))), duration: calm() ? 0 : 1600, essential: true });
    } else src.setData({ type: 'FeatureCollection', features: [] });
    return () => { mk?.remove(); };
  }, [ready, twin?.lat, twin?.lon, place?.lat, place?.lon]);

  return (
    <div className="globe">
      <div ref={box} className="globe-map" dir="ltr" aria-label={tr('World map of climate danger. Click any land to open that place.')} />
      {noGl && <FlatGlobe {...props} />}
      {tip && <div className="tip">
        <b>{tip.title}</b>{tip.score !== undefined && <span className="tip-score"><i style={{ background: dangerColor(tip.score) }} />{dangerLabel(tip.score)}, {Math.round(tip.score)}/100</span>}
        {tip.lines.map(([n, v]) => <span key={n} className="tip-row">{n}<i><u style={{ width: `${v ?? 0}%`, background: dangerColor(v ?? 0) }} /></i><b>{v === null ? '–' : Math.round(v)}</b></span>)}{tip.foot && <small>{tip.foot}</small>}</div>}
      {target && !noGl && <div className="views" data-view={view} role="group" aria-label={tr('Map distance')}>{([['close', tr('Close-up')], ['region', tr('Region')], ['world', tr('World')]] as [View, string][]).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => go(k)}>{l}</button>)}</div>}
      {!noGl && <div className="zoom" role="group" aria-label={tr('Zoom')}><button onClick={() => map.current?.zoomIn()} aria-label={tr('Zoom in')} title={tr('Zoom in')}><Plus size={20} /></button><button onClick={() => map.current?.zoomOut()} aria-label={tr('Zoom out')} title={tr('Zoom out')}><Minus size={20} /></button></div>}
      {data && place && view === 'close' && photo && layer === 'overall' && !noGl && <div className={`paint-key ${laid ? 'on' : ''}`} role="group" aria-label={tr('On the map')}>{present(data, sc).map((h) => <button key={h.key} onClick={() => props.onLayer?.(h.key as Layer)}><i style={{ background: h.color }} />{tr(h.label)}</button>)}</div>}
      {data?.seaFlood && place && view === 'close' && layer === 'sea' && !noGl && <p className="sea-key"><i /> {tr('under a 1-in-100-year sea flood in the past')} <i className="new" /> {tr('added by {year}. No sea walls assumed.', { year: y5 })}</p>}
      {failed && <div className="map-fail" role="alert">{tr('The map colours did not load.')} <button onClick={() => setRetry((n) => n + 1)}>{tr('Try again')}</button></div>}
    </div>
  );
}

/** No WebGL: a still globe drawn in software, centred on the chosen place. */
function FlatGlobe({ layer, sc, year, place, pending, onReady }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const t = pending || place;
  useEffect(() => {
    let live = true;
    Promise.all([loadGrid(), loadField(layer === 'events' ? 'overall' : layer, sc)]).then(([g, f]) => {
      if (!live || !ref.current) return;
      const s = new SoftGlobe(g, 640, 640);
      s.paint(f, year, t?.lat ?? 20, t?.lon ?? 20, 300);
      ref.current.replaceChildren(s.canvas); onReady();
    }).catch(() => {});
    return () => { live = false; };
  }, [layer, sc, year, t?.lat, t?.lon]);
  return <div className="flat-globe" ref={ref} />;
}
