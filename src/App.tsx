import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dices, Info, Loader2, Pause, Play } from "lucide-react";
import { SITE } from '../shared/site.js';
import { WORLDS, dangerColor, timeline, twin as twinOf, type PlaceData, type Sc } from '../shared/story.js';
import { getLang, k, t } from '../shared/i18n.js';
import { setLang } from './lib/lang';
import type { Layer } from './ui/Globe';
import { LangMenu } from './ui/LangMenu';
import { localName, localNames } from './lib/places';
import { Panel } from './ui/Panel';
import { Search, type Hit } from './ui/Search';
import { Today } from './ui/Today';

const Globe = lazy(() => import('./ui/Globe'));
const ClipStudio = lazy(() => import('./ui/ClipStudio'));
const Expert = lazy(() => import('./ui/Expert'));
const SCS = Object.keys(WORLDS) as Sc[];
const LAYERS: { id: Layer; label: string }[] = [
  { id: 'overall', label: k('Overall') }, { id: 'heat', label: k('Heat') }, { id: 'sea', label: k('Rising sea') }, { id: 'fire', label: k('Wildfire') }, { id: 'dry', label: k('Drought') }, { id: 'wet', label: k('Downpours') }, { id: 'flood', label: k('River floods') }, { id: 'storm', label: k('Hurricanes') }, { id: 'water', label: k('Water') }, { id: 'events', label: k('Disasters') },
];
const PHONE = '(max-width: 820px)';
const FIRST = 2025, LAST = 2100;
const clamp = (y: number) => Math.max(FIRST, Math.min(LAST, Math.round(y) || 2050));

function readUrl() {
  const p = new URLSearchParams(window.location.search);
  const lat = Number(p.get('lat')), lon = Number(p.get('lon')), sc = p.get('scenario') as Sc, layer = (p.get('layer') || p.get('mode')) as Layer;
  return {
    at: p.get('lat') && p.get('lon') && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, name: p.get('name') || '' } : null,
    year: p.get('year') ? clamp(Number(p.get('year'))) : null, sc: SCS.includes(sc) ? sc : null, layer: LAYERS.some((l) => l.id === layer) ? layer : null, clip: p.get('clip') === '1', embed: p.get('embed') === '1',
  };
}
interface Problem { ocean: boolean; text: string; near?: Hit; retry?: Hit }

