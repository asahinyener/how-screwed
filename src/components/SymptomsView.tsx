import { useMemo } from 'react';
import type { ComponentType } from 'react';
import {
  ArrowUpRight, BellRing, CloudRain, Droplets, Flame, Info, ListChecks, MapPin, Play, Sun, ThermometerSun, TrendingDown, TrendingUp, Zap,
} from 'lucide-react';
import type { SymptomDef, SymptomsData } from '../types';
import {
  END_YEAR, START_YEAR, displaySymptomDescription, displayThresholdText, firstCrossingYear, formatAreaMkm2, formatNumber, formatSymptomValue,
  symptomCountAtYear, yearIndex,
} from '../lib/symptoms';

const ICONS: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  heat: ThermometerSun,
  humid: Droplets,
  heat40: Flame,
  drought: Sun,
  flood: CloudRain,
  wildfire: Flame,
  localHeat: ThermometerSun,
  localRain: CloudRain,
  extreme: Zap,
  migOut: TrendingDown,
  migIn: TrendingUp,
};
const iconFor = (s: SymptomDef) => ICONS[s.icon] || BellRing;

function GlobalTimelineChart({ data, filter, year, onYearChange }: {
  data: SymptomsData; filter: Record<string, boolean>; year: number; onYearChange: (y: number) => void;
}) {
  const enabled = data.symptoms.filter((s) => filter[s.key] !== false);
  const W = 900, H = 236, L = 48, R = 14, T = 16, B = 34;
  const plotW = W - L - R, plotH = H - T - B;
  const bins = [];
  for (let k = 0; k < 15; k++) {
    const start = START_YEAR + k * 5;
    const end = k === 14 ? END_YEAR : Math.min(END_YEAR, start + 4);
    const i0 = start - START_YEAR;
    const i1 = end - START_YEAR;
    bins.push({ start, end, i0, i1 });
  }
  const values = bins.map((b) => {
    let count = 0;
    let totalArea = 0;
    const crossed: string[] = [];
    const per: Record<string, number> = {};
    for (const s of enabled) {
      const arr = data.byYear[s.key]?.newAreaMkm2 || [];
      let sum = 0;
      for (let i = b.i0; i <= b.i1; i++) sum += arr[i] || 0;
      per[s.key] = sum;
      totalArea += sum;
      if (sum > 0) { count += 1; crossed.push(s.title); }
    }
    return { ...b, count, totalArea, crossed, per };
  });
  const niceMax = Math.max(1, ...values.map((v) => v.count));
  const binW = plotW / bins.length;
  const yOf = (v: number) => T + plotH - (v / niceMax) * plotH;
  const step = niceMax <= 5 ? 1 : Math.ceil(niceMax / 4);
  const tickVals: number[] = [];
  for (let v = 0; v <= niceMax; v += step) tickVals.push(v);
  if (tickVals[tickVals.length - 1] !== niceMax) tickVals.push(niceMax);
  const ticks = tickVals;
  const chartYear = Math.max(START_YEAR, Math.min(END_YEAR, year));
  const yearX = L + ((chartYear - START_YEAR) / (END_YEAR - START_YEAR)) * plotW;

  return (
    <div className="sx-chart-wrap">
      <div className="sx-chart-head">
        <span className="sx-chart-title">CHECKED SYMPTOMS NEWLY CROSSING · COUNT PER 5 YEARS</span>
        <span className="sx-chart-hint">Click a bar to jump the timeline · each checked symptom counted once; thresholds overlap</span>
      </div>
      <svg className="sx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Global symptom timeline chart, number of checked symptoms newly crossing thresholds by 5-year period, ${year}`}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={yOf(v)} y2={yOf(v)} stroke="rgba(255,255,255,0.09)" strokeDasharray={i === 0 ? '0' : '2 4'} />
            <text x={L - 8} y={yOf(v) + 4} textAnchor="end" className="sx-axis-text">{String(v)}</text>
          </g>
        ))}
        {values.map((b) => {
          const x = L + (b.start - START_YEAR) / (END_YEAR - START_YEAR) * plotW + 1.5;
          const w = Math.max(8, binW - 3);
          const h = Math.max(0, (b.count / niceMax) * plotH);
          return (
            <g key={b.start} className="sx-bin" onClick={() => onYearChange(b.start)}>
              <title>{`${b.start}–${b.end}: ${b.count} checked symptom${b.count === 1 ? '' : 's'} newly crossing${b.crossed.length ? ` (${b.crossed.slice(0, 4).join(', ')}${b.crossed.length > 4 ? '…' : ''})` : ''}; overlapping land-area sum ${b.totalArea.toFixed(1)} million km²`}</title>
              <rect x={x - 2} y={T - 4} width={w + 4} height={plotH + B - T + 4} fill="transparent" />
              {h > 0 && <rect x={x} y={yOf(b.count)} width={w} height={h} rx={1.5} fill="#d6ff4b" opacity={0.82} />}
            </g>
          );
        })}
        <line x1={yearX} x2={yearX} y1={T - 6} y2={T + plotH} stroke="#ffffff" strokeWidth={1.5} strokeDasharray="4 3" opacity={0.85} />
        <rect x={yearX - 25} y={T - 12} width={50} height={17} rx={5} fill="#f0ecdf" />
        <text x={yearX} y={T} textAnchor="middle" className="sx-year-tag">{chartYear}</text>
        {bins.map((b, i) => (i % 2 === 0 || i === bins.length - 1) && (
          <text key={b.start} x={L + (b.start - START_YEAR) / (END_YEAR - START_YEAR) * plotW + 2} y={H - 10} className="sx-axis-text">{b.start}</text>
        ))}
      </svg>
      <div className="sx-legend">
        {data.symptoms.map((s) => (
          <span key={s.key} className={filter[s.key] === false ? 'off' : ''}>
            <i style={{ background: s.color }} /> {s.title}
          </span>
        ))}
      </div>
    </div>
  );
}

