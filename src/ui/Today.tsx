/** The start page's map key: which danger the colours show, and, once asked, what that means and what just happened. */
import { useEffect, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { MAP_SHOWS, dangerColor, type Sc } from '../../shared/story.js';
import { date, k, pct, t } from '../../shared/i18n.js';
import { loadJson, loadMeta } from '../lib/fields';
import type { Layer } from './Globe';

type Event = [lat: number, lon: number, type: string, date: string, title: string, url: string];
const COLOR: Record<string, string> = { wildfire: '#ff9d4d', flood: '#5db7ff', drought: '#e2c268', cyclone: '#c79bff', heat: '#ff6f7d' };
const PLANES = [2005, 2030, 2050, 2070, 2090];
export const LAYERS: { id: Layer; label: string }[] = [
  { id: 'overall', label: k('All dangers') }, { id: 'heat', label: k('Heat') }, { id: 'sea', label: k('Rising sea') }, { id: 'fire', label: k('Wildfire') }, { id: 'dry', label: k('Drought') }, { id: 'wet', label: k('Downpours') }, { id: 'flood', label: k('River floods') }, { id: 'storm', label: k('Hurricanes') }, { id: 'water', label: k('Water') }, { id: 'events', label: k('Disasters') },
];

export function MapKey({ layer, sc, year, onLayer, onEvent }: { layer: Layer; sc: Sc; year: number; onLayer: (l: Layer) => void; onEvent: (e: { lat: number; lon: number }) => void }) {
  const [share, setShare] = useState<Record<string, number[]> | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [open, setOpen] = useState(layer !== 'overall');
  useEffect(() => {
    if (!open) return;
    loadMeta().then((m) => setShare(m.landShareByBand)).catch(() => {});
    // Newest first, and different kinds, so the list is not three of the same storm season.
    loadJson<Event[]>('events').then((all) => { const seen = new Set<string>(); setEvents([...all].sort((a, b) => b[3].localeCompare(a[3])).filter((e) => !seen.has(e[2]) && seen.add(e[2])).slice(0, 3)); }).catch(() => {});
  }, [open]);
  let high = 0;
  if (share) {
    const y = Math.min(2090, year), i = Math.min(3, PLANES.filter((p) => p <= y).length - 1), f = (y - PLANES[i]) / (PLANES[i + 1] - PLANES[i]);
    high = Math.round(share[`${sc}|${PLANES[i]}`].map((v, b) => v + (share[`${sc}|${PLANES[i + 1]}`][b] - v) * f).slice(2).reduce((a, b) => a + b, 0));
  }
  return (
    <div className="map-key">
      <div className="map-key-top">
        <select className="layer-pick" aria-label={t('Map layer')} value={layer} onChange={(e) => { onLayer(e.target.value as Layer); setOpen(true); }}>{LAYERS.map((l) => <option key={l.id} value={l.id}>{t(l.label)}</option>)}</select>
        <button className="icon-btn" aria-expanded={open} aria-label={t('What the map shows')} title={t('What the map shows')} onClick={() => setOpen(!open)}><HelpCircle size={19} /></button>
      </div>
      {layer !== 'events' && <div className="key" aria-hidden><i /><span>{t('Low')}</span><span>{t('Extreme')}</span></div>}
      {open && <div className="now">
        <p>{t(MAP_SHOWS[layer])}</p>
        {layer === 'overall' && share && <p className="now-big"><strong style={{ color: dangerColor(high) }}>{pct(high)}</strong><span>{t('of all land is in high danger or worse in {year}', { year: Math.round(year) })}</span></p>}
        {layer === 'events' && events.length > 0 && <ul>{events.map((e) => <li key={e[4]}><button title={e[4]} onClick={() => onEvent({ lat: e[0], lon: e[1] })}><i style={{ background: COLOR[e[2]] }} /><span>{e[4]}</span><time>{date(e[3])}</time></button></li>)}</ul>}
      </div>}
    </div>
  );
}
