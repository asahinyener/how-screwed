/** Data behind the idea pages: /today, /summers, /home, /town and /scorecard. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { countryAt } from './geo.js';
import { openMeteo } from './openMeteo.js';
import { extractLocation, interpSeries } from './grid.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const M = JSON.parse(fs.readFileSync(path.join(DATA, 'era5_heat.json'), 'utf8'));
const mask = zlib.gunzipSync(fs.readFileSync(path.join(DATA, 'era5_heat_mask.bin')));
const rowStart = new Uint32Array(M.nlat + 1);
for (let r = 0, n = 0; r < M.nlat; r++) { for (let c = 0; c < M.nlon; c++) n += mask[r * M.nlon + c]; rowStart[r + 1] = n; }
const fd = fs.openSync(path.join(DATA, 'era5_heat.bin'), 'r');
const count = (b) => (b <= 200 ? b : 200 + (b - 200) * 3.5);

const onLand = (r, c) => Boolean(countryAt(M.lat0 + r * M.dlat, ((M.lon0 + c * M.dlon + 540) % 360) - 180));
/** What really happened at the nearest grid cell, every year from 1950: days above 30°C, nights above 20°C, hottest day. */
export function heatRecord(lat, lon) {
  const r0 = Math.max(1, Math.min(M.nlat - 2, Math.round((lat - M.lat0) / M.dlat))), c0 = Math.round((lon - M.lon0) / M.dlon);
  let r = r0, c = ((c0 % M.nlon) + M.nlon) % M.nlon, best = Infinity;
  // On a coast the nearest square can be open sea, which never gets hot. Take the nearest one whose middle is on land.
  if (!onLand(r0, c0)) for (let y = r0 - 1; y <= r0 + 1; y++) for (let x = c0 - 1; x <= c0 + 1; x++) {
    const d = (M.lat0 + y * M.dlat - lat) ** 2 + ((M.lon0 + x * M.dlon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < best && onLand(y, x)) { best = d; r = y; c = ((x % M.nlon) + M.nlon) % M.nlon; }
  }
  if (!mask[r * M.nlon + c]) return null;
  let i = rowStart[r]; for (let k = 0; k < c; k++) i += mask[r * M.nlon + k];
  const b = Buffer.alloc(3 * M.years); fs.readSync(fd, b, 0, b.length, i * b.length);
  const part = (k, f) => Array.from(b.subarray(k * M.years, (k + 1) * M.years), f);
  return { first: M.first, hd30: part(0, count), tr: part(1, count), txx: part(2, (x) => x / 4 - 10) };
}
const YEARS = [2016, 2025, 2030, 2040, 2050, 2060, 2070, 2080, 2090, 2100];
/** What the models add to 2006-2025 (middle year 2016), per future and measure. */
export function heatChange(lat, lon) {
  const c = extractLocation(lat, lon, {});
  return Object.fromEntries(['ssp126', 'ssp245', 'ssp585'].map((sc) => [sc, Object.fromEntries(['hd30', 'tr', 'txx'].map((v) => { const s = c[v].median[sc], from = interpSeries(s, 2016); return [v, Object.fromEntries(YEARS.map((y) => [y, Math.round((interpSeries(s, y) - from) * 100) / 100]))]; }))]));
}

const get = (url) => openMeteo(url, { timeoutMs: 15000 });
const cache = new Map();
/** Remember answers and share one lookup between everybody asking at the same time. Failures are not kept. */
function once(key, ttl, make) {
  const hit = cache.get(key); if (hit && hit.until > Date.now()) return hit.p;
  if (cache.size > 3000) cache.delete(cache.keys().next().value);
  const p = make(); cache.set(key, { p, until: Date.now() + ttl }); p.catch(() => cache.delete(key)); return p;
}
const D = 'daily=temperature_2m_max,temperature_2m_min&timezone=auto';
const daily = (j) => j.daily.time.map((date, i) => ({ date, max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i] })).filter((d) => d.max !== null);

