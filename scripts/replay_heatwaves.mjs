#!/usr/bin/env node
/** What /today would have said on past days. BASE_URL picks the server. */
import { heatAlert, rarity } from '../shared/ideas.js';
const B = process.env.BASE_URL || 'http://127.0.0.1:8787';
const DAYS = [['Paris', 48.857, 2.352, '2003-08-12'], ['Lytton', 50.231, -121.582, '2021-06-29'], ['Portland', 45.52, -122.68, '2021-06-28'], ['London', 51.507, -0.128, '2022-07-19'], ['Moscow', 55.756, 37.617, '2010-07-29'], ['Chicago', 41.85, -87.65, '1995-07-13'], ['Cologne', 50.94, 6.96, '2019-07-25'], ['Ahmedabad', 23.02, 72.57, '2010-05-21'], ['Munich', 48.137, 11.575, '2003-08-13'], ['Seville', 37.39, -5.99, '2021-08-14'], ['Munich', 48.137, 11.575, '2024-05-15'], ['Phoenix', 33.45, -112.07, '2023-07-19']];
for (const [name, lat, lon, date] of DAYS) {
  const q = `lat=${lat}&lon=${lon}`, heat = await (await fetch(`${B}/api/ideas/heat?${q}`)).json(), w = await (await fetch(`${B}/api/ideas/weather?${q}&date=${date}`)).json(); if (!w.days) { console.log(name, w); continue; }
  const d = w.days[0], r = rarity(d.max, heat, w.offset, +date.slice(0, 4));
  console.log(`${name} ${date}: ${d.max}/${d.min}°C ${r.kind}; past ${r.past} recent ${r.recent} 2060 ${r.in2060} of 20; normal ${r.normal}; old top ${r.top}; typical top ${r.typical}; offset ${w.offset}; act ${heatAlert(d, r.typical)}`);
}
