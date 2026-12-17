/**
 * Cross-border climate-migration corridor proxy.
 *
 * Groundswell only projects internal climate migration (112 low/middle-income countries, to 2050).
 * To make cross-border pressure visible without inventing a forecast, we combine:
 *   - Groundswell projected internal climate migrants at the origin country, and
 *   - UN DESA International Migrant Stock 2024 bilateral diaspora shares.
 *
 * For a destination country: sum over modelled origins of origin's projected internal climate
 * migrants × share of that origin's 2024 emigrants already living in the destination.
 * For an origin country: its main existing diaspora corridors, with the same corridor-weighted
 * potential leaving along each.
 *
 * This is an upper-bound corridor-weighted thought experiment, NOT a prediction of border crossings.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { round2 } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'crossborder_manifest.json'), 'utf8'));
const GS_MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'groundswell_manifest.json'), 'utf8'));

const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const GS = ['optimistic', 'climate_friendly', 'inclusive', 'pessimistic'];
// Same pathway mapping as Groundswell's country totals in server/migration.js.
const MIX = {
  ssp126: [{ slot: 0, w: 1 }],
  ssp245: [{ slot: 0, w: 0.5 }, { slot: 2, w: 0.5 }],
  ssp370: [{ slot: 2, w: 0.5 }, { slot: 3, w: 0.5 }],
  ssp585: [{ slot: 3, w: 1 }],
};
const MIX_LABEL = {
  ssp126: 'low-emissions slot',
  ssp245: 'midpoint of low and inclusive development',
  ssp370: 'midpoint of inclusive and pessimistic development',
  ssp585: 'pessimistic reference',
};


/** Groundswell country total for one origin, using the same pathway/year interpolation as migration.js. */
function countryValue(iso3, scenario, year) {
  const meta = GS_MANIFEST.countries[String(iso3 || '').toLowerCase()];
  if (!meta) return null;
  const mix = MIX[scenario] || MIX.ssp370;
  const y = Math.max(2030, Math.min(2050, Number(year) || 2050));
  const weights = y <= 2030 ? [1, 0, 0] : y >= 2050 ? [0, 0, 1] : y <= 2040 ? [(2040 - y) / 10, (y - 2030) / 10, 0] : [0, (2050 - y) / 10, 1 - (2050 - y) / 10];
  let migrants = 0, min = 0, max = 0, population = 0;
  for (const { slot, w } of mix) {
    const t = meta.totals[GS[slot]];
    for (let yi = 0; yi < 3; yi++) {
      if (!weights[yi]) continue;
      migrants += w * weights[yi] * t[yi].migrants;
      min += w * weights[yi] * t[yi].min;
      max += w * weights[yi] * t[yi].max;
      population += w * weights[yi] * t[yi].population;
    }
  }
  return { migrants: Math.round(migrants), min: Math.round(min), max: Math.round(max), population: Math.round(population), sharePct: population > 0 ? round2((migrants / population) * 100) : 0, proxy: Boolean(meta.optimistic_proxy) };
}

const YEARS = [2030, 2040, 2050];
function interp3(arr, year) {
  if (year <= 2030) return arr[0];
  if (year >= 2050) return arr[2];
  if (year <= 2040) return arr[0] + ((arr[1] - arr[0]) * (year - 2030)) / 10;
  return arr[1] + ((arr[2] - arr[1]) * (year - 2040)) / 10;
}
function mixPressure(dest, scenario, year) {
  let total = 0;
  for (const { slot, w } of MIX[scenario]) {
    total += w * interp3(dest.pressures[GS[slot]], year);
  }
  return total;
}

/**
 * @param {{iso3?:string|null, countryName?:string|null, year:number, scenario:string}} args
 */
