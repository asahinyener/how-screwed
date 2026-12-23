import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, Globe2, Flame, Tornado, Waypoints, Clapperboard, CloudRain, Download, Droplets, FileText, Link2, Sun, ThermometerSun, Waves } from 'lucide-react';
import { BANDS, EVENT_WORD, NOW, WORLDS, at, dangerColor, dangerLabel, dangerWord, endings, facts, headline, life, reasons, share as portion, timeline, twin, why, type Fact, type Moment, type PlaceData, type Sc } from '../../shared/story.js';
import type { Layer } from './Globe';
import { country, getLang, k, num, t as tr } from '../../shared/i18n.js';

const SCS = Object.keys(WORLDS) as Sc[];
export const ICON = { heat: ThermometerSun, water: Droplets, dry: Sun, wet: CloudRain, coast: Waves, fire: Flame, flood: Waypoints, storm: Tornado, twin: Globe2 };
const MAP: Record<Fact['key'], Layer | null> = { heat: 'heat', water: 'water', dry: 'dry', wet: 'wet', coast: 'sea', fire: 'fire', flood: 'flood', storm: 'storm' };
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
  const yr = hover ?? year;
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
      <p className="readout">{yr}: {SCS.map((s) => <span key={s} className={s === sc ? 'on' : ''}>{WORLDS[s].temp} <b>{fmt(at(d, d.sc[s][series], yr, 2))}</b></span>)}</p>
      {band && <p className="readout">{tr('Shaded: 8 in 10 models say {a} to {b} in {year}.', { a: fmt(at(d, low, yr, 1)), b: fmt(at(d, high, yr, 1)), year: yr })}</p>}
    </figure>
  );
}

function Tile({ f, onOpen }: { f: Fact; onOpen: () => void }) {
  const I = ICON[f.key];
  return (
    <li className="fact"><button onClick={onOpen} aria-label={`${f.title}: ${dangerWord(f.score)}. ${f.big} ${f.detail}.`}>
      <span className="fact-icon" style={{ background: dangerColor(f.score) }}><I size={17} strokeWidth={2.4} /></span>
      <span className="fact-text"><span className="fact-top">{f.title}: {dangerWord(f.score)}, {Math.round(f.score)}</span><strong>{f.big}</strong><small>{f.short}</small></span>
    </button></li>
  );
}

