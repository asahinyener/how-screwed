import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, ClipboardCheck, Film, Flame, Globe2, HeartPulse, Info, LayoutGrid, ListChecks, Milestone, ReceiptText, ShieldCheck, Sparkles, TrendingUp, Users, X, Zap } from 'lucide-react';
import type { ComponentType } from 'react';
import type { DossierSection, Report, ScenarioKey, SymptomsData } from '../types';
import { ReportView } from './ReportView';

const TABS: { id: DossierSection; label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }[] = [
  { id: 'overview', label: 'Overview', Icon: Sparkles },
  { id: 'progression', label: 'Timeline', Icon: Milestone },
  { id: 'futures', label: 'Futures', Icon: TrendingUp },
  { id: 'reality', label: 'Observed', Icon: ClipboardCheck },
  { id: 'systemic', label: 'Global risk', Icon: Globe2 },
  { id: 'humantoll', label: 'Human toll', Icon: HeartPulse },
  { id: 'matrix', label: 'Impacts', Icon: LayoutGrid },
  { id: 'symptoms', label: 'Symptoms', Icon: BellRing },
  { id: 'hazards', label: 'Hazards', Icon: Flame },
  { id: 'extreme', label: 'Extremes', Icon: Zap },
  { id: 'migration', label: 'Migration', Icon: Users },
  { id: 'actions', label: 'Actions', Icon: ShieldCheck },
  { id: 'receipts', label: 'Sources', Icon: ReceiptText },
];

const SECTION_LABEL: Record<DossierSection, string> = {
  overview: 'Overview',
  progression: 'Timeline story',
  futures: 'Futures gap & thresholds',
  reality: 'Observed history',
  systemic: 'Global chain risk',
  humantoll: 'Human toll',
  matrix: 'Impact matrix',
  symptoms: 'Global symptoms',
  hazards: 'Hazards & drivers',
  extreme: 'Extreme weather',
  migration: 'Migration',
  actions: 'Actions',
  receipts: 'Sources & limits',
};

export function DossierModal({
  open, report, initialSection, shared, symptomsData, symptomsLoading, symptomFilter, onToggleSymptom, onOpenSymptomsMap,
  onClose, onShare, onOpenMethod, onYearChange, onScenarioChange, onShowExtreme, onOpenClip,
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
  onOpenClip: () => void;
}) {
  const [active, setActive] = useState<DossierSection>(initialSection);
  const scrollRef = useRef<HTMLDivElement>(null);

  const resetScroll = useCallback(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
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
    resetScroll();
  }, [open, initialSection, resetScroll]);

  useEffect(() => {
    if (!open) return;
    resetScroll();
  }, [active, open, resetScroll]);

  if (!open || !report) return null;

  const pick = (sec: DossierSection) => {
    setActive(sec);
    resetScroll();
  };

  return (
    <div className="modal-backdrop dossier-backdrop" onMouseDown={onClose} role="presentation">
      <div className="modal dossier-modal" role="dialog" aria-modal="true" aria-label={`Full dossier for ${report.meta.place}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dossier-head">
          <div className="dossier-head-top">
            <div className="dossier-title">
              <span className="eyebrow">FULL DOSSIER · {report.meta.place.toUpperCase()} · {report.meta.scenarioCode} · {report.meta.year}{report.meta.dataMode === 'observed' ? ' · OBSERVED' : ''} · {SECTION_LABEL[active].toUpperCase()}</span>
              <b>{SECTION_LABEL[active]}</b>
            </div>
            <div className="dossier-head-actions">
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
            section={active}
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
            onOpenClip={onOpenClip}
          />
        </div>
      </div>
    </div>
  );
}
