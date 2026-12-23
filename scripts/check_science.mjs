#!/usr/bin/env node
/**
 * The checks a sceptical expert asks for first, written to public/data/evidence.json for the /evidence page.
 *  1. Models vs weather: model medians for 2020–2025 against ERA5-based observations at every cached place.
 *  2. Sea floods: our "once-a-century flood returns" estimate at every coastal model point vs the IPCC AR6 benchmark.
 *  3. Weights: how much the map changes if the 55/30/15 weights are chosen differently.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { interpSeries } from '../server/grid.js';
import { regionalSlrAt } from '../server/regionalSlr.js';
import { compound } from '../server/scoring.js';
import { returnYears, stormLevels } from '../server/lowland.js';

const root = new URL('../', import.meta.url), read = (p) => JSON.parse(fs.readFileSync(new URL(p, root)));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const corr = (x, y) => { const m = (a) => a.reduce((p, c) => p + c, 0) / a.length, mx = m(x), my = m(y); let a = 0, b = 0, c = 0; x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c += (y[i] - my) ** 2; }); return a / Math.sqrt(b * c); };
const r = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// 1 -------------------------------------------------------------------------------------------------
const rows = { tas: [], hd30: [], hd35: [] }, FIELD = { tas: 'tas', hd30: 'days30', hd35: 'days35' };
for (const f of fs.readdirSync(new URL('server/cache/', root)).filter((x) => /^bundle_.*json$/.test(x))) {
  const b = read(`server/cache/${f}`), ys = (b.observed?.years || []).filter((y) => y.complete && y.year >= 2020 && y.year <= 2025);
  if (ys.length < 5) continue;
  for (const k of Object.keys(rows)) {
    const vals = ys.map((y) => y[FIELD[k]]).filter(Number.isFinite), m = interpSeries(b.climate?.[k]?.median?.ssp245, 2022.5);
    if (vals.length >= 5 && Number.isFinite(m)) rows[k].push([vals.reduce((a, c) => a + c, 0) / vals.length, m]);
  }
}
const weather = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, { places: v.length, medianModelMinusObserved: r(med(v.map(([o, m]) => m - o))), medianAbsoluteGap: r(med(v.map(([o, m]) => Math.abs(m - o)))), correlation: r(corr(v.map((x) => x[0]), v.map((x) => x[1])), 3) }]));

// 2 -------------------------------------------------------------------------------------------------
const esl = read('server/data/coastal_extremes.json'), sea = { points: 0 }, SC = ['ssp126', 'ssp245', 'ssp370', 'ssp585'], tally = {};
for (let i = 0; i < esl.lat.length; i += 4) {
  const s = stormLevels(esl.lat[i], esl.lon[i]); if (!s) continue;
  sea.points++;
  for (const sc of SC) for (const y of [2050, 2100]) { const q = regionalSlrAt(sc, y, esl.lat[i], esl.lon[i]), t = (tally[`${sc}|${y}`] ??= [0, 0]); if (!q) continue; t[1]++; if (returnYears(s, q.median) <= 1) t[0]++; }
}
sea.shareAtLeastYearly = Object.fromEntries(Object.entries(tally).map(([k, [a, n]]) => [k, r((a / n) * 100, 0)]));

// 3 -------------------------------------------------------------------------------------------------
const meta = read('public/fields/meta.json'), un = (n) => zlib.gunzipSync(fs.readFileSync(new URL(`public/fields/${n}.fld`, root)));
const mask = un('mask'), land = un('land'), lat = [], core = [];
for (let i = 0; i < meta.nlat * meta.nlon; i++) if ((mask[i >> 3] >> (7 - (i & 7))) & 1) { lat.push(84 - Math.floor(i / meta.nlon) * 0.25); core.push((land[i >> 3] >> (7 - (i & 7))) & 1); }
const plane = (name, k) => { const raw = un(name), m = meta.cells, o = Uint8Array.from(raw.subarray(0, m)); for (let i = 1; i < m; i++) o[i] += o[i - 1]; for (let p = 1; p <= k; p++) for (let i = 0; i < m; i++) o[i] += raw[p * m + i]; return o; };
const P = Object.fromEntries(['heat', 'dry', 'fire', 'wet', 'flood', 'water', 'storm'].map((m) => [m, plane(`${m}-ssp245`, 2)]));
const pair = (a, b) => Float32Array.from(a, (_, i) => compound(2 * a[i], 2 * b[i]) / 2);
const H = [P.heat, pair(P.dry, P.fire), pair(P.wet, P.flood), P.water, P.storm], OPTIONS = { 'Ours: 55 / 30 / 15': [55, 30, 15, 0, 0], '70 / 20 / 10': [70, 20, 10, 0, 0], '40 / 35 / 25': [40, 35, 25, 0, 0], 'Worst hazard only': [1, 0, 0, 0, 0], 'Plain average': [1, 1, 1, 1, 1] };
const calc = (w) => { const t = w.reduce((a, b) => a + b); return Array.from(H[0], (_, i) => { const v = H.map((h) => 2 * h[i]).sort((a, b) => b - a); return v.reduce((a, x, k) => a + x * w[k], 0) / t; }); };
const area = lat.map((l, i) => (core[i] && l > -60 ? Math.cos((l * Math.PI) / 180) : 0)), tot = area.reduce((a, b) => a + b, 0), ours = calc(OPTIONS['Ours: 55 / 30 / 15']);
const pick = ours.map((_, i) => i).filter((i) => core[i] && i % 7 === 0);
const rank = (a) => { const o = [...pick].sort((x, y) => a[x] - a[y]), k = new Map(o.map((c, i) => [c, i])); return pick.map((c) => k.get(c)); }, oursRank = rank(ours);
const weights = Object.entries(OPTIONS).map(([name, w]) => { const s = calc(w); let hi = 0; s.forEach((v, i) => { if (v >= 40) hi += area[i]; }); return { name, landHighOrWorse: r((hi / tot) * 100, 0), rankAgreement: r(corr(oursRank, rank(s)), 3) }; });

const out = { generated: new Date().toISOString().slice(0, 10), weather, sea, weights };
fs.writeFileSync(new URL('public/data/evidence.json', root), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
