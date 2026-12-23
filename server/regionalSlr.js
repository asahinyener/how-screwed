/**
 * IPCC AR6 regional sea-level projections (medium-confidence total, 1° grid).
 *
 * Source: IPCC AR6 WGI Ch.9 / FACTS regional confidence files, Zenodo 10.5281/zenodo.6382554,
 * CC BY 4.0. Relative to 1995–2014; includes background vertical land motion, ocean dynamics,
 * glaciers and ice sheets; does NOT include local subsidence, storm surge or defences.
 * Baked by scripts/bake_regional_slr.py into server/data/regional_slr_ar6.bin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { round1, round2 } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const MAN_PATH = path.join(DATA, 'regional_slr_manifest.json');
let MAN = null;
let FD = null;
try {
  MAN = JSON.parse(fs.readFileSync(MAN_PATH, 'utf8'));
  FD = fs.openSync(path.join(DATA, 'regional_slr_ar6.bin'), 'r');
} catch {
  MAN = null;
  FD = null;
}

const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const QNAMES = ['p05', 'p17', 'p50', 'p83', 'p95', 'p99'];
const YEARS = MAN?.years || [];
const G = MAN?.grid || { nlat: 181, nlon: 360, lat_min: -90, lon_min: -180, res: 1 };

export function regionalSlrAvailable() {
  return Boolean(MAN && FD);
}

function readRaw(sc, qn, year, row, col) {
  const meta = MAN?.slices?.[`${sc}|${qn}|${year}`];
  if (!meta) return null;
  const idx = row * G.nlon + col;
  const buf = Buffer.allocUnsafe(2);
  fs.readSync(FD, buf, 0, 2, meta.offset + idx * 2);
  const q = buf.readInt16LE(0);
  if (q === -32768) return null;
  return q * meta.scale;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Nearest 1° ocean cell with valid projections at the bracketing years. */
function findCell(sc, lat, lon, y0, y1) {
  const baseR = Math.max(0, Math.min(G.nlat - 1, Math.round(lat - G.lat_min)));
  const baseC = ((Math.round(lon - G.lon_min) % G.nlon) + G.nlon) % G.nlon;
  let best = null;
  for (let rad = 0; rad <= 3; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
        const r = baseR + dr;
        if (r < 0 || r >= G.nlat) continue;
        const c = ((baseC + dc) % G.nlon + G.nlon) % G.nlon;
        const ok0 = readRaw(sc, 'p50', y0, r, c);
        const ok1 = readRaw(sc, 'p50', y1, r, c);
        if (ok0 === null || ok1 === null) continue;
        const cellLat = G.lat_min + r * G.res;
        const cellLon = G.lon_min + c * G.res;
        const d = haversineKm(lat, lon, cellLat, cellLon);
        if (!best || d < best.d) best = { r, c, d, cellLat, cellLon };
      }
    }
    if (best) break; // nearest ring with a valid ocean cell
  }
  return best;
}

/**
 * Regional AR6 sea-level change for a point. Returns null when unavailable so callers fall back
 * to the existing global-mean JSON. Values are metres relative to 1995–2014.
 */
export function regionalSlrAt(scenario, year, lat, lon) {
  if (!MAN || !FD) return null;
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(YEARS[0], Math.min(YEARS[YEARS.length - 1], Number(year) || 2050));
  let i1 = YEARS.findIndex((v) => v >= y);
  if (i1 < 0) i1 = YEARS.length - 1;
  let i0 = i1;
  if (YEARS[i1] > y && i1 > 0) i0 = i1 - 1;
  const y0 = YEARS[i0], y1 = YEARS[i1];
  const t = y1 === y0 ? 0 : (y - y0) / (y1 - y0);
  const cell = findCell(sc, la, lo, y0, y1);
  if (!cell) return null;
  const vals = {};
  for (const qn of QNAMES) {
    const a = readRaw(sc, qn, y0, cell.r, cell.c);
    const b = readRaw(sc, qn, y1, cell.r, cell.c);
    if (a === null || b === null) return null;
    vals[qn] = a + (b - a) * t;
  }
  if (!vals.p50 || vals.p50 <= 0) return null;
  return {
    regional: true,
    median: round2(vals.p50),
    low: round2(vals.p17),
    high: round2(vals.p83),
    p05: round2(vals.p05),
    p95: round2(vals.p95),
    p99: round2(vals.p99),
    reference: '1995–2014',
    includesBackgroundVLM: true,
    cellLat: round2(cell.cellLat),
    cellLon: round2(cell.cellLon),
    distanceKm: round1(cell.d),
    interpolated: y !== y0 && y !== y1,
    bracketingYears: [y0, y1],
    source: 'IPCC AR6 regional sea-level projections (medium confidence total, 1° grid)',
    doi: '10.5281/zenodo.6382554',
        licence: 'CC BY 4.0',
    note: 'Includes background vertical land motion, ocean, glacier and ice-sheet contributions; excludes local subsidence, storm surge and defences.',
  };
}
