/** The start page's live facts: how much land is in danger in the shown year, and what just happened. */
import { useEffect, useState } from 'react';
import { BANDS, dangerColor, type Sc } from '../../shared/story.js';
import { date, pct, t } from '../../shared/i18n.js';
import { loadJson, loadMeta } from '../lib/fields';

type Event = [lat: number, lon: number, type: string, date: string, title: string, url: string];
const COLOR: Record<string, string> = { wildfire: '#ff9d4d', flood: '#5db7ff', drought: '#e2c268', cyclone: '#c79bff', heat: '#ff6f7d' };
const PLANES = [2005, 2030, 2050, 2070, 2090];

export function Today({ sc, year, onEvent }: { sc: Sc; year: number; onEvent: (e: { lat: number; lon: number }) => void }) {
  const [share, setShare] = useState<Record<string, number[]> | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  useEffect(() => {
    loadMeta().then((m) => setShare(m.landShareByBand)).catch(() => {});
    // Newest first, and different kinds, so the list is not three of the same storm season.
    loadJson<Event[]>('events').then((all) => { const seen = new Set<string>(); setEvents([...all].sort((a, b) => b[3].localeCompare(a[3])).filter((e) => !seen.has(e[2]) && seen.add(e[2])).slice(0, 3)); }).catch(() => {});
  }, []);
  if (!share) return null;
  const y = Math.min(2090, year), i = Math.min(3, PLANES.filter((p) => p <= y).length - 1), f = (y - PLANES[i]) / (PLANES[i + 1] - PLANES[i]);
  const bands = share[`${sc}|${PLANES[i]}`].map((v, k) => v + (share[`${sc}|${PLANES[i + 1]}`][k] - v) * f), high = Math.round(bands[2] + bands[3] + bands[4]);
  return (
    <div className="now">
      <p className="now-big"><strong style={{ color: dangerColor(high) }}>{pct(high)}</strong><span>{t('of all land is in high danger or worse in {year}', { year: Math.round(year) })}</span></p>
      <div className="now-bar" role="img" aria-label={bands.map((v, k) => `${t(BANDS[k])} ${pct(Math.round(v))}`).join(', ')}>{bands.map((v, k) => <i key={k} title={`${t(BANDS[k])}: ${pct(Math.round(v))}`} style={{ width: `${v}%`, background: dangerColor([10, 30, 50, 70, 90][k]) }} />)}</div>
      {events.length > 0 && <><h2>{t('Latest disasters')}</h2><ul>{events.map((e) => <li key={e[4]}><button title={e[4]} onClick={() => onEvent({ lat: e[0], lon: e[1] })}><i style={{ background: COLOR[e[2]] }} /><span>{e[4]}</span><time>{date(e[3])}</time></button></li>)}</ul></>}
    </div>
  );
}
