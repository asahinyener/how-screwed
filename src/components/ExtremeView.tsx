import { ArrowRight, CloudLightning, Flame, Info, Layers, Snowflake, ThermometerSun, Waves, Wind } from 'lucide-react';
import type { ExtremeComponent, ExtremeData } from '../types';
import { levelColor } from '../lib/format';
import { extremeLead, extremeStatsFor, sanitizeScoreCopy } from '../lib/physical';

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  heat: ThermometerSun, wildfire: Flame, rain: CloudLightning, cyclone: Wind, amoc: Snowflake,
};
const COLORS: Record<string, string> = { heat: '#ff7a3d', wildfire: '#ff5b3d', rain: '#6c8cff', cyclone: '#63d4f2', amoc: '#9cc9ff' };

function fmtStat(v: number | null, d: number, unit: string): string {
  if (v === null || v === undefined) return '—';
  return `${Number(v).toFixed(d)}${unit ? (unit === '%/yr' || unit === '%' ? unit : ` ${unit}`) : ''}`;
}

function compStatText(c: ExtremeComponent | undefined, label: string): string {
  const s = c?.stats?.find((x) => x.label === label);
  if (!s || s.value === null || s.value === undefined) return '—';
  return fmtStat(Number(s.value), s.decimals, s.unit);
}

export function ExtremeView({ extreme, onShowOnMap }: { extreme: ExtremeData; onShowOnMap?: () => void }) {
  const e = extreme;
  const col = levelColor(e.level);
  const comps = [...e.components].sort((a, b) => b.score - a.score);
  const lead = extremeLead(e);
  const heat = extremeStatsFor(e, 'heat');
  const rain = extremeStatsFor(e, 'rain');
  const cyclone = extremeStatsFor(e, 'cyclone');
  const amoc = extremeStatsFor(e, 'amoc');
  const physicals: { label: string; value: string }[] = [
    { label: 'Days ≥35°C', value: compStatText(heat, 'Days above 35°C') },
    { label: 'Days ≥40°C', value: compStatText(heat, 'Days above 40°C') },
    { label: 'Days feeling ≥39°C', value: compStatText(heat, 'Days that feel ≥39°C') },
    { label: 'Heaviest 5-day rain', value: compStatText(rain, 'Heaviest 5-day rain') },
    { label: 'Heaviest 1-day rain', value: compStatText(rain, 'Heaviest 1-day rain') },
  ];
  if (cyclone?.active) {
    physicals.push({ label: 'Cat 1+ storm chance', value: compStatText(cyclone, 'Cat 1+ storm chance, SSP2-4.5 2035–2064') });
  }
  if (amoc?.active) {
    physicals.push({ label: 'AMOC collapse watch', value: `${amoc.level} band (watch, not a probability)` });
  }
  return (
    <section className="block extreme-section" id="sec-extreme" aria-label="Extreme weather events">
      <div className="eyebrow">EXTREME WEATHER &amp; TIPPING POINTS</div>
      <h3 className="section-title">The weather gets weirder — not just warmer</h3>
      <p className="section-desc">
        A second, separate screening view for acute extremes and high-impact wildcards: heatwaves, wildfire weather, extreme rainfall, tropical cyclones and — for Europe and the US Northeast coast — the AMOC collapse watch. It is not part of the direct local physical hazard view. It also drives the global <b>Extreme</b> map layer — switch to it to watch danger spots spread across the timeline movie.
      </p>
      {onShowOnMap && (
        <button className="text-link extreme-map-link" onClick={onShowOnMap}>
          <Layers size={13} /> Show the global Extreme Weather layer <ArrowRight size={13} />
        </button>
      )}
      <div className="extreme-card">
        <div className="extreme-head">
          <div>
            <div className="mig-panel-label">EXTREME WEATHER · {{ ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0', ssp585: 'SSP5-8.5' }[e.scenario] || e.scenario}</div>
            <div className="extreme-score-row">
              <div className="extreme-score" style={{ color: col }}>{e.level}</div>
              <div>
                <div className="extreme-level">{lead.plain}</div>
                <div className="extreme-sub">extreme-weather band · combined extreme heat, wildfire weather, heavy rain, cyclones{amoc?.active ? ' and AMOC watch' : ''}{lead.drivers.length ? ` · active: ${lead.drivers.slice(0, 3).join(', ')}` : ''}</div>
              </div>
            </div>
            <div className="extreme-physicals" aria-label="Extreme weather physical indicators">
              {physicals.map((p) => (
                <span key={p.label}><small>{p.label}</small><b>{p.value}</b></span>
              ))}
            </div>
          </div>
          <div className="extreme-events">
            {e.events.length === 0 ? (
              <span className="extreme-chip low">No extreme driver above alert threshold</span>
            ) : (
              e.events.slice(0, 4).map((ev) => (
                <span key={ev.key} className="extreme-chip" style={{ color: levelColor(ev.level), borderColor: `${levelColor(ev.level)}55` }}>
                  {ev.label} · {ev.level}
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
                    <small>{c.active ? `${c.level} band · ${c.weightPct}% weight` : `${c.level} band · watch not active here`}</small>
                  </div>
                  <span className="ec-level" style={{ color: c.active ? color : '#7d8983' }}>{c.level}</span>
                </div>
                {c.stats.length > 0 && (
                  <div className="ec-stats">
                    {c.stats.map((s, i) => (
                      <div key={i}><span>{s.label}</span><b>{fmtStat(s.value, s.decimals, s.unit)}</b></div>
                    ))}
                  </div>
                )}
                <p className="ec-mech">{c.mechanism}</p>
                {c.note && <div className="ec-note">{sanitizeScoreCopy(c.note)}</div>}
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
