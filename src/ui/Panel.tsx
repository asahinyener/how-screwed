import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CalendarDays, ChevronDown, ChevronRight, Clock3, Download, Droplets, FileText, Flame, Globe2, Grid2x2, LineChart, Sprout, Sun, ThermometerSun, Tornado, TriangleAlert, Waves, Waypoints, CloudRain, HelpCircle } from 'lucide-react';
import { BANDS, EVENT_WORD, MAP_SHOWS, MEANS, NOW, WORLDS, at, dangerColor, dangerLabel, dangerWord, endings, facts, headline, life, reasons, share as portion, shareLine, timeline, twin, why, type Fact, type Moment, type PlaceData, type Sc } from '../../shared/story.js';
import type { Layer } from './Globe';
import { Share } from './Share';
import { Steady } from './Steady';
import { Worlds } from './Worlds';
import { country, date, getLang, k, num, t as tr } from '../../shared/i18n.js';

const SCS = Object.keys(WORLDS) as Sc[];
/** Years checked for the longest version of a changing text. */
const YEARS = [2025, NOW, NOW + 1, ...Array.from({ length: 15 }, (_, i) => 2030 + i * 5)];
export const ICON = { heat: ThermometerSun, water: Droplets, dry: Sun, wet: CloudRain, coast: Waves, fire: Flame, flood: Waypoints, storm: Tornado, twin: Globe2 };
type Key = Fact['key'];
/** A danger and its map layer are one thing: choosing either shows both. */
const MAP: Record<Key, Layer> = { heat: 'heat', water: 'water', dry: 'dry', wet: 'wet', coast: 'sea', fire: 'fire', flood: 'flood', storm: 'storm' };
const KEY = Object.fromEntries(Object.entries(MAP).map(([key, l]) => [l, key])) as Partial<Record<Layer, Key>>;
const DAYS = (v: number) => tr('{n} days', { n: Math.round(v) }), SCORE = (v: number) => `${Math.round(v)}/100`, MM = (v: number) => `${num(v)} mm`;
const UNIT: Record<string, (v: number) => string> = {
  hd30: DAYS, hd35: DAYS, hd40: DAYS, txx: (v) => `${Math.round(v)}°C`, waterPct: portion, fire: SCORE, storm: SCORE, dry: SCORE, rx5day: MM, rx1day: MM, sea: (v) => `+${Math.round(v * 100)} cm`,
};
const AXIS: Record<string, string> = { hd30: k('Days a year above 30°C'), hd35: k('Days a year above 35°C'), hd40: k('Days a year above 40°C'), txx: k('Hottest day of the year'), waterPct: k('Share of renewable water taken'), fire: k('Wildfire danger score'), storm: k('Hurricane danger score'), rx5day: k('Rain in the wettest 5 days'), dry: k('Drought danger score'), rx1day: k('Rain on the wettest day'), sea: k('Sea-level rise') };

