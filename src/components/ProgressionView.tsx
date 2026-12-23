import type { ComponentType } from 'react';
import { BookOpen, Check, CloudRain, Droplets, Film, Share2, Sparkles, Sun, ThermometerSun, Users, Waves, Wind } from 'lucide-react';
import type { ProgressionChapter, ProgressionData, Report } from '../types';
import { chapterDisplay, physicalProgressionSummary } from '../lib/physical';

const PILLAR_LABEL: Record<string, string> = {
  start: 'Starting point', heat: 'Heat', dry: 'Drying', water: 'Water stress', wet: 'Rain & rivers',
  coastal: 'Coastal exposure', extreme: 'Extreme weather', migration: 'Migration horizon',
};
const PILLAR_COLOR: Record<string, string> = {
  start: '#d6ff4b', heat: '#ff7a3d', dry: '#e0a84b', water: '#63c7f2', wet: '#6c8cff',
  coastal: '#4fd8e8', extreme: '#ff5e7a', migration: '#ff6f8e',
};
const PILLAR_ICON: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  start: Sparkles, heat: ThermometerSun, dry: Sun, water: Droplets, wet: CloudRain,
  coastal: Waves, extreme: Wind, migration: Users,
};

function targetYear(c: ProgressionChapter): number {
  if (c.kind === 'start') return 2025;
  if (c.kind === 'horizon') return 2050;
  if (c.already) return 2025;
  return Math.max(2025, Math.min(2100, c.year));
}
function tailLine(c: ProgressionChapter): string | null {
  if (!c.tailPct || c.already) return null;
  if (c.tailOnly) return 'Hot-tail only — the median path never crosses this by 2100.';
  const label = c.tailLabel || (c.tailPct === 'p90' ? 'Hot-tail model (90th pct)' : 'Risk-tail model (10th pct)');
  if (c.tailYear === null || c.tailYear === undefined) return `${label}: does not cross by 2100.`;
  if (c.tailYear <= 2025) return `${label}: already crossed in 2025.`;
  return `${label}: crosses in ${c.tailYear}.`;
}

export function ProgressionList({ progression, selectedYear, onYearChange, interactive = true, report }: {
  progression: ProgressionData;
  selectedYear: number;
  onYearChange?: (y: number) => void;
  interactive?: boolean;
  report?: Report | null;
}) {
  return (
    <ol className="prog-list">
      {progression.chapters.map((c) => {
        const ahead = !c.already && c.kind !== 'start' && c.kind !== 'horizon' && c.year > selectedYear;
        const color = PILLAR_COLOR[c.pillar] || '#f4df5a';
        const Icon = PILLAR_ICON[c.pillar] || Sparkles;
        const tgt = targetYear(c);
        const isViewing = selectedYear === tgt;
        const tail = tailLine(c);
        const disp = chapterDisplay(c, report);
        const small = c.kind === 'start' ? 'start' : c.kind === 'horizon' ? 'horizon' : c.already ? 'already' : c.tailOnly ? 'hot tail' : ahead ? 'ahead' : 'passed';
        return (
          <li
            key={c.id}
            className={`prog-item kind-${c.kind} ${ahead ? 'ahead' : ''} ${c.already ? 'already' : ''} ${c.tailOnly ? 'tail-only' : ''}`}
            style={{ ['--pcolor' as string]: color }}
          >
            <div className="prog-year">
              <b>{c.kind === 'start' ? '2025' : c.already ? 'NOW' : c.year}</b>
              <small>{small}</small>
            </div>
            <div className="prog-rail">
              <span className="prog-icon"><Icon size={13} strokeWidth={2.3} /></span>
            </div>
            <div className="prog-body">
              <div className="prog-top">
                <span className="prog-pillar">{PILLAR_LABEL[c.pillar] || c.pillar}{c.tailOnly ? ' · p90 only' : ''}</span>
                <div className="prog-top-right">
                  {c.level && c.pillar !== 'migration' && (
                    <span className="prog-level" style={{ color, borderColor: `${color}55` }}>{c.level}</span>
                  )}
                  {interactive && onYearChange && (
                    <button
                      className="prog-jump"
                      onClick={() => onYearChange(tgt)}
                      disabled={isViewing}
                      title={isViewing ? 'Already viewing this year' : `Set the report and map to ${tgt}`}
                    >
                      {isViewing ? 'viewing' : `inspect ${tgt}`}
                    </button>
                  )}
                </div>
              </div>
              <div className="prog-title">{disp.title}</div>
              {disp.metricLine && <div className="prog-metric">{disp.metricLine}</div>}
              <p className="prog-detail">{disp.detail}</p>
              {tail && <div className="prog-tail">{tail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

interface Props {
  progression: ProgressionData;
  selectedYear: number;
  shared: boolean;
  onYearChange: (y: number) => void;
  onShare: () => void;
  onOpenStory: () => void;
  onOpenClip?: () => void;
  report?: Report | null;
}

export function ProgressionView({ progression, selectedYear, shared, onYearChange, onShare, onOpenStory, onOpenClip, report }: Props) {
  const p = progression;
  return (
    <section className="block progression-block" id="sec-progression" aria-label="How this place fares over time">
      <div className="eyebrow">HOW {p.place.toUpperCase()} FARES · {p.scenarioCode}</div>
      <h3 className="section-title">How this place fares over time</h3>
      <p className="section-desc">
        A chaptered story of how this point progresses under <b>{p.scenarioName.toLowerCase()}</b> ({p.scenarioCode}), from the 2025 starting point through the first years each pressure becomes an issue, to the 2050 migration horizon. Dates marked <i>now</i> are already true in 2025; chapters after your selected year ({selectedYear}) are dimmed. Click any chapter to inspect that year. Observed 2020–2026 actuals are compared with the forecasts in the Reality check; this progression is scenario context.
      </p>
      <p className="prog-summary">{physicalProgressionSummary(p, report)}</p>
      <div className="prog-actions">
        <button className="prog-action primary" onClick={onShare} title="Copy a link that opens this place with its full progression story">
          {shared ? <Check size={13} /> : <Share2 size={13} />}
          {shared ? 'Link copied' : 'Share this progression'}
        </button>
        <button className="prog-action" onClick={onOpenStory}>
          <BookOpen size={13} /> Open story view
        </button>
        {onOpenClip && (
          <button className="prog-action" onClick={onOpenClip}>
            <Film size={13} /> Watch the clip
          </button>
        )}
        <span className="prog-actions-hint">The link restores this place, your selected year and the full observed 2020–2026 + projected 2025–2100 progression.</span>
      </div>
      <ProgressionList progression={p} selectedYear={selectedYear} onYearChange={onYearChange} report={report} />
      <div className="chart-foot th-foot">
        Chapters combine physical threshold crossings (CMIP6 median and p90/p10 model tails), hazard-level transitions, the Extreme Weather Index, and Groundswell / UN DESA migration horizons. Chapter titles are editorial labels; the metric and driver are shown on every chapter. Scenario-conditional screening, not a single-year forecast.
      </div>
    </section>
  );
}
