/**
 * Actual observed weather history for 2020 → present via the Open-Meteo Historical Weather API
 * (ERA5 / best-match reanalysis, ~9–25 km grid).
 *
 * The app's CMIP6 projections are 20-year multi-model medians on a coarse grid. From 2020
 * onward users can also select the observed year itself: this module pulls daily maximum,
 * minimum and mean temperature, precipitation and apparent temperature and reduces them to
 * per-year observed metrics (days ≥30/33/35/40°C, feels-like ≥35/39°C, tropical nights,
 * annual mean temperature, rainfall totals, heaviest 1-day and 5-day rain, longest dry spell).
 *
 * A single observed year is weather and a reanalysis grid cell is not a city-centre
 * thermometer. Both caveats are carried into the report alongside the forecast comparison.
 */
import { openMeteo } from './openMeteo.js';
import { bakedObserved } from './openMeteoBaked.js';

const ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive';
const THRESHOLDS = [30, 33, 35, 40];
const DAILY_VARS = [
  'temperature_2m_max',
  'temperature_2m_min',
  'temperature_2m_mean',
  'precipitation_sum',
  'apparent_temperature_max',
];

export const HISTORY_START = 2020;
export const OBSERVED_SCHEMA_VERSION = 2;

function daysInYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
}
function round1(x) {
  return Math.round((Number(x) + Number.EPSILON) * 10) / 10;
}
function round2(x) {
  return Math.round((Number(x) + Number.EPSILON) * 100) / 100;
}
function num(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null;
  return Number(v);
}

/** Last year that is treated as observed history. Today's year is observed to date. */
export function historyEndYear(now = new Date()) {
  return Math.max(HISTORY_START, now.getUTCFullYear());
}

/** True for calendar years that have actual observed data in this workflow (2020–current year). */
export function isObservedYear(year, now = new Date()) {
  const y = Math.round(Number(year));
  return Number.isFinite(y) && y >= HISTORY_START && y <= historyEndYear(now);
}

/**
 * Reduce Open-Meteo daily arrays into per-year observed metrics.
 * Exported for deterministic unit tests (no network).
 */
