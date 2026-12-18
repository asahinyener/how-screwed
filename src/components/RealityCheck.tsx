import { AlertTriangle, ArrowUpRight, CheckCircle2, Info } from 'lucide-react';
import type { Report } from '../types';

function fmtDays(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const v = Number(n);
  if (Math.abs(v) < 10 && Math.abs(v - Math.round(v)) > 0.05) return v.toFixed(1);
  return String(Math.round(v));
}

export function RealityCheck({ report }: { report: Report }) {
  const o = report.observed;
  if (!o) return null;

  if (!o.ok) {
    return (
      <section className="block reality-block" id="sec-reality" aria-label="Observed heat reality check">
        <div className="eyebrow">REALITY CHECK · OBSERVED VS PROJECTED</div>
        <h3 className="section-title">The median is not a ceiling.</h3>
        <div className="reality-unavailable">
          <Info size={14} /> Recent observed heat check unavailable for this point ({o.error || 'no data'}). The projections stand, but no observed comparison could be loaded.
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
  const proj = o.projected;
  const latestLabel = `${latest.year}${latest.ytd ? ` (to ${latest.lastDate})` : ''}`;

  return (
    <section className="block reality-block" id="sec-reality" aria-label="Observed heat reality check">
      <div className="eyebrow">REALITY CHECK · OBSERVED VS PROJECTED</div>
      <h3 className="section-title">The median is not a ceiling.</h3>
      <p className="section-desc">
        Projections above are <b>20-year, multi-model medians</b> on a coarse grid — not a forecast for one summer, and not an upper limit. Here is what this point actually recorded in recent years, next to the selected projection and its hotter model tail.
      </p>

      {o.alert && (
        <div className={`reality-alert ${o.alertLevel === 'warn' ? 'warn' : 'ok'}`}>
          {o.alertLevel === 'warn' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{o.alert}</span>
        </div>
      )}

      <div className="reality-obs-head">
        <div className="reality-obs-main">
          <div className="reality-obs-label">OBSERVED · {latestLabel.toUpperCase()}</div>
          <div className="reality-obs-big">
            <b>{fmtDays(latest.days30)}</b>
            <span>days ≥30°C</span>
          </div>
          <div className="reality-obs-chips">
            <span><b>{fmtDays(latest.days33)}</b> ≥33°C</span>
            <span className={exceeds.has('hd35') ? 'hot' : ''}><b>{fmtDays(latest.days35)}</b> ≥35°C</span>
            <span><b>{fmtDays(latest.days40)}</b> ≥40°C</span>
            <span>hottest <b>{latest.max.toFixed(1)}°C</b></span>
          </div>
        </div>
        {o.recentAvg && (
          <div className="reality-obs-avg">
            <div className="reality-obs-label">{o.recentAvg.period} AVERAGE</div>
            <div><b>{o.recentAvg.days30}</b> days ≥30°C</div>
            <div><b>{o.recentAvg.days33}</b> days ≥33°C</div>
            <div><b>{o.recentAvg.days35}</b> days ≥35°C</div>
          </div>
        )}
      </div>

      <div className="reality-table-wrap">
        <table className="reality-table">
          <thead>
            <tr>
              <th>Threshold</th>
              <th>Observed<br /><small>{compareLabel}</small></th>
              <th>Projected median<br /><small>{proj?.year} · {proj?.scenarioCode || report.meta.scenarioCode}</small></th>
              <th>Hot-tail models<br /><small>{proj?.year} · 90th pct</small></th>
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

      {hist.length > 0 && (
        <div className="reality-history">
          <div className="reality-history-head">
            <span>DAYS ≥30°C BY YEAR · OBSERVED</span>
            <small>Open-Meteo archive</small>
          </div>
          <div className="reality-bars" role="img" aria-label="Recent observed days above 30 degrees Celsius by year">
            {hist.map((h) => {
              const outer = Math.max(4, (h.days30 / maxDays) * 100);
              const inner = h.days30 > 0 ? Math.min(100, (h.days35 / h.days30) * 100) : 0;
              return (
                <div
                  key={h.year}
                  className={`rb-col ${h.ytd ? 'ytd' : ''}`}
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
            <small>* year to date</small>
          </div>
        </div>
      )}

      <div className="reality-why">
        <div className="reality-why-title">Why a 20-year median can look too mild</div>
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
