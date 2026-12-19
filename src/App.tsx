import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Dices, Loader2, RotateCcw, Waves } from 'lucide-react';
import { Header } from './components/Header';
import { ControlDeck } from './components/ControlDeck';
import { MapCanvas } from './components/MapCanvas';
import { Workflow } from './components/Workflow';
import { SideSummary } from './components/SideSummary';
import { DossierModal } from './components/DossierModal';
import { MethodModal } from './components/MethodModal';
import { StoryModal } from './components/StoryModal';
import { ClipModal } from './components/ClipModal';
import type { DossierSection, MapMode, Meta, RandomCity, Report, ScenarioKey, SymptomsData, VisitedPin, WorkflowStep } from './types';
import { defaultSymptomFilter } from './lib/symptoms';

const SCENARIO_KEYS: ScenarioKey[] = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const MAP_MODES: MapMode[] = ['land', 'heat', 'dry', 'wet', 'extreme', 'migration', 'inbound', 'symptoms'];

const DEFAULT_STEPS = [
  { id: 'locate', title: 'Pinpoint the place' },
  { id: 'climate', title: 'Pull local CMIP6 projections' },
  { id: 'observed', title: 'Reality-check recent observed heat' },
  { id: 'water', title: 'Check the water basin' },
  { id: 'river', title: 'Read the river record' },
  { id: 'migration', title: 'Check climate migration (Groundswell)' },
  { id: 'coast', title: 'Check sea level & coastal exposure' },
  { id: 'extreme', title: 'Check extreme weather & tipping points' },
  { id: 'verdict', title: 'Weigh the evidence' },
];

const DEFAULT_META: Meta = {
  scenarios: [
    { key: 'ssp126', name: 'Low emissions', code: 'SSP1-2.6', blurb: 'Rapid cuts. Roughly 1.8°C of warming by 2100 (IPCC AR6).', warming2100: '~1.8°C' },
    { key: 'ssp245', name: 'Intermediate', code: 'SSP2-4.5', blurb: 'Emissions plateau, then fall. About 2.7°C by 2100 (IPCC AR6).', warming2100: '~2.7°C' },
    { key: 'ssp370', name: 'High emissions', code: 'SSP3-7.0', blurb: 'Slow, fragmented action. About 3.6°C by 2100 (IPCC AR6).', warming2100: '~3.6°C' },
    { key: 'ssp585', name: 'Very high emissions', code: 'SSP5-8.5', blurb: 'Fossil-fuel intensive. About 4.4°C by 2100 (IPCC AR6).', warming2100: '~4.4°C' },
  ],
  steps: DEFAULT_STEPS,
  pool: { total: 2029, byRegion: {} },
  dataVersion: '2026-12',
};

