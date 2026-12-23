import type { ComponentType } from 'react';
import { ArrowUpRight, Flame, Globe2, Info, Snowflake, Users, Waves, Wheat, Zap } from 'lucide-react';
import type { SystemicData } from '../types';
import { scoreRounded } from '../lib/format';
import { sanitizeScoreCopy } from '../lib/physical';

const LEVEL_COLOR: Record<string, string> = {
  Low: '#7fe3b6',
  Moderate: '#f4df5a',
  High: '#ff9d45',
  'Very high': '#ff5b3d',
  Extreme: '#ff3d8b',
};
const COMP_ICON: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  tipping: Snowflake, food: Wheat, trade: Globe2, compound: Zap, ecosystem: Waves,
};

export function SystemicView({ systemic: s }: { systemic: SystemicData }) {
  const col = LEVEL_COLOR[s.level] || '#ff9d45';
  const modifierText = s.modifierNotes.length
    ? sanitizeScoreCopy(s.modifierNotes.join(' ')).replace(/\s*\(\+?\d+\)\s*/g, ' ')
    : 'shared food, trade, supply-chain and tipping-point exposure';
  return (
    <section className="block systemic-section" id="sec-systemic" aria-label="Global and systemic chain risk">
      <div className="eyebrow">GLOBAL CHAIN RISK · SHARED WORLDWIDE EXPOSURE</div>
      <h3 className="section-title">Locally mild can still be globally cooked.</h3>
      <p className="section-desc">
        Local hazard only measures what happens in this place's own climate. It does not count the worldwide systems this place depends on: imported food, global trade, supply chains, finance, conflict and distant tipping points. This separate shared-worldwide exposure is assessed at <b>~{s.warmingC.toFixed(1)}°C of warming</b>. It is not a local probability of collapse.
      </p>

      <div className="sys-card">
        <div className="sys-head">
          <div>
            <div className="sys-kicker">GLOBAL CHAIN RISK · SHARED WORLDWIDE · ~{s.warmingC.toFixed(1)}°C WARMING</div>
            <div className="sys-score-row">
              <div className="sys-score" style={{ color: col }}>{s.level}</div>
              <div>
                <div className="sys-level" style={{ color: col }}>{s.level} shared chain-risk band</div>
                <div className="sys-sub">
                  Driven by about {s.warmingC.toFixed(1)}°C of global warming plus place exposure: {modifierText.trim()}. A shared worldwide screening band, not a local probability{s.floor ? `; a late-century floor applies` : ''}.
                </div>
              </div>
            </div>
          </div>
          <div className="sys-flag" style={{ color: col, borderColor: `${col}55` }}>Shared worldwide</div>
        </div>
        <p className="sys-headline">{sanitizeScoreCopy(s.headline)}</p>
        {s.modifierNotes.length > 0 && (
          <ul className="sys-mods">
            {s.modifierNotes.map((m, i) => <li key={i}><Info size={11} /> {sanitizeScoreCopy(m)}</li>)}
          </ul>
        )}

        {s.corridor?.inbound && (
          <div className="sys-corridor">
            <Users size={14} />
            <span>
              <b>Corridor context · upper bound, not a forecast:</b> {s.corridor.countryName} inbound ceiling ~{(s.corridor.inbound.migrants / 1e6).toFixed(1)} million people by {s.corridor.inbound.dataYear}
              {s.corridor.inbound.shareOfPopulationPct !== null ? ` (≈${s.corridor.inbound.shareOfPopulationPct.toFixed(1)}% of 2024 population)` : ''} along existing 2024 diaspora ties{s.corridor.inbound.topOrigins.length ? ` — top corridors: ${s.corridor.inbound.topOrigins.map((o) => `${o.name} (${(o.potential / 1e6).toFixed(1)} million)`).join(', ')}` : ''}. Assumes every projected internal climate migrant could move abroad and fixed 2024 diaspora shares; ignores policy, cost and future corridors.
              {s.corridor.world ? ` High-income countries host ${s.corridor.world.highIncomeSharePct.toFixed(0)}% of the world's ${(s.corridor.world.stock2024 / 1e6).toFixed(0)} million international migrants (UN DESA 2024).` : ''}
            </span>
          </div>
        )}

        {s.ukExposure && (
          <div className="sys-uk">
            <div className="sys-subhead">UK-SPECIFIC EXPOSURE CHANNELS</div>
            <div className="sys-uk-grid">
              <div><b>~{s.ukExposure.foodImportsPct}%</b><span>of UK food is imported by value (60% production-to-supply, 2025) — exposed to global breadbasket and price shocks; all rice, 84% of fruit, 47% of fresh veg imported</span></div>
              <div><b>{s.ukExposure.tradeAtRisk}</b><span>UK trade at risk annually from climate shocks (Oxford ECI 2025)</span></div>
              <div><b>{s.ukExposure.portLosses}</b><span>annual UK trade losses from climate-related port interruptions</span></div>
              <div><b>{s.ukExposure.supplyShockGdp}</b><span>from a major natural-capital supply-chain shock (scenario)</span></div>
            </div>
            <div className="sys-uk-chips">
              <span><b>{s.ukExposure.suppliersPct}%</b> of food/feed/drink imports from five countries</span>
              <span><b>{s.ukExposure.shortStraitsPct}%</b> of import volume via the Short Straits (42% of dairy &amp; eggs)</span>
              <span><b>~{s.ukExposure.fertiliserImportsPct}%</b> of fertiliser demand imported</span>
            </div>
            <p className="sys-uk-note">{s.ukExposure.amocArable}. {s.ukExposure.note}</p>
            {s.ukExposure.sheffieldContext && <p className="sys-uk-shef">{s.ukExposure.sheffieldContext}</p>}
          </div>
        )}

        <div className="sys-subhead">FIVE PARTS OF GLOBAL RISK — EACH WITH A CONFIDENCE LEVEL</div>
        <div className="sys-components">
          {s.components.map((c) => {
            const Icon = COMP_ICON[c.key] || Flame;
            const cCol = LEVEL_COLOR[c.level] || '#ff9d45';
            return (
              <article key={c.key} className="sys-comp" style={{ ['--sc' as string]: cCol }}>
                <div className="sys-comp-head">
                  <div className="sys-comp-title">
                    <span className="sys-comp-icon"><Icon size={15} strokeWidth={2.2} /></span>
                    <div>
                      <b>{c.title}</b>
                      <small>Confidence: {c.confidence}</small>
                    </div>
                  </div>
                  <span className="sys-comp-level" style={{ color: cCol, borderColor: `${cCol}55` }}>{c.level} band</span>
                </div>
                <div className="sys-comp-stats">
                  {c.stats.map((st, i) => (
                    <div key={i}>
                      <span>{st.label}</span>
                      <b>{sanitizeScoreCopy(st.value)}</b>
                      {st.note && <small>{sanitizeScoreCopy(st.note)}</small>}
                    </div>
                  ))}
                </div>
                <p className="sys-comp-detail">{sanitizeScoreCopy(c.detail)}</p>
                <div className="sys-comp-source">{c.source}</div>
              </article>
            );
          })}
        </div>

        <div className="sys-metrics">
          <div className="sys-subhead">WHAT HIGH WARMING MEANS WORLDWIDE</div>
          <div className="sys-metrics-grid">
            {s.globalMetrics.map((m, i) => (
              <div key={i} className="sys-metric">
                <span>{m.label}</span>
                <b>{sanitizeScoreCopy(m.value)}</b>
                <small>{sanitizeScoreCopy(m.context)}</small>
                <em>{m.source}</em>
              </div>
            ))}
          </div>
        </div>

        <details className="score-disclosure">
          <summary>Screening band arithmetic — secondary transparency</summary>
          <p>
            Shared-exposure screening band {scoreRounded(s.score)}/100 ({s.level}) at ~{s.warmingC.toFixed(1)}°C warming: warming-linked base {scoreRounded(s.base)}
            {s.modifier !== 0 ? ` ${s.modifier > 0 ? '+' : '−'} ${Math.abs(s.modifier)} place modifiers` : ' + no place modifier'}. Ordinal screening band only — not a probability of collapse or conflict.
          </p>
        </details>

        <div className="evidence-note">
          <Info size={13} />
          <span>{sanitizeScoreCopy(s.note)}</span>
        </div>
        <div className="sys-sources">
          {s.sources.map((src) => (
            <a key={src.key} href={src.url} target="_blank" rel="noreferrer">
              {src.label} <ArrowUpRight size={12} />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
