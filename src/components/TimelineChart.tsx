import { useId, useMemo, useState } from 'react';
import type { Report, ScenarioKey, TimelineData } from '../types';
import { physicalDriversInline, tierBandForScore } from '../lib/physical';
import { YEAR_MIN, YEAR_MAX, FALLBACK_HISTORY_END_YEAR, PROJECTION_START_YEAR, clampYear } from '../lib/years';

interface Props {
  timeline: TimelineData;
  scenario: ScenarioKey;
  color: string;
  year: number;
  historyEndYear?: number;
  onYearChange?: (y: number) => void;
  report?: Report | null;
}

const W = 520;
const H = 224;
const M = { top: 18, right: 18, bottom: 30, left: 60 };
const X0 = YEAR_MIN;
const X1 = YEAR_MAX;

function smoothPath(pts: [number, number][]): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d;
}

function interpAt(years: number[], vals: number[], year: number): number {
  if (year <= years[0]) return vals[0];
  for (let i = 0; i < years.length - 1; i++) {
    if (year <= years[i + 1]) {
      const t = (year - years[i]) / (years[i + 1] - years[i] || 1);
      return vals[i] + (vals[i + 1] - vals[i]) * t;
    }
  }
  return vals[vals.length - 1];
}

export function TimelineChart({ timeline, scenario, color, year, historyEndYear = FALLBACK_HISTORY_END_YEAR, onYearChange, report }: Props) {
  const gid = useId().replace(/:/g, '');
  const [hoverYear, setHoverYear] = useState<number | null>(null);
  const refScenario: ScenarioKey = scenario === 'ssp126' ? 'ssp585' : 'ssp126';
  const refVals = refScenario === 'ssp585' ? timeline.high : timeline.low;
  const refLabel = refScenario === 'ssp585' ? 'Very high emissions' : 'Rapid cuts';
  const refColor = refScenario === 'ssp585' ? '#ff6b45' : '#7fe3b6';
  const histEnd = Math.max(X0, Math.min(X1, historyEndYear));
  const curveStart = Math.max(PROJECTION_START_YEAR, Math.min(X1, timeline.years[0] ?? PROJECTION_START_YEAR));

  const xAt = (yr: number) => M.left + ((yr - X0) / (X1 - X0)) * (W - M.left - M.right);
  const yAt = (v: number) => M.top + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - M.top - M.bottom);

  const { selectedPts, refPts, selectedArea, refPath, current, hover } = useMemo(() => {
    const x = (yr: number) => M.left + ((yr - X0) / (X1 - X0)) * (W - M.left - M.right);
    const y = (v: number) => M.top + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - M.top - M.bottom);
    const sPts = timeline.years.map((yr, i) => [x(yr), y(timeline.selected[i])] as [number, number]);
    const rPts = timeline.years.map((yr, i) => [x(yr), y(refVals[i])] as [number, number]);
    const sp = smoothPath(sPts);
    const area = `${sp} L ${x(X1).toFixed(2)} ${y(0).toFixed(2)} L ${x(curveStart).toFixed(2)} ${y(0).toFixed(2)} Z`;
    const cy = Math.max(X0, Math.min(X1, year));
    const curveCy = Math.max(curveStart, cy);
    const cv = interpAt(timeline.years, timeline.selected, curveCy);
    const hy = hoverYear !== null ? Math.max(X0, Math.min(X1, hoverYear)) : null;
    const hCurve = hy !== null ? Math.max(curveStart, hy) : null;
    return {
      selectedPts: sPts,
      refPts: rPts,
      selectedArea: area,
      refPath: smoothPath(rPts),
      current: { x: x(cy), dotX: x(curveCy), y: y(cv), value: cv, year: cy, observed: cy <= histEnd },
      hover: hy !== null ? { x: x(hy), dotX: x(hCurve!), y: y(interpAt(timeline.years, timeline.selected, hCurve!)), value: interpAt(timeline.years, timeline.selected, hCurve!), year: hy, observed: hy <= histEnd } : null,
    };
  }, [timeline, refVals, year, hoverYear, gid, histEnd, curveStart]);

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const yr = X0 + ((px - M.left) / (W - M.left - M.right)) * (X1 - X0);
    if (yr >= X0 && yr <= X1) setHoverYear(Math.max(X0, Math.min(X1, Math.round(yr))));
    else setHoverYear(null);
  };
  const handleClick = () => {
    if (hoverYear !== null && onYearChange) onYearChange(clampYear(hoverYear));
  };

  const dotYears = [2030, 2050, 2070, 2090];
  const active = hover || current;
  const bubbleText = active.observed
    ? `${Math.round(active.year)} · observed (see Reality check)`
    : `${Math.round(active.year)} · ${tierBandForScore(active.value)} band`;
  const bubbleW = Math.max(108, Math.min(260, bubbleText.length * 6.6 + 24));
  const bx = Math.max(M.left + bubbleW / 2, Math.min(W - M.right - bubbleW / 2, active.x));
  const by = Math.max(12, active.y - 34);
  const physicalContext = report ? physicalDriversInline(report) : '';
  const bandTicks = [
    { label: 'Low', mid: 10 },
    { label: 'Moderate', mid: 30 },
    { label: 'High', mid: 50 },
    { label: 'Very high', mid: 70 },
    { label: 'Extreme', mid: 90 },
  ];
  const bandLines = [0, 20, 40, 60, 80];

  return (
    <div className="chart-wrap">
      <div className="chart-head">
        <div>
          <div className="eyebrow">THE TRAJECTORY · LOCAL HAZARD BAND · OBSERVED 2020–{histEnd} + PROJECTED {PROJECTION_START_YEAR}–2100</div>
          <h3 className="section-title">Local hazard band over time, {PROJECTION_START_YEAR} → 2100</h3>
        </div>
        <div className="chart-legend">
          <span className="legend-item">
            <i style={{ background: color }} /> Your pathway
          </span>
          <span className="legend-item">
            <i className="dash" style={{ background: refColor }} /> {refLabel}
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="img"
        aria-label={`Projected local hazard band (Low to Extreme) for the selected pathway and ${refLabel} from ${PROJECTION_START_YEAR} to 2100; observed years 2020–${histEnd} are compared in the Reality check`}
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverYear(null)}
        onClick={handleClick}
      >
        <defs>
          <linearGradient id={`area-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {bandLines.map((v) => (
          <line key={v} x1={M.left} x2={W - M.right} y1={yAt(v)} y2={yAt(v)} className={`grid-line ${v === 0 ? 'base' : ''}`} />
        ))}
        {bandTicks.map((b) => (
          <text key={b.label} x={M.left - 6} y={yAt(b.mid) + 3} textAnchor="end" className="axis-text">
            {b.label}
          </text>
        ))}
        {/* Observed-history band: actual values are compared in the Reality check; the curve is the projection. */}
        <rect
          x={xAt(X0)}
          y={M.top}
          width={Math.max(2, xAt(histEnd) - xAt(X0))}
          height={H - M.top - M.bottom}
          className="chart-observed-band"
        />
        <text x={xAt(X0) + 4} y={M.top + 10} className="chart-observed-label">observed {X0}–{histEnd}</text>
        {[X0, 2050, 2075, 2100].map((yr) => (
          <g key={yr}>
            <line x1={xAt(yr)} x2={xAt(yr)} y1={M.top} y2={H - M.bottom} className="grid-line vert" />
            <text x={xAt(yr)} y={H - 10} textAnchor={yr === X0 ? 'start' : yr === 2100 ? 'end' : 'middle'} className="axis-text">
              {yr}
            </text>
          </g>
        ))}
        <path d={selectedArea} fill={`url(#area-${gid})`} />
        <path d={refPath} fill="none" stroke={refColor} strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" opacity="0.85" />
        <path d={smoothPath(selectedPts)} fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        {dotYears.map((yr) => {
          const v = interpAt(timeline.years, timeline.selected, yr);
          return (
            <g key={yr}>
              <circle cx={xAt(yr)} cy={yAt(v)} r="4.2" fill="#0b0f0e" stroke={color} strokeWidth="2.4" />
            </g>
          );
        })}
        {/* hover / current vertical guide */}
        <line x1={active.x} x2={active.x} y1={M.top} y2={H - M.bottom} className={`cursor-line ${hover ? 'hover' : ''}`} />
        <circle cx={active.dotX} cy={active.y} r="7" fill={color} opacity={active.observed ? 0.1 : 0.22} />
        <circle cx={active.dotX} cy={active.y} r="4.4" fill={color} stroke="#0b0f0e" strokeWidth="2" opacity={active.observed ? 0.45 : 1} />
        <g transform={`translate(${bx - bubbleW / 2}, ${by})`}>
          <rect width={bubbleW} height="26" rx="8" fill="#f3efe4" />
          <text x={bubbleW / 2} y="17" textAnchor="middle" className="chart-bubble">
            {bubbleText}
          </text>
        </g>
        {/* right-end labels */}
        <text x={W - M.right} y={Math.min(H - M.bottom - 4, yAt(timeline.selected[timeline.selected.length - 1]) - 9)} textAnchor="end" className="end-label" fill={color}>
          {tierBandForScore(timeline.selected[timeline.selected.length - 1])}
        </text>
        <text x={W - M.right} y={Math.min(H - M.bottom - 4, yAt(refVals[refVals.length - 1]) + 16)} textAnchor="end" className="end-label muted" fill={refColor}>
          {tierBandForScore(refVals[refVals.length - 1])}
        </text>
      </svg>
      <div className="chart-foot">
        <span>
          Curve shows the local physical hazard band (Low / Moderate / High / Very high / Extreme) from the CMIP6 multi-model median, {PROJECTION_START_YEAR}–2100.
          {physicalContext ? ` At ${report?.meta.year}: ${physicalContext}.` : ''}
          {' '}Observed 2020–{histEnd} actuals are not projected bands — compare them with the same-year, 2050 and 2100 forecasts in the Reality check. Click the chart to jump to a year. Screening band arithmetic stays in the dossier disclosure.
        </span>
      </div>
    </div>
  );
}
