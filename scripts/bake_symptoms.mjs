#!/usr/bin/env node
/**
 * Bake the Global Symptom Timeline from the existing baked 0.5° archives.
 *
 * Output: server/data/symptoms_events.json
 *   - symptoms: checklist definitions (title, threshold, colours, sources, caveats)
 *   - scenarios: for each pathway
 *       byYear[ symptom ] = cumulative/new cells, area (million km²), countries (76 years, 2025–2100)
 *       events[] = representative, spatially spread popups with lat/lon, country, first-crossing year,
 *                  metric series (2025–2100) and baseline/concentration context.
 *
 * Every symptom is a transparent threshold on a baked multi-model median projection:
 *   heat35   days ≥35°C ≥ 10/yr            (CMIP6 0.5° archive, hd35)
 *   hi39     feels-like ≥39°C ≥ 10/yr      (hi39)
 *   heat40   days ≥40°C ≥ 5/yr             (hd40)
 *   drought  SPEI-12 ≤ −1.5                (spei12)
 *   flood    heaviest 5-day rain ≥1.3×1995–2014 baseline and ≥15 mm heavier (rx5day)
 *   extreme  Extreme Weather Index ≥ 40/100 (baked extreme archive: heat + wildfire-weather proxy + extreme rain + CHAZ cyclones + AMOC watch)
 *   mig_out  Groundswell relative net climate-driven population loss ≥ 5% by 2050 (internal movement only)
 *   mig_in   Groundswell relative net climate-driven population gain ≥ 5% by 2050 (internal movement only)
 *
 * Crossing year = first interpolated year 2025–2100 (2030–2050 for Groundswell) at which the median
 * crosses the threshold. No probabilities; phase-2 emergency not modelled; cells are ~0.5° (~50 km).
 *
 * Representative popups are balanced across affected World Bank regions and crossing-year bands
 * (sqrt-count quotas, >=1 per affected region/band, spacing >=900 km where possible) so the map
 * does not cluster only in the tropics. Migration candidates are restricted to Groundswell's 112
 * modelled origin countries and must satisfy the threshold at the 2050 horizon.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGrid, GRID } from '../server/grid.js';
import { readPopulationSlice } from '../server/population.js';
import { localRelativeAvailable, readLocalRelativeGrid } from '../server/localRelative.js';
import { wildfireWeather } from '../server/extreme.js';
import { locate } from '../server/geo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'server', 'data');
const OUT = path.join(DATA, 'symptoms_events.json');
const NLAT = GRID.nlat, NLON = GRID.nlon, N = NLAT * NLON;
const LAND = fs.readFileSync(path.join(DATA, 'land_0p5.bin'));
const YEARS = 76; // 2025..2100
const START_YEAR = 2025;

const SOURCE_LINKS = {
  cckp: { label: 'World Bank CCKP / NASA NEX-GDDP-CMIP6 downscaled archive (0.5°)', url: 'https://climateknowledgeportal.worldbank.org/' },
  extreme: { label: 'Extreme Weather Index archive — CHAZ + CMIP6 + IPCC AR6 WGI', url: 'https://www.ipcc.ch/report/ar6/wg1/' },
  groundswell: { label: 'World Bank Groundswell — internal climate migration projections (112 countries, 2050 horizon)', url: 'https://doi.org/10.7927/c5kq-fb78' },
  ar6wg2: { label: 'IPCC AR6 WGII (2022) — impacts, adaptation and vulnerability', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
  lancet: { label: 'Lancet Countdown on Health and Climate Change — 2025 report', url: 'https://lancetcountdown.org/2025-report/' },
  population: { label: 'CCKP population count — GPWv4 Rev11 + Jones & O\'Neill (2020) SSP-consistent projections (DOI 10.7927/m30p-j498)', url: 'https://climateknowledgeportal.worldbank.org/' },
  fwi: { label: 'NASA NEX-GDDP-FWI MME50 pilot (experimental/provisional; context only)', url: 'https://data.nas.nasa.gov/gddpimpact/FWI/' },
};

const SYMPTOMS = [
  {
    key: 'heat35', title: 'Dangerous heat', short: 'Heat ≥35°C', icon: 'heat', color: '#ff7a3d',
    thresholdText: '10 or more days a year above 35°C',
    thresholdShort: '≥10 days ≥35°C/yr',
    description: 'Median projection crosses 10 days at or above 35°C a year — dangerous for outdoor work, older people and homes without cooling.',
    source: 'World Bank CCKP CMIP6 multi-model median (0.5° archive); heat-health context Lancet Countdown 2025 / IPCC AR6 WGII',
    sources: ['cckp', 'lancet', 'ar6wg2'],
  },
  {
    key: 'hi39', title: 'Humid killer heat', short: 'Feels ≥39°C', icon: 'humid', color: '#ff5b3d',
    thresholdText: '10 or more days a year feeling 39°C or hotter',
    thresholdShort: '≥10 days feels ≥39°C/yr',
    description: 'Median projection crosses 10 days a year with a heat index at or above 39°C — humidity blocks sweat cooling and makes heat far more lethal.',
    source: 'World Bank CCKP CMIP6 median heat-index archive; Mora et al. 2017; Lancet Countdown 2025',
    sources: ['cckp', 'lancet', 'ar6wg2'],
  },
  {
    key: 'heat40', title: 'Oven-hot days', short: 'Heat ≥40°C', icon: 'heat40', color: '#d83a5e',
    thresholdText: '5 or more days a year above 40°C',
    thresholdShort: '≥5 days ≥40°C/yr',
    description: 'Median projection crosses 5 days a year above 40°C — extreme dry heat that pushes infrastructure, crops and bodies toward their limits.',
    source: 'World Bank CCKP CMIP6 multi-model median (0.5° archive); IPCC AR6 WGII',
    sources: ['cckp', 'ar6wg2'],
  },
  {
    key: 'drought', title: 'Severe drought', short: 'Drought ≤−1.5', icon: 'drought', color: '#e0a84b',
    thresholdText: 'SPEI-12 drought index at or below −1.5',
    thresholdShort: 'SPEI-12 ≤ −1.5',
    description: 'The 12-month drought index crosses −1.5 (severe drought): rainfall deficits plus heat-driven evaporation dry soils, rivers and reservoirs.',
    source: 'World Bank CCKP CMIP6 SPEI-12 archive; IPCC AR6 WGII',
    sources: ['cckp', 'ar6wg2'],
  },
  {
    key: 'flood', title: 'Rain-flood whiplash', short: 'Flood rain +30%', icon: 'flood', color: '#6c8cff',
    thresholdText: 'Heaviest 5-day rain at least 30% above 1995–2014 and 15 mm heavier',
    thresholdShort: '5-day rain ≥1.3× baseline & +15 mm',
    description: 'A warmer atmosphere holds more water: the heaviest 5-day rain exceeds the 1995–2014 baseline by at least 30% and 15 mm, raising flash- and river-flood risk.',
    source: 'World Bank CCKP CMIP6 rx5day archive; IPCC AR6 WGI/WGII',
    sources: ['cckp', 'ar6wg2'],
  },
  {
    key: 'wildfire', title: 'Wildfire weather', short: 'Fire weather ≥40', icon: 'wildfire', color: '#ff8a3d',
    thresholdText: 'Wildfire-weather proxy 40/100 or higher',
    thresholdShort: 'Wildfire proxy ≥40/100',
    description: 'Transparent wildfire-weather screening proxy crosses 40/100: heat, SPEI-12 aridity, dry-spell length and low rainfall combine to favour severe fire behaviour. It is NOT an ignition, wind, fuel or burned-area model — it can flag fire-prone weather where there is little fuel, and can miss wind-driven or grassland fires. Shown alongside local-relative fire context; experimental NEX-GDDP-FWI pilot values are available per place where covered.',
    source: 'HOW COOKED? wildfire-weather proxy built from CCKP CMIP6 heat, SPEI-12, dry-spell and rainfall medians; IPCC AR6 WGII; NEX-GDDP-FWI pilot context',
    sources: ['cckp', 'ar6wg2', 'fwi'],
  },
  {
    key: 'local_extreme_heat', title: 'Local extreme heat', short: 'Local heat ≥60 d', icon: 'localHeat', color: '#ff5f6d',
    thresholdText: '60 or more days a year above the location’s 1995–2014 95th-percentile maximum temperature',
    thresholdShort: '≥60 days/yr above local p95 Tmax',
    description: 'A local-relative heat indicator (ETCCDI TX95p) crosses 60 days a year — more than three times the 18.25-day local-tail baseline. It shows record-type heat spreading in temperate and high-latitude places where absolute 35°C/40°C thresholds may barely trigger on a median path. It is a change indicator, not a damage threshold, and is median-only (~50 km grid).',
    source: 'World Bank CCKP CMIP6 0.25° multi-model median tx95p (1995–2014 local reference); ETCCDI; IPCC AR6 WGII',
    sources: ['cckp', 'ar6wg2'],
  },
  {
    key: 'local_extreme_rain', title: 'Extreme-rain intensification', short: 'Local rain +25%', icon: 'localRain', color: '#49b6ff',
    thresholdText: 'Annual rainfall above the local 1995–2014 95th-percentile wet-day threshold rises at least 25% and at least 10 mm above baseline (r95p)',
    thresholdShort: 'r95p ≥1.25× local baseline & +10 mm',
    description: 'Intensifying extreme precipitation relative to the location’s own 1995–2014 climate (ETCCDI R95p) crosses +25% and +10 mm. This catches heavy-rain intensification in temperate regions where the 5-day median change may stay below the absolute +30% rain-flood whiplash threshold. It is not an inundation or river-flood model: exposure also depends on rivers, soils, defences and drainage.',
    source: 'World Bank CCKP CMIP6 0.25° multi-model median r95p (1995–2014 local reference); ETCCDI; IPCC AR6 WGII',
    sources: ['cckp', 'ar6wg2'],
  },
  {
    key: 'extreme', title: 'Extreme-weather load', short: 'Extreme ≥40', icon: 'extreme', color: '#ff3d8b',
    thresholdText: 'Extreme Weather Index 40/100 or higher',
    thresholdShort: 'Extreme index ≥40/100',
    description: 'The app’s second index crosses 40/100 (High band on the app’s EWI scale: High spans 38–<58; Severe begins at 58): combined extreme heat, wildfire-weather proxy, extreme rain, tropical-cyclone exposure and regional AMOC watch.',
    source: 'Extreme Weather Index map archive (CHAZ 0.5°, CMIP6 indicators, IPCC AR6 WGI AMOC assessment); screening index, not a forecast',
    sources: ['extreme', 'ar6wg2'],
  },
  {
    key: 'mig_out', title: 'Climate out-migration', short: 'Out-migr. −5%', icon: 'migOut', color: '#4a9cff',
    thresholdText: 'Groundswell projects a net climate-driven population loss of 5% or more by 2050',
    thresholdShort: '≤ −5% net population by 2050',
    description: 'Groundswell’s median space-based projection has this cell losing 5% or more of its population relative to a no-climate world by 2050 — internal movement inside 112 low- and middle-income countries only. High-income countries (UK, Canada, most of Europe, Australia, Japan and others) are not modelled as origins, so they have no internal-migration symptom here (their exposure to cross-border pressure is covered elsewhere).',
    source: 'World Bank Groundswell 0.5° grid (CIESIN/CIDR/SEDAC) — internal migration within 112 countries, horizon 2050',
    sources: ['groundswell'],
    horizon: 2050,
  },
  {
    key: 'mig_in', title: 'Climate in-migration', short: 'In-migr. +5%', icon: 'migIn', color: '#ff6f8e',
    thresholdText: 'Groundswell projects a net climate-driven population gain of 5% or more by 2050',
    thresholdShort: '≥ +5% net population by 2050',
    description: 'Groundswell’s median projection has this cell gaining 5% or more population relative to a no-climate world by 2050 — people moving in, internal movement inside 112 low- and middle-income countries only. High-income countries are not modelled as origins for internal climate migration, so they have no internal-migration symptom here.',
    source: 'World Bank Groundswell 0.5° grid (CIESIN/CIDR/SEDAC) — internal migration within 112 countries, horizon 2050',
    sources: ['groundswell'],
    horizon: 2050,
  },
];

const countryGrid = JSON.parse(fs.readFileSync(path.join(DATA, 'country_grid_0p5.json'), 'utf8'));
const codes = countryGrid.codes; // index 0 => none; code index c corresponds to codes[c-1] in bake_country_grid? Check: bake sets grid[r,c]=code_idx[code] where code_idx = {c:i+1}; so 1-based.
const COUNTRY_BUF = fs.readFileSync(path.join(DATA, 'country_grid_0p5.bin'));
function countryAtCell(i) {
  const v = COUNTRY_BUF.readUInt16LE(i * 2);
  if (!v) return { code: null, iso3: null };
  const code = codes[v - 1] || null;
  return { code: v, iso3: code };
}
const countryNames = {};
try {
  const gj = JSON.parse(fs.readFileSync(path.join(DATA, 'countries50.geojson'), 'utf8'));
  for (const f of gj.features || []) {
    const p = f.properties || {};
    const name = p.ADMIN || p.NAME || p.NAME_LONG;
    for (const k of ['ISO_A3', 'ADM0_A3', 'ISO_A3_EH', 'GU_A3', 'WB_A3']) {
      const code = String(p[k] || '').toLowerCase();
      if (name && code.length === 3 && !countryNames[code]) countryNames[code] = name;
    }
  }
} catch { /* optional; fall back to ISO code */ }
const nameForIso = (iso3) => {
  if (!iso3) return 'Unmapped land cell';
  if (iso3 === 'ata') return 'Antarctica';
  return countryNames[iso3] || iso3.toUpperCase();
};
/** Country lookup for a land cell: nearest mapped country within 1° when the cell itself is unmapped (tiny islands etc.). */
function countryForCell(i, lat) {
  const ci = countryAtCell(i);
  if (ci.code) return ci;
  const r = Math.floor(i / NLON), c = i % NLON;
  let best = null;
  for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
    const rr = r + dr, cc = (c + dc + NLON) % NLON;
    if (rr < 0 || rr >= NLAT) continue;
    const v = COUNTRY_BUF.readUInt16LE((rr * NLON + cc) * 2);
    if (!v) continue;
    const d = Math.abs(dr) + Math.abs(dc);
    if (!best || d < best.d) best = { d, code: v };
  }
  if (best && best.d <= 6) return { code: best.code, iso3: codes[best.code - 1] || null };
  if (lat < -60) return { code: null, iso3: 'ata' };
  return { code: null, iso3: null };
}

