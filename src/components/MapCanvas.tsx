import { useEffect, useRef, useState } from 'react';
import { Map as MlMap, Marker, AttributionControl, setWorkerUrl, type ImageSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);
import { Crosshair, Globe2, Layers, Minus, Plus } from 'lucide-react';
import type { MapMode, Report, ScenarioKey, VisitedPin } from '../types';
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
    legend: ['Mostly fine', 'In trouble', 'Existential'],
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
  migration: {
    tab: 'Migration',
    title: 'Climate migration',
    sub: 'net climate-driven population change · Groundswell (ends 2050)',
    legend: ['Out-migration', 'Low signal', 'In-migration'],
  },
};

const LEGEND_GRADIENTS: Record<MapMode, string> = {
  land: 'linear-gradient(90deg, rgba(80,215,170,0) 0%, rgba(120,232,158,0.85) 12%, rgba(214,255,75,0.95) 24%, rgba(255,214,64,1) 38%, rgba(255,148,54,1) 54%, rgba(255,84,54,1) 69%, rgba(255,46,102,1) 83%, rgba(228,64,220,1) 93%, rgba(255,240,255,1) 100%)',
  heat: 'linear-gradient(90deg, rgba(255,228,110,0.1) 0%, rgba(255,214,80,1) 22%, rgba(255,166,56,1) 42%, rgba(255,94,46,1) 62%, rgba(255,44,86,1) 82%, rgba(255,228,240,1) 100%)',
  dry: 'linear-gradient(90deg, rgba(240,210,130,0.1) 0%, rgba(238,190,96,1) 22%, rgba(224,152,72,1) 42%, rgba(198,98,52,1) 62%, rgba(150,56,56,1) 82%, rgba(120,30,96,1) 100%)',
  wet: 'linear-gradient(90deg, rgba(88,220,225,0.1) 0%, rgba(66,200,236,1) 22%, rgba(52,156,250,1) 42%, rgba(52,108,255,1) 62%, rgba(102,84,255,1) 82%, rgba(204,128,255,1) 100%)',
  migration: 'linear-gradient(90deg, #3e6eff 0%, #459cff 20%, #4ec6fa 38%, rgba(11,17,20,0.85) 50%, #ff7068 62%, #ff4c78 80%, #ff40aa 100%)',
};

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const MAP_ATTRIBUTION = '&copy; <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; OpenStreetMap contributors';

/** No-WebGL fallback: a 2:1 equirectangular map built from a static country basemap + baked risk PNGs. */
function FlatMap({
  scenario, year, mode, report, visited, onPick, onVisitedClick,
}: {
  scenario: ScenarioKey; year: number; mode: MapMode; report: Report | null; visited: VisitedPin[];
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
          <img className="flat-overlay" src={`/api/map-flat.png?scenario=${scenario}&year=${year}&mode=${mode}`} alt="" draggable={false} />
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

export function MapCanvas({ scenario, year, mode, metaLabel, report, visited, focus, picking, onModeChange, onPick, onVisitedClick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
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
          paint: {
            'raster-opacity': 0.82,
            'raster-resampling': 'linear',
            'raster-fade-duration': 140,
            'raster-contrast': 0.04,
          },
        };
        if (firstSymbol) map.addLayer(riskLayer, firstSymbol);
        else map.addLayer(riskLayer);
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

  // Update raster overlay when scenario/year/mode changes
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const map = mapRef.current;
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
  const modes: MapMode[] = ['land', 'heat', 'dry', 'wet', 'migration'];
  const layerYear = mode === 'migration' ? Math.max(2030, Math.min(2050, year)) : year;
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

      <div className="map-overlay map-legend">
        <div className="legend-title">{mode === 'migration' ? 'Climate migration · net change' : `${copy.title} · 0–100`}</div>
        <div className="legend-bar" style={{ background: LEGEND_GRADIENTS[mode] }} />
        {mode === 'migration' ? (
          <>
            <div className="legend-labels">
              <span>← Leaving</span>
              <span>Low signal</span>
              <span>Arriving →</span>
            </div>
            <div className="legend-note">Groundswell 1/8° data binned to 0.5°: blue = projected population loss, pink = gain vs. a no-climate world. Horizon 2050; 112 countries covered.</div>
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
