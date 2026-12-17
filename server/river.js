/** GloFAS v4 river discharge via Open-Meteo Flood API (free, cached by ~1 km cell). */
import { haversineKm, normalizeLon } from './geo.js';

const memory = new Map();
// Remember the smallest Open-Meteo quota reported by response headers so we don't burn time on a doomed 110-call request.
let quota = { remaining: null, resetAt: 0 };

function quotaTight() {
  return quota.remaining !== null && Date.now() < quota.resetAt && quota.remaining < 112;
}

function gumbelQuantile(mean, sd, T) {
  const beta = (sd * Math.sqrt(6)) / Math.PI;
  const mu = mean - 0.5772156649 * beta;
  return mu - beta * Math.log(-Math.log(1 - 1 / T));
}

function summarize(data, lat, lon) {
  const times = data?.daily?.time || [];
  const vals = data?.daily?.river_discharge || [];
  if (!times.length) return { ok: false, error: 'GloFAS returned no discharge record' };
  const byYear = new Map();
  for (let i = 0; i < times.length; i++) {
    const y = times[i].slice(0, 4);
    const v = vals[i];
    if (v === null || v === undefined || !Number.isFinite(Number(v))) continue;
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(Number(v));
  }
  const annual = [];
  for (const [y, arr] of [...byYear.entries()].sort()) {
    if (arr.length >= 350) annual.push({ year: Number(y), max: Math.max(...arr), mean: arr.reduce((a, b) => a + b, 0) / arr.length });
  }
  if (annual.length < 5) return { ok: false, error: 'Too few complete years in the GloFAS record' };
  const maxima = annual.map((a) => a.max);
  const n = maxima.length;
  const mean = maxima.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(maxima.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
  let record = annual[0];
  for (const a of annual) if (a.max > record.max) record = a;
  const sorted = [...annual].sort((a, b) => a.max - b.max);
  const top3 = [...annual].sort((a, b) => b.max - a.max).slice(0, 3).map((a) => ({ year: a.year, max: round(a.max) }));
  let q10 = null;
  let q100 = null;
  if (sd > 1e-6) {
    q10 = gumbelQuantile(mean, sd, 10);
    q100 = gumbelQuantile(mean, sd, 100);
  }
  const snappedLat = Number(data.latitude);
  const snappedLon = normalizeLon(Number(data.longitude));
  const distKm = haversineKm(Number(lat), Number(lon), snappedLat, snappedLon);
  const years = annual.map((a) => a.year);
  return {
    ok: true,
    source: 'GloFAS v4 reanalysis via Open-Meteo Flood API',
    snapped: { lat: snappedLat, lon: snappedLon },
    distanceKm: round(distKm, 1),
    recordStart: years[0],
    recordEnd: years[years.length - 1],
    years: n,
    unit: 'm³/s',
    recordMax: round(record.max),
    recordYear: record.year,
    medianAnnualMax: round(quantile(maxima, 0.5)),
    p90AnnualMax: round(quantile(maxima, 0.9)),
    meanAnnualMax: round(mean),
    est10yr: q10 === null ? null : round(q10),
    est100yr: q100 === null ? null : round(q100),
    top3,
    smallRiver: record.max < 25,
    flowNote:
      record.max < 5
        ? 'Very low flow at this grid cell — a small channel, a heavily managed river, or a dry region. Not evidence that the Nile (or any main river) is small.'
        : record.max < 25
        ? 'Small-to-moderate flow at this grid cell. Use as a local signal, not a basin-wide verdict.'
        : 'Large river signal at this grid cell.',
  };
}

function quantile(arr, q) {
  const a = [...arr].sort((x, y) => x - y);
  const pos = (a.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
function round(v, d = 0) {
  const f = 10 ** d;
  return Math.round((Number(v) + Number.EPSILON) * f) / f;
}

export async function fetchRiver(lat, lon) {
  const key = `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
  if (memory.has(key)) return memory.get(key);
  if (quotaTight()) {
    return { ok: false, error: 'Open-Meteo quota is nearly exhausted — river lookup skipped to avoid a rate-limit stall' };
  }
  const url =
    `https://flood-api.open-meteo.com/v1/flood?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&start_date=1984-01-01&end_date=2025-12-31&daily=river_discharge&timezone=GMT`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(28000), headers: { 'User-Agent': 'how-screwed.app/1.0' } });
      const rem = Number(res.headers.get('x-ratelimit-remaining'));
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      if (Number.isFinite(rem) && rem >= 0) {
        quota = { remaining: rem, resetAt: Number.isFinite(reset) && reset > 0 ? reset * 1000 : Date.now() + 3600 * 1000 };
      }
      if (res.status === 429) {
        const wait = Math.min(4, Number(res.headers.get('retry-after') || 2));
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, wait * 1000));
          continue;
        }
        throw new Error('Open-Meteo rate limit reached');
      }
      if (!res.ok) throw new Error(`Open-Meteo Flood HTTP ${res.status}`);
      const data = await res.json();
      const out = summarize(data, lat, lon);
      memory.set(key, out);
      if (memory.size > 300) memory.delete(memory.keys().next().value);
      return out;
    } catch (e) {
      if (attempt === 1) {
        const out = { ok: false, error: e.message || 'Flood API unavailable' };
        memory.set(key, out);
        return out;
      }
    }
  }
  return { ok: false, error: 'Flood API unavailable' };
}