// World Bank region per country (from the baked country × axis matrix) for geographically balanced popup sampling
const AXES_DATA = JSON.parse(fs.readFileSync(path.join(DATA, 'country_axes.json'), 'utf8'));
const REGION_BY_ISO = {};
for (const c of Object.values(AXES_DATA.countries || {})) {
  if (c && c.iso3 && c.region) REGION_BY_ISO[String(c.iso3).toUpperCase()] = c.region;
}
const REGION_ORDER = [
  'Sub-Saharan Africa', 'Middle East, North Africa, Afghanistan & Pakistan', 'South Asia', 'East Asia & Pacific',
  'Europe & Central Asia', 'Latin America & Caribbean', 'North America', 'Other',
];
// Territories / non-World-Bank entities present in the 0.5° country grid: fold into the nearest World Bank region.
const REGION_OVERRIDES = {
  ESH: 'Middle East, North Africa, Afghanistan & Pakistan', SOL: 'Sub-Saharan Africa', TWN: 'East Asia & Pacific',
  KOS: 'Europe & Central Asia', CYN: 'Europe & Central Asia', ALA: 'Europe & Central Asia', GGY: 'Europe & Central Asia',
  FLK: 'Latin America & Caribbean', SPM: 'North America', ATF: 'Other', SGS: 'Other', ATA: 'Other',
};
// Natural Earth merges French Guiana into France, and stores Somaliland separately from Somalia.
// Groundswell models both as origins (guf / som), so map those cells back for event labels/regions.
function inFrenchGuianaBox(lat, lon) {
  return lat >= 1.5 && lat <= 6.5 && lon >= -55 && lon <= -51;
}
function eventPlace(ci, lat, lon) {
  if (ci.iso3 === 'fra' && inFrenchGuianaBox(lat, lon)) {
    return { iso3: 'GUF', name: 'French Guiana (France)', region: 'Latin America & Caribbean' };
  }
  if (ci.iso3 === 'sol') {
    return { iso3: 'SOM', name: 'Somalia (Somaliland)', region: 'Sub-Saharan Africa' };
  }
  if (ci.iso3 === 'guf') {
    return { iso3: 'GUF', name: 'French Guiana (France)', region: 'Latin America & Caribbean' };
  }
  const iso3 = ci.iso3 ? ci.iso3.toUpperCase() : null;
  return { iso3, name: nameForIso(ci.iso3), region: regionForCell(ci, lat, lon) };
}
function regionForCell(ci, lat, lon) {
  if (ci.iso3) {
    const code = ci.iso3.toUpperCase();
    if (code === 'ATA') return 'Other';
    if (code === 'FRA' && inFrenchGuianaBox(lat, lon)) return 'Latin America & Caribbean';
    const r = REGION_BY_ISO[code] || REGION_OVERRIDES[code];
    if (r) return r;
  }
  return 'Other';
}
// Groundswell covers 112 low- and middle-income countries (origins). The baked 0.5° grid has coast/border spillover
// into non-modelled countries (e.g. Mexican cells binned inside Texas); restrict migration popups to modelled origins.
const GS_MANIFEST = JSON.parse(fs.readFileSync(path.join(DATA, 'groundswell_manifest.json'), 'utf8'));
const GROUNDSWELL_ORIGINS = new Set(Object.keys(GS_MANIFEST.countries || {}).map((c) => c.toUpperCase()));

