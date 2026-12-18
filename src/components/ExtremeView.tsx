import { ArrowRight, CloudLightning, Flame, Info, Layers, Snowflake, ThermometerSun, Waves, Wind } from 'lucide-react';
import type { ExtremeData } from '../types';
import { hazardColor, levelColor, scoreRounded } from '../lib/format';

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  heat: ThermometerSun, wildfire: Flame, rain: CloudLightning, cyclone: Wind, amoc: Snowflake,
};
const COLORS: Record<string, string> = { heat: '#ff7a3d', wildfire: '#ff5b3d', rain: '#6c8cff', cyclone: '#63d4f2', amoc: '#9cc9ff' };

function fmtStat(v: number | null, d: number, unit: string): string {
  if (v === null || v === undefined) return '—';
  return `${Number(v).toFixed(d)}${unit ? (unit === '%/yr' || unit === '%' ? unit : ` ${unit}`) : ''}`;
}

export function ExtremeView({ extreme, onShowOnMap }: { extreme: ExtremeData; onShowOnMap?: () => void }) {
  const e = extreme;
  const col = levelColor(e.level);
  const comps = [...e.components].sort((a, b) => b.score - a.score);
  return (
    <section className="block extreme-section" id="sec-extreme" aria-label="Extreme weather events index">
      <div className="eyebrow">EXTREME WEATHER &amp; TIPPING POINTS</div>
      <h3 className="section-title">The weather gets weirder — not just warmer</h3>
      <p className="section-desc">
        A second, separate index for acute extremes and high-impact wildcards: heatwaves, wildfire weather, extreme rainfall, tropical cyclones and — for Europe and the US Northeast coast — the AMOC collapse watch. It is not part of the direct local physical hazard index. It also drives the global <b>Extreme</b> map layer — switch to it to watch danger spots spread across the timeline movie.
      </p>
      {onShowOnMap && (
        <button className="text-link extreme-map-link" onClick={onShowOnMap}>
          <Layers size={13} /> Show the global Extreme Weather layer <ArrowRight size={13} />
        </button>
      )}
      <div className="extreme-card">
        <div className="extreme-head">
          <div>
            <div className="mig-panel-label">EXTREME WEATHER INDEX · {{ ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0', ssp585: 'SSP5-8.5' }[e.scenario] || e.scenario}</div>
            <div className="extreme-score-row">
              <div className="extreme-score" style={{ color: col }}>{scoreRounded(e.index)}<small>/100</small></div>
              <div>
                <div className="extreme-level" style={{ color: col }}>{e.level} extreme-weather load</div>
                <div className="extreme-sub">65% weighted blend + 35% worst component{e.components.some((c) => c.key === 'amoc' && c.active) ? ' · AMOC watch active' : ''}</div>
              </div>
            </div>
          </div>
          <div className="extreme-events">
            {e.events.length === 0 ? (
              <span className="extreme-chip low">No high-scoring extreme component</span>
            ) : (
              e.events.slice(0, 4).map((ev) => (
                <span key={ev.key} className="extreme-chip" style={{ color: levelColor(ev.level), borderColor: `${levelColor(ev.level)}55` }}>
                  {ev.label} · {scoreRounded(ev.score)}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="extreme-grid">
          {comps.map((c) => {
            const Icon = ICONS[c.key] || ThermometerSun;
            const color = COLORS[c.key] || '#f4df5a';
            return (
              <article key={c.key} className={`extreme-comp ${c.active ? '' : 'inactive'}`} style={{ ['--ecolor' as string]: color }}>
                <div className="ec-head">
                  <span className="ec-icon"><Icon size={16} strokeWidth={2.2} /></span>
                  <div className="ec-title">
                    <b>{c.title}</b>
                    <small>{c.active ? `${c.weightPct}% weight` : 'watch not active here'}</small>
                  </div>
                  <span className="ec-score" style={{ color: c.active ? color : '#7d8983' }}>{scoreRounded(c.score)}<small>/100</small></span>
                </div>
                <div className="ec-bar"><span style={{ width: `${Math.max(2, Math.min(100, c.score))}%`, background: c.active ? color : '#55615b' }} /></div>
                {c.stats.length > 0 && (
                  <div className="ec-stats">
                    {c.stats.map((s, i) => (
                      <div key={i}><span>{s.label}</span><b>{fmtStat(s.value, s.decimals, s.unit)}</b></div>
                    ))}
                  </div>
                )}
                <p className="ec-mech">{c.mechanism}</p>
                {c.note && <div className="ec-note">{c.note}</div>}
              </article>
            );
          })}
        </div>
        <div className="evidence-note">
          <Info size={13} />
          <span>{e.note} {e.evidenceNote}</span>
        </div>
      </div>
    </section>
  );
}
