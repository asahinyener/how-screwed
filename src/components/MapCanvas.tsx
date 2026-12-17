import { useEffect, useRef, useState } from 'react';
import { Map as MlMap, Marker, AttributionControl, setWorkerUrl, type ImageSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);
import { Crosshair, Film, Globe2, Layers, Minus, Pause, Play, Plus } from 'lucide-react';
import type { CrossBorderMapData, MapMode, Report, ScenarioKey, VisitedPin } from '../types';
import { scoreRounded, tierColor } from '../lib/format';

const CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [
  [-180, 85.051129],
  [180, 85.051129],
  [180, -85.051129],
  [-180, -85.051129],
];

const MODE_COPY: Record<MapMode, { tab: string; title: string; sub: string; legend: [string, string, string] }> = {
  land: {
    tab: 'Screwed index',
    title: 'Land climate stress',
    sub: 'heat + drying + rain-flood, on land',
    legend: ['Lower hazard', 'In trouble', 'Existential'],
  },
  heat: {
    tab: 'Heat',
    title: 'Heat stress',
    sub: 'days >35/40°C · heat index · tropical nights',
    legend: ['Low', 'High', 'Extreme'],
  },
  dry: {
    tab: 'Drying',
    title: 'Drying stress',
    sub: 'SPEI drought · dry spells · rainfall decline',
    legend: ['Low', 'High', 'Extreme'],
  },
  wet: {
    tab: 'Rain flood',
    title: 'Rain-flood stress',
    sub: 'heaviest 5-day & 1-day rain · amplification',
    legend: ['Low', 'High', 'Extreme'],
  },
  extreme: {
    tab: 'Extreme',
    title: 'Extreme weather index',
    sub: 'heat · wildfire weather · extreme rain · cyclones · AMOC watch',
    legend: ['Low', 'High', 'Extreme'],
  },
  migration: {
    tab: 'Migration',
    title: 'Climate migration',
    sub: 'net climate-driven population change · Groundswell (ends 2050)',
    legend: ['Out-migration', 'Low signal', 'In-migration'],
  },
  inbound: {
    tab: 'Into rich countries',
    title: 'Migration into rich countries',
    sub: 'corridor-weighted inbound ceiling via 2024 diaspora ties · NOT a forecast',
    legend: ['Low', 'High', 'Ceiling'],
  },
};

const LEGEND_GRADIENTS: Record<MapMode, string> = {
  land: 'linear-gradient(90deg, rgba(80,215,170,0) 0%, rgba(120,232,158,0.85) 12%, rgba(214,255,75,0.95) 24%, rgba(255,214,64,1) 38%, rgba(255,148,54,1) 54%, rgba(255,84,54,1) 69%, rgba(255,46,102,1) 83%, rgba(228,64,220,1) 93%, rgba(255,240,255,1) 100%)',
  heat: 'linear-gradient(90deg, rgba(255,228,110,0.1) 0%, rgba(255,214,80,1) 22%, rgba(255,166,56,1) 42%, rgba(255,94,46,1) 62%, rgba(255,44,86,1) 82%, rgba(255,228,240,1) 100%)',
  dry: 'linear-gradient(90deg, rgba(240,210,130,0.1) 0%, rgba(238,190,96,1) 22%, rgba(224,152,72,1) 42%, rgba(198,98,52,1) 62%, rgba(150,56,56,1) 82%, rgba(120,30,96,1) 100%)',
  wet: 'linear-gradient(90deg, rgba(88,220,225,0.1) 0%, rgba(66,200,236,1) 22%, rgba(52,156,250,1) 42%, rgba(52,108,255,1) 62%, rgba(102,84,255,1) 82%, rgba(204,128,255,1) 100%)',
  extreme: 'linear-gradient(90deg, rgba(96,224,196,0.15) 0%, rgba(255,228,84,1) 20%, rgba(255,164,54,1) 34%, rgba(255,86,58,1) 48%, rgba(255,46,118,1) 62%, rgba(214,74,246,1) 78%, rgba(255,238,255,1) 92%)',
  migration: 'linear-gradient(90deg, #3e6eff 0%, #459cff 20%, #4ec6fa 38%, rgba(11,17,20,0.85) 50%, #ff7068 62%, #ff4c78 80%, #ff40aa 100%)',
  inbound: 'linear-gradient(90deg, rgba(99,199,242,0.25) 0%, #ff9db2 45%, #ff4c86 78%, #ffe6ee 100%)',
};

