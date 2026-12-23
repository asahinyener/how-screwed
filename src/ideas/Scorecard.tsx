/** /scorecard: how our method would have done so far, where it was wrong, and expectations we cannot take back. */
import { useState } from 'react';
import { CopyLink, Shell, Wait, useJson } from './Shell';

interface Row { name: string; country: string; was: number; expected: number; got: number }
interface Test { key: string; label: string; unit: string; places: number; typicalMiss: number; typicalMissIfNothingChanged: number; closerThanNoChange: number; rose: number; tooLow: number; worst: Row[] }
interface Pair { before: number; expected: number }
interface Data { test: Test[]; frozen: { on: string; years: string; how: string; cities: { name: string; country: string; hd30: Pair; txx: Pair }[] } }
export default function Scorecard() {
  const { data, error, retry } = useJson<Data>('/data/scorecard.json'), [k, setK] = useState(0), t = data?.test[k], u = t?.unit === 'days' ? ' days' : '°C';
  return (
    <Shell id="scorecard" title="Were we right?" intro="We write down what we expect, then grade ourselves in public. Misses included.">
      {!data || !t ? <Wait error={error} retry={retry} what="Loading the results" /> : <div className="i-cols even">
        <section className="i-card i-main"><h2>The test so far</h2><p className="i-dim">We took the weather of 1995 to 2014, added the change climate models expect, and compared the result with what really happened in 2020 to 2025.</p>
          <div className="i-chips" role="group" aria-label="Measure">{data.test.map((x, i) => <button key={x.key} aria-pressed={i === k} onClick={() => setK(i)}>{x.label}</button>)}</div>
          <div className="i-score"><strong>{t.closerThanNoChange}%</strong><p>of {t.places} big cities: our method was closer than assuming nothing changes.</p></div>
          <ul className="i-vs"><li><span>Our typical miss</span><i><u style={{ width: `${(t.typicalMiss / Math.max(t.typicalMiss, t.typicalMissIfNothingChanged)) * 100}%` }} /></i><b>{t.typicalMiss}{u}</b></li><li className="flat"><span>Typical miss if you assumed no change</span><i><u style={{ width: `${(t.typicalMissIfNothingChanged / Math.max(t.typicalMiss, t.typicalMissIfNothingChanged)) * 100}%` }} /></i><b>{t.typicalMissIfNothingChanged}{u}</b></li></ul>
          <p>{t.tooLow >= 55 ? `Our main fault: we were too low in ${t.tooLow}% of cities. It got worse than expected.` : t.tooLow <= 45 ? `Our main fault: we were too high in ${100 - t.tooLow}% of cities.` : 'We were too high about as often as too low.'}</p>
          <h3>Where we were most wrong</h3><table className="i-table"><thead><tr><th>City</th><th>1995 to 2014</th><th>We expected</th><th>It was</th></tr></thead><tbody>{t.worst.map((x) => <tr key={x.name + x.country}><th scope="row">{x.name}</th><td>{x.was}</td><td>{x.expected}</td><td><b>{x.got}</b></td></tr>)}</tbody></table></section>
        <section className="i-card"><h2>Locked in for {data.frozen.years}</h2><p className="i-dim">Written on {data.frozen.on}. The numbers stay as they are, and results go next to them once the years are over. One hot or cool year proves little, so we grade the five-year average.</p>
          <table className="i-table"><thead><tr><th>City</th><th>Days above 30°C, 2006 to 2025</th><th>We expect</th><th>Result</th></tr></thead><tbody>{data.frozen.cities.map((c) => <tr key={c.name}><th scope="row">{c.name}</th><td>{Math.round(c.hd30.before)}</td><td><b>{Math.round(c.hd30.expected)}</b></td><td className="unknown">Waiting</td></tr>)}</tbody></table>
          <p className="i-foot"><CopyLink /> <a className="btn" href="/data/scorecard.json" download>Download all numbers</a></p></section>
      </div>}
    </Shell>
  );
}
