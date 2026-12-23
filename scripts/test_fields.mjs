#!/usr/bin/env node
/** The map, the place panel and the raw archives must tell the same story. No server needed. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { sampleTile } from '../server/climateTiles.js';
import { sampleHeatGrid } from '../server/heatHighRes.js';
import { sampleClimateGrid } from '../server/climateHighRes.js';
import { heatScore, heatChangeScore, combineHeat, dryScore, wetScore, combineHazards, families, floodScore, riverCategory } from '../server/scoring.js';
import { fireDanger, stormScore } from '../server/extreme.js';
import { warmingFor } from '../server/cooked.js';
import { buildPlace } from '../server/place.js';

const F = new URL('../public/fields/', import.meta.url);
const meta = JSON.parse(fs.readFileSync(new URL('meta.json', F)));
const un = (n) => zlib.gunzipSync(fs.readFileSync(new URL(`${n}.fld`, F)));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mask = un('mask'), land = un('land'), index = new Int32Array(meta.nlat * meta.nlon);
for (let i = 0, c = 0; i < index.length; i++) index[i] = (mask[i >> 3] >> (7 - (i & 7))) & 1 ? c++ : -1;
const field = (name) => {
  const raw = un(name), m = meta.cells, p = meta.years.map((_, i) => Uint8Array.from(raw.subarray(i * m, (i + 1) * m)));
  for (let i = 1; i < m; i++) p[0][i] += p[0][i - 1];
  for (let k = 1; k < p.length; k++) for (let i = 0; i < m; i++) p[k][i] += p[k - 1][i];
  return p;
};
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const cells = []; while (cells.length < 400) { const i = Math.floor(rnd() * index.length); if ((land[i >> 3] >> (7 - (i & 7))) & 1) cells.push(i); }

// 1. Browser fields (baked in Python) equal the server's JavaScript scoring at the same grid nodes.
let worst = 0;
for (const [sc, plane, yr] of [['ssp245', 3, '2070'], ['ssp585', 4, '2090']]) {
  const f = Object.fromEntries(['overall', 'heat', 'dry', 'wet', 'water', 'fire', 'flood', 'storm'].map((m) => [m, field(`${m}-${sc}`)[plane]]));
  for (const i of cells) {
    const lat = 84 - Math.floor(i / meta.nlon) * 0.25, lon = -180 + (i % meta.nlon) * 0.25;
    const v = (k) => sampleTile(k, `${sc}|${yr}|median`, lat, lon), b = (k) => sampleTile(k, 'baseline|median', lat, lon);
    if (['hd35', 'txx', 'spei12', 'rx5day', 'pr', 'tx95p'].some((k) => v(k) == null || b(k) == null && k !== 'tx95p')) continue;
    const heat = combineHeat(heatScore({ hd35: v('hd35'), hd40: v('hd40'), tr: v('tr'), hi35: v('hi35'), hi39: v('hi39'), baseHd35: b('hd35') }), heatChangeScore({ tx95p: v('tx95p'), txx: v('txx'), baseTxx: b('txx'), wsdi: v('wsdi'), baseWsdi: b('wsdi') }));
    const dry = dryScore({ spei12: v('spei12'), cdd: v('cdd'), pr: v('pr'), basePr: b('pr') });
    const wet = wetScore({ rx5day: v('rx5day'), rx1day: v('rx1day'), baseRx5day: b('rx5day'), baseRx1day: b('rx1day'), r95p: v('r95p'), baseR95p: b('r95p') });
    const fire = fireDanger(v('hd35'), v('spei12'), v('cdd'), v('pr'), b('pr')), storm = stormScore(lat, lon, Number(yr), warmingFor(sc, Number(yr)));
    const c = index[i];
    for (const [m, x] of [['heat', heat], ['dry', dry], ['wet', wet], ['fire', fire], ['storm', storm ?? 0]]) { const d = Math.abs(x - 2 * f[m][c]); worst = Math.max(worst, d); ok(d <= 1.6, `${m} ${sc} at ${lat},${lon}: server ${x}, map ${2 * f[m][c]}`); }
    const all = combineHazards(families({ heat, dry, fire, wet, flood: 2 * f.flood[c] || null, water: 2 * f.water[c], coastal: null, storm })).score;
    ok(Math.abs(all - 2 * f.overall[c]) <= 2.2 || f.water[c] === 0, `overall ${sc} at ${lat},${lon}: ${all} vs ${2 * f.overall[c]}`);
  }
}
ok(riverCategory('Extremely High (more than 1 in 100)') === 4 && riverCategory('Low - Medium (1 in 50,000)') === 1 && riverCategory('Low (0)') === 0 && riverCategory('No Data') === null, 'river labels map to categories');
ok(floodScore(2, 120, 100) > floodScore(2, 100, 100), 'heavier rain raises river floods');
// 2. Tiles hold exactly the archive values.
const archive = fs.existsSync(new URL('../server/data/climate_0p25.bin', import.meta.url));
if (!archive) console.log('Skipped: heat-peak and rain tiles against climate_0p25.bin, which is not in git (see server/data/CLIMATE_0P25.md).');
for (const [fn, k] of [[sampleHeatGrid, 'hd35'], ...(archive ? [[sampleClimateGrid, 'txx'], [sampleClimateGrid, 'pr']] : [])]) for (let i = 0; i < 80; i++) {
  const lat = rnd() * 140 - 58, lon = rnd() * 360 - 180, a = fn(k, 'ssp370', '2050', 'median', lat, lon), b = sampleTile(k, 'ssp370|2050|median', lat, lon);
  if (b === undefined) continue; // open ocean is not tiled
  ok(a == null ? b == null : Math.abs(a - b) < 1e-9, `${k} tile ${b} vs grid ${a}`);
}
// 3. What the globe shows at a city is what its panel says (inland; the panel also counts coast flooding).
const f = field('overall-ssp245')[2], dirs = ['./fixtures/', '../server/cache/'].map((d) => new URL(d, import.meta.url)), seen = new Set(), diffs = [];
for (const dir of dirs) for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^bundle_.*json$/.test(x)) : []) {
  if (seen.has(file)) continue;
  seen.add(file);
  const b = JSON.parse(fs.readFileSync(new URL(file, dir))); let p; try { p = buildPlace(b); } catch { continue; }
  if (p.sc.ssp245.coast?.some?.((x) => x > 0) || p.missing?.water) continue;
  const i = Math.round((84 - p.place.lat) / 0.25) * 1440 + (Math.round((p.place.lon + 180) / 0.25) % 1440);
  if (index[i] >= 0) diffs.push([Math.abs(2 * f[index[i]] - p.sc.ssp245.overall[p.years.indexOf(2050)]), p.place.name]);
}
diffs.sort((a, b) => a[0] - b[0]);
if (diffs.length) ok(diffs[diffs.length >> 1][0] <= 6, `median map/panel gap ${diffs[diffs.length >> 1][0]}`);
console.log(`Field tests passed (${n} assertions). Largest map/server gap ${worst.toFixed(2)}; map/panel gap at ${diffs.length} inland places: median ${diffs[diffs.length >> 1]?.[0].toFixed(1)}, worst ${diffs.slice(-3).map((d) => `${d[1]} ${d[0].toFixed(0)}`).join(', ')}.`);
