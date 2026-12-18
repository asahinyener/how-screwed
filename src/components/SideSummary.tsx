import type { ComponentType } from 'react';
import {
  BookOpen, Check, ClipboardCheck, Expand, Film, Flame, Globe2, HeartPulse, Info, MapPin, Milestone, ReceiptText, Share2, ShieldCheck, TriangleAlert, Users, Zap,
} from 'lucide-react';
import type { DossierSection, Report } from '../types';
import { bandPosition, coords, fmt, scoreRounded, tierColor } from '../lib/format';

const EXPLORE: { id: string; label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }>; kind: 'dossier' | 'story' | 'clip' | 'method'; section?: DossierSection; tone?: string }[] = [
  { id: 'progression', label: 'Progression', Icon: Milestone, kind: 'dossier', section: 'progression' },
  { id: 'reality', label: 'Reality check', Icon: ClipboardCheck, kind: 'dossier', section: 'reality' },
  { id: 'systemic', label: 'Systemic', Icon: Globe2, kind: 'dossier', section: 'systemic' },
  { id: 'humantoll', label: 'Human toll', Icon: HeartPulse, kind: 'dossier', section: 'humantoll' },
  { id: 'hazards', label: 'Hazards', Icon: Flame, kind: 'dossier', section: 'hazards' },
  { id: 'extreme', label: 'Extremes', Icon: Zap, kind: 'dossier', section: 'extreme' },
  { id: 'migration', label: 'Migration', Icon: Users, kind: 'dossier', section: 'migration' },
  { id: 'actions', label: 'Actions', Icon: ShieldCheck, kind: 'dossier', section: 'actions' },
  { id: 'receipts', label: 'Receipts', Icon: ReceiptText, kind: 'dossier', section: 'receipts' },
  { id: 'story', label: 'Story', Icon: BookOpen, kind: 'story', tone: 'lime' },
  { id: 'clip', label: 'Clip', Icon: Film, kind: 'clip', tone: 'lime' },
  { id: 'method', label: 'Method', Icon: Info, kind: 'method' },
];

interface Props {
  report: Report;
  shared: boolean;
  updating: boolean;
  onShare: () => void;
  onOpenSection: (section: DossierSection) => void;
  onOpenStory: () => void;
  onOpenClip: () => void;
  onOpenMethod: () => void;
}

