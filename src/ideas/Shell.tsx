/** The frame shared by the five idea pages: a menu, one place, and what to do when something does not load. */
import { useEffect, useState, type ReactNode } from 'react';
import { Link2, Loader2 } from 'lucide-react';
import { SITE } from '../../shared/site.js';
import { Search, type Hit } from '../ui/Search';

export const IDEAS = [['today', 'Today'], ['summers', 'Your summers'], ['home', 'Home check'], ['town', 'Your town'], ['scorecard', 'Scorecard']] as const;
export type Spot = Pick<Hit, 'name' | 'lat' | 'lon'>;
export const param = (k: string) => new URLSearchParams(window.location.search).get(k);
/** Keep the address bar shareable without adding a history step for every slider move. */
export function remember(values: Record<string, string | number | null>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(values)) if (v === null || v === '') p.delete(k); else p.set(k, String(v));
  window.history.replaceState(null, '', `${window.location.pathname}${p.size ? `?${p}` : ''}`); window.dispatchEvent(new Event('spot'));
}
const readSpot = (): Spot | null => { const lat = param('lat'), lon = param('lon'); return lat && lon && Number.isFinite(+lat) && Number.isFinite(+lon) ? { name: param('name') || 'This place', lat: +lat, lon: +lon } : null; };
export function useSpot(): [Spot | null, (h: Spot) => void] {
  const [spot, set] = useState(readSpot);
  return [spot, (h) => { remember({ name: h.name, lat: h.lat.toFixed(3), lon: h.lon.toFixed(3) }); set({ name: h.name, lat: +h.lat.toFixed(3), lon: +h.lon.toFixed(3) }); }];
}
export function useJson<T>(url: string | null): { data: T | null; error: string; retry: () => void } {
  const [s, set] = useState<{ url: string | null; data: T | null; error: string }>({ url: null, data: null, error: '' }), [n, setN] = useState(0);
  useEffect(() => {
    if (!url) return; let live = true; set({ url, data: null, error: '' });
    fetch(url).then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok || !j) throw new Error(j?.message || 'This did not load.'); return j; }).then((data) => live && set({ url, data, error: '' }), (e) => live && set({ url, data: null, error: e instanceof TypeError ? 'No connection to the server.' : e.message }));
    return () => { live = false; };
  }, [url, n]);
  return { data: s.url === url ? s.data : null, error: s.url === url ? s.error : '', retry: () => setN(n + 1) };
}
export const at = (s: Spot) => `lat=${s.lat}&lon=${s.lon}`;
export function Wait({ error, retry, what }: { error: string; retry: () => void; what: string }) {
  return error ? <p className="i-wait" role="alert">{error} <button className="btn" onClick={retry}>Try again</button></p> : <p className="i-wait"><Loader2 size={18} className="spin" /> {what}</p>;
}
export function CopyLink({ text }: { text?: string }) {
  const [ok, setOk] = useState(false);
  return <button className="btn" onClick={async () => { const v = text ? `${text} ${window.location.href}` : window.location.href; try { await navigator.clipboard.writeText(v); setOk(true); setTimeout(() => setOk(false), 2000); } catch { window.prompt('Copy this', v); } }}><Link2 size={17} /> {ok ? 'Copied' : 'Copy to share'}</button>;
}
export function Shell({ id, title, intro, spot, onSpot, children }: { id: string; title: string; intro: string; spot?: Spot | null; onSpot?: (h: Spot) => void; children?: ReactNode }) {
  const [, tick] = useState(0);
  useEffect(() => { document.title = `${title}: How Cooked?`; const f = () => tick((n) => n + 1); window.addEventListener('spot', f); return () => window.removeEventListener('spot', f); }, [title]);
  const keep = ['name', 'lat', 'lon'].filter((k) => param(k)).map((k) => `${k}=${encodeURIComponent(param(k)!)}`).join('&'), q = keep ? `?${keep}` : '';
  return (
    <div className="idea hc"><header><a className="i-home" href={`/${q}`}>How Cooked?</a><nav aria-label="Pages">{IDEAS.map(([k, l]) => <a key={k} href={`/${k}${q}`} aria-current={k === id ? 'page' : undefined}>{l}</a>)}</nav></header>
      <main>
        <div className="i-top"><div><h1>{title}</h1><p>{intro}</p></div>{onSpot && <div className="i-search"><Search onPick={onSpot} hint={spot ? 'Another place' : undefined} /></div>}</div>
        {children}
        <footer>Questions, mistakes or ideas: <a href={`mailto:${SITE.email}?subject=${encodeURIComponent(`How Cooked: ${title}`)}`}>{SITE.email}</a> <a href="/licenses">Licences and sources</a></footer>
      </main></div>
  );
}
