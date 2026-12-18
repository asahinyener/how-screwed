import { useEffect, useRef, useState } from 'react';
import { Map as MlMap, Marker, AttributionControl, setWorkerUrl, type ImageSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);
import { Crosshair, Film, Globe2, Info, Layers, Minus, Pause, Play, Plus } from 'lucide-react';
import type { CrossBorderMapData, MapMode, Report, ScenarioKey, VisitedPin } from '../types';
import { scoreRounded, tierColor } from '../lib/format';
import { LAYER_ICONS } from '../lib/layers';
import { LayerInfoModal } from './LayerInfoModal';

const CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [
  [-180, 85.051129],
  [180, 85.051129],
  [180, -85.051129],
  [-180, -85.051129],
];

const MODE_COPY: Record<MapMode, { tab: string; title: string; sub: string; legend: [string, string, string] }> = {
  land: {
    tab: 'Local hazard',
    title: 'Direct local physical hazard',
    sub: 'local heat + drying + rain-flood only',
    legend: ['Low', 'Very high', 'Extreme'],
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
    sub: 'high-income destinations · corridor-weighted ceiling · whole world · NOT a forecast',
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
  inbound: 'linear-gradient(90deg, rgba(255,190,210,0.14) 0%, #ffb7ca 22%, #ff6f8e 45%, #ff3473 72%, #eb2da5 88%, #cd3cff 100%)',
};

function fmtPeopleShort(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
const SCENARIO_CODES: Record<ScenarioKey, string> = { ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0', ssp585: 'SSP5-8.5' };
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const MAP_ATTRIBUTION = '&copy; <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; OpenStreetMap contributors';

/** No-WebGL fallback: a 2:1 equirectangular map built from a static country basemap + baked risk PNGs. */
function FlatMap({
  scenario, year, mode, report, visited, onPick, onVisitedClick, onOpenDossier,
}: {
  scenario: ScenarioKey; year: number; mode: MapMode; report: Report | null; visited: VisitedPin[];
  onPick: (lat: number, lon: number) => void; onVisitedClick: (pin: VisitedPin) => void; onOpenDossier?: () => void;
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
              onClick={(e) => { e.stopPropagation(); onOpenDossier?.(); }}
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
  onOpenDossier?: () => void;
  onModeChange: (m: MapMode) => void;
  onPick: (lat: number, lon: number) => void;
  onVisitedClick: (pin: VisitedPin) => void;
}

function makeSelectedPin(report: Report, onOpen?: () => void): HTMLElement {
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
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (onOpen) onOpen();
  });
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

export function MapCanvas({ scenario, year, mode, metaLabel, report, visited, focus, picking, playing, onTogglePlay, onYearChange, onOpenClip, onOpenDossier, onModeChange, onPick, onVisitedClick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [inbound, setInbound] = useState<CrossBorderMapData | null>(null);
  const [layerInfoOpen, setLayerInfoOpen] = useState(false);
  const markersRef = useRef<Marker[]>([]);
  const onPickRef = useRef(onPick);
  const onVisitedRef = useRef(onVisitedClick);
  const onOpenDossierRef = useRef(onOpenDossier);
  const initialRef = useRef({ scenario, year, mode });
  onPickRef.current = onPick;
  onVisitedRef.current = onVisitedClick;
  onOpenDossierRef.current = onOpenDossier;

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

  // Update raster overlay when scenario/year/mode changes (inbound is now a raster layer too)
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

  // Fetch corridor ceiling summary for the inbound legend text (map raster itself comes from /api/map.png?mode=inbound)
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
      const el = makeSelectedPin(report, () => onOpenDossierRef.current?.());
      const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([report.location.lon, report.location.lat]).addTo(map);
      markersRef.current.push(marker);
    }
  }, [ready, report, visited]);

  // Fly to focused location (inbound layer stays on the whole-world view)
  useEffect(() => {
    if (!focus || !mapRef.current) return;
    const map = mapRef.current;
    if (mode === 'inbound') {
      map.flyTo({ center: [10, 12], zoom: 0.82, speed: 1.05, essential: true });
      return;
    }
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

  // Switching to the inbound layer resets the map to the whole-world view (it is a world-scale estimate)
  useEffect(() => {
    if (mode !== 'inbound' || !ready || !mapRef.current) return;
    const map = mapRef.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) map.jumpTo({ center: [10, 12], zoom: 0.82 });
    else map.flyTo({ center: [10, 12], zoom: 0.82, speed: 1.0, essential: true });
  }, [mode, ready]);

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
          onPick={onPick}
          onVisitedClick={onVisitedClick}
          onOpenDossier={onOpenDossier}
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
        <div className="layer-dock" role="group" aria-label="Map layers">
          {modes.map((m) => {
            const Icon = LAYER_ICONS[m];
            return (
              <button
                key={m}
                className={`layer-icon-btn ${mode === m ? 'active' : ''}`}
                onClick={() => { if (mode === m) setLayerInfoOpen(true); else onModeChange(m); }}
                aria-label={`${MODE_COPY[m].tab}${mode === m ? ' — click for layer info' : ''}`}
                aria-pressed={mode === m}
                title={`${MODE_COPY[m].tab}${mode === m ? ' — click again for info' : ''}`}
              >
                <Icon size={17} strokeWidth={2.1} />
              </button>
            );
          })}
          <button
            className="layer-icon-btn layer-info-btn"
            onClick={() => setLayerInfoOpen(true)}
            aria-label="About map layers"
            title="About map layers & data"
          >
            <Info size={16} />
          </button>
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
            <div className="legend-bar" style={{ background: LEGEND_GRADIENTS.inbound }} />
            <div className="legend-labels">
              <span>0% · none</span>
              <span>5% · ceiling</span>
              <span>20%+ · high</span>
            </div>
            <div className="legend-note legend-note-inb">
              <b>Upper-bound ceiling, not a forecast.</b> Whole-world estimate for high-income destinations: each Groundswell origin country&apos;s projected internal climate migrants × existing 2024 UN DESA diaspora share in the destination. Assumes every projected internal migrant could move abroad and fixed diaspora shares; ignores policy, cost, return and future corridors. Gulf states &amp; Hong Kong show high shares because existing migrant stocks are already a large share of their population.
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
                <div className="legend-note">Local physical hazard only — excludes basin water stress, coast, global systemic risk, ecosystem collapse and human toll. Place reports add water stress &amp; coastal exposure.</div>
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
          <Crosshair size={14} /> Click a land point for its dossier · click the pin for full details
        </div>
      )}
      <LayerInfoModal
        open={layerInfoOpen}
        current={mode}
        onSelect={(m) => { onModeChange(m); setLayerInfoOpen(false); }}
        onClose={() => setLayerInfoOpen(false)}
      />
    </div>
  );
}
