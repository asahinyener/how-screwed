import { AlertTriangle, ArrowUpRight, CheckCircle2, Info } from 'lucide-react';
import type { HistoryData, HistoryMetricRow, Report } from '../types';

function fmtDays(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const v = Number(n);
  if (Math.abs(v) < 10 && Math.abs(v - Math.round(v)) > 0.05) return v.toFixed(1);
  return String(Math.round(v));
}
function fmtMetric(v: number | null | undefined, decimals = 0): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toFixed(decimals);
}
function unitSuffix(unit: string): string {
  if (!unit) return '';
  if (unit === '%') return '%';
  if (unit === '°C') return '°C';
  return ` ${unit}`;
}
function fmtSigned(v: number | null | undefined, decimals = 0): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)}`;
}
function deltaClass(v: number | null | undefined): string {
  if (v === null || v === undefined || Math.abs(Number(v)) < 0.0001) return 'delta-flat';
  return Number(v) > 0 ? 'delta-up' : 'delta-down';
}

const TABLE_KEYS = ['hd30', 'hd35', 'hd40', 'feel39', 'tr', 'tas', 'pr', 'rx5day'];
const TABLE_LABELS: Record<string, string> = {
  hd30: 'Days ≥30°C', hd35: 'Days ≥35°C', hd40: 'Days ≥40°C',
  feel39: 'Days feeling ≥39°C', tr: 'Tropical nights ≥20°C', tas: 'Annual mean temperature',
  pr: 'Annual rainfall', rx5day: 'Heaviest 5-day rain', rx1day: 'Heaviest 1-day rain',
};

function WeatherSwings({ report }: { report: Report }) {
  const s = report.swings;
  if (!s) return null;
  const p = s.projected;
  const o = s.observed;
  const n = (v: number | null | undefined, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(d));
  const obsCards: { key: string; label: string; value: string; note: string }[] = [];
  if (o?.hotDays35) obsCards.push({ key: 'obs-heat', label: `Observed ${o.period} heat swing`, value: `${n(o.hotDays35.min)}–${n(o.hotDays35.max)} d/yr`, note: `days ≥35°C across ${o.years} complete years · swing ${n(o.hotDays35.swing)} days` });
  if (o?.annualRain) obsCards.push({ key: 'obs-rain', label: `Observed ${o.period} rain swing`, value: `${n(o.annualRain.min)}–${n(o.annualRain.max)} mm/yr`, note: `annual rainfall · swing ${n(o.annualRain.swing)} mm` });
  if (o?.heaviest5DayRain) obsCards.push({ key: 'obs-rx5', label: 'Observed heaviest 5-day rain', value: `${n(o.heaviest5DayRain.min)}–${n(o.heaviest5DayRain.max)} mm`, note: `year-to-year swing ${n(o.heaviest5DayRain.swing)} mm` });
  if (o?.drySpellDays) obsCards.push({ key: 'obs-cdd', label: 'Observed dry-spell swing', value: `${n(o.drySpellDays.min)}–${n(o.drySpellDays.max)} days`, note: `longest annual run <1 mm · swing ${n(o.drySpellDays.swing)} days` });
  const daily = o?.latestComplete || o?.latest;
  if (daily && (daily.hotRun35 !== null || daily.heavyRain20 !== null || daily.swingDays5 !== null)) {
    const bits: string[] = [];
    if (daily.hotRun35 !== null && daily.hotRun35 !== undefined) bits.push(`longest ≥35°C run ${n(daily.hotRun35)} d`);
    if (daily.heavyRain20 !== null && daily.heavyRain20 !== undefined) bits.push(`days ≥20 mm rain ${n(daily.heavyRain20)}`);
    if (daily.swingDays5 !== null && daily.swingDays5 !== undefined) bits.push(`day-to-day Tmax swings ≥5°C on ${n(daily.swingDays5)} days`);
    if (daily.meanAbsSwing !== null && daily.meanAbsSwing !== undefined) bits.push(`mean swing ${n(daily.meanAbsSwing, 1)}°C`);
    if (bits.length) obsCards.push({ key: 'obs-daily', label: `Observed daily swings · ${daily.year}`, value: `${bits.length} signals`, note: bits.join(' · ') });
  }
  const projCards: { key: string; label: string; value: string; note: string }[] = [];
  if (p.warmSpellDays) projCards.push({ key: 'proj-wsdi', label: 'Warm-spell days (WSDI)', value: `${n(p.warmSpellDays.value, 1)} d/yr`, note: `baseline ${n(p.warmSpellDays.base, 1)} · ${n(p.warmSpellDays.delta, 1)} change` });
  if (p.localExtremeHeatDays) projCards.push({ key: 'proj-tx95p', label: 'Days above local p95 temperature', value: `${n(p.localExtremeHeatDays.value, 1)} d/yr`, note: `baseline ${n(p.localExtremeHeatDays.base, 1)} · ${n(p.localExtremeHeatDays.ratio, 1)}× local tail` });
  if (p.hottestDay) projCards.push({ key: 'proj-txx', label: 'Hottest day of the year', value: `${n(p.hottestDay.value, 1)}°C`, note: `baseline ${n(p.hottestDay.base, 1)}°C · ${n(p.hottestDay.delta, 1)}°C hotter` });
  if (p.drySpellDays) projCards.push({ key: 'proj-cdd', label: 'Longest dry spell', value: `${n(p.drySpellDays.value)} days`, note: `p90 model tail ${n(p.drySpellDays.range?.[1])} days` });
  if (p.heaviest5DayRain) projCards.push({ key: 'proj-rx5', label: 'Heaviest 5-day rain', value: `${n(p.heaviest5DayRain.value)} mm`, note: `p90 model tail ${n(p.heaviest5DayRain.range?.[1])} mm` });
  if (p.heaviest1DayRain) projCards.push({ key: 'proj-rx1', label: 'Heaviest 1-day rain', value: `${n(p.heaviest1DayRain.value)} mm`, note: `p90 model tail ${n(p.heaviest1DayRain.range?.[1])} mm` });
  if (p.extremeRainAmount && p.extremeRainAmount.ratio !== null) projCards.push({ key: 'proj-r95p', label: 'Local extreme-rain amount', value: `${n(p.extremeRainAmount.ratio, 2)}× baseline`, note: `${n(p.extremeRainAmount.value)} mm vs ${n(p.extremeRainAmount.base)} mm baseline` });
  if (p.heavyRainDays20mm) projCards.push({ key: 'proj-r20', label: 'Days with ≥20 mm rain', value: `${n(p.heavyRainDays20mm.value, 1)} d/yr`, note: `baseline ${n(p.heavyRainDays20mm.base, 1)} d/yr` });
  if (p.wetSpellDays) projCards.push({ key: 'proj-cwd', label: 'Longest wet spell', value: `${n(p.wetSpellDays.value, 1)} days`, note: `consecutive days ≥1 mm · baseline ${n(p.wetSpellDays.base, 1)}` });
  if (p.hotTail && (p.hotTail.hd35P90 !== null || p.hotTail.rx5dayP90 !== null)) {
    projCards.push({
      key: 'proj-tail',
      label: 'Upper model tail (p90)',
      value: `${n(p.hotTail.hd35P90, 1)} d ≥35°C`,
      note: `${n(p.hotTail.hd40P90, 1)} d ≥40°C · 5-day rain ${n(p.hotTail.rx5dayP90)} mm · dry spell ${n(p.hotTail.cddP90)} d`,
    });
  }
  if (!obsCards.length && !projCards.length) return null;
  return (
    <section className="reality-swings" aria-label="Weather swings and extremes">
      <div className="reality-subhead">WEATHER SWINGS &amp; EXTREMES · OBSERVED RANGE VS {s.scenario ? report.meta.scenarioCode : 'PROJECTION'}</div>
      <div className="swings-grid">
        {obsCards.map((c) => (
          <div key={c.key} className="swing-card obs" data-swing={c.key}>
            <small>{c.label}</small>
            <b>{c.value}</b>
            <span>{c.note}</span>
          </div>
        ))}
        {projCards.map((c) => (
          <div key={c.key} className="swing-card proj" data-swing={c.key}>
            <small>{c.label}</small>
            <b>{c.value}</b>
            <span>{c.note}</span>
          </div>
        ))}
      </div>
      <div className="reality-table-note">
        {s.headline} Model values are 20-year multi-model medians; p90 shows the hotter/wetter upper tail. Observed ranges use complete 2020–2025 years (single years are weather, not climate). Day-to-day temperature swings and heatwave/wet-spell runs are computed from daily reanalysis when available.
      </div>
    </section>
  );
}

function MainComparisonTable({ history }: { history: HistoryData }) {
  const observedMode = history.mode === 'observed';
  const rows = history.rows
    .filter((r) => TABLE_KEYS.includes(r.key))
    .sort((a, b) => TABLE_KEYS.indexOf(a.key) - TABLE_KEYS.indexOf(b.key));
  const cols: {
    key: string; title: string; sub: string; value: (r: HistoryMetricRow) => number | null;
    delta?: (r: HistoryMetricRow) => number | null; tail?: (r: HistoryMetricRow) => number | null;
  }[] = [
    {
      key: 'obs', title: 'Observed', sub: `${history.observedYear ?? ''}${history.observedYtd ? ' YTD' : ''}`,
      value: (r) => r.observed,
    },
  ];
  if (observedMode) {
    cols.push(
      { key: 'same', title: 'Forecast same year', sub: `${history.selectedYear} · ${history.scenarioCode}`, value: (r) => r.forecastSameYear, delta: (r) => r.diffSameYear },
      { key: 'f2050', title: 'Forecast 2050', sub: `${history.scenarioCode} median`, value: (r) => r.forecast2050, delta: (r) => r.diff2050, tail: (r) => r.forecast2050P90 },
      { key: 'f2100', title: 'Forecast 2100', sub: `${history.scenarioCode} median`, value: (r) => r.forecast2100, delta: (r) => r.diff2100 },
    );
  } else {
    cols.push({
      key: 'selected', title: `Forecast ${history.forecastYear}`, sub: `${history.scenarioCode} median`,
      value: (r) => r.forecastSelected, delta: (r) => r.diffSelected, tail: (r) => r.forecastSelectedP90,
    });
    const yearsShown = new Set([history.forecastYear]);
    if (!yearsShown.has(history.observedYear ?? -1)) {
      cols.push({
        key: 'same', title: 'Forecast same year', sub: `${history.observedYear} · ${history.scenarioCode}`,
        value: (r) => r.forecastSameYear, delta: (r) => r.diffSameYear,
      });
    }
    for (const fy of [2050, 2100]) {
      if (yearsShown.has(fy)) continue;
      cols.push({
        key: `f${fy}`, title: `Forecast ${fy}`, sub: `${history.scenarioCode} median`,
        value: (r) => (fy === 2050 ? r.forecast2050 : r.forecast2100),
        delta: (r) => (fy === 2050 ? r.diff2050 : r.diff2100),
        tail: (r) => (fy === 2050 ? r.forecast2050P90 : null),
      });
    }
  }
  return (
    <div className="reality-table-wrap">
      <table className="reality-table reality-compare-table">
        <thead>
          <tr>
            <th>Indicator</th>
            {cols.map((c) => (
              <th key={c.key}>{c.title}<br /><small>{c.sub}</small></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const hot = r.exceeds2050 || (observedMode && r.exceedsSameYear);
            return (
              <tr key={r.key} className={hot ? 'exceeds' : ''}>
                <td>
                  <b>{TABLE_LABELS[r.key] || r.label}</b>
                  {r.exceeds2050 && <span className="reality-flag">above 2050 median</span>}
                  {!r.exceeds2050 && observedMode && r.exceedsSameYear && <span className="reality-flag">above same-year forecast</span>}
                </td>
                {cols.map((c) => {
                  const v = c.value(r);
                  const d = c.delta?.(r) ?? null;
                  const p90 = c.tail?.(r) ?? null;
                  return (
                    <td key={c.key} className={`${c.key === 'obs' ? 'obs' : ''} ${c.key === 'f2050' || c.key === 'f2100' ? 'tail' : ''}`}>
                      {c.key === 'obs' ? <span>{fmtMetric(v, r.decimals)}{unitSuffix(r.unit)}</span> : <>{fmtMetric(v, r.decimals)}{unitSuffix(r.unit)}</>}
                      {c.key !== 'obs' && d !== null && (
                        <small className={`reality-delta ${deltaClass(d)}`}>Δ {fmtSigned(d, r.decimals)} vs obs.</small>
                      )}
                      {c.key !== 'obs' && p90 !== null && (
                        <small className="reality-p90">p90 {fmtMetric(p90, r.decimals)}</small>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="reality-table-note">
        Observed {history.observedYear ?? ''}{history.observedYtd ? ` is to date (last day ${history.observedLastDate}); not annualised` : ' is a complete year'}. Δ = observed minus forecast; positive means the observed year was higher than the forecast. Feels-like observed days use daily maximum apparent temperature while projections use a NOAA heat index — similar intent, not identical method. SPEI-12, basin water stress and coastal exposure are not single-year observations and are excluded, not scored as zero.
      </div>
    </div>
  );
}

function YearByYearTable({ history }: { history: HistoryData }) {
  const annual = history.annual || [];
  const avg = history.averages;
  const rows = annual;
  return (
    <div className="reality-year-table-wrap">
      <div className="reality-subhead">YEAR-BY-YEAR OBSERVED VS FORECAST · 2020–{history.endYear}</div>
      <div className="reality-table-wrap">
        <table className="reality-table reality-year-table">
          <thead>
            <tr>
              <th>Year</th>
              <th>Observed<br /><small>days ≥35°C</small></th>
              <th>Same-year forecast<br /><small>days ≥35°C (Δ)</small></th>
              <th>2050 forecast<br /><small>days ≥35°C (Δ)</small></th>
              <th>Hottest day<br /><small>observed</small></th>
              <th>Days ≥30°C<br /><small>obs / fcst</small></th>
              <th>Rain / 5-day<br /><small>observed</small></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const o35 = a.observed.hd35 ?? null;
              const s35 = a.forecastSameYear.hd35 ?? null;
              const f35 = a.forecast2050.hd35 ?? null;
              const dSame = a.deviationsSameYear.hd35 ?? null;
              const d50 = a.deviations2050.hd35 ?? null;
              const hotSame = a.exceedsSameYear.includes('hd35');
              const hot50 = a.exceeds2050.includes('hd35');
              const selected = a.year === history.observedYear;
              return (
                <tr key={a.year} className={`${selected ? 'year-selected' : ''} ${hot50 || hotSame ? 'exceeds' : ''}`}>
                  <td>
                    <b>{a.year}</b>{a.ytd ? <small className="reality-ytd"> to date ({a.lastDate ? a.lastDate.slice(5) : '—'})</small> : null}
                    {selected && <span className="reality-flag selected-flag">selected</span>}
                  </td>
                  <td className="obs"><span>{fmtDays(o35)}</span></td>
                  <td>
                    {fmtDays(s35)}
                    {dSame !== null && <small className={`reality-delta ${deltaClass(dSame)}`}>Δ {fmtSigned(dSame, 0)}</small>}
                  </td>
                  <td>
                    {fmtDays(f35)}
                    {d50 !== null && <small className={`reality-delta ${deltaClass(d50)}`}>Δ {fmtSigned(d50, 0)}</small>}
                    {hot50 && <span className="reality-flag">above 2050</span>}
                  </td>
                  <td>{fmtMetric(a.max, 1)}°C</td>
                  <td>{fmtDays(a.observed.hd30)} / {fmtDays(a.forecastSameYear.hd30)}</td>
                  <td>{fmtMetric(a.observed.pr, 0)} mm / {fmtMetric(a.observed.rx5day, 0)} mm</td>
                </tr>
              );
            })}
            {avg && avg.period && (
              <tr className="reality-avg-row">
                <td><b>Average {avg.period}</b><small> complete years</small></td>
                <td className="obs"><span>{fmtMetric(avg.observed.hd35, 1)}</span></td>
                <td>
                  {fmtMetric(avg.forecastSameYears.hd35, 1)}
                  {avg.observed.hd35 !== null && avg.forecastSameYears.hd35 !== null && (
                    <small className={`reality-delta ${deltaClass(avg.observed.hd35 - avg.forecastSameYears.hd35)}`}>Δ {fmtSigned(avg.observed.hd35 - avg.forecastSameYears.hd35, 1)}</small>
                  )}
                </td>
                <td>
                  {fmtMetric(history.forecast2050.hd35, 1)}
                  {avg.observed.hd35 !== null && history.forecast2050.hd35 !== null && (
                    <small className={`reality-delta ${deltaClass(avg.observed.hd35 - history.forecast2050.hd35)}`}>Δ {fmtSigned(avg.observed.hd35 - history.forecast2050.hd35, 1)}</small>
                  )}
                </td>
                <td>—</td>
                <td>{fmtMetric(avg.observed.hd30, 1)} / {fmtMetric(avg.forecastSameYears.hd30, 1)}</td>
                <td>{fmtMetric(avg.observed.pr, 0)} mm / {fmtMetric(avg.observed.rx5day, 0)} mm</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="reality-table-note">
        Same-year forecast = the {history.scenarioCode} CMIP6 multi-model median interpolated to that observed year (1995–2014 baseline blended toward the 2020–2039 window for 2020–2026) — not a seasonal forecast. 2050 forecast = 2040–2059 median. Years or values where observed exceeds the 2050 median are flagged; * current year is observed to {history.observedLastDate || 'date'} and excluded from the complete-year average.
      </div>
    </div>
  );
}

export function RealityCheck({ report }: { report: Report }) {
  const o = report.observed;
  const history = report.history || o?.history || null;
  if (!o) return null;

  if (!o.ok) {
    return (
      <section className="block reality-block" id="sec-reality" aria-label="Observed heat reality check">
        <div className="eyebrow">OBSERVED 2020–2026 HISTORY · COMPARED WITH PROJECTIONS</div>
        <h3 className="section-title">The median is not a ceiling.</h3>
        <div className="reality-unavailable">
          <Info size={14} /> Observed 2020–2026 history is unavailable for this point ({o.error || 'no data'}). {report.meta.dataMode === 'observed' ? 'The projection context is shown, not an observed value.' : 'The projections stand, but no observed comparison could be loaded.'}
        </div>
      </section>
    );
  }

  const latest = o.latest!;
  const rows = (o.rows || []).filter((r) => !r.observedOnly);
  const obs33 = (o.rows || []).find((r) => r.key === 'hd33')?.observed ?? latest.days33;
  const hist = (o.years || []).slice(-9);
  const maxDays = Math.max(10, ...hist.map((y) => y.days30));
  const exceeds = new Set(o.exceedsKeys || []);
  const compareLabel = `${o.compareYear ?? latest.year}${o.compareYtd ? ' YTD' : ''}`;
  const latestLabel = `${latest.year}${latest.ytd ? ` (to ${latest.lastDate})` : ''}`;
  const observedMode = history?.mode === 'observed' || report.meta.dataMode === 'observed';
  const title = observedMode
    ? `Observed ${report.meta.year}: what actually happened vs forecast`
    : '2020–2026 observed history vs the forecast';
  const avgHd35 = history?.deviations?.find((d) => d.key === 'hd35') || null;
  const latestDev = history?.rows?.find((r) => r.key === 'hd35') || null;

  return (
    <section className="block reality-block" id="sec-reality" aria-label="Observed history and forecast comparison">
      <div className="eyebrow">
        {observedMode ? `OBSERVED HISTORY · ${report.meta.year} VS ${report.meta.scenarioCode} FORECAST` : `OBSERVED 2020–${history?.endYear ?? 2026} · COMPARED WITH ${report.meta.scenarioCode} PROJECTION`}
      </div>
      <h3 className="section-title">{title}</h3>
      <p className="section-desc">
        {observedMode
          ? `This is the actual ${report.meta.year} reanalysis record at this point — one observed year of weather, not a 20-year median. Compare it with the same-year and 2050 forecasts; the table shows how far the observed record sits above or below the model path.`
          : `Projections are 20-year, multi-model medians on a coarse grid — not a forecast for one summer and not an upper limit. Here is what this point actually recorded in 2020–${history?.endYear ?? 2026}, compared with same-year and 2050 forecasts.`}
      </p>

      {o.alert && (
        <div className={`reality-alert ${o.alertLevel === 'warn' ? 'warn' : 'ok'}`}>
          {o.alertLevel === 'warn' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{o.alert}</span>
        </div>
      )}

      {history?.headline && (
        <div className="reality-headline">
          <b>Pattern over complete observed years</b>
          <span>{history.headline}</span>
        </div>
      )}

      {avgHd35 && (
        <div className="reality-compare-cards" aria-label="Days at or above 35 degrees Celsius: observed average versus forecasts">
          <div className="rcc-card obs">
            <small>OBSERVED {history?.averages?.period || 'AVG'}</small>
            <b>{fmtMetric(avgHd35.observedAvg, 1)}<em> days/yr</em></b>
            <span>actual ≥35°C days averaged over complete observed years</span>
          </div>
          <div className="rcc-card">
            <small>SAME-YEAR FORECAST AVG</small>
            <b>{fmtMetric(avgHd35.forecastSameAvg, 1)}<em> days/yr</em></b>
            <span>CMIP6 median for those same years · <strong className={deltaClass(avgHd35.diffSame)}>Δ {fmtSigned(avgHd35.diffSame, 1)}</strong></span>
          </div>
          <div className="rcc-card">
            <small>2050 FORECAST · {history?.scenarioCode}</small>
            <b>{fmtMetric(avgHd35.forecast2050, 1)}<em> days/yr</em></b>
            <span>{avgHd35.yearsAbove2050.length ? `observed already above 2050 median in ${avgHd35.yearsAbove2050.length} of ${avgHd35.completeYears.length} complete years` : 'observed average still below 2050 median'} · <strong className={deltaClass(avgHd35.diff2050)}>Δ {fmtSigned(avgHd35.diff2050, 1)}</strong></span>
          </div>
        </div>
      )}

      <div className="reality-obs-head">
        <div className="reality-obs-main">
          <div className="reality-obs-label">OBSERVED · {observedMode ? latestLabel.toUpperCase() : `LATEST · ${latestLabel.toUpperCase()}`}</div>
          <div className="reality-obs-big">
            <b>{fmtDays(latest.days35)}</b>
            <span>days ≥35°C</span>
          </div>
          <div className="reality-obs-chips">
            <span><b>{fmtDays(latest.days30)}</b> ≥30°C</span>
            <span><b>{fmtDays(latest.days33)}</b> ≥33°C</span>
            <span className={exceeds.has('hd35') || (latestDev?.exceeds2050 ?? false) ? 'hot' : ''}><b>{fmtDays(latest.days35)}</b> ≥35°C</span>
            <span><b>{fmtDays(latest.days40)}</b> ≥40°C</span>
            {latest.feel35 !== null && latest.feel35 !== undefined && <span><b>{fmtDays(latest.feel35)}</b> feel ≥35°C</span>}
            {latest.tr !== null && latest.tr !== undefined && <span><b>{fmtDays(latest.tr)}</b> tropical nights</span>}
            {latest.tas !== null && latest.tas !== undefined && <span>mean <b>{fmtMetric(latest.tas, 1)}°C</b></span>}
            {latest.pr !== null && latest.pr !== undefined && <span>rain <b>{fmtMetric(latest.pr, 0)} mm</b></span>}
            {latest.rx5day !== null && latest.rx5day !== undefined && <span>5-day rain <b>{fmtMetric(latest.rx5day, 0)} mm</b></span>}
            <span>hottest <b>{fmtMetric(latest.max, 1)}°C</b></span>
          </div>
        </div>
        {o.recentAvg && (
          <div className="reality-obs-avg">
            <div className="reality-obs-label">{o.recentAvg.period} AVERAGE</div>
            <div><b>{o.recentAvg.days30}</b> days ≥30°C</div>
            <div><b>{o.recentAvg.days35}</b> days ≥35°C</div>
            {o.recentAvg.feel39 !== null && o.recentAvg.feel39 !== undefined && <div><b>{o.recentAvg.feel39}</b> feel ≥39°C</div>}
            {o.recentAvg.tr !== null && o.recentAvg.tr !== undefined && <div><b>{o.recentAvg.tr}</b> tropical nights</div>}
            <div><b>{o.recentAvg.pr}</b> mm rain</div>
          </div>
        )}
      </div>

      {report.swings && <WeatherSwings report={report} />}

      {history ? (
        <>
          <MainComparisonTable history={history} />
          <YearByYearTable history={history} />
        </>
      ) : (
        <div className="reality-table-wrap">
          <table className="reality-table">
            <thead>
              <tr>
                <th>Threshold</th>
                <th>Observed<br /><small>{compareLabel}</small></th>
                <th>Projected median<br /><small>{o.projected?.year} · {o.projected?.scenarioCode || report.meta.scenarioCode}</small></th>
                <th>Hot-tail models<br /><small>{o.projected?.year} · 90th pct</small></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={exceeds.has(r.key) ? 'exceeds' : ''}>
                  <td>
                    <b>{r.label}</b>
                    {exceeds.has(r.key) && <span className="reality-flag">observed above median</span>}
                  </td>
                  <td className="obs"><span>{fmtDays(r.observed)}</span></td>
                  <td>{fmtDays(r.projectedMedian)}</td>
                  <td className="tail">{fmtDays(r.projectedHotTail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="reality-table-note">
            Observed ≥33°C days: <b>{fmtDays(obs33)}</b> in {compareLabel} <span>(no separate ≥33°C projection grid; the models track ≥30/35/40°C)</span>
          </div>
        </div>
      )}

      {hist.length > 0 && (
        <div className="reality-history">
          <div className="reality-history-head">
            <span>DAYS ≥30°C BY YEAR · OBSERVED {hist[0].year}–{hist[hist.length - 1].year}</span>
            <small>Open-Meteo archive · inner bar = days ≥35°C</small>
          </div>
          <div className="reality-bars" role="img" aria-label="Observed days above 30 degrees Celsius by year, with days above 35 degrees highlighted">
            {hist.map((h) => {
              const outer = Math.max(4, (h.days30 / maxDays) * 100);
              const inner = h.days30 > 0 ? Math.min(100, (h.days35 / h.days30) * 100) : 0;
              return (
                <div
                  key={h.year}
                  className={`rb-col ${h.ytd ? 'ytd' : ''} ${h.year === report.meta.year ? 'selected' : ''}`}
                  title={`${h.year}${h.ytd ? ' (to ' + h.lastDate + ')' : ''}: ${h.days30} days ≥30°C, ${h.days33} ≥33°C, ${h.days35} ≥35°C, hottest ${h.max.toFixed(1)}°C`}
                >
                  <span className="rb-val">{h.days30}</span>
                  <div className="rb-track">
                    <span style={{ height: `${outer}%` }}>
                      <i style={{ height: `${inner}%` }} />
                    </span>
                  </div>
                  <small>{String(h.year).slice(2)}{h.ytd ? '*' : ''}</small>
                </div>
              );
            })}
          </div>
          <div className="rb-legend">
            <span><i className="rb-swatch all" /> Days ≥30°C</span>
            <span><i className="rb-swatch hot" /> of which ≥35°C</span>
            <small>* year to date · selected year outlined</small>
          </div>
        </div>
      )}

      <div className="reality-why">
        <div className="reality-why-title">Why observed and forecast can diverge</div>
        <ul>
          {(o.why || []).map((w, i) => <li key={i}>{w}</li>)}
        </ul>
      </div>

      <div className="evidence-note">
        <Info size={13} />
        <span>
          {o.note}{' '}
          <a href={o.url || 'https://open-meteo.com/en/docs/historical-weather-api'} target="_blank" rel="noreferrer" className="text-link inline">
            Open-Meteo historical archive <ArrowUpRight size={12} />
          </a>
        </span>
      </div>
    </section>
  );
}
