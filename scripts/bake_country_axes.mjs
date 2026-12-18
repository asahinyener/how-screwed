#!/usr/bin/env node
/**
 * Bake the country × axis research matrix from World Bank Open Data (API v2).
 *
 * Output: server/data/country_axes.json
 *   - meta (sources, indicators, indicator years, method notes, generation time)
 *   - countries: { iso3: { name, iso2, region, income, capital, lat, lon, indicators, axisBaseline, coverage } }
 *   - aggregates: { region: {...}, income: {...}, world: {...} } — mean axisBaseline scores per group
 *
 * Axis baseline scores are transparent screening indices (0–100, higher = more exposed / lower capacity)
 * built only from static country indicators. Climate projections are layered on per place by
 * server/axes.js (the ten axis "agents"); this script only bakes the country matrix.
 *
 * Usage: node scripts/bake_country_axes.mjs
 * Requires network access to api.worldbank.org (public, no key). Data: World Bank Open Data, CC BY 4.0.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'server', 'data', 'country_axes.json');
const BASE = 'https://api.worldbank.org/v2';

const INDICATORS = {
  population: { id: 'SP.POP.TOTL', name: 'Population, total' },
  pop65: { id: 'SP.POP.65UP.TO.ZS', name: 'Population ages 65 and above (% of total)' },
  pop14: { id: 'SP.POP.0014.TO.ZS', name: 'Population ages 0–14 (% of total)' },
  urban: { id: 'SP.URB.TOTL.IN.ZS', name: 'Urban population (% of total)' },
  gdpPcPPP: { id: 'NY.GDP.PCAP.PP.CD', name: 'GDP per capita, PPP (current international $)' },
  gdpPc: { id: 'NY.GDP.PCAP.CD', name: 'GDP per capita (current US$)' },
  healthExp: { id: 'SH.XPD.CHEX.GD.ZS', name: 'Current health expenditure (% of GDP)' },
  foodImports: { id: 'TM.VAL.FOOD.ZS.UN', name: 'Food imports (% of merchandise imports)' },
  agriGdp: { id: 'NV.AGR.TOTL.ZS', name: 'Agriculture, forestry, and fishing, value added (% of GDP)' },
  arable: { id: 'AG.LND.ARBL.ZS', name: 'Arable land (% of land area)' },
  forest: { id: 'AG.LND.FRST.ZS', name: 'Forest area (% of land area)' },
  cerealYield: { id: 'AG.YLD.CREL.KG', name: 'Cereal yield (kg per hectare)' },
  undernourish: { id: 'SN.ITK.DEFC.ZS', name: 'Prevalence of undernourishment (% of population)' },
  freshwaterPc: { id: 'ER.H2O.INTR.PC', name: 'Renewable internal freshwater resources per capita (m³)' },
  electricity: { id: 'EG.ELC.ACCS.ZS', name: 'Access to electricity (% of population)' },
  tradeGdp: { id: 'NE.TRD.GNFS.ZS', name: 'Trade (% of GDP)' },
  importsGdp: { id: 'NE.IMP.GNFS.ZS', name: 'Imports of goods and services (% of GDP)' },
  debtGdp: { id: 'GC.DOD.TOTL.GD.ZS', name: 'Central government debt, total (% of GDP)' },
  lifeExp: { id: 'SP.DYN.LE00.IN', name: 'Life expectancy at birth (years)' },
  poverty: { id: 'SI.POV.DDAY', name: 'Poverty headcount ratio at $2.15 a day (2017 PPP, % of population)' },
  gini: { id: 'SI.POV.GINI', name: 'Gini index' },
  popGrowth: { id: 'SP.POP.GROW', name: 'Population growth (annual %)' },
  fertilizer: { id: 'AG.CON.FERT.ZS', name: 'Fertilizer consumption (kg per hectare of arable land)' },
  oopHealth: { id: 'SH.XPD.OOPC.CH.ZS', name: 'Out-of-pocket expenditure (% of current health expenditure)' },
  foodProduction: { id: 'AG.PRD.FOOD.XD', name: 'Food production index (2014–2016 = 100)' },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'how-cooked-country-matrix/1.0' } });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json;
    } catch (e) {
      lastErr = e;
      await sleep(600 * (i + 1));
    }
  }
  throw lastErr;
}

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
/** piecewise-linear interpolation, knots sorted ascending by x */
function interp(x, knots) {
  if (x === null || x === undefined || Number.isNaN(Number(x))) return null;
  const v = Number(x);
  if (v <= knots[0][0]) return knots[0][1];
  if (v >= knots[knots.length - 1][0]) return knots[knots.length - 1][1];
  for (let i = 0; i < knots.length - 1; i++) {
    const [x0, y0] = knots[i];
    const [x1, y1] = knots[i + 1];
    if (v >= x0 && v <= x1) return y0 + ((y1 - y0) * (v - x0)) / (x1 - x0);
  }
  return knots[knots.length - 1][1];
}
const log10 = (v) => (v && v > 0 ? Math.log10(v) : null);
function combine(parts) {
  const valid = parts.filter(([val]) => val !== null && val !== undefined && !Number.isNaN(val));
  if (!valid.length) return { score: null, coverage: 0 };
  const w = valid.reduce((s, [v, wt]) => s + wt, 0);
  return { score: clamp(valid.reduce((s, [v, wt]) => s + v * wt, 0) / w), coverage: valid.reduce((s, [, wt]) => s + wt, 0) };
}
export function band(score) {
  if (score === null || score === undefined) return 'No data';
  if (score < 20) return 'Low';
  if (score < 40) return 'Moderate';
  if (score < 60) return 'High';
  if (score < 80) return 'Very high';
  return 'Extreme';
}

