import { Check, Circle, Loader2, TriangleAlert } from 'lucide-react';
import type { WorkflowStep } from '../types';

const HINTS: Record<string, string> = {
  locate: 'Coordinates → country, nearest place, elevation and distance to the coast.',
  climate: 'CMIP6 0.25° multi-model ensemble: 13 indicators × 4 futures × 4 time windows (including days >30°C).',
  observed: 'Open-Meteo Historical Weather API: recent daily max temperature → observed days ≥30/33/35/40°C vs. the projection.',
  water: 'WRI Aqueduct 4.0: withdrawals vs. renewable supply in this sub-basin.',
  river: 'GloFAS v4: ~40 years of daily river discharge at the nearest river cell.',
  migration: 'Groundswell (World Bank) internal migration at this 1/8° cell + UN DESA 2024 corridor proxy for cross-border pressure.',
  coast: 'IPCC AR6 sea level + elevation + coast distance + Aqueduct coastal risk.',
  extreme: 'CHAZ tropical cyclones + wildfire-weather proxy + AMOC collapse watch + extreme-rain/heat scores; powers the Extreme map layer.',
  verdict: 'Weigh five hazard pillars, the Extreme Weather Index, threshold crossings and recent observed heat; attach the receipts.',
};

export function Workflow({ steps, placeHint, picking }: { steps: WorkflowStep[]; placeHint?: string; picking?: boolean }) {
  const total = Math.max(1, steps.length);
  const finished = steps.filter((s) => s.status === 'done' || s.status === 'warn').length;
  const pct = picking ? 4 : Math.max(4, (finished / total) * 100);
  const warnCount = steps.filter((s) => s.status === 'warn').length;
  return (
    <div className="workflow">
      <div className="eyebrow">
        <span className="live-dot" />
        LIVE RESEARCH TRAIL
      </div>
      <h2 className="wf-title">
        {picking ? (
          <>
            Spinning the globe<em>…</em>
          </>
        ) : (
          <>
            Reading the planet for <em>{placeHint || 'this place'}</em>
            <span className="dots">
              <i>.</i>
              <i>.</i>
              <i>.</i>
            </span>
          </>
        )}
      </h2>
      <p className="wf-sub">
        {picking
          ? 'Picking one of 2,000+ cities across six continents. No peeking, no cherry-picking.'
          : `Nine real lookups — not a vibe check. Each step queries a live dataset or projection grid and logs what came back.`}
      </p>
      <div className="wf-progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <ol className="wf-steps">
        {steps.map((s, i) => {
          const status = picking ? 'pending' : s.status;
          return (
            <li key={s.id} className={`wf-step ${status}`}>
              <div className="wf-step-icon">
                {status === 'done' && <Check size={15} strokeWidth={2.8} />}
                {status === 'warn' && <TriangleAlert size={15} strokeWidth={2.4} />}
                {status === 'running' && <Loader2 size={15} className="spin" />}
                {status === 'pending' && <Circle size={9} fill="currentColor" />}
              </div>
              <div className="wf-step-body">
                <div className="wf-step-title">
                  <span className="wf-num">{String(i + 1).padStart(2, '0')}</span>
                  {s.title}
                </div>
                <div className="wf-step-detail">{s.detail || HINTS[s.id] || ''}</div>
              </div>
              <div className="wf-step-meta">
                {status === 'done' && s.ms !== undefined ? (s.cached ? 'cached' : `${s.ms} ms`) : status === 'warn' ? 'skipped' : status === 'running' ? 'working' : ''}
              </div>
            </li>
          );
        })}
      </ol>
      {!picking && (
        <div className="wf-foot">
          <span className="wf-foot-dot" />
          {finished < total
            ? `Working… ${finished}/${total} lookups returned. Real data, real latency.`
            : warnCount > 0
            ? `Done — ${warnCount} lookup${warnCount > 1 ? 's' : ''} unavailable and disclosed in the receipts.`
            : `All ${total} lookups returned. Writing your verdict…`}
        </div>
      )}
    </div>
  );
}
