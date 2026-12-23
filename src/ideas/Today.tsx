/** /today: how unusual is this day here, when does it become ordinary, and what to do about it now. */
import { useMemo, useState } from 'react';
import { Phone } from 'lucide-react';
import { heatAlert, rarity, type Heat } from '../../shared/ideas.js';
import { CopyLink, Shell, Wait, at, param, remember, useJson, useSpot, type Spot } from './Shell';

interface Day { date: string; max: number; min: number }
interface City extends Spot, Day { country: string; usualTop: number }
const PAST: (Spot & { date: string; label: string })[] = [
  { name: 'Paris', lat: 48.857, lon: 2.352, date: '2003-08-12', label: 'Paris, August 2003' }, { name: 'Lytton', lat: 50.231, lon: -121.582, date: '2021-06-29', label: 'Lytton, Canada, June 2021' },
  { name: 'London', lat: 51.507, lon: -0.128, date: '2022-07-19', label: 'London, July 2022' }, { name: 'Moscow', lat: 55.756, lon: 37.617, date: '2010-07-29', label: 'Moscow, July 2010' },
];
const day = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', o);
const Dots = ({ n, label, tone }: { n: number; label: string; tone: string }) => <li className={tone}><span>{label}</span><i role="img" aria-label={`${n} of 20 years`}>{Array.from({ length: 20 }, (_, k) => <b key={k} className={k < n ? 'on' : ''} />)}</i><strong>{n} <small>of 20</small></strong></li>;

export default function Today() {
  const [spot, setSpot] = useSpot(), [date, setDate] = useState(param('date') || ''), [pick, setPick] = useState<number | null>(null);
  const heat = useJson<Heat>(spot && `/api/ideas/heat?${at(spot)}`), sky = useJson<{ days: Day[]; offset: number; past: boolean }>(spot && `/api/ideas/weather?${at(spot)}${date ? `&date=${date}` : ''}`), watch = useJson<{ cities: City[] }>('/api/ideas/watch');
  const go = (s: Spot, d = '') => { setPick(null); setDate(d); remember({ date: d }); setSpot(s); };
  const days = sky.data?.days, hottest = days ? days.reduce((b, x, i) => (x.max > days[b].max ? i : b), 0) : 0, i = pick ?? 0, d = days?.[Math.min(i, days.length - 1)];
  const r = useMemo(() => (heat.data && d ? rarity(d.max, heat.data, sky.data!.offset, Number(d.date.slice(0, 4))) : null), [heat.data, d, sky.data]);
  const T = d && Math.round(d.max), alert = d && r && heatAlert(d, r.typical), when = d && (sky.data!.past ? day(d.date, { day: 'numeric', month: 'long', year: 'numeric' }) : i === 0 ? 'today' : day(d.date));
  const line = !r || !d ? '' : r.kind === 'record' ? `Hotter than any day here since 1950.` : r.kind === 'rare' ? `A day this hot is rare here.` : r.kind === 'changed' ? 'This used to be rare here. Now it is a normal summer.' : r.kind === 'hot' ? 'Hot, but not unheard of here.' : alert ? 'Normal heat for here, and still dangerous for some people.' : 'Nothing unusual. It gets hotter than this here every year.';
  const next = !r ? '' : r.kind === 'usual' ? `The hottest day of a recent year here was usually about ${Math.round(r.typical)}°C.` : r.normal === null ? 'Even in 2100 this stays unusual here on the current path.' : r.normal <= 2026 ? 'At least half of recent years already got this hot.' : `Around ${r.normal}, half of all years will have a day like this.`;
  return (
    <Shell id="today" title="Is today a preview?" intro="How unusual the heat is where you are, and when it becomes normal." spot={spot} onSpot={(s) => go(s)}>
      <div className="i-cols">
        <section className="i-card i-main" aria-live="polite">
          {!spot ? <><h2>Pick your town to see today against 75 years of records.</h2><p className="i-dim">Or see what this page would have said on a famous day.</p></> : !r || !d ? <Wait error={heat.error || sky.error} retry={() => { heat.retry(); sky.retry(); }} what="Comparing with every year since 1950" /> : <>
            {!sky.data!.past && <div className="i-days" role="group" aria-label="Day">{days!.map((x, k) => <button key={x.date} aria-pressed={k === i} onClick={() => setPick(k)}><span>{k ? day(x.date, { weekday: 'short' }) : 'Today'}</span><b>{Math.round(x.max)}°</b></button>)}</div>}
            <p className="i-dim">{spot.name}, {when}</p>
            <div className="i-temp"><strong className={r.kind}>{T}°C</strong><div><h2>{line}</h2><p>{next}</p></div></div>
            {r.kind !== 'usual' && <><h3>Years out of 20 with a day at least this hot</h3><ul className="i-dots"><Dots tone="t-past" n={r.past} label="1961 to 1980" /><Dots tone="t-now" n={r.recent} label={sky.data!.past ? `20 years before ${d.date.slice(0, 4)}` : '2006 to 2025'} /><Dots tone="t-next" n={r.in2060} label="Around 2060" /></ul></>}
            {!sky.data!.past && hottest !== i && r.kind === 'usual' && <p><button className="btn" onClick={() => setPick(hottest)}>Hottest day this week: {day(days![hottest].date, { weekday: 'long' })}, {Math.round(days![hottest].max)}°C</button></p>}
            {alert && <div className="i-act"><Phone size={22} /><div><b>{sky.data!.past ? 'What it would have asked of you that day' : `${i ? 'That day' : 'Today'}: phone someone over 65 who lives alone. Again in the evening.`}</b><p>{sky.data!.past && 'Phone someone over 65 who lives alone, twice that day. '}{d.min >= 20 ? `The night stays above ${Math.floor(d.min)}°C, so their home will not cool down. ` : ''}Ask if they are drinking water, where the coolest room is, and if they feel dizzy or confused. Confusion or fainting in the heat is an emergency. <a href="https://www.who.int/news-room/fact-sheets/detail/climate-change-heat-and-health" target="_blank" rel="noreferrer">WHO advice</a></p></div></div>}
            <p className="i-foot"><CopyLink text={`${spot.name}, ${when}: ${T}°C. ${line}${r.kind === 'usual' ? '' : ` ${next}`}`} /> <span>On the current path (2.7°C of warming). Compared with a 25 km weather record, adjusted by {sky.data!.offset > 0 ? '+' : ''}{sky.data!.offset}°C for this spot.{Math.abs(sky.data!.offset) > 5 && <b> That is a big gap: the record’s square is mostly sea or mountain here, so treat this as rough.</b>}</span></p>
          </>}
        </section>
        <aside>
          <section className="i-card"><h3>Hottest for its own past, this week</h3>
            {!watch.data ? <Wait error={watch.error} retry={watch.retry} what="Checking big cities" /> : <ul className="i-list">{watch.data.cities.slice(0, 5).map((c) => { const gap = Math.round(c.max - c.usualTop); return <li key={c.name}><button onClick={() => go(c)}><span><b>{c.name}</b> {c.country}</span><strong>{Math.round(c.max)}°C</strong><small>{gap >= 0 ? `${gap === 0 ? 'as hot as' : `${gap}°C above`} its usual hottest day of the year` : `${-gap}°C below its usual hottest day of the year`}</small></button></li>; })}</ul>}
          </section>
          <section className="i-card"><h3>Replay a famous day</h3><div className="i-chips">{PAST.map((p) => <button key={p.label} aria-pressed={date === p.date} onClick={() => go(p, p.date)}>{p.label}</button>)}</div></section>
        </aside>
      </div>
    </Shell>
  );
}
