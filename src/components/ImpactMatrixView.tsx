import type { ComponentType } from 'react';
import {
  ArrowUpRight, Droplets, Globe2, Info, ShieldAlert, Snowflake, ThermometerSun, Users, Wallet, Waves, Wheat, Zap,
} from 'lucide-react';
import type { AxisAgent, AxisMatrixData } from '../types';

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

const fmtScore = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(Math.round(v)));

function AgentCard({ a }: { a: AxisAgent }) {
  const Icon = AXIS_ICONS[a.key] || Globe2;
  const c = col(a.level);
  return (
    <article className="axis-agent" style={{ ['--ac' as string]: c }}>
      <div className="aa-head">
        <div className="aa-title">
          <span className="aa-icon"><Icon size={18} strokeWidth={2.2} /></span>
          <div>
            <div className="aa-agent">{a.agent.toUpperCase()}</div>
            <h4>{a.title}</h4>
          </div>
        </div>
        <div className="aa-score-box">
          <b style={{ color: c }}>{Math.round(a.score)}<small>/100</small></b>
          <span style={{ color: c, borderColor: `${c}66` }}>{a.level}</span>
        </div>
      </div>
      <div className="aa-chips">
        <span>Confidence: <b>{a.confidence}</b></span>
        <span>Data basis: <b>{a.basis}</b></span>
      </div>
      <div className="aa-metrics">
        {a.metrics.map((m, i) => (
          <div key={i} className="aa-metric">
            <span>{m.label}</span>
            <b>{m.value}</b>
            {m.note && <small>{m.note}</small>}
          </div>
        ))}
      </div>
      <div className="aa-estimate">
        <div className="aa-est-label">{a.estimate.label}</div>
        <div className="aa-est-value" style={{ color: c }}>{a.estimate.value}</div>
        <p className="aa-est-context">{a.estimate.context}</p>
      </div>
      <p className="aa-detail">{a.detail}</p>
      <div className="aa-sources">
        <span>Agent sources:</span>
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
      <div className="eyebrow">COUNTRY × AXIS IMPACT MATRIX · TEN AXIS AGENTS</div>
      <h3 className="section-title">What this country faces — axis by axis.</h3>
      <p className="section-desc">
        Every axis has its own research agent. Each one starts from this country's real indicators (World Bank), adds the local climate projections for {c.name} in {m.year || ''}, and turns them into an impact estimate with a score, a confidence level and its sources. Where a country indicator is missing, the agent says it is using an income-group or regional proxy.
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

        <div className="mx-table-caption">Country × axis matrix — score 0–100, higher = more exposed or lower capacity</div>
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
                            <b style={{ color: cc }}>{fmtScore(cell?.score)}{cell?.proxied ? '*' : ''}</b>
                            <small style={{ color: cc }}>{cell?.level || '—'}</small>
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
          <span><b>Country column</b> = this place's axis agents for {m.year || 'the selected year'} ({m.scenarioCode || 'selected pathway'}), combining country indicators with local climate projections.</span>
          <span><b>Region / income / world columns</b> = static baseline averages from country indicators only (no climate layer).</span>
          <span><b>*</b> = country indicator missing; an income-group or regional proxy was used instead.</span>
          <span>Scores are screening indices, not probabilities or measured outcomes; higher scores mean more exposure or lower adaptive capacity.</span>
        </div>

        <div className="mx-agents-title">WHAT EACH AXIS AGENT FOUND</div>
        <div className="mx-agents">
          {m.agents.map((a) => <AgentCard key={a.key} a={a} />)}
        </div>

        <div className="evidence-note">
          <Info size={14} />
          <span>{m.note}</span>
        </div>
        <div className="sys-sources">
          <a href={m.source.url} target="_blank" rel="noreferrer">{m.source.label} <ArrowUpRight size={12} /></a>
          <a href="https://github.com/asahinyener/how-screwed/blob/main/research/COUNCIL_REVIEW.md" target="_blank" rel="noreferrer">Research council review — modelling decisions & caveats <ArrowUpRight size={12} /></a>
        </div>
      </div>
    </section>
  );
}