const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] as unknown[] };
function fmtPeopleShort(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function inboundFlowPath(f: CrossBorderMapData['flows'][number]): string {
  // SVG viewBox 720x360 equirectangular; unwrap longitude to the nearest copy for a shorter arc.
  const x1 = (f.originLon + 180) * 2;
  let x2 = (f.destLon + 180) * 2;
  const y1 = (90 - f.originLat) * 2;
  const y2 = (90 - f.destLat) * 2;
  let dx = x2 - x1;
  if (Math.abs(dx) > 360) x2 += dx > 0 ? -720 : 720;
  dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const bow = Math.min(36, len * 0.16);
  const cx = (x1 + x2) / 2 - (dy / len) * bow * 0.35;
  const cy = (y1 + y2) / 2 + (dx / len) * bow * 0.35;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

const SCENARIO_CODES: Record<ScenarioKey, string> = { ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0', ssp585: 'SSP5-8.5' };
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const MAP_ATTRIBUTION = '&copy; <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; OpenStreetMap contributors';

/** No-WebGL fallback: a 2:1 equirectangular map built from a static country basemap + baked risk PNGs. */
function FlatMap({
  scenario, year, mode, report, visited, inbound, onPick, onVisitedClick,
}: {
  scenario: ScenarioKey; year: number; mode: MapMode; report: Report | null; visited: VisitedPin[];
  inbound: CrossBorderMapData | null;
  onPick: (lat: number, lon: number) => void; onVisitedClick: (pin: VisitedPin) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const stageW = Math.max(0, Math.min(box.w, box.h * 2));
  const stageH = stageW / 2;
  const pos = (lat: number, lon: number) => ({
    left: `${((((lon + 180) % 360) + 360) % 360) / 360 * 100}%`,
    top: `${Math.max(0, Math.min(100, ((90 - lat) / 180) * 100))}%`,
  });
  const currentKey = report ? locKeyFrom(report.location.lat, report.location.lon) : null;
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.map-pin')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const lon = x * 360 - 180;
    const lat = 90 - y * 180;
    onPick(lat, lon);
  };
  return (
    <div ref={wrapRef} className="flat-map-wrap">
      {stageW > 0 && (
        <div className="flat-stage" style={{ width: stageW, height: stageH }} onClick={handleClick}>
          <img className="flat-base" src="/world-fallback.png" alt="" draggable={false} />
          {mode !== 'inbound' && (
            <img className="flat-overlay" src={`/api/map-flat.png?scenario=${scenario}&year=${year}&mode=${mode}`} alt="" draggable={false} />
          )}
          {mode === 'inbound' && inbound && (
            <svg className="flat-inbound" viewBox="0 0 720 360" preserveAspectRatio="none" aria-hidden="true">
              {inbound.flows.map((f, i) => (
                <path
                  key={`f${i}`}
                  d={inboundFlowPath(f)}
                  fill="none"
                  stroke="#ff6f8e"
                  strokeOpacity={Math.max(0.16, Math.min(0.7, Math.sqrt(f.potential / 3e6) * 0.55))}
                  strokeWidth={Math.max(0.4, Math.min(2.8, Math.sqrt(f.potential / 1e5) * 0.42))}
                  strokeLinecap="round"
                />
              ))}
              {inbound.destinations.map((d) => {
                const cx = (d.lon + 180) * 2;
                const cy = (90 - d.lat) * 2;
                const r = Math.max(1.4, Math.min(12, Math.sqrt(d.migrants / 1e5) * 0.85));
                const sel = Boolean(report?.location.iso3 && report.location.iso3.toLowerCase() === d.code);
                return (
                  <circle
                    key={d.code}
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill={d.highIncome ? '#ff6fa0' : '#63c7f2'}
                    fillOpacity={d.highIncome ? 0.72 : 0.3}
                    stroke={sel ? '#d6ff4b' : d.highIncome ? '#ffe6ee' : 'none'}
                    strokeWidth={sel ? 2 : 0.7}
                  />
                );
              })}
            </svg>
          )}
          {visited.filter((p) => locKeyFrom(p.lat, p.lon) !== currentKey).map((pin) => (
            <div
              key={pin.key}
              className="map-pin visited flat-pin"
              style={{ ...pos(pin.lat, pin.lon), ['--pin' as string]: tierColor(pin.tier) }}
              onClick={(e) => { e.stopPropagation(); onVisitedClick(pin); }}
            >
              <div className="pin-dot" />
              <div className="pin-card small">
                <span className="pin-name">{pin.name}</span>
                <b className="pin-score">{scoreRounded(pin.score)}</b>
              </div>
            </div>
          ))}
          {report && (
            <div
              className="map-pin selected flat-pin"
              style={{ ...pos(report.location.lat, report.location.lon), ['--pin' as string]: tierColor(report.score.tier) }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pin-pulse" />
              <div className="pin-dot" />
              <div className="pin-card">
                <span className="pin-name">{report.meta.place}</span>
                <b className="pin-score">{scoreRounded(report.score.value)}</b>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function locKeyFrom(lat: number, lon: number) {
  return `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
}

interface Props {
  scenario: ScenarioKey;
  year: number;
  mode: MapMode;
  metaLabel: string;
  report: Report | null;
  visited: VisitedPin[];
  focus: { lat: number; lon: number; nonce: number } | null;
  picking: boolean;
  playing: boolean;
  onTogglePlay: () => void;
  onYearChange: (y: number) => void;
  onOpenClip?: () => void;
  onModeChange: (m: MapMode) => void;
  onPick: (lat: number, lon: number) => void;
  onVisitedClick: (pin: VisitedPin) => void;
}

function makeSelectedPin(report: Report): HTMLElement {
  const el = document.createElement('div');
  el.className = 'map-pin selected';
  el.style.setProperty('--pin', tierColor(report.score.tier));

  const pulse = document.createElement('div');
  pulse.className = 'pin-pulse';
  const dot = document.createElement('div');
  dot.className = 'pin-dot';
  const card = document.createElement('div');
  card.className = 'pin-card';
  const name = document.createElement('span');
  name.className = 'pin-name';
  name.textContent = report.meta.place;
  const score = document.createElement('b');
  score.className = 'pin-score';
  score.textContent = scoreRounded(report.score.value);
  card.append(name, score);
  el.append(pulse, dot, card);
  el.addEventListener('click', (e) => e.stopPropagation());
  return el;
}

function makeVisitedPin(pin: VisitedPin, onClick: () => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'map-pin visited';
  el.style.setProperty('--pin', tierColor(pin.tier));
  const dot = document.createElement('div');
  dot.className = 'pin-dot';
  const card = document.createElement('div');
  card.className = 'pin-card small';
  const name = document.createElement('span');
  name.className = 'pin-name';
  name.textContent = pin.name;
  const score = document.createElement('b');
  score.className = 'pin-score';
  score.textContent = scoreRounded(pin.score);
  card.append(name, score);
  el.append(dot, card);
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

export function MapCanvas({ scenario, year, mode, metaLabel, report, visited, focus, picking, playing, onTogglePlay, onYearChange, onOpenClip, onModeChange, onPick, onVisitedClick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [inbound, setInbound] = useState<CrossBorderMapData | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const onPickRef = useRef(onPick);
  const onVisitedRef = useRef(onVisitedClick);
  const initialRef = useRef({ scenario, year, mode });
  onPickRef.current = onPick;
  onVisitedRef.current = onVisitedClick;

  // Initialize map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const init = initialRef.current;
    let map: MlMap;
    try {
      map = new MlMap({
        container: containerRef.current,
        style: STYLE_URL,
        center: [12, 22],
        zoom: 1.3,
        minZoom: 0.8,
        maxZoom: 12,
        attributionControl: false,
        fadeDuration: 120,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch (e) {
      console.error('map init failed', e);
      setMapFailed(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-right');
    map.getCanvas().style.cursor = 'crosshair';

    map.on('load', () => {
      try {
        map.addSource('risk', {
          type: 'image',
          url: `/api/map.png?scenario=${init.scenario}&year=${init.year}&mode=${init.mode}`,
          coordinates: CORNERS,
        });
        const firstSymbol = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
        const riskLayer: any = {
          id: 'risk-layer',
          type: 'raster',
          source: 'risk',
          layout: { visibility: init.mode === 'inbound' ? 'none' : 'visible' },
          paint: {
            'raster-opacity': 0.82,
            'raster-resampling': 'linear',
            'raster-fade-duration': 140,
            'raster-contrast': 0.04,
          },
        };
        if (firstSymbol) map.addLayer(riskLayer, firstSymbol);
        else map.addLayer(riskLayer);
        map.addSource('cb-flows', { type: 'geojson', data: EMPTY_FC as any });
        map.addSource('cb-dests', { type: 'geojson', data: EMPTY_FC as any });
        const cbVis = init.mode === 'inbound' ? 'visible' : 'none';
        const cbLayers: any[] = [
          {
            id: 'cb-flows-glow', type: 'line', source: 'cb-flows',
            layout: { 'line-cap': 'round', 'line-join': 'round', visibility: cbVis },
            paint: {
              'line-color': ['case', ['get', 'highIncome'], '#ff6f8e', '#63c7f2'],
              'line-width': ['interpolate', ['linear'], ['get', 'potential'], 0, 1.5, 1000000, 4, 5000000, 8, 20000000, 13],
              'line-opacity': 0.22, 'line-blur': 2,
            },
          },
          {
            id: 'cb-flows', type: 'line', source: 'cb-flows',
            layout: { 'line-cap': 'round', 'line-join': 'round', visibility: cbVis },
            paint: {
              'line-color': ['case', ['get', 'highIncome'], '#ff8aa6', '#63c7f2'],
              'line-width': ['interpolate', ['linear'], ['get', 'potential'], 0, 0.5, 1000000, 1.4, 5000000, 2.8, 20000000, 4.6],
              'line-opacity': 0.74,
            },
          },
          {
            id: 'cb-dests', type: 'circle', source: 'cb-dests', layout: { visibility: cbVis },
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 0, 2.5, 5, 5, 15, 9, 30, 15, 60, 24],
              'circle-color': '#ff6fa0',
              'circle-opacity': ['case', ['get', 'highIncome'], 0.78, 0.32],
              'circle-stroke-color': ['case', ['get', 'selected'], '#d6ff4b', ['case', ['get', 'highIncome'], '#ffe6ee', '#63c7f2']],
              'circle-stroke-width': ['case', ['get', 'selected'], 2.6, ['case', ['get', 'highIncome'], 1.2, 0.5]],
              'circle-stroke-opacity': 0.95,
            },
          },
        ];
        for (const layer of cbLayers) {
          if (firstSymbol) map.addLayer(layer, firstSymbol);
          else map.addLayer(layer);
        }
        map.setPaintProperty('background', 'background-color', '#080b0a');
      } catch (e) {
        console.error('overlay failed', e);
      }
      setReady(true);
    });
    map.on('click', (e: { lngLat: { lat: number; lng: number } }) => {
      onPickRef.current(e.lngLat.lat, e.lngLat.lng);
    });
    map.on('error', (e) => {
      // Tile errors are non-fatal; only log them quietly.
      const msg = (e as unknown as { error?: { message?: string } })?.error?.message;
      if (msg) console.warn('map warning:', msg);
    });
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update raster overlay when scenario/year/mode changes (hidden for the vector inbound layer)
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const map = mapRef.current;
    try { map.setLayoutProperty('risk-layer', 'visibility', mode === 'inbound' ? 'none' : 'visible'); } catch { /* layer not ready */ }
    if (mode === 'inbound') return;
    const url = `/api/map.png?scenario=${scenario}&year=${year}&mode=${mode}`;
    const src = map.getSource('risk') as ImageSource | undefined;
    if (src && typeof src.updateImage === 'function') {
      try {
        src.updateImage({ url, coordinates: CORNERS });
      } catch {
        /* ignore transient image errors */
      }
    }
  }, [ready, scenario, year, mode]);

  // Fetch corridor ceiling + flow data for the inbound layer
  useEffect(() => {
    if (mode !== 'inbound') return;
    const ctrl = new AbortController();
    const y = Math.max(2030, Math.min(2050, Math.round(year)));
    fetch(`/api/crossborder-map?scenario=${scenario}&year=${y}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('map data failed'))))
      .then((d: CrossBorderMapData) => setInbound(d))
      .catch((e) => { if (e?.name !== 'AbortError') console.warn('inbound map data:', e?.message || e); });
    return () => ctrl.abort();
  }, [mode, scenario, year]);

  // Update corridor flow + destination bubble layers
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const map = mapRef.current;
    const visible = mode === 'inbound' && Boolean(inbound);
    for (const id of ['cb-flows-glow', 'cb-flows', 'cb-dests']) {
      try { map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none'); } catch { /* layer not ready */ }
    }
    if (!visible || !inbound) return;
    try {
      const destFeatures = inbound.destinations.map((d) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [d.lon, d.lat] },
        properties: {
          code: d.code, name: d.name, highIncome: d.highIncome, migrants: d.migrants,
          sharePct: d.sharePct ?? 0, mag: Math.sqrt(Math.max(0, d.migrants) / 1e5),
          selected: Boolean(report?.location.iso3 && report.location.iso3.toLowerCase() === d.code),
        },
      }));
      const flowFeatures = inbound.flows.map((f, i) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[f.originLon, f.originLat], [f.destLon, f.destLat]] },
        properties: { id: i, potential: f.potential, highIncome: f.highIncome, o: f.originName, d: f.destName },
      }));
      (map.getSource('cb-dests') as any)?.setData({ type: 'FeatureCollection', features: destFeatures });
      (map.getSource('cb-flows') as any)?.setData({ type: 'FeatureCollection', features: flowFeatures });
    } catch (e) {
      console.warn('inbound layer update:', e);
    }
  }, [ready, mode, inbound, report]);

  // Render markers
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const currentKey = report ? `${report.location.lat.toFixed(3)},${report.location.lon.toFixed(3)}` : null;
    for (const pin of visited) {
      const key = `${pin.lat.toFixed(3)},${pin.lon.toFixed(3)}`;
      if (report && key === currentKey) continue;
      const el = makeVisitedPin(pin, () => onVisitedRef.current(pin));
      const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([pin.lon, pin.lat]).addTo(map);
      markersRef.current.push(marker);
    }
    if (report) {
      const el = makeSelectedPin(report);
      const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([report.location.lon, report.location.lat]).addTo(map);
      markersRef.current.push(marker);
    }
  }, [ready, report, visited]);

  // Fly to focused location
  useEffect(() => {
    if (!focus || !mapRef.current) return;
    const map = mapRef.current;
    const small = window.innerWidth < 900;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const opts = {
      center: [focus.lon, focus.lat] as [number, number],
      zoom: small ? 2.65 : 3.25,
      speed: 1.15,
      curve: 1.35,
      essential: true,
    };
    if (reduced) map.jumpTo({ center: opts.center, zoom: opts.zoom });
    else map.flyTo(opts);
  }, [focus]);

  const copy = MODE_COPY[mode];
  const modes: MapMode[] = ['land', 'heat', 'dry', 'wet', 'extreme', 'migration', 'inbound'];
  const isHorizonMode = mode === 'migration' || mode === 'inbound';
  const layerYear = isHorizonMode ? Math.max(2030, Math.min(2050, year)) : Math.max(2025, Math.min(2100, year));
  const playerMin = isHorizonMode ? 2030 : 2025;
  const playerMax = isHorizonMode ? 2050 : 2100;
  const topInboundHi = inbound ? [...inbound.destinations].filter((d) => d.highIncome).sort((a, b) => b.migrants - a.migrants).slice(0, 4) : [];
  const playerPct = ((layerYear - playerMin) / (playerMax - playerMin)) * 100;
  const zoomBy = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomTo(Math.max(0.8, Math.min(12, map.getZoom() + delta)), { duration: 260 });
  };
  const resetView = () => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [12, 22], zoom: 1.3, speed: 1.1, essential: true });
  };

  return (
    <div className={`map-shell ${picking ? 'picking' : ''}`}>
      <div className="map-canvas-wrap" style={{ display: mapFailed ? 'none' : 'block' }}>
        <div ref={containerRef} className="map-canvas" aria-label="World map of projected climate stress" />
      </div>
      {mapFailed && (
        <FlatMap
          scenario={scenario}
          year={year}
          mode={mode}
          report={report}
          visited={visited}
          inbound={inbound}
          onPick={onPick}
          onVisitedClick={onVisitedClick}
        />
      )}

      <div className="map-overlay map-topleft">
        <div className="layer-caption">
          <span className="eyebrow">
            <Layers size={12} /> GLOBAL LAYER · {layerYear} · {metaLabel}
          </span>
          <b>{copy.title}</b>
          <small>{copy.sub}</small>
        </div>
        <div className="layer-tabs" role="group" aria-label="Map layer">
          {modes.map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => onModeChange(m)} aria-pressed={mode === m}>
              {MODE_COPY[m].tab}
            </button>
          ))}
        </div>
      </div>

      <div className={`map-overlay map-legend ${mode === 'inbound' ? 'inbound-legend' : ''}`}>
        <div className="legend-title">
          {mode === 'migration' ? 'Climate migration · net change'
            : mode === 'extreme' ? 'Extreme weather index · 0–100'
            : mode === 'inbound' ? 'Migration into rich countries · corridor ceiling'
            : `${copy.title} · 0–100`}
        </div>
        {mode === 'inbound' ? (
          <>
            <div className="legend-inb-key">
              <span><i className="inb-swatch hi" /> High-income destination</span>
              <span><i className="inb-swatch other" /> Other destination</span>
              <span><i className="inb-line" /> Corridor flow</span>
            </div>
            <div className="legend-note legend-note-inb">
              <b>Upper-bound ceiling, not a forecast.</b> Groundswell models only <i>internal</i> climate migration in 112 low- and middle-income countries to 2050. Each origin&apos;s projected internal climate migrants are routed along existing 2024 UN DESA diaspora shares. It assumes every projected internal migrant could move abroad and fixed diaspora shares; it ignores policy, cost, return and future corridors. Dots show all destinations for context; flows target high-income destinations. Gulf states &amp; Hong Kong show high shares because existing migrant stocks are already a large share of their population.
            </div>
            {topInboundHi.length > 0 && (
              <div className="legend-note legend-top-inb">
                <b>Largest ceilings {inbound?.dataYear}:</b>{' '}
                {topInboundHi.map((d) => `${d.name.replace(/ of America$/, '').replace('United Kingdom', 'UK')} ${fmtPeopleShort(d.migrants)}${d.sharePct !== null ? ` (${d.sharePct.toFixed(1)}% of pop.)` : ''}`).join(' · ')}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="legend-bar" style={{ background: LEGEND_GRADIENTS[mode] }} />
            {mode === 'migration' ? (
              <>
                <div className="legend-labels">
                  <span>← Leaving</span>
                  <span>Low signal</span>
                  <span>Arriving →</span>
                </div>
                <div className="legend-note">Groundswell 1/8° data binned to 0.5°: blue = projected population loss, pink = gain vs. a no-climate world. Horizon 2050; 112 countries covered. Cross-border corridor pressure is in the place report and the “Into rich countries” layer.</div>
              </>
            ) : mode === 'extreme' ? (
              <>
                <div className="legend-labels">
                  <span>0 · Low</span>
                  <span>50 · High</span>
                  <span>100 · Extreme</span>
                </div>
                <div className="legend-note">65% weighted blend + 35% worst component: heat, wildfire-weather proxy, extreme rain, CHAZ tropical cyclones and regional AMOC watch (Europe &amp; US Northeast coast, approximate on the map). Screening only — place reports add detail.</div>
              </>
            ) : (
              <>
                <div className="legend-labels">
                  <span>0 · {copy.legend[0]}</span>
                  <span>50 · {copy.legend[1]}</span>
                  <span>100 · {copy.legend[2]}</span>
                </div>
                <div className="legend-note">Global raster is model-median land stress; place reports add water stress &amp; coastal exposure.</div>
              </>
            )}
          </>
        )}
      </div>

      <div className="map-player" role="group" aria-label="Timeline movie player">
        <button
          className={`player-play ${playing ? 'playing' : ''}`}
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause timeline movie' : 'Play timeline movie'}
          title={playing ? 'Pause timeline movie' : `Play ${copy.tab} from ${playerMin} to ${playerMax}`}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <div className="player-body">
          <div className="player-head">
            <span className="player-kicker">{playing ? 'PLAYING TIMELINE MOVIE' : 'TIMELINE MOVIE'} · {copy.tab.toUpperCase()}</span>
            <span className="player-year">{layerYear}</span>
            <span className="player-sc">{SCENARIO_CODES[scenario]} · {isHorizonMode ? 'Groundswell horizon' : 'selected pathway'}</span>
          </div>
          <div className="player-slider-wrap" style={{ ['--ppct' as string]: `${playerPct}%` }}>
            <input
              type="range"
              className="player-slider"
              min={playerMin}
              max={playerMax}
              step={1}
              value={layerYear}
              onChange={(e) => onYearChange(Number(e.target.value))}
              aria-label="Timeline year"
            />
          </div>
          <div className="player-ticks">
            <span>{playerMin}</span>
            <span>{playing ? (mode === 'inbound' ? 'corridor ceilings shifting…' : 'danger spots spreading…') : isHorizonMode ? '2030 → 2050 · Groundswell data ends 2050' : 'press play · watch the index shift and danger spots spread'}</span>
            <span>{playerMax}</span>
          </div>
        </div>
        {onOpenClip && (
          <button className="player-clip" onClick={onOpenClip} title="Watch a shareable story clip" aria-label="Watch story clip">
            <Film size={14} />
            <span>Clip</span>
          </button>
        )}
      </div>

      {!mapFailed && (
        <div className="map-controls" role="group" aria-label="Map zoom and view">
          <button onClick={() => zoomBy(1)} aria-label="Zoom in" title="Zoom in">
            <Plus size={15} />
          </button>
          <button onClick={() => zoomBy(-1)} aria-label="Zoom out" title="Zoom out">
            <Minus size={15} />
          </button>
          <button className="world-btn" onClick={resetView} aria-label="Zoom out to world view" title="World view">
            <Globe2 size={13} />
            <span>World</span>
          </button>
        </div>
      )}

      {mapFailed ? (
        <div className="map-hint flat-hint">
          <Globe2 size={13} /> Static map · WebGL unavailable · click any land point
        </div>
      ) : (
        <div className="map-hint">
          <Crosshair size={14} /> Click any land point for its dossier
        </div>
      )}
    </div>
  );
}