const LAND_IDXS = [];
for (let i = 0; i < N; i++) if (LAND[i]) LAND_IDXS.push(i);
const CELL_LAT = new Float32Array(N), CELL_LON = new Float32Array(N), CELL_AREA = new Float32Array(N);
for (let r = 0; r < NLAT; r++) {
  const lat = GRID.lat_min + r * GRID.res;
  const area = (111.32 * GRID.res) ** 2 * Math.cos((lat * Math.PI) / 180) / 1e6; // million km²
  for (let c = 0; c < NLON; c++) {
    const i = r * NLON + c;
    CELL_LAT[i] = lat;
    CELL_LON[i] = GRID.lon_min + c * GRID.res;
    CELL_AREA[i] = area;
  }
}

// Extreme archive reader
const EXTREME_BUF = fs.readFileSync(path.join(DATA, 'extreme_0p5.bin'));
const EXTREME_META = JSON.parse(fs.readFileSync(path.join(DATA, 'extreme_manifest.json'), 'utf8'));
const extCache = new Map();
function extSlice(sc, p) {
  const k = `${sc}|${p}`;
  if (extCache.has(k)) return extCache.get(k);
  const meta = EXTREME_META.slices[k];
  const out = new Float32Array(N);
  if (meta) {
    for (let i = 0; i < N; i++) {
      const q = EXTREME_BUF.readInt16LE(meta.offset + i * 2);
      out[i] = q === -32768 ? NaN : q * meta.scale;
    }
  } else out.fill(NaN);
  extCache.set(k, out);
  return out;
}
// Groundswell grid reader (0.5° quantised relative net %)
const MIG_BUF = fs.readFileSync(path.join(DATA, 'groundswell_0p5.bin'));
const MIG_META = JSON.parse(fs.readFileSync(path.join(DATA, 'groundswell_grid.json'), 'utf8'));
const migCache = new Map();
function migSlice(sc, p) {
  const k = `${sc}|${p}`;
  if (migCache.has(k)) return migCache.get(k);
  const meta = MIG_META.slices[k];
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!meta) { out[i] = NaN; continue; }
    const q = MIG_BUF.readInt16LE(meta.offset + i * 2);
    out[i] = q === -32768 ? NaN : q * meta.scale;
  }
  migCache.set(k, out);
  return out;
}

