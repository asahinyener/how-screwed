/** /summers: the summers you grew up with, next to the ones a child born now will know. */
import { useState } from 'react';
import { average, between, type Heat, type Series } from '../../shared/ideas.js';
import { CopyLink, Shell, Wait, at, param, remember, useJson, useSpot } from './Shell';

const NOW = new Date().getFullYear(), W = 1000, H = 196, B = 28;
export default function Summers() {
  const [spot, setSpot] = useSpot(), [born, setBorn] = useState(Math.max(1945, Math.min(NOW - 16, Number(param('born')) || 1990))), [hover, setHover] = useState<number | null>(null);
  const { data, error, retry } = useJson<Heat>(spot && `/api/ideas/heat?${at(spot)}`);
  const change = (v: number) => { setBorn(v); remember({ born: v }); };
  let body = null;
  if (data && spot) {
    const rec = data.record, now30 = average(rec, 'hd30', 2006, 2025), s: Series = now30 >= 3 ? 'hd30' : 'txx', days = s === 'hd30', unit = days ? ' days' : '°C';
    const future = (y: number, sc: 'ssp126' | 'ssp245' | 'ssp585') => { const v = average(rec, s, 2006, 2025) + between(data.change[sc][s], y); return days ? Math.max(0, Math.min(365, v)) : v; };
    const kid = Math.max(rec.first, born + 5), you = average(rec, s, kid, kid + 10), last = average(rec, s, 2016, 2025), theirs = future(NOW + 30, 'ssp245'), f = (v: number) => (days ? Math.round(v) : Math.round(v * 10) / 10);
    const all = [...rec[s], ...Array.from({ length: 2100 - 2025 }, (_, i) => future(2026 + i, 'ssp245'))], hi = Math.max(...all) * 1.06, lo = days ? 0 : Math.min(...all) - 1;
    const x = (y: number) => ((y - 1950) / 151) * W, h = (v: number) => ((v - lo) / (hi - lo)) * (H - B), shown = hover ?? null, val = shown === null ? null : all[shown - 1950];
    const Card = ({ tone, n, title, sub }: { tone: string; n: number; title: string; sub: string }) => <li className={tone}><small>{title}</small><strong>{f(n)}<em>{unit}</em></strong><span>{sub}</span></li>;
    const more = you >= 0.5 && days ? last / you : 0, text = `In ${spot.name}, the summers of my childhood had ${f(you)}${unit}${days ? ' above 30°C' : ' on the hottest day'}. Now: ${f(last)}. For a child born this year, at 30: about ${f(theirs)}.`;
    body = <>
      <ul className="i-three"><Card tone="t-past" n={you} title={`You, aged 5 to 15 (${kid} to ${kid + 10})`} sub={days ? 'a year above 30°C' : 'on the hottest day of the year'} /><Card tone="t-now" n={last} title="The last ten years" sub={more >= 1.5 ? `${more >= 1.95 ? `${Math.round(more)} times` : 'half as many again as'} ${more >= 1.95 ? 'as many as you had' : 'you had'}` : days ? 'a year above 30°C' : 'on the hottest day of the year'} /><Card tone="t-next" n={theirs} title={`A child born this year, at 30 (${NOW + 30})`} sub={`${f(future(NOW + 30, 'ssp126'))} with fast cuts, ${f(future(NOW + 30, 'ssp585'))} in the worst case`} /></ul>
      <figure className="i-card i-chart"><figcaption>{shown === null ? <><b>{days ? 'Days above 30°C, every year' : 'Hottest day of every year'}</b> <span className="i-dim">Solid bars happened. Faded bars are the average expected on the current path (2.7°C). Real years will jump around it.</span></> : <><b>{shown}: {f(val!)}{unit}</b> <span className="i-dim">{shown <= 2025 ? `You were ${shown - born >= 0 ? shown - born : 'not born yet'}` : `You would be ${shown - born}`}</span></>}</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={text} onPointerLeave={() => setHover(null)} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(1950, Math.min(2100, 1950 + Math.floor(((e.clientX - b.left) / b.width) * 151)))); }}>
          {[...new Set([Math.round(hi * 0.45), Math.round(hi * 0.9)])].filter((v) => v > lo).map((v) => <g key={v}><line x1="0" x2={W} y1={H - B - h(v)} y2={H - B - h(v)} /><text x="4" y={H - B - h(v) - 5}>{v}{unit}</text></g>)}
          {all.map((v, i) => { const y = 1950 + i; return <rect key={y} x={x(y) + 0.8} width={W / 151 - 1.6} y={H - B - Math.max(1, h(v))} height={Math.max(1, h(v))} rx="1.6" className={`${y >= kid && y <= kid + 10 ? 't-past' : y > 2025 ? 't-next' : 't-now'}${shown === y ? ' on' : ''}`} />; })}
          {[1950, 1975, 2000, 2025, 2050, 2075, 2100].map((y) => <text key={y} x={x(y) + 3} y={H - 6} textAnchor={y === 1950 ? 'start' : y === 2100 ? 'end' : 'middle'}>{y}</text>)}
        </svg></figure>
      <p className="i-foot"><CopyLink text={text} /> <span>1950 to 2025: ERA5 weather record, 25 km squares, so city centres run hotter. After that: the last 20 years plus the change in about 30 climate models.</span></p></>;
  }
  return (
    <Shell id="summers" title="Your summers" intro="The heat you grew up with, and the heat a child born now will grow up with." spot={spot} onSpot={setSpot}>
      <label className="i-slide">Born in <output>{born}</output><input type="range" min={1945} max={NOW - 16} value={born} onChange={(e) => change(Number(e.target.value))} /></label>
      {!spot ? <p className="i-empty">Pick the town you grew up in.</p> : body ?? <Wait error={error} retry={retry} what="Reading 76 summers" />}
    </Shell>
  );
}