function computeCountryAxes(c) {
  const i = c.indicators;
  const val = (k) => (i[k] && i[k].value !== null && i[k].value !== undefined ? i[k].value : null);
  const logGdpPpp = log10(val('gdpPcPPP') ?? val('gdpPc'));
  const logFresh = log10(val('freshwaterPc'));

  // Shared static sub-scores (0–100, higher = more exposed / more vulnerable)
  const incomeVuln = logGdpPpp === null ? null : interp(logGdpPpp, [[3.2, 100], [3.6, 82], [4.0, 60], [4.4, 36], [4.8, 17], [5.2, 6]]);
  const ageVuln = val('pop65') === null ? null : interp(val('pop65'), [[2, 0], [6, 16], [10, 36], [15, 60], [20, 78], [26, 94], [32, 100]]);
  const healthSystemVuln = combine([
    [val('healthExp') === null ? null : interp(val('healthExp'), [[2, 100], [4, 70], [6, 45], [9, 20], [12, 8]]), 0.6],
    [val('oopHealth') === null ? null : interp(val('oopHealth'), [[10, 10], [25, 35], [40, 60], [60, 85], [80, 100]]), 0.4],
  ]).score;
  const wgiAvg = ['govEff', 'corruption', 'stability'].map(val).filter((v) => v !== null && v !== undefined);
  const wgi = wgiAvg.length ? wgiAvg.reduce((a, b) => a + b, 0) / wgiAvg.length : null;
  const governanceVuln = wgi === null ? null : interp(wgi, [[-1.5, 98], [-1.0, 84], [-0.5, 65], [0, 45], [0.5, 26], [1.0, 12], [1.5, 4], [2.0, 1]]);
  const underVuln = val('undernourish') === null ? null : interp(val('undernourish'), [[2.5, 0], [5, 18], [10, 40], [20, 68], [35, 90], [50, 100]]);
  const agriVuln = val('agriGdp') === null ? null : interp(val('agriGdp'), [[1, 0], [5, 15], [12, 38], [25, 68], [45, 92], [60, 100]]);
  const foodImportVuln = val('foodImports') === null ? null : interp(val('foodImports'), [[8, 8], [15, 22], [25, 42], [40, 65], [60, 88], [80, 100]]);
  const waterResourceVuln = logFresh === null ? null : interp(logFresh, [[2.0, 96], [2.5, 78], [3.0, 58], [3.5, 38], [4.0, 20], [4.5, 8], [5.0, 3]]);
  const electricityVuln = val('electricity') === null ? null : clamp(100 - val('electricity'));
  const importVuln = val('importsGdp') === null ? null : interp(val('importsGdp'), [[15, 10], [25, 28], [40, 52], [60, 74], [90, 92], [130, 100]]);
  const forestVuln = val('forest') === null ? null : interp(val('forest'), [[5, 8], [20, 28], [40, 52], [60, 72], [80, 88], [95, 96]]);
  const povertyVuln = val('poverty') === null ? null : interp(val('poverty'), [[1, 5], [5, 25], [15, 55], [30, 78], [50, 94], [70, 100]]);
  const debtVuln = val('debtGdp') === null ? null : interp(val('debtGdp'), [[20, 8], [40, 25], [60, 45], [90, 70], [130, 90], [180, 100]]);
  const lat = c.lat === null || c.lat === undefined ? null : Number(c.lat);
  const absLat = lat === null ? null : Math.abs(lat);
  const tropical = absLat === null ? null : absLat < 24 ? 1 : 0;
  const europeOrNA = /Europe|North America/i.test(c.region || '');
  const tippingProxy = absLat === null && !europeOrNA ? null : clamp(26 + (absLat !== null && absLat < 24 ? 20 : 0) + (europeOrNA && absLat !== null && absLat >= 32 && absLat <= 66 ? 24 : 0) + (absLat !== null && absLat < 12 ? 8 : 0));

  const axes = {};
  // 1. Heat & health
  axes.heatHealth = combine([[ageVuln, 0.4], [healthSystemVuln, 0.3], [incomeVuln, 0.3]]);
  // 2. Food & agriculture
  axes.food = combine([[underVuln, 0.35], [agriVuln, 0.25], [foodImportVuln, 0.2], [incomeVuln, 0.2]]);
  // 3. Water
  axes.water = combine([[waterResourceVuln, 0.65], [agriVuln, 0.15], [incomeVuln, 0.2]]);
  // 4. Energy & infrastructure
  axes.infrastructure = combine([[electricityVuln, 0.4], [incomeVuln, 0.35], [val('urban') === null ? null : clamp(100 - val('urban')), 0.25]]);
  // 5. Trade & supply chains
  axes.trade = combine([[foodImportVuln, 0.3], [importVuln, 0.3], [incomeVuln, 0.25], [underVuln, 0.15]]);
  // 6. Conflict & fragility
  axes.conflict = combine([[governanceVuln, 0.5], [povertyVuln, 0.2], [underVuln, 0.2], [incomeVuln, 0.1]]);
  // 7. Migration & displacement (static baseline: rural/agricultural dependence, income, water/food stress)
  axes.migration = combine([[incomeVuln, 0.35], [agriVuln, 0.25], [underVuln, 0.2], [waterResourceVuln, 0.2]]);
  // 8. Ecosystems & fisheries
  axes.ecosystems = combine([[forestVuln, 0.3], [agriVuln, 0.2], [waterResourceVuln, 0.2], [tropical === null ? null : tropical * 70 + 15, 0.3]]);
  // 9. Tipping points & sea level (static place-agnostic proxy; refined per place by the axis agent)
  axes.tipping = { score: tippingProxy, coverage: tippingProxy === null ? 0 : 0.5 };
  // 10. Adaptation & fiscal capacity (higher = lower capacity)
  axes.adaptation = combine([[incomeVuln, 0.35], [governanceVuln, 0.3], [debtVuln, 0.2], [healthSystemVuln, 0.15]]);

  let totalW = 0; let covW = 0;
  for (const [k, v] of Object.entries(axes)) {
    const minPossibleW = { heatHealth: 0.7, food: 0.55, water: 0.85, infrastructure: 0.65, trade: 0.7, conflict: 0.7, migration: 0.8, ecosystems: 0.7, tipping: 0.5, adaptation: 0.75 }[k] || 0.6;
    v.score = v.score === null ? null : Math.round(v.score * 10) / 10;
    v.level = band(v.score);
    v.coverage = v.score === null ? 0 : Math.round(Math.min(1, v.coverage / minPossibleW) * 100) / 100;
    totalW += minPossibleW; covW += v.coverage * minPossibleW;
  }
  return { axes, coverage: Math.round((covW / totalW) * 100) / 100 };
}