const RAW_VARS = ['hd35', 'hi39', 'hd40', 'spei12', 'rx5day', 'cdd', 'pr'];
const PERIODS = ['2030', '2050', '2070', '2090'];
function loadScenario(sc) {
  const base = {}, fut = {};
  for (const v of RAW_VARS) {
    base[v] = readGrid(v, 'baseline', '', 'median');
    fut[v] = {};
    for (const p of PERIODS) fut[v][p] = readGrid(v, sc, p, 'median');
  }
  const ext = { 2030: extSlice(sc, '2030'), 2050: extSlice(sc, '2050'), 2070: extSlice(sc, '2070'), 2090: extSlice(sc, '2090') };
  const mig = { 2030: migSlice(sc, '2030'), 2040: migSlice(sc, '2040'), 2050: migSlice(sc, '2050') };
  // Local-relative indicators (median; same 0.5° grid and 1995–2014 reference)
  const localBase = localRelativeAvailable() ? {
    tx95p: readLocalRelativeGrid('tx95p', 'baseline', null),
    r95p: readLocalRelativeGrid('r95p', 'baseline', null),
  } : null;
  const localFut = { tx95p: {}, r95p: {} };
  if (localBase) {
    for (const v of ['tx95p', 'r95p']) for (const p of PERIODS) localFut[v][p] = readLocalRelativeGrid(v, sc, p);
  }
  // Wildfire-weather proxy on the same grid/anchors (same function as the public EWI).
  const fireBase = new Float32Array(N);
  const fireFut = {};
  for (const p of PERIODS) fireFut[p] = new Float32Array(N);
  for (const i of LAND_IDXS) {
    fireBase[i] = wildfireWeather(base.hd35[i], base.spei12[i], base.cdd[i], base.pr[i]).score;
    for (const p of PERIODS) fireFut[p][i] = wildfireWeather(fut.hd35[p][i], fut.spei12[p][i], fut.cdd[p][i], fut.pr[p][i]).score;
  }
  return { base, fut, ext, mig, localBase, localFut, fireBase, fireFut };
}

function makeValueAt(S, sc) {
  const interpLayer = (bases, futs, i, y) => {
    const g = futs;
    if (!g) return NaN;
    if (y <= 2030) {
      const b = bases ? bases[i] : NaN;
      const b0 = Number.isFinite(b) ? b : g[2030]?.[i];
      if (!Number.isFinite(g[2030]?.[i])) return NaN;
      return b0 + (g[2030][i] - b0) * (Math.max(0, y - 2005) / 25);
    }
    if (y >= 2090) return g[2090]?.[i] ?? NaN;
    const a = y < 2050 ? 2030 : y < 2070 ? 2050 : 2070;
    const y0 = a, y1 = a + 20;
    const v0 = g[a]?.[i], v1 = g[a + 20]?.[i];
    if (!Number.isFinite(v0) || !Number.isFinite(v1)) return NaN;
    return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
  };
  const rawAt = (v) => (i, y) => interpLayer(S.base[v], S.fut[v], i, y);
  const localAt = (v) => (i, y) => interpLayer(S.localBase ? S.localBase[v] : null, S.localFut[v], i, y);
  const fireAt = (i, y) => interpLayer(S.fireBase, S.fireFut, i, y);
  const extAt = (i, y) => {
    if (y <= 2030) return S.ext[2030][i];
    if (y >= 2090) return S.ext[2090][i];
    const a = y < 2050 ? 2030 : y < 2070 ? 2050 : 2070;
    const v0 = S.ext[a][i], v1 = S.ext[a + 20][i];
    if (!Number.isFinite(v0) || !Number.isFinite(v1)) return NaN;
    return v0 + ((v1 - v0) * (y - a)) / 20;
  };
  const migAt = (i, y) => {
    const m = S.mig;
    if (y <= 2030) return m[2030][i];
    if (y >= 2050) return m[2050][i];
    if (y <= 2040) {
      const a = m[2030][i], b = m[2040][i];
      return Number.isFinite(a) && Number.isFinite(b) ? a + ((b - a) * (y - 2030)) / 10 : NaN;
    }
    const a = m[2040][i], b = m[2050][i];
    return Number.isFinite(a) && Number.isFinite(b) ? a + ((b - a) * (y - 2040)) / 10 : NaN;
  };
  return {
    at: (symptomKey, i, y) => {
      switch (symptomKey) {
        case 'heat35': return rawAt('hd35')(i, y);
        case 'hi39': return rawAt('hi39')(i, y);
        case 'heat40': return rawAt('hd40')(i, y);
        case 'drought': return rawAt('spei12')(i, y);
        case 'flood': return rawAt('rx5day')(i, y);
        case 'wildfire': return fireAt(i, y);
        case 'local_extreme_heat': return localAt('tx95p')(i, y);
        case 'local_extreme_rain': return localAt('r95p')(i, y);
        case 'extreme': return extAt(i, y);
        case 'mig_out': return migAt(i, y);
        case 'mig_in': return migAt(i, y);
      }
      return NaN;
    },
    rawAt, extAt, migAt, localAt, fireAt,
  };
}

