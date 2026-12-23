import type { ComponentType } from 'react';
import {
  ArrowUpRight, Droplets, Globe2, Info, ShieldAlert, Snowflake, ThermometerSun, Users, Wallet, Waves, Wheat, Zap,
} from 'lucide-react';
import type { ImpactArea, AxisMatrixData } from '../types';
import { areaDisplay, areaEstimateLabel, sanitizeScoreCopy } from '../lib/physical';

const AXIS_ICONS: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  heatHealth: ThermometerSun,
  food: Wheat,
  water: Droplets,
  infrastructure: Zap,
  trade: Globe2,
  conflict: ShieldAlert,
  migration: Users,
  ecosystems: Waves,
  tipping: Snowflake,
  adaptation: Wallet,
};

const LEVEL_COLOR: Record<string, string> = {
  Low: '#7fe3b6', Moderate: '#f4df5a', High: '#ff9d45', 'Very high': '#ff5b3d', Extreme: '#ff3d8b', 'No data': '#8f9994',
};
const col = (level: string) => LEVEL_COLOR[level] || '#ff9d45';

function AreaCard({ a }: { a: ImpactArea }) {
  const Icon = AXIS_ICONS[a.key] || Globe2;
  const c = col(a.level);
  const disp = areaDisplay(a);
  const estLabel = areaEstimateLabel(a);
  const detail = sanitizeScoreCopy(a.detail);
  return (
    <article className="impact-area" style={{ ['--ac' as string]: c }}>
      <div className="aa-head">
        <div className="aa-title">
          <span className="aa-icon"><Icon size={18} strokeWidth={2.2} /></span>
          <div>
            <div className="aa-name">{a.title.toUpperCase()}</div>
            <h4>{a.title}</h4>
          </div>
        </div>
        <div className="aa-score-box">
          <b style={{ color: c }}>{a.level}</b>
          <span style={{ color: c, borderColor: `${c}66` }}>risk band</span>
        </div>
      </div>
      <div className="aa-chips">
        <span>Confidence: <b>{a.confidence}</b></span>
        <span>Data basis: <b>{a.basis}</b></span>
      </div>
      <div className="aa-metrics">
        {disp.metrics.map((m, i) => (
          <div key={i} className="aa-metric">
            <span>{m.label}</span>
            <b>{m.value}</b>
            {m.note && <small>{m.note}</small>}
          </div>
        ))}
      </div>
      <div className="aa-estimate">
        <div className="aa-est-label">{estLabel}</div>
        <div className="aa-est-value" style={{ color: c }}>{disp.estimateValue}</div>
        <p className="aa-est-context">{disp.context}</p>
      </div>
      <p className="aa-detail">{detail}</p>
      <details className="score-disclosure aa-index-disclosure">
        <summary>Screening index — secondary transparency</summary>
        <p>{a.title} screening index {Math.round(a.score)}/100 ({a.level} band). The band and physical indicators above are the primary readout.</p>
      </details>
      <div className="aa-sources">
        <span>Sources:</span>
        {a.sources.map((src) => (
          <a key={src.key || src.url} href={src.url} target="_blank" rel="noreferrer">
            {src.label} <ArrowUpRight size={11} />
          </a>
        ))}
      </div>
    </article>
  );
}

export function ImpactMatrixView({ matrix: m }: { matrix: AxisMatrixData }) {
  const c = m.country;
  return (
    <section className="block matrix-section" id="sec-matrix" aria-label="Country by axis impact matrix">
      <div className="eyebrow">IMPACT MATRIX · TEN AREAS</div>
      <h3 className="section-title">What this country faces — area by area.</h3>
      <p className="section-desc">
        Each of the ten areas is scored by the same fixed rules. The score starts from this country's real indicators (World Bank), adds the local climate projections for {c.name} in {m.year || ''}, and gives a plain risk band, physical indicators, an impact estimate, a confidence level and its sources. Where a country indicator is missing, an income-group or regional average is used and marked.
      </p>

      <div className="mx-card">
        <div className="mx-head">
          <div className="mx-head-main">
            <div className="mx-country-name">{c.name}</div>
            <div className="mx-chips">
              <span><b>Income group:</b> {c.income}</span>
              <span><b>Region:</b> {c.region || 'not mapped'}</span>
              {c.population !== null && <span><b>Population:</b> {(c.population / 1e6).toFixed(1)} million</span>}
              <span><b>Country data coverage:</b> {Math.round((c.dataCoverage || 0) * 100)}%{c.indicatorsYearRange ? ` (${c.indicatorsYearRange})` : ''}</span>
            </div>
          </div>
          <div className="mx-coverage">
            <b>{m.coverage.countryAxes} of {m.coverage.totalAxes}</b>
            <span>axes use country-specific data or local projections</span>
            {m.coverage.proxyAxes > 0 && <em>{m.coverage.proxyAxes} use income/region proxies</em>}
          </div>
        </div>

        <div className="mx-table-caption">Country × axis matrix — risk band; higher = more exposed or lower capacity</div>
        <div className="mx-scroll">
          <table className="mx-table">
            <thead>
              <tr>
                <th>Axis</th>
                {m.columns.map((colDef, i) => (
                  <th key={colDef.key} className={i === 0 ? 'mx-col-country' : ''}>{colDef.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.rows.map((row) => {
                const Icon = AXIS_ICONS[row.key] || Globe2;
                return (
                  <tr key={row.key}>
                    <th scope="row"><span className="mx-axis"><Icon size={15} /> {row.title}</span></th>
                    {m.columns.map((colDef, i) => {
                      const cell = row.cells[colDef.key];
                      const cc = col(cell?.level || 'No data');
                      return (
                        <td key={colDef.key} className={i === 0 ? 'mx-col-country' : ''}>
                          <span className={`mx-cell ${i === 0 ? 'country' : ''}`} title={`${row.title}: ${cell?.level || '—'}${cell?.proxied ? ' (proxy used where country data is missing)' : ''}`}>
                            <b style={{ color: cc }}>{cell?.level || '—'}{cell?.proxied ? '*' : ''}</b>
                            {cell?.proxied && <small style={{ color: cc }}>proxy</small>}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mx-legend">
          <span><b>Country column</b> = this place's scores for {m.year || 'the selected year'} ({m.scenarioCode || 'selected pathway'}), combining country indicators with local climate projections.</span>
          <span><b>Region / income / world columns</b> = static baseline bands from country indicators only (no climate layer).</span>
          <span><b>*</b> = country indicator missing; an income-group or regional proxy was used instead.</span>
          <span>Bands are screening labels, not probabilities or measured outcomes; higher bands mean more exposure or lower adaptive capacity. Screening indices are retained as secondary transparency in each card.</span>
        </div>

        <div className="mx-areas-title">AREA BY AREA</div>
        <div className="mx-areas">
          {m.areas.map((a) => <AreaCard key={a.key} a={a} />)}
        </div>

        <div className="evidence-note">
          <Info size={14} />
          <span>{sanitizeScoreCopy(m.note)}</span>
        </div>
        <div className="sys-sources">
          <a href={m.source.url} target="_blank" rel="noreferrer">{m.source.label} <ArrowUpRight size={12} /></a>
        </div>
      </div>
    </section>
  );
}
