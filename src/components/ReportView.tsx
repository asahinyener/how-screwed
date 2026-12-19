import { useMemo, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, Check, CloudRain, Droplets, HeartPulse, Info, MapPin, Share2, ShieldCheck, Sparkles,
  ThermometerSun, Users, Waves, Wheat, Zap, Circle, Loader2, TriangleAlert,
} from 'lucide-react';
import type { ActionItem, Hazard, Report, ScenarioKey, SymptomsData } from '../types';
import { HazardCard } from './HazardCard';
import { TimelineChart } from './TimelineChart';
import { MigrationView } from './MigrationView';
import { ThresholdTimeline } from './ThresholdTimeline';
import { ExtremeView } from './ExtremeView';
import { RealityCheck } from './RealityCheck';
import { ProgressionView } from './ProgressionView';
import { SystemicView } from './SystemicView';
import { HumanTollView } from './HumanTollView';
import { ImpactMatrixView } from './ImpactMatrixView';
import { SymptomsView } from './SymptomsView';
import {
  bandPosition, coords, fmt, fmtSigned, hazardColor, hazardSortValue, scoreRounded, tierColor, fmtCompact,
} from '../lib/format';

interface Props {
  report: Report;
  shared: boolean;
  symptomsData?: SymptomsData | null;
  symptomsLoading?: boolean;
  symptomFilter?: Record<string, boolean>;
  onToggleSymptom?: (key: string) => void;
  onOpenSymptomsMap?: () => void;
  onShare: () => void;
  onOpenMethod: () => void;
  onYearChange: (y: number) => void;
  onScenarioChange: (s: ScenarioKey) => void;
  onShowExtreme?: () => void;
  onOpenStory?: () => void;
  onOpenClip?: () => void;
}

const ACTION_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  thermometer: ThermometerSun, waves: Waves, droplets: Droplets, users: Users, zap: Zap, shield: ShieldCheck,
  wheat: Wheat, heart: HeartPulse,
};
const ACTION_KIND: Record<string, { label: string; color: string }> = {
  self: { label: 'For you', color: '#d6ff4b' },
  community: { label: 'For your block', color: '#63c7f2' },
  system: { label: 'The big lever', color: '#ff6b45' },
};

function ActionCard({ action }: { action: ActionItem }) {
  const Icon = ACTION_ICONS[action.icon] || Sparkles;
  const kind = ACTION_KIND[action.kind] || ACTION_KIND.self;
  return (
    <article className={`action-card kind-${action.kind}`} style={{ ['--acolor' as string]: kind.color }}>
      <div className="action-top">
        <span className="action-icon">
          <Icon size={18} strokeWidth={2.2} />
        </span>
        <span className="action-kind">{kind.label}</span>
      </div>
      <h4>{action.title}</h4>
      <p>{action.body}</p>
      {action.links && action.links.length > 0 && (
        <div className="action-links">
          {action.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
              {l.label} <ArrowUpRight size={13} />
            </a>
          ))}
        </div>
      )}
    </article>
  );
}

