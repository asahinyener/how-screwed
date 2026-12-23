import { useMemo, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, Check, CloudRain, Droplets, HeartPulse, Info, MapPin, Share2, ShieldCheck, Sparkles,
  ThermometerSun, Users, Waves, Wheat, Zap, Circle, Loader2, TriangleAlert,
} from 'lucide-react';
import type { ActionItem, DossierSection, Hazard, Report, ScenarioKey, SymptomsData } from '../types';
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
  coords, fmt, fmtSigned, hazardSortValue, scoreRounded, tierColor,
} from '../lib/format';
import {
  breakdownPhysical, extremePhysicalLine, extremeShort, gapPhysical, localDriversLong, localDriversShort,
  migrationPill, physicalVerdict, sanitizeScoreCopy, scenarioPhysicalShort, systemicPhysicalDriver, tierBandForScore,
} from '../lib/physical';

interface Props {
  report: Report;
  section?: DossierSection | 'all';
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
      <h4>{sanitizeScoreCopy(action.title)}</h4>
      <p>{sanitizeScoreCopy(action.body)}</p>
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

export function ReportView({ report, section = 'all', shared, symptomsData, symptomsLoading, symptomFilter, onToggleSymptom, onOpenSymptomsMap, onShare, onOpenMethod, onYearChange, onScenarioChange, onShowExtreme, onOpenStory, onOpenClip }: Props) {
  const r = report;
  const view = section || 'all';
  const show = (s: DossierSection) => view === 'all' || view === s;
  const tier = r.cooked.tier;
  const color = tierColor(tier);
  const cooked = r.cooked;
  const gap = r.gap;
  const ordered = useMemo(() => Object.values(r.hazards).sort((a, b) => hazardSortValue(b) - hazardSortValue(a)), [r.hazards]);

  const gp = gapPhysical(r);
  const pv = physicalVerdict(r);
  const sysDriver = systemicPhysicalDriver(r);
  const gapExtra = gp.extras
    .filter((x) => !/^[+−]?0(\.0+)?\b/.test(x.value))
    .map((x) => `${x.label.charAt(0).toLowerCase()}${x.label.slice(1)} ${x.value}`)
    .join(', ') || 'little change in heat or rainfall extremes';

  const elev = r.location.elevationM;
  const coast = r.location.coastDistKm;
  const winLabel = r.meta.windowLabel;
  const isInterpolated = r.meta.interpolated;
  const observedMode = r.meta.dataMode === 'observed';
  const observedUnavailable = r.meta.dataMode === 'observed-unavailable';
  const historyEnd = r.meta.historyEndYear ?? 2026;
  const mig = r.migration;
  const migPill = migrationPill(r);
  const migDirClass = mig?.covered && mig.local?.found ? mig.local.dir : 'na';

  return (
    <div className="report">
      {/* ---------------- HERO / VERDICT ---------------- */}
      {show('overview') && (
      <section className="hero" id="sec-overview">
        <div className="hero-top">
          <div className="eyebrow">
            {observedMode
              ? `OBSERVED HISTORY · ${r.meta.year} · ${r.meta.scenarioCode} COMPARISON`
              : observedUnavailable
              ? `OBSERVED YEAR ${r.meta.year} · DATA UNAVAILABLE · ${r.meta.scenarioCode} CONTEXT`
              : `VERDICT · ${r.meta.year} · ${r.meta.scenarioCode}`}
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

        {observedMode && (
          <div className="observed-hero-banner" role="note">
            <span className="ohb-badge">OBSERVED {r.meta.year}</span>
            <div>
              <b>Actual reanalysis record — not a forecast.</b>{' '}
              <span>
                Heat and rain-extreme stats in the Reality check and Hazards are observed at this point for {r.meta.year}. The observed local screen uses those two pillars only; SPEI-12 drying, basin water stress and coastal exposure are not single-year observations and are excluded, not scored as zero. Long-run sections below (progression, systemic chain risk, human toll, impacts, global symptoms, 2100 gap, extremes, migration, thresholds) are scenario projection context for comparison.
              </span>
            </div>
          </div>
        )}
        {observedUnavailable && (
          <div className="observed-hero-banner unavailable" role="note">
            <span className="ohb-badge">OBSERVED HISTORY UNAVAILABLE</span>
            <div>
              <b>{r.meta.year} is an observed-history year, but the Open-Meteo archive lookup failed or returned no 2020–{historyEnd} daily data.</b>{' '}
              <span>The full projection index is shown for context, not as an observed value. Reload later to retry the historical record.</span>
            </div>
          </div>
        )}

        <div className="score-block">
          <div className={`score-big score-band ${tier.short.length > 5 ? 'long' : ''}`} style={{ color }}>
            {tier.short}
          </div>
          <div className="score-right">
            <div className="tier-label" style={{ color }}>
              {tier.label}
            </div>
            <div className="score-sub">
              {observedMode ? (
                <>Observed local screen = heat + rain extremes only <span>· SPEI-12, basin water stress &amp; coast not observed</span></>
              ) : (
                <>Overall risk = worse of local hazard and global chain risk <span>· never an average</span></>
              )}
            </div>
            <div className="score-meter" aria-hidden="true">
              <span className="score-meter-marker" style={{ left: `${Math.max(0, Math.min(100, Math.max(Number(cooked.localScore) || 0, Number(cooked.systemicScore) || 0)))}%` }} />
            </div>
            <div className="score-meter-labels" aria-hidden="true">
              <span>Low</span>
              <span>Moderate</span>
              <span>High</span>
              <span>Very high</span>
              <span>Extreme</span>
            </div>
          </div>
        </div>

        <div className="hero-cooked-breakdown">
          <div>
            <span>{observedMode ? `Observed local screen · ${r.meta.year}` : 'Local hazard · local only'}</span>
            <b style={{ color: tierColor(cooked.localTier) }}>{cooked.localLevel} band</b>
            <em>{observedMode
              ? `observed heat + rain extremes only (partial; dry/water/coastal excluded)${pv.localDriversShort ? ` · ${pv.localDriversShort}` : ''}`
              : `${pv.localDriversLong}`}</em>
          </div>
          <div>
            <span>Global chain risk · shared</span>
            <b style={{ color: tierColor(cooked.systemicLevel) }}>{cooked.systemicLevel} band</b>
            <em>{observedMode ? `projection context, not observed in this year${sysDriver.short ? ` · ${sysDriver.short}` : ''}` : `${sysDriver.long}`}</em>
          </div>
          <div>
            <span>Worldwide heat deaths · 2090s</span>
            <b style={{ color: tierColor(r.humanToll.level) }}>{(r.humanToll.selected.central / 1e6).toFixed(1)}M<small> deaths/yr</small></b>
            <em>{r.humanToll.level} global band · heatwave-only projection{observedMode ? ', not an observed count' : `, not ${r.meta.place}`} · 95% range {(r.humanToll.selected.low / 1e6).toFixed(1)}–{(r.humanToll.selected.high / 1e6).toFixed(1)}M deaths/yr</em>
          </div>
        </div>

        <p className="verdict-line">{pv.short}</p>
        <p className="one-breath">{sanitizeScoreCopy(pv.oneBreath)}</p>
        <div className="hero-pills">
          {observedMode && <span className="pill strong" style={{ borderColor: 'rgba(214,255,75,.55)', color: '#d6ff4b' }}>OBSERVED {r.meta.year} · actuals, not forecast</span>}
          <span className="pill strong">{r.meta.scenarioCode} · {r.meta.scenarioName}{observedMode ? ' comparison' : ''}</span>
          <span className="pill">{isInterpolated ? `≈ 20-yr ${winLabel}` : `${winLabel}`}</span>
          <span className="pill">{observedMode ? 'Observed local screen' : 'Local hazard'}: {cooked.localLevel} band{observedMode ? ' · heat + rain only' : ` · ${localDriversShort(r)}`}</span>
          <span className="pill">Global chain risk: {cooked.systemicLevel} band · {sysDriver.short}{observedMode ? ' (projection context)' : ''}</span>
          {r.extreme && (
            <span className="pill" style={{ borderColor: 'rgba(244,223,90,.35)' }}>
              {observedMode ? 'Extreme weather (projection): ' : 'Extreme weather: '}{r.extreme.level} band · {extremeShort(r.extreme)}
            </span>
          )}
          <span className={`pill mig-pill dir-${migDirClass}`}>{migPill}{observedMode ? ' · projection context' : ''}</span>
        </div>
      </section>
      )}

      {/* ---------------- PLACE PROGRESSION ---------------- */}
      {show('progression') && r.progression && (
        <ProgressionView
          progression={r.progression}
          report={r}
          selectedYear={r.meta.year}
          shared={shared}
          onYearChange={onYearChange}
          onShare={onShare}
          onOpenStory={onOpenStory || (() => {})}
          onOpenClip={onOpenClip}
        />
      )}

      {/* ---------------- REALITY CHECK ---------------- */}
      {show('reality') && (
        <>
          <RealityCheck report={r} />
          {observedMode && (
            <div className="projection-divider" role="note">
              <span>SCENARIO PROJECTION CONTEXT · NOT OBSERVED HISTORY</span>
              <p>
                The sections below are forward-looking CMIP6 / global-evidence projections used for comparison with the {r.meta.year} observed record. They are not measurements from {r.meta.year}: global chain risk, human toll (2090s), the country impact matrix, global symptom thresholds (2025–2100), the 2100 pathway gap, the Extreme Weather Index, migration (2030–2050), threshold crossings and the 2025–2100 progression all describe scenario futures.
              </p>
            </div>
          )}
        </>
      )}

      {/* ---------------- GLOBAL & SYSTEMIC CHAIN RISK ---------------- */}
      {show('systemic') && r.systemic && <SystemicView systemic={r.systemic} />}

      {/* ---------------- HUMAN LIVES IMPACTED ---------------- */}
      {show('humantoll') && r.humanToll && <HumanTollView humanToll={r.humanToll} place={r.meta.place} onScenarioChange={onScenarioChange} />}

      {/* ---------------- COUNTRY × AXIS IMPACT MATRIX ---------------- */}
      {show('matrix') && r.axisMatrix && <ImpactMatrixView matrix={r.axisMatrix} />}

      {/* ---------------- GLOBAL SYMPTOMS & TIMELINE ---------------- */}
      {show('symptoms') && (
        <SymptomsView
          data={symptomsData || null}
          loading={symptomsLoading}
          year={r.meta.year}
          filter={symptomFilter || {}}
          onToggleSymptom={onToggleSymptom || (() => {})}
          onYearChange={onYearChange}
          onShowOnMap={onOpenSymptomsMap || (() => {})}
          scenarioCode={r.meta.scenarioCode}
          historyEndYear={historyEnd}
        />
      )}

      {/* ---------------- FUTURES: GAP + TIMELINE + THRESHOLDS ---------------- */}
      {show('futures') && (
        <>
      <section className="gap-card" id="sec-gap">
        <div className="eyebrow">THE GAP BETWEEN FUTURES · LOCAL PHYSICAL HAZARD · {gap.year ?? 2100}</div>
        <h3 className="gap-title">The gap is the point.</h3>
        <div className="gap-bars">
          <div className="gap-col">
            <div className="gap-col-head">
              <span>Rapid cuts</span>
              <small>SSP1-2.6 · 2100 band</small>
            </div>
            <div className="gap-col-band" style={{ color: tierColor(gap.lowTier) }}>{gap.lowTier.short}</div>
          </div>
          <div className="gap-delta">
            <span className="gap-delta-num">{gp.value}</span>
            <span className="gap-delta-label">{gp.unit}</span>
          </div>
          <div className="gap-col right">
            <div className="gap-col-head">
              <span>Very high emissions</span>
              <small>SSP5-8.5 · 2100 band</small>
            </div>
            <div className="gap-col-band" style={{ color: tierColor(gap.highTier) }}>{gap.highTier.short}</div>
          </div>
        </div>
        <div className="gap-physicals" aria-label="Physical difference between very high emissions and rapid cuts in 2100">
          {gp.extras.map((x) => (
            <span key={x.key}><small>{x.label}</small><b>{x.value}</b></span>
          ))}
        </div>
        <p className="gap-copy">
          Every year in 2100, very high emissions bring <b>{gapExtra}</b> compared with rapid cuts. The local hazard band moves from <b>{gap.lowTier.short}</b> (rapid cuts) to <b>{gap.highTier.short}</b> (very high emissions); local bands do not move in a straight line (water-stress data stop in 2080 and can make a middle pathway lower than a lower one). The bigger difference is global. The shared worldwide chain-risk band in 2100 runs{' '}
          {(['ssp126', 'ssp245', 'ssp370', 'ssp585'] as const).map((k, i) => (
            <span key={k}>
              {i > 0 && ' → '}<b>{r.systemic.pathwayLevels?.[k]?.scenarioCode || k}: {r.systemic.pathwayLevels?.[k]?.level} band</b>
            </span>
          ))}
          . The worldwide heat-death band rises from {r.humanToll.projections.ssp126.band} (SSP1-2.6) to {r.humanToll.projections.ssp585.band} (SSP5-8.5). The difference is policy, not luck.
        </p>
        <div className="future-switch">
          <span className="future-switch-label">Switch pathway for {r.meta.year} — days ≥35°C per year &amp; local hazard band:</span>
          <div className="future-buttons">
            {r.scenarios.map((s) => (
              <button
                key={s.key}
                className={`future-btn ${s.selected ? 'active' : ''}`}
                style={{ ['--fcolor' as string]: tierColor(s.tier) }}
                onClick={() => onScenarioChange(s.key)}
                title={`${s.blurb} · ${s.tier.short} local hazard band · ${s.hd35 !== null && s.hd35 !== undefined ? `${fmt(s.hd35, 0)} days ≥35°C/yr` : 'days ≥35°C unavailable'}`}
              >
                <span>{s.code}</span>
                <b>{s.hd35 === null || s.hd35 === undefined ? '—' : `${fmt(s.hd35, 0)} d`}<small> ≥35°C/yr</small></b>
                <em>{s.tier.short} hazard band</em>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- TIMELINE ---------------- */}
      <section className="block chart-block" id="sec-timeline">
        <TimelineChart timeline={r.timeline} scenario={r.meta.scenario} color={color} year={r.meta.year} historyEndYear={historyEnd} onYearChange={onYearChange} report={r} />
      </section>

      {/* ---------------- THRESHOLD TIMELINE ---------------- */}
      {r.thresholds && <ThresholdTimeline thresholds={r.thresholds} year={r.meta.year} />}
        </>
      )}

      {/* ---------------- SCORE ANATOMY + HAZARDS ---------------- */}
      {show('hazards') && (
      <section className="block anatomy" id="sec-anatomy">
        <div className="eyebrow">{observedMode ? `WHAT DRIVES THE OBSERVED ${r.meta.year} SCREEN` : 'WHAT DRIVES THE LOCAL HAZARD BAND'}</div>
        <h3 className="section-title">{observedMode ? 'Observed local screen — heat and rain extremes only' : 'Direct local hazards — physical drivers behind the band'}</h3>
        <p className="section-desc">
          The headline is the <b>{observedMode ? 'partial observed' : 'local'} hazard band</b> plus the physical drivers below; the screening index is kept only as secondary arithmetic transparency at the bottom of this section. It is <b>{observedMode ? 'a partial observed-year screen' : 'local only'}</b>: it excludes global systemic chain risk and human toll, which are shown separately above. {r.score.formulaNote} {observedMode ? 'SPEI-12 drying, basin water stress and coastal exposure are not single-year observations in this workflow and are excluded rather than assumed to be zero.' : ''}
        </p>
        <div className="breakdown-list">
          {r.score.breakdown.map((b) => (
            <div className="bd-row" key={b.key}>
              <div className="bd-head">
                <span className="bd-label">
                  {b.label}
                  {b.isWorst && <em>worst hazard · gets the 35% penalty</em>}
                </span>
                <span className="bd-nums">
                  <b>{breakdownPhysical(r.hazards[b.key as keyof typeof r.hazards], r)}</b>
                  <small>{b.level} band · {b.weightPct}% weight</small>
                </span>
              </div>
            </div>
          ))}
        </div>
        <details className="score-disclosure">
          <summary>Screening index arithmetic — secondary transparency</summary>
          <div className="score-disclosure-body">
            {r.score.breakdown.map((b) => (
              <div key={b.key}>
                <span>{b.label}</span>
                <b>{scoreRounded(b.score)}/100</b>
                <small>{b.weightPct}% weight · {b.points} points · {b.level} band</small>
              </div>
            ))}
            {r.score.low !== null && r.score.high !== null && (
              <p>Local screening index {scoreRounded(r.score.value)}/100 ({r.score.tier.short} band); CMIP6 model spread {scoreRounded(r.score.low)}–{scoreRounded(r.score.high)}/100. Physical metrics above are the primary readout.</p>
            )}
          </div>
        </details>
      </section>
      )}

      {/* ---------------- EXTREME WEATHER ---------------- */}
      {show('extreme') && r.extreme && <ExtremeView extreme={r.extreme} onShowOnMap={onShowExtreme} />}

      {/* ---------------- HAZARDS ---------------- */}
      {show('hazards') && (
      <section className="block hazards" id="sec-hazards">
        <div className="eyebrow">{observedMode ? `WHAT ACTUALLY HAPPENED · OBSERVED ${r.meta.year}` : 'WHAT ACTUALLY HAPPENS HERE'}</div>
        <h3 className="section-title">Five ways this place gets tested</h3>
        <p className="section-desc">
          {observedMode
            ? `Observed ${r.meta.year} values come from the Open-Meteo ERA5 / best-match reanalysis at this point (single observed year, weather not climate). Heat and rain extremes carry an actual observed screen; SPEI-12 drying, basin water stress and coastal exposure need multi-year or basin records and are marked not observed rather than scored as zero. Forecast comparisons are in the Reality check.`
            : 'Ordered by severity at this point. Each card leads with the physical quantity (days above a temperature, dry-spell days, % of renewable supply withdrawn, mm of rain, metres of sea-level rise) and its plain risk band; the model range comes from the 10th–90th percentile CMIP6 spread where available.'}
        </p>
        <div className="hazard-list">
          {ordered.map((h: Hazard, i: number) => (
            <HazardCard key={h.key} hazard={h} rank={i + 1} year={r.meta.year} />
          ))}
        </div>
      </section>
      )}

      {/* ---------------- CLIMATE MIGRATION ---------------- */}
      {show('migration') && r.migration && (
        <MigrationView
          migration={r.migration}
          scenario={r.meta.scenario}
          onScenarioChange={onScenarioChange}
          onOpenMethod={onOpenMethod}
        />
      )}

      {/* ---------------- ACTIONS ---------------- */}
      {show('actions') && (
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
      )}

      {/* ---------------- RECEIPTS ---------------- */}
      {show('receipts') && (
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
      )}
    </div>
  );
}
