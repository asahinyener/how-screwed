import { useState } from 'react';
import { CloudRain, Droplets, Info, Sun, ThermometerSun, Waves } from 'lucide-react';
import type { Hazard, Stat } from '../types';
import { bigDecimals, fmt, fmtSigned, hazardColor, isWorseChange, levelColor, rangeText, scoreRounded, unitLabel } from '../lib/format';
import { hazardLead, sanitizeScoreCopy } from '../lib/physical';

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  heat: ThermometerSun,
  dry: Sun,
  water: Droplets,
  wet: CloudRain,
  coastal: Waves,
};

const KICKERS: Record<string, string> = {
  heat: 'How it cooks',
  dry: 'How it dries',
  water: 'Why supply runs short',
  wet: 'How it floods',
  coastal: 'How the sea gets in',
};

function DeltaChip({ stat }: { stat: Stat }) {
  if (stat.delta === null || stat.delta === undefined || Math.abs(stat.delta) < 1e-9) return null;
  if (stat.key === 'elev' || stat.key === 'coastDist' || stat.key === 'slr' || stat.key === 'slr2100') return null;
  const worse = isWorseChange(stat);
  const text =
    stat.key === 'spei12' || stat.key === 'tas'
      ? `${fmtSigned(stat.delta, stat.decimals)}${stat.key === 'tas' ? '°C' : ''}`
      : `${fmtSigned(stat.delta, stat.decimals)}${stat.unit === '%' ? ' pts' : ''}`;
  return <span className={`delta-chip ${worse ? 'worse' : 'better'}`}>{text}</span>;
}

function StatRow({ stat }: { stat: Stat }) {
  const range = rangeText(stat.range, stat.decimals);
  const isScoreLike = stat.key === 'spei12';
  const value = stat.value;
  return (
    <div className="stat-row">
      <div className="stat-label">
        {stat.label}
        {stat.note && <span className="stat-note">{stat.note}</span>}
      </div>
      <div className="stat-value-line">
        <span className="stat-value">
          {value === null ? (stat.note ? '—' : '—') : fmt(value, stat.decimals)}
          {value !== null && stat.unit && stat.unit !== 'days/yr' && stat.unit !== 'nights/yr' && stat.unit !== 'mm/yr' ? <em>{stat.unit === '' ? '' : ` ${stat.unit}`}</em> : null}
        </span>
        {stat.percentChange !== null && (
          <span className={`pct-chip ${stat.percentChange < 0 ? 'down' : stat.percentChange > 0 ? 'up' : ''}`}>{fmtSigned(stat.percentChange, 0)}%</span>
        )}
        <DeltaChip stat={stat} />
      </div>
      <div className="stat-sub">
        {stat.base !== null && stat.base !== undefined && (
          <span>
            was {fmt(stat.base, stat.decimals)}
            {isScoreLike && value !== null && stat.base > value ? <em className="stat-arrow"> → drier</em> : null}
          </span>
        )}
        {range && <span>model range {range}</span>}
      </div>
    </div>
  );
}

