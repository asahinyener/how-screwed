/**
 * Experimental dedicated fire-weather projections (NASA NEX-GDDP-FWI MME50 pilot).
 *
 * IMPORTANT: This is a backend comparison layer only. The public Extreme Weather Index and
 * symptom/map layers still use the legacy transparent wildfireWeather() proxy in extreme.js.
 * The NEX-FWI pilot is kept separate because:
 *   - the product is provisional / unreviewed and portal checksum lists were stale in audit;
 *   - a severe boreal Canada/Siberia suppression was found vs independent ERA5-FWI-SN;
 *   - only three windows are baked (1995–2014 baseline, SSP2-4.5 2040–2059, SSP5-8.5 2080–2099);
 *   - raw DMC/DC/BUI have unphysical hyper-arid extremes (not baked); FWI_NP95 references ~1951–1980.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickClimateCell, GRID } from './grid.js';
import { round2 } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
let MAN = null;
let FD = null;
try {
  MAN = JSON.parse(fs.readFileSync(path.join(DATA, 'fire_weather_manifest.json'), 'utf8'));
  FD = fs.openSync(path.join(DATA, 'fire_weather_0p5.bin'), 'r');
} catch {
  MAN = null;
  FD = null;
}

const VKEYS = ['fwi_p95', 'fwi_n30', 'fwi_n45', 'fwi_np95'];
const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];

export function fireWeatherAvailable() {
  return Boolean(MAN && FD);
}

function readCell(vkey, sliceKey, row, col) {
  const meta = MAN?.slices?.[`${vkey}|${sliceKey}`];
  if (!meta) return null;
  const idx = row * GRID.nlon + col;
  const buf = Buffer.allocUnsafe(2);
  fs.readSync(FD, buf, 0, 2, meta.offset + idx * 2);
  const q = buf.readInt16LE(0);
  if (q === -32768) return null;
  return meta.zero + q * meta.scale;
}

function windowFor(scenario, year) {
  const y = Number(year);
  if (scenario === 'ssp245' && y >= 2040 && y <= 2059) return 'ssp245|2050';
  if (scenario === 'ssp585' && y >= 2080 && y <= 2100) return 'ssp585|2090';
  return null;
}

export function lookupFireWeather({ lat, lon, year, scenario, iso3 = null }) {
  if (!MAN || !FD) return { available: false, reason: 'fire-weather archive not baked' };
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const y = Number(year) || 2050;
  const picked = pickClimateCell(lat, lon, 2, iso3);
  if (picked.row < 60) {
    return {
      available: false, reason: 'south_of_coverage',
      note: 'NEX-GDDP-FWI covers 60°S–90°N only; no fire-weather cell south of ~60°S.',
      source: 'NASA NEX-GDDP-FWI MME50 (experimental)', status: 'experimental_provisional',
    };
  }
  const win = windowFor(sc, y);
  const readAll = (sliceKey) => {
    const out = {};
    for (const k of VKEYS) out[k] = readCell(k, sliceKey, picked.row, picked.col);
    return out;
  };
  const base = readAll('baseline');
  const current = win ? readAll(win) : null;
  const qaWarnings = [
    'NEX-GDDP-FWI is provisional and its dataset paper was under review at audit time; portal hash.md5 checksums were stale (65/65 downloaded MME50 files mismatched).',
    'Independent validation found severe boreal Canada/Siberia suppression vs ERA5-FWI-SN (Fort McMurray 2023 MME50 FWI_P95 ~6 vs ERA5-FWI-SN max 48.9 and 22 days >30).',
    'FWI_NP95/Nmid use a ~1951–1980 reference period, not the app 1995–2014 baseline; annual means are winter-diluted — use FWI_P95 / N30 / N45.',
    'Fire weather is not fire: no ignition, fuel load/type, suppression, land management or burned area is modelled.',
  ];
  if (lat >= 50 && ((lon >= -140 && lon <= -60) || (lon >= 60 && lon <= 140))) {
    qaWarnings.push('High-latitude boreal caveat: NEX-FWI values here may be strongly suppressed relative to operational ERA5/FWI references — do not use for local boreal risk conclusions.');
  }
  const cellLat = round2(GRID.lat_min + picked.row * GRID.res);
  const cellLon = round2(GRID.lon_min + picked.col * GRID.res);
  const windowNote = win
    ? `Exact pilot window: ${win}`
    : `No NEX-GDDP-FWI pilot window for ${sc.toUpperCase()} in ${y}; pilot has only SSP2-4.5 2040–2059 and SSP5-8.5 2080–2099 (and 1995–2014 baseline).`;
  return {
    available: Boolean(win),
    reason: win ? null : 'pilot_window_unavailable',
    source: 'NASA NEX-GDDP-FWI MME50 pilot (Canadian Forest Fire Weather Index System)',
    portal: MAN.portal,
    zenodo: MAN.zenodo,
    status: 'experimental_provisional',
    usedInPublicScores: false,
    scenario: sc,
    year: y,
    window: win,
    windowNote,
    cell: { row: picked.row, col: picked.col, lat: cellLat, lon: cellLon, cellCountry: picked.cellCountry || null, fallbackToLand: Boolean(picked.fallbackToLand), fallbackDeg: picked.fallbackDeg || 0, waterCell: Boolean(picked.waterCell) },
    baseline: base,
    current: current,
    change: current && base ? {
      fwiP95Delta: current.fwi_p95 !== null && base.fwi_p95 !== null ? round2(current.fwi_p95 - base.fwi_p95) : null,
      fwiP95Pct: current.fwi_p95 !== null && base.fwi_p95 > 0 ? round2(((current.fwi_p95 - base.fwi_p95) / base.fwi_p95) * 100) : null,
      fwiN30Delta: current.fwi_n30 !== null && base.fwi_n30 !== null ? round2(current.fwi_n30 - base.fwi_n30) : null,
      fwiN45Delta: current.fwi_n45 !== null && base.fwi_n45 !== null ? round2(current.fwi_n45 - base.fwi_n45) : null,
    } : null,
    qaWarnings,
    legacyProxyNote: 'The public Extreme Weather Index and map/symptom layers continue to use the legacy transparent heat/drought/dry-spell/rainfall wildfire-weather proxy; this dedicated FWI pilot is exposed separately for comparison and validation. Do not present it as a forecast or as burned-area risk.',
  };
}
