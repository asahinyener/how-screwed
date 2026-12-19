import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, BookOpen, ClipboardCheck, Film, Flame, Globe2, HeartPulse, Info, LayoutGrid, Milestone, ReceiptText, ShieldCheck, Sparkles, Users, X, Zap } from 'lucide-react';
import type { ComponentType } from 'react';
import type { DossierSection, Report, ScenarioKey, SymptomsData } from '../types';
import { ReportView } from './ReportView';

const TABS: { id: DossierSection; label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }>; target: string }[] = [
  { id: 'overview', label: 'Overview', Icon: Sparkles, target: 'sec-overview' },
  { id: 'progression', label: 'Timeline', Icon: Milestone, target: 'sec-progression' },
  { id: 'reality', label: 'Observed', Icon: ClipboardCheck, target: 'sec-reality' },
  { id: 'systemic', label: 'Global risk', Icon: Globe2, target: 'sec-systemic' },
  { id: 'humantoll', label: 'Human toll', Icon: HeartPulse, target: 'sec-humantoll' },
  { id: 'matrix', label: 'Impacts', Icon: LayoutGrid, target: 'sec-matrix' },
  { id: 'symptoms', label: 'Symptoms', Icon: BellRing, target: 'sec-symptoms' },
  { id: 'hazards', label: 'Hazards', Icon: Flame, target: 'sec-hazards' },
  { id: 'extreme', label: 'Extremes', Icon: Zap, target: 'sec-extreme' },
  { id: 'migration', label: 'Migration', Icon: Users, target: 'sec-migration' },
  { id: 'actions', label: 'Actions', Icon: ShieldCheck, target: 'sec-actions' },
  { id: 'receipts', label: 'Sources', Icon: ReceiptText, target: 'sec-receipts' },
];

export function DossierModal({
  open, report, initialSection, shared, symptomsData, symptomsLoading, symptomFilter, onToggleSymptom, onOpenSymptomsMap,
  onClose, onShare, onOpenMethod, onYearChange, onScenarioChange, onShowExtreme, onOpenStory, onOpenClip,
}: {
  open: boolean;
  report: Report | null;
  initialSection: DossierSection;
  shared: boolean;
  symptomsData: SymptomsData | null;
  symptomsLoading: boolean;
  symptomFilter: Record<string, boolean>;
  onToggleSymptom: (key: string) => void;
  onOpenSymptomsMap: () => void;
  onClose: () => void;
  onShare: () => void;
  onOpenMethod: () => void;
  onYearChange: (y: number) => void;
  onScenarioChange: (s: ScenarioKey) => void;
  onShowExtreme?: () => void;
  onOpenStory: () => void;
  onOpenClip: () => void;
}) {
  const [active, setActive] = useState<DossierSection>(initialSection);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollTo = useCallback((sec: DossierSection) => {
    const tab = TABS.find((t) => t.id === sec);
    const root = scrollRef.current;
    if (!tab || !root) return;
    if (sec === 'overview') { root.scrollTop = 0; return; }
    const el = root.querySelector(`#${tab.target}`) as HTMLElement | null;
    if (!el) return;
    const top = el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    root.scrollTop = Math.max(0, top);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setActive(initialSection);
    // Re-scroll as layout/fonts settle so the requested section lands at the top of the scroll area.
    const run = () => scrollTo(initialSection);
    const t1 = window.setTimeout(run, 30);
    const t2 = window.setTimeout(run, 180);
    const t3 = window.setTimeout(run, 420);
    if (document.fonts?.ready) document.fonts.ready.then(run).catch(() => {});
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); window.clearTimeout(t3); };
  }, [open, initialSection, scrollTo]);

  if (!open || !report) return null;

  const pick = (sec: DossierSection) => {
    setActive(sec);
    scrollTo(sec);
    requestAnimationFrame(() => scrollTo(sec));
  };

  return (
    <div className="modal-backdrop dossier-backdrop" onMouseDown={onClose} role="presentation">
      <div className="modal dossier-modal" role="dialog" aria-modal="true" aria-label={`Full dossier for ${report.meta.place}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dossier-head">
          <div className="dossier-head-top">
            <div className="dossier-title">
              <span className="eyebrow">FULL DOSSIER · {report.meta.place.toUpperCase()} · {report.meta.scenarioCode} · {report.meta.year}</span>
              <b>Everything behind the verdict</b>
            </div>
            <div className="dossier-head-actions">
              <button className="dossier-action" onClick={onOpenStory} title="Open progression story"><BookOpen size={14} /> Story</button>
              <button className="dossier-action" onClick={onOpenClip} title="Watch the story clip"><Film size={14} /> Clip</button>
              <button className="dossier-action" onClick={onOpenMethod} title="Method & limits"><Info size={14} /> Method</button>
              <button className="dossier-close" onClick={onClose} aria-label="Close dossier"><X size={18} /></button>
            </div>
          </div>
          <div className="dossier-tabs" role="tablist" aria-label="Dossier sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={active === t.id} className={`dossier-tab ${active === t.id ? 'active' : ''}`} onClick={() => pick(t.id)}>
                <t.Icon size={14} strokeWidth={2.1} /> {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="dossier-scroll" ref={scrollRef}>
          <ReportView
            report={report}
            shared={shared}
            symptomsData={symptomsData}
            symptomsLoading={symptomsLoading}
            symptomFilter={symptomFilter}
            onToggleSymptom={onToggleSymptom}
            onOpenSymptomsMap={onOpenSymptomsMap}
            onShare={onShare}
            onOpenMethod={onOpenMethod}
            onYearChange={onYearChange}
            onScenarioChange={onScenarioChange}
            onShowExtreme={onShowExtreme}
            onOpenStory={onOpenStory}
            onOpenClip={onOpenClip}
          />
        </div>
      </div>
    </div>
  );
}
