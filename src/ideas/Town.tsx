/** /town: does the city have a plan for the heat it will get, and one short question to send if nobody knows. */
import { useMemo, useState } from 'react';
import { average, between, type Heat } from '../../shared/ideas.js';
import { SITE } from '../../shared/site.js';
import { CopyLink, Shell, Wait, at, useJson, useSpot, type Spot } from './Shell';

interface Answer { answer: 'yes' | 'partly' | 'no' | 'unknown'; note?: string; url?: string; source?: string }
interface City extends Spot { country: string; heatPlan: Answer; coolPlaces: Answer; callsVulnerable: Answer; who?: string; whoUrl?: string }
const ASK = { heatPlan: 'Is there a published heat plan?', coolPlaces: 'Is there a map or list of cool places?', callsVulnerable: 'Does someone call or visit people at risk?' } as const; type Key = keyof typeof ASK; const KEYS = Object.keys(ASK) as Key[];
const WANT: Record<Key, string> = { heatPlan: 'Is there a published heat plan, and where can I read it?', coolPlaces: 'Is there a public list of cool places people can go to?', callsVulnerable: 'Who phones or visits older people living alone on the hottest days?' };
const WORD = { yes: 'Yes', partly: 'Partly', no: 'No', unknown: 'Not found' };

export default function Town() {
  const [spot, setSpot] = useSpot(), plans = useJson<{ checked: string; cities: City[] }>('/data/town_plans.json'), heat = useJson<Heat>(spot && `/api/ideas/heat?${at(spot)}`), [copied, setCopied] = useState(false);
  const cities = plans.data?.cities ?? [], city = spot && cities.find((c) => Math.abs(c.lat - spot.lat) < 0.25 && Math.abs(c.lon - spot.lon) < 0.35);
  const letter = useMemo(() => {
    if (!spot || !heat.data) return '';
    const r = heat.data.record, a = Math.round(average(r, 'hd30', 1961, 1980)), b = Math.round(average(r, 'hd30', 2006, 2025)), c = Math.round(Math.min(365, average(r, 'hd30', 2006, 2025) + between(heat.data.change.ssp245.hd30, 2050))), open = KEYS.filter((k) => city?.[k].answer !== 'yes'), t = (x: number) => Math.round(x);
    const line = b >= 3 ? `${spot.name} had about ${a} days above 30°C a year in the 1960s and 70s. Over the last 20 years it had ${b}. Around 2050 it will be about ${c}, on the path the world is on now.` : `The hottest day of the year in ${spot.name} was about ${t(average(r, 'txx', 1961, 1980))}°C in the 1960s and 70s and about ${t(average(r, 'txx', 2006, 2025))}°C in the last 20 years. Around 2050 it will be about ${t(average(r, 'txx', 2006, 2025) + between(heat.data.hotterBy, 2050))}°C, on the path the world is on now.`;
    return `Hello,\n\nI live in ${spot.name}. ${line}\n\n${open.length ? `I could not find an answer to ${open.length === 1 ? 'this question' : 'these questions'}, so I am asking you:\n${open.map((k, i) => `${i + 1}. ${WANT[k]}`).join('\n')}` : 'You already have a heat plan. My question is: what did it change last summer, and what is still missing?'}\n\nI would like to share your answer with my neighbours. When can I expect a reply?\n\nThank you,\n`;
  }, [spot, heat.data, city]);
  return (
    <Shell id="town" title="Is your town ready?" intro="You cannot fix the climate alone. You can find out if your town has a plan for the heat, and ask if it does not." spot={spot} onSpot={setSpot}>
      <div className="i-cols">
        <section className="i-card i-main">
          {!spot ? <><h2>Pick your town, or one of the cities on the right.</h2><p className="i-dim">You get the answers we found and a short message to send.</p></> : <>
            <h2>{spot.name}</h2>
            {city ? <ul className="i-ask">{KEYS.map((k) => <li key={k} className={city[k].answer}><b>{WORD[city[k].answer]}</b><div><span>{ASK[k]}</span>{city[k].note && <small>{city[k].note} {city[k].url && <a href={city[k].url} target="_blank" rel="noreferrer">{city[k].source || 'Source'}</a>}</small>}</div></li>)}</ul>
              : plans.data && <p>We have not checked {spot.name} yet. These are the three things worth knowing, and only your town can answer them.</p>}
            {letter ? <><h3>Send this{city?.who ? <> to {city.whoUrl ? <a href={city.whoUrl} target="_blank" rel="noreferrer">{city.who}</a> : city.who}</> : ' to your town hall or a local councillor'}</h3><pre tabIndex={0} className="i-letter">{letter}</pre>
              <p className="i-foot"><button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(letter); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt('Copy this', letter); } }}>{copied ? 'Copied' : 'Copy the message'}</button><a className="btn" href={`mailto:?subject=${encodeURIComponent(`Is ${spot.name} ready for the heat?`)}&body=${encodeURIComponent(letter)}`}>Open in email</a></p></> : <Wait error={heat.error} retry={heat.retry} what="Writing your message" />}
          </>}
        </section>
        <aside className="i-card"><h3>{cities.length || 20} cities we looked up</h3>
          {!plans.data ? <Wait error={plans.error} retry={plans.retry} what="Loading" /> : <><table className="i-table"><thead><tr><th>City</th><th>Plan</th><th>Cool places</th><th>Calls people</th></tr></thead><tbody>{cities.map((c) => <tr key={c.name} aria-current={c === city || undefined}><th scope="row"><button onClick={() => setSpot(c)}>{c.name}</button></th>{KEYS.map((k) => <td key={k} className={c[k].answer}>{WORD[c[k].answer]}</td>)}</tr>)}</tbody></table>
            <p className="i-dim i-small">Checked {plans.data.checked}. “Not found” means we found no public page, not that nothing exists. A plan on paper is not proof that it works. Know better, or got a reply from your town? Write to <a href={`mailto:${SITE.email}?subject=${encodeURIComponent('Heat plan in my town')}`}>{SITE.email}</a>.</p><CopyLink /></>}
        </aside>
      </div>
    </Shell>
  );
}
