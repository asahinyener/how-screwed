/**
 * Observed climate-related disasters 2020–2026 (open-source compilation).
 *
 * Baked by scripts/bake_historical_disasters.py from public/open feeds:
 *  - GDACS Orange/Red alerts (floods, droughts, tropical cyclones, wildfires)
 *  - EFFIS/JRC MODIS burnt areas (Europe/MENA, >=1000 ha, 2020–2025)
 *  - NIFC/WFPI fire perimeter history (US, >=5000 acres, 2020–2024)
 *  - NASA EONET / IRWIN wildfire incidents (US, >=5000 acres, 2025–2026)
 *  - small curated official-source supplement (heatwaves + major missing events)
 *
 * Selected/observed event context, not an exhaustive loss database. Points are approximate.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineKm, normalizeLon } from './geo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let DATA = { meta: { eventCount: 0 }, events: [] };
try {
  DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'historical_disasters.json'), 'utf8'));
} catch {
  DATA = { meta: { eventCount: 0, unavailable: true }, events: [] };
}

export const HISTORICAL_TYPES = ['wildfire', 'flood', 'drought', 'cyclone', 'heat'];
export const HISTORICAL_META = DATA.meta;

export function historicalDisastersAvailable() {
  return Array.isArray(DATA.events) && DATA.events.length > 0;
}

export function getHistoricalDisasters({ from = 2020, to = 2026, types = null, limit = null } = {}) {
  const fromY = Math.max(2020, Math.min(2026, Number(from) || 2020));
  const toY = Math.max(fromY, Math.min(2026, Number(to) || 2026));
  const typeSet = types && types.length ? new Set(types.map((t) => String(t).toLowerCase())) : null;
  let events = DATA.events.filter((e) => {
    const y = Number(e.year) || Number(String(e.startDate || '').slice(0, 4)) || 0;
    if (y < fromY || y > toY) return false;
    if (typeSet && !typeSet.has(e.type)) return false;
    return true;
  });
  events = events.slice().sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
  const total = events.length;
  if (limit && Number(limit) > 0) events = events.slice(0, Number(limit));
  return { meta: DATA.meta, from: fromY, to: toY, total, events };
}

export function nearbyHistoricalDisasters(lat, lon, { maxKm = 150, limit = 16, types = null } = {}) {
  if (!historicalDisastersAvailable()) return [];
  const la = Number(lat), lo = normalizeLon(Number(lon));
  const typeSet = types && types.length ? new Set(types) : null;
  const out = [];
  for (const e of DATA.events) {
    if (typeSet && !typeSet.has(e.type)) continue;
    const d = haversineKm(la, lo, e.lat, e.lon);
    if (d <= maxKm) out.push({ ...e, distanceKm: Math.round(d * 10) / 10 });
  }
  out.sort((a, b) => a.distanceKm - b.distanceKm || String(b.startDate || '').localeCompare(String(a.startDate || '')));
  return out.slice(0, limit);
}