function crosses(key, val, baselineRx = null) {
  if (val === null || val === undefined || !Number.isFinite(val)) return false;
  switch (key) {
    case 'heat35': return val >= 10;
    case 'hi39': return val >= 10;
    case 'heat40': return val >= 5;
    case 'drought': return val <= -1.5;
    case 'flood': return baselineRx !== null && baselineRx > 0 && val / baselineRx >= 1.3 && (val - baselineRx) >= 15;
    case 'wildfire': return val >= 40;
    case 'local_extreme_heat': return val >= 60;
    case 'local_extreme_rain': return baselineRx !== null && baselineRx > 0 && val / baselineRx >= 1.25 && (val - baselineRx) >= 10;
    case 'extreme': return val >= 40;
    case 'mig_out': return val <= -5;
    case 'mig_in': return val >= 5;
  }
  return false;
}
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Representative popup markers must open a real place dossier. Cell centres can land in
// ocean/lakes near coasts, and tiny isolated land-mask islands can be thousands of km from any
// settlement; only allow mapped land/nearby-settlement popups (grid counts still cover every land cell).
const POPUP_SNAP_KM = 120;
function resolvePopupPlace(c) {
  try {
    const loc = locate(c.lat, c.lon);
    if (loc.isLand && loc.country && !/Antarctica/i.test(loc.country)) {
      return {
        lat: c.lat, lon: c.lon, snapped: false,
        country: loc.country || c.place.name,
        iso3: (loc.iso3 || c.place.iso3 || '').toLowerCase() || null,
        placeName: loc.name || c.place.name,
      };
    }
    const np = loc.nearestPlace;
    if (np && np.distanceKm <= POPUP_SNAP_KM) {
      const loc2 = locate(np.lat, np.lon);
      if (loc2.isLand && loc2.country && !/Antarctica/i.test(loc2.country)) {
        return {
          lat: np.lat, lon: np.lon, snapped: true, snappedKm: Math.round(np.distanceKm * 10) / 10,
          country: loc2.country || np.country || c.place.name,
          iso3: (loc2.iso3 || c.place.iso3 || '').toLowerCase() || null,
          placeName: loc2.name || np.name,
        };
      }
    }
  } catch { /* reject unresolved cell */ }
  return null;
}

/** Four crossing-year bands: 2025-2034 / 2035-2056 / 2057-2078 / 2079-2100; migration (2030-2050) uses four ~5-year bands. */
function binFor(fy, key) {
  if (key === 'mig_out' || key === 'mig_in') return fy <= 2034 ? 0 : fy <= 2040 ? 1 : fy <= 2046 ? 2 : 3;
  return fy <= 2034 ? 0 : fy <= 2056 ? 1 : fy <= 2078 ? 2 : 3;
}

/**
 * Allocate quotas by sqrt(count) (D'Hondt-style) with a floor of one popup for every affected region
 * and every populated year bin, so the sample covers the whole globe instead of only the highest-severity tropics.
 */
function allocate(groups, limit) {
  const keys = Object.keys(groups).filter((k) => groups[k].length > 0);
  const out = {};
  let left = Math.min(limit, keys.reduce((s, k) => s + groups[k].length, 0));
  if (keys.length > left) {
    keys.sort((a, b) => groups[b].length - groups[a].length).slice(0, left).forEach((k) => { out[k] = 1; });
    left = 0;
  } else {
    for (const k of keys) { out[k] = 1; left--; }
  }
  while (left > 0) {
    let best = null, bestScore = -1;
    for (const k of keys) {
      if ((out[k] || 0) >= groups[k].length) continue;
      const score = Math.sqrt(groups[k].length) / ((out[k] || 0) + 1);
      if (score > bestScore) { bestScore = score; best = k; }
    }
    if (best === null) break;
    out[best] = (out[best] || 0) + 1;
    left--;
  }
  return keys.filter((k) => (out[k] || 0) > 0).map((k) => [k, out[k]]);
}

/**
 * Pick up to `limit` representative popup events per symptom.
 * 1. Split candidate cells by World Bank region; quotas use sqrt(cell count) with at least one per affected region.
 * 2. Inside each region split by crossing-year band; quotas again use sqrt(count) with at least one per populated band.
 * 3. Inside each (region, band) take the highest end-of-century severity cells, spaced at least minKm apart if possible
 *    (spacing relaxed 900 -> 650 -> 400 -> 200 -> 0 km only when a band has too few far-apart cells).
 */