export function summarizeObservedDaily(daily, { now = new Date(), startYear = HISTORY_START } = {}) {
  const times = daily?.time || [];
  const tmaxArr = daily?.temperature_2m_max || [];
  const tminArr = daily?.temperature_2m_min || [];
  const tmeanArr = daily?.temperature_2m_mean || [];
  const precipArr = daily?.precipitation_sum || [];
  const appArr = daily?.apparent_temperature_max || [];
  const currentYear = now.getUTCFullYear();
  const byYear = new Map();

  for (let i = 0; i < times.length; i++) {
    const date = String(times[i] || '');
    const year = Number(date.slice(0, 4));
    if (!Number.isFinite(year) || year < startYear) continue;
    const tx = num(tmaxArr[i]);
    if (tx === null) continue; // require a valid daily max temperature for the day
    if (!byYear.has(year)) {
      byYear.set(year, {
        year, days: 0, lastDate: date,
        days30: 0, days33: 0, days35: 0, days40: 0,
        feel35: 0, feel39: 0, tr: 0,
        max: -Infinity, maxApp: -Infinity, minTmin: Infinity,
        sumTmax: 0, sumTas: 0, tasDays: 0,
        prSum: 0, prDays: 0, rx1day: 0, rx5day: 0,
        dryRun: 0, cdd: 0, precip: [], appDays: 0, tminDays: 0,
        hotRun30: 0, hotRun35: 0, maxRun30: 0, maxRun35: 0,
        wetRun: 0, cwd: 0, rainyDays: 0, heavyRain10: 0, heavyRain20: 0, heavyRain50: 0,
        prevTx: null, swingPairs: 0, swingSum: 0, swingDays5: 0, swingDays7: 0,
      });
    }
    const rec = byYear.get(year);
    rec.days += 1;
    rec.lastDate = date;
    const tn = num(tminArr[i]);
    const tm = num(tmeanArr[i]);
    // Day-to-day temperature swing (weather whiplash) across consecutive valid daily maxima.
    if (rec.prevTx !== null) {
      const delta = Math.abs(tx - rec.prevTx);
      rec.swingPairs += 1;
      rec.swingSum += delta;
      if (delta >= 5) rec.swingDays5 += 1;
      if (delta >= 7) rec.swingDays7 += 1;
    }
    rec.prevTx = tx;
    if (tx >= 30) { rec.days30 += 1; rec.hotRun30 += 1; if (rec.hotRun30 > rec.maxRun30) rec.maxRun30 = rec.hotRun30; } else rec.hotRun30 = 0;
    if (tx >= 33) rec.days33 += 1;
    if (tx >= 35) { rec.days35 += 1; rec.hotRun35 += 1; if (rec.hotRun35 > rec.maxRun35) rec.maxRun35 = rec.hotRun35; } else rec.hotRun35 = 0;
    if (tx >= 40) rec.days40 += 1;
    if (tx > rec.max) rec.max = tx;
    rec.sumTmax += tx;
    const tasDay = tm !== null ? tm : (tn !== null ? (tx + tn) / 2 : null);
    if (tasDay !== null) { rec.sumTas += tasDay; rec.tasDays += 1; }
    if (tn !== null) {
      rec.tminDays += 1;
      if (tn < rec.minTmin) rec.minTmin = tn;
      if (tn >= 20) rec.tr += 1;
    }
    const ap = num(appArr[i]);
    if (ap !== null) {
      rec.appDays += 1;
      if (ap >= 35) rec.feel35 += 1;
      if (ap >= 39) rec.feel39 += 1;
      if (ap > rec.maxApp) rec.maxApp = ap;
    }
    const pr = num(precipArr[i]);
    if (pr !== null) {
      rec.prDays += 1;
      rec.prSum += Math.max(0, pr);
      if (pr >= 1) { rec.rainyDays += 1; rec.wetRun += 1; if (rec.wetRun > rec.cwd) rec.cwd = rec.wetRun; } else rec.wetRun = 0;
      if (pr >= 10) rec.heavyRain10 += 1;
      if (pr >= 20) rec.heavyRain20 += 1;
      if (pr >= 50) rec.heavyRain50 += 1;
      if (pr > rec.rx1day) rec.rx1day = pr;
      // Rolling 5-day precipitation total across consecutive valid days within the calendar year.
      rec.precip.push(Math.max(0, pr));
      if (rec.precip.length > 5) rec.precip.shift();
      if (rec.precip.length === 5) {
        const sum5 = rec.precip.reduce((a, b) => a + b, 0);
        if (sum5 > rec.rx5day) rec.rx5day = sum5;
      }
      // Dry day = <1 mm, consistent with the ETCCDI CDD definition used in the projections.
      if (pr < 1) {
        rec.dryRun += 1;
        if (rec.dryRun > rec.cdd) rec.cdd = rec.dryRun;
      } else {
        rec.dryRun = 0;
      }
    } else {
      // Missing precipitation breaks the rolling window, a dry spell and a wet spell.
      rec.precip = [];
      rec.dryRun = 0;
      rec.wetRun = 0;
    }
  }

  const years = [...byYear.values()]
    .sort((a, b) => a.year - b.year)
    .map((rec) => {
      const ytd = rec.year === currentYear && rec.days < daysInYear(rec.year) - 1;
      return {
        year: rec.year,
        days: rec.days,
        lastDate: rec.lastDate,
        ytd,
        complete: !ytd && rec.days >= 330,
        max: Number.isFinite(rec.max) ? round1(rec.max) : null,
        maxApparent: rec.appDays && Number.isFinite(rec.maxApp) ? round1(rec.maxApp) : null,
        minTmin: rec.tminDays && Number.isFinite(rec.minTmin) ? round1(rec.minTmin) : null,
        days30: rec.days30,
        days33: rec.days33,
        days35: rec.days35,
        days40: rec.days40,
        feel35: rec.appDays ? rec.feel35 : null,
        feel39: rec.appDays ? rec.feel39 : null,
        tr: rec.tminDays ? rec.tr : null,
        txMean: rec.days ? round1(rec.sumTmax / rec.days) : null,
        tas: rec.tasDays ? round1(rec.sumTas / rec.tasDays) : null,
        pr: rec.prDays ? Math.round(rec.prSum) : null,
        rx1day: rec.prDays ? round1(rec.rx1day) : null,
        rx5day: rec.prDays ? round1(rec.rx5day) : null,
        cdd: rec.prDays ? rec.cdd : null,
        precipDays: rec.prDays,
        hotRun30: rec.maxRun30,
        hotRun35: rec.maxRun35,
        cwd: rec.prDays ? rec.cwd : null,
        rainyDays: rec.prDays ? rec.rainyDays : null,
        heavyRain10: rec.prDays ? rec.heavyRain10 : null,
        heavyRain20: rec.prDays ? rec.heavyRain20 : null,
        heavyRain50: rec.prDays ? rec.heavyRain50 : null,
        sdii: rec.prDays && rec.rainyDays > 0 ? round1(rec.prSum / rec.rainyDays) : null,
        swingDays5: rec.prevTx !== null ? rec.swingDays5 : null,
        swingDays7: rec.prevTx !== null ? rec.swingDays7 : null,
        meanAbsSwing: rec.swingPairs > 0 ? round1(rec.swingSum / rec.swingPairs) : null,
      };
    });

  const latest = years.length ? years[years.length - 1] : null;
  const complete = years.filter((r) => r.complete);
  const recentComplete = complete.slice(-6);
  const mean = (arr, field, digits = 1) => {
    const vals = arr.map((r) => r[field]).filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
    if (!vals.length) return null;
    const m = vals.reduce((a, b) => a + Number(b), 0) / vals.length;
    return digits === 0 ? Math.round(m) : round1(m);
  };
  const recentAvg = recentComplete.length
    ? {
        years: recentComplete.length,
        period: recentComplete.length === 1
          ? String(recentComplete[0].year)
          : `${recentComplete[0].year}–${recentComplete[recentComplete.length - 1].year}`,
        days30: round1(recentComplete.reduce((s, r) => s + r.days30, 0) / recentComplete.length),
        days33: round1(recentComplete.reduce((s, r) => s + r.days33, 0) / recentComplete.length),
        days35: round1(recentComplete.reduce((s, r) => s + r.days35, 0) / recentComplete.length),
        days40: round1(recentComplete.reduce((s, r) => s + r.days40, 0) / recentComplete.length),
        feel35: mean(recentComplete, 'feel35'),
        feel39: mean(recentComplete, 'feel39'),
        tr: mean(recentComplete, 'tr'),
        tas: mean(recentComplete, 'tas'),
        pr: mean(recentComplete, 'pr', 0),
        rx1day: mean(recentComplete, 'rx1day'),
        rx5day: mean(recentComplete, 'rx5day'),
        hotRun35: mean(recentComplete, 'hotRun35'),
        heavyRain20: mean(recentComplete, 'heavyRain20'),
        swingDays5: mean(recentComplete, 'swingDays5'),
        meanAbsSwing: mean(recentComplete, 'meanAbsSwing'),
      }
    : null;

  return { years, latest, recentAvg, thresholds: THRESHOLDS };
}