export function SideSummary({ report: r, shared, updating, onShare, onOpenSection, onOpenStory, onOpenClip, onOpenMethod }: Props) {
  const cooked = r.cooked;
  const tier = cooked.tier;
  const color = tierColor(tier);
  const mig = r.migration;
  const migBadge = !mig?.covered
    ? 'unrated — rich-country blind spot'
    : !mig.local?.found
    ? 'national picture only'
    : mig.local.dir === 'in'
    ? 'in-migration hotspot'
    : mig.local.dir === 'out'
    ? 'out-migration hotspot'
    : 'low signal';
  const migDirClass = mig?.covered && mig.local?.found ? mig.local.dir : 'na';
  const elev = r.location.elevationM;
  const coast = r.location.coastDistKm;
  const rangeText = r.score.low !== null && r.score.high !== null ? `${scoreRounded(r.score.low)}–${scoreRounded(r.score.high)}` : null;
  const ht = r.humanToll;
  const htCentralM = (ht.selected.central / 1e6).toFixed(1);
  const localToll = ht.local?.available ? ht.local : null;

  return (
    <div className="side-dashboard">
      <div className="updating-bar" data-on={updating ? 'true' : 'false'}>
        Recalculating for {r.meta.year} · {r.meta.scenarioCode}…
      </div>
      <section className="side-hero" aria-label="Place verdict summary">
        <div className="side-hero-top">
          <span className="eyebrow">VERDICT · {r.meta.year} · {r.meta.scenarioCode}</span>
          <div className="side-hero-actions">
            <button className="side-icon-btn" onClick={() => onOpenSection('overview')} title="Open full dossier" aria-label="Open full dossier">
              <Expand size={14} />
            </button>
            <button className={`share-btn ${shared ? 'shared' : ''}`} onClick={onShare} title="Copy a link that opens this place with its progression story">
              {shared ? <Check size={14} /> : <Share2 size={14} />}
              {shared ? 'Link copied' : 'Share'}
            </button>
          </div>
        </div>
        <h1 className="side-place">{r.meta.place}</h1>
        <div className="side-meta">
          <MapPin size={12} />
          <span>
            {r.location.country} · {coords(r.location.lat, r.location.lon)}
            {elev !== null && <> · {fmt(elev, 0)} m</>}
            {coast !== null && coast !== undefined && <> · {coast >= 100 ? 'far inland' : `${fmt(coast, coast < 10 ? 1 : 0)} km to coast`}</>}
          </span>
        </div>

        <div className="side-score-row">
          <div className={`side-score side-score-band ${tier.short.length > 5 ? 'long' : ''}`} style={{ color }}>{tier.short}</div>
          <div className="side-score-info">
            <div className="side-tier" style={{ color }}>{tier.label}</div>
            <div className="side-score-sub">
              Full-picture · worst of local + systemic
              <em>not an average</em>
            </div>
            <div className="side-meter" aria-hidden="true">
              <span className="side-meter-track" />
              <i className="side-meter-marker" style={{ left: `${bandPosition(cooked.level)}%` }} />
            </div>
            <div className="side-meter-labels" aria-hidden="true">
              <span>Low</span><span>Very high</span><span>Extreme</span>
            </div>
          </div>
        </div>

        <div className="side-cooked-breakdown">
          <button onClick={() => onOpenSection('hazards')} title={`Direct local physical hazard (local only) — model range ${rangeText || 'n/a'}`}>
            <span>Local physical</span>
            <b style={{ color: tierColor(cooked.localTier) }}>{scoreRounded(cooked.localScore)}</b>
            <em>{cooked.localLevel} · local only</em>
          </button>
          <button onClick={() => onOpenSection('systemic')} title="Global & systemic chain risk — shared exposure, not a local probability">
            <span>Systemic</span>
            <b style={{ color: tierColor(r.systemic.level) }}>{scoreRounded(cooked.systemicScore)}</b>
            <em>{cooked.systemicLevel} · shared</em>
          </button>
          <button onClick={() => onOpenSection('humantoll')} title="Global heatwave-related deaths, 2090s, selected pathway — heatwave-only; not a local forecast">
            <span>Human toll</span>
            <b style={{ color: tierColor(ht.level) }}>{htCentralM}M</b>
            <em>{ht.level} · deaths/yr</em>
          </button>
        </div>

        <p className="side-verdict" title={cooked.headline}>{cooked.verdictShort}</p>

        <div className="side-pills">
          <button className="pill strong" onClick={() => onOpenSection('overview')} title="Open overview">{r.meta.scenarioCode} · {r.meta.scenarioName}</button>
          {r.extreme && (
            <button className="pill" onClick={() => onOpenSection('extreme')} title="Open extreme weather" style={{ borderColor: 'rgba(244,223,90,.35)' }}>
              Extreme {scoreRounded(r.extreme.index)}/100 · {r.extreme.level}
            </button>
          )}
          <button className={`pill mig-pill dir-${migDirClass}`} onClick={() => onOpenSection('migration')} title="Open migration">Migration: {migBadge}</button>
        </div>
      </section>

      <section className="side-explore" aria-label="Explore details">
        <div className="side-explore-head">
          <span className="eyebrow">EXPLORE THIS PLACE</span>
          <small>every tile opens a full view — no side-panel scrolling</small>
        </div>
        <div className="side-grid">
          {EXPLORE.map((item) => (
            <button
              key={item.id}
              className={`side-tile ${item.tone === 'lime' ? 'tile-accent' : ''}`}
              onClick={() => {
                if (item.kind === 'story') onOpenStory();
                else if (item.kind === 'clip') onOpenClip();
                else if (item.kind === 'method') onOpenMethod();
                else if (item.section) onOpenSection(item.section);
              }}
              title={
                item.kind === 'story' ? 'Open the shareable progression story'
                  : item.kind === 'clip' ? 'Watch the shareable story clip'
                  : item.kind === 'method' ? 'Method, sources and limits'
                  : `Open ${item.label.toLowerCase()} in the full dossier`
              }
            >
              <span className="side-tile-icon"><item.Icon size={17} strokeWidth={2.15} /></span>
              <span className="side-tile-label">{item.label}</span>
            </button>
          ))}
        </div>
        <button
          className="side-toll-banner"
          onClick={() => onOpenSection('humantoll')}
          title={`Global heatwave-related deaths in the 2090s under ${r.meta.scenarioCode}: ~${htCentralM}M/yr central (95% UI ${(ht.selected.low / 1e6).toFixed(1)}–${ht.selected.high ? (ht.selected.high / 1e6).toFixed(1) : '—'}M); heatwave-only, excludes food/water/conflict pathways; band ${ht.level}.${localToll ? ` Local illustrative heat-only lens: ~${localToll.climateOnly.annualDeaths}/yr climate-only, ~${localToll.ageingStress.annualDeaths}/yr HECC RCP8.5 ageing stress test.` : ''}`}
        >
          <HeartPulse size={15} />
          <span className="side-toll-text">
            <small>GLOBAL HUMAN TOLL · {ht.level.toUpperCase()} · {r.meta.scenarioCode}</small>
            <b>
              ~{htCentralM}M heatwave deaths/yr in 2090s
              {localToll ? ` · local heat lens ~${localToll.climateOnly.annualDeaths}/yr` : ' · heatwave-only, central'}
            </b>
          </span>
          <span className="side-toll-go">→</span>
        </button>
        {r.observed?.ok && r.observed.alert && (
          <button
            className={`side-observed-alert ${r.observed.alertLevel === 'warn' ? 'warn' : ''}`}
            onClick={() => onOpenSection('reality')}
            title={r.observed.alert}
          >
            <TriangleAlert size={13} />
            <span>{r.observed.alert}</span>
          </button>
        )}
        <button className="side-dossier-link" onClick={() => onOpenSection('overview')}>
          Open full dossier <span>→</span>
        </button>
      </section>
    </div>
  );
}