function pickEvents(cands, key, limit = 20, minKm = 900, resolve = null) {
  if (!cands.length) return [];
  const regionGroups = {};
  for (const c of cands) (regionGroups[c.region] ||= []).push(c);
  const chosen = [];
  const used = new Set();
  const resolvedCache = new Map();
  const resolveC = (c) => {
    if (resolvedCache.has(c.i)) return resolvedCache.get(c.i);
    const r = resolve ? resolve(c) : { lat: c.lat, lon: c.lon, country: c.place.name, iso3: c.place.iso3, snapped: false };
    resolvedCache.set(c.i, r);
    return r;
  };
  for (const [region, regionQuota] of allocate(regionGroups, limit)) {
    const byBin = [[], [], [], []];
    for (const c of regionGroups[region]) byBin[binFor(c.fy, key)].push(c);
    for (const list of byBin) list.sort((a, b) => b.sev - a.sev || a.fy - b.fy || a.i - b.i);
    for (const [binStr, need] of allocate(byBin, regionQuota)) {
      const list = byBin[Number(binStr)];
      let remaining = need;
      for (const relax of [minKm, 650, 400, 200, 0]) {
        if (remaining <= 0) break;
        for (const c of list) {
          if (remaining <= 0) break;
          if (used.has(c.i)) continue;
          const r = resolveC(c);
          if (!r) continue;
          if (relax > 0 && chosen.some((x) => haversineKm(r.lat, r.lon, x.display.lat, x.display.lon) < relax)) continue;
          chosen.push({ ...c, display: r }); used.add(c.i); remaining--;
        }
      }
    }
  }
  return chosen.sort((a, b) => a.fy - b.fy || b.sev - a.sev || a.i - b.i);
}