export default function App() {
  const first = useRef(readUrl()).current;
  const [year, setYear] = useState(first.year ?? FIRST);
  const [sc, setSc] = useState<Sc>(first.sc ?? 'ssp245');
  const [layer, setLayer] = useState<Layer>(first.layer ?? 'overall');
  const [raw, setData] = useState<PlaceData | null>(null);
  const [pending, setPending] = useState<Hit | null>(first.at ? { ...first.at, country: '' } : null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState<{ lat: number; lon: number } | null>(null);
  const [twinOn, setTwinOn] = useState(false);
  const [modal, setModal] = useState<'clip' | 'dossier' | 'method' | null>(null);
  const [copied, setCopied] = useState(false);
  const phone = useSyncExternalStore((f) => { const q = window.matchMedia(PHONE); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, () => window.matchMedia(PHONE).matches);
  const [lang, setLangState] = useState(getLang());
  const changeLang = (l: string) => { setLang(l, true).then(() => setLangState(getLang())); };
  const seq = useRef(0);
  // Place names in the reader's own language, once they arrive; links keep the original name.
  const [names, setNames] = useState(0);
  const data = useMemo(() => raw && localNames(raw), [raw, lang, names]);
  useEffect(() => { let live = true; if (raw) localName(raw, sc).then((n) => { if (live && n) setNames((x) => x + 1); }); return () => { live = false; }; }, [raw, sc, lang]);
  const touched = useRef(Boolean(first.at));
  const picked = useRef(false); // a year chosen by hand, kept when moving between places
  const panel = useRef<HTMLElement>(null);

  const open = useCallback(async (h: Hit, push = true) => {
    const my = ++seq.current;
    touched.current = true;
    setPending(h); setProblem(null); setTwinOn(false); setPlaying(false); setModal(null);
    // A place always starts at the beginning, unless the reader picked a year or followed a link to one.
    if (push && !picked.current) setYear(FIRST);
    panel.current?.scrollTo({ top: 0 });
    try {
      const q = new URLSearchParams({ lat: String(h.lat), lon: String(h.lon) }); if (h.name) q.set('name', h.name);
      const res = await fetch(`/api/place?${q}`);
      const j = await res.json();
      if (my !== seq.current) return;
      if (!res.ok) {
        const n = j.extra?.nearestPlace;
        setProblem({ ocean: j.error === 'OCEAN', text: j.error === 'OCEAN' ? k('That point is water. Pick a place on land.') : j.error === 'rate_limited' ? k('Too many lookups in a minute. Wait a moment, then try again.') : k('We could not load this place. Try again in a moment.'), near: n && n.distanceKm < 400 ? { name: n.name, country: n.country, lat: n.lat, lon: n.lon } : undefined, retry: h });
        setPending(null); return;
      }
      if (push) window.history.pushState(null, '', window.location.href);
      setData(j); setPending(null);
      if (first.clip && !push) setModal('clip');
    } catch {
      if (my === seq.current) { setProblem({ ocean: false, text: k('No connection to the server. Check your internet and try again.'), retry: h }); setPending(null); }
    }
  }, []);

  useEffect(() => { if (first.at) open({ ...first.at, country: '' }, false); }, []);
  useEffect(() => {
    const pop = () => {
      const u = readUrl();
      if (u.year) setYear(u.year); if (u.sc) setSc(u.sc);
      if (u.at) open({ ...u.at, country: '' }, false); else { seq.current++; setData(null); setPending(null); setProblem(null); }
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [open]);

  const query = useMemo(() => {
    if (!data) return '';
    const p = new URLSearchParams({ lat: data.place.lat.toFixed(3), lon: data.place.lon.toFixed(3), name: raw!.place.name, year: String(Math.round(year)), scenario: sc });
    if (layer !== 'overall') p.set('layer', layer);
    if (first.embed) p.set('embed', '1');
    return `?${p}`;
  }, [data, year, sc, layer]);
  useEffect(() => {
    if (pending || playing) return;
    const t = setTimeout(() => window.history.replaceState(null, '', query || window.location.pathname), 250);
    return () => clearTimeout(t);
  }, [query, pending, playing]);
  useEffect(() => { document.title = data ? `${data.place.name}, ${Math.round(year)}: How Cooked?` : `How Cooked? ${t('How cooked is your place?')}`; }, [data, Math.round(year), lang]);

  // Playback is purely local: about 15 seconds from this year to 2100.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), y = year >= LAST ? FIRST : year;
    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      if (dt >= 0.045) { last = t; y = Math.min(LAST, y + dt * 5); setYear(y); }
      if (y >= LAST) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const onReady = useCallback(() => { if (!touched.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true); }, []);

  const random = async () => {
    try { const c = await (await fetch('/api/random')).json(); open({ name: c.name, country: c.country, lat: c.lat, lon: c.lon }); } catch { setProblem({ ocean: false, text: k('No connection to the server. Check your internet and try again.') }); }
  };
  const home = () => { seq.current++; window.history.pushState(null, '', window.location.pathname); setData(null); setPending(null); setProblem(null); setTwinOn(false); picked.current = false; setYear(FIRST); };
  const copy = async () => {
    const url = window.location.origin + '/' + query.replace('&embed=1', '');
    try { await navigator.clipboard.writeText(url); } catch { window.prompt(t('Copy link'), url); }
    setCopied(true); setTimeout(() => setCopied(false), 2200);
  };
  const y = Math.round(year);
  const search = <Search onPick={(h) => open(h)} hint={data || pending ? t('New place') : undefined} />;
  const showing = data && !pending && !problem;
  return (<>
    <div className={`hc ${first.embed ? 'embed ' : ''}${data || pending || problem ? 'has-place' : ''}`}>
      <Suspense fallback={<div className="globe" />}><Globe lang={lang} data={showing ? data : null} onLayer={setLayer} layer={layer} sc={sc} year={year} place={showing ? data.place : null} pending={pending} twin={twinOn && showing ? twinOf(data, sc, y) : null} idle={!data && !pending && !problem} onReady={onReady} focus={focus}
        onPick={(lat, lon) => open({ name: '', country: '', lat: +lat.toFixed(3), lon: +lon.toFixed(3) })} /></Suspense>
      <button className="brand" dir="ltr" onClick={home} aria-label={`How Cooked? ${t('Back to the globe')}`}>How Cooked?</button>
      {first.embed && data && <a className="embed-open" href={`/${query.replace('&embed=1', '')}`} target="_blank" rel="noreferrer">{t('Open full story')}</a>}
      <button className="icon-btn method" onClick={() => setModal('method')} title={t('How this works')} aria-label={t('How this works')}><Info size={20} /></button>
      <LangMenu lang={lang} onLang={changeLang} />

      <section className="panel" ref={panel} aria-label={t('Your place')}>
        {pending ? <>
          <div className="panel-bar">{search}</div>
          <h1>{pending.name || t('Looking up this place')}</h1><p className="where" role="status"><Loader2 size={16} className="spin" /> {t('Reading 30 climate models, water, river and weather records. New places take a few seconds.')}</p>
          <div className="skel" /><div className="skel" /><div className="skel" />
        </> : problem ? <>
          <div className="panel-bar">{search}</div>
          <h1>{problem.ocean ? t('That’s water') : t('That didn’t work')}</h1><p role="alert">{t(problem.text)}</p>
          <div className="actions">{problem.near ? <button className="primary" onClick={() => open(problem.near!)}>{t('Go to {place}', { place: problem.near.name })}</button> : problem.retry && !problem.ocean && <button className="primary" onClick={() => open(problem.retry!)}>{t('Try again')}</button>}{data && <button onClick={() => setProblem(null)}>{t('Back to {place}', { place: data.place.name })}</button>}</div>
        </> : data ? <Panel d={data} sc={sc} year={y} key={`${data.place.lat},${data.place.lon}`} phone={phone} twinOn={twinOn} copied={copied} search={phone ? null : search} onLayer={setLayer} onYear={(v) => { picked.current = true; setPlaying(false); setYear(v); }} onTwin={setTwinOn} onClip={() => { setPlaying(false); setModal('clip'); }} onCopy={copy} onDossier={() => { setPlaying(false); setModal('dossier'); }} onClose={home} />
        : <>
          <h1 className="hero">{t('How cooked is your place?')}</h1>
          <p className="sub">{t('Find it, then watch what climate change does to it, year by year to 2100.')}</p>
          {search}
          <button className="ghost" onClick={random}><Dices size={18} /> {t('Surprise me')}</button>
          <Today sc={sc} year={year} onEvent={(e) => { touched.current = true; setPlaying(false); setLayer('events'); setFocus(e); }} />
          <p className="for-experts"><a href="/evidence">{t('For scientists, analysts and designers: check our work')}</a><br /><span>{t('Questions or mistakes?')} </span><a href={`mailto:${SITE.email}`}><bdi>{SITE.email}</bdi></a></p>
        </>}
      </section>

      {phone && <select className="layer-pick" aria-label={t('Map layer')} value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>{LAYERS.map((l) => <option key={l.id} value={l.id}>{l.id === 'overall' ? t('All dangers') : t(l.label)}</option>)}</select>}
      <div className="dock">
        <div className="layers" role="group" aria-label={t('Map layer')}>{LAYERS.map((l) => <button key={l.id} aria-pressed={layer === l.id} onClick={() => setLayer(l.id)}>{t(l.label)}</button>)}</div>
        <div className="time" dir="ltr">
          <button className="play" onClick={() => { touched.current = true; setPlaying(!playing); }} aria-label={playing ? t('Pause') : t('Play the years to 2100')}>{playing ? <Pause size={22} /> : <Play size={22} />}</button>
          <output>{y}</output>
          <div className="track">
          <input type="range" min={FIRST} max={LAST} step={1} value={y} aria-label={t('Year')} onChange={(e) => { touched.current = true; picked.current = true; setPlaying(false); setYear(Number(e.target.value)); }} style={{ ['--p' as string]: `${((year - FIRST) / (LAST - FIRST)) * 100}%` }} />
          {showing && !phone && <div className="ticks">{timeline(data, sc).filter((m) => m.when === 'future').map((m) => <button key={m.key + m.year} style={{ left: `${((m.year - FIRST) / (LAST - FIRST)) * 100}%`, ['--c' as string]: m.key === 'twin' ? '#c9d3cf' : dangerColor(Math.max(34, m.score)) }} data-tip={`${m.year}: ${m.big}`} aria-label={`${m.year}: ${m.big} ${m.text}`} onClick={() => { picked.current = true; setPlaying(false); setYear(m.year); }} />)}</div>}
          </div>
        </div>
        <div className="worlds" role="radiogroup" aria-label={t('How much the world warms by 2100')}>{SCS.map((s) => <button key={s} role="radio" aria-checked={sc === s} onClick={() => setSc(s)} title={`${WORLDS[s].code}. ${t(WORLDS[s].blurb)}`}><b>{WORLDS[s].temp}</b><span>{t(WORLDS[s].name)}</span></button>)}</div>
        <p className="world-note">{t(WORLDS[sc].blurb)} <span>{WORLDS[sc].code}{layer === 'overall' && !data ? `. ${t('Sea level is added when you open a place.')}` : ''}</span></p>
        {layer !== 'events' && <div className="key" aria-hidden><i /><span>{t('Low')}</span><span>{t('Danger')}</span><span>{t('Extreme')}</span></div>}
      </div>
    </div>
      <Suspense fallback={<div className="shade"><Loader2 className="spin" size={28} /></div>}>
        {modal === 'clip' && data && <ClipStudio lang={lang} onLang={changeLang} d={data} sc={sc} year={Math.max(2040, y)} url={window.location.origin + '/' + query.replace('&embed=1', '')} copied={copied} onCopy={copy} onClose={() => setModal(null)} />}
        {(modal === 'dossier' || modal === 'method') && <Expert mode={modal} place={data?.place ?? null} sc={sc} year={y} copied={copied} onYear={setYear} onSc={setSc} onShare={copy} onClip={() => setModal('clip')} onClose={() => setModal(null)} onPlayWorld={() => { setModal(null); setLayer('overall'); setYear(FIRST); setPlaying(true); }} />}
      </Suspense>
  </>);
}
