import { AlertTriangle, ArrowUpRight, HeartPulse, Info, ThermometerSun } from 'lucide-react';
import type { HumanTollData, ScenarioKey } from '../types';

const SC_COLOR: Record<string, string> = { Low: '#7fe3b6', Moderate: '#f4df5a', High: '#ff9d45', 'Very high': '#ff5b3d', Extreme: '#ff3d8b' };
const SC_KEYS: ScenarioKey[] = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
function fmtM(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function HumanTollView({ humanToll: h, onScenarioChange }: { humanToll: HumanTollData; onScenarioChange?: (s: ScenarioKey) => void }) {
  const col = SC_COLOR[h.level] || '#ff9d45';
  const sel = h.selected;
  const local = h.local;
  return (
    <section className="block humantoll-section" id="sec-humantoll" aria-label="Human lives impacted">
      <div className="eyebrow">HUMAN LIVES IMPACTED · EVIDENCE LENS</div>
      <h3 className="section-title">How many lives are at stake?</h3>
      <p className="section-desc">
        A local physical score is not a body count. This lens shows published global mortality and exposure ranges for the selected pathway, plus a UK/Sheffield-specific evidence view where credible local and regional data exist. Every number is labelled observed, modelled projection or exposure — exposure is not death.
      </p>

      <div className="ht-card">
        <div className="ht-head">
          <div>
            <div className="mig-panel-label">GLOBAL HEATWAVE-RELATED DEATHS · 2090s · {sel.scenarioCode}</div>
            <div className="ht-big-row">
              <div className="ht-big">~{fmtM(sel.central)}<small>/ year</small></div>
              <div>
                <div className="ht-range">95% UI {fmtM(sel.low)}–{fmtM(sel.high)}</div>
                <div className="ht-adapt">With 5–10%/decade adaptation: ~{fmtM(sel.adaptedLow)}–{fmtM(sel.adaptedHigh)}/yr</div>
              </div>
            </div>
          </div>
          <div className="ht-score" style={{ ['--hcol' as string]: col }}>
            <span>Global burden band</span>
            <b className="ht-band" style={{ color: col }}>{h.level}</b>
            <em>ordinal · not a probability</em>
          </div>
        </div>
        <p className="ht-headline">{h.headline}</p>

        <div className="ht-scenarios" role="group" aria-label="Global heatwave mortality by pathway, 2090s">
          {SC_KEYS.map((k) => {
            const pr = h.projections[k];
            return (
              <button
                key={k}
                className={`ht-sc ${k === h.scenario ? 'active' : ''}`}
                onClick={() => onScenarioChange?.(k)}
                disabled={!onScenarioChange}
                aria-pressed={k === h.scenario}
                title={`Switch pathway to ${pr.scenarioCode}`}
              >
                <span>{pr.scenarioCode}</span>
                <b>{fmtM(pr.central)}</b>
                <small>deaths/yr · 95% UI {fmtM(pr.low)}–{fmtM(pr.high)}</small>
                <em>band: {pr.band} · adaptation: {fmtM(pr.adaptedLow)}–{fmtM(pr.adaptedHigh)}</em>
              </button>
            );
          })}
        </div>

        <div className="ht-current">
          <div><b>~546,000</b><span>heat-related deaths/year already observed globally (2012–2021; 95% CI 362k–688k; Lancet Countdown 2025)</span></div>
          <div><b>~489,000</b><span>WHO/WMO estimate for 2000–2019; heat deaths are systematically under-recorded</span></div>
          <div><b>~83 million</b><span>cumulative direct temperature-related deaths 2020–2100 at ~4.1°C (Bressler 2021, central; excludes food, water, conflict, disease pathways)</span></div>
        </div>

        {local && local.available ? (
          <div className="ht-local">
            <div className="ht-subhead"><ThermometerSun size={14} /> LOCAL HEAT-HEALTH LENS · {local.place.toUpperCase()} ({local.region})</div>
            <div className="ht-local-grid">
              <div className="ht-local-box">
                <div className="ht-box-label">ILLUSTRATIVE LOCAL DEATHS · {local.population ? `POP. ${fmtInt(local.population)}` : 'POP. N/A'}</div>
                <div className="ht-local-nums">
                  <div>
                    <b>{local.climateOnly.annualDeaths ?? '—'}<small>/yr</small></b>
                    <span>Climate-only, constant population: {local.climateOnly.ratePer100k} per 100,000/yr at ~{local.warmingC.toFixed(1)}°C (Jenkins et al. 2022 warming-level relationship{local.isSheffield ? ', scaled by Yorkshire & Humber / UK baseline ratio' : ''})</span>
                  </div>
                  <div>
                    <b>{local.ageingStress.annualDeaths ?? '—'}<small>/yr</small></b>
                    <span>HECC 2023 RCP8.5 (~4.3°C) high-warming reference stress test (no adaptation, ageing population, nearest period; not the selected pathway when warming is lower): {local.ageingStress.ratePer100k}/100,000{local.ageingStress.rangeLow !== null ? ` · range ${local.ageingStress.rangeLow}–${local.ageingStress.rangeHigh} deaths/yr` : ''}</span>
                  </div>
                </div>
                <p className="ht-local-note">{local.populationNote} {local.ageingStress.rangeLabel}</p>
              </div>
              <div className="ht-local-box">
                <div className="ht-box-label">UK / ENGLAND EVIDENCE</div>
                <div className="ht-obs">
                  {local.observed.englandHeatDeaths.map((o) => (
                    <span key={o.year}><b>{fmtInt(o.value)}</b> England heat-associated deaths in {o.year}{o.year === 2026 ? ' (interim May–Sep)' : ''}</span>
                  ))}
                </div>
                <p className="ht-local-note">{local.observed.note}</p>
                <div className="ht-vuln">
                  {local.vuln.pop65Pct !== undefined && <span><b>{local.vuln.pop65Pct}%</b> aged 65+</span>}
                  {local.vuln.pop75Pct !== undefined && <span><b>{local.vuln.pop75Pct}%</b> aged 75+</span>}
                  {local.vuln.incomeDeprivationPct !== undefined && <span><b>{local.vuln.incomeDeprivationPct}%</b> income deprivation</span>}
                  <span><b>{local.vuln.acHouseholdsPct}%</b> household AC (Yorkshire &amp; Humber)</span>
                </div>
                <p className="ht-local-note">{local.vuln.note}</p>
              </div>
            </div>
            <div className="ht-studies">
              {local.studies.map((st, i) => (
                <div key={i}>
                  <b>{st.label}</b>
                  <span>{st.value}</span>
                  <small>{st.note}</small>
                </div>
              ))}
              {local.netMortality && (
                <div className="ht-net">
                  <b>{local.netMortality.label}</b>
                  <span>{local.netMortality.value} — {local.netMortality.detail}</span>
                  <small><a href={local.netMortality.url} target="_blank" rel="noreferrer">{local.netMortality.source}</a></small>
                </div>
              )}
            </div>
            <div className="ht-caveat"><AlertTriangle size={13} /> <span>{local.caveats}</span></div>
          </div>
        ) : (
          <div className="ht-local-note-box">
            <b>Local heat-mortality projections are only built for UK places.</b> {h.global.regionalNote}
          </div>
        )}

        <div className="ht-subhead">PEOPLE AT RISK · GLOBAL EXPOSURE AND BURDEN</div>
        <div className="ht-people">
          {h.global.peopleAtRisk.map((m, i) => (
            <div key={i} className="ht-person">
              <div className="ht-person-top"><span>{m.label}</span><em>{m.type}</em></div>
              <b>{m.value}</b>
              <p>{m.context}</p>
              <small>{m.source}</small>
            </div>
          ))}
        </div>

        <div className="ht-adapt-note">
          <Info size={13} />
          <span><b>How the band works:</b> {h.bandScale}</span>
        </div>
        <div className="ht-adapt-note">
          <Info size={13} />
          <span>{h.global.adaptationNote}</span>
        </div>
        <div className="evidence-note">
          <Info size={13} />
          <span>{h.note}</span>
        </div>
        <div className="sys-sources">
          {h.sources.map((src) => (
            <a key={src.key} href={src.url} target="_blank" rel="noreferrer">
              {src.label} <ArrowUpRight size={12} />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