const OUT_SCENARIOS = {};
for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) {
  const t0 = Date.now();
  const S = loadScenario(sc);
  const get = makeValueAt(S, sc);
  const byYear = {};
  const firstCells = {}, newCells = {}, newArea = {};
  const countryMinYear = {};
  const candidates = {};
  const crossedIdx = {};
  for (const sym of SYMPTOMS) {
    byYear[sym.key] = {
      cells: new Array(YEARS).fill(0), areaMkm2: new Array(YEARS).fill(0), countries: new Array(YEARS).fill(0),
      newCells: new Array(YEARS).fill(0), newAreaMkm2: new Array(YEARS).fill(0),
      population: new Array(YEARS).fill(0), newPopulation: new Array(YEARS).fill(0),
    };
    firstCells[sym.key] = new Array(YEARS).fill(0);
    newCells[sym.key] = new Array(YEARS).fill(0);
    newArea[sym.key] = new Array(YEARS).fill(0);
    countryMinYear[sym.key] = new Map();
    candidates[sym.key] = [];
    crossedIdx[sym.key] = Array.from({ length: YEARS }, () => []);
  }
  // SSP-consistent population exposure (GPWv4 Rev11 historical + Jones & O'Neill 2020 SSP projections)
  const popBase = readPopulationSlice('baseline', null);
  const popAnchors = [];
  if (popBase) popAnchors.push({ year: 2005, grid: popBase });
  for (const a of [2030, 2050, 2070, 2090]) {
    const g = readPopulationSlice(sc, a);
    if (g) popAnchors.push({ year: a, grid: g });
  }
  const popGridForYear = (yy) => {
    const out = new Float64Array(N);
    if (!popAnchors.length) return out;
    if (yy <= popAnchors[0].year) { const g = popAnchors[0].grid; for (let i = 0; i < N; i++) out[i] = g[i]; return out; }
    if (yy >= popAnchors[popAnchors.length - 1].year) { const g = popAnchors[popAnchors.length - 1].grid; for (let i = 0; i < N; i++) out[i] = g[i]; return out; }
    let j = 0;
    while (j < popAnchors.length - 2 && yy > popAnchors[j + 1].year) j++;
    const a = popAnchors[j], b = popAnchors[j + 1];
    const t = (yy - a.year) / (b.year - a.year);
    for (let i = 0; i < N; i++) out[i] = a.grid[i] + (b.grid[i] - a.grid[i]) * t;
    return out;
  };
  const popAtCell = (i, yy) => {
    if (!popAnchors.length) return null;
    if (yy <= popAnchors[0].year) return popAnchors[0].grid[i];
    if (yy >= popAnchors[popAnchors.length - 1].year) return popAnchors[popAnchors.length - 1].grid[i];
    let j = 0;
    while (j < popAnchors.length - 2 && yy > popAnchors[j + 1].year) j++;
    const a = popAnchors[j], b = popAnchors[j + 1];
    const t = (yy - a.year) / (b.year - a.year);
    return a.grid[i] + (b.grid[i] - a.grid[i]) * t;
  };
  let dataCells = 0;
  for (const i of LAND_IDXS) {
    const lat = CELL_LAT[i], lon = CELL_LON[i], area = CELL_AREA[i];
    const ci = countryForCell(i, lat);
    const row = Math.floor(i / NLON), col = i % NLON;
    const rx5b = S.base.rx5day ? S.base.rx5day[i] : NaN;
    const r95b = S.localBase?.r95p ? S.localBase.r95p[i] : NaN;
    const first = {};
    let migEndVal = NaN, migEndSet = false;
    for (let y = 2025; y <= 2100; y++) {
      const vals = {
        heat35: get.at('heat35', i, y),
        hi39: get.at('hi39', i, y),
        heat40: get.at('heat40', i, y),
        drought: get.at('drought', i, y),
        flood: get.at('flood', i, y),
        extreme: get.at('extreme', i, y),
        wildfire: get.at('wildfire', i, y),
        local_extreme_heat: get.at('local_extreme_heat', i, y),
        local_extreme_rain: get.at('local_extreme_rain', i, y),
        mig_out: y >= 2030 ? get.at('mig_out', i, y) : NaN,
        mig_in: y >= 2030 ? get.at('mig_in', i, y) : NaN,
      };
      if (y === 2030 && Number.isFinite(vals.heat35)) dataCells++;
      for (const sym of SYMPTOMS) {
        if (first[sym.key] !== undefined) continue;
        if ((sym.key === 'mig_out' || sym.key === 'mig_in') && y < 2030) continue;
        const ok = (sym.key === 'heat35') ? vals.heat35 >= 10
          : (sym.key === 'hi39') ? vals.hi39 >= 10
          : (sym.key === 'heat40') ? vals.heat40 >= 5
          : (sym.key === 'drought') ? vals.drought <= -1.5
          : (sym.key === 'flood') ? (Number.isFinite(rx5b) && rx5b > 0 && vals.flood / rx5b >= 1.3 && vals.flood - rx5b >= 15)
          : (sym.key === 'wildfire') ? vals.wildfire >= 40
          : (sym.key === 'local_extreme_heat') ? vals.local_extreme_heat >= 60
          : (sym.key === 'local_extreme_rain') ? (Number.isFinite(r95b) && r95b > 0 && vals.local_extreme_rain / r95b >= 1.25 && (vals.local_extreme_rain - r95b) >= 10)
          : (sym.key === 'extreme') ? vals.extreme >= 40
          : (sym.key === 'mig_out') ? vals.mig_out <= -5
          : (sym.key === 'mig_in') ? vals.mig_in >= 5 : false;
        if (ok) first[sym.key] = y;
      }
      if (y === 2050 && !migEndSet) {
        migEndVal = vals.mig_in;
        migEndSet = true;
      }
    }
    // Groundswell horizon is 2050: only count a migration crossing if the 2050 value itself is on that side of the threshold,
    // and report the first year along the path that reaches the 2050-side threshold (avoids transient dips that recover).
    for (const mkey of ['mig_out', 'mig_in']) {
      if (first[mkey] === undefined) continue;
      const okEnd = mkey === 'mig_out' ? migEndVal <= -5 : migEndVal >= 5;
      if (!okEnd) { delete first[mkey]; continue; }
      let fy = first[mkey];
      for (let y = 2030; y <= 2050; y++) {
        const v = get.migAt(i, y);
        if (mkey === 'mig_out' ? v <= -5 : v >= 5) { fy = y; break; }
      }
      first[mkey] = fy;
    }
    // end values at 2100 for severity; migration at 2050
    const endVals = {
      heat35: get.at('heat35', i, 2100),
      hi39: get.at('hi39', i, 2100),
      heat40: get.at('heat40', i, 2100),
      drought: get.at('drought', i, 2100),
      flood: get.at('flood', i, 2100),
      extreme: get.at('extreme', i, 2100),
      wildfire: get.at('wildfire', i, 2100),
      local_extreme_heat: get.at('local_extreme_heat', i, 2100),
      local_extreme_rain: get.at('local_extreme_rain', i, 2100),
      mig_out: migEndVal,
      mig_in: migEndVal,
    };
    const place = eventPlace(ci, lat, lon);
    const inGroundswell = Boolean(place.iso3) && GROUNDSWELL_ORIGINS.has(place.iso3);
    for (const sym of SYMPTOMS) {
      const fy = first[sym.key];
      if (fy === undefined) continue;
      if ((sym.key === 'mig_out' || sym.key === 'mig_in') && !inGroundswell) continue;
      const yi = fy - START_YEAR;
      newCells[sym.key][yi]++;
      newArea[sym.key][yi] += area;
      crossedIdx[sym.key][yi].push(i);
      if (ci.code) {
        const prev = countryMinYear[sym.key].get(ci.code);
        if (prev === undefined || fy < prev) countryMinYear[sym.key].set(ci.code, fy);
      }
      let sev;
      switch (sym.key) {
        case 'heat35': sev = endVals.heat35; break;
        case 'hi39': sev = endVals.hi39; break;
        case 'heat40': sev = endVals.heat40; break;
        case 'drought': sev = -endVals.drought; break;
        case 'flood': sev = Number.isFinite(rx5b) && rx5b > 0 ? endVals.flood / rx5b : 0; break;
        case 'wildfire': sev = endVals.wildfire; break;
        case 'local_extreme_heat': sev = endVals.local_extreme_heat; break;
        case 'local_extreme_rain': sev = Number.isFinite(r95b) && r95b > 0 ? endVals.local_extreme_rain / r95b : 0; break;
        case 'extreme': sev = endVals.extreme; break;
        case 'mig_out': sev = -endVals.mig_out; break;
        case 'mig_in': sev = endVals.mig_in; break;
      }
      if (place.iso3 && !['ATA', 'ATF', 'SGS'].includes(place.iso3.toUpperCase())) {
        candidates[sym.key].push({ i, row, col, fy, lat, lon, ci, place, region: place.region, sev: Number.isFinite(sev) ? sev : 0 });
      }
    }
  }
  // Population exposure by year (SSP-consistent projected population in crossed cells)
  if (popAnchors.length) {
    const cumIdx = {};
    for (const sym of SYMPTOMS) cumIdx[sym.key] = [];
    for (let k = 0; k < YEARS; k++) {
      const pg = popGridForYear(START_YEAR + k);
      for (const sym of SYMPTOMS) {
        let newP = 0;
        for (const idx of crossedIdx[sym.key][k]) { newP += pg[idx]; cumIdx[sym.key].push(idx); }
        let cumP = 0;
        for (const idx of cumIdx[sym.key]) cumP += pg[idx];
        byYear[sym.key].newPopulation[k] = Math.round(newP);
        byYear[sym.key].population[k] = Math.round(cumP);
      }
    }
  }
  // cumulative arrays + events
  const events = [];
  for (const sym of SYMPTOMS) {
    let cCum = 0, aCum = 0;
    const minMap = countryMinYear[sym.key];
    let countryMapVals = [...minMap.values()];
    for (let k = 0; k < YEARS; k++) {
      const y = START_YEAR + k;
      cCum += newCells[sym.key][k];
      aCum += newArea[sym.key][k];
      byYear[sym.key].cells[k] = cCum;
      byYear[sym.key].areaMkm2[k] = Math.round(aCum * 10) / 10;
      byYear[sym.key].newCells[k] = newCells[sym.key][k];
      byYear[sym.key].newAreaMkm2[k] = Math.round(newArea[sym.key][k] * 10) / 10;
      byYear[sym.key].countries[k] = countryMapVals.filter((v) => v <= y).length;
    }
    const picked = pickEvents(candidates[sym.key], sym.key, 20, 900, resolvePopupPlace);
    if (picked.length < 20) console.warn(`  note: ${sc} ${sym.key} only ${picked.length} clickable representative popups`);
    for (const c of picked) {
      const series = new Array(YEARS);
      const varName = sym.key === 'heat35' ? 'hd35' : sym.key === 'hi39' ? 'hi39' : sym.key === 'heat40' ? 'hd40' : sym.key === 'drought' ? 'spei12' : sym.key === 'flood' ? 'rx5day' : null;
      for (let k = 0; k < YEARS; k++) {
        const y = START_YEAR + k;
        let val;
        if (sym.key === 'extreme') val = get.extAt(c.i, y);
        else if (sym.key === 'wildfire') val = get.fireAt(c.i, y);
        else if (sym.key === 'local_extreme_heat') val = get.localAt('tx95p')(c.i, y);
        else if (sym.key === 'local_extreme_rain') val = get.localAt('r95p')(c.i, y);
        else if (sym.key === 'mig_out' || sym.key === 'mig_in') val = y < 2030 ? NaN : get.migAt(c.i, y);
        else val = get.rawAt(varName)(c.i, y);
        if (!Number.isFinite(val)) series[k] = null;
        else {
          const decimals = sym.key === 'drought' ? 2 : sym.key === 'flood' ? 1 : 1;
          series[k] = Math.round(val * 10 ** decimals) / 10 ** decimals;
        }
      }
      // fill migration series after 2050 held? get.migAt holds 2050; good; before 2030 null
      const baseVal = sym.key === 'flood' ? (Number.isFinite(S.base.rx5day?.[c.i]) ? Math.round(S.base.rx5day[c.i] * 10) / 10 : null)
        : sym.key === 'wildfire' ? (Number.isFinite(S.fireBase?.[c.i]) ? Math.round(S.fireBase[c.i] * 10) / 10 : null)
        : sym.key === 'local_extreme_heat' ? (Number.isFinite(S.localBase?.tx95p?.[c.i]) ? Math.round(S.localBase.tx95p[c.i] * 10) / 10 : null)
        : sym.key === 'local_extreme_rain' ? (Number.isFinite(S.localBase?.r95p?.[c.i]) ? Math.round(S.localBase.r95p[c.i] * 10) / 10 : null)
        : (varName && S.base[varName] ? (Number.isFinite(S.base[varName][c.i]) ? Math.round(S.base[varName][c.i] * (sym.key === 'drought' ? 100 : 10)) / (sym.key === 'drought' ? 100 : 10) : null) : null);
      const place = c.place || eventPlace(c.ci, c.lat, c.lon);
      const display = c.display || { lat: c.lat, lon: c.lon, snapped: false, country: place.name, iso3: place.iso3 || null };
      const popCross = popAnchors.length ? popAtCell(c.i, c.fy) : null;
      const pop2100 = popAnchors.length ? popAtCell(c.i, 2100) : null;
      events.push({
        id: `${sc}-${sym.key}-${display.lat.toFixed(2)}-${display.lon.toFixed(2)}`,
        symptomKey: sym.key,
        lat: display.lat, lon: display.lon,
        cellLat: c.lat, cellLon: c.lon,
        snappedToPlace: Boolean(display.snapped),
        snappedKm: display.snapped ? display.snappedKm : null,
        country: display.country || place.name,
        iso3: display.iso3 || place.iso3 || null,
        region: c.region,
        firstYear: c.fy,
        already: c.fy === 2025 && sym.key !== 'mig_out' && sym.key !== 'mig_in',
        severity: Math.round(c.sev * 100) / 100,
        baseline: baseVal,
        populationCrossing: popCross === null ? null : Math.round(popCross),
        population2100: pop2100 === null ? null : Math.round(pop2100),
        series,
      });
    }
  }
  OUT_SCENARIOS[sc] = { byYear, events };
  const regCount = {};
  for (const e of events) regCount[e.region] = (regCount[e.region] || 0) + 1;
  console.log(`${sc}: ${events.length} popup events · ${LAND_IDXS.length} land cells · ${Math.round((Date.now() - t0) / 100) / 10}s · regions:`, JSON.stringify(regCount));
}