export function HazardCard({ hazard, rank, year }: { hazard: Hazard; rank: number; year?: number }) {
  const [showAll, setShowAll] = useState(false);
  const color = hazardColor(hazard.key);
  const Icon = ICONS[hazard.key] || Info;
  const compact = hazard.score === null || (hazard.key === 'coastal' && hazard.applicable === false);
  const stats = hazard.stats || [];
  const visible = showAll ? stats : stats.slice(0, 4);
  const hiddenCount = stats.length - visible.length;
  const decimals = bigDecimals(hazard.key);
  const big = hazard.bigStat;
  const lead = hazardLead(hazard, year);
  const evidence = hazard.evidenceNote
    ? sanitizeScoreCopy(hazard.evidenceNote.replace(/CMIP6 multi-model spread:[^.]*\.\s*/i, ''))
    : null;

  if (compact) {
    return (
      <article className={`hazard-card compact ${hazard.key}`} style={{ ['--hcolor' as string]: color }}>
        <div className="hazard-top">
          <div className="hazard-id">
            <span className="hazard-rank">{String(rank).padStart(2, '0')}</span>
            <span className="hazard-icon">
              <Icon size={18} strokeWidth={2.2} />
            </span>
            <div>
              <div className="hazard-title-row">
                <h4>{hazard.title}</h4>
                <span className="soft-chip">{hazard.level === 'Not observed' ? 'Not observed' : hazard.key === 'coastal' ? 'Outside low-lying coastal band' : 'No basin data'}</span>
              </div>
              <p className="hazard-headline">{hazard.headline}</p>
            </div>
          </div>
          {hazard.key === 'coastal' && lead.value !== '—' && (
            <div className="hazard-phys" style={{ color }}>
              <span className="hazard-phys-num">{lead.value}</span>
              <span className="hazard-phys-unit">m SLR<br />by {year ?? ''}</span>
            </div>
          )}
        </div>
        {big && hazard.key === 'coastal' && (
          <div className="compact-slr">
            <span className="compact-slr-num">+{fmt(big.value, 2)} m</span>
            <span className="compact-slr-label">{big.label}</span>
          </div>
        )}
        <p className="mechanism">{hazard.mechanism}</p>
      </article>
    );
  }

  const showBigStat = Boolean(big && big.value !== null && (hazard.key === 'heat' || hazard.key === 'dry'));

  return (
    <article className={`hazard-card ${hazard.key}`} style={{ ['--hcolor' as string]: color }}>
      <div className="hazard-top">
        <div className="hazard-id">
          <span className="hazard-rank">{String(rank).padStart(2, '0')}</span>
          <span className="hazard-icon">
            <Icon size={18} strokeWidth={2.2} />
          </span>
          <div>
            <div className="hazard-title-row">
              <h4>{hazard.title}</h4>
              <span className="hazard-level" style={{ color: levelColor(hazard.level), borderColor: `${levelColor(hazard.level)}55` }}>
                {hazard.level}
              </span>
            </div>
            <p className="hazard-headline">{hazard.headline}</p>
          </div>
        </div>
        <div className="hazard-phys" style={{ color }}>
          <span className="hazard-phys-num">{lead.value}</span>
          <span className="hazard-phys-unit">{lead.unit}</span>
        </div>
      </div>

      {lead.range && (
        <div className="score-range-note">Model range: {lead.range} {lead.unit}</div>
      )}

      {showBigStat && big && (
        <div className="big-stat">
          <span className="big-stat-num">
            {big.value === null ? '—' : fmt(big.value, decimals)}
            {big.unit && <em>{big.unit === '%' ? '%' : ` ${unitLabel(big.unit)}`}</em>}
          </span>
          <span className="big-stat-label">{big.label}</span>
        </div>
      )}

      <div className="stat-grid">
        {visible.map((s) => (
          <div key={s.key} className={`stat-cell ${visible.length % 2 === 1 && s === visible[visible.length - 1] ? 'wide' : ''}`}>
            <StatRow stat={s} />
          </div>
        ))}
      </div>
      {stats.length > 4 && (
        <button className="more-stats" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer metrics' : `Show all metrics (+${hiddenCount})`}
        </button>
      )}

      <div className="mechanism-block">
        <div className="mechanism-kicker">
          <span style={{ background: color }} />
          {KICKERS[hazard.key]}
        </div>
        <p className="mechanism">{hazard.mechanism}</p>
      </div>

      {evidence && (
        <div className="evidence-note">
          <Info size={13} />
          <span>{evidence}</span>
        </div>
      )}

      <details className="score-disclosure hazard-index-disclosure">
        <summary>Screening index — secondary transparency</summary>
        <p>
          {hazard.title} screening index {scoreRounded(hazard.score)}/100 ({hazard.level}
          {hazard.low !== null && hazard.high !== null ? `; CMIP6 model spread ${scoreRounded(hazard.low)}–${scoreRounded(hazard.high)}/100` : ''}).
          Physical units above are the primary readout.
        </p>
      </details>
    </article>
  );
}
