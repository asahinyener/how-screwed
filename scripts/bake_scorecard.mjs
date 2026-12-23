#!/usr/bin/env node
/**
 * Two things for /scorecard, written to public/data/scorecard.json:
 *  1. Back-test: use only 1995-2014 weather plus the models' change, and see how close that gets to 2020-2025. The rival guess is "nothing changes".
 *  2. Frozen expectations for 2027-2031. Once written they are never edited: the script refuses to replace them.
 */
import fs from 'node:fs';
import { extractLocation, interpSeries } from '../server/grid.js';
import { heatRecord } from '../server/ideas.js';
import { average } from '../shared/ideas.js';
const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')), OUT = new URL('../public/data/scorecard.json', import.meta.url);
const A = read('server/data/analogues.json'), old = fs.existsSync(OUT) ? read('public/data/scorecard.json') : null;
const cities = [...A.cities].sort((a, b) => b[5] - a[5]).slice(0, 500), r1 = (x) => Math.round(x * 10) / 10, med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const V = { hd30: 'Days above 30°C', tr: 'Nights above 20°C', txx: 'Hottest day of the year' }, rows = Object.fromEntries(Object.keys(V).map((k) => [k, []]));
for (const [name, country, , lat, lon] of cities) {
  const rec = heatRecord(lat, lon); if (!rec) continue; const c = extractLocation(lat, lon, {});
  for (const v of Object.keys(V)) {
    const m = c[v]?.median?.ssp245, was = average(rec, v, 1995, 2014), got = average(rec, v, 2020, 2025), change = interpSeries(m, 2022.5) - interpSeries(m, 2005);
    if (!Number.isFinite(change)) continue;
    // Places where the measure never moves (0 or 365 days) prove nothing either way.
    if (v !== 'txx' && ((was < 1 && got < 1) || (was > 350 && got > 350))) continue;
    rows[v].push({ name, country, was: r1(was), expected: r1(Math.max(0, was + change)), got: r1(got) });
  }
}
const test = Object.entries(rows).map(([key, a]) => {
  const miss = a.map((x) => Math.abs(x.expected - x.got)), flat = a.map((x) => Math.abs(x.was - x.got));
  return { key, label: V[key], unit: key === 'txx' ? '°C' : 'days', places: a.length, typicalMiss: r1(med(miss)), typicalMissIfNothingChanged: r1(med(flat)), closerThanNoChange: Math.round((a.filter((x) => Math.abs(x.expected - x.got) < Math.abs(x.was - x.got)).length / a.length) * 100),
    rose: Math.round((a.filter((x) => x.got > x.was).length / a.length) * 100), tooLow: Math.round((a.filter((x) => x.expected < x.got).length / a.length) * 100), worst: [...a].sort((x, y) => Math.abs(y.expected - y.got) - Math.abs(x.expected - x.got)).slice(0, 5) };
});
const NAMES = ['Munich', 'Paris', 'London', 'Madrid', 'Istanbul', 'Cairo', 'Lagos', 'Johannesburg', 'Delhi', 'Dhaka', 'Bangkok', 'Shanghai', 'Tokyo', 'Sydney', 'São Paulo', 'Buenos Aires', 'Mexico City', 'Phoenix', 'Miami', 'New York'];
const watch = read('server/data/watch_cities.json');
const frozen = old?.frozen ?? { on: new Date().toISOString().slice(0, 10), years: '2027 to 2031', how: '2006-2025 average from ERA5 plus the change in the middle climate model, current path (SSP2-4.5)', cities: NAMES.map((n) => {
  const w = watch.find((x) => x.name === n); if (!w) throw new Error(`no ${n}`); const rec = heatRecord(w.lat, w.lon), c = extractLocation(w.lat, w.lon, {}), o = { name: n, country: w.country, lat: w.lat, lon: w.lon };
  for (const v of ['hd30', 'txx']) { const m = c[v].median.ssp245, base = average(rec, v, 2006, 2025); o[v] = { before: r1(base), expected: r1(Math.max(0, base + interpSeries(m, 2029) - interpSeries(m, 2016))) }; } return o; }) };
fs.writeFileSync(OUT, JSON.stringify({ test, frozen }, null, 1));
for (const t of test) console.log(t.label, JSON.stringify({ ...t, worst: t.worst.slice(0, 3) })); console.log(frozen.cities.slice(0, 8).map((c) => `${c.name} ${c.hd30.before}->${c.hd30.expected}`).join(', '));
