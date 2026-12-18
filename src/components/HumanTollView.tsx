import { AlertTriangle, ArrowUpRight, Info, ThermometerSun } from 'lucide-react';
import type { HumanTollData, ScenarioKey } from '../types';

const SC_COLOR: Record<string, string> = { Low: '#7fe3b6', Moderate: '#f4df5a', High: '#ff9d45', 'Very high': '#ff5b3d', Extreme: '#ff3d8b' };
const SC_KEYS: ScenarioKey[] = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
function fmtM(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function fmtMillions(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  if (n >= 1e3) return `${Math.round(n / 1e3)},000`;
  return String(Math.round(n));
}
function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('en-US');
}

export function HumanTollView({ humanToll: h, place, onScenarioChange }: { humanToll: HumanTollData; place: string; onScenarioChange?: (s: ScenarioKey) => void }) {
  const col = SC_COLOR[h.level] || '#ff9d45';
  const sel = h.selected;
  const local = h.local;
  return (
    <section className="block humantoll-section" id="sec-humantoll" aria-label="Human lives impacted">
      <div className="eyebrow">HUMAN LIVES IMPACTED · WORLDWIDE TOTALS + LOCAL ESTIMATE</div>
      <h3 className="section-title">How many lives are at stake — and where?</h3>
      <p className="section-desc">
        Every number on this page says whether it is a <b>worldwide total</b> or a <b>local estimate</b>. Worldwide heat-death numbers are global totals — they are not {place}'s deaths. People facing a hazard (exposure) are not the same as people dying. Heatwave-only projections are also not directly comparable with all-heat estimates.
      </p>

      <div className="ht-card">
        <div className="ht-scope" aria-label="How to read these numbers">
          <span><b>Worldwide total</b> = deaths across all countries</span>
          <span><b>Local estimate</b> = {local?.available ? `${local.place}-specific, illustrative` : 'not available for this place'}</span>
          <span><b>Exposure ≠ death</b> = people at risk, not a body count</span>
        </div>

        <div className="ht-head">
          <div>
            <div className="ht-kicker">WORLDWIDE TOTAL · HEATWAVE-ONLY · 2090s · {sel.scenarioCode} (~{h.warmingC.toFixed(1)}°C) · CHEN ET AL. 2026</div>
            <div className="ht-big-row">
              <div className="ht-big">~{fmtMillions(sel.central)}<small>deaths a year worldwide</small></div>
              <div className="ht-range">
                <b>95% uncertainty range:</b> {fmtMillions(sel.low)}–{fmtMillions(sel.high)} a year
                <br />
                <b>With adaptation:</b> ~{fmtM(sel.adaptedLow)}–{fmtM(sel.adaptedHigh)} a year (if susceptibility falls 5–10% per decade)
              </div>
            </div>
          </div>
          <div className="ht-score" style={{ ['--hcol' as string]: col }}>
            <span>Worldwide burden band</span>
            <b className="ht-band" style={{ color: col }}>{h.level}</b>
            <em>ordinal label · not a probability</em>
          </div>
        </div>
        <p className="ht-headline">{h.headline}</p>

        <div className="ht-scenarios-caption">The same worldwide measure for each pathway — heatwave-only deaths a year in the 2090s (Chen et al. 2026)</div>
        <div className="ht-scenarios" role="group" aria-label="Worldwide heatwave mortality by pathway, 2090s">
          {SC_KEYS.map((k) => {
            const pr = h.projections[k];
            const active = k === h.scenario;
            return (
              <button
                key={k}
                className={`ht-sc ${active ? 'active' : ''}`}
                onClick={() => onScenarioChange?.(k)}
                disabled={!onScenarioChange}
                aria-pressed={active}
                title={`Show ${pr.scenarioCode} — ${fmtMillions(pr.central)} deaths a year worldwide in the 2090s`}
              >
                <span>{pr.scenarioCode}</span>
                <b>{fmtMillions(pr.central)}<small> / year</small></b>
                <small>worldwide · 95% range {fmtM(pr.low)}–{fmtM(pr.high)}</small>
                <em>Band: {pr.band} · with adaptation {fmtM(pr.adaptedLow)}–{fmtM(pr.adaptedHigh)}</em>
              </button>
            );
          })}
        </div>

        <div className="ht-subhead">WHAT IS ALREADY HAPPENING — WORLDWIDE</div>
        <div className="ht-current">
          <div>
            <span className="ht-stat-label">Heat-related deaths, 2012–2021</span>
            <b>~546,000 a year</b>
            <span>Worldwide, all-heat definition (95% CI 362,000–688,000). Under-recording is likely. All-heat is wider than heatwave-only. Source: Lancet Countdown 2025.</span>
          </div>
          <div>
            <span className="ht-stat-label">WHO/WMO estimate, 2000–2019</span>
            <b>~489,000 a year</b>
            <span>Worldwide all-heat estimate; another anchor for today's burden. Source: WHO/WMO via Lancet Countdown 2025.</span>
          </div>
          <div>
            <span className="ht-stat-label">Cumulative direct heat deaths, 2020–2100</span>
            <b>~83 million total</b>
            <span>Modelled at ~4.1°C global warming (central; ~4.6M in 2100). Direct heat only — excludes food, water, conflict and disease deaths. Source: Bressler 2021.</span>
          </div>
        </div>

        {local && local.available ? (
          <div className="ht-local">
            <div className="ht-subhead"><ThermometerSun size={16} /> LOCAL ESTIMATE · {local.place.toUpperCase()}, UK ({local.region.toUpperCase()})</div>
            <p className="ht-local-intro">
              These are <b>local deaths per year</b> — a different method and definition from the worldwide heatwave numbers above. They are illustrative scalings from UK and regional models, <b>not a forecast for {local.place}</b>.
            </p>
            <div className="ht-local-grid">
              <div className="ht-local-box">
                <div className="ht-box-label">HEAT-ONLY DEATHS · TODAY'S POPULATION · NO ADAPTATION</div>
                <div className="ht-local-nums">
                  <div>
                    <b>{local.climateOnly.annualDeaths === null || local.climateOnly.annualDeaths === undefined ? '—' : `~${fmtInt(local.climateOnly.annualDeaths)}`}<small>a year</small></b>
                    <span><b>At ~{local.warmingC.toFixed(1)}°C.</b> Rate {local.climateOnly.ratePer100k} per 100,000 people a year. Method: {local.isSheffield ? 'Yorkshire & Humber rate scaled from the UK warming-level relationship' : 'UK-wide warming-level relationship'} of Jenkins et al. (2022), applied to {fmtInt(local.population)} residents with population held constant.</span>
                  </div>
                </div>
              </div>
              <div className="ht-local-box">
                <div className="ht-box-label">HEAT-ONLY DEATHS · AGEING POPULATION · RCP8.5 (~4.3°C) STRESS TEST</div>
                <div className="ht-local-nums">
                  <div>
                    <b>{local.ageingStress.annualDeaths === null || local.ageingStress.annualDeaths === undefined ? '—' : `~${fmtInt(local.ageingStress.annualDeaths)}`}<small>a year</small></b>
                    <span>{local.ageingStress.rangeLow !== null && local.ageingStress.rangeHigh !== null && <><b>Range {fmtInt(local.ageingStress.rangeLow)}–{fmtInt(local.ageingStress.rangeHigh)} a year.</b> </>}At ~4.3°C (RCP8.5 reference — not the selected pathway when warming is lower), with an ageing population and no extra adaptation: {local.ageingStress.ratePer100k} per 100,000 at the nearest HECC 2023 period. A stress test, not a prediction.</span>
                  </div>
                </div>
              </div>
              <div className="ht-local-box ht-local-evidence">
                <div className="ht-box-label">ENGLAND-WIDE: HEAT-ASSOCIATED DEATHS ALREADY RECORDED (NOT {local.place.toUpperCase()}-SPECIFIC)</div>
                <div className="ht-obs">
                  <span><b>5,258</b> in May–September 2026 (interim; range 4,410–6,105) — highest since UKHSA monitoring began in 2016; provisional, final figures due 2027</span>
                  <span><b>1,504</b> in 2025 (range 936–2,072)</span>
                  <span><b>1,311</b> in 2024 (range 929–1,692)</span>
                </div>
                <p className="ht-local-note">{local.observed.note}</p>
                <div className="ht-vuln">
                  {local.vuln.pop65Pct !== undefined && <span><b>{local.vuln.pop65Pct}%</b> of {local.place} residents aged 65+</span>}
                  {local.vuln.pop75Pct !== undefined && <span><b>{local.vuln.pop75Pct}%</b> aged 75+</span>}
                  {local.vuln.incomeDeprivationPct !== undefined && <span><b>{local.vuln.incomeDeprivationPct}%</b> income deprivation</span>}
                  <span><b>{local.vuln.acHouseholdsPct}%</b> of households have air conditioning ({local.isSheffield ? 'Yorkshire & Humber; England 4.3%' : 'England-wide'})</span>
                </div>
                <p className="ht-local-note">{local.vuln.note}</p>
              </div>
            </div>
            <div className="ht-local-note-line">{local.populationNote}</div>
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
                  <span><b>{local.netMortality.value}.</b> {local.netMortality.detail}</span>
                  <small><a href={local.netMortality.url} target="_blank" rel="noreferrer">{local.netMortality.source}</a></small>
                </div>
              )}
            </div>
            <div className="ht-caveat"><AlertTriangle size={15} /> <span>{local.caveats}</span></div>
          </div>
        ) : (
          <div className="ht-local-note-box">
            <b>No local death estimate is shown for {place}.</b> Local heat-health projections are not available here, so we do not invent a local toll. {h.global.regionalNote}
          </div>
        )}

        <div className="ht-subhead">PEOPLE AFFECTED — WORLDWIDE EXPOSURE (NOT A DEATH COUNT)</div>
        <div className="ht-people">
          {h.global.peopleAtRisk.map((m, i) => (
            <div key={i} className="ht-person">
              <div className="ht-person-top"><span>{m.label}</span><em>{m.type === 'Exposure' ? 'Exposure · not deaths' : m.type}</em></div>
              <b>{m.value}</b>
              <p>{m.context}</p>
              <small>Source: {m.source}</small>
            </div>
          ))}
        </div>

        <div className="ht-adapt-note">
          <Info size={15} />
          <span><b>How the band works:</b> {h.bandScale}</span>
        </div>
        <div className="ht-adapt-note">
          <Info size={15} />
          <span><b>Adaptation:</b> {h.global.adaptationNote}</span>
        </div>
        <div className="evidence-note">
          <Info size={14} />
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