export function SymptomsView({
  data, loading, year, filter, onToggleSymptom, onYearChange, onShowOnMap, scenarioCode, historyEndYear = 2026,
}: {
  data: SymptomsData | null; loading?: boolean; year: number;
  filter: Record<string, boolean>;
  onToggleSymptom: (key: string) => void;
  onYearChange: (y: number) => void;
  onShowOnMap: () => void;
  scenarioCode: string;
  historyEndYear?: number;
}) {
  const symByKey = useMemo(() => Object.fromEntries((data?.symptoms || []).map((s) => [s.key, s])), [data]);
  if (!data) {
    return (
      <section className="block symptoms-section" id="sec-symptoms" aria-label="Global symptoms and timeline">
        <div className="eyebrow">HOW COOKED? · GLOBAL SYMPTOM CHECKLIST &amp; TIMELINE</div>
        <h3 className="section-title">Watch damage thresholds pop up around the world.</h3>
        <p className="section-desc">
          Loading the global symptom checklist and timeline (11 thresholds on the 0.5° world grid, including local-relative heat/rain and wildfire-weather screening) for {scenarioCode}…
        </p>
        <div className="sx-card sx-loading">
          <BellRing size={18} />
          <span>{loading === false ? 'Global symptom timeline is unavailable right now — check the server log and reload.' : 'Fetching the baked global timeline from the local server…'}</span>
        </div>
      </section>
    );
  }

  const projectionYear = Math.max(START_YEAR, Math.min(END_YEAR, year));
  const idx = yearIndex(projectionYear);
  const beforeProjection = year < START_YEAR;
  const observedRangeYear = year <= historyEndYear;
  const enabled = data.symptoms.filter((s) => filter[s.key] !== false);
  const activeCount = enabled.filter((s) => (data.byYear[s.key]?.cells?.[idx] || 0) > 0).length;
  const enabledEvents = data.events.filter((e) => filter[e.symptomKey] !== false);
  const recentList = beforeProjection ? [] : enabledEvents
    .filter((e) => e.firstYear <= projectionYear)
    .sort((a, b) => b.firstYear - a.firstYear || b.severity - a.severity)
    .slice(0, 6);
  const next = enabledEvents
    .filter((e) => (beforeProjection ? e.firstYear >= START_YEAR : e.firstYear > projectionYear))
    .sort((a, b) => a.firstYear - b.firstYear || b.severity - a.severity)
    .slice(0, 6);
  const recentLabel = beforeProjection
    ? `PROJECTED TIMELINE STARTS AT ${START_YEAR} — SELECTED ${year} IS OBSERVED HISTORY`
    : recentList.some((e) => e.firstYear > START_YEAR)
    ? `LATEST POPUPS ON THE MAP · NEWEST CROSSINGS UP TO ${projectionYear}`
    : `ALREADY CROSSED AT THE ${START_YEAR} START`;

  return (
    <section className="block symptoms-section" id="sec-symptoms" aria-label="Global symptoms and timeline">
      <div className="eyebrow">HOW COOKED? · GLOBAL SYMPTOM CHECKLIST &amp; TIMELINE</div>
      <h3 className="section-title">Watch damage thresholds pop up around the world.</h3>
      <p className="section-desc">
        Each symptom is a threshold applied to every land cell on the 0.5° world grid. As the projected timeline plays from {START_YEAR}, a cell pops up on the map in the year its median projection first crosses that threshold. Tick or untick symptoms to choose what appears on the map (or use <b>Hide all</b> / <b>Show all</b>); counts below cover <b>all grid cells</b>, while the map plots a representative set of popups <b>balanced across affected world regions and crossing-year bands</b> (not proportional to cell counts, and only at mapped land/nearby-settlement locations that open a valid place dossier). The first six are absolute danger/weather screening thresholds; <b>Local extreme heat</b> (TX95p ≥60 days/yr) and <b>Extreme-rain intensification</b> (R95p ≥1.25× and +10 mm vs local 1995–2014) are complementary local-relative indicators because absolute thresholds can leave temperate/high-latitude places looking blank on a median path. Blank does not mean safe. <b>Observed 2020–{historyEndYear} actuals are not projected symptom crossings</b> — see the Reality check; the global map shows projected popups from {historyEndYear + 1} after the observed window.
      </p>

      <div className="sx-card">
        <div className="sx-topbar">
          <div className="sx-top-main">
            <div className="sx-kicker">GLOBAL PROJECTION TIMELINE · {projectionYear} · {data.scenarioCode} ({scenarioCode === data.scenarioCode ? data.scenarioName : scenarioCode})</div>
            <div className="sx-bigline">
              <b>{activeCount} of {enabled.length}</b> checked symptoms active by {projectionYear}
              <span>· {formatNumber(enabledEvents.filter((e) => e.firstYear <= projectionYear).length)} representative popups on map · {data.meta.landCells.toLocaleString('en-US')} land cells monitored</span>
            </div>
            {observedRangeYear && (
              <div className="sx-observed-note">
                Selected year {year} is an observed-history year — see the Reality check for actual 2020–{historyEndYear} heat &amp; rain. This panel is the projected threshold timeline starting {START_YEAR}; the global map shows projected popups from {historyEndYear + 1} (after the observed window).
              </div>
            )}
          </div>
          <button className="sx-play-btn" onClick={onShowOnMap} title={`Jump to ${historyEndYear + 1}+ on the map to play projected symptom crossings`}>
            <Play size={15} fill="currentColor" /> Play projections on map
          </button>
        </div>

        <GlobalTimelineChart data={data} filter={filter} year={year} onYearChange={onYearChange} />

        <div className="sx-timeline-scale" role="group" aria-label="Jump to year">
          {[2025, 2040, 2050, 2060, 2070, 2080, 2090, 2100].map((y) => (
            <button key={y} className={y === year ? 'active' : ''} onClick={() => onYearChange(y)}>{y}</button>
          ))}
        </div>

        <div className="sx-checklist-head">
          <div className="sx-kicker">HOW COOKED? SYMPTOM CHECKLIST — TICK TO SHOW ON THE GLOBAL MAP</div>
          <div className="sx-check-actions">
            <button onClick={() => data.symptoms.forEach((s) => { if (filter[s.key] === false) onToggleSymptom(s.key); })}>Show all</button>
            <button onClick={() => data.symptoms.forEach((s) => { if (filter[s.key] !== false) onToggleSymptom(s.key); })}>Hide all</button>
            <span>·</span>
            <span>{enabled.length} of {data.symptoms.length} checked</span>
          </div>
        </div>

        <div className="sx-checklist">
          {data.symptoms.map((s) => {
            const Icon = iconFor(s);
            const on = filter[s.key] !== false;
            const stat = symptomCountAtYear(data, s.key, projectionYear);
            const first = firstCrossingYear(data, s.key);
            return (
              <article key={s.key} className={`sx-sym ${on ? 'on' : 'off'}`} style={{ ['--sxc' as string]: s.color }}>
                <label className="sx-sym-head">
                  <input type="checkbox" checked={on} onChange={() => onToggleSymptom(s.key)} aria-label={`Show ${s.title} on the map`} />
                  <span className="sx-sym-icon"><Icon size={18} strokeWidth={2.2} /></span>
                  <span className="sx-sym-title">
                    <b>{s.title}</b>
                    <em>{displayThresholdText(s)}</em>
                  </span>
                  <span className={`sx-sym-status ${stat.active ? 'hit' : ''}`}>{stat.active ? (first === START_YEAR ? 'already crossed' : `crossed ${first}`) : 'not yet crossed'}</span>
                </label>
                <div className="sx-sym-stats">
                  <div><span>Land area hit by {projectionYear}</span><b>{stat.areaMkm2 > 0 ? formatAreaMkm2(stat.areaMkm2) : '0'}</b></div>
                  <div><span>Countries hit by {projectionYear}</span><b>{formatNumber(stat.countries)}</b></div>
                  <div><span>Grid cells hit by {projectionYear}</span><b>{formatNumber(stat.cells)}</b></div>
                </div>
                <p className="sx-sym-desc">{displaySymptomDescription(s)}</p>
                <div className="sx-sym-source">
                  {s.source}
                  {' '}
                  {s.sources.map((src) => (
                    <a key={src.url} href={src.url} target="_blank" rel="noreferrer">{src.label} <ArrowUpRight size={11} /></a>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        <div className="sx-events">
          <div className="sx-events-col">
            <div className="sx-subhead"><BellRing size={14} /> {recentLabel}</div>
            {recentList.length ? recentList.map((e) => {
              const s = symByKey[e.symptomKey];
              const Icon = iconFor(s);
              return (
                <button key={e.id} className="sx-event" onClick={() => onYearChange(e.firstYear)} title={`Jump to ${e.firstYear}`}>
                  <span className="sx-ev-year">{e.firstYear}</span>
                  <span className="sx-ev-icon" style={{ color: s.color }}><Icon size={14} /></span>
                  <span className="sx-ev-text">
                    <b>{s.title} · {e.country}</b>
                    <em>{formatSymptomValue(s, e, year)} · {ss(e.lat, e.lon)}</em>
                  </span>
                </button>
              );
            }) : <p className="sx-empty">No checked-symptom popup has crossed yet by {year}. Press play on the map or jump to a later year.</p>}
          </div>
          <div className="sx-events-col">
            <div className="sx-subhead"><MapPin size={14} /> NEXT POPUPS ON THE TIMELINE</div>
            {next.length ? next.map((e) => {
              const s = symByKey[e.symptomKey];
              const Icon = iconFor(s);
              return (
                <button key={e.id} className="sx-event" onClick={() => onYearChange(e.firstYear)} title={`Jump to ${e.firstYear}`}>
                  <span className="sx-ev-year">{e.firstYear}</span>
                  <span className="sx-ev-icon" style={{ color: s.color }}><Icon size={14} /></span>
                  <span className="sx-ev-text">
                    <b>{s.title} · {e.country}</b>
                    <em>{formatSymptomValue(s, e, e.firstYear)} · {ss(e.lat, e.lon)}</em>
                  </span>
                </button>
              );
            }) : <p className="sx-empty">All representative checked-symptom popups have already crossed by {year}.</p>}
          </div>
        </div>

        <div className="sx-how">
          <div className="sx-subhead"><ListChecks size={14} /> WHAT THE CHECKLIST MEANS</div>
          <p>
            These are <b>screening/local-relative symptoms</b> — threshold summaries on ~50 km model cells, not records of damages, deaths or probabilities. Crossing year is the first interpolated year where the 20-year multi-model median crosses the threshold. Each symptom uses its own archive: CMIP6 medians for heat, heat index, SPEI-12 and 5-day rain; the app’s Extreme Weather Index for extreme-weather load (including a low-likelihood AMOC watch); and Groundswell for internal migration to 2050 (net climate-driven population change versus a no-climate world, covering 112 countries).
          </p>
          <p>
            Counts are grid cells, countries and land area — <b>not people</b>. Local medians can miss single heatwaves and city heat islands; Groundswell only measures internal movement inside 112 low- and middle-income countries to 2050, so high-income countries have no internal-migration symptom here. At 2100 under SSP5-8.5, about 46% of land cells cross at least one of the six physical thresholds (31% by 2050); 21 countries/territories — including the UK, Ireland, the Nordics, the Baltics and Belgium — never cross any on the median path, so their symptom layer is blank even though their systemic and human-toll risk is high. Use this as a global warning radar, then open a place dossier for local detail and sources.
          </p>
          <div className="sx-source-links">
            {Object.entries(data.meta.sources || {}).map(([key, src]) => (
              <a key={key} href={src.url} target="_blank" rel="noreferrer">{src.label} <ArrowUpRight size={11} /></a>
            ))}
            <a href={data.meta.sources?.cckp?.url || 'https://climateknowledgeportal.worldbank.org/'} target="_blank" rel="noreferrer">Method &amp; limits</a>
          </div>
        </div>
      </div>
    </section>
  );
}

function ss(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
}
