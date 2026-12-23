/** /home: what a home's area goes through before the loan is paid off, and what to check at the address itself. */
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { NOW, dangerColor, dangerWord, facts, type Fact, type PlaceData } from '../../shared/story.js';
import { CopyLink, Shell, Wait, at, param, remember, useJson, useSpot } from './Shell';

interface Claim { text: string; url: string; source?: string } interface Link { name: string; url: string }
interface Facts { countries: Record<string, { floodMap?: Link; fireMap?: Link; insurance?: Claim; rights?: Claim }>; facts: (Claim & { danger: string })[] }
const FLOOR = { cellar: 'With a cellar', ground: 'Ground floor', middle: 'Middle floor', top: 'Top floor' } as const; type Floor = keyof typeof FLOOR;
interface Check { key: string; rank: number; ask: string; why: string; link?: Link; more?: Claim }
/** Which questions matter, given the area's dangers and the kind of home. Worst first. */
function checks(d: PlaceData, end: Fact[], floor: Floor, own: boolean, f: Facts | null): Check[] {
  const s = (k: Fact['key']) => end.find((x) => x.key === k)?.score ?? 0, c = f?.countries[d.place.cc.toUpperCase()], low = floor === 'cellar' || floor === 'ground', out: Check[] = [];
  const fact = (k: string, re?: RegExp) => f?.facts.find((x) => x.danger === k && (!re || re.test(x.text)));
  const water = Math.max(s('wet'), s('flood'));
  out.push({ key: 'flood', rank: water + (low ? 35 : 0), ask: 'Has water ever been in this building?', why: low ? 'Ask the seller or landlord and two neighbours. Cloudbursts flood streets far from any river, and cellars fill first.' : 'Ask about the cellar, the power room and the lift. You can be dry upstairs and still have no power.', link: c?.floodMap, more: low ? fact('flood', /cellar|basement/i) ?? fact('flood') : undefined });
  if (s('coast') > 0) out.push({ key: 'sea', rank: s('coast') + (low ? 35 : 10), ask: 'How high above the sea is the front door?', why: 'Then ask what the town plans for this street: a sea wall, or moving back.', link: c?.floodMap, more: fact('sea') });
  out.push({ key: 'heat', rank: s('heat') + (floor === 'top' ? 40 : 15), ask: floor === 'top' ? 'What sits between you and the roof?' : 'Can you keep the sun out and let the night in?', why: 'Look for outside shutters or blinds, and windows on two sides. Visit at 6 pm on a hot day, not on a spring morning.', more: floor === 'top' ? fact('heat', /top|floor|roof/i) ?? fact('heat') : fact('heat', /shad|shutter|cool/i) ?? fact('heat') });
  if (s('fire') >= 30) out.push({ key: 'fire', rank: s('fire') + 5, ask: 'What burns within 10 metres of the walls?', why: 'Look at hedges, decking, wood piles and roof gutters, and count the roads out.', link: c?.fireMap, more: fact('fire') });
  if (s('storm') >= 20) out.push({ key: 'storm', rank: s('storm') + 10, ask: 'What wind was the roof built for?', why: 'Ask for the year of the roof and whether it is strapped to the walls.', more: fact('storm') });
  if (s('dry') >= 45 && own) out.push({ key: 'dry', rank: s('dry') - 15, ask: 'Does the ground here shrink when it dries?', why: 'Clay soil moves in droughts and cracks walls. Look for diagonal cracks by doors and windows.' });
  out.sort((a, b) => b.rank - a.rank);
  const money: Check = { key: 'cover', rank: 0, ask: own ? 'What does flood cover cost at this address?' : 'Does your contents insurance cover water from outside?', why: own ? 'Get the quote before you sign. A very high price, or a refusal, tells you what insurers think of the address.' : 'The landlord’s policy pays for the building, not for your things.', more: c?.insurance };
  return [...out.slice(0, 4), money];
}
const Source = ({ c }: { c: Claim }) => <small>{c.text} <a href={c.url} target="_blank" rel="noreferrer">{c.source || 'Source'}</a></small>;