function meanAxes(list) {
  const keys = ['heatHealth', 'food', 'water', 'infrastructure', 'trade', 'conflict', 'migration', 'ecosystems', 'tipping', 'adaptation'];
  const out = {};
  for (const k of keys) {
    const vals = list.map((c) => c.axisBaseline?.[k]?.score).filter((v) => v !== null && v !== undefined);
    out[k] = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  }
  out._count = list.length;
  return out;
}

async function main() {
  console.log('Fetching country metadata…');
  const metaJson = await getJson(`${BASE}/country?format=json&per_page=400`);
  const rawCountries = metaJson[1] || [];
  const countries = {};
  for (const c of rawCountries) {
    if (!c.id || c.region?.id === 'NA' || c.region?.value === 'Aggregates') continue;
    if (String(c.id).length !== 3) continue;
    countries[c.id.toUpperCase()] = {
      iso3: c.id.toUpperCase(), iso2: c.iso2Code, name: c.name,
      region: (c.region?.value || '').trim(), income: c.incomeLevel?.id || null, incomeName: (c.incomeLevel?.value || '').trim(),
      capital: c.capitalCity || null,
      lat: c.latitude ? Number(c.latitude) : null, lon: c.longitude ? Number(c.longitude) : null,
      indicators: {},
    };
  }
  console.log(`Countries/economies: ${Object.keys(countries).length}`);

  const indicatorMeta = {};
  const keys = Object.keys(INDICATORS);
  let done = 0;
  const concurrency = 3;
  let idx = 0;
  async function worker() {
    while (idx < keys.length) {
      const key = keys[idx++];
      const { id, name } = INDICATORS[key];
      try {
        const json = await getJson(`${BASE}/country/all/indicator/${id}?format=json&per_page=400&mrnev=1`);
        const rows = json[1] || [];
        let latest = null; let n = 0;
        for (const r of rows) {
          const iso = String(r.countryiso3code || '').toUpperCase();
          if (!countries[iso] || r.value === null || r.value === undefined) continue;
          const y = Number(r.date) || 0;
          if (!countries[iso].indicators[key] || y > countries[iso].indicators[key].year) {
            countries[iso].indicators[key] = { value: typeof r.value === 'number' ? r.value : Number(r.value), year: y };
            n++;
          }
          if (!latest || y > latest.year) latest = { year: y };
        }
        indicatorMeta[key] = { id, name, countries: n, latestYear: latest?.year ?? null };
        done++;
        console.log(`  [${done}/${keys.length}] ${key} (${id}) → ${n} countries, latest ${latest?.year ?? 'n/a'}`);
      } catch (e) {
        indicatorMeta[key] = { id, name, error: e.message };
        done++;
        console.warn(`  [${done}/${keys.length}] ${key} (${id}) FAILED: ${e.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Compute axis baselines
  const list = Object.values(countries);
  for (const c of list) {
    const r = computeCountryAxes(c);
    c.axisBaseline = r.axes;
    c.coverage = r.coverage;
    c.indicators = Object.fromEntries(Object.entries(c.indicators).map(([k, v]) => [k, v]));
  }
  // Group averages (region, income, world)
  const byRegion = {}; const byIncome = {};
  for (const c of list) {
    (byRegion[c.region] ||= []).push(c);
    if (c.income) (byIncome[c.income] ||= []).push(c);
  }
  const aggregates = {
    world: meanAxes(list),
    regions: Object.fromEntries(Object.entries(byRegion).map(([k, v]) => [k, meanAxes(v)])),
    incomes: Object.fromEntries(Object.entries(byIncome).map(([k, v]) => [k, meanAxes(v)])),
  };
  // Summaries for coverage
  const out = {
    meta: {
      source: 'World Bank Open Data (World Development Indicators, Worldwide Governance Indicators), API v2',
      sourceUrl: 'https://data.worldbank.org/',
      license: 'World Bank Open Data — CC BY 4.0 (terms: https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets)',
      generatedAt: new Date().toISOString(),
      apiLastUpdated: metaJson[0]?.lastupdated || null,
      axisMethod: 'Transparent screening indices (0–100, higher = more exposed or lower adaptive capacity) built from static country indicators only. Climate hazard, scenario, year and place-specific evidence are layered on at report time by the ten axis agents in server/axes.js. Missing indicators are renormalised; countries with missing data are flagged and fall back to income-group/region proxies in the UI.',
      axisKeys: ['heatHealth', 'food', 'water', 'infrastructure', 'trade', 'conflict', 'migration', 'ecosystems', 'tipping', 'adaptation'],
      indicators: indicatorMeta,
    },
    countries,
    aggregates,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out));
  const size = fs.statSync(OUT).size;
  console.log(`Wrote ${OUT} (${(size / 1024).toFixed(0)} KB, ${list.length} countries)`);
  for (const iso of ['GBR', 'USA', 'DEU', 'NGA', 'IND', 'CHN', 'BRA', 'AUS', 'EGY', 'ARE', 'FJI']) {
    const c = countries[iso];
    if (!c) continue;
    const axes = Object.fromEntries(Object.entries(c.axisBaseline).map(([k, v]) => [k, `${Math.round(v.score ?? -1)} ${v.level}`]));
    console.log(iso, c.name, c.income, c.region, 'coverage', c.coverage, axes);
  }
  console.log('Group aggregates world:', Object.fromEntries(Object.entries(aggregates.world).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, Math.round(v)])));
}
main().catch((e) => { console.error(e); process.exit(1); });
