/**
 * River and weather records for well-known places, saved from earlier Open-Meteo answers by
 * scripts/bake_open_meteo.mjs, so the biggest cities never need a live call. Values are copied, never estimated.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'open_meteo_places.json');
let D = { columns: [], river: {}, observed: {} };
try { D = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* not baked: every place asks the live service */ }

/** Full river record of one GloFAS cell (see riverCell), or null. */
export const bakedRiver = (cell) => D.river[cell] || null;

/** Complete observed years at exactly this point (3 decimals, as the app's own city list has them), or null. */
export function bakedObserved(lat, lon) {
  const o = D.observed[`${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`];
  if (!o) return null;
  const years = o.rows.map((r) => Object.fromEntries(D.columns.map((c, i) => [c, r[i] ?? null])));
  return { fetchedAt: o.fetchedAt, summary: { years, latest: years.at(-1), recentAvg: o.recentAvg, thresholds: [30, 33, 35, 40] } };
}