/** The weather service reads finer detail than the 25 km record. This is the usual gap on the hottest day of the year. */
export async function offsetAt(lat, lon) {
  const rec = heatRecord(lat, lon), j = await get(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&start_date=2020-01-01&end_date=2025-12-31&daily=temperature_2m_max&timezone=auto`);
  const top = {}; j.daily.time.forEach((d, i) => { const y = d.slice(0, 4), v = j.daily.temperature_2m_max[i]; if (v !== null) top[y] = Math.max(top[y] ?? -99, v); });
  const gaps = Object.entries(top).map(([y, v]) => v - rec.txx[y - rec.first]); return Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10;
}

// A place's gap barely changes, so it is looked up once and kept on disk across restarts.
const GAPS = path.join(process.env.CACHE_DIR || path.join(DATA, '..', 'cache'), 'heat_offsets.json');
const gaps = new Map(fs.existsSync(GAPS) ? Object.entries(JSON.parse(fs.readFileSync(GAPS, 'utf8'))) : []);
async function savedOffset(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`; if (gaps.has(key)) return gaps.get(key);
  const gap = await once(`o|${key}`, 60e3, () => offsetAt(lat, lon));
  if (gaps.size >= 20000) gaps.delete(gaps.keys().next().value);
  gaps.set(key, gap); fs.promises.writeFile(`${GAPS}.part`, JSON.stringify(Object.fromEntries(gaps))).then(() => fs.promises.rename(`${GAPS}.part`, GAPS)).catch(() => {}); return gap;
}

const WATCH = fs.existsSync(path.join(DATA, 'watch_cities.json')) ? JSON.parse(fs.readFileSync(path.join(DATA, 'watch_cities.json'), 'utf8')).filter((c) => Math.abs(c.offset) <= 5) : []; // a bigger gap means the record's square is mostly sea or mountain
const router = express.Router();
const coords = (req) => { const lat = Number(req.query.lat), lon = Number(req.query.lon); return req.query.lat && req.query.lon && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null; };

router.get('/heat', (req, res) => {
  const p = coords(req); if (!p) return res.status(400).json({ error: 'BAD_COORDS' });
  const record = heatRecord(p.lat, p.lon); if (!record) return res.status(404).json({ error: 'NO_RECORD', message: 'No land weather record at that point.' });
  const change = heatChange(p.lat, p.lon);
  res.set('Cache-Control', 'public, max-age=86400').json({ record, change, hotterBy: change.ssp245.txx });
});
router.get('/weather', async (req, res) => {
  const p = coords(req), date = String(req.query.date || ''); if (!p || (date && !/^(19[5-9]\d|20\d\d)-\d\d-\d\d$/.test(date))) return res.status(400).json({ error: 'BAD_REQUEST' });
  const la = p.lat.toFixed(2), lo = p.lon.toFixed(2);
  try {
    if (!heatRecord(p.lat, p.lon)) return res.status(404).json({ error: 'NO_RECORD', message: 'No land weather record at that point.' });
    const [offset, days] = await Promise.all([savedOffset(p.lat, p.lon), once(`w|${la}|${lo}|${date}`, date ? 30 * 864e5 : 3600e3, async () => daily(await get(date
      ? `https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&start_date=${date}&end_date=${date}&${D}`
      : `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&forecast_days=7&${D}`)))]);
    if (!days.length) throw new Error('No weather for that day');
    res.set('Cache-Control', 'public, max-age=1800').json({ days, offset, past: Boolean(date) });
  } catch (e) { res.set('Cache-Control', 'no-store').status(502).json({ error: 'WEATHER', message: 'The weather service did not answer. Try again in a minute.' }); }
});
/** Big cities whose hottest day this week stands out against their own past. One request covers them all. */
router.get('/watch', async (_req, res) => {
  try {
    const list = await once('watch', 3 * 3600e3, async () => {
      const all = await get(`https://api.open-meteo.com/v1/forecast?latitude=${WATCH.map((c) => c.lat).join()}&longitude=${WATCH.map((c) => c.lon).join()}&forecast_days=7&${D}`);
      return WATCH.map((c, i) => { const top = daily(all[i]).reduce((a, b) => (b.max > a.max ? b : a)), t = heatRecord(c.lat, c.lon).txx.slice(-20).map((x) => x + c.offset); return { ...c, ...top, usualTop: Math.round((t.reduce((a, b) => a + b) / t.length) * 10) / 10 }; }).sort((a, b) => (b.max - b.usualTop) - (a.max - a.usualTop));
    });
    res.set('Cache-Control', 'public, max-age=3600').json({ cities: list });
  } catch { res.set('Cache-Control', 'no-store').status(502).json({ error: 'WEATHER' }); }
});
export default router;
