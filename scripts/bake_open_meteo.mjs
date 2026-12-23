#!/usr/bin/env node
/**
 * Save river (GloFAS v4) and observed-weather records of the largest cities to server/data/open_meteo_places.json.
 *
 *   node scripts/bake_open_meteo.mjs                 # only collect what server/cache already holds: no network
 *   node scripts/bake_open_meteo.mjs --units 7000    # then ask Open-Meteo for missing cities, largest first
 *
 * A city costs ~139 of the free 10,000 daily units (63 weather + 76 river), so --units 7000 adds ~50 cities and takes
 * ~25 minutes at the pace used here. It continues where it stopped; run it once a day until the list is long enough.
 * Data: Open-Meteo (CC BY 4.0), from GloFAS v4 and ERA5/ECMWF IFS. See LICENSE-DATA.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchRiver, riverCell } from '../server/river.js';
import { fetchObservedHeat } from '../server/observed.js';
import { RATE_LIMITED } from '../server/openMeteo.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'server/data/open_meteo_places.json'), CACHE = path.join(ROOT, 'server/cache');
const i = process.argv.indexOf('--units');
let units = i > 0 ? Number(process.argv[i + 1]) : 0;
const COLUMNS = ['year', 'days', 'lastDate', 'ytd', 'complete', 'max', 'minTmin', 'days30', 'days33', 'days35', 'days40', 'tr', 'txMean', 'tas', 'pr', 'rx1day', 'rx5day', 'cdd', 'precipDays', 'hotRun30', 'hotRun35', 'cwd', 'rainyDays', 'heavyRain10', 'heavyRain20', 'heavyRain50', 'sdii', 'swingDays5', 'swingDays7', 'meanAbsSwing'];
const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { source: 'Open-Meteo.com (CC BY 4.0): GloFAS v4 river discharge; ERA5 / ECMWF IFS daily weather', columns: COLUMNS, river: {}, observed: {} };

const cities = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/places.json'), 'utf8')).sort((a, b) => b.pop - a.pop);
const at = (p) => `${Number(p.lat).toFixed(3)},${Number(p.lon).toFixed(3)}`;
const listed = new Set(cities.map(at));

const addRiver = (r) => { if (r?.ok) out.river[riverCell(r.snapped.lat, r.snapped.lon)] ??= r; };
function addObserved(key, o) {
  const rows = (o?.ok ? o.years : []).filter((y) => y.complete);
  // Older cache files lack the newer weather-swing columns; those places are left to a live call.
  if (out.observed[key] || rows.length < 6 || rows.some((y) => y.hotRun30 === undefined)) return;
  const { feel35, feel39, ...recentAvg } = o.recentAvg;
  out.observed[key] = { fetchedAt: o.fetchedAt, recentAvg: { ...recentAvg, feel35: null, feel39: null }, rows: rows.map((y) => COLUMNS.map((c) => y[c])) };
}
const save = () => fs.writeFileSync(OUT, JSON.stringify(out));

for (const f of fs.existsSync(CACHE) ? fs.readdirSync(CACHE).filter((n) => n.startsWith('bundle_')) : []) {
  const b = JSON.parse(fs.readFileSync(path.join(CACHE, f), 'utf8'));
  addRiver(b.river);
  if (listed.has(at(b))) addObserved(at(b), b.observed);
}
save();
console.log(`collected: ${Object.keys(out.river).length} river cells, ${Object.keys(out.observed).length} weather histories`);

for (const c of cities) {
  if (units <= 0) break;
  const cell = riverCell(c.lat, c.lon), needRiver = !out.river[cell], needObserved = !out.observed[at(c)];
  if (!needRiver && !needObserved) continue;
  const cost = (needRiver ? 76 : 0) + (needObserved ? 63 : 0);
  if (cost > units) break;
  units -= cost;
  const [o, r] = [needObserved ? await fetchObservedHeat(c.lat, c.lon, { full: false }) : null, needRiver ? await fetchRiver(c.lat, c.lon) : null];
  if (o) addObserved(at(c), o);
  if (r) addRiver(r);
  save();
  console.log(`${c.name}: weather ${o ? o.error || 'ok' : 'had it'}, river ${r ? r.error || 'ok' : 'had it'}; ${units} units left`);
  if ([o?.error, r?.error].includes(RATE_LIMITED)) { console.log('Limit reached, stopping. Run again tomorrow.'); break; }
  if (units > 0) await new Promise((done) => setTimeout(done, cost * 220)); // ~270 units a minute, half of what is allowed
}
save();
console.log(`total: ${Object.keys(out.river).length} river cells, ${Object.keys(out.observed).length} weather histories, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
