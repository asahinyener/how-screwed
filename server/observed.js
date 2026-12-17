/**
 * Recent observed daily-max temperature reality check via the Open-Meteo Historical Weather API.
 *
 * The app's CMIP6 projections are 20-year multi-model medians on a coarse grid. That is the right
 * tool for long-run risk, but it can look oddly mild next to a single hot summer people just lived
 * through. This step pulls the last ~10 years of daily maximum temperature at the point (reanalysis,
 * ~9–25 km grid) and counts days ≥30/33/35/40°C so the report can show observed vs. projected.
 */
const ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive';
const THRESHOLDS = [30, 33, 35, 40];

function daysInYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
}

export async function fetchObservedHeat(lat, lon, { timeoutMs = 7000, now = new Date() } = {}) {
  const currentYear = now.getUTCFullYear();
  const startYear = currentYear - 10;
  const todayStr = now.toISOString().slice(0, 10);
  const params = new URLSearchParams({
    latitude: String(Number(lat).toFixed(4)),
    longitude: String(Number(lon).toFixed(4)),
    start_date: `${startYear}-01-01`,
    end_date: todayStr,
    daily: 'temperature_2m_max',
    timezone: 'auto',
  });
  const url = `${ENDPOINT}?${params.toString()}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'how-screwed-observed-check' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const times = data?.daily?.time || [];
    const temps = data?.daily?.temperature_2m_max || [];
    if (!times.length) throw new Error('no daily data returned');
    const byYear = new Map();
    for (let i = 0; i < times.length; i++) {
      const date = times[i];
      const t = temps[i];
      if (t === null || t === undefined || Number.isNaN(Number(t))) continue;
      const year = Number(date.slice(0, 4));
      if (!byYear.has(year)) byYear.set(year, { year, days: 0, values: [], lastDate: date });
      const rec = byYear.get(year);
      rec.days += 1;
      rec.values.push(Number(t));
      rec.lastDate = date;
    }
    const years = [...byYear.values()]
      .sort((a, b) => a.year - b.year)
      .map((rec) => {
        const out = { year: rec.year, days: rec.days, lastDate: rec.lastDate, ytd: rec.year === currentYear && rec.days < daysInYear(rec.year) - 1 };
        out.max = round1(Math.max(...rec.values));
        for (const th of THRESHOLDS) out[`days${th}`] = rec.values.filter((v) => v >= th).length;
        return out;
      });
    if (!years.length) throw new Error('no usable temperature values');
    const latest = years[years.length - 1];
    const complete = years.filter((r) => !r.ytd && r.days >= 330);
    const recentComplete = complete.slice(-5);
    const recentAvg = recentComplete.length
      ? {
          years: recentComplete.length,
          period: `${recentComplete[0].year}–${recentComplete[recentComplete.length - 1].year}`,
          days30: round1(recentComplete.reduce((s, r) => s + r.days30, 0) / recentComplete.length),
          days33: round1(recentComplete.reduce((s, r) => s + r.days33, 0) / recentComplete.length),
          days35: round1(recentComplete.reduce((s, r) => s + r.days35, 0) / recentComplete.length),
          days40: round1(recentComplete.reduce((s, r) => s + r.days40, 0) / recentComplete.length),
        }
      : null;
    return {
      ok: true,
      source: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      provider: 'Open-Meteo',
      url: 'https://open-meteo.com/en/docs/historical-weather-api',
      fetchedAt: now.toISOString(),
      startDate: `${startYear}-01-01`,
      endDate: todayStr,
      gridNote: 'Reanalysis grid (~9–25 km), not a city-centre thermometer; local heat islands can be hotter.',
      years,
      latest,
      recentAvg,
      thresholds: THRESHOLDS,
    };
  } catch (e) {
    return {
      ok: false,
      source: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api',
      error: e?.name === 'TimeoutError' ? 'timed out' : e?.message || String(e),
      fetchedAt: new Date().toISOString(),
    };
  }
}

function round1(x) {
  return Math.round((Number(x) + Number.EPSILON) * 10) / 10;
}

export function observedStepDetail(obs) {
  if (!obs?.ok) {
    return { status: 'warn', detail: `Recent observed heat check unavailable (${obs?.error || 'no data'}) — projection shown without a reality check.` };
  }
  const l = obs.latest;
  const when = l.ytd ? `${l.year} to ${l.lastDate}` : `${l.year}`;
  const avg = obs.recentAvg ? ` · ${obs.recentAvg.period} average ${obs.recentAvg.days30} days ≥30°C` : '';
  return {
    status: 'done',
    detail: `Open-Meteo archive at this point — ${when}: ${l.days30} days ≥30°C · ${l.days33} ≥33°C · ${l.days35} ≥35°C · hottest ${l.max.toFixed(1)}°C${avg}. Reality check, not a climate projection.`,
  };
}