export default function Home() {
  const [spot, setSpot] = useSpot(), [years, setYears] = useState(Math.max(5, Math.min(40, Number(param('years')) || 30))), [floor, setFloor] = useState<Floor>((param('floor') as Floor) in FLOOR ? (param('floor') as Floor) : 'ground'), [own, setOwn] = useState(param('own') !== '0');
  const { data: d, error, retry } = useJson<PlaceData>(spot && `/api/place?${at(spot)}&name=${encodeURIComponent(spot.name)}`), help = useJson<Facts>('/data/home_facts.json');
  const until = NOW + years, set = (o: Record<string, string | number>) => remember(o);
  let body = null;
  if (d && spot) {
    const end = facts(d, 'ssp245', until), now = facts(d, 'ssp245', NOW), top = [...end].sort((a, b) => b.score - a.score).slice(0, 3), list = checks(d, end, floor, own, help.data), c = help.data?.countries[d.place.cc.toUpperCase()];
    body = <div className="i-cols">
      <section className="i-card i-main"><h2>{['', 'One thing', 'Two things', 'Three things', 'Four things', 'Five things'][list.length]} to find out at the address</h2>
        <ol className="i-checks">{list.map((x) => <li key={x.key}><b>{x.ask}</b><p>{x.why}{x.link && <> <a href={x.link.url} target="_blank" rel="noreferrer">{x.link.name} <ExternalLink size={13} /></a></>}</p>{x.more && <Source c={x.more} />}</li>)}</ol></section>
      <aside><section className="i-card"><h3>What the area faces by {until}</h3><ul className="i-area">{top.map((x) => { const was = Math.round(now.find((y) => y.key === x.key)?.score ?? 0), is = Math.round(x.score); return <li key={x.key}><span><b>{x.title}</b> <em>{dangerWord(is)}</em></span><i><u style={{ width: `${Math.max(2, is)}%`, background: dangerColor(is) }} /></i><small>{x.big} {x.detail}. {is - was >= 3 ? `Up from ${was} to ${is} out of 100.` : `${is} out of 100, about the same as today.`}</small></li>; })}</ul></section>
        {c?.rights && <section className="i-card"><h3>What you can look up or demand</h3><Source c={c.rights} /></section>}
        <section className="i-card i-warn"><b>This cannot tell you a house is safe.</b> The climate data is for the area, in squares of about 25 km. One street can flood while the next stays dry. That is why the list is questions.</section>
        <CopyLink text={`Before we ${own ? 'buy' : 'rent'} in ${spot.name}: ${list.length} things to check.`} /></aside></div>;
  }
  const Pick = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => <button aria-pressed={on} onClick={onClick}>{children}</button>;
  return (
    <Shell id="home" title="Would you still sign?" intro="What happens around a home before it is paid off, and what to ask before you move in." spot={spot} onSpot={setSpot}>
      <div className="i-form"><div className="i-chips" role="group" aria-label="Buying or renting"><Pick on={own} onClick={() => { setOwn(true); set({ own: 1 }); }}>Buying</Pick><Pick on={!own} onClick={() => { setOwn(false); set({ own: 0 }); }}>Renting</Pick></div>
        <div className="i-chips" role="group" aria-label="Kind of home">{(Object.keys(FLOOR) as Floor[]).map((k) => <Pick key={k} on={floor === k} onClick={() => { setFloor(k); set({ floor: k }); }}>{FLOOR[k]}</Pick>)}</div>
        <label className="i-slide">{own ? 'Loan runs until' : 'Staying until'} <output>{until}</output><input type="range" min={5} max={40} step={5} value={years} onChange={(e) => { setYears(+e.target.value); set({ years: e.target.value }); }} /></label></div>
      {!spot ? <p className="i-empty">Where is the home? Pick the town.</p> : body ?? <Wait error={error} retry={retry} what={`Reading the dangers around ${spot.name}`} />}
    </Shell>
  );
}
