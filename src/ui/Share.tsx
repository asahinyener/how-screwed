/** One tap shares the sentence and the link. Devices without a share sheet get a small menu. The video is its own button. */
import { useEffect, useRef, useState } from 'react';
import { Check, Clapperboard, Link2, MessageCircle, Share2 } from 'lucide-react';
import { t } from '../../shared/i18n.js';

export function Share({ text, url, title, onVideo }: { text: string; url: string; title: string; onVideo: () => void }) {
  const [open, setOpen] = useState(false), [copied, setCopied] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off); window.addEventListener('keydown', off);
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', off); };
  }, [open]);
  const share = async () => {
    if (!navigator.share) { setOpen(!open); return; }
    try { await navigator.share({ title, text, url }); } catch (e: any) { if (e?.name !== 'AbortError') setOpen(true); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${text} ${url}`); } catch { window.prompt(t('Copy link'), url); }
    setCopied(true); setTimeout(() => { setCopied(false); setOpen(false); }, 1600);
  };
  const q = encodeURIComponent;
  return (
    <div className="actions" ref={box}>
      <button className="primary share" onClick={share} aria-expanded={open}><Share2 size={19} /> {t('Share')}</button>
      <button className="video" onClick={onVideo}><Clapperboard size={18} /> {t('Make a video')}</button>
      {open && <div className="share-menu">
        <p>{text}</p>
        <button onClick={copy}>{copied ? <Check size={18} /> : <Link2 size={18} />} {copied ? t('Link copied') : t('Copy link')}</button>
        <a className="btn" href={`https://wa.me/?text=${q(`${text} ${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> WhatsApp</a>
        <a className="btn" href={`https://twitter.com/intent/tweet?text=${q(text)}&url=${q(url)}`} target="_blank" rel="noreferrer"><b aria-hidden>𝕏</b> X</a>
      </div>}
    </div>
  );
}
