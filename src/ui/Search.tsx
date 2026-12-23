import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, LocateFixed, Search as Icon } from 'lucide-react';
import { loadJson } from '../lib/fields';
import { country as land, getLang, t } from '../../shared/i18n.js';

export interface Hit { name: string; country: string; lat: number; lon: number }
type Row = [string, string, number, number];
export const norm = (s: string) => s.replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
let index: Promise<{ k: string; c: string; r: Row }[]> | null = null;
const places = () => (index ??= loadJson<Row[]>('places').then((rows) => rows.map((r) => ({ k: norm(r[0]), c: norm(r[1]), r }))).catch((e) => { index = null; throw e; }));

/** Local list first (instant, no server), public geocoder only when it finds too little. */
export function Search({ onPick, autoFocus, hint }: { onPick: (h: Hit) => void; autoFocus?: boolean; hint?: string }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    const my = ++seq.current, key = norm(q);
    if (key.length < 2) { setHits([]); setBusy(false); return; }
    const [city, country] = key.split(',').map((x) => x.trim());
    let timer = 0;
    places().catch(() => []).then((all) => {
      if (my !== seq.current) return;
      const starts = all.filter((p) => p.k.startsWith(city) && (!country || p.c.startsWith(country)));
      const words = all.filter((p) => !p.k.startsWith(city) && (p.k.includes(` ${city}`) || (!country && p.c.startsWith(city))));
      const local: Hit[] = [...starts, ...words].slice(0, 7).map(({ r }) => ({ name: r[0], country: r[1], lat: r[2], lon: r[3] }));
      setHits(local); setSel(0);
      if (starts.length >= 4 || key.length < 3) { setBusy(false); return; }
      setBusy(true);
      timer = window.setTimeout(async () => {
        try {
          const d = await (await fetch(`/api/search?lang=${getLang()}&q=${encodeURIComponent(q.trim())}`)).json();
          if (my !== seq.current) return;
          const more: Hit[] = (d.results || []).map((r: any) => ({ name: r.name, country: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.lat, lon: r.lon }));
          setHits([...local, ...more.filter((m) => !local.some((l) => Math.abs(l.lat - m.lat) + Math.abs(l.lon - m.lon) < 0.3))].slice(0, 8));
        } catch { /* local results stay */ }
        if (my === seq.current) setBusy(false);
      }, 280);
    });
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea'))) { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const choose = (h: Hit) => { setOpen(false); setQ(''); setNote(''); input.current?.blur(); onPick(h); };
  const locate = () => {
    if (!navigator.geolocation) { setNote(t('Your browser cannot share a location. Search for your town instead.')); return; }
    setBusy(true); setNote('');
    navigator.geolocation.getCurrentPosition(
      // Two decimals (about 1 km) is all a 25 km climate grid can use, so that is all we send.
      (p) => { setBusy(false); choose({ name: '', country: '', lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) }); },
      () => { setBusy(false); setNote(t('Location is blocked. Search for your town instead.')); }, { timeout: 10000, maximumAge: 6e5 });
  };
  const show = open && q.trim().length >= 2;
  return (
    <div className="search">
      <div className="search-row">
        <Icon size={20} aria-hidden />
        <input ref={input} value={q} autoFocus={autoFocus} placeholder={hint || t('Search your city or town')} aria-label={t('Search your city or town')} role="combobox" aria-expanded={show} aria-controls={id}
          aria-activedescendant={show && hits[sel] ? `${id}-${sel}` : undefined} autoComplete="off" spellCheck={false}
          onFocus={() => { setOpen(true); places().catch(() => {}); }} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === 'Enter' && hits[sel]) choose(hits[sel]);
            else if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
          }} />
        {busy ? <Loader2 size={18} className="spin" /> : <button className="icon-btn" onClick={locate} title={t('Use my location')} aria-label={t('Use my location')}><LocateFixed size={18} /></button>}
      </div>
      {show && (
        <ul className="hits" id={id} role="listbox">
          {hits.map((h, i) => <li key={`${h.lat},${h.lon}`} id={`${id}-${i}`} role="option" aria-selected={i === sel} onMouseDown={(e) => { e.preventDefault(); choose(h); }} onMouseEnter={() => setSel(i)}><b>{h.name}</b> {land(h.country)}</li>)}
          {!hits.length && !busy && <li className="none">{t('No match. Check the spelling, or click the place on the map.')}</li>}
        </ul>
      )}
      {note && <p className="note" role="status">{note}</p>}
    </div>
  );
}