/** One danger: the chart, or the numbers and sources its score is built from. */
function Detail({ f, d, sc, year, asked, onBack }: { f: Fact; d: PlaceData; sc: Sc; year: number; asked: boolean; onBack: () => void }) {
  const [open, setOpen] = useState(asked), r = reasons(d, sc, year, f.key), score = Math.round(f.score);
  return (
    <div className="detail">
      <div className="detail-top"><button className="back" onClick={onBack} autoFocus><ArrowLeft size={17} className="flip" /> {tr('All dangers')}</button>
        <button className="ask" aria-pressed={open} onClick={() => setOpen(!open)}>{open ? tr('Show the chart') : tr('Why {score}/100?', { score })}</button></div>
      <p className="detail-line"><b>{f.title}: {dangerLabel(f.score)}, {score}/100.</b> <strong>{f.big}</strong> {f.detail} <small>({f.was})</small></p>
      {open ? <div className="why">
        <table><thead><tr><th>{tr('What we measure')}</th><th>{r.since}</th><th>{year}</th></tr></thead>
          <tbody>{r.rows.map((x) => <tr key={x.label}><th scope="row">{x.label}{x.hint && <small>{x.hint}</small>}</th><td>{x.then}</td><td><b>{x.now}</b></td></tr>)}</tbody></table>
        <p className="fine">{tr('Danger score: {a} today, {b} in {year}.', { a: r.today, b: score, year })}</p>
        <p className="fine src">{tr('Source')}: {r.sources.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer">{x.name}</a>)}</p>
      </div> : f.series && <Futures d={d} series={f.series} sc={sc} year={year} />}
      {f.more && <p className="fine more-note">{f.more}</p>}
    </div>
  );
}

/** How the overall number adds up, danger by danger. */
function Why({ d, sc, year, score, onBack, onOpen }: { d: PlaceData; sc: Sc; year: number; score: number; onBack: () => void; onOpen: (key: Fact['key']) => void }) {
  const parts = why(d, sc, year), first = parts[0], before = first ? at(d, d.sc[sc][first.key], NOW) : 0;
  return (
    <div className="detail">
      <div className="detail-top"><button className="back" onClick={onBack} autoFocus><ArrowLeft size={17} className="flip" /> {tr('All dangers')}</button></div>
      <p className="detail-line"><b>{tr('Why {score}/100?', { score })}</b> {tr('The worst danger counts most, because being safe from one danger does not cancel another.')}</p>
      <ul className="parts">{parts.map((p) => <li key={p.key}><button onClick={() => onOpen(p.key)}>
        <span><b>{p.title}{p.with && ` + ${p.with}`}</b> {dangerWord(p.score)}, {Math.round(p.score)}/100</span>
        <i><u style={{ width: `${p.score}%`, background: dangerColor(p.score) }} /></i>
        <small>{tr('counts {w}%, adds {n} points', { w: p.weight, n: num(p.points, 1) })}</small></button></li>)}</ul>
      {first && before >= 40 && <p className="fine">{tr('{danger}: already {n}/100 today, not only in the future.', { danger: first.title, n: before })}</p>}
      <p className="fine">{tr('Under 20 is low, 20 moderate, 40 high, 60 very high, 80 and over extreme. Tap a danger for its numbers and sources.')}</p>
      <p className="fine src"><a href="/evidence">{tr('Check our work')}</a></p>
    </div>
  );
}

/** What it means for a day, a home and a childhood here. */
function Life({ d, sc, year, max, onOpen }: { d: PlaceData; sc: Sc; year: number; max: number; onOpen: (key: Fact['key']) => void }) {
  const e = endings(d, sc);
  return <div className="life">
    <ul className="when">{life(d, sc, year, max).map((m) => { const I = ICON[m.key]; return (
      <li key={m.key + m.text}><button onClick={() => onOpen(m.key)}><span className="fact-icon" style={{ background: dangerColor(m.score) }}><I size={16} strokeWidth={2.4} /></span>
        <span className="when-text"><b>{m.big}</b> <span>{m.text}{m.was && ` (${m.was})`}</span></span></button></li>); })}</ul>
    <p className="ours"><b>{tr('It depends on us.')}</b> {tr('In 2100: {a} with fast cuts, {b} in the worst case.', { a: e.fast.label, b: e.worst.label })} <span>({e.text})</span></p>
  </div>;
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
    const box = el.parentElement!.getBoundingClientRect(), l = last.current;
    let z = l.what === what && l.w === box.width && l.h === box.height ? l.z : 1; // while the years play the size only goes down, so it never flickers
    for (el.style.zoom = String(z); el.scrollHeight > el.clientHeight + 1 && z > 0.62; ) { z -= 0.04; el.style.zoom = String(z); }
    last.current = { what, w: box.width, h: box.height, z };
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => { window.addEventListener('resize', fit); document.fonts?.ready.then(fit); return () => window.removeEventListener('resize', fit); }, [what]);
  return ref;
}

