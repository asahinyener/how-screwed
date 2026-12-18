import { useEffect } from 'react';
import { ArrowRight, Check, Film, MapPin, Share2, X } from 'lucide-react';
import type { Report } from '../types';
import { ProgressionList } from './ProgressionView';
import { scoreRounded, tierColor } from '../lib/format';

export function StoryModal({ open, report, shared, onClose, onShare, onExplore, onOpenClip }: {
  open: boolean;
  report: Report;
  shared: boolean;
  onClose: () => void;
  onShare: () => void;
  onExplore: (y: number) => void;
  onOpenClip?: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || !report.progression) return null;
  const r = report;
  const prog = r.progression;
  const col = tierColor(r.cooked.tier);

  return (
    <div className="modal-backdrop story-backdrop" onMouseDown={onClose} role="presentation">
      <div className="modal story-modal" role="dialog" aria-modal="true" aria-label={`How ${r.meta.place} fares over time`} onMouseDown={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close progression story">
          <X size={20} />
        </button>
        <div className="modal-body story-body">
          <div className="eyebrow">SHARED PROGRESSION · {r.meta.scenarioCode} · {r.meta.year} SNAPSHOT</div>
          <h2 className="modal-title story-title">{r.meta.place}<em>.</em></h2>
          <div className="story-meta">
            <MapPin size={13} />
            <span>{r.location.country}</span>
            <i>·</i>
            <span>{prog.scenarioName}</span>
            <i>·</i>
            <span>progression 2025–2100</span>
          </div>

          <div className="story-snapshot">
            <div className={`story-score story-band ${r.cooked.tier.short.length > 5 ? 'long' : ''}`} style={{ color: col }}>{r.cooked.tier.short}</div>
            <div className="story-snap-text">
              <b style={{ color: col }}>{r.cooked.tier.label}</b>
              <span>Overall risk in {r.meta.year} under {r.meta.scenarioCode} — worse of local hazard and global chain risk, never an average</span>
              <span>Local hazard {scoreRounded(r.cooked.localScore)}/100 ({r.cooked.localLevel}, local only) · Global chain risk {scoreRounded(r.cooked.systemicScore)}/100 ({r.cooked.systemicLevel}, shared) · Worldwide heat deaths {r.cooked.humanTollLevel} ({(r.humanToll.selected.central / 1e6).toFixed(1)}M/yr in the 2090s — global, not this place)</span>
            </div>
            {r.extreme && (
              <div className="story-ewi">
                <small>EXTREME WEATHER</small>
                <b>{scoreRounded(r.extreme.index)}/100 · {r.extreme.level}</b>
              </div>
            )}
          </div>

          <p className="story-summary">{prog.summary}</p>

          <ProgressionList progression={prog} selectedYear={r.meta.year} onYearChange={onExplore} />

          <div className="story-actions">
            <button className="btn-primary" onClick={onShare}>
              {shared ? <Check size={15} /> : <Share2 size={15} />}
              {shared ? 'Link copied' : 'Share this progression'}
            </button>
            {onOpenClip && (
              <button className="btn-outline" onClick={onOpenClip}>
                <Film size={15} /> Watch the clip
              </button>
            )}
            <button className="btn-outline" onClick={onClose}>
              Open full report <ArrowRight size={15} />
            </button>
          </div>

          <div className="story-foot">
            This link restores {r.meta.place}, the {r.meta.year} snapshot and the full progression under {r.meta.scenarioCode}. Projections are scenario-conditional 20-year medians with hot-tail model ranges; observed heat comes from reanalysis, not a forecast. Click a chapter&apos;s year to jump the report and map to that moment.
          </div>
        </div>
      </div>
    </div>
  );
}
