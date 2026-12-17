import { useState } from 'react';
import { CloudRain, Droplets, Info, Sun, ThermometerSun, Waves } from 'lucide-react';
import type { Hazard, Stat } from '../types';
import { bigDecimals, fmt, fmtSigned, hazardColor, isWorseChange, levelColor, rangeText, scoreRounded, unitLabel } from '../lib/format';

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
          {value === null ? '—' : fmt(value, stat.decimals)}
          {stat.unit && stat.unit !== 'days/yr' && stat.unit !== 'nights/yr' && stat.unit !== 'mm/yr' ? <em>{stat.unit === '' ? '' : ` ${stat.unit}`}</em> : null}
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
        {range && <span>model spread {range}</span>}
      </div>
    </div>
  );
}

export function HazardCard({ hazard, rank }: { hazard: Hazard; rank: number }) {
  const [showAll, setShowAll] = useState(false);
  const color = hazardColor(hazard.key);
  const Icon = ICONS[hazard.key] || Info;
  const compact = hazard.score === null || (hazard.key === 'coastal' && hazard.applicable === false);
  const stats = hazard.stats || [];
  const visible = showAll ? stats : stats.slice(0, 4);
  const hiddenCount = stats.length - visible.length;
  const decimals = bigDecimals(hazard.key);
  const big = hazard.bigStat;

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
                <span className="soft-chip">{hazard.key === 'coastal' ? 'Not a coastal hotspot' : 'No basin data'}</span>
              </div>
              <p className="hazard-headline">{hazard.headline}</p>
            </div>
          </div>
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
        <div className="hazard-score" style={{ color }}>
          <span className="hazard-score-num">{scoreRounded(hazard.score)}</span>
          <span className="hazard-score-den">/100</span>
        </div>
      </div>

      <div className="score-bar">
        <span style={{ width: `${Math.max(2, Math.min(100, hazard.score || 0))}%`, background: color }} />
        {hazard.low !== null && hazard.high !== null && (
          <i
            className="score-range"
            style={{ left: `${Math.max(0, hazard.low)}%`, width: `${Math.max(1.5, Math.min(100, hazard.high) - Math.max(0, hazard.low))}%` }}
            title={`Model spread: ${scoreRounded(hazard.low)}–${scoreRounded(hazard.high)}`}
          />
        )}
      </div>
      {hazard.low !== null && hazard.high !== null && (
        <div className="score-range-note">CMIP6 model spread: {scoreRounded(hazard.low)}–{scoreRounded(hazard.high)} / 100</div>
      )}

      {big && (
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

      {hazard.evidenceNote && (
        <div className="evidence-note">
          <Info size={13} />
          <span>{hazard.evidenceNote}</span>
        </div>
      )}
    </article>
  );
}
