import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, Loader2, Pause, Play, RotateCcw, Share2, X } from 'lucide-react';
import type { Report } from '../types';
import { buildClipPlan, CLIP_DURATION, CLIP_H, CLIP_SCENES, CLIP_W, drawClip, loadClipAssets, type ClipAssets, type ClipScene } from '../lib/clipRenderer';

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'place';
}
function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const opts = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const m of opts) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* ignore */ }
  }
  return '';
}

export function ClipModal({ open, report, onClose }: { open: boolean; report: Report | null; onClose: () => void }) {
  const [assets, setAssets] = useState<ClipAssets | null>(null);
  const [plan, setPlan] = useState<ReturnType<typeof buildClipPlan> | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 1 });
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [recording, setRecording] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(0);
  const playingRef = useRef(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const endingRef = useRef(false);
  const suppressRef = useRef(false);
  const downloadUrlRef = useRef<string | null>(null);
  const reportRef = useRef(report);
  const onCloseRef = useRef(onClose);
  reportRef.current = report;
  onCloseRef.current = onClose;

  const stopRecording = useCallback((allowDownload: boolean) => {
    const rec = recRef.current;
    if (!rec) return;
    if (rec.state === 'inactive') { recRef.current = null; return; }
    suppressRef.current = !allowDownload;
    try {
      rec.onstop = () => {
        if (suppressRef.current) {
          setRecording(false);
          recRef.current = null;
          suppressRef.current = false;
          return;
        }
      };
      rec.stop();
    } catch {
      recRef.current = null;
      setRecording(false);
    }
  }, []);

  const handleClose = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    if (recRef.current && recRef.current.state !== 'inactive') {
      suppressRef.current = true;
      try {
        recRef.current.onstop = () => { setRecording(false); recRef.current = null; suppressRef.current = false; };
        recRef.current.stop();
      } catch { /* ignore */ }
    }
    setRecording(false);
    onCloseRef.current();
  }, []);

  // Load assets + build plan whenever modal opens or place/scenario changes
  useEffect(() => {
    if (!open || !report) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAssets(null);
    setPlan(null);
    setDownloadUrl((prev) => { if (prev) URL.revokeObjectURL(prev); downloadUrlRef.current = null; return null; });
    setProgress({ done: 0, total: 1 });
    setT(0);
    tRef.current = 0;
    playingRef.current = false;
    setPlaying(false);
    setShared(false);
    endingRef.current = false;
    loadClipAssets(report, (done, total) => { if (!cancelled) setProgress({ done, total }); })
      .then((a) => {
        if (cancelled) return;
        const pl = buildClipPlan(report, a);
        setAssets(a);
        setPlan(pl);
        setLoading(false);
        // Auto-play once ready
        tRef.current = 0;
        setT(0);
        playingRef.current = true;
        setPlaying(true);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e?.message || 'Could not prepare the clip.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
      playingRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, report?.meta.lat, report?.meta.lon, report?.meta.scenario, report?.meta.year, retryKey]);

  // Body scroll lock + Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, handleClose]);

  // Main draw loop
  useEffect(() => {
    if (!open || !assets || !plan || !report) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.12, Math.max(0, (now - last) / 1000));
      last = now;
      if (playingRef.current) {
        const nt = Math.min(CLIP_DURATION, tRef.current + dt);
        tRef.current = nt;
        if (nt >= CLIP_DURATION) {
          playingRef.current = false;
          setPlaying(false);
          if (recRef.current && recRef.current.state === 'recording' && !endingRef.current) {
            endingRef.current = true;
            window.setTimeout(() => {
              const rec = recRef.current;
              if (rec && rec.state === 'recording') {
                try { rec.stop(); } catch { /* ignore */ }
              }
            }, 220);
          }
        }
      }
      drawClip(ctx, tRef.current, reportRef.current || report, assets, plan);
      if (now - lastUi > 85) {
        lastUi = now;
        setT(tRef.current);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [open, assets, plan, report]);

  // Cleanup recording on unmount
  useEffect(() => () => {
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') {
      suppressRef.current = true;
      try { rec.stop(); } catch { /* ignore */ }
    }
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
  }, []);

  if (!open || !report) return null;

  const r = report;
  const canRecord = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  const pct = Math.min(100, (t / CLIP_DURATION) * 100);
  const activeScene: ClipScene = [...CLIP_SCENES].reverse().find((s) => t >= s.start) || CLIP_SCENES[0];

  const togglePlay = () => {
    if (recording) return;
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    if (tRef.current >= CLIP_DURATION - 0.02) { tRef.current = 0; setT(0); }
    playingRef.current = true;
    setPlaying(true);
  };
  const restart = () => {
    if (recording) return;
    tRef.current = 0;
    setT(0);
    playingRef.current = true;
    setPlaying(true);
  };
  const seek = (s: number) => {
    if (recording) return;
    tRef.current = s;
    setT(s);
  };

  const shareClip = async () => {
    const p = new URLSearchParams({
      lat: r.location.lat.toFixed(4),
      lon: r.location.lon.toFixed(4),
      name: r.meta.place,
      year: String(r.meta.year),
      scenario: r.meta.scenario,
      clip: '1',
    });
    const url = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setShared(true);
    window.setTimeout(() => setShared(false), 2200);
  };

  const startRecording = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canRecord) return;
    if (downloadUrlRef.current) { URL.revokeObjectURL(downloadUrlRef.current); downloadUrlRef.current = null; setDownloadUrl(null); }
    try {
      const stream = canvas.captureStream(30);
      const mime = pickMime();
      let rec: MediaRecorder;
      try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_500_000 } : { videoBitsPerSecond: 4_500_000 }); }
      catch { rec = new MediaRecorder(stream); }
      chunksRef.current = [];
      suppressRef.current = false;
      endingRef.current = false;
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunksRef.current.push(ev.data); };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime || 'video/webm' });
        chunksRef.current = [];
        recRef.current = null;
        setRecording(false);
        if (suppressRef.current) { suppressRef.current = false; return; }
        const url = URL.createObjectURL(blob);
        downloadUrlRef.current = url;
        setDownloadUrl(url);
        const a = document.createElement('a');
        a.href = url;
        a.download = `how-screwed-${slugify(r.meta.place)}-${r.meta.scenario}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
      recRef.current = rec;
      rec.start(250);
      setRecording(true);
      tRef.current = 0;
      setT(0);
      playingRef.current = true;
      setPlaying(true);
    } catch (e: any) {
      setError(`Could not start recording: ${e?.message || e}`);
    }
  };

  return (
    <div className="modal-backdrop clip-backdrop" onMouseDown={handleClose} role="presentation">
      <div className="modal clip-modal" role="dialog" aria-modal="true" aria-label={`Shareable story clip for ${r.meta.place}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="clip-head">
          <div className="clip-head-text">
            <span className="eyebrow">STORY CLIP · {r.meta.scenarioCode} · {r.meta.place.toUpperCase()}</span>
            <b>How {r.meta.place} fares, 2025 → 2100</b>
          </div>
          <button className="clip-close-btn" onClick={handleClose} aria-label="Close clip">
            <X size={18} />
          </button>
        </div>

        <div className="clip-wrap">
          <canvas ref={canvasRef} width={CLIP_W} height={CLIP_H} className="clip-canvas" aria-label={`Animated clip showing how ${r.meta.place} fares over time`} />
          {loading && (
            <div className="clip-overlay">
              <Loader2 size={22} className="spin" />
              <b>Preparing clip…</b>
              <span>{progress.done} / {progress.total} frames &amp; data</span>
              <div className="clip-loadbar"><i style={{ width: `${Math.max(4, (progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
            </div>
          )}
          {error && !loading && (
            <div className="clip-overlay error">
              <AlertTriangle size={22} />
              <b>Could not prepare the clip</b>
              <span>{error}</span>
              <button className="clip-btn" onClick={() => setRetryKey((k) => k + 1)}><RotateCcw size={13} /> Retry</button>
            </div>
          )}
        </div>

        <div className="clip-controls">
          <div className="clip-row">
            <button className="clip-btn primary" onClick={togglePlay} disabled={loading || !!error || recording} aria-label={playing ? 'Pause clip' : 'Play clip'}>
              {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button className="clip-btn" onClick={restart} disabled={loading || !!error || recording} aria-label="Restart clip">
              <RotateCcw size={13} /> Restart
            </button>
            <span className="clip-time">{Math.floor(t).toString().padStart(2, '0')}s / {Math.round(CLIP_DURATION)}s · {activeScene.label}</span>
            <span className="clip-row-spacer" />
            <button className="clip-btn primary" onClick={shareClip} disabled={loading || !!error}>
              {shared ? <Check size={13} /> : <Share2 size={13} />}
              {shared ? 'Clip link copied' : 'Share clip link'}
            </button>
            <button
              className="clip-btn"
              onClick={startRecording}
              disabled={loading || !!error || recording || !canRecord}
              title={!canRecord ? 'Video recording is not supported in this browser' : 'Replays the clip and downloads it as a WebM file'}
            >
              {recording ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
              {recording ? 'Recording…' : 'Download clip (.webm)'}
            </button>
            {downloadUrl && !recording && (
              <a className="clip-btn" href={downloadUrl} download={`how-screwed-${slugify(r.meta.place)}-${r.meta.scenario}.webm`}>
                <Download size={13} /> Save again
              </a>
            )}
          </div>
          <div className="clip-progress" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
          <div className="clip-scenes" role="group" aria-label="Clip scenes">
            {CLIP_SCENES.map((s) => (
              <button
                key={s.id}
                className={`clip-scene ${activeScene.id === s.id ? 'active' : ''}`}
                onClick={() => seek(s.start)}
                disabled={loading || !!error || recording}
                title={s.short}
              >
                <small>{String(Math.round(s.start)).padStart(2, '0')}s</small>
                {s.label}
              </button>
            ))}
          </div>
          <div className="clip-foot">
            Share link opens this place with the clip ready to play. Download replays the clip once and saves it as a WebM video (no audio). Clip uses scenario-conditional data and transparent ceiling assumptions — see the method modal.
          </div>
        </div>
      </div>
    </div>
  );
}