function pendingSteps(defs: { id: string; title: string }[] = DEFAULT_STEPS): WorkflowStep[] {
  return defs.map((d) => ({ id: d.id, title: d.title, status: 'pending' }));
}
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
function locKey(lat: number, lon: number) {
  return `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
}
function upseyPin(prev: VisitedPin[], rep: Report): VisitedPin[] {
  const key = locKey(rep.location.lat, rep.location.lon);
  const pin: VisitedPin = {
    key,
    name: rep.meta.place,
    country: rep.location.country,
    lat: rep.location.lat,
    lon: rep.location.lon,
    score: rep.score.value,
    tier: rep.score.tier,
    year: rep.meta.year,
    scenario: rep.meta.scenario,
  };
  return [pin, ...prev.filter((p) => p.key !== key)].slice(0, 8);
}

interface ErrorState {
  code: string;
  message: string;
  extra?: { nearestPlace?: { name: string; country: string; lat: number; lon: number; distanceKm: number; pop?: number } } | null;
}

export default function App() {
  const [meta, setMeta] = useState<Meta>(DEFAULT_META);
  const [year, setYear] = useState(2060);
  const [scenario, setScenario] = useState<ScenarioKey>('ssp370');
  const [mode, setMode] = useState<MapMode>('land');
  const [steps, setSteps] = useState<WorkflowStep[]>(() => pendingSteps(DEFAULT_STEPS));
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(true);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [currentLoc, setCurrentLoc] = useState<{ lat: number; lon: number; name: string } | null>(null);
  const [visited, setVisited] = useState<VisitedPin[]>([]);
  const [focus, setFocus] = useState<{ lat: number; lon: number; nonce: number } | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const [shared, setShared] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [clipOpen, setClipOpen] = useState(false);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [dossierSection, setDossierSection] = useState<DossierSection>('overview');
  const [symptomsData, setSymptomsData] = useState<SymptomsData | null>(null);
  const [symptomsLoading, setSymptomsLoading] = useState(true);
  const [symptomFilter, setSymptomFilter] = useState<Record<string, boolean>>(() => defaultSymptomFilter());

  const yearRef = useRef(year);
  const scenarioRef = useRef(scenario);
  const modeRef = useRef(mode);
  const reportRef = useRef<Report | null>(null);
  const metaRef = useRef(meta);
  const storyRef = useRef(false);
  const clipRef = useRef(false);
  const playingRef = useRef(playing);
  const reportAbortRef = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqSeq = useRef(0);
  const reportSeq = useRef(0);
  const booted = useRef(false);
  yearRef.current = year;
  scenarioRef.current = scenario;
  modeRef.current = mode;
  reportRef.current = report;
  metaRef.current = meta;
  storyRef.current = storyOpen;
  clipRef.current = clipOpen;
  playingRef.current = playing;

  const syncUrl = useCallback((rep: Report, md: MapMode = modeRef.current) => {
    const p = new URLSearchParams();
    p.set('lat', rep.location.lat.toFixed(4));
    p.set('lon', rep.location.lon.toFixed(4));
    p.set('name', rep.meta.place);
    p.set('year', String(rep.meta.year));
    p.set('scenario', rep.meta.scenario);
    if (md !== 'land') p.set('mode', md);
    if (storyRef.current) p.set('story', '1');
    if (clipRef.current) p.set('clip', '1');
    window.history.replaceState(null, '', `?${p.toString()}`);
  }, []);

  const applyEvent = useCallback((ev: any, reqId: number) => {
    if (reqId !== reqSeq.current) return;
    if (ev.type === 'step') {
      setSteps((prev) => {
        const base = prev.length ? prev : pendingSteps(metaRef.current.steps);
        return base.map((s) =>
          s.id === ev.id
            ? {
                ...s,
                title: ev.title || s.title,
                status: ev.status === 'running' ? 'running' : ev.status,
                detail: ev.detail || (ev.status === 'running' ? s.detail : s.detail) || '',
                ms: ev.ms,
                cached: ev.cached,
              }
            : s,
        );
      });
    } else if (ev.type === 'result') {
      const rep: Report = ev.report;
      setReport(rep);
      setLoading(false);
      setPicking(false);
      setError(null);
      setUpdating(false);
      setCurrentLoc({ lat: rep.location.lat, lon: rep.location.lon, name: rep.meta.place });
      setVisited((prev) => upseyPin(prev, rep));
      setSteps(rep.workflow?.length ? rep.workflow.map((s: WorkflowStep) => ({ ...s, status: s.status === 'pending' ? 'done' : s.status })) : []);
      syncUrl(rep);
    } else if (ev.type === 'error') {
      setError({ code: ev.code || 'ERROR', message: ev.message || 'Research failed', extra: ev.extra || null });
      setLoading(false);
      setPicking(false);
      setUpdating(false);
    }
  }, [syncUrl]);

  const startResearch = useCallback(
    async (loc: { lat: number; lon: number; name?: string }, opts?: { year?: number; scenario?: ScenarioKey }) => {
      const useYear = Math.max(2025, Math.min(2100, Math.round(opts?.year ?? yearRef.current)));
      const useScenario = opts?.scenario && SCENARIO_KEYS.includes(opts.scenario) ? opts.scenario : scenarioRef.current;
      if (opts?.year !== undefined) setYear(useYear);
      if (opts?.scenario !== undefined) setScenario(useScenario);
      yearRef.current = useYear;
      scenarioRef.current = useScenario;
      reportSeq.current += 1;
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const reqId = ++reqSeq.current;
      setError(null);
      setLoading(true);
      setPicking(false);
      setPlaying(false);
      setUpdating(false);
      setShared(false);
      setCurrentLoc({ lat: loc.lat, lon: loc.lon, name: loc.name || '' });
      setSteps(pendingSteps(metaRef.current.steps));
      setFocus({ lat: loc.lat, lon: loc.lon, nonce: Date.now() });
      const params = new URLSearchParams({
        lat: String(loc.lat),
        lon: String(loc.lon),
        year: String(useYear),
        scenario: useScenario,
      });
      if (loc.name) params.set('name', loc.name);
      try {
        const res = await fetch(`/api/research/stream?${params.toString()}`, { signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error('Research stream unavailable');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            for (const line of chunk.split('\n')) {
              if (!line.startsWith('data: ')) continue;
              try {
                const ev = JSON.parse(line.slice(6));
                applyEvent(ev, reqId);
              } catch {
                /* ignore malformed chunk */
              }
            }
          }
        }
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        if (reqId === reqSeq.current) {
          setError({ code: 'NETWORK', message: 'The research workflow could not reach the server. Is it running?' });
          setLoading(false);
          setPicking(false);
        }
      }
    },
    [applyEvent],
  );

  const spin = useCallback(async () => {
    if (spinning) return;
    setSpinning(true);
    try {
      const t0 = Date.now();
      const res = await fetch(`/api/random?exclude=${encodeURIComponent(visited[0]?.key || '')}`);
      if (!res.ok) throw new Error('random failed');
      const city: RandomCity = await res.json();
      const wait = Math.max(0, 550 - (Date.now() - t0));
      if (wait) await sleep(wait);
      setSpinning(false);
      startResearch({ lat: city.lat, lon: city.lon, name: city.name }, { year: yearRef.current, scenario: scenarioRef.current });
    } catch {
      setSpinning(false);
      setError({ code: 'NETWORK', message: 'Could not pick a random place. Check the server and try again.' });
    }
  }, [spinning, visited, startResearch]);

  // Boot: load meta and either restore URL state or spin the globe automatically.
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      try {
        const res = await fetch('/api/meta');
        if (res.ok) {
          const m: Meta = await res.json();
          metaRef.current = m;
          setMeta(m);
          setSteps((prev) => (prev.length ? prev : pendingSteps(m.steps)));
        }
      } catch {
        /* default meta is fine */
      }
      const p = new URLSearchParams(window.location.search);
      const lat = Number(p.get('lat'));
      const lon = Number(p.get('lon'));
      const yRaw = Number(p.get('year'));
      const y = Number.isFinite(yRaw) ? Math.max(2025, Math.min(2100, Math.round(yRaw))) : 2060;
      const sc = SCENARIO_KEYS.includes(p.get('scenario') as ScenarioKey) ? (p.get('scenario') as ScenarioKey) : 'ssp370';
      const md = MAP_MODES.includes(p.get('mode') as MapMode) ? (p.get('mode') as MapMode) : 'land';
      if (md !== 'land') {
        setMode(md);
        modeRef.current = md;
      }
      if (p.get('lat') && p.get('lon') && Number.isFinite(lat) && Number.isFinite(lon)) {
        setYear(y);
        setScenario(sc);
        yearRef.current = y;
        scenarioRef.current = sc;
        if (p.get('clip') === '1') { setClipOpen(true); clipRef.current = true; }
        else if (p.get('story') === '1') { setStoryOpen(true); storyRef.current = true; }
        setPicking(false);
        startResearch({ lat, lon, name: p.get('name') || '' }, { year: y, scenario: sc });
        return;
      }
      // Random starter — the map is in picking state until the SSE workflow starts.
      try {
        const t0 = Date.now();
        const r = await fetch('/api/random');
        if (!r.ok) throw new Error('random failed');
        const city: RandomCity = await r.json();
        const wait = Math.max(0, 750 - (Date.now() - t0));
        if (wait) await sleep(wait);
        setYear(2060);
        setScenario('ssp370');
        yearRef.current = 2060;
        scenarioRef.current = 'ssp370';
        startResearch({ lat: city.lat, lon: city.lon, name: city.name }, { year: 2060, scenario: 'ssp370' });
      } catch {
        setPicking(false);
        setLoading(false);
        setError({ code: 'NETWORK', message: 'Could not start the research workflow. Check the server and try again.' });
      }
    })();
  }, [startResearch]);

  const refreshReport = useCallback(
    async (loc: { lat: number; lon: number; name: string }, y: number, sc: ScenarioKey) => {
      const seq = ++reportSeq.current;
      if (reportAbortRef.current) reportAbortRef.current.abort();
      const ctrl = new AbortController();
      reportAbortRef.current = ctrl;
      const live = playingRef.current;
      if (live) setUpdating(false);
      else setUpdating(true);
      const params = new URLSearchParams({ lat: String(loc.lat), lon: String(loc.lon), year: String(y), scenario: sc });
      if (loc.name) params.set('name', loc.name);
      try {
        const res = await fetch(`/api/report?${params.toString()}`, { signal: ctrl.signal });
        const data = await res.json();
        if (seq !== reportSeq.current) return;
        if (!res.ok || !data.report) {
          setError({ code: data.error || 'ERROR', message: data.message || 'Could not update the report', extra: data.extra || null });
          setUpdating(false);
          return;
        }
        const rep: Report = data.report;
        setReport(rep);
        setError(null);
        setUpdating(false);
        setVisited((prev) => upseyPin(prev, rep));
        syncUrl(rep);
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        if (seq === reportSeq.current) {
          setUpdating(false);
        }
      }
    },
    [syncUrl],
  );

  // Recompute when year or scenario changes after a report exists.
  // While the timeline movie is playing, refresh live between ticks so the whole report UI follows the map.
  useEffect(() => {
    if (!report || loading || picking) return;
    if (report.meta.year === year && report.meta.scenario === scenario) return;
    const shownLoc = { lat: report.location.lat, lon: report.location.lon, name: report.meta.place };
    const delay = playing ? 38 : 130;
    const t = setTimeout(() => {
      refreshReport(shownLoc, year, scenario);
    }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, scenario, report, loading, picking, playing]);

  // Timeline movie playback: drive the global year forward while the map layer animates.
  useEffect(() => {
    if (!playing) return;
    const isMig = mode === 'migration' || mode === 'inbound';
    const step = isMig ? 1 : 2;
    const max = isMig ? 2050 : 2100;
    const id = window.setInterval(() => {
      setYear((prev) => {
        if (prev >= max) return prev;
        return Math.min(max, prev + step);
      });
    }, isMig ? 160 : 130);
    return () => window.clearInterval(id);
  }, [playing, mode]);

  useEffect(() => {
    if (!playing) return;
    const isMig = mode === 'migration' || mode === 'inbound';
    const min = isMig ? 2030 : 2025;
    const max = isMig ? 2050 : 2100;
    if (isMig && year > max) {
      yearRef.current = min;
      setYear(min);
      return;
    }
    if (year >= max) setPlaying(false);
    else if (year < min) {
      yearRef.current = min;
      setYear(min);
    }
  }, [year, playing, mode]);

  const togglePlay = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    const isMig = modeRef.current === 'migration' || modeRef.current === 'inbound';
    const min = isMig ? 2030 : 2025;
    const max = isMig ? 2050 : 2100;
    if (yearRef.current >= max || yearRef.current < min) {
      yearRef.current = min;
      setYear(min);
    }
    setPlaying(true);
  }, [playing]);

  const handleManualYear = useCallback((y: number) => {
    setPlaying(false);
    setYear(y);
  }, []);

  const onOpenStory = useCallback(() => {
    if (!reportRef.current) return;
    setDossierOpen(false);
    setStoryOpen(true);
    storyRef.current = true;
    syncUrl(reportRef.current);
  }, [syncUrl]);

  const onCloseStory = useCallback(() => {
    setStoryOpen(false);
    storyRef.current = false;
    if (reportRef.current) syncUrl(reportRef.current);
  }, [syncUrl]);

  const onExploreStoryYear = useCallback((y: number) => {
    setStoryOpen(false);
    storyRef.current = false;
    setPlaying(false);
    setYear(y);
    if (reportRef.current) syncUrl(reportRef.current);
  }, [syncUrl]);

  const onOpenClip = useCallback(() => {
    if (!reportRef.current) return;
    setDossierOpen(false);
    setStoryOpen(false);
    storyRef.current = false;
    setPlaying(false);
    setClipOpen(true);
    clipRef.current = true;
    syncUrl(reportRef.current);
  }, [syncUrl]);

  const onCloseClip = useCallback(() => {
    setClipOpen(false);
    clipRef.current = false;
    if (reportRef.current) syncUrl(reportRef.current);
  }, [syncUrl]);

  const onOpenDossier = useCallback((section: DossierSection) => {
    setDossierSection(section);
    setDossierOpen(true);
  }, []);

  const onCloseDossier = useCallback(() => setDossierOpen(false), []);

  const onModeChange = useCallback(
    (m: MapMode) => {
      setMode(m);
      modeRef.current = m;
      if (reportRef.current) syncUrl(reportRef.current, m);
    },
    [syncUrl],
  );

  const onScenarioChange = useCallback((s: ScenarioKey) => {
    setPlaying(false);
    setScenario(s);
  }, []);

  const onSelectPlace = useCallback(
    (p: { name: string; lat: number; lon: number }) => {
      startResearch({ lat: p.lat, lon: p.lon, name: p.name }, { year: yearRef.current, scenario: scenarioRef.current });
    },
    [startResearch],
  );

  const onPick = useCallback(
    (lat: number, lon: number) => {
      if (loading || spinning) return;
      setShared(false);
      startResearch({ lat, lon, name: '' }, { year: yearRef.current, scenario: scenarioRef.current });
    },
    [loading, spinning, startResearch],
  );

  const onVisitedClick = useCallback(
    (pin: VisitedPin) => {
      startResearch({ lat: pin.lat, lon: pin.lon, name: pin.name }, { year: yearRef.current, scenario: scenarioRef.current });
    },
    [startResearch],
  );

  const onShare = useCallback(async () => {
    const rep = reportRef.current;
    if (!rep) return;
    const p = new URLSearchParams({
      lat: rep.location.lat.toFixed(4),
      lon: rep.location.lon.toFixed(4),
      name: rep.meta.place,
      year: String(rep.meta.year),
      scenario: rep.meta.scenario,
    });
    if (modeRef.current !== 'land') p.set('mode', modeRef.current);
    p.set('story', '1');
    const url = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        /* ignore */
      }
      ta.remove();
    }
    setShared(true);
    setTimeout(() => setShared(false), 2200);
  }, []);

  const onDismissError = useCallback(() => {
    setError(null);
    if (reportRef.current) syncUrl(reportRef.current);
  }, [syncUrl]);

  useEffect(() => {
    let cancelled = false;
    setSymptomsLoading(true);
    setSymptomsData(null);
    fetch(`/api/symptoms?scenario=${scenario}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('symptoms unavailable'))))
      .then((d: SymptomsData) => { if (!cancelled) { setSymptomsData(d); setSymptomsLoading(false); } })
      .catch(() => { if (!cancelled) { setSymptomsData(null); setSymptomsLoading(false); } });
    return () => { cancelled = true; };
  }, [scenario]);

  const toggleSymptom = useCallback((key: string) => {
    setSymptomFilter((prev) => ({ ...prev, [key]: prev[key] === false }));
  }, []);

  const onShowSymptomsMap = useCallback(() => {
    setDossierOpen(false);
    setDossierSection('overview');
    setStoryOpen(false);
    storyRef.current = false;
    setMode('symptoms');
    modeRef.current = 'symptoms';
    yearRef.current = 2025;
    setYear(2025);
    setPlaying(true);
    if (reportRef.current) syncUrl(reportRef.current, 'symptoms');
  }, [syncUrl]);

  const scenarioMeta = useMemo(() => meta.scenarios.find((s) => s.key === scenario), [meta, scenario]);
  const placeHint = currentLoc?.name || undefined;
  const errorNearest = error?.extra?.nearestPlace && error.extra.nearestPlace.distanceKm <= 250 ? error.extra.nearestPlace : null;

  return (
    <div className="app">
      <Header onOpenMethod={() => setMethodOpen(true)} />

      <main className="workspace">
        <section className="panel" aria-label="Controls and verdict">
          <div className="panel-top">
            <ControlDeck
              meta={meta}
              year={year}
              scenario={scenario}
              poolSize={meta.pool?.total}
              spinning={spinning}
              onSpin={spin}
              playing={playing}
              onTogglePlay={togglePlay}
              onYearChange={handleManualYear}
              onScenarioChange={onScenarioChange}
              onSelectPlace={onSelectPlace}
            />
          </div>
          <div className="panel-scroll panel-viewport" id="verdict-scroll">
            {loading ? (
              <div className="panel-state">
                <Workflow steps={steps} placeHint={placeHint} picking={picking} />
              </div>
            ) : error ? (
              <div className="panel-state">
                <div className="error-card">
                  <div className="error-icon">{error.code === 'OCEAN' ? <Waves size={26} /> : <AlertTriangle size={26} />}</div>
                  <div className="eyebrow">{error.code === 'OCEAN' ? 'THAT IS WATER' : 'LOOKUP INTERRUPTED'}</div>
                  <h2>{error.code === 'OCEAN' ? 'That’s ocean, not land.' : 'Something got in the way.'}</h2>
                  <p>{error.message}</p>
                  {error.code === 'OCEAN' && (
                    <p className="error-fine">
                      The ocean is also heating up — but this tool writes dossiers for land points. Pick somewhere on land, spin for a random city, or jump to the nearest place below.
                    </p>
                  )}
                  <div className="error-actions">
                    {errorNearest && (
                      <button
                        className="btn-primary"
                        onClick={() => startResearch({ lat: errorNearest.lat, lon: errorNearest.lon, name: errorNearest.name }, { year: yearRef.current, scenario: scenarioRef.current })}
                      >
                        Try {errorNearest.name}, {errorNearest.country} <ArrowLeft size={15} style={{ transform: 'rotate(180deg)' }} />
                      </button>
                    )}
                    <button className={errorNearest ? 'btn-outline' : 'btn-primary'} onClick={spin} disabled={spinning}>
                      {spinning ? <Loader2 size={15} className="spin" /> : <Dices size={16} />} Spin a random place
                    </button>
                    {report && (
                      <button className="btn-outline" onClick={onDismissError}>
                        <RotateCcw size={15} /> Back to {report.meta.place}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : report ? (
              <SideSummary
                report={report}
                shared={shared}
                updating={updating}
                onShare={onShare}
                onOpenSection={onOpenDossier}
                onOpenStory={onOpenStory}
                onOpenClip={onOpenClip}
                onOpenMethod={() => setMethodOpen(true)}
              />
            ) : (
              <div className="panel-state">
                <div className="error-card">
                  <div className="eyebrow">NOTHING HERE YET</div>
                  <h2>Spin a place to begin.</h2>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="map-wrap" aria-label="Global risk map">
          <MapCanvas
            scenario={scenario}
            year={year}
            mode={mode}
            metaLabel={scenarioMeta?.code || scenario}
            report={report}
            visited={visited}
            focus={focus}
            picking={picking || spinning}
            playing={playing}
            onTogglePlay={togglePlay}
            onYearChange={handleManualYear}
            onOpenClip={onOpenClip}
            onOpenDossier={() => onOpenDossier('overview')}
            onModeChange={onModeChange}
            onPick={onPick}
            onVisitedClick={onVisitedClick}
            symptomsData={symptomsData}
            symptomFilter={symptomFilter}
            onToggleSymptom={toggleSymptom}
            onOpenSymptoms={() => onOpenDossier('symptoms')}
          />
        </section>
      </main>

      <DossierModal
        open={dossierOpen}
        report={report}
        initialSection={dossierSection}
        shared={shared}
        onClose={onCloseDossier}
        onShare={onShare}
        onOpenMethod={() => setMethodOpen(true)}
        onYearChange={handleManualYear}
        onScenarioChange={onScenarioChange}
        onShowExtreme={() => { onModeChange('extreme'); setDossierOpen(false); }}
        onOpenStory={onOpenStory}
        onOpenClip={onOpenClip}
        symptomsData={symptomsData}
        symptomsLoading={symptomsLoading}
        symptomFilter={symptomFilter}
        onToggleSymptom={toggleSymptom}
        onOpenSymptomsMap={onShowSymptomsMap}
      />
      <MethodModal open={methodOpen} onClose={() => setMethodOpen(false)} />
      {report && (
        <StoryModal
          open={storyOpen}
          report={report}
          shared={shared}
          onClose={onCloseStory}
          onShare={onShare}
          onExplore={onExploreStoryYear}
          onOpenClip={onOpenClip}
        />
      )}
      {report && (
        <ClipModal open={clipOpen} report={report} onClose={onCloseClip} />
      )}
    </div>
  );
}