type Tab = 'life' | 'when' | 'facts' | 'more';
interface Props { d: PlaceData; sc: Sc; year: number; phone: boolean; twinOn: boolean; copied: boolean; onLayer: (l: Layer) => void; onYear: (y: number) => void; onTwin: (on: boolean) => void; onClip: () => void; onCopy: () => void; onDossier: () => void; onClose: () => void; search: ReactNode }
/** Fits one screen: the headline stays, tabs hold the rest, and a danger opens in place of the list. On a phone it is a low sheet that leaves room for the map; a tab pulls it up. */
export function Panel({ d, sc, year, phone, twinOn, copied, onLayer, onYear, onTwin, onClip, onCopy, onDossier, onClose, search }: Props) {
  const [tab, setTab] = useState<Tab>('life');
  const [up, setUp] = useState(false), pulled = useRef<number | null>(null), low = phone && !up;
  const [openKey, setOpenKey] = useState<Fact['key'] | 'why' | null>(null);
  const [asked, setAsked] = useState(false);
  const tabs: [Tab, string][] = [['life', tr('Daily life')], ['when', tr('Timeline')], ['facts', tr('Dangers')], ['more', tr('More')]];
  const cur = tab;
  const body = useFit(`${up}|${cur}|${openKey}|${asked}|${d.place.lat}|${getLang()}`);
  const h = headline(d, sc, year), list = facts(d, sc, year), t = twin(d, sc, year), opened = list.find((f) => f.key === openKey);
  const score = at(d, d.sc[sc].overall, year), now = at(d, d.sc[sc].overall, NOW);
  const mark = h.mark.replace(/[\u2066\u2069]/g, ''), cut = h.sentence.indexOf(mark), pre = h.sentence.slice(0, cut), post = cut < 0 ? undefined : h.sentence.slice(cut + mark.length);
  const show = (key: Fact['key'] | 'why', reason: boolean) => { setUp(true); setTab('facts'); setAsked(reason); setOpenKey(key); onTwin(false); onLayer(key === 'why' ? 'overall' : MAP[key] ?? 'overall'); };
  const hottest = d.observed.reduce<{ y: number; max: number } | null>((m, o) => (!m || o.max > m.max ? o : m), null);
  const pick = (k: Tab) => { setUp(true); setTab(k); if (openKey) { setOpenKey(null); onLayer('overall'); } };
  const keys = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!step) return;
    const k = tabs[(tabs.findIndex(([x]) => x === cur) + step + tabs.length) % tabs.length][0]; pick(k); document.getElementById(`tab-${k}`)?.focus();
  };
  const ask = <button className="ask" onClick={() => show('why', true)}>{tr('Why?')}</button>;
  const because = <div className="because">{ask}{why(d, sc, year).map((p) => <button key={p.key} onClick={() => show(p.key, true)} title={`${p.title}: ${dangerWord(p.score)}`}><span>{p.title}</span><b><i style={{ background: dangerColor(p.score) }} />{Math.round(p.score)}</b></button>)}</div>;
  const summary = <>
    <p className="lead" aria-live="polite">{post === undefined ? h.sentence : <>{pre}<mark style={{ color: dangerColor(Math.max(h.score, 34)) }}>{mark}</mark>{post}</>}</p>
    <div className="meter" role={phone ? 'group' : 'img'} aria-label={`${dangerLabel(score)}: ${tr('{score}/100 in {year}', { score, year })}. ${tr('Today')}: ${now}/100.`}>
      <div className="meter-top"><b>{dangerLabel(score)}</b><span>{phone ? `${score}/100` : tr('{score}/100 in {year}', { score, year })}</span>{phone && ask}</div>
      <div className="meter-bar"><i className="was" style={{ left: `${now}%` }} /><i className="is" style={{ left: `${score}%` }} /></div>
      <div className="meter-scale">{BANDS.map((x) => <span key={x}>{tr(x)}</span>)}</div>
    </div></>;
  const share = <div className="actions"><button className="primary" onClick={onClip}><Clapperboard size={18} /> {!phone ? tr('Make a video') : up ? tr('Video') : tr('Make a video to share')}</button><button onClick={onCopy} aria-label={copied ? tr('Link copied') : tr('Copy link')}><Link2 size={18} />{phone ? '' : ` ${copied ? tr('Copied') : tr('Link')}`}</button></div>;
  const twinCard = t && (t.none ? <p className="twin-card">{tr('By {year}, no large city on Earth has lived with a climate like the one here.', { year })}</p>
    : <button className="twin-card" onClick={() => { setUp(false); onTwin(!twinOn); }} aria-pressed={twinOn}>{tr('By {year}, the climate here is closest to what {city}, {country} had around 2000.', { year, city: t.name!, country: country(t.country!) })} <u>{twinOn ? tr('Hide on the globe') : tr('Show on the globe')}</u></button>);
  return (
    <>
      {phone && <button className="grip" tabIndex={-1} aria-hidden onClick={() => setUp(!up)} />}
      <div className="panel-bar">{phone && up ? <button className="icon-btn" onClick={() => setUp(false)} aria-label={tr('Show the map')} title={tr('Show the map')}><ChevronDown size={24} /></button> : <button className="icon-btn" onClick={onClose} aria-label={tr('Back to the globe')} title={tr('Back to the globe')}><ArrowLeft size={20} className="flip" /></button>}{search}</div>
      <div className={`title ${low ? 'low' : ''}`} onTouchStart={(e) => { pulled.current = e.touches[0].clientY; }} onTouchEnd={(e) => { const by = e.changedTouches[0].clientY - (pulled.current ?? 0); if (phone && Math.abs(by) > 28) setUp(by < 0); }}><h1>{d.place.name}</h1><p className="where">{country(d.place.country)}{d.place.coastal && !phone ? `, ${tr('near the coast')}` : ''}</p></div>
      {low && <div className="summary">{summary}</div>}
      {phone && share}
      {!phone && <div className={cur === 'more' || openKey ? 'summary away' : 'summary'}>{summary}{because}</div>}
      <div className="tabs" role="tablist" aria-label={d.place.name} onKeyDown={keys}>{tabs.map(([k, l]) => <button key={k} id={`tab-${k}`} role="tab" aria-selected={cur === k && !low} aria-controls="tabpanel" tabIndex={cur === k ? 0 : -1} onClick={() => pick(k)}>{l}</button>)}</div>
      {!low && <div className="tabpanel" ref={body} id="tabpanel" role="tabpanel" aria-labelledby={`tab-${cur}`} tabIndex={0}>
        {cur === 'life' && <>{phone && because}<Life d={d} sc={sc} year={year} max={phone && window.innerHeight < 700 ? 4 : 5} onOpen={(x) => show(x, true)} /></>}
        {cur === 'when' && <When d={d} sc={sc} year={year} onGo={(m) => { setUp(false); onYear(m.when === 'future' ? m.year : NOW); if (m.key === 'twin') onTwin(true); else { onTwin(false); onLayer(MAP[m.key] ?? 'overall'); } }} />}
        {cur === 'facts' && (openKey === 'why' ? <Why d={d} sc={sc} year={year} score={score} onBack={() => setOpenKey(null)} onOpen={(x) => show(x, true)} /> : opened ? <Detail key={opened.key} f={opened} asked={asked} d={d} sc={sc} year={year} onBack={() => { setOpenKey(null); onLayer('overall'); }} />
          : <ul className="facts">{list.map((f) => <Tile key={f.key} f={f} onOpen={() => show(f.key, false)} />)}</ul>)}
        {cur === 'more' && <div className="more">
          {twinCard}
          {year > NOW && <p>{tr('A child born this year turns {n} in {year}.', { n: year - NOW, year })}</p>}
          {(hottest || d.events.total > 0) && <p><b>{tr('Already happening.')}</b> {hottest && tr('Hottest day since 2020: {t}°C in {year}.', { t: num(hottest.max, 1), year: hottest.y })} {d.events.total > 0 && <>{tr('Major climate disasters within {km} km since 2020: {n}', { km: d.events.radiusKm, n: d.events.total })} ({Object.entries(d.events.byType).map(([x, n]) => `${tr(EVENT_WORD[x] || x)} ${n}`).join(', ')}). {d.events.recent[0] && <a href={d.events.recent[0].url} target="_blank" rel="noreferrer">{tr('Latest')}: {d.events.recent[0].title}</a>}</>}</p>}
          <div className="links"><button className="wide" onClick={onDossier}><FileText size={17} /> {tr('Full evidence')}</button><button onClick={() => downloadCsv(d)}><Download size={17} /> {tr('Download data (CSV)')}</button><a className="btn" href="/evidence">{tr('Check our work')}</a></div>
          <p className="fine">{tr('Middle of about 30 climate models on a 25 km grid, for a typical year around {year}. Not a forecast for one exact year or street.', { year })}{d.missing.water ? ` ${tr('Water-supply data is missing here and left out of the score.')}` : ''}{d.missing.observed ? ` ${tr('Recent weather could not be checked here just now, so these are model numbers only.')}` : ''}</p>
        </div>}
      </div>}
      {!phone && share}
    </>
  );
}
