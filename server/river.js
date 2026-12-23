/** GloFAS v4 river discharge via Open-Meteo Flood API (free, one record per ~5 km cell). */
import { haversineKm, normalizeLon } from './geo.js';
import { openMeteo } from './openMeteo.js';
import { bakedRiver } from './openMeteoBaked.js';

const memory = new Map();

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

/** GloFAS cells are 0.05° wide, so every point in one cell shares one record. */
export const riverCell = (lat, lon) => `${Math.floor(Number(lat) * 20 + 1e-6)},${Math.floor(normalizeLon(Number(lon)) * 20 + 1e-6)}`;
const atPoint = (rec, lat, lon) => (rec.ok ? { ...rec, distanceKm: round(haversineKm(Number(lat), Number(lon), rec.snapped.lat, rec.snapped.lon), 1) } : rec);

export async function fetchRiver(lat, lon) {
  const cell = riverCell(lat, lon), known = memory.get(cell) || bakedRiver(cell);
  if (known) return atPoint(known, lat, lon);
  // The service's own record starts in 1997: asking for earlier years costs 45% more and returns only blanks.
  const url =
    `https://flood-api.open-meteo.com/v1/flood?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&start_date=1997-01-01&end_date=2025-12-31&daily=river_discharge&timezone=GMT`;
  try {
    const out = summarize(await openMeteo(url, { timeoutMs: 28000 }), lat, lon);
    if (memory.size >= 2000) memory.delete(memory.keys().next().value);
    // A point right on a border may be answered from the neighbouring cell: file it under the cell that answered.
    memory.set(out.ok ? riverCell(out.snapped.lat, out.snapped.lon) : cell, out);
    return out;
  } catch (e) {
    return { ok: false, error: e.message || 'Flood API unavailable' };
  }
}