/** One hazard, four futures. The chosen one is bright, the rest grey, all labelled at the line end. */
export function Futures({ d, series, sc, year }: { d: PlaceData; series: string; sc: Sc; year: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 340, H = 168, L = 6, R = 92, T = 12, B = 22;
  const low = d.sc[sc][`${series}Lo`], high = d.sc[sc][`${series}Hi`], band = low?.every((v) => v !== null) && high?.every((v) => v !== null);
  const all = [...SCS.flatMap((s) => d.sc[s][series]), ...(band ? high : [])].filter((v): v is number => v !== null);
  const lo = Math.min(0, ...all), hi = Math.max(...all, lo + 1e-6), fmt = UNIT[series];
  const x = (y: number) => L + ((y - 2025) / 75) * (W - L - R), y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  const ends = SCS.map((s) => ({ s, y: y(d.sc[s][series].at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < 4; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
  const over = ends[3].y - (H - B + 4); if (over > 0) ends.forEach((e) => { e.y -= over; });
  for (let i = 2; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - 15);
  const yr = hover ?? year, shaded = (q: number) => tr('Shaded: 8 in 10 models say {a} to {b} in {year}.', { a: fmt(at(d, low, q, 1)), b: fmt(at(d, high, q, 1)), year: q });
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(2025, Math.min(2100, Math.round(2025 + (((e.clientX - b.left) / b.width) * W - L) / (W - L - R) * 75)))); };
  return (
    <figure className="futures">
      <figcaption>{tr(AXIS[series])}</figcaption>
      <svg direction="ltr" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${tr(AXIS[series])}, 2100: ${SCS.map((s) => `${WORLDS[s].temp} ${fmt(d.sc[s][series].at(-1) ?? 0)}`).join(', ')}`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="axis" />
        <line x1={x(yr)} x2={x(yr)} y1={T - 4} y2={H - B} className="axis" />
        {band && <polygon className="band" points={[...d.years.map((yy, i) => `${x(yy)},${y(high[i]!)}`), ...d.years.map((yy, i) => `${x(yy)},${y(low[i]!)}`).reverse()].join(' ')} />}
        {[...SCS].sort((a, b) => Number(a === sc) - Number(b === sc)).map((s) => <polyline key={s} className={s === sc ? 'on' : ''} points={d.years.map((yy, i) => `${x(yy)},${y(d.sc[s][series][i] ?? 0)}`).join(' ')} />)}
        <circle cx={x(yr)} cy={y(at(d, d.sc[sc][series], yr, 2))} r="4.5" />
        {ends.map((e) => <text key={e.s} x={W - R + 7} y={e.y + 4} className={e.s === sc ? 'on' : ''}>{WORLDS[e.s].temp}: {fmt(d.sc[e.s][series].at(-1) ?? 0)}</text>)}
        <text x={L} y={H - 6}>2025</text><text x={W - R} y={H - 6} textAnchor="end">2100</text>
      </svg>
      <p className="readout cells"><span><b>{yr}</b></span> {SCS.map((s) => <span key={s} className={s === sc ? 'on' : ''}>{WORLDS[s].temp} <b>{fmt(at(d, d.sc[s][series], yr, 2))}</b></span>)}</p>
      {band && <p className="readout"><Steady block now={shaded(yr)} of={YEARS.map(shaded)} /></p>}
    </figure>
  );
}

/** A danger at a glance: icon, name and one word. Tapping it opens its card and colours the map. */
function Sign({ f, onOpen }: { f: Fact; onOpen: () => void }) {
  const I = ICON[f.key];
  return <button className="sign" onClick={onOpen}><span className="fact-icon" style={{ background: dangerColor(f.score) }}><I size={19} strokeWidth={2.4} /></span><span><b>{f.title}</b><small>{dangerWord(f.score)}</small></span></button>;
}

type Deep = 'why' | 'chart' | null;
/** One danger, opened in steps: what it does to people here, then the reasons or the four futures. */
function Card({ f, d, sc, year, deep, setDeep }: { f: Fact; d: PlaceData; sc: Sc; year: number; deep: Deep; setDeep: (x: Deep) => void }) {
  const I = ICON[f.key], r = reasons(d, sc, year, f.key), now = facts(d, sc, NOW).find((x) => x.key === f.key)!;
  const ever = useMemo(() => YEARS.map((y) => ({ y, f: facts(d, sc, y).find((x) => x.key === f.key)! })), [d, sc, f.key]);
  const bigs = ever.map((x) => x.f.big), note = (x: Fact, y: number) => `${tr('Danger score: {a} today, {b} in {year}.', { a: r.today, b: Math.round(x.score), year: y })} ${x.was.replace(/^\p{L}/u, (c) => c.toLocaleUpperCase(getLang()))}.${x.more ? ` ${x.more}` : ''}`;
  const open = (x: 'why' | 'chart') => setDeep(deep === x ? null : x), end = facts(d, sc, 2100).find((x) => x.key === f.key)!, moves = end.big !== now.big;
  return (
    <div className={`detail ${deep ?? ''}-open`}>
      <h2 className="card-head"><span className="fact-icon" style={{ background: dangerColor(f.score) }}><I size={20} strokeWidth={2.4} /></span>{f.title}<b><Steady now={dangerWord(f.score)} of={ever.map((x) => dangerWord(x.f.score))} /></b></h2>
      <div className={`then-now ${moves ? '' : 'one'}`}>{moves && <><span><small>{tr('Today')}</small><strong>{now.big}</strong></span><ChevronRight size={18} className="flip" aria-hidden /></>}<span><small>{year}</small><strong style={{ color: dangerColor(Math.max(34, f.score)) }}><Steady now={f.big} of={bigs} /></strong></span></div>
      <p className="unit"><Steady block now={f.detail} of={ever.map((x) => x.f.detail)} /></p>
      {!deep && <><p className="means">{tr(MEANS[f.key])}</p><p className="fine shows"><i />{tr('On the map')}: {tr(MAP_SHOWS[MAP[f.key]])}</p></>}
      <div className="deeper"><button className="ask" aria-expanded={deep === 'why'} onClick={() => open('why')}><HelpCircle size={17} /> {tr('Why?')}</button>{f.series && <button aria-expanded={deep === 'chart'} onClick={() => open('chart')}><LineChart size={17} /> {tr('Four futures')}</button>}</div>
      {deep === 'why' && <div className="why">
        <table><thead><tr><th>{tr('What we measure')}</th><th>{r.since}</th><th>{year}</th></tr></thead>
          <tbody>{r.rows.map((x) => <tr key={x.label}><th scope="row">{x.label}{x.hint && <small>{x.hint}</small>}</th><td>{x.then}</td><td><b>{x.now}</b></td></tr>)}</tbody></table>
        <p className="fine"><Steady block now={note(f, year)} of={ever.map((x) => note(x.f, x.y))} /></p>
        <p className="fine src">{tr('Source')}: {r.sources.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer">{x.name}</a>)}</p>
      </div>}
      {deep === 'chart' && f.series && <Futures d={d} series={f.series} sc={sc} year={year} />}
    </div>
  );
}

/** What already hit this place. */
function Past({ d }: { d: PlaceData }) {
  return <div className="detail">
    <h2 className="card-head"><span className="fact-icon past"><TriangleAlert size={20} strokeWidth={2.4} /></span>{tr('Disasters')}<b>{num(d.events.total)}</b></h2>
    <p className="unit">{tr('Major climate disasters within {km} km since 2020: {n}', { km: d.events.radiusKm, n: d.events.total })} ({Object.entries(d.events.byType).map(([x, n]) => `${tr(EVENT_WORD[x] || x)} ${n}`).join(', ')}).</p>
    <ul className="past-list">{d.events.recent.slice(0, 3).map((e) => <li key={e.url + e.title}><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> <small>{date(e.date)}</small></li>)}</ul>
    <p className="fine shows"><i />{tr('On the map')}: {tr(MAP_SHOWS.events)}</p>
  </div>;
}

/** How the overall number adds up, danger by danger. */
function Why({ d, sc, year, score, onOpen }: { d: PlaceData; sc: Sc; year: number; score: number; onOpen: (key: Key) => void }) {
  const parts = why(d, sc, year), ever = useMemo(() => YEARS.map((y) => why(d, sc, y)), [d, sc]);
  const already = ([first]: ReturnType<typeof why>) => { const n = first ? at(d, d.sc[sc][first.key], NOW) ?? 0 : 0; return n >= 40 ? tr('{danger}: already {n}/100 today, not only in the future.', { danger: first.title, n }) : null; };
  const line = (p: (typeof parts)[number]) => `${p.title}${p.with ? ` + ${p.with}` : ''}|${dangerWord(p.score)}, ${Math.round(p.score)}/100`, count = (p: (typeof parts)[number]) => tr('counts {w}%, adds {n} points', { w: p.weight, n: num(p.points, 1) });
  return (
    <div className="detail">
      <h2>{tr('Why {score}/100?', { score })}</h2>
      <p className="unit">{tr('The worst danger counts most, because being safe from one danger does not cancel another.')}</p>
      <ul className="parts">{parts.map((p, i) => <li key={i}><button onClick={() => onOpen(p.key)}>
        <Steady block now={line(p)} of={ever.map((x) => x[i] && line(x[i]))} text={(x) => <><b>{x.split('|')[0]}</b> {x.split('|')[1]}</>} />
        <i><u style={{ width: `${p.score}%`, background: dangerColor(p.score) }} /></i>
        <small>{count(p)}</small></button></li>)}</ul>
      <p className="fine"><Steady block now={already(parts)} of={ever.map(already)} /></p>
      <p className="fine">{tr('Under 20 is low, 20 moderate, 40 high, 60 very high, 80 and over extreme. Tap a danger for its numbers and sources.')}</p>
      <p className="fine src"><a href="/evidence">{tr('Check our work')}</a></p>
    </div>
  );
}

/** What it means for a day, a home and a childhood here. */
function Life({ d, sc, year, max, onOpen }: { d: PlaceData; sc: Sc; year: number; max: number; onOpen: (key: Key) => void }) {
  const ever = useMemo(() => YEARS.map((y) => life(d, sc, y, max)), [d, sc, max]), line = (m?: { big: string; text: string; was: string | null }) => (m ? `${m.big}|${m.text}${m.was ? ` (${m.was})` : ''}` : null);
  return <ul className="when life">{life(d, sc, year, max).map((m, i) => { const I = ICON[m.key]; return (
    <li key={i}><button onClick={() => onOpen(m.key)}><span className="fact-icon" style={{ background: dangerColor(m.score) }}><I size={16} strokeWidth={2.4} /></span>
      <span className="when-text"><Steady block now={line(m)} of={ever.map((x) => line(x[i]))} text={(x) => <><b>{x.split('|')[0]}</b> <span>{x.split('|')[1]}</span></>} /></span></button></li>); })}</ul>;
}

function When({ d, sc, year, onGo }: { d: PlaceData; sc: Sc; year: number; onGo: (m: Moment) => void }) {
  const list = timeline(d, sc), next = list.filter((m) => m.when === 'future' && m.year <= year).at(-1);
  return (
    <ol className="when">{list.map((m) => { const I = ICON[m.key]; return (
      <li key={m.when + m.key + m.year}><button onClick={() => onGo(m)} aria-current={m === next ? 'step' : undefined}>
        <time>{m.when === 'now' ? tr('Today') : m.year}</time>
        <span className="fact-icon" style={{ background: m.key === 'twin' ? '#c9d3cf' : dangerColor(m.score) }}><I size={16} strokeWidth={2.4} /></span>
        <span className="when-text"><b>{m.big}</b> <span>{m.text}</span></span>
      </button></li>); })}</ol>
  );
}

/** Every measure, year and future for this place, for spreadsheets and GIS. */
function downloadCsv(d: PlaceData) {
  const keys = Object.keys(d.sc.ssp245).filter((k) => k !== 'like');
  const lines = [['place', 'lat', 'lon', 'scenario', 'year', ...keys].join(',')];
  for (const s of SCS) d.years.forEach((yy, i) => lines.push([`"${d.place.name.replace(/"/g, '""')}"`, d.place.lat, d.place.lon, WORLDS[s].code, yy, ...keys.map((k) => d.sc[s][k][i] ?? '')].join(',')));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `${d.place.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'place'}-climate.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Nothing scrolls: when a small window or a long language would overflow, the text shrinks a step at a time until it fits. */
function useFit(what: string) {
  const ref = useRef<HTMLDivElement>(null), last = useRef({ what: '', w: 0, h: 0, z: 1 });
  const fit = () => {
    const el = ref.current; if (!el) return;
    const w = window.innerWidth, h = window.innerHeight, l = last.current;
    let z = l.what === what && l.w === w && l.h === h ? l.z : 1; // while the years play the size only goes down, so it never flickers
    for (el.style.zoom = String(z); el.scrollHeight > el.clientHeight + 1 && z > 0.62; ) { z -= 0.04; el.style.zoom = String(z); }
    last.current = { what, w, h, z };
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    window.addEventListener('resize', fit); document.fonts?.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [what]);
  return ref;
}

type View = 'home' | 'all' | 'card' | 'why' | 'life' | 'when' | 'act' | 'more';
interface Props { d: PlaceData; sc: Sc; year: number; phone: boolean; twinOn: boolean; layer: Layer; link: (year: number) => string; onSc: (s: Sc) => void; onLayer: (l: Layer) => void; onYear: (y: number) => void; onTwin: (on: boolean) => void; onClip: () => void; onDossier: () => void; onClose: () => void; search: ReactNode }
/**
 * Opens with very little: the name, one sentence, the danger level, three signs and Share. Everything else takes a tap,
 * one view at a time, and Back always leads one step up. On a phone it is a low sheet, so the map stays in sight.
 */
export function Panel({ d, sc, year, phone, twinOn, layer, link, onSc, onLayer, onYear, onTwin, onClip, onDossier, onClose, search }: Props) {
  const list = facts(d, sc, year), key = KEY[layer], fact = list.find((f) => f.key === key), past = layer === 'events';
  const [view, setView] = useState<View>(fact || past ? 'card' : 'home'), from = useRef<View>('home'), pulled = useRef(0);
  const [deep, setDeep] = useState<Deep>(null);
  // The map layer leads: whatever picks it, its card opens; when it is cleared, the card closes.
  useEffect(() => { setDeep(null); if (fact || past) setView('card'); else if (layer !== 'overall') onLayer('overall'); else setView((v) => (v === 'card' ? from.current : v)); }, [layer]);
  const go = (v: View) => { setView(v); if (layer !== 'overall') onLayer('overall'); };
  const openLayer = (l: Layer) => { if (view !== 'card') from.current = view; onTwin(false); onLayer(l); };
  const card = (x: Key) => openLayer(MAP[x]);
  const back = () => go(view === 'card' ? from.current : 'home');
  const body = useFit(`${view}|${layer}|${deep}|${phone}|${getLang()}`);

  const h = headline(d, sc, year), t = twin(d, sc, year), score = at(d, d.sc[sc].overall, year), now = at(d, d.sc[sc].overall, NOW), last = at(d, d.sc[sc].overall, 2100);
  const heads = useMemo(() => YEARS.map((y) => headline(d, sc, y)), [d, sc]), LEVELS = [10, 30, 50, 70, 90].map(dangerLabel);
  const low = view === 'home' || view === 'card', tall = !low || deep !== null; // the sheet on a phone has two heights and nothing in between
  // A link from the first years would share the present. Share what is coming instead, and open the link on that same year.
  const shared = year < 2030 ? 2050 : year;
  const ends = view === 'act' ? endings(d, sc) : null;
  const hottest = view === 'more' ? d.observed.reduce<{ y: number; max: number } | null>((m, o) => (!m || o.max > m.max ? o : m), null) : null;
  const names: Record<Exclude<View, 'home' | 'card'>, string> = { all: tr('All dangers'), why: tr('Why?'), life: tr('Daily life'), when: tr('Timeline'), act: tr('What if we act?'), more: tr('Evidence and data') };
  const openers = <nav className="openers" aria-label={tr('More')}>{([['life', CalendarDays], ['when', Clock3], ['act', Sprout], ['more', FileText]] as const).map(([v, I]) => <button key={v} className="opener" data-view={v} onClick={() => go(v)}><I size={18} /><span>{names[v]}</span>{v === 'act' && <small>{WORLDS[sc].temp}</small>}<ChevronRight size={18} className="flip" /></button>)}</nav>;
  const signs = (some: Fact[]) => some.map((f) => <Sign key={f.key} f={f} onOpen={() => card(f.key)} />);
  const grown = (y: number) => tr('A child born this year turns {n} in {year}.', { n: y - NOW, year: y });
  const like = (y: number) => { const q = twin(d, sc, y); return !q ? null : q.none ? tr('By {year}, no large city on Earth has lived with a climate like the one here.', { year: y }) : tr('By {year}, the climate here is closest to what {city}, {country} had around 2000.', { year: y, city: q.name!, country: country(q.country!) }); };
  const likes = useMemo(() => YEARS.map(like), [d, sc]);
  const twinCard = likes.some(Boolean) && <button className="twin-card" disabled={!t || t.none} style={t ? undefined : { visibility: 'hidden' }} onClick={() => { if (phone) go('home'); onTwin(!twinOn); }} aria-pressed={twinOn}><Steady block now={like(year)} of={likes} /> <u style={t?.none ? { visibility: 'hidden' } : undefined}>{twinOn ? tr('Hide on the globe') : tr('Show on the globe')}</u></button>;
  return (
    <>
      {phone && <button className="grip" tabIndex={-1} aria-hidden onClick={() => (view === 'home' ? go('all') : back())} />}
      <div className="panel-bar">{view === 'home' ? <button className="icon-btn" onClick={onClose} aria-label={tr('Back to the globe')} title={tr('Back to the globe')}><ArrowLeft size={20} className="flip" /></button>
        : <button className="icon-btn back" onClick={back} aria-label={tr('Back')} title={tr('Back')}>{phone && view !== 'card' ? <ChevronDown size={24} /> : <ArrowLeft size={20} className="flip" />}</button>}{search}</div>
      <div className={`title ${low ? 'low' : ''}`} onTouchStart={(e) => { pulled.current = e.touches[0].clientY; }} onTouchEnd={(e) => { const by = e.changedTouches[0].clientY - pulled.current; if (!phone || Math.abs(by) < 28) return; if (by > 0 && view !== 'home') go('home'); if (by < 0 && view === 'home') go('all'); }}>
        <h1>{d.place.name}</h1><p className="where">{view === 'home' || view === 'card' ? country(d.place.country) : names[view]}</p></div>
      <div className={`view view-${view} ${tall ? 'tall' : 'short'}`} key={view}><div className="fit" ref={body}>
        {view === 'home' && <>
          <p className="lead" title={h.sentence}><strong style={{ color: dangerColor(Math.max(h.score, 34)) }}><Steady now={h.big} of={heads.map((x) => x.big)} /></strong> <Steady block now={h.detail} of={heads.map((x) => x.detail)} /> <small><Steady block now={h.was} of={heads.map((x) => x.was)} /></small></p>
          {d.missing.observed && <p className="fine unchecked" role="status">{tr('Recent weather could not be checked here just now, so these are model numbers only.')}</p>}
          <button className="meter ask" onClick={() => go('why')} aria-label={`${dangerLabel(score)} ${year} ${tr('Why?')} 2100: ${dangerLabel(last)}. ${tr('{score}/100 in {year}', { score, year })}. ${tr('Today')}: ${now}/100.`}>
            <span className="meter-top"><b><Steady now={dangerLabel(score)} of={LEVELS} /></b> <span>{year}</span> <u>{tr('Why?')}</u></span>{' '}
            <span className="meter-bar"><i className="was" style={{ left: `${now}%` }} /><i className="end" style={{ left: `${last}%` }} /><i className="is" style={{ left: `${score}%` }} /></span>
            <span className="meter-end">2100: <b>{dangerLabel(last)}</b></span>
          </button>
          <div className="signs">{signs(list.slice(0, 3))}<button className="sign rest" onClick={() => go('all')}><span className="fact-icon"><Grid2x2 size={18} /></span><span><b>{phone ? tr('More') : tr('All dangers')}</b></span></button></div>
          {!phone && openers}</>}
        {view === 'card' && (past ? <Past d={d} /> : fact && <Card key={fact.key} f={fact} d={d} sc={sc} year={year} deep={deep} setDeep={setDeep} />)}
        {view === 'all' && <><div className="signs">{signs(list)}{d.events.total > 0 && <button className="sign" onClick={() => openLayer('events')}><span className="fact-icon past"><TriangleAlert size={18} /></span><span><b>{tr('Disasters')}</b><small>{tr('{n} since 2020', { n: d.events.total })}</small></span></button>}</div>{phone && openers}</>}
        {view === 'why' && <Why d={d} sc={sc} year={year} score={score} onOpen={card} />}
        {view === 'life' && <Life d={d} sc={sc} year={year} max={phone && window.innerHeight < 700 ? 4 : 5} onOpen={card} />}
        {view === 'when' && <When d={d} sc={sc} year={year} onGo={(m) => { onYear(m.when === 'future' ? m.year : NOW); if (m.key === 'twin') { if (phone) go('home'); onTwin(true); } else card(m.key); }} />}
        {ends && <div className="act"><p className="unit"><b>{tr('It depends on us.')}</b> {tr('{place} in {year}', { place: d.place.name, year: 2100 })}: {ends.text}</p><Worlds sc={sc} onSc={onSc} values={ends.all} /><p className="fine">{tr(WORLDS[sc].blurb)} {WORLDS[sc].code}</p></div>}
        {view === 'more' && <div className="more">
          {twinCard}
          <p><Steady block now={year > NOW ? grown(year) : null} of={YEARS.filter((y) => y > NOW).map(grown)} /></p>
          {hottest && <p><b>{tr('Already happening.')}</b> {tr('Hottest day since 2020: {t}°C in {year}.', { t: num(hottest.max, 1), year: hottest.y })}</p>}
          <div className="links"><button className="wide" onClick={onDossier}><FileText size={17} /> {tr('Full evidence')}</button><button onClick={() => downloadCsv(d)}><Download size={17} /> {tr('Download data (CSV)')}</button><a className="btn" href="/evidence">{tr('Check our work')}</a></div>
          <p className="fine">{tr('Middle of about 30 climate models on a 25 km grid, for a typical year around {year}. Not a forecast for one exact year or street.', { year })}{d.missing.water ? ` ${tr('Water-supply data is missing here and left out of the score.')}` : ''}</p>
        </div>}
      </div></div>
      <Share text={`${shareLine(d, sc, shared)} ${tr('How cooked is your place?')}`} title={`How Cooked? ${d.place.name}`} url={link(shared)} onVideo={onClip} />
    </>
  );
}
