import type { ComponentType } from 'react';
import {
  BookOpen, BellRing, Check, ClipboardCheck, Expand, Film, Flame, Globe2, HeartPulse, Info, LayoutGrid, ListChecks, MapPin, Milestone, ReceiptText, Share2, ShieldCheck, TriangleAlert, Users, Zap,
} from 'lucide-react';
import type { DossierSection, Report } from '../types';
import { bandPosition, coords, fmt, scoreRounded, tierColor } from '../lib/format';

const EXPLORE: { id: string; label: string; title: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }>; kind: 'dossier' | 'story' | 'clip' | 'method'; section?: DossierSection; tone?: string }[] = [
  { id: 'progression', label: 'Timeline', title: 'How this place changes from 2025 to 2100', Icon: Milestone, kind: 'dossier', section: 'progression' },
  { id: 'reality', label: 'Observed', title: 'Observed heat compared with the projection', Icon: ClipboardCheck, kind: 'dossier', section: 'reality' },
  { id: 'systemic', label: 'Global risk', title: 'Global chain risk — food, trade, tipping points, ecosystems (shared worldwide)', Icon: Globe2, kind: 'dossier', section: 'systemic' },
  { id: 'humantoll', label: 'Human toll', title: 'Worldwide heat deaths and the local estimate', Icon: HeartPulse, kind: 'dossier', section: 'humantoll' },
  { id: 'matrix', label: 'Impacts', title: 'Country × axis impact matrix — ten axis agents (heat, food, water, infrastructure, trade, conflict, migration, ecosystems, tipping, adaptation)', Icon: LayoutGrid, kind: 'dossier', section: 'matrix' },
  { id: 'symptoms', label: 'Symptoms', title: 'Global symptom checklist & timeline — damage thresholds popping up on the world map', Icon: ListChecks, kind: 'dossier', section: 'symptoms' },
  { id: 'hazards', label: 'Hazards', title: 'Local heat, drying, rain, water and coast — local only', Icon: Flame, kind: 'dossier', section: 'hazards' },
  { id: 'extreme', label: 'Extremes', title: 'Local extreme weather index and tipping-point watch', Icon: Zap, kind: 'dossier', section: 'extreme' },
  { id: 'migration', label: 'Migration', title: 'Climate migration and the corridor ceiling', Icon: Users, kind: 'dossier', section: 'migration' },
  { id: 'actions', label: 'Actions', title: 'What can be done — for you, your community and emissions', Icon: ShieldCheck, kind: 'dossier', section: 'actions' },
  { id: 'receipts', label: 'Sources', title: 'Sources, data trail and limits', Icon: ReceiptText, kind: 'dossier', section: 'receipts' },
  { id: 'story', label: 'Story', title: 'Open the shareable progression story', Icon: BookOpen, kind: 'story', tone: 'lime' },
  { id: 'clip', label: 'Clip', title: 'Watch the 34-second animated story clip', Icon: Film, kind: 'clip', tone: 'lime' },
  { id: 'method', label: 'Method', title: 'How the numbers are made, and what they cannot see', Icon: Info, kind: 'method' },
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

const fmtMillions = (n: number) => `${(n / 1e6).toFixed(1)} million`;
const fmtCount = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'));

export function SideSummary({ report: r, shared, updating, onShare, onOpenSection, onOpenStory, onOpenClip, onOpenMethod }: Props) {
  const cooked = r.cooked;
  const tier = cooked.tier;
  const color = tierColor(tier);
  const elev = r.location.elevationM;
  const coast = r.location.coastDistKm;
  const rangeText = r.score.low !== null && r.score.high !== null ? `${scoreRounded(r.score.low)}–${scoreRounded(r.score.high)}` : null;
  const ht = r.humanToll;
  const htM = fmtMillions(ht.selected.central);
  const localToll = ht.local?.available ? ht.local : null;
  const local = localToll;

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
              <Expand size={15} />
            </button>
            <button className={`share-btn ${shared ? 'shared' : ''}`} onClick={onShare} title="Copy a link that opens this place with its full story">
              {shared ? <Check size={14} /> : <Share2 size={14} />}
              {shared ? 'Link copied' : 'Share'}
            </button>
          </div>
        </div>
        <h1 className="side-place">{r.meta.place}</h1>
        <div className="side-meta">
          <MapPin size={13} />
          <span>
            {r.location.country} · {coords(r.location.lat, r.location.lon)}
            {elev !== null && <> · {fmt(elev, 0)} m high</>}
            {coast !== null && coast !== undefined && <> · {coast >= 100 ? 'far inland' : `${fmt(coast, coast < 10 ? 1 : 0)} km from coast`}</>}
          </span>
        </div>

        <div className="side-score-row">
          <div className={`side-score side-score-band ${tier.short.length > 5 ? 'long' : ''}`} style={{ color }}>{tier.short}</div>
          <div className="side-score-info">
            <div className="side-tier" style={{ color }}>Overall risk: {tier.short}</div>
            <div className="side-score-sub">
              Worse of local hazard and global chain risk — never an average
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

        <div className="side-cooked-breakdown" role="group" aria-label="Three key numbers with their scope">
          <button onClick={() => onOpenSection('hazards')} title={`Local hazard in ${r.meta.place}'s own climate — local only. Model spread ${rangeText || 'n/a'}; 0–100.`}>
            <span className="scb-label">Local hazard · local only</span>
            <span className="scb-value"><b style={{ color: tierColor(cooked.localTier) }}>{scoreRounded(cooked.localScore)}<small>/100</small></b><i style={{ color: tierColor(cooked.localTier), borderColor: `${tierColor(cooked.localTier)}55` }}>{cooked.localLevel}</i></span>
            <em>{r.meta.place.split(' ')[0]}'s own climate only</em>
          </button>
          <button onClick={() => onOpenSection('systemic')} title="Global chain risk — shared worldwide exposure, not a local probability">
            <span className="scb-label">Global chain risk · shared</span>
            <span className="scb-value"><b style={{ color: tierColor(cooked.systemicLevel) }}>{scoreRounded(cooked.systemicScore)}<small>/100</small></b><i style={{ color: tierColor(cooked.systemicLevel), borderColor: `${tierColor(cooked.systemicLevel)}55` }}>{cooked.systemicLevel}</i></span>
            <em>Worldwide exposure — food, trade, tipping points</em>
          </button>
          <button onClick={() => onOpenSection('humantoll')} title={`Worldwide heatwave-related deaths per year in the 2090s — a global total, not ${r.meta.place}'s toll`}>
            <span className="scb-label">Worldwide heat deaths · 2090s</span>
            <span className="scb-value"><b style={{ color: tierColor(ht.level) }}>{(ht.selected.central / 1e6).toFixed(1)}M<small>/yr</small></b><i style={{ color: tierColor(ht.level), borderColor: `${tierColor(ht.level)}55` }}>{ht.level}</i></span>
            <em>Worldwide total — not {r.meta.place.split(' ')[0]}</em>
          </button>
        </div>

        <p className="side-verdict" title={cooked.headline}>{cooked.verdictShort}</p>

      </section>

      <section className="side-explore" aria-label="Explore details">
        <div className="side-explore-head">
          <span className="eyebrow">EXPLORE — EVERY TILE OPENS A FULL PAGE</span>
          <small>no side-panel scrolling</small>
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
              title={item.title}
            >
              <span className="side-tile-icon"><item.Icon size={18} strokeWidth={2.15} /></span>
              <span className="side-tile-label">{item.label}</span>
            </button>
          ))}
        </div>

        <button
          className="side-toll-banner"
          onClick={() => onOpenSection('humantoll')}
          title={local
            ? `Local heat-health estimate for ${r.meta.place} (illustrative, not a forecast): ~${fmtCount(local.climateOnly.annualDeaths)}/yr heat-only at ~${local.warmingC.toFixed(1)}°C with today's population (climate-only, no adaptation); ~${fmtCount(local.ageingStress.annualDeaths)}/yr${local.ageingStress.rangeLow !== null && local.ageingStress.rangeHigh !== null ? ` (range ${fmtCount(local.ageingStress.rangeLow)}–${fmtCount(local.ageingStress.rangeHigh)})` : ''} in the HECC 2023 RCP8.5 (~4.3°C) ageing-population stress test. The worldwide heat-death number above is a global heatwave-only total, not ${r.meta.place}'s toll.`
            : `No local death estimate is invented for ${r.meta.place}: local heat-health projections are not available for this place. The ~${htM} a year figure above is a worldwide heatwave-only total.`}
        >
          <HeartPulse size={16} />
          <span className="side-toll-text">
            {local ? (
              <>
                <small>{r.meta.place.toUpperCase()} HEAT DEATHS · ILLUSTRATIVE LOCAL ESTIMATE</small>
                <b>~{fmtCount(local.climateOnly.annualDeaths)} a year heat-only at {local.warmingC.toFixed(1)}°C <i>(today's population, no adaptation)</i></b>
                <em>~{fmtCount(local.ageingStress.annualDeaths)} a year{local.ageingStress.rangeLow !== null && local.ageingStress.rangeHigh !== null ? ` (range ${fmtCount(local.ageingStress.rangeLow)}–${fmtCount(local.ageingStress.rangeHigh)})` : ''} if the population ages — high-warming stress test (RCP8.5), not a forecast</em>
              </>
            ) : (
              <>
                <small>NO LOCAL DEATH ESTIMATE FOR {r.meta.place.toUpperCase()}</small>
                <b>Local heat-health projections are not available for this place</b>
                <em>We do not invent a local toll — the worldwide numbers above are global totals, not {r.meta.place}'s deaths</em>
              </>
            )}
          </span>
          <span className="side-toll-go">→</span>
        </button>

        {r.observed?.ok && r.observed.alert && (
          <button
            className={`side-observed-alert ${r.observed.alertLevel === 'warn' ? 'warn' : ''}`}
            onClick={() => onOpenSection('reality')}
            title={r.observed.alert}
          >
            <TriangleAlert size={14} />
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