/**
 * full: everything the evidence report shows, up to today. Otherwise only what a place page needs, complete years
 * without the feels-like temperature (`basic: true`), which costs a third less of the free quota.
 */
export async function fetchObservedHeat(lat, lon, { timeoutMs = 10000, now = new Date(), full = true } = {}) {
  const baked = full ? null : bakedObserved(lat, lon);
  const currentYear = now.getUTCFullYear();
  const todayStr = full ? now.toISOString().slice(0, 10) : `${currentYear - 1}-12-31`;
  const vars = full ? DAILY_VARS : DAILY_VARS.filter((v) => v !== 'apparent_temperature_max');
  const endYear = historyEndYear(now);
  const params = new URLSearchParams({
    latitude: String(Number(lat).toFixed(4)),
    longitude: String(Number(lon).toFixed(4)),
    start_date: `${HISTORY_START}-01-01`,
    end_date: todayStr,
    daily: vars.join(','),
    timezone: 'auto',
  });
  const url = `${ENDPOINT}?${params.toString()}`;
  try {
    const summary = baked?.summary || summarizeObservedDaily((await openMeteo(url, { timeoutMs }))?.daily, { now });
    if (!summary.years.length) throw new Error('no usable daily observations returned');
    return {
      ok: true,
      ...(full ? {} : { basic: true }),
      schemaVersion: OBSERVED_SCHEMA_VERSION,
      source: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      provider: 'Open-Meteo',
      url: 'https://open-meteo.com/en/docs/historical-weather-api',
      fetchedAt: baked?.fetchedAt || now.toISOString(),
      startDate: `${HISTORY_START}-01-01`,
      endDate: baked?.summary.latest.lastDate || todayStr,
      startYear: HISTORY_START,
      endYear,
      variables: vars,
      gridNote: 'Reanalysis grid (~9–25 km), not a city-centre thermometer; local heat islands, valleys and foehn winds can run hotter than the grid cell.',
      methodNote: 'Days ≥30/33/35/40°C use daily maximum air temperature; feels-like days ≥35/39°C use daily maximum apparent temperature (humidity, wind and radiation included); tropical nights use daily minimum ≥20°C; heaviest 5-day rain is the maximum rolling 5-day total within the calendar year; dry spell = longest run of days with <1 mm precipitation. Weather swings: longest consecutive hot run (≥30/35°C), longest wet run (≥1 mm), days with ≥10/20/50 mm rain, rain intensity per wet day, and day-to-day maximum-temperature swings ≥5/7°C. Temperatures rounded to 0.1°C, rain to 0.1 mm.',
      ...summary,
    };
  } catch (e) {
    return {
      ok: false,
      schemaVersion: OBSERVED_SCHEMA_VERSION,
      source: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api',
      error: e?.name === 'TimeoutError' ? 'timed out' : e?.message || String(e),
      fetchedAt: new Date().toISOString(),
      startDate: `${HISTORY_START}-01-01`,
      endDate: todayStr,
      endYear: currentYear,
    };
  }
}

export function observedStepDetail(obs) {
  if (!obs?.ok) {
    return { status: 'warn', detail: `Observed 2020–2026 history unavailable (${obs?.error || 'no data'}) — projection context shown without an observed comparison.` };
  }
  const l = obs.latest;
  const when = l ? `${l.year}${l.ytd ? ` to ${l.lastDate}` : ''}` : 'recent years';
  const avg = obs.recentAvg
    ? ` · ${obs.recentAvg.period} average ${obs.recentAvg.days30} days ≥30°C, ${obs.recentAvg.days35} ≥35°C`
    : '';
  const l35 = l?.days35 ?? 0;
  return {
    status: 'done',
    detail: `Open-Meteo archive at this point, 2020–${obs.endYear ?? l?.year ?? ''} — ${when}: ${l?.days30 ?? 0} days ≥30°C · ${l?.days33 ?? 0} ≥33°C · ${l35} ≥35°C · ${l?.days40 ?? 0} ≥40°C${l?.feel39 !== null && l?.feel39 !== undefined ? ` · ${l.feel39} felt ≥39°C` : ''}${avg}. Observed history, not a projection.`,
  };
}