export function ReportView({ report, shared, symptomsData, symptomsLoading, symptomFilter, onToggleSymptom, onOpenSymptomsMap, onShare, onOpenMethod, onYearChange, onScenarioChange, onShowExtreme, onOpenStory, onOpenClip }: Props) {
  const r = report;
  const tier = r.cooked.tier;
  const color = tierColor(tier);
  const cooked = r.cooked;
  const gap = r.gap;
  const ordered = useMemo(() => Object.values(r.hazards).sort((a, b) => hazardSortValue(b) - hazardSortValue(a)), [r.hazards]);

  const extraBits: string[] = [];
  if (gap.extraHd40 >= 3) extraBits.push(`+${fmt(gap.extraHd40, 0)} days above 40°C`);
  if (gap.extraHi39 >= 5) extraBits.push(`+${fmt(gap.extraHi39, 0)} days that feel like 39°C or hotter`);
  if (gap.extraRx5 >= 5) extraBits.push(`+${fmt(gap.extraRx5, 0)} mm in the heaviest 5-day rain`);
  if (gap.extraHd35 >= 5 && extraBits.length === 0) extraBits.push(`+${fmt(gap.extraHd35, 0)} days above 35°C`);
  const gapExtra = extraBits.length ? extraBits.join(' and ') : 'higher hazard scores across the board';

  const elev = r.location.elevationM;
  const coast = r.location.coastDistKm;
  const winLabel = r.meta.windowLabel;
  const isInterpolated = r.meta.interpolated;
  const mig = r.migration;
  const migBadge = !mig?.covered
    ? 'data gap for rich countries'
    : !mig.local?.found
    ? 'national picture only'
    : mig.local.dir === 'in'
    ? 'in-migration hotspot'
    : mig.local.dir === 'out'
    ? 'out-migration hotspot'
    : 'low migration signal';
  const migDirClass = mig?.covered && mig.local?.found ? mig.local.dir : 'na';

  return (
    <div className="report">
      {/* ---------------- HERO / VERDICT ---------------- */}
      <section className="hero" id="sec-overview">
        <div className="hero-top">
          <div className="eyebrow">
            VERDICT · {r.meta.year} · {r.meta.scenarioCode}
          </div>
          <button className={`share-btn ${shared ? 'shared' : ''}`} onClick={onShare} title="Copy a link that opens this place with its progression story">
            {shared ? <Check size={14} /> : <Share2 size={14} />}
            {shared ? 'Link copied' : 'Share'}
          </button>
        </div>
        <h1 className="place-name">{r.meta.place}</h1>
        <div className="place-meta">
          <MapPin size={13} />
          <span>
            {r.location.country}
            <i>·</i>
            {coords(r.location.lat, r.location.lon)}
            <i>·</i>
            {elev === null ? 'elevation n/a' : `${fmt(elev, 0)} m elev.`}
            {coast !== null && coast !== undefined && (
              <>
                <i>·</i>
                {coast >= 100 ? 'far inland' : `${fmt(coast, coast < 10 ? 1 : 0)} km to coast`}
              </>
            )}
          </span>
        </div>

        <div className="score-block">
          <div className={`score-big score-band ${tier.short.length > 5 ? 'long' : ''}`} style={{ color }}>
            {tier.short}
          </div>
          <div className="score-right">
            <div className="tier-label" style={{ color }}>
              {tier.label}
            </div>
            <div className="score-sub">
              Overall risk = worse of local hazard and global chain risk <span>· never an average</span>
            </div>
            <div className="score-meter" aria-hidden="true">
              <span className="score-meter-marker" style={{ left: `${bandPosition(cooked.level)}%` }} />
            </div>
            <div className="score-meter-labels" aria-hidden="true">
              <span>Low</span>
              <span>Very high</span>
              <span>Extreme</span>
            </div>
          </div>
        </div>

        <div className="hero-cooked-breakdown">
          <div>
            <span>Local hazard · local only</span>
            <b style={{ color: tierColor(cooked.localTier) }}>{scoreRounded(cooked.localScore)}<small>/100</small></b>
            <em>{cooked.localLevel} · what happens in {r.meta.place}'s own climate{r.score.low !== null && r.score.high !== null ? ` · model spread ${scoreRounded(r.score.low)}–${scoreRounded(r.score.high)}` : ''}</em>
          </div>
          <div>
            <span>Global chain risk · shared</span>
            <b style={{ color: tierColor(cooked.systemicLevel) }}>{scoreRounded(cooked.systemicScore)}<small>/100</small></b>
            <em>{cooked.systemicLevel} · worldwide exposure — food, trade, tipping points; not a local probability</em>
          </div>
          <div>
            <span>Worldwide heat deaths · 2090s</span>
            <b style={{ color: tierColor(r.humanToll.level) }}>{(r.humanToll.selected.central / 1e6).toFixed(1)}M<small>/yr</small></b>
            <em>{r.humanToll.level} · global heatwave-only total, not {r.meta.place} · 95% range {(r.humanToll.selected.low / 1e6).toFixed(1)}–{(r.humanToll.selected.high / 1e6).toFixed(1)}M</em>
          </div>
        </div>

        <p className="verdict-line">{cooked.verdictShort}</p>
        <p className="one-breath">{cooked.headline}</p>
        <div className="hero-pills">
          <span className="pill strong">{r.meta.scenarioCode} · {r.meta.scenarioName}</span>
          <span className="pill">{isInterpolated ? `≈ 20-yr ${winLabel}` : `${winLabel} 20-yr average`}</span>
          <span className="pill">Local hazard {scoreRounded(cooked.localScore)}/100 · local only</span>
          <span className="pill">Global chain risk {scoreRounded(cooked.systemicScore)}/100 · {cooked.systemicLevel}</span>
          {r.extreme && (
            <span className="pill" style={{ borderColor: 'rgba(244,223,90,.35)' }}>
              Local extremes {scoreRounded(r.extreme.index)}/100 · {r.extreme.level}
            </span>
          )}
          <span className={`pill mig-pill dir-${migDirClass}`}>Migration: {migBadge}</span>
        </div>
      </section>

      {/* ---------------- PLACE PROGRESSION ---------------- */}
      {r.progression && (
        <ProgressionView
          progression={r.progression}
          selectedYear={r.meta.year}
          shared={shared}
          onYearChange={onYearChange}
          onShare={onShare}
          onOpenStory={onOpenStory || (() => {})}
          onOpenClip={onOpenClip}
        />
      )}

      {/* ---------------- REALITY CHECK ---------------- */}
      <RealityCheck report={r} />

      {/* ---------------- GLOBAL & SYSTEMIC CHAIN RISK ---------------- */}
      {r.systemic && <SystemicView systemic={r.systemic} />}

      {/* ---------------- HUMAN LIVES IMPACTED ---------------- */}
      {r.humanToll && <HumanTollView humanToll={r.humanToll} place={r.meta.place} onScenarioChange={onScenarioChange} />}

      {/* ---------------- COUNTRY × AXIS IMPACT MATRIX ---------------- */}
      {r.axisMatrix && <ImpactMatrixView matrix={r.axisMatrix} />}

      {/* ---------------- GLOBAL SYMPTOMS & TIMELINE ---------------- */}
      <SymptomsView
        data={symptomsData || null}
        loading={symptomsLoading}
        year={r.meta.year}
        filter={symptomFilter || {}}
        onToggleSymptom={onToggleSymptom || (() => {})}
        onYearChange={onYearChange}
        onShowOnMap={onOpenSymptomsMap || (() => {})}
        scenarioCode={r.meta.scenarioCode}
      />

      {/* ---------------- GAP BETWEEN FUTURES ---------------- */}
      <section className="gap-card" id="sec-gap">
        <div className="eyebrow">THE GAP BETWEEN FUTURES · LOCAL PHYSICAL HAZARD · {gap.year ?? 2100}</div>
        <h3 className="gap-title">The gap is the point.</h3>
        <div className="gap-bars">
          <div className="gap-col">
            <div className="gap-col-head">
              <span>Rapid cuts</span>
              <small>SSP1-2.6</small>
            </div>
            <div className="gap-col-score" style={{ color: tierColor(gap.lowTier) }}>{scoreRounded(gap.lowScore)}</div>
            <div className="gap-col-track">
              <span style={{ width: `${Math.max(3, gap.lowScore)}%`, background: tierColor(gap.lowTier) }} />
            </div>
          </div>
          <div className="gap-delta">
            <span className="gap-delta-num">{fmtSigned(gap.scoreGap, 1)}</span>
            <span className="gap-delta-label">points</span>
          </div>
          <div className="gap-col right">
            <div className="gap-col-head">
              <span>Very high emissions</span>
              <small>SSP5-8.5</small>
            </div>
            <div className="gap-col-score" style={{ color: tierColor(gap.highTier) }}>{scoreRounded(gap.highScore)}</div>
            <div className="gap-col-track">
              <span style={{ width: `${Math.max(3, gap.highScore)}%`, background: tierColor(gap.highTier) }} />
            </div>
          </div>
        </div>
        <p className="gap-copy">
          At this location, the local hazard score is <b>{fmt(gap.scoreGap, 1)} points higher</b> under very high emissions than under rapid cuts in 2100 — including <b>{gapExtra}</b> every year. Local scores do not move in a straight line: water-stress data stop in 2080 and can make a middle pathway score slightly below a lower one. The bigger difference is global. The shared worldwide chain-risk score in 2100 runs{' '}
          {(['ssp126', 'ssp245', 'ssp370', 'ssp585'] as const).map((k, i) => (
            <span key={k}>
              {i > 0 && ' → '}<b>{r.systemic.pathwayLevels?.[k]?.scenarioCode || k}: {r.systemic.pathwayLevels?.[k]?.level} ({scoreRounded(r.systemic.pathwayLevels?.[k]?.score)}/100)</b>
            </span>
          ))}
          . The worldwide heat-death band rises from {r.humanToll.projections.ssp126.band} (SSP1-2.6) to {r.humanToll.projections.ssp585.band} (SSP5-8.5). The difference is policy, not luck.
        </p>
        <div className="future-switch">
          <span className="future-switch-label">Switch pathway for {r.meta.year} — local hazard score (0–100):</span>
          <div className="future-buttons">
            {r.scenarios.map((s) => (
              <button
                key={s.key}
                className={`future-btn ${s.selected ? 'active' : ''}`}
                style={{ ['--fcolor' as string]: tierColor(s.tier) }}
                onClick={() => onScenarioChange(s.key)}
                title={s.blurb}
              >
                <span>{s.code}</span>
                <b>{scoreRounded(s.score)}<small>/100</small></b>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- TIMELINE ---------------- */}
      <section className="block chart-block" id="sec-timeline">
        <TimelineChart timeline={r.timeline} scenario={r.meta.scenario} color={color} year={r.meta.year} onYearChange={onYearChange} />
      </section>

      {/* ---------------- THRESHOLD TIMELINE ---------------- */}
      {r.thresholds && <ThresholdTimeline thresholds={r.thresholds} year={r.meta.year} />}

      {/* ---------------- SCORE ANATOMY ---------------- */}
      <section className="block anatomy" id="sec-anatomy">
        <div className="eyebrow">HOW THE LOCAL INDEX IS BUILT</div>
        <h3 className="section-title">Direct local physical hazard — a weighted blend with a worst-hazard penalty</h3>
        <p className="section-desc">{r.score.formulaNote} This 0–100 number is <b>local only</b>: it excludes global systemic chain risk and human toll, which are shown separately above.</p>
        <div className="breakdown-list">
          {r.score.breakdown.map((b) => (
            <div className="bd-row" key={b.key}>
              <div className="bd-head">
                <span className="bd-label">
                  {b.label}
                  {b.isWorst && <em>worst hazard · gets the 35% penalty</em>}
                </span>
                <span className="bd-nums">
                  <b>{scoreRounded(b.score)}</b>
                  <small>{b.weightPct}% weight</small>
                </span>
              </div>
              <div className="bd-track">
                <span style={{ width: `${Math.max(2, Math.min(100, b.score))}%`, background: hazardColor(b.key) }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- EXTREME WEATHER INDEX ---------------- */}
      {r.extreme && <ExtremeView extreme={r.extreme} onShowOnMap={onShowExtreme} />}

      {/* ---------------- HAZARDS ---------------- */}
      <section className="block hazards" id="sec-hazards">
        <div className="eyebrow">WHAT ACTUALLY HAPPENS HERE</div>
        <h3 className="section-title">Five ways this place gets tested</h3>
        <p className="section-desc">
          Ordered by severity at this point. Scores run 0–100; the small range bar shows the 10th–90th percentile spread across CMIP6 models where available.
        </p>
        <div className="hazard-list">
          {ordered.map((h: Hazard, i: number) => (
            <HazardCard key={h.key} hazard={h} rank={i + 1} />
          ))}
        </div>
      </section>

      {/* ---------------- CLIMATE MIGRATION ---------------- */}
      {r.migration && (
        <MigrationView
          migration={r.migration}
          scenario={r.meta.scenario}
          onScenarioChange={onScenarioChange}
          onOpenMethod={onOpenMethod}
        />
      )}

      {/* ---------------- ACTIONS ---------------- */}
      <section className="block actions-section" id="sec-actions">
        <div className="eyebrow">OKAY. NOW WHAT?</div>
        <h3 className="section-title">Fear is only useful if it points somewhere.</h3>
        <p className="section-desc">
          Nothing here says you are doomed. These are things that measurably change the outcome — for you, your block, and the trajectory itself.
        </p>
        <div className="action-list">
          {r.actions.map((a) => (
            <ActionCard key={a.id} action={a} />
          ))}
        </div>
      </section>

      {/* ---------------- RECEIPTS ---------------- */}
      <section className="block receipts" id="sec-receipts">
        <div className="eyebrow">RECEIPTS &amp; RESEARCH TRAIL</div>
        <h3 className="section-title">Show your work. Here&apos;s ours.</h3>
        <p className="section-desc">
          Every number above traces to one of these sources. Where a lookup failed, we say so and leave it out of the score instead of guessing.
        </p>
        <div className="receipt-list">
          {r.receipts.map((rec) => (
            <div className={`receipt ${rec.status}`} key={rec.name}>
              <div className="receipt-head">
                <span className="receipt-dot" />
                <div>
                  <b>{rec.name}</b>
                  <small>{rec.org}</small>
                </div>
                <a href={rec.url} target="_blank" rel="noreferrer" className="receipt-link" aria-label={`Open ${rec.name}`}>
                  <ArrowUpRight size={15} />
                </a>
              </div>
              <p>{rec.detail}</p>
              {rec.status === 'warn' && (
                <span className="receipt-warn">
                  {rec.name.includes('Climate migration')
                    ? 'Coverage gap for internal migration — outside the 112-country Groundswell model; cross-border corridor proxy shown instead (upper-bound, not a forecast)'
                    : 'Lookup unavailable at query time — included without a local estimate'}
                </span>
              )}
            </div>
          ))}
        </div>

        <details className="trail">
          <summary>
            <span>Live research trail · {r.workflow.length} steps</span>
            <span className="trail-sub">timings &amp; lookup logs</span>
          </summary>
          <ol className="trail-list">
            {r.workflow.map((s, i) => (
              <li key={s.id + i} className={s.status}>
                <span className="trail-icon">
                  {s.status === 'done' ? <Check size={13} /> : s.status === 'warn' ? <TriangleAlert size={13} /> : s.status === 'running' ? <Loader2 size={13} className="spin" /> : <Circle size={8} fill="currentColor" />}
                </span>
                <div>
                  <b>{s.title}</b>
                  <p>{s.detail}</p>
                </div>
                <small>{s.cached ? 'cached' : s.ms !== undefined ? `${s.ms} ms` : ''}</small>
              </li>
            ))}
          </ol>
        </details>

        <div className="limits-box">
          <div className="limits-icon">
            <Info size={17} />
          </div>
          <div>
            <h4>What this score can&apos;t see</h4>
            <p>
              Dikes, drains, building quality, micro-topography, income, insurance, governance and adaptation are invisible here. A rich city and a poor city with the same hazard face very different outcomes. Projections are scenarios, not forecasts for a single year, and the global grid is coarse (~25–50 km). Use this as a screening alarm, not a property-level verdict.
            </p>
            <button className="text-link" onClick={onOpenMethod}>
              Read the full method &amp; limits <ArrowRight size={13} />
            </button>
          </div>
        </div>

        <div className="colophon">
          Data: World Bank CCKP / NASA NEX-GDDP-CMIP6 · CHAZ tropical cyclones via CCKP · IPCC AR6 WGI · WRI Aqueduct 4.0 · GloFAS v4 & Open-Meteo Historical Weather API · World Bank Groundswell · UN DESA International Migrant Stock 2024 · Natural Earth. Built for education and organising. Not insurance, medical, property or evacuation advice.
        </div>
      </section>
    </div>
  );
}