export function lookupCrossBorder({ iso3, countryName, year, scenario }) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const yReq = Number(year) || 2050;
  const dataYear = Math.max(2030, Math.min(2050, yReq));
  const clampedToHorizon = yReq > 2050;
  const code = iso3 ? String(iso3).toLowerCase() : null;
  const dest = code ? DATA.destinations[code] : null;
  const origin = code ? DATA.origins[code] : null;

  if (!dest && !origin) {
    return {
      available: false,
      iso3: code ? code.toUpperCase() : null,
      countryName: countryName || null,
      reason: 'No UN DESA 2024 bilateral corridor data for this country.',
      source: 'UN DESA International Migrant Stock 2024 + World Bank Groundswell',
      method: DATA.method,
      caveats: DATA.caveats,
      world: DATA.world,
    };
  }

  let inbound = null;
  if (dest) {
    const population = dest.population2024 || null;
    const migrants = Math.round(mixPressure(dest, sc, dataYear));
    const byYear = YEARS.map((yy) => ({ year: yy, migrants: Math.round(mixPressure(dest, sc, yy)) }));
    const p2050 = mixPressure(dest, sc, 2050);
    const topOrigins = (dest.topOrigins || [])
      .map((o) => {
        const gv = countryValue(o.code, sc, dataYear);
        const share = (o.corridorSharePct || 0) / 100;
        const potential = gv ? gv.migrants * share : 0;
        return {
          code: o.code,
          name: o.name,
          stock2024: o.stock2024,
          corridorSharePct: round2(o.corridorSharePct),
          potential: Math.round(potential),
        };
      })
      .filter((o) => o.potential > 0)
      .sort((a, b) => b.potential - a.potential)
      .slice(0, 7);
    inbound = {
      found: true,
      countryCode: code,
      countryName: dest.name || countryName || code.toUpperCase(),
      dataYear: Math.round(dataYear),
      clampedToHorizon,
      migrants,
      byYear,
      shareOfPopulationPct: population ? round2((migrants / population) * 100) : null,
      per1000Residents: population ? round2((migrants / population) * 1000) : null,
      population2024: population,
      stock2024: dest.stock2024 ?? null,
      stockPctPopulation: population && dest.stock2024 ? round2((dest.stock2024 / population) * 100) : null,
      topOrigins,
      p2050: Math.round(p2050),
    };
  }

  let outbound = null;
  if (origin) {
    const total = countryValue(code, sc, dataYear);
    const corridors = (origin.corridors || [])
      .map((c) => {
        const share = (c.sharePct || 0) / 100;
        return {
          code: c.code,
          name: c.name,
          stock2024: c.stock2024,
          sharePct: round2(c.sharePct),
          destStock2024: c.destStock2024 ?? null,
          destPopulation2024: c.destPopulation2024 ?? null,
          potential: total ? Math.round(total.migrants * share) : 0,
        };
      })
      .filter((c) => c.potential > 0)
      .slice(0, 7);
    outbound = {
      found: true,
      countryCode: code,
      countryName: origin.name || countryName || code.toUpperCase(),
      dataYear: Math.round(dataYear),
      clampedToHorizon,
      internalTotal: total,
      corridors,
    };
  }

  return {
    available: true,
    iso3: code ? code.toUpperCase() : null,
    countryName: countryName || dest?.name || origin?.name || null,
    scenario: sc,
    mixLabel: MIX_LABEL[sc],
    dataYear: Math.round(dataYear),
    requestYear: yReq,
    clampedToHorizon,
    inbound,
    outbound,
    world: DATA.world,
    source: 'UN DESA International Migrant Stock 2024 (bilateral matrix) + World Bank Groundswell country totals',
    method: DATA.method,
    caveats: DATA.caveats,
  };
}

const mapCache = new Map();
/**
 * Country-level inbound ceiling + top corridor flows for the global map layer and clip.
 * Explicitly an upper-bound corridor-weighted ceiling, not a forecast.
 */