const out = {
  meta: {
    generatedAt: new Date().toISOString(),
    grid: GRID,
    cellResolutionNote: 'All thresholds evaluated on the baked 0.5° (~50 km) lattice, land cells only.',
    years: { start: 2025, end: 2100, count: YEARS },
    landCells: LAND_IDXS.length,
    crossingNote: 'First interpolated year (2025–2100; Groundswell 2030–2050) at which the 20-year multi-model median crosses the threshold. Not a forecast of an event date; cells are ~50 km and smooth local extremes. Extreme-weather and migration symptoms use their own scenarios/horizons; migration is internal movement inside 112 low- and middle-income countries only (high-income countries are not modelled as origins). All four SSP slices now use the rebuilt origin-snapped Groundswell grid (no cross-border spillover; proxy countries included in SSP1-2.6). Representative popups only use mapped land/nearby-settlement locations that open a valid place dossier; isolated/unmapped land cells remain in grid counts but are not plotted as popups.',
    populationNote: 'population and newPopulation count people living in cells where a threshold has crossed by the selected year (cumulative) or first crosses that year, using SSP-consistent GPWv4 Rev11 / Jones & O\'Neill (2020) population projections for the same scenario and year. These are exposure counts, not deaths, damages or migration; population pathways are not forecasts and 0.5° cells smooth settlements.',
    caveat: 'Screening thresholds chosen from the app’s existing place-threshold logic and published impacts; cells/area are hazard extents and population is projected exposure, not deaths or damages. Representative popups are balanced across affected World Bank regions and crossing-year bands (not a random or cell-proportional sample). No probabilities of collapse or conflict.',
    sources: SOURCE_LINKS,
  },
  symptoms: SYMPTOMS.map((s) => ({ ...s, sources: s.sources.map((k) => ({ key: k, ...SOURCE_LINKS[k] })) })),
  scenarios: OUT_SCENARIOS,
};
fs.writeFileSync(OUT, JSON.stringify(out));
const kb = fs.statSync(OUT).size / 1024;
console.log(`Wrote ${OUT} (${kb.toFixed(0)} KB)`);
