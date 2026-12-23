import type { ThresholdEvent, ThresholdsData } from '../types';
import { hazardColor } from '../lib/format';

const PILLAR_LABEL: Record<string, string> = { heat: 'Heat', dry: 'Drying', wet: 'Rain & rivers', water: 'Water stress', coastal: 'Coastal' };

function fmtVal(e: ThresholdEvent): string {
  const v = Number(e.value);
  return `${v > 0 && e.pillar === 'wet' ? '+' : ''}${v.toFixed(e.decimals)}${e.unit ? (e.unit === '%' ? '%' : ' ' + e.unit) : ''}`;
}
function tailText(e: ThresholdEvent): string | null {
  if (!e.tailPct) return null;
  if (e.tailOnly) return `Median path never crosses this by 2100.`;
  const label = e.tailLabel || (e.tailPct === 'p90' ? 'Hot-tail model (90th pct)' : 'Risk-tail model (10th pct)');
  if (e.tailYear === null || e.tailYear === undefined) return `${label}: median crosses, but this tail does not cross by 2100 in the tracked window.`;
  if (e.tailYear <= 2025) return `${label}: already crossed at the start of the window.`;
  return `${label}: crosses in ${e.tailYear}.`;
}

export function ThresholdTimeline({ thresholds, year }: { thresholds: ThresholdsData; year: number }) {
  const events = thresholds.events || [];
  return (
    <section className="block thresholds-block" id="sec-thresholds" aria-label="Threshold timeline">
      <div className="eyebrow">WHEN THRESHOLDS FALL · {thresholds.scenarioCode}</div>
      <h3 className="section-title">When this place crosses the line</h3>
      <p className="section-desc">
        Under <b>{thresholds.scenarioName.toLowerCase()}</b> ({thresholds.scenarioCode}), these are the first years the selected pathway crosses physical thresholds at this point — and what drives each crossing. Dates marked <i>now</i> are already met in 2025; dimmed years fall after your selected year ({year}). The hotter or riskier model tail is shown alongside each crossing so a median path is never read as a ceiling. Observed 2020–2026 history is in the Reality check; these crossings are scenario projections from 2025.
      </p>
      {events.length === 0 ? (
        <div className="threshold-empty">No tracked thresholds are crossed by 2100 under this pathway at this point.</div>
      ) : (
        <ol className="threshold-list">
          {events.map((e) => {
            const ahead = !e.already && e.year > year;
            const color = hazardColor(e.pillar);
            const tail = tailText(e);
            return (
              <li key={e.id} className={`threshold-item ${ahead ? 'ahead' : ''} ${e.already ? 'already' : ''} ${e.tailOnly ? 'tail-only' : ''}`} style={{ ['--tcolor' as string]: color }}>
                <div className="th-year">
                  <b>{e.already ? 'NOW' : e.year}</b>
                  <small>{e.already ? 'already' : e.tailOnly ? 'hot tail' : ahead ? 'ahead' : 'passed'}</small>
                </div>
                <div className="th-dot" />
                <div className="th-body">
                  <div className="th-head">
                    <span className="th-pillar">{PILLAR_LABEL[e.pillar] || e.pillar}{e.tailOnly ? ' · p90 only' : ''}</span>
                    <span className="th-value">{fmtVal(e)}</span>
                  </div>
                  <div className="th-title">{e.title}</div>
                  <p className="th-because">{e.because}</p>
                  {tail && <div className={`th-tail ${e.tailOnly ? 'only' : ''}`}>{tail}</div>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="chart-foot th-foot">Crossings are found by scanning this point&apos;s multi-model CMIP6 median (plus WRI Aqueduct / IPCC AR6 where noted) year by year from 2025 to 2100. The p90/p10 lines scan the corresponding percentile slice of the same CMIP6 multi-model spread. They are scenario-conditional screening dates, not forecasts.</div>
    </section>
  );
}