export function crossBorderMapData({ scenario, year, flowLimit = 100 } = {}) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const yReq = Number(year) || 2050;
  const dataYear = Math.max(2030, Math.min(2050, yReq));
  const limit = Math.max(10, Math.min(200, Number(flowLimit) || 100));
  const key = `${sc}|${dataYear}|${limit}`;
  if (mapCache.has(key)) return mapCache.get(key);

  const destinations = [];
  for (const [code, dest] of Object.entries(DATA.destinations)) {
    if (dest.lat === null || dest.lat === undefined || dest.lon === null || dest.lon === undefined) continue;
    const migrants = Math.round(mixPressure(dest, sc, dataYear));
    if (migrants <= 0) continue;
    const pop = dest.population2024 || null;
    destinations.push({
      code,
      name: dest.name,
      lat: dest.lat,
      lon: dest.lon,
      highIncome: Boolean(dest.highIncome),
      migrants,
      sharePct: pop ? round2((migrants / pop) * 100) : null,
      per1000: pop ? round2((migrants / pop) * 1000) : null,
      population2024: pop,
      stock2024: dest.stock2024 ?? null,
    });
  }
  destinations.sort((a, b) => b.migrants - a.migrants);

  const allFlows = [];
  for (const [dcode, dest] of Object.entries(DATA.destinations)) {
    if (dest.lat === null || dest.lat === undefined || dest.lon === null || dest.lon === undefined) continue;
    if (!dest.highIncome) continue; // flows layer is specifically migration into high-income destinations
    for (const o of dest.topOrigins || []) {
      const origin = DATA.origins[o.code];
      if (!origin || origin.lat === null || origin.lat === undefined || origin.lon === null || origin.lon === undefined) continue;
      const gv = countryValue(o.code, sc, dataYear);
      if (!gv) continue;
      const potential = Math.round(gv.migrants * ((o.corridorSharePct || 0) / 100));
      if (potential <= 0) continue;
      allFlows.push({
        originCode: o.code,
        originName: o.name,
        originLat: origin.lat,
        originLon: origin.lon,
        destCode: dcode,
        destName: dest.name,
        destLat: dest.lat,
        destLon: dest.lon,
        highIncome: Boolean(dest.highIncome),
        potential,
        corridorSharePct: round2(o.corridorSharePct || 0),
      });
    }
  }
  allFlows.sort((a, b) => b.potential - a.potential);
  const flows = allFlows.slice(0, limit);

  const out = {
    scenario: sc,
    year: yReq,
    dataYear: Math.round(dataYear),
    clampedToHorizon: yReq > 2050,
    mixLabel: MIX_LABEL[sc],
    incomeSource: DATA.incomeSource || 'World Bank country income classification',
    world: DATA.world,
    destinations,
    flows,
    flowCountTotal: allFlows.length,
    source: DATA.source,
    method: DATA.method,
    caveats: DATA.caveats,
    note: 'Inbound corridor-weighted ceiling along existing 2024 diaspora shares: each Groundswell origin country’s projected internal climate migrants are multiplied by the share of that origin’s 2024 emigrants already living in the destination. This is a deliberately generous upper bound, NOT a forecast of border crossings. Groundswell covers internal movement in 112 low- and middle-income countries only, to 2050. Flows target World Bank high-income destinations; destination dots include all countries for context. Gulf states and Hong Kong show very high ceilings because existing migrant stocks are already a huge share of their population — an exposure heuristic, not a prediction that those shares will grow.',
  };
  if (mapCache.size > 60) mapCache.delete(mapCache.keys().next().value);
  mapCache.set(key, out);
  return out;
}

/** Compact one-line summary for workflow logs, receipts and action copy. */
export function crossBorderSummary(cb, yearLabelMode = 'inbound') {
  if (!cb?.available) return null;
  const parts = [];
  if (cb.inbound?.found) {
    const pct = cb.inbound.shareOfPopulationPct !== null ? ` = ${cb.inbound.shareOfPopulationPct.toFixed(1)}% of ${cb.inbound.population2024 ? 'its' : 'the'} population` : '';
    parts.push(`inbound corridor-weighted ceiling ${fmtM(cb.inbound.migrants)} by ${cb.inbound.dataYear}${pct}`);
  }
  if (yearLabelMode === 'both' && cb.outbound?.found) {
    parts.push(`outbound corridors: ${cb.outbound.corridors.slice(0, 3).map((c) => `${c.name} (${fmtM(c.potential)})`).join(', ') || '—'}`);
  }
  return parts.join(' · ') || null;
}

function fmtM(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
