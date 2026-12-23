import { useEffect, useRef, useState } from 'react';
import { Download, Link2, Loader2, Share2, X } from 'lucide-react';
import { WORLDS, headline, type PlaceData, type Sc } from '../../shared/story.js';
import { LangMenu } from './LangMenu';
import { num, t as tr } from '../../shared/i18n.js';
import { ClipRenderer, H, W, clipLength, encodeClip, loadClip, type ClipAssets } from '../lib/clip';

export default function ClipStudio({ d, sc, year, lang, onLang, url, copied, onCopy, onClose }: { d: PlaceData; sc: Sc; year: number; lang: string; onLang: (l: string) => void; url: string; copied: boolean; onCopy: () => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [assets, setAssets] = useState<ClipAssets | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const abort = useRef<AbortController | null>(null);
  const close = useRef(onClose); close.current = onClose;
  const make = (ctx: CanvasRenderingContext2D) => new ClipRenderer(ctx, assets!, d, sc, window.location.host);

  const [ready, setReady] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    setAssets(null); setFile(null); setReady(0); setError('');
    loadClip(d, sc, setReady, stop.signal).then((a) => { if (!stop.signal.aborted) setAssets(a); }).catch(() => setError(tr('The video could not load its map data. Check your connection and reopen this window.')));
    return () => stop.abort();
  }, [d, sc, lang]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); abort.current?.abort(); before?.focus?.(); };
  }, []);
  // Looping preview. While encoding it shows the frames being made instead, so the encoder gets the CPU.
  const busy = progress !== null;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d', { alpha: false });
    if (!assets || !ctx || busy) return;
    const r = make(ctx);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { r.draw(8); return; }
    let raf = 0; const t0 = performance.now();
    const loop = (t: number) => { r.draw(((t - t0) / 1000) % r.length); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [assets, busy]);

  const text = `${headline(d, sc, year).sentence} ${tr('How cooked is your place?')}`;
  const save = (f: File) => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const canShare = (f: File) => Boolean(navigator.canShare?.({ files: [f] }));
  const share = async (f: File) => {
    try { await navigator.share({ files: [f], text: `${text} ${url}` }); } catch (e: any) { if (e?.name !== 'AbortError') save(f); }
  };
  // Phones make the video straight away, so the first button to press is the one that shares it.
  const auto = useRef(window.matchMedia('(max-width: 820px)').matches && canShare(new File([''], 'a.mp4', { type: 'video/mp4' }))).current;
  useEffect(() => { if (auto && assets) create(); }, [assets]);
  const working = auto && !file && !error, percent = Math.round((auto ? (busy ? 0.5 + progress! / 2 : ready / 2) : progress ?? 0) * 100);
  const create = async () => {
    setError(''); setProgress(0);
    const screen = canvas.current?.getContext('2d', { alpha: false });
    abort.current = new AbortController();
    try {
      const { blob, ext } = await encodeClip(make, (p, frame) => { setProgress(p); screen?.drawImage(frame, 0, 0); }, abort.current.signal);
      const f = new File([blob], `${d.place.name.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase() || 'place'}-${year}-how-cooked.${ext}`, { type: blob.type });
      setFile(f);
      if (!canShare(f)) save(f); // Phones share from the next tap: browsers require a fresh one.
    } catch (e: any) { if (e?.name !== 'AbortError') setError(tr('The video could not be created.')); }
    setProgress(null);
  };
  return (
    <div className="shade" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="studio" role="dialog" aria-modal="true" aria-label={`${tr('Video')}: ${d.place.name}`} ref={dialog} tabIndex={-1}>
        <button className="icon-btn studio-x" onClick={onClose} aria-label={tr('Close')}><X size={20} /></button>
        <div className="studio-screen"><canvas ref={canvas} width={W} height={H} />{!assets && !error && <p className="drawing" role="status"><Loader2 className="spin" size={28} />{!auto && tr('Drawing {place} year by year, {n}%', { place: d.place.name, n: Math.round(ready * 100) })}</p>}</div>
        <div className="studio-side">
          <h2>{tr('Climate timeline')}: {d.place.name}</h2>
          <p className="about">{assets && `${tr('Length: {n} seconds.', { n: num(clipLength(assets.moments.length)) })} `}{tr('Vertical, for Stories, Reels, TikTok and WhatsApp. Shows what happens here and when if the world warms {temp}.', { temp: WORLDS[sc].temp })}</p>
          {!busy && !working && <LangMenu wide={tr('Video language')} lang={lang} onLang={onLang} />}
          {busy || working ? <div className="bar" role="progressbar" aria-label={tr('Video')} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /><span>{tr('Making your video, {n}%', { n: percent })}</span></div>
            : file && canShare(file) ? <><button className="primary" onClick={() => share(file)}><Share2 size={19} /> {tr('Share video')}</button><button onClick={() => save(file)}><Download size={18} /> {tr('Save to device')}</button></>
            : <button className="primary" onClick={file ? () => save(file) : create} disabled={!assets}><Download size={19} /> {file ? tr('Save again') : tr('Create video')}</button>}
          {file && !canShare(file) && <p className="note" role="status">{tr('Saved to your downloads as {file}.', { file: file.name })}</p>}
          {error && <p className="note warn" role="alert">{error}</p>}
          <hr />
          <p className="about">{tr('Or send the link. It shows a preview card with the number for {place}.', { place: d.place.name })}</p>
          <div className="actions"><button onClick={onCopy}><Link2 size={18} /> {copied ? tr('Link copied') : tr('Copy link')}</button>
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="btn" href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">X</a></div>
        </div>
      </div>
    </div>
  );
}
