import fs from 'node:fs';
import path from 'node:path';
import { landBelow, returnYears, shoreScore, stormLevels } from './lowland.js';
import { fileURLToPath } from 'node:url';
import { buildLocalCloseup } from './localCloseup.js';
import { SCENARIO_META, interpSeries, windowForYear } from './grid.js';
import {
  heatScore, dryScore, wetScore, waterStressScore, waterStressLabel,
  coastalScore, heatChangeScore, combineHeat, combineHazards, families, floodScore, riverCategory, landScore as landScoreOf, scoreTier, hazardLevel, round1, round2, interp,
} from './scoring.js';
import { lookupMigration } from './migration.js';
import { fireDanger, lookupExtreme, stormScore } from './extreme.js';
import { lookupCrossBorder } from './crossborder.js';
import { buildSystemic, buildHumanToll, buildCooked, warmingFor } from './cooked.js';
import { buildAxisMatrix } from './axes.js';
import { regionalSlrAt } from './regionalSlr.js';
import { populationAtPoint } from './population.js';
import { localRelativeAtPoint } from './localRelative.js';
import { foodSecurityFor } from './foodSecurity.js';
import { lookupCoastalContext } from './coastalContext.js';
import { HISTORY_START, OBSERVED_SCHEMA_VERSION, historyEndYear, isObservedYear } from './observed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const slrData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'reference', 'ar6_global_slr.json'), 'utf8'));

const SCENARIO_ORDER = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const ANCHOR_YEARS = [2030, 2050, 2070, 2090];
const BASELINE_YEAR = 2005;

// Index v2 (projection years): hazards are combined worst-first by combineHazards() in scoring.js.
// The fixed weights below are only used by the partial observed-history screen (heat + rain).
const BASE_WEIGHTS = { heat: 0.353, dry: 0.235, water: 0.2, wet: 0.212 };
const WORST_BLEND = 0.35;

function globalSlrAt(scenario, year) {
  const total = slrData?.[scenario]?.total || slrData?.ssp370?.total;
  const years = total.year;
  const y = Math.max(years[0], Math.min(years[years.length - 1], Number(year)));
  const sample = (arr) => {
    if (!arr) return null;
    for (let i = 0; i < years.length - 1; i++) {
      if (y <= years[i + 1]) {
        const t = (y - years[i]) / (years[i + 1] - years[i]);
        return arr[i] + (arr[i + 1] - arr[i]) * t;
      }
    }
    return arr[years.length - 1];
  };
  return {
    median: round2(sample(total.p50)),
    low: round2(sample(total.p17)),
    high: round2(sample(total.p83)),
    p05: round2(sample(total.p05)),
    p95: round2(sample(total.p95)),
    p99: total.p99 ? round2(sample(total.p99)) : null,
  };
}

/**
 * Sea-level projection at a place: IPCC AR6 regional medium-confidence total (1° grid,
 * 1995–2014 reference, includes background VLM) where available, with the global-mean AR6
 * projection kept as fallback and context. Same {median, low, high, p05, p95} contract.
 */
export function slrAt(scenario, year, lat, lon) {
  const sc = SCENARIO_ORDER.includes(scenario) ? scenario : 'ssp370';
  const global = globalSlrAt(sc, year);
  let regional = null;
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
    try { regional = regionalSlrAt(sc, year, Number(lat), Number(lon)); } catch { regional = null; }
  }
  if (regional) {
    return {
      ...regional,
      global,
      median: regional.median,
      low: regional.low,
      high: regional.high,
      p05: regional.p05,
      p95: regional.p95,
      p99: regional.p99,
    };
  }
  return {
    ...global,
    regional: false,
    global,
    reference: '1995–2014',
    source: 'IPCC AR6 global-mean sea-level projection (AR6 WGI Sea Level Change Portal)',
    note: 'Regional projection unavailable at this point; global-mean projection used. Local subsidence, storm surge and defences are not resolved.',
  };
}

function slrScope(s) {
  return s?.regional ? 'regional' : 'global-mean';
}
function slrRef(s) {
  return s?.reference || '1995–2014';
}

function climateValue(bundle, varName, pct, scenario, year) {
  const series = bundle.climate?.[varName]?.[pct]?.[scenario];
  return interpSeries(series, year);
}
function climateBase(bundle, varName, pct = 'median') {
  const anySc = bundle.climate?.[varName]?.[pct] || {};
  const first = Object.values(anySc)[0];
  return first?.base ?? null;
}

/**
 * Anchor threshold-day counts to observed weather (delta-change method).
 *
 * A 25 km model cell can sit well off the real local climate (coasts, valleys): near Antalya the models give
 * ~4 days ≥35 °C a year for today, ERA5 observed ~69. For these counts we therefore use the observed
 * 2020–2025 average plus the change the models project. The shift is symmetric (it lowers places
 * where models run hot) and is only applied with at least five complete observed years.
 */
const ANCHORED = { hd30: 'days30', hd35: 'days35', hd40: 'days40', tr: 'tr' };
export function observedShift(bundle, varName, scenario) {
  const field = ANCHORED[varName];
  if (!field) return 0;
  const years = (bundle.observed?.years || []).filter((y) => y.complete && y.year >= 2020 && y.year <= 2025 && Number.isFinite(y[field]));
  if (years.length < 5) return 0;
  const model = climateValue(bundle, varName, 'median', scenario, years.reduce((a, y) => a + y.year, 0) / years.length);
  if (model === null || !Number.isFinite(model)) return 0;
  return years.reduce((a, y) => a + y[field], 0) / years.length - model;
}
const clampDays = (v) => Math.max(0, Math.min(365, v));

export function aqueductStressAt(aqueduct, scenario, year) {
  if (!aqueduct?.ok) return null;
  const clean = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) || Math.abs(Number(v)) >= 1000 ? null : Number(v));
  const base = clean(aqueduct.baseline?.bwsRaw);
  const pick = { ssp126: ['opt'], ssp245: ['opt', 'bau'], ssp370: ['bau'], ssp585: ['pes'] }[scenario] || ['bau'];
  const getAvg = (yk) => {
    const vals = pick.map((s) => clean(aqueduct.future?.[s]?.[yk]?.raw)).filter((v) => v !== null);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };
  // WRI Aqueduct future fields are period projections at 2030 / 2050 / 2080; the historical
  // baseline (1979–2019) is not a 2025 scenario projection. Using it as a 2025 anchor created
  // artificial 2026–2030 drops whenever a future window was lower than the historical baseline
  // (Delhi, Cairo, Phoenix, Near Yuma). Use 2030 for 2025–2030, 2050, then 2080 (held to 2100),
  // and keep the baseline separately for context only.
  const anchors = [
    [2030, getAvg('2030') ?? base],
    [2050, getAvg('2050') ?? base],
    [2080, getAvg('2080') ?? base],
  ].filter(([, v]) => v !== null && v !== undefined);
  if (!anchors.length) return null;
  const y = Number(year);
  let ratio;
  if (y <= anchors[0][0]) ratio = anchors[0][1];
  else if (y >= anchors[anchors.length - 1][0]) ratio = anchors[anchors.length - 1][1];
  else {
    ratio = anchors[anchors.length - 1][1];
    for (let i = 0; i < anchors.length - 1; i++) {
      const [x0, v0] = anchors[i];
      const [x1, v1] = anchors[i + 1];
      if (y <= x1) {
        ratio = v0 + ((v1 - v0) * (y - x0)) / (x1 - x0);
        break;
      }
    }
  }
  return {
    ratio,
    baselineRatio: base,
    score: waterStressScore(ratio),
    baselineScore: waterStressScore(base),
    label: waterStressLabel(ratio),
    baselineLabel: waterStressLabel(base),
    anchorNote: y <= 2030 ? '2030 WRI future projection used for 2025–2030' : y >= 2080 ? '2080 WRI future projection held for 2080–2100' : 'linear interpolation between WRI 2030/2050/2080 future windows',
    baselineNote: 'WRI Aqueduct 4.0 historical baseline (1979–2019) shown for context; not used as a 2025 projection',
    wriScenario: pick.length > 1 ? 'midpoint of optimistic + business-as-usual' : { opt: 'optimistic', bau: 'business-as-usual', pes: 'pessimistic' }[pick[0]],
  };
}

const pillarsCache = new Map(); // the last few places only: one place can hold over 1 MB of scores
/** Compute every hazard pillar and raw metric for one (scenario, year), memoized per research bundle. */
export function computePillars(bundle, scenario, year, { withUncertainty = false } = {}) {
  const yy = Number(year);
  let byBundle = pillarsCache.get(bundle);
  if (!byBundle) {
    if (pillarsCache.size >= 16) pillarsCache.delete(pillarsCache.keys().next().value);
    byBundle = new Map(); pillarsCache.set(bundle, byBundle);
  }
  const key = `${scenario}|${yy}|${withUncertainty ? 1 : 0}`;
  if (byBundle.has(key)) return byBundle.get(key);
  const res = computePillarsRaw(bundle, scenario, yy, withUncertainty);
  if (byBundle.size > 1200) byBundle.delete(byBundle.keys().next().value);
  byBundle.set(key, res);
  return res;
}

function computePillarsRaw(bundle, scenario, y, withUncertainty) {
  const shift = Object.fromEntries(Object.keys(ANCHORED).map((v) => [v, observedShift(bundle, v, scenario)]));
  const anchor = (v, x) => (x === null || x === undefined || !shift[v] ? x : clampDays(x + shift[v]));
  const med = (v) => anchor(v, climateValue(bundle, v, 'median', scenario, y));
  const base = (v) => anchor(v, climateBase(bundle, v, 'median'));
  const pct = (v, p) => anchor(v, climateValue(bundle, v, p, scenario, y));

  // --- Heat ---
  const hd30 = med('hd30'), hd35 = med('hd35'), hd40 = med('hd40'), tr = med('tr'), hi35 = med('hi35'), hi39 = med('hi39'), tas = med('tas');
  const baseHd30 = base('hd30'), baseHd35 = base('hd35'), baseHd40 = base('hd40'), baseTr = base('tr'), baseHi35 = base('hi35'), baseHi39 = base('hi39'), baseTas = base('tas');
  const finite = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const heatAvailable = [hd35, hd40, tr, hi35, hi39].some(finite);
  const heatAbsolute = heatAvailable ? heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35 }) : null;
  const heatChange = heatChangeScore({ tx95p: med('tx95p'), txx: med('txx'), baseTxx: base('txx'), wsdi: med('wsdi'), baseWsdi: base('wsdi') });
  const heat = combineHeat(heatAbsolute, heatChange);
  let heatLow = null, heatHigh = null;
  if (withUncertainty && heatAvailable) {
    heatLow = combineHeat(heatScore({
      hd35: pct('hd35', 'p10'), hd40: pct('hd40', 'p10'), tr, hi35: pct('hi35', 'p10'), hi39: pct('hi39', 'p10'), baseHd35,
    }), heatChange);
    heatHigh = combineHeat(heatScore({
      hd35: pct('hd35', 'p90'), hd40: pct('hd40', 'p90'), tr, hi35: pct('hi35', 'p90'), hi39: pct('hi39', 'p90'), baseHd35,
    }), heatChange);
  }

  // --- Dry ---
  const spei12 = med('spei12'), cdd = med('cdd'), pr = med('pr');
  const baseSpei = base('spei12'), baseCdd = base('cdd'), basePr = base('pr');
  // Missing SPEI/dry-spell/rainfall data must not silently score as zero drying (false safety).
  // For ocean-sampled small-island cells (e.g. Malé) SPEI-12 is missing; mark the pillar unavailable
  // and renormalize the remaining pillars instead.
  const dryAvailable = finite(spei12) && finite(cdd) && finite(pr) && finite(basePr);
  const dry = dryAvailable ? dryScore({ spei12, cdd, pr, basePr }) : null;
  let dryLow = null, dryHigh = null;
  if (withUncertainty && dryAvailable) {
    dryLow = dryScore({ spei12: pct('spei12', 'p90'), cdd: pct('cdd', 'p10'), pr: pct('pr', 'p90'), basePr });
    dryHigh = dryScore({ spei12: pct('spei12', 'p10'), cdd: pct('cdd', 'p90'), pr: pct('pr', 'p10'), basePr });
  }

  // --- Wet / rain-flood ---
  const rx5day = med('rx5day'), rx1day = med('rx1day');
  const baseRx5 = base('rx5day'), baseRx1 = base('rx1day');
  const wetAvailable = finite(rx5day) && finite(rx1day) && finite(baseRx5);
  const wet = wetAvailable ? wetScore({ rx5day, rx1day, baseRx5day: baseRx5, baseRx1day: baseRx1, r95p: med('r95p'), baseR95p: base('r95p') }) : null;
  let wetLow = null, wetHigh = null;
  if (withUncertainty && wetAvailable) {
    wetLow = wetScore({ rx5day: pct('rx5day', 'p10'), rx1day: pct('rx1day', 'p10'), baseRx5day: baseRx5 });
    wetHigh = wetScore({ rx5day: pct('rx5day', 'p90'), rx1day: pct('rx1day', 'p90'), baseRx5day: baseRx5 });
  }

  // --- Water stress (WRI Aqueduct, sub-basin) ---
  const water = aqueductStressAt(bundle.aqueduct, scenario, y);

  // --- Coastal exposure ---
  const geo = bundle.geo;
  const dist = geo.coastDistKm;
  const elev = geo.elevationM;
  const nearCoast = dist !== null && dist !== undefined && dist <= 50;
  const lowEnough = elev === null || elev === undefined || elev <= 50;
  const slr = slrAt(scenario, y, geo.lat, geo.lon);
  // The shoreline around the pin counts too: a hilltop centre does not protect a town's waterfront.
  const storm = nearCoast && bundle.lowland ? stormLevels(geo.lat, geo.lon) : null;
  const floodLevel = storm ? storm.rp100 + slr.median : null;
  const floodKm2 = floodLevel === null ? null : landBelow(bundle.lowland, floodLevel);
  const coastalApplicable = Boolean(nearCoast && (lowEnough || floodKm2 >= 0.3));
  const slr2025 = slrAt(scenario, 2025, geo.lat, geo.lon);
  const slr2050 = slrAt(scenario, 2050, geo.lat, geo.lon);
  const slr2100 = slrAt(scenario, 2100, geo.lat, geo.lon);
  const slr2150 = slrAt(scenario, 2150, geo.lat, geo.lon);
  let coastal = null;
  if (coastalApplicable) {
    const c = coastalScore({
      elevation: elev,
      coastDistKm: dist,
      slrMedianM: slr.median,
      slrHighM: slr.high,
      aqueductCfrScore: bundle.aqueduct?.baseline?.cfrScore ?? null,
    });
    const shore = floodKm2 === null ? null : round2(0.75 * shoreScore(floodKm2) + 0.25 * c.slrScore);
    coastal = { applicable: true, ...c, pinScore: c.score, shoreScore: shore, floodLevel, floodKm2, stormToday: storm?.rp100 ?? null, returnYears: returnYears(storm, slr.median), score: Math.max(c.score, shore ?? 0) };
  } else {
    coastal = { applicable: false, score: null };
  }

  // --- Weighted overall ---
  const pillars = { heat, dry, wet, water: water ? water.score : null, coastal: coastal.applicable ? coastal.score : null };
  const activeKeys = Object.keys(pillars).filter((k) => pillars[k] !== null && pillars[k] !== undefined);
  const fire = [hd35, spei12, cdd, pr].every(finite) ? fireDanger(hd35, spei12, cdd, pr, basePr) : null;
  const flood = floodScore(riverCategory(bundle.aqueduct?.baseline?.rfrLabel), rx5day, baseRx5);
  const cyclone = bundle.geo ? stormScore(Number(bundle.geo.lat), Number(bundle.geo.lon), y, warmingFor(scenario, y)) : null;
  const all = { ...pillars, fire, flood, storm: cyclone }, counted = families(all);
  const { score: overall, weights } = combineHazards(counted);
  const worstPillar = activeKeys.reduce((m, k) => Math.max(m, pillars[k]), 0);
  const weightedAvg = overall;
  const worstKey = activeKeys.reduce((best, k) => (pillars[k] > (pillars[best] ?? -1) ? k : best), activeKeys[0]);

  let overallLow = null, overallHigh = null;
  if (withUncertainty) {
    overallLow = combineHazards(families({ ...all, heat: heatLow ?? heat, dry: dryLow ?? dry, wet: wetLow ?? wet })).score;
    overallHigh = combineHazards(families({ ...all, heat: heatHigh ?? heat, dry: dryHigh ?? dry, wet: wetHigh ?? wet })).score;
  }

  const landScore = [heat, dry, wet].some((v) => v !== null && v !== undefined) ? landScoreOf(heat, dry, wet) : null;

  return {
    year: y, scenario,
    heat: {
      score: heat, low: heatLow, high: heatHigh, absolute: heatAbsolute, change: heatChange, anchored: Object.values(shift).some(Boolean),
      raw: { hd30, hd35, hd40, tr, hi35, hi39, tas, tx95p: med('tx95p'), baseHd30, baseHd35, baseHd40, baseTr, baseHi35, baseHi39, baseTas },
      range: withUncertainty ? { hd30: [pct('hd30', 'p10'), pct('hd30', 'p90')], hd35: [pct('hd35', 'p10'), pct('hd35', 'p90')], hd40: [pct('hd40', 'p10'), pct('hd40', 'p90')], hi35: [pct('hi35', 'p10'), pct('hi35', 'p90')], hi39: [pct('hi39', 'p10'), pct('hi39', 'p90')] } : null,
    },
    dry: {
      score: dry, low: dryLow, high: dryHigh,
      raw: { spei12, cdd, pr, baseSpei, baseCdd, basePr },
      range: withUncertainty ? { spei12: [pct('spei12', 'p10'), pct('spei12', 'p90')], cdd: [pct('cdd', 'p10'), pct('cdd', 'p90')], pr: [pct('pr', 'p10'), pct('pr', 'p90')] } : null,
    },
    wet: {
      score: wet, low: wetLow, high: wetHigh,
      raw: { rx5day, rx1day, baseRx5, baseRx1 },
      range: withUncertainty ? { rx5day: [pct('rx5day', 'p10'), pct('rx5day', 'p90')], rx1day: [pct('rx1day', 'p10'), pct('rx1day', 'p90')] } : null,
    },
    water, coastal,
    slr: { target: slr, slr2025, slr2050, slr2100, slr2150 },
    rule: 'worst-first', pillars, fire, flood, storm: cyclone, families: counted, weights, overall, overallLow, overallHigh, weightedAvg: round2(weightedAvg), worstPillar: round2(worstPillar), worstKey, landScore,
    missingPillars: Object.entries(pillars).filter(([, v]) => v === null || v === undefined).map(([k]) => k),
  };
}

function computeObservedPillarsRaw(bundle, scenario, y, obsRow) {
  const finite = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const base = (v) => climateBase(bundle, v, 'median');
  const baseHd30 = base('hd30'), baseHd35 = base('hd35'), baseHd40 = base('hd40'), baseTr = base('tr'), baseHi35 = base('hi35'), baseHi39 = base('hi39'), baseTas = base('tas');
  const basePr = base('pr'), baseRx5 = base('rx5day'), baseRx1 = base('rx1day'), baseCdd = base('cdd'), baseSpei = base('spei12');

  // Heat: scored only from observed metrics with the same public heat formula when all required
  // observed fields exist. Missing fields are not converted to zero.
  const heatComplete = finite(obsRow.days35) && finite(obsRow.days40) && finite(obsRow.tr) && finite(obsRow.feel35) && finite(obsRow.feel39);
  const heat = heatComplete
    ? heatScore({ hd35: obsRow.days35, hd40: obsRow.days40, tr: obsRow.tr, hi35: obsRow.feel35, hi39: obsRow.feel39, baseHd35 })
    : null;
  const heatRaw = {
    hd30: finite(obsRow.days30) ? obsRow.days30 : null,
    hd35: finite(obsRow.days35) ? obsRow.days35 : null,
    hd40: finite(obsRow.days40) ? obsRow.days40 : null,
    tr: finite(obsRow.tr) ? obsRow.tr : null,
    hi35: finite(obsRow.feel35) ? obsRow.feel35 : null,
    hi39: finite(obsRow.feel39) ? obsRow.feel39 : null,
    tas: finite(obsRow.tas) ? obsRow.tas : null,
    baseHd30, baseHd35, baseHd40, baseTr, baseHi35, baseHi39, baseTas,
    observedMax: finite(obsRow.max) ? obsRow.max : null,
    observedMaxApparent: finite(obsRow.maxApparent) ? obsRow.maxApparent : null,
  };

  // Rain extremes: observed rx5day/rx1day against the CMIP6 1995–2014 baseline with the same
  // public wet formula. The baseline is a model climatology; observed extremes are reanalysis.
  const wetComplete = finite(obsRow.rx5day) && finite(obsRow.rx1day) && finite(baseRx5) && finite(baseRx1);
  const wet = wetComplete ? wetScore({ rx5day: obsRow.rx5day, rx1day: obsRow.rx1day, baseRx5day: baseRx5, baseRx1day: baseRx1 }) : null;
  const wetRaw = {
    rx5day: finite(obsRow.rx5day) ? obsRow.rx5day : null,
    rx1day: finite(obsRow.rx1day) ? obsRow.rx1day : null,
    baseRx5, baseRx1,
  };

  // SPEI-12 requires a multi-decade water-balance climatology, and WRI Aqueduct/coastal
  // exposure are not year-specific observations. They are explicitly left null (excluded),
  // never scored as zero.
  const dryRaw = {
    spei12: null,
    cdd: finite(obsRow.cdd) ? obsRow.cdd : null,
    pr: finite(obsRow.pr) ? obsRow.pr : null,
    baseSpei, baseCdd, basePr,
  };
  const coastal = { applicable: false, score: null };
  const slr = slrAt(scenario, y, bundle.geo.lat, bundle.geo.lon);
  const slr2025 = slrAt(scenario, 2025, bundle.geo.lat, bundle.geo.lon);
  const slr2050 = slrAt(scenario, 2050, bundle.geo.lat, bundle.geo.lon);
  const slr2100 = slrAt(scenario, 2100, bundle.geo.lat, bundle.geo.lon);
  const slr2150 = slrAt(scenario, 2150, bundle.geo.lat, bundle.geo.lon);

  const pillars = { heat, dry: null, wet, water: null, coastal: null };
  const rawW = { ...BASE_WEIGHTS };
  const activeKeys = Object.keys(rawW).filter((k) => pillars[k] !== null && pillars[k] !== undefined);
  const weights = {};
  const sumW = activeKeys.reduce((s, k) => s + rawW[k], 0) || 1;
  let weightedAvg = 0, worstPillar = 0;
  for (const k of activeKeys) {
    weights[k] = rawW[k] / sumW;
    weightedAvg += weights[k] * pillars[k];
    worstPillar = Math.max(worstPillar, pillars[k]);
  }
  const combine = (avg, worst) => round2((1 - WORST_BLEND) * avg + WORST_BLEND * worst);
  const overall = activeKeys.length ? combine(weightedAvg, worstPillar) : null;
  const worstKey = activeKeys.length ? activeKeys.reduce((best, k) => (pillars[k] > (pillars[best] ?? -1) ? k : best), activeKeys[0]) : null;
  const landPillars = [heat, wet].filter((v) => v !== null && v !== undefined);
  const landScore = landPillars.length
    ? round2(0.65 * ((0.40 * (heat ?? 0) + 0.25 * (wet ?? 0)) / Math.max(0.01, (heat !== null ? 0.40 : 0) + (wet !== null ? 0.25 : 0))) + 0.35 * Math.max(...landPillars))
    : null;

  return {
    year: y, scenario, observedMode: true, observedRow: obsRow,
    heat: { score: heat, low: null, high: null, raw: heatRaw, range: null },
    dry: { score: null, low: null, high: null, raw: dryRaw, range: null },
    wet: { score: wet, low: null, high: null, raw: wetRaw, range: null },
    water: null, coastal,
    slr: { target: slr, slr2025, slr2050, slr2100, slr2150 },
    pillars, weights, overall, overallLow: null, overallHigh: null,
    weightedAvg: round2(weightedAvg), worstPillar: round2(worstPillar), worstKey, landScore,
    missingPillars: Object.entries(pillars).filter(([, v]) => v === null || v === undefined).map(([k]) => k),
  };
}

/** Observed-history pillars for one year (heat + rain extremes; missing pillars excluded). */
export function computeObservedPillars(bundle, scenario, year, obsRow) {
  if (!obsRow) return null;
  const sc = SCENARIO_ORDER.includes(scenario) ? scenario : 'ssp370';
  const y = Number(year);
  const res = computeObservedPillarsRaw(bundle, sc, y, obsRow);
  return res.overall === null ? null : res;
}

function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toFixed(digits);
}
function fmtM(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  return Math.round(n).toLocaleString('en-US');
}
function signed(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '';
  const s = Number(v).toFixed(digits);
  return Number(v) > 0 ? `+${s}` : s;
}
function countWord(n, singular, plural = `${singular}s`) {
  return `${fmtNum(n)} ${Number(n) === 1 ? singular : plural}`;
}
function alphaDelta(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return `${Number(v) > 0 ? '+' : ''}${fmtNum(v, digits)}`;
}
function cmpWord(obs, forecast) {
  if (obs === null || obs === undefined || forecast === null || forecast === undefined) return 'compared with';
  if (Number(obs) > Number(forecast) + 0.001) return 'above';
  if (Number(obs) < Number(forecast) - 0.001) return 'below';
  return 'level with';
}
function pctChange(future, base) {
  if (future === null || future === undefined || !base || Math.abs(base) < 1e-9) return null;
  return ((future - base) / Math.abs(base)) * 100;
}
function deltaWetObsText(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return '';
  return `That 5-day total is ${signed(pct, 0)}% versus the CMIP6 1995–2014 baseline for this cell.`;
}

function statistic({ key, label, value, base = null, unit = '', decimals = 0, range = null, delta = null, deltaUnit = '', deltaDecimals = null, note = null, percentChange = null }) {
  return {
    key, label,
    value: value === null || value === undefined ? null : roundWith(value, decimals),
    base: base === null || base === undefined ? null : roundWith(base, decimals),
    range: range ? [roundWith(range[0], decimals), roundWith(range[1], decimals)] : null,
    delta: delta === null || delta === undefined ? (base !== null && base !== undefined && value !== null && value !== undefined ? roundWith(value - base, deltaDecimals ?? decimals) : null) : roundWith(delta, deltaDecimals ?? decimals),
    deltaUnit: deltaUnit || unit,
    percentChange: percentChange === null || percentChange === undefined ? null : Math.round(percentChange),
    unit, decimals, note,
  };
}
function roundWith(v, d) {
  const f = 10 ** d;
  return Math.round((Number(v) + Number.EPSILON) * f) / f;
}

function hazardHeadline(key, pillars, scenarioName) {
  const p = pillars;
  const lines = {
    heat: {
      Extreme: 'Heat becomes a survival issue',
      Severe: 'Heat becomes a daily constraint',
      High: 'Heat is a serious, growing problem',
      Moderate: 'It gets noticeably hotter',
      Low: 'Not the main local hazard — yet',
    },
    dry: {
      Extreme: 'This place dries out hard',
      Severe: 'Drying becomes severe',
      High: 'The dry season tightens its grip',
      Moderate: 'Drier years become more common',
      Low: 'Drying is not the main threat here',
    },
    water: {
      Extreme: 'The basin is running out of slack',
      Severe: 'Water demand outruns supply',
      High: 'Water competition is high',
      Moderate: 'Water is under growing pressure',
      Low: 'Basin water stress looks manageable',
    },
    wet: {
      Extreme: 'Rain arrives as a hammer',
      Severe: 'Flood-prone downpours get much worse',
      High: 'Heavier rain raises flood risk',
      Moderate: 'Rainfall extremes edge upward',
      Low: 'Rainfall extremes rise modestly',
    },
    coastal: {
      Extreme: 'Low land, rising sea: extreme exposure',
      Severe: 'Sea-level rise plus surge is a serious threat',
      High: 'Coastal flooding is a real exposure',
      Moderate: 'Some coastal exposure',
      Low: 'Limited coastal exposure',
    },
  };
  return lines[key]?.[hazardLevel(p)] || null;
}

function buildHazards(p, bundle, scenario, year, scenarioName, coastalContext = null, opts = {}) {
  const observedMode = opts.dataMode === 'observed';
  const obsRow = opts.observedRow || null;
  const dateLabel = `${year}${obsRow?.ytd ? ` to ${obsRow.lastDate}` : ''}`;
  const g = bundle.geo;
  const h = p.heat.raw, d = p.dry.raw, w = p.wet.raw;
  const slr = p.slr;
  const basePr = d.basePr;
  const prepDeltaPct = pctChange(d.pr, basePr);
  const rx5Pct = pctChange(w.rx5day, w.baseRx5);
  const C = p.coastal;

  // ----- HEAT -----
  // Small median day counts must not collapse to a false "0": show one decimal when the median
  // is below 10 days (and always for sub-30-day ≥40°C counts) so 0.5 or 3.2 days stays legible.
  const dayDec = (v, range, alwaysOneBelow = 0) => {
    if (observedMode) return 0;
    if (v === null || v === undefined) return 0;
    if (alwaysOneBelow > 0 && v < alwaysOneBelow) return 1;
    if (v > 0) return v < 10 ? 1 : 0;
    const hi = range ? Math.max(Number(range[0]) || 0, Number(range[1]) || 0) : 0;
    return hi > 0 && hi < 10 ? 1 : 0;
  };
  const heatStats = [
    statistic({ key: 'hd30', label: `Days above 30°C${observedMode ? ' (observed)' : ''}`, value: h.hd30, base: h.baseHd30, unit: 'days/yr', decimals: dayDec(h.hd30, p.heat.range?.hd30), range: p.heat.range?.hd30 }),
    statistic({ key: 'hd35', label: `Days above 35°C${observedMode ? ' (observed)' : ''}`, value: h.hd35, base: h.baseHd35, unit: 'days/yr', decimals: dayDec(h.hd35, p.heat.range?.hd35), range: p.heat.range?.hd35 }),
    statistic({ key: 'hd40', label: `Days above 40°C${observedMode ? ' (observed)' : ''}`, value: h.hd40, base: h.baseHd40, unit: 'days/yr', decimals: dayDec(h.hd40, p.heat.range?.hd40, 30), range: p.heat.range?.hd40 }),
    statistic({ key: 'hi35', label: 'Days that feel ≥35°C', value: h.hi35, base: h.baseHi35, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi35, note: observedMode ? 'observed apparent temp; projection uses NOAA heat index' : 'NOAA heat index' }),
    statistic({ key: 'hi39', label: 'Days that feel ≥39°C', value: h.hi39, base: h.baseHi39, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi39, note: observedMode ? 'observed apparent temp; projection uses NOAA heat index' : 'NOAA heat index' }),
    statistic({ key: 'tr', label: 'Tropical nights (≥20°C)', value: h.tr, base: h.baseTr, unit: 'nights/yr', decimals: 0 }),
    statistic({ key: 'tas', label: observedMode ? 'Annual mean temperature (observed)' : 'Average temperature', value: h.tas, base: h.baseTas, unit: '°C', decimals: 1 }),
  ];
  const heatLevel = hazardLevel(p.heat.score);
  const humid = h.hi39 >= 15 || h.hi35 >= 60;
  const useHumidStat = h.hi35 > h.hd35 + 10 && h.hi35 >= 15;
  const useHd40Stat = !useHumidStat && (h.hd40 ?? 0) >= 15;
  const obsL = !observedMode && bundle.observed?.ok ? bundle.observed.latest : null;
  const obsLine = obsL && obsL.days35 > (h.hd35 ?? 0) && obsL.days >= 200
    ? ` Reality check: reanalysis already recorded ${obsL.days35} days ≥35°C here in ${obsL.year}${obsL.ytd ? ` (to ${obsL.lastDate})` : ''}, above this median path.`
    : '';
  let heatMechanism;
  if (observedMode) {
    heatMechanism = `Observed at this point in ${dateLabel} (ERA5 / best-match reanalysis): ${countWord(h.hd30, 'day')} reached at least 30°C, ${countWord(h.hd35, 'day')} reached 35°C and ${countWord(h.hd40, 'day')} reached 40°C. ${countWord(h.hi35, 'day')} felt like 35°C or hotter and ${countWord(h.hi39, 'day')} like 39°C or hotter (apparent temperature); ${countWord(h.tr, 'tropical night')} stayed at or above 20°C, and the hottest day reached ${fmtNum(h.observedMax ?? obsRow?.max, 1)}°C.${obsRow?.ytd ? ' This year is observed to date, not annualised.' : ''} This is one observed year of weather, not a 20-year projection — see the Reality check for the forecast comparison.`;
  } else if (humid && p.heat.score >= 30) {
    heatMechanism = `Humidity is what makes this dangerous. By ${year}, ${fmtNum(h.hi35)} days a year are expected to feel like 35°C or hotter, and ${fmtNum(h.hi39)} feel like 39°C or hotter — even when the air temperature stays below 40°C. In humid heat, sweat cools you less efficiently; outdoor work, sleep and survival for older or unwell people get harder, and nights stay hot (${fmtNum(h.tr)} tropical nights). There are also about ${fmtNum(h.hd30)} days above 30°C.${obsLine}`;
  } else if (p.heat.score >= 45) {
    heatMechanism = `This is oven heat. By ${year}, ${fmtNum(h.hd40)} days a year are projected above 40°C (up from ${fmtNum(h.baseHd40)}), with ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.hd30)} above 30°C. That drives dehydration, crop failure and dangerous homes; nights barely recover (${fmtNum(h.tr)} nights above 20°C).${obsLine}`;
  } else if (p.heat.score >= 20) {
    heatMechanism = `Warming is already reshaping summers here: ${fmtNum(h.hd30)} days above 30°C and ${fmtNum(h.hd35)} above 35°C by ${year}, with ${fmtNum(h.hi35)} days that feel at least 35°C and ${fmtNum(h.tr)} tropical nights. The weighted index may put water and rainfall higher, but heat still changes daily life.${obsLine}`;
  } else {
    heatMechanism = `Heat is not the dominant local hazard on this score — but that is not a pass. By ${year}, the median projection is about ${fmtNum(h.hd30)} days above 30°C (up from ${fmtNum(h.baseHd30)}), ${fmtNum(h.hd35)} above 35°C and ${fmtNum(h.tr)} tropical nights, with ${signed(h.tas - h.baseTas, 1)}°C of annual-average warming. A single hot summer can run well above a 20-year median, and the hot-tail models reach higher still.${obsLine}`;
  }
  const heat = {
    key: 'heat', title: 'Heat', score: p.heat.score, low: p.heat.low, high: p.heat.high, level: heatLevel,
    headline: hazardHeadline('heat', p.heat.score),
    bigStat: useHumidStat
      ? { value: h.hi35, base: h.baseHi35, unit: 'days/yr', label: observedMode ? `days that felt ≥35°C in ${dateLabel}` : `that feel at least 35°C by ${year}`, what: 'days that feel like 35°C or hotter' }
      : useHd40Stat
      ? { value: h.hd40, base: h.baseHd40, unit: 'days/yr', label: observedMode ? `days above 40°C in ${dateLabel}` : `above 40°C by ${year}`, what: 'days above 40°C' }
      : { value: h.hd30, base: h.baseHd30, unit: 'days/yr', label: observedMode ? `days above 30°C in ${dateLabel}` : `above 30°C by ${year}`, what: 'days above 30°C' },
    stats: heatStats,
    mechanism: heatMechanism,
    evidenceNote: observedMode
      ? `Observed counts are from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, ~9–25 km grid), not a city-centre thermometer. Feels-like days use daily maximum apparent temperature; projections use the NOAA heat index. One year is weather, not climate — reanalysis smooths urban heat islands and local terrain.`
      : p.heat.low !== null ? `CMIP6 multi-model spread: ${fmtNum(p.heat.low)}–${fmtNum(p.heat.high)}/100 for this hazard. Based on daily maximum temperature, heat index and overnight minimums. Median projections are 20-year averages, not single-year forecasts.` : null,
  };

  // ----- DRY -----
  const dryStats = [
    statistic({ key: 'spei12', label: 'SPEI-12 drought index', value: d.spei12, base: d.baseSpei, unit: '', decimals: 2, range: p.dry.range?.spei12, note: 'More negative = drier' }),
    statistic({ key: 'cdd', label: 'Longest dry spell', value: d.cdd, base: d.baseCdd, unit: 'days/yr', decimals: 0, range: p.dry.range?.cdd }),
    statistic({ key: 'pr', label: 'Annual rainfall', value: d.pr, base: basePr, unit: 'mm/yr', decimals: 0, range: p.dry.range?.pr, percentChange: prepDeltaPct }),
  ];
  const dryLevel = observedMode ? 'Not observed' : hazardLevel(p.dry.score);
  let dryMechanism;
  const prLoss = prepDeltaPct !== null && prepDeltaPct < -2 ? `annual rainfall slips ${fmtNum(Math.abs(prepDeltaPct))}% (${fmtNum(basePr)} → ${fmtNum(d.pr)} mm)` : `annual rainfall changes ${prepDeltaPct === null ? 'little' : signed(prepDeltaPct, 0) + '%'} (${fmtNum(basePr)} → ${fmtNum(d.pr)} mm)`;
  if (observedMode) {
    dryMechanism = `Observed in ${dateLabel}: annual rainfall ${fmtNum(d.pr)} mm and the longest dry spell (<1 mm/day) ran ${fmtNum(d.cdd)} days. SPEI-12 needs a multi-decade water-balance climatology and is not computed from the short observed window, so drying is not scored in observed-history mode — missing data is excluded, not scored as zero.`;
  } else if (p.dry.score === null) {
    dryMechanism = `SPEI-12/dry-spell/rainfall data is unavailable at this ocean-sampled or data-gap grid cell, so drying is not scored here rather than assumed to be low. This is a missing-data limitation, not a clean bill of health.`;
  } else if (p.dry.score >= 45) {
    dryMechanism = `The atmosphere pulls harder on the land. By ${year}, SPEI-12 drops to ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}); below −1 is drought territory and below −1.5 is severe. ${prLoss.charAt(0).toUpperCase() + prLoss.slice(1)}, and dry spells run up to ${fmtNum(d.cdd)} days. Soils, rivers and reservoirs refill less reliably, and heat makes the same rainfall go less far.`;
  } else if (p.dry.score >= 22) {
    dryMechanism = `Drying is a secondary but real stress. SPEI-12 falls to ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}), ${prLoss}, and the longest dry spell reaches ${fmtNum(d.cdd)} days. Expect more years that tip into agricultural or reservoir drought.`;
  } else {
    dryMechanism = `Drying is not the main story here. SPEI-12 stays near ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}), ${prLoss}; the longest dry spell averages ${fmtNum(d.cdd)} days. Water stress below is about demand, not just rainfall.`;
  }
  const dry = {
    key: 'dry', title: 'Drying', score: p.dry.score, low: p.dry.low, high: p.dry.high, level: dryLevel,
    headline: observedMode ? 'Drying is not scored from one observed year' : hazardHeadline('dry', p.dry.score),
    bigStat: observedMode
      ? { value: d.pr, base: basePr, unit: 'mm', label: `observed rainfall in ${dateLabel}`, decimals: 0 }
      : { value: d.spei12, base: d.baseSpei, unit: '', label: `SPEI-12 drought index by ${year}`, decimals: 2 },
    stats: dryStats,
    mechanism: dryMechanism,
    evidenceNote: observedMode
      ? 'Observed rain total and dry-spell length are shown from daily precipitation. SPEI-12, basin water stress and coastal exposure are not single-year observations in this workflow and are excluded from the observed score rather than counted as zero.'
      : p.dry.low !== null ? `SPEI-12 combines rainfall, temperature and evaporation demand; it is standardized to local conditions. Model spread for this hazard: ${fmtNum(p.dry.low)}–${fmtNum(p.dry.high)}/100.` : null,
  };

  // ----- WATER -----
  const water = p.water;
  const wb = bundle.aqueduct?.baseline;
  const waterLevel = water ? hazardLevel(water.score) : observedMode ? 'Not observed' : 'No data';
  const waterStats = water ? [
    statistic({ key: 'bws', label: 'Withdrawals vs. renewable supply', value: water.ratio * 100, base: water.baselineRatio !== null ? water.baselineRatio * 100 : null, unit: '%', decimals: 0, note: 'WRI Aqueduct sub-basin' }),
    ...(wb?.cfrLabel ? [statistic({ key: 'cfr', label: 'Coastal flood risk (Aqueduct)', value: null, base: null, unit: '', decimals: 0, note: wb.cfrLabel })] : []),
  ] : [];
  let waterMechanism;
  if (water) {
    const pctBase = water.baselineRatio !== null ? fmtNum(water.baselineRatio * 100) : '—';
    waterMechanism = `This is a demand-and-supply squeeze, not just a dry year. WRI Aqueduct puts this sub-basin (HYBAS ${bundle.aqueduct?.pfafId ?? '—'}) at ${fmtNum(water.ratio * 100)}% water stress around ${year}: withdrawals are projected to equal ${fmtNum(water.ratio * 100)}% of renewable surface and groundwater supply, versus ${pctBase}% in the recent baseline. Above 40% is high; above 80% is extremely high. Aqueduct maps this basin as "${water.label}" under its ${water.wriScenario} pathway.`;
  } else if (observedMode) {
    waterMechanism = `Basin water withdrawals are not available as a year-by-year historical observation in this workflow, so water stress is not scored in observed-history mode — excluded, not scored as zero. The full projection report uses WRI Aqueduct sub-basin stress for long-run scenario context.`;
  } else {
    waterMechanism = `WRI Aqueduct did not return a basin result for this point, so water stress is left out of the score here rather than guessed.`;
  }
  const waterHazard = {
    key: 'water', title: 'Water stress', score: p.water?.score ?? null, low: null, high: null, level: waterLevel,
    headline: observedMode ? 'Water stress is not scored from single-year weather' : hazardHeadline('water', p.water?.score ?? 0),
    bigStat: water ? { value: water.ratio * 100, base: water.baselineRatio !== null ? water.baselineRatio * 100 : null, unit: '%', label: `of renewable supply withdrawn around ${year}` } : null,
    stats: waterStats,
    label: water?.label || (observedMode ? 'Not observed' : 'No Aqueduct data'),
    baselineLabel: water?.baselineLabel || (wb?.bwsLabel || 'No data'),
    mechanism: waterMechanism,
    evidenceNote: observedMode
      ? 'WRI Aqueduct 4.0 is a basin projection with a 1979–2019 historical baseline and 2030/2050/2080 future windows — not a 2020–2026 observed time series. It is excluded from the observed-history score and shown in the full projection report instead.'
      : `WRI Aqueduct 4.0: ratio of total withdrawals to available renewable surface and groundwater in the HydroBASINS level-6 sub-basin. Baseline is 1979–2019 (context only, not a 2025 projection); future windows are 2030 (2015–2045), 2050 (2035–2065) and 2080 (2065–2095). ${water?.anchorNote || ''} ${water?.baselineNote || ''} WRI optimistic/business-as-usual/pessimistic pathways are not identical to SSP1-2.6/2-4.5/3-7.0/5-8.5 and can be non-monotonic; values are shown as-is, not forced monotonic.`,
  };

  // ----- WET / RAIN-FLOOD -----
  const river = bundle.river;
  const baseCfr = wb?.rfrLabel || 'No data';
  const wetStats = [
    statistic({ key: 'rx5day', label: 'Heaviest 5-day rain', value: w.rx5day, base: w.baseRx5, unit: 'mm', decimals: 0, range: p.wet.range?.rx5day, percentChange: rx5Pct }),
    statistic({ key: 'rx1day', label: 'Heaviest 1-day rain', value: w.rx1day, base: w.baseRx1, unit: 'mm', decimals: 0, range: p.wet.range?.rx1day }),
  ];
  if (river?.ok) {
    wetStats.push(statistic({ key: 'riverPeak', label: `GloFAS river peak (${river.recordStart}–${river.recordEnd})`, value: river.recordMax, unit: 'm³/s', decimals: 0, note: `Record high in ${river.recordYear}; 10-yr estimate ${river.est10yr === null ? '—' : fmtNum(river.est10yr)} m³/s` }));
  }
  const wetLevel = hazardLevel(p.wet.score);
  const riverLine = river?.ok
    ? `The nearest GloFAS river cell${river.distanceKm > 0.5 ? ` (about ${fmtNum(river.distanceKm, 0)} km from this point)` : ''} peaked at ${fmtNum(river.recordMax)} m³/s in ${river.recordYear} across ${river.years} complete years; its estimated 10-year flood is ${river.est10yr === null ? 'not computable' : fmtNum(river.est10yr) + ' m³/s'}. ${river.smallRiver ? 'Flow at this cell is small — do not read it as the main river.' : 'That is a meaningful river-flood signal.'}`
    : `GloFAS river data was not available for this point, so river flooding is judged from rainfall extremes and WRI's basin score only.`;
  let wetMechanism;
  if (observedMode) {
    wetMechanism = `Observed at this point in ${dateLabel} (ERA5 / best-match reanalysis): the heaviest 5-day rain reached ${fmtNum(w.rx5day)} mm and the heaviest single day ${fmtNum(w.rx1day)} mm, from ${fmtNum(d.pr)} mm annual rainfall.${deltaWetObsText(rx5Pct)} ${riverLine} This is one observed year (weather); heavier rain does not by itself mean a flood without local rivers, drains and terrain.`;
  } else if (p.wet.score >= 40) {
    wetMechanism = `Rain arrives in heavier bursts. By ${year}, the heaviest 5-day rainfall rises to ${fmtNum(w.rx5day)} mm (${signed(rx5Pct, 0)}% vs. ${fmtNum(w.baseRx5)} mm in 1995–2014) and the heaviest day reaches ${fmtNum(w.rx1day)} mm. A warmer atmosphere holds roughly 7% more moisture per °C, so downpours intensify even where annual totals don't. WRI Aqueduct rates riverine flood risk here as "${baseCfr}". ${riverLine}`;
  } else if (p.wet.score >= 22) {
    wetMechanism = `Rainfall extremes edge up: the heaviest 5-day rain reaches ${fmtNum(w.rx5day)} mm (${signed(rx5Pct, 0)}% vs. ${fmtNum(w.baseRx5)} mm) and the heaviest day ${fmtNum(w.rx1day)} mm by ${year}. That is enough to overload drains, culverts and small rivers in the right storm. WRI Aqueduct rates riverine flood risk "${baseCfr}". ${riverLine}`;
  } else {
    wetMechanism = `Rainfall extremes are not the headline here: the heaviest 5-day rain changes ${signed(rx5Pct, 0)}% to ${fmtNum(w.rx5day)} mm and the heaviest day is ${fmtNum(w.rx1day)} mm by ${year}. Local flash floods can still happen — global models cannot see your street's drains. WRI Aqueduct rates riverine flood risk "${baseCfr}". ${riverLine}`;
  }
  const wet = {
    key: 'wet', title: 'Rain & rivers', score: p.wet.score, low: p.wet.low, high: p.wet.high, level: wetLevel,
    headline: hazardHeadline('wet', p.wet.score),
    bigStat: { value: w.rx5day, base: w.baseRx5, unit: 'mm', label: observedMode ? `heaviest 5-day rain observed in ${dateLabel}` : `heaviest 5-day rain by ${year}` },
    stats: wetStats,
    mechanism: wetMechanism,
    evidenceNote: observedMode
      ? 'Observed rain extremes are computed from Open-Meteo daily precipitation at this point (ERA5 / best-match reanalysis). The wet score uses the same public rain-flood formula with the CMIP6 1995–2014 baseline from this grid cell as reference; reanalysis and model baseline are not the same product, so treat the ratio as indicative. GloFAS river peaks are historical reanalysis context.'
      : p.wet.low !== null ? `Rain-flood hazard combines 5-day and 1-day rainfall extremes with their amplification. Model spread: ${fmtNum(p.wet.low)}–${fmtNum(p.wet.high)}/100. Pluvial (street) flooding is not directly modelled.` : null,
  };

  // ----- COASTAL -----
  const slrT = slr.target;
  const slrWord = slrT.regional ? 'Regional sea level' : 'Global sea level';
  const slrLower = slrT.regional ? 'regional sea level' : 'global mean sea level';
  const slrRefPeriod = slrRef(slrT);
  const p95Txt = slrT.p95 !== null && slrT.p95 !== undefined ? `; 95th pct +${fmtNum(slrT.p95, 2)} m` : '';
  const p99Txt = slrT.p99 !== null && slrT.p99 !== undefined ? `; 99th pct +${fmtNum(slrT.p99, 2)} m` : '';
  const slrHighLine = `High-end tail (${slrWord.toLowerCase()}, AR6 quantiles): +${fmtNum(slr.slr2100.p95, 2)} m at p95${slr.slr2100.p99 !== null && slr.slr2100.p99 !== undefined ? ` and +${fmtNum(slr.slr2100.p99, 2)} m at p99` : ''} by 2100; +${fmtNum(slr.slr2150.median, 2)} m median and +${fmtNum(slr.slr2150.p95, 2)} m at p95 by 2150. Low-confidence ice-sheet outcomes can exceed these (AR6 SSP5-8.5 tail approaches 2 m by 2100 and 5 m by 2150).`;
  let coastal;
  if (C.applicable) {
    const coastalLevel = hazardLevel(C.score);
    const cStats = [
      statistic({ key: 'slr', label: `${slrWord} by ${year}`, value: slrT.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slrT.low, slrT.high], note: slrT.regional ? `IPCC AR6 regional, 1° grid, includes background VLM${p95Txt}` : `IPCC AR6 global mean${p95Txt}` }),
      statistic({ key: 'slr2100', label: `${slrWord} by 2100`, value: slr.slr2100.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slr.slr2100.low, slr.slr2100.high], note: `17–83% range; p95 +${fmtNum(slr.slr2100.p95, 2)} m${slr.slr2100.p99 !== null && slr.slr2100.p99 !== undefined ? `; p99 +${fmtNum(slr.slr2100.p99, 2)} m` : ''}` }),
      statistic({ key: 'slr2150', label: `${slrWord} by 2150`, value: slr.slr2150.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slr.slr2150.low, slr.slr2150.high], note: `p95 +${fmtNum(slr.slr2150.p95, 2)} m${slr.slr2150.p99 !== null && slr.slr2150.p99 !== undefined ? `; p99 +${fmtNum(slr.slr2150.p99, 2)} m` : ''} · commitment horizon` }),
    ];
    const ext = coastalContext?.extremes;
    const rp100 = ext?.returnPeriods?.rp100;
    if (rp100 && rp100.baseline !== null && rp100.baseline !== undefined) {
      cStats.push(statistic({
        key: 'esl100',
        label: rp100.future !== null && rp100.future !== undefined ? `Modelled 1-in-100-yr coastal water level (${rp100.horizon})` : 'Modelled 1-in-100-yr coastal water level (baseline)',
        value: rp100.future !== null && rp100.future !== undefined ? rp100.future : rp100.baseline,
        base: rp100.baseline, unit: 'm above model MSL', decimals: 2,
        note: `Kirezci/GTSR nearest coastal point ${ext.nearestPoint.distanceKm} km away; includes surge/tide/wave setup + SLR, not chart datum or local flood depth`,
      }));
    }
    if (Number.isFinite(C.floodKm2)) cStats.push(statistic({ key: 'shore', label: `Land within 10 km below the 1-in-100-year sea flood by ${year}`, value: C.floodKm2, base: null, unit: 'km²', decimals: 1, note: `Connected to the sea, level ${fmtNum(C.floodLevel, 1)} m above mean sea level; AWS Terrain Tiles; no defences assumed` }));
    cStats.push(
      statistic({ key: 'elev', label: 'Elevation at this point', value: g.elevationM, base: null, unit: 'm above sea level', decimals: 0, note: g.elevationM === null ? 'Elevation lookup unavailable' : 'Open-Meteo 90 m DEM' }),
      statistic({ key: 'coastDist', label: 'Distance to coast', value: g.coastDistKm, base: null, unit: 'km', decimals: 1, note: 'Approximate' }),
    );
    const cfrText = wb?.cfrLabel ? `WRI Aqueduct rates coastal flood risk in this basin as "${wb.cfrLabel}".` : '';
    const elevText = g.elevationM === null ? 'Elevation could not be retrieved for this point.' : `This point sits about ${fmtNum(g.elevationM)} m above sea level and roughly ${fmtNum(g.coastDistKm, 1)} km from the coast.`;
    const eslLine = coastalContext?.extremes?.returnPeriods?.rp100?.baseline !== null && coastalContext?.extremes?.returnPeriods?.rp100?.baseline !== undefined
      ? ` The nearest offshore coastal model point (${coastalContext.extremes.nearestPoint.distanceKm} km) puts the baseline 1-in-100-year total water level at +${fmtNum(coastalContext.extremes.returnPeriods.rp100.baseline, 2)} m above model MSL${coastalContext.extremes.returnPeriods.rp100.future !== null && coastalContext.extremes.returnPeriods.rp100.future !== undefined ? `, rising to +${fmtNum(coastalContext.extremes.returnPeriods.rp100.future, 2)} m by ${coastalContext.extremes.returnPeriods.rp100.horizon} under the ${coastalContext.extremes.returnPeriods.rp100.scenarioMapping}` : ''} (Kirezci et al.; surge+tide+wave setup+SLR; not chart datum).`
      : '';
    const vlmLine = coastalContext?.verticalLandMotion?.hybridMmYr !== null && coastalContext?.verticalLandMotion?.hybridMmYr !== undefined
      ? ` Nearest coastal-segment hybrid vertical land motion is ${fmtNum(coastalContext.verticalLandMotion.hybridMmYr, 2)} ± ${fmtNum(coastalContext.verticalLandMotion.uncertaintyMmYr, 2)} mm/yr (${coastalContext.verticalLandMotion.sign}; segment-scale context, not added to AR6 because AR6 total already includes background VLM).`
      : '';
    const mechanism = `Sea-level rise lifts the baseline for every high tide and storm surge, so the flood that used to be rare comes more often. ${elevText} Under ${scenarioName} (${SCENARIO_META[scenario]?.code}), ${slrLower} is projected at +${fmtNum(slrT.median, 2)} m by ${year} (likely range ${fmtNum(slrT.low, 2)}–${fmtNum(slrT.high, 2)} m) and +${fmtNum(slr.slr2100.median, 2)} m by 2100 vs. ${slrRefPeriod}. ${slrHighLine}${eslLine}${vlmLine} ${cfrText} This is a screening flag, not a property-level flood map: local subsidence, sea walls, storm surge, tides and street elevation are not fully resolved.`;
    coastal = {
      key: 'coastal', title: 'Coastal exposure', score: C.score, low: null, high: null, level: coastalLevel,
      headline: hazardHeadline('coastal', C.score),
      bigStat: { value: slrT.median, base: null, unit: 'm', label: `${slrT.regional ? 'regional' : 'global'}-mean sea-level rise by ${year}`, decimals: 2 },
      stats: cStats,
      mechanism,
      components: { elevation: C.elevScore, proximity: C.proxScore, aqueduct: C.cfrScore, seaLevel: C.slrScore },
      evidenceNote: `Coastal exposure takes the higher of two readings: the point itself, and the shoreline within 10 km (land connected to the sea below the 1-in-100-year flood level). The point reading combines elevation, distance to coast, ${slrT.regional ? 'regional AR6 sea-level rise (1° grid, includes background vertical land motion)' : 'global-mean sea-level rise'} and WRI's coastal flood risk. It is a coarse screening flag and only applies within 50 km of the coast. Low-lying neighborhoods of a higher-elevation city and local subsidence/defences are not captured.`,
    };
  } else {
    const dist = g.coastDistKm;
    const elev = g.elevationM;
    let why;
    if (dist !== null && dist !== undefined && dist > 50) why = `This point is about ${fmtNum(dist, 0)} km inland`;
    else if (elev !== null && elev !== undefined && elev > 50) why = `This point sits about ${fmtNum(elev, 0)} m above sea level (${fmtNum(dist, 0)} km from the coast)`;
    else why = 'This point is not in the low-lying coastal band';
    coastal = {
      key: 'coastal', title: 'Coastal exposure', score: null, low: null, high: null, level: observedMode ? 'Not observed' : 'Not applicable', applicable: false,
      headline: observedMode ? 'Coastal exposure is not scored from single-year weather' : 'Not a direct coastal-flood hotspot at this point',
      bigStat: { value: slrT.median, base: null, unit: 'm', label: observedMode ? `projected ${slrT.regional ? 'regional' : 'global'}-mean sea-level rise by ${year}` : `${slrT.regional ? 'regional' : 'global'}-mean sea-level rise by ${year}`, decimals: 2 },
      stats: [
        statistic({ key: 'slr', label: `${slrWord} by ${year}`, value: slrT.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slrT.low, slrT.high], note: `17–83% range${p95Txt}${p99Txt}` }),
        statistic({ key: 'slr2100', label: `${slrWord} by 2100`, value: slr.slr2100.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slr.slr2100.low, slr.slr2100.high], note: `p95 +${fmtNum(slr.slr2100.p95, 2)} m${slr.slr2100.p99 !== null && slr.slr2100.p99 !== undefined ? `; p99 +${fmtNum(slr.slr2100.p99, 2)} m` : ''}` }),
        statistic({ key: 'slr2150', label: `${slrWord} by 2150`, value: slr.slr2150.median, base: null, unit: `m vs ${slrRefPeriod}`, decimals: 2, range: [slr.slr2150.low, slr.slr2150.high], note: `p95 +${fmtNum(slr.slr2150.p95, 2)} m${slr.slr2150.p99 !== null && slr.slr2150.p99 !== undefined ? `; p99 +${fmtNum(slr.slr2150.p99, 2)} m` : ''} · commitment horizon` }),
      ],
      mechanism: observedMode
        ? `Coastal flooding depends on tides, storm surge, defences and multi-year sea level, so it is not scored from one year of weather — excluded from the observed-history screen, not counted as zero. ${why}. Projection context: ${slrT.regional ? 'regional' : 'global mean'} sea level is projected at +${fmtNum(slrT.median, 2)} m by ${year}, +${fmtNum(slr.slr2100.median, 2)} m by 2100 and +${fmtNum(slr.slr2150.median, 2)} m by 2150 under ${scenarioName} vs. ${slrRefPeriod} (p95 +${fmtNum(slr.slr2150.p95, 2)} m by 2150); this is not an observed 2020–2026 sea-level measurement.`
        : `${why}, so direct sea-level flooding is not counted in this point's score. ${slrT.regional ? 'Regional' : 'Global mean'} sea level still rises +${fmtNum(slrT.median, 2)} m by ${year}, +${fmtNum(slr.slr2100.median, 2)} m by 2100 and +${fmtNum(slr.slr2150.median, 2)} m by 2150 under ${scenarioName} vs. ${slrRefPeriod} (p95 +${fmtNum(slr.slr2150.p95, 2)} m by 2150) — which matters for coastal supply chains, ports, migration and any low-lying neighborhoods you care about.`,
      components: null,
      evidenceNote: observedMode
        ? `Sea-level rise values are IPCC AR6 ${slrT.regional ? 'regional (1°, includes background VLM)' : 'global mean'} projections shown for comparison, not year-specific observed sea level. Coastal exposure is excluded from the observed-history score.`
        : `Coastal exposure is scored only for low-lying points within 50 km of the coast; the sea-level rise shown is the IPCC AR6 ${slrT.regional ? 'regional medium-confidence projection (1°, includes background VLM)' : 'global mean projection'}.`,
    };
  }

  return { heat, dry, water: waterHazard, wet, coastal };
}

function buildSummary({ meta, p, hazards, bundle, migration, observedRow = null }) {
  const observedMode = meta.dataMode === 'observed';
  const place = meta.place;
  const y = meta.year;
  const tier = scoreTier(p.overall);
  const active = [
    ['heat', p.pillars.heat], ['dry', p.pillars.dry], ['wet', p.pillars.wet],
    ...(p.pillars.water !== null ? [['water', p.pillars.water]] : []),
    ...(p.pillars.coastal !== null ? [['coastal', p.pillars.coastal]] : []),
  ].filter(([, s]) => s !== null).sort((a, b) => b[1] - a[1]);
  const topKeys = active.slice(0, 2).map(([k]) => k);
  const titleMap = { heat: 'heat', dry: 'drying', wet: 'rain and river flooding', water: 'water stress', coastal: 'coastal flooding' };
  const h = p.heat.raw, d = p.dry.raw, w = p.wet.raw;
  const vis = [];
  // One-breath editorial summary, built from the actual numbers.
  const leadByKey = {
    heat: () => {
      const hh = p.heat.raw;
      if (hh.hi39 >= 25) return `By ${y}, ${place} is a place where about ${fmtNum(hh.hi35)} days a year feel like 35°C or hotter — and ${fmtNum(hh.hi39)} feel like 39°C or hotter.`;
      if (hh.hd40 >= 20) return `By ${y}, ${place} gets roughly ${fmtNum(hh.hd40)} days a year above 40°C (up from ${fmtNum(hh.baseHd40)}) and ${fmtNum(hh.hd35)} above 35°C.`;
      return `By ${y}, ${place} gets about ${fmtNum(hh.hd35)} days a year above 35°C (up from ${fmtNum(hh.baseHd35)}) and ${fmtNum(hh.hi35)} days that feel at least 35°C.`;
    },
    dry: () => `By ${y}, ${place} dries out: SPEI-12 falls to ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}) and annual rainfall moves ${signed(pctChange(d.pr, d.basePr), 0)}% to ${fmtNum(d.pr)} mm.`,
    wet: () => `By ${y}, ${place}'s heaviest 5-day rain rises ${signed(pctChange(w.rx5day, w.baseRx5), 0)}% to ${fmtNum(w.rx5day)} mm, so the same storm has more water to dump.`,
    water: () => `By ${y}, ${place}'s water basin is running a deficit: withdrawals are projected at about ${fmtNum(p.water.ratio * 100)}% of renewable supply (WRI Aqueduct: ${p.water.label.toLowerCase()}).`,
    coastal: () => `By ${y}, ${p.slr.target.regional ? 'regional sea level' : 'global sea level'} is up +${fmtNum(p.slr.target.median, 2)} m and ${place} sits on low coastal land (~${fmtNum(bundle.geo.elevationM)} m elevation, ~${fmtNum(bundle.geo.coastDistKm, 1)} km from the sea).`,
  };
  const dateLabel = `${y}${observedRow?.ytd ? ` to ${observedRow.lastDate}` : ''}`;
  let first;
  let second = '';
  if (observedMode && observedRow) {
    first = `In ${dateLabel}, observed reanalysis at ${place} recorded ${countWord(observedRow.days35, 'day')} at or above 35°C (${fmtNum(observedRow.days30)} at or above 30°C, ${fmtNum(observedRow.days40)} at or above 40°C) and ${countWord(observedRow.feel35, 'day')} that felt at least 35°C; the hottest day reached ${fmtNum(observedRow.max, 1)}°C.${observedRow.ytd ? ' This year is observed to date, not annualised.' : ''}`;
    second = `The observed local screen is ${fmtNum(p.overall, 0)}/100 from the heat and rain-extreme pillars only — SPEI-12 drying, basin water stress and coastal exposure are not single-year observations here and are excluded, not scored as zero. Compare with the ${meta.scenarioCode} same-year and 2050 forecasts in the Reality check.`;
  } else {
    first = leadByKey[topKeys[0]]?.() || `By ${y}, ${place} faces a changing climate.`;
    const secondKey = topKeys[1];
    if (secondKey === 'heat') {
      if (p.pillars.heat >= 30 && h.hd35 < 5 && h.tx95p > 18.25) second = `Heat also climbs: ${fmtNum(h.tx95p)} days a year as hot as the 18 hottest used to be, in a place built for cooler weather.`;
      else if (p.pillars.heat >= 30) second = `On top of that, heat is no small matter: ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.hi35)} days that feel at least 35°C a year by ${y}.`;
      else second = `Heat is a secondary pressure here: about ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.hi35)} days that feel at least 35°C by ${y}.`;
    } else if (secondKey === 'dry') {
      if (p.pillars.dry >= 25) second = `Meanwhile SPEI-12 drops to ${fmtNum(d.spei12, 2)}, pushing this place toward its own dry-season limit.`;
      else second = `Drying is secondary: SPEI-12 sits at ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}) and rainfall moves ${signed(pctChange(d.pr, d.basePr), 0)}% by ${y}.`;
    } else if (secondKey === 'wet') {
      if (p.pillars.wet >= 25) second = `Rainfall extremes add a second hit: the heaviest 5-day rain reaches ${fmtNum(w.rx5day)} mm (${signed(pctChange(w.rx5day, w.baseRx5), 0)}%).`;
      else second = `Rainfall extremes are a secondary pressure: the heaviest 5-day rain reaches ${fmtNum(w.rx5day)} mm (${signed(pctChange(w.rx5day, w.baseRx5), 0)}%).`;
    } else if (secondKey === 'water' && p.pillars.water >= 40) {
      second = `The water basin is already stretched: withdrawals are projected near ${fmtNum(p.water.ratio * 100)}% of renewable supply.`;
    } else if (secondKey === 'coastal' && p.pillars.coastal >= 35) {
      second = `The coast adds another exposure: low elevation (~${fmtNum(bundle.geo.elevationM)} m) plus rising seas and storm surge.`;
    }
    if (!second) second = `The two biggest pressures are ${titleMap[topKeys[0]]} and ${titleMap[topKeys[1]] || titleMap[active[0]?.[0]] || 'water'}. This is a projection, not a verdict on your street.`;
  }
  let people = '';
  if (!observedMode && migration?.covered && migration.local?.found && migration.local.dir !== 'low') {
    const net = Math.abs(migration.local.net);
    const netTxt = net >= 1e6 ? `${(net / 1e6).toFixed(1)} million` : Math.round(net).toLocaleString('en-US');
    if (migration.local.dir === 'in') {
      people = ` People are projected to move in, too: this area is a climate in-migration hotspot, gaining about ${netTxt} people by ${migration.dataYear} versus a no-climate world.`;
    } else {
      people = ` People are projected to leave, too: this area is a climate out-migration hotspot, losing about ${netTxt} people by ${migration.dataYear} versus a no-climate world.`;
    }
  }
  const oneBreath = `${first} ${second}${people}`;

  // Scenario gap at 2100.
  const low2100 = computePillars(bundle, 'ssp126', 2100, { withUncertainty: false });
  const high2100 = computePillars(bundle, 'ssp585', 2100, { withUncertainty: false });
  const sel2100 = computePillars(bundle, meta.scenario, 2100, { withUncertainty: false });
  const gap = {
    year: 2100,
    lowScore: low2100.overall,
    selectedScore: sel2100.overall,
    highScore: high2100.overall,
    lowTier: scoreTier(low2100.overall),
    highTier: scoreTier(high2100.overall),
    extraHd35: round1((high2100.heat.raw.hd35 ?? 0) - (low2100.heat.raw.hd35 ?? 0)),
    extraHd40: round1((high2100.heat.raw.hd40 ?? 0) - (low2100.heat.raw.hd40 ?? 0)),
    extraHi39: round1((high2100.heat.raw.hi39 ?? 0) - (low2100.heat.raw.hi39 ?? 0)),
    extraRx5: round1((high2100.wet.raw.rx5day ?? 0) - (low2100.wet.raw.rx5day ?? 0)),
    scoreGap: round1(high2100.overall - low2100.overall),
  };

  // Verdict line for the hero.
  const verdictShort = observedMode
    ? `Observed ${y} history — ${tier.label.toLowerCase()} on the partial local screen (heat + rain extremes only; other pillars not observed).`
    : {
        'mostly-fine': 'Low direct local physical hazard — local only, and not insulated from global systemic risk.',
        'heating-up': 'Moderate direct local physical hazard. Deterioration is concentrated in particular hazards and years, not a uniform upward line.',
        'in-trouble': 'High direct local physical hazard. The bill arrives through heat, water and floods.',
        'deep-trouble': 'Very high direct local physical hazard. Multiple systems come under real strain.',
        'existential': 'Extreme direct local physical hazard. Business-as-usual is not a safe plan for this place.',
      }[tier.key];

  return { oneBreath, topHazards: topKeys, verdictShort, gap };
}

function buildTimeline(bundle, scenario, selectedYear) {
  const years = [];
  const scores = [];
  const lowScores = [];
  const highScores = [];
  for (let y = 2025; y <= 2100; y += 5) {
    years.push(y);
    scores.push(computePillars(bundle, scenario, y).overall);
    lowScores.push(computePillars(bundle, 'ssp126', y).overall);
    highScores.push(computePillars(bundle, 'ssp585', y).overall);
  }
  const selP = computePillars(bundle, scenario, selectedYear);
  const anchors = [yearScore(bundle, scenario, 2005), ...ANCHOR_YEARS.map((y) => ({ year: y, score: computePillars(bundle, scenario, y).overall, low: computePillars(bundle, 'ssp126', y).overall }))];
  return { years, selected: scores, low: lowScores, high: highScores, selectedYear, selectedScore: selP.overall, anchors, selectedScenario: scenario };
}
function yearScore(bundle, scenario, y) {
  const pp = computePillars(bundle, scenario, y);
  return { year: y, score: pp.overall, low: computePillars(bundle, 'ssp126', y).overall };
}

function buildScenarios(bundle, year, scenario) {
  const geo = bundle.geo || {};
  return SCENARIO_ORDER.map((key) => {
    const p = computePillars(bundle, key, year);
    const lr = localRelativeAtPoint(geo.lat, geo.lon, key, year, geo.iso3, bundle.climate);
    const lrVar = lr?.variables || {};
    const val = (v) => roundOrNull(climateValue(bundle, v, 'median', key, year), 2);
    return {
      key, ...SCENARIO_META[key],
      score: p.overall, heat: p.heat.score, dry: p.dry.score, wet: p.wet.score,
      water: p.water?.score ?? null, coastal: p.coastal.applicable ? p.coastal.score : null,
      hd30: p.heat.raw.hd30, hd35: p.heat.raw.hd35, hd40: p.heat.raw.hd40, hi39: p.heat.raw.hi39,
      tr: p.heat.raw.tr, tas: p.heat.raw.tas,
      spei12: p.dry.raw.spei12, cdd: p.dry.raw.cdd, pr: p.dry.raw.pr,
      rx5day: p.wet.raw.rx5day, rx1day: p.wet.raw.rx1day,
      txx: val('txx'), wsdi: roundOrNull(lrVar.wsdi?.value, 1), tx95p: roundOrNull(lrVar.tx95p?.value, 1),
      r95p: roundOrNull(lrVar.r95p?.value, 0),
      selected: key === scenario,
      tier: scoreTier(p.overall),
    };
  });
}

function buildLocalSeries(bundle, scenario, geo) {
  const years = [2025, 2030, 2050, 2070, 2090, 2100];
  const out = {
    years, scenario,
    hd30: [], hd35: [], hd40: [], hd40P90: [], hi39: [], tr: [], tas: [],
    spei12: [], cdd: [], cddP90: [], pr: [], rx5day: [], rx5dayP90: [], txx: [],
    wsdi: [], tx95p: [], r95p: [], waterPct: [], slrMedian: [], slrP95: [],
    heatScore: [], dryScore: [], wetScore: [], waterScore: [], coastalScore: [], overallScore: [],
  };
  for (const y of years) {
    const pp = computePillars(bundle, scenario, y, { withUncertainty: true });
    const lr = localRelativeAtPoint(geo.lat, geo.lon, scenario, y, geo.iso3, bundle.climate);
    const sl = slrAt(scenario, y, geo.lat, geo.lon);
    out.hd30.push(roundOrNull(pp.heat.raw.hd30, 1));
    out.hd35.push(roundOrNull(pp.heat.raw.hd35, 1));
    out.hd40.push(roundOrNull(pp.heat.raw.hd40, 1));
    out.hd40P90.push(roundOrNull(pp.heat.range?.hd40?.[1], 1));
    out.hi39.push(roundOrNull(pp.heat.raw.hi39, 0));
    out.tr.push(roundOrNull(pp.heat.raw.tr, 0));
    out.tas.push(roundOrNull(pp.heat.raw.tas, 1));
    out.spei12.push(roundOrNull(pp.dry.raw.spei12, 2));
    out.cdd.push(roundOrNull(pp.dry.raw.cdd, 0));
    out.cddP90.push(roundOrNull(pp.dry.range?.cdd?.[1], 0));
    out.pr.push(roundOrNull(pp.dry.raw.pr, 0));
    out.rx5day.push(roundOrNull(pp.wet.raw.rx5day, 0));
    out.rx5dayP90.push(roundOrNull(pp.wet.range?.rx5day?.[1], 0));
    out.txx.push(roundOrNull(climateValue(bundle, 'txx', 'median', scenario, y), 1));
    out.wsdi.push(roundOrNull(lr?.variables?.wsdi?.value, 1));
    out.tx95p.push(roundOrNull(lr?.variables?.tx95p?.value, 1));
    out.r95p.push(roundOrNull(lr?.variables?.r95p?.value, 0));
    out.waterPct.push(roundOrNull(pp.water?.ratio !== null && pp.water?.ratio !== undefined ? pp.water.ratio * 100 : null, 0));
    out.slrMedian.push(roundOrNull(sl?.median, 2));
    out.slrP95.push(roundOrNull(sl?.p95, 2));
    out.heatScore.push(roundOrNull(pp.heat?.score, 1));
    out.dryScore.push(roundOrNull(pp.dry?.score, 1));
    out.wetScore.push(roundOrNull(pp.wet?.score, 1));
    out.waterScore.push(roundOrNull(pp.water?.score, 1));
    out.coastalScore.push(pp.coastal?.applicable && pp.coastal?.score !== null && pp.coastal?.score !== undefined ? roundOrNull(pp.coastal.score, 1) : null);
    out.overallScore.push(roundOrNull(pp.overall, 1));
  }
  return out;
}

export function buildBreakdown(p) {
  const meta = {
    heat: 'Heat', dry: p.families ? 'Drought & wildfire' : 'Drying', water: 'Water stress', wet: p.families ? 'Downpours & river floods' : 'Rain & rivers', coastal: 'Coastal exposure', storm: 'Hurricanes & typhoons',
  };
  const S = p.families || p.pillars;
  const keys = Object.keys(p.weights);
  const worst = p.families ? keys.reduce((a, k) => (S[k] > S[a] ? k : a), keys[0]) : p.worstKey;
  return keys.map((k) => ({
    key: k, label: meta[k],
    score: S[k],
    weight: Math.round(p.weights[k] * 100) / 100,
    weightPct: Math.round(p.weights[k] * 100),
    points: p.rule === 'worst-first' ? round1(p.weights[k] * (S[k] ?? 0)) : round1((1 - WORST_BLEND) * p.weights[k] * (S[k] ?? 0) + (k === worst ? WORST_BLEND * (S[k] ?? 0) : 0)),
    level: hazardLevel(S[k]),
    isWorst: k === worst,
  }));
}

function interpolationInfo(year) {
  const y = Math.round(Number(year));
  const pts = [
    [2005, '1995–2014'], [2030, '2020–2039'], [2050, '2040–2059'], [2070, '2060–2079'], [2090, '2080–2099'],
  ];
  if (y >= 2090) return { interpolated: false, windowLabel: '2080–2099', center: 2090 };
  for (let i = 0; i < pts.length - 1; i++) {
    if (y === pts[i][0]) return { interpolated: false, windowLabel: `${pts[i][1]}`, center: y };
    if (y > pts[i][0] && y < pts[i + 1][0]) {
      return { interpolated: true, windowLabel: `blend ${pts[i][1]} + ${pts[i + 1][1]}`, center: pts[i + 1][0] };
    }
  }
  return { interpolated: false, windowLabel: '2020–2039', center: 2030 };
}

function buildThresholds(bundle, scenario, year, p) {
  const sc = scenario;
  const cv = (name, y, pct = 'median') => climateValue(bundle, name, pct, sc, y);
  const basePr = climateBase(bundle, 'pr', 'median');
  const pts = [];

  const scan = (key, th, cmp, pct) => {
    for (let y = 2025; y <= 2100; y++) {
      const val = cv(key, y, pct);
      if (val === null || val === undefined || Number.isNaN(Number(val))) continue;
      if (cmp === 'lte' ? val <= th : val >= th) return { y, val };
    }
    return null;
  };
  const tailLabelFor = (pct) => (pct === 'p90' ? 'Hot-tail model (90th pct)' : pct === 'p10' ? 'Risk-tail model (10th pct)' : null);

  const addSeries = (key, pillar, metricLabel, unit, decimals, thresholds, cmp, titleFn, becauseFn, tailPct = null, allowTailOnly = false) => {
    for (const th of thresholds) {
      const cross = scan(key, th, cmp, 'median');
      const tail = tailPct ? scan(key, th, cmp, tailPct) : null;
      const tailLabel = tailLabelFor(tailPct);
      if (cross) {
        const already = cross.y === 2025;
        const yUse = already ? 2026 : cross.y;
        const ev = {
          id: `${key}-${th}`, group: key, pillar, year: cross.y, already,
          title: titleFn(th), metric: metricLabel, threshold: th, value: round2(cross.val), unit, decimals,
          thresholdText: `${cmp === 'lte' ? '≤' : '≥'} ${th}${unit ? ' ' + unit : ''}`,
          because: becauseFn(yUse, cross.val, 'median'),
        };
        if (tailPct) {
          ev.tailPct = tailPct;
          ev.tailYear = tail ? tail.y : null;
          ev.tailValue = tail ? round2(tail.val) : null;
          ev.tailLabel = tailLabel;
        }
        pts.push(ev);
      } else if (tail && allowTailOnly) {
        const already = tail.y === 2025;
        const yUse = already ? 2026 : tail.y;
        pts.push({
          id: `tail-${key}-${th}-${tailPct}`, group: key, pillar, year: tail.y, already, tailOnly: true,
          title: `Hot-tail only: ${titleFn(th)}`, metric: metricLabel, threshold: th, value: round2(tail.val), unit, decimals,
          thresholdText: `${cmp === 'lte' ? '≤' : '≥'} ${th}${unit ? ' ' + unit : ''}`,
          because: `${becauseFn(yUse, tail.val, tailPct)} (Median path reaches ${fmtNum(cv(key, 2100), decimals)}${unit ? ' ' + unit : ''} by 2100 and never crosses this threshold.)`,
          tailPct, tailYear: tail.y, tailValue: round2(tail.val), tailLabel,
        });
      }
    }
  };

  const heatBecause = (y, _val, pct = 'median') => {
    const c = (v) => {
      const x = cv(v, y, pct);
      return x === null || x === undefined ? cv(v, y, 'median') : x;
    };
    const dt = (c('tas') ?? 0) - (climateBase(bundle, 'tas', 'median') ?? 0);
    const tailNote = pct === 'p90' ? ' (90th-percentile model path for heat indices; warming shown is the median path)' : '';
    const hi39N = Math.round(Number(c('hi39')) || 0);
    return `Because the local average warms ${dt >= 0 ? '+' : ''}${fmtNum(dt, 1)}°C vs. 1995–2014 and heatwaves intensify${tailNote}: ${fmtNum(c('hd30'))} days above 30°C, ${fmtNum(c('hd35'))} above 35°C, ${fmtNum(c('hd40'))} above 40°C, and ${fmtNum(c('hi39'))} ${hi39N === 1 ? 'day' : 'days'} that feel like 39°C or hotter.`;
  };
  const humidBecause = (y, _val, pct = 'median') => {
    const c = (v) => {
      const x = cv(v, y, pct);
      return x === null || x === undefined ? cv(v, y, 'median') : x;
    };
    const tailNote = pct === 'p90' ? ' (90th-percentile model path)' : '';
    return `Because humidity stacks on top of warming${tailNote}: ${fmtNum(c('hi35'))} days a year feel like 35°C or hotter and ${fmtNum(c('hi39'))} feel like 39°C or hotter, with ${fmtNum(c('tr'))} nights staying above 20°C.`;
  };
  const heatTail = 'p90';

  addSeries('hd30', 'heat', 'Days above 30°C', 'days/yr', 0, [30, 60, 90, 120, 180, 240], 'gte', (t) => `Days above 30°C pass ${t} a year`, heatBecause, heatTail, true);
  addSeries('hd35', 'heat', 'Days above 35°C', 'days/yr', 0, [10, 30, 60, 100], 'gte', (t) => `Days above 35°C pass ${t} a year`, heatBecause, heatTail, true);
  addSeries('hd40', 'heat', 'Days above 40°C', 'days/yr', 0, [1, 10, 30, 60], 'gte', (t) => `Days above 40°C pass ${t} a year`, heatBecause, heatTail, true);
  addSeries('hi39', 'heat', 'Days that feel ≥39°C', 'days/yr', 0, [10, 30, 60], 'gte', (t) => `Humid heat: days that feel like 39°C+ pass ${t} a year`, humidBecause, heatTail, true);

  addSeries('spei12', 'dry', 'SPEI-12 drought index', '', 2, [-1.0, -1.5, -2.0], 'lte', (t) => `SPEI-12 crosses ${t} (${t <= -2 ? 'extreme' : t <= -1.5 ? 'severe' : 'moderate'} drought)`, (y) => {
    const pr = cv('pr', y) ?? 0; const pc = basePr ? ((pr - basePr) / basePr) * 100 : 0;
    return `Because rainfall moves ${pc >= 0 ? '+' : ''}${fmtNum(pc, 0)}% (${fmtNum(basePr)} → ${fmtNum(pr)} mm) while heat raises evaporation demand; SPEI-12 reaches ${fmtNum(cv('spei12', y), 2)} (below −1 is drought, −1.5 severe, −2 extreme).`;
  }, 'p10', false);
  addSeries('cdd', 'dry', 'Longest dry spell', 'days/yr', 0, [60, 100, 150], 'gte', (t) => `Longest dry spell passes ${t} days`, (y) => `Because rainfall becomes less reliable and evaporation rises: the longest annual run of days with under 1 mm of rain stretches to ${fmtNum(cv('cdd', y))} days.`, 'p90', false);

  // Rainfall decline thresholds
  for (const pctTh of [-10, -20, -30]) {
    let cross = null;
    for (let y = 2025; y <= 2100; y++) {
      const pr = cv('pr', y);
      if (pr === null || pr === undefined || !basePr) continue;
      const pc = ((pr - basePr) / basePr) * 100;
      if (pc <= pctTh) { cross = { y, pc, pr }; break; }
    }
    if (cross) {
      let tailPr = null;
      for (let y = 2025; y <= 2100; y++) {
        const pr = cv('pr', y, 'p10');
        if (pr === null || pr === undefined || !basePr) continue;
        const pc = ((pr - basePr) / basePr) * 100;
        if (pc <= pctTh) { tailPr = { y, pc }; break; }
      }
      pts.push({
        id: `prdecl-${pctTh}`, group: 'prdecl', pillar: 'dry', year: cross.y, already: cross.y === 2025,
        title: `Annual rainfall falls ${Math.abs(pctTh)}% below 1995–2014`,
        metric: 'Annual rainfall', threshold: pctTh, value: round2(cross.pc), unit: '%', decimals: 0,
        thresholdText: `≤ ${pctTh}%`, because: `Because annual rainfall drops ${fmtNum(cross.pc, 0)}% (${fmtNum(basePr)} → ${fmtNum(cross.pr)} mm) as warming shifts rain patterns and dries soils.`,
        tailPct: 'p10', tailYear: tailPr ? tailPr.y : null, tailValue: tailPr ? round2(tailPr.pc) : null, tailLabel: tailLabelFor('p10'),
      });
    }
  }
  const rx5Base = climateBase(bundle, 'rx5day', 'median');
  if (rx5Base && rx5Base > 0) {
    for (const pctTh of [15, 30, 50]) {
      let cross = null;
      for (let y = 2025; y <= 2100; y++) {
        const rx = cv('rx5day', y);
        if (rx === null || rx === undefined) continue;
        const pc = ((rx - rx5Base) / rx5Base) * 100;
        if (pc >= pctTh) { cross = { y, pc, rx }; break; }
      }
      if (cross) {
        let tailRx = null;
        for (let y = 2025; y <= 2100; y++) {
          const rx = cv('rx5day', y, 'p90');
          if (rx === null || rx === undefined) continue;
          const pc = ((rx - rx5Base) / rx5Base) * 100;
          if (pc >= pctTh) { tailRx = { y, pc }; break; }
        }
        pts.push({
          id: `rx5-${pctTh}`, group: 'rx5', pillar: 'wet', year: cross.y, already: cross.y === 2025,
          title: `Heaviest 5-day rain rises ${pctTh}% above 1995–2014`,
          metric: 'Heaviest 5-day rain', threshold: pctTh, value: round2(cross.pc), unit: '%', decimals: 0,
          thresholdText: `+${pctTh}%`, because: `Because a warmer atmosphere holds about 7% more moisture per °C: the heaviest 5-day rain climbs to ${fmtNum(cross.rx)} mm (heaviest day ${fmtNum(cv('rx1day', cross.y))} mm), so storms have more water to dump.`,
          tailPct: 'p90', tailYear: tailRx ? tailRx.y : null, tailValue: tailRx ? round2(tailRx.pc) : null, tailLabel: tailLabelFor('p90'),
        });
      }
    }
  }
  // WRI Aqueduct water-stress thresholds
  if (p.aqueductOK !== false && p.pillars.water !== null) {
    for (const th of [0.4, 0.8]) {
      let cross = null;
      for (let y = 2025; y <= 2100; y++) {
        const w = aqueductStressAt(bundle.aqueduct, sc, y);
        if (w && w.ratio >= th) { cross = { y, ratio: w.ratio }; break; }
      }
      if (cross) {
        pts.push({
          id: `bws-${th}`, group: 'bws', pillar: 'water', year: cross.y, already: cross.y === 2025,
          title: th < 0.5 ? 'Water withdrawals pass 40% of renewable supply (High stress)' : 'Water withdrawals pass 80% of renewable supply (Extremely high)',
          metric: 'Withdrawals vs. renewable supply', threshold: th * 100, value: round2(cross.ratio * 100), unit: '%', decimals: 0,
          thresholdText: `≥ ${th * 100}%`, because: `Because demand keeps growing while renewable supply is flat or shrinking: WRI Aqueduct projects withdrawals equal to ${fmtNum(cross.ratio * 100)}% of renewable surface and groundwater in this sub-basin under its ${MIGRATION_STYLE_WRI[sc] || 'selected'} pathway.`,
        });
      }
    }
  }
  // Global sea-level thresholds (only coastal-scored points)
  if (p.coastal.applicable) {
    const slr0 = slrAt(sc, 2025, bundle.geo.lat, bundle.geo.lon);
    const slrRegional = Boolean(slr0.regional);
    for (const th of [0.25, 0.5, 0.75, 1.0]) {
      let cross = null;
      for (let y = 2025; y <= 2100; y++) {
        const s = slrAt(sc, y, bundle.geo.lat, bundle.geo.lon).median;
        if (s >= th) { cross = { y, s }; break; }
      }
      if (cross) {
        pts.push({
          id: `slr-${th}`, group: 'slr', pillar: 'coastal', year: cross.y, already: cross.y === 2025,
          title: `${slrRegional ? 'Regional' : 'Global'} sea level rise passes +${th.toFixed(2)} m`,
          metric: slrRegional ? 'Regional sea level (AR6 1°)' : 'Global mean sea level', threshold: th, value: round2(cross.s), unit: 'm', decimals: 2,
          thresholdText: `≥ ${th} m`, because: `Because ocean warming and land-ice melt are raising ${slrRegional ? 'regional' : 'global mean'} sea level (vs. 1995–2014)${slrRegional ? '; the AR6 regional projection includes background vertical land motion' : ''}. At this point (~${fmtNum(geoElev(bundle), 0)} m elevation, ~${fmtNum(bundle.geo.coastDistKm, 1)} km from the coast), every centimetre lifts the baseline for tides and storm surge; local subsidence can make it worse.`,
        });
      }
    }
  }
  // Collapse redundant "already crossed" thresholds: keep only the highest already-met threshold per metric group.
  const alreadyBest = new Map();
  for (const e of pts) {
    if (!e.already) continue;
    const g = e.group || e.id.split('-')[0];
    const cur = alreadyBest.get(g);
    if (!cur || Math.abs(e.threshold) > Math.abs(cur.threshold)) alreadyBest.set(g, e);
  }
  const pruned = pts.filter((e) => !e.already || alreadyBest.get(e.group || e.id.split('-')[0]) === e);
  const order = { heat: 0, dry: 1, wet: 2, water: 3, coastal: 4 };
  pruned.sort((a, b) => a.year - b.year || (a.already === b.already ? 0 : a.already ? -1 : 1) || order[a.pillar] - order[b.pillar] || (a.tailOnly ? 1 : 0) - (b.tailOnly ? 1 : 0) || b.threshold - a.threshold);
  return {
    scenario: sc, scenarioCode: SCENARIO_META[sc].code, scenarioName: SCENARIO_META[sc].name, year,
    events: pruned,
  };
}
const MIGRATION_STYLE_WRI = { ssp126: 'optimistic', ssp245: 'midpoint', ssp370: 'business-as-usual', ssp585: 'pessimistic' };
function geoElev(bundle) { return bundle.geo.elevationM; }

const LEVEL_ORDER = { Low: 0, Moderate: 1, High: 2, Severe: 3, Extreme: 4 };
const STORY_PILLAR_LABELS = { heat: 'Heat', dry: 'Drying', water: 'Water stress', wet: 'Rainfall extremes', coastal: 'Coastal exposure', extreme: 'Extreme weather' };
const STORY_THRESHOLD_TITLES = {
  hd30: { '30': ['Heat becomes a regular problem', 'Heat is already a regular problem'], '60': ['Heat becomes an everyday presence', 'Heat is already an everyday presence'] },
  hd35: { '10': ['Heat becomes dangerous', 'Heat is already dangerous'], '30': ['Dangerous heat becomes routine', 'Dangerous heat is already routine'] },
  hd40: { '1': ['Extreme heat arrives', 'Extreme heat is already here'], '10': ['Extreme heat becomes frequent', 'Extreme heat is already frequent'] },
  hi39: { '10': ['Humid heat becomes dangerous', 'Humid heat is already dangerous'], '30': ['Humid heat becomes severe', 'Humid heat is already severe'] },
  bws: { '40': ['Water stress becomes High', 'Water stress is already High'], '80': ['Water stress becomes extreme', 'Water stress is already extreme'] },
  spei12: { '-1': ['Drying starts to bite', 'Drying is already starting to bite'], '-1.5': ['Drought becomes severe', 'Drought is already severe'] },
  prdecl: { '-20': ['Rainfall becomes unreliable', 'Rainfall is already declining sharply'] },
  cdd: { '100': ['Dry spells stretch past 100 days', 'Dry spells already pass 100 days'] },
  rx5: { '15': ['Heavy rain becomes a growing problem', 'Heavy rain is already a growing problem'], '30': ['Flood risk becomes serious', 'Flood risk is already serious'], '50': ['Storms get much wetter', 'Storms already dump much more rain'] },
};
const STORY_ALREADY_FALLBACK = {
  hd30: 'Heat is already a regular presence', hd35: 'Heat is already dangerous', hd40: 'Extreme heat is already happening', hi39: 'Humid heat is already dangerous',
  bws: 'Water stress is already extreme', spei12: 'Drought is already severe', prdecl: 'Rainfall is already declining sharply', cdd: 'Dry spells are already long', rx5: 'Heavy rain is already a serious problem',
};
const STORY_THRESHOLD_GROUPS = {
  hd30: [30, 60], hd35: [10, 30], hd40: [1, 10], hi39: [10, 30],
  bws: [40, 80], spei12: [-1.0, -1.5], prdecl: [-20], cdd: [100], rx5: [15, 30, 50],
};

const progressionCache = new WeakMap();

function buildProgression({ bundle, meta, p, thresholds, extreme, migration, cooked }) {
  const sc = meta.scenario;
  const ySel = meta.year;
  const place = meta.place;
  const geo = bundle.geo;
  const cacheKey = `${sc}|${place}`;
  const cacheHit = progressionCache.get(bundle)?.get(cacheKey);
  if (cacheHit) {
    return { ...cacheHit, place, year: ySel, scenarioCode: meta.scenarioCode, scenarioName: meta.scenarioName };
  }
  const chapters = [];

  // Extreme weather series for the whole century (also gives the starting EWI).
  const eSeries = [];
  for (let y = 2025; y <= 2100; y++) {
    eSeries.push({ year: y, res: lookupExtreme({ bundle, geo, year: y, scenario: sc }) });
  }

  // 1. Starting point
  const baseP = computePillars(bundle, sc, 2025);
  const baseTier = scoreTier(baseP.overall);
  const baseEwi = eSeries[0].res;
  const baseHaz = [
    ['heat', baseP.heat.score], ['dry', baseP.dry.score],
    ['water', baseP.water?.score ?? null], ['wet', baseP.wet.score],
    ['coastal', baseP.coastal.applicable ? baseP.coastal.score : null],
  ].filter(([, v]) => v !== null && v !== undefined).sort((a, b) => b[1] - a[1]);
  const topBase = baseHaz.slice(0, 2).map(([k, v]) => `${STORY_PILLAR_LABELS[k].toLowerCase()} (${Math.round(v)}/100)`).join(', ');
  chapters.push({
    id: 'start', kind: 'start', pillar: 'start', year: 2025, already: false, level: baseTier.label, score: round1(baseP.overall),
    title: `Where ${place} starts`,
    detail: `Local physical hazard ${Math.round(baseP.overall)}/100 — ${baseTier.label.toLowerCase()}. Strongest starting pressures: ${topBase}. Extreme Weather Index ${Math.round(baseEwi.index)}/100 (${baseEwi.level}).`,
  });

  // 2. Curated physical-threshold chapters from the threshold scan
  for (const ev of thresholds.events || []) {
    const allowed = STORY_THRESHOLD_GROUPS[ev.group];
    if (!allowed) continue;
    const curated = allowed.some((t) => Math.abs(Number(t) - Number(ev.threshold)) < 1e-6);
    if (!curated && !ev.already) continue;
    if (ev.tailOnly && !curated) continue;
    const pairMap = STORY_THRESHOLD_TITLES[ev.group] || {};
    const pair = pairMap[String(ev.threshold)] || (ev.already ? [STORY_ALREADY_FALLBACK[ev.group] || ev.title, STORY_ALREADY_FALLBACK[ev.group] || ev.title] : [ev.title, ev.title]);
    let title = ev.already ? pair[1] : pair[0];
    if (ev.tailOnly) title = `Hot-tail only: ${title.replace(/^Heat is already/, ' heat is already')}`;
    chapters.push({
      id: `story-${ev.id}`, kind: 'threshold', pillar: ev.pillar, group: ev.group, year: ev.year, already: ev.already, tailOnly: Boolean(ev.tailOnly),
      title, metricLine: ev.title.replace(/^Hot-tail only:\s*/, ''), detail: ev.because,
      tailYear: ev.tailYear, tailValue: ev.tailValue, tailLabel: ev.tailLabel, tailPct: ev.tailPct,
      value: ev.value, threshold: ev.threshold, unit: ev.unit, decimals: ev.decimals, level: null,
    });
  }

  // Collapse already-met threshold chapters to at most one per pillar (keep the most severe signal).
  const alreadyThreshold = chapters.filter((c) => c.kind === 'threshold' && c.already);
  if (alreadyThreshold.length > 1) {
    const rank = (c) => {
      if (c.pillar === 'heat') return c.group === 'hd40' ? 4 : c.group === 'hi39' ? 3 : c.group === 'hd35' ? 2 : 1;
      if (c.pillar === 'water') return Number(c.threshold) || 0;
      if (c.pillar === 'dry') return c.group === 'spei12' ? 10 + Math.abs(Number(c.threshold)) : c.group === 'cdd' ? 5 : 1;
      if (c.pillar === 'wet') return Number(c.threshold) || 1;
      return 0;
    };
    const best = new Map();
    for (const c of alreadyThreshold) {
      const cur = best.get(c.pillar);
      if (!cur || rank(c) > rank(cur)) best.set(c.pillar, c);
    }
    const keep = new Set([...best.values()].map((c) => c.id));
    for (let i = chapters.length - 1; i >= 0; i--) {
      const c = chapters[i];
      if (c.kind === 'threshold' && c.already && !keep.has(c.id)) chapters.splice(i, 1);
    }
  }

  // 3. Coastal-exposure level transitions + fallback level transitions for pillars with no threshold chapter
  const fallbackPillars = ['heat', 'dry', 'water', 'wet'].filter((k) => !chapters.some((c) => c.pillar === k));
  const coastalScan = Boolean(p.coastal.applicable);
  if (coastalScan || fallbackPillars.length) {
    const prev = {};
    const addedFallback = { heat: 0, dry: 0, water: 0, wet: 0 };
    const pushFallback = (k, y, score, lv, already, pp) => {
      const name = STORY_PILLAR_LABELS[k];
      const plural = name.endsWith('s');
      let title;
      if (lv === 'Moderate') title = already ? `${name} ${plural ? 'are' : 'is'} already a moderate concern` : `${name} ${plural ? 'start' : 'starts'} to become an issue`;
      else title = already ? `${name} ${plural ? 'are' : 'is'} already ${lv === 'High' ? 'High' : lv.toLowerCase()}` : `${name} ${plural ? 'become' : 'becomes'} ${lv === 'High' ? 'High' : lv.toLowerCase()}`;
      let driver;
      if (k === 'heat') driver = `${fmtNum(pp.heat.raw.hd30)} days above 30°C and ${fmtNum(pp.heat.raw.hd35)} above 35°C by ${y}; heat score ${round1(score)}/100 (${lv}).`;
      else if (k === 'dry') driver = `SPEI-12 ${fmtNum(pp.dry.raw.spei12, 2)}, annual rainfall ${fmtNum(pp.dry.raw.pr)} mm by ${y}; drying score ${round1(score)}/100 (${lv}).`;
      else if (k === 'water') driver = `Withdrawals equal ${fmtNum(pp.water.ratio * 100)}% of renewable supply by ${y}; water-stress score ${round1(score)}/100 (${lv}).`;
      else driver = `Heaviest 5-day rain reaches ${fmtNum(pp.wet.raw.rx5day)} mm by ${y}; rain-flood score ${round1(score)}/100 (${lv}).`;
      chapters.push({
        id: `story-${k}-level-${y}-${lv}`, kind: 'level', pillar: k, year: y, already, tailOnly: false,
        title, metricLine: `${name} score ${Math.round(score)}/100`, detail: driver, level: lv,
      });
    };
    for (let y = 2025; y <= 2100; y++) {
      const pp = computePillars(bundle, sc, y);
      if (coastalScan && pp.coastal.applicable) {
        const score = pp.coastal.score;
        const lv = hazardLevel(score);
        if (y === 2025) {
          if (LEVEL_ORDER[lv] >= LEVEL_ORDER.High) {
            const desc = lv === 'High' ? 'a serious exposure' : lv === 'Extreme' ? 'an extreme exposure' : 'a severe exposure';
            const slrY = slrAt(sc, y, geo.lat, geo.lon);
            chapters.push({
              id: `story-coastal-${y}-${lv}`, kind: 'level', pillar: 'coastal', year: y, already: true, tailOnly: false,
              title: `Coastal flooding is already ${desc}`, metricLine: `Coastal exposure score ${Math.round(score)}/100`, detail: `At ~${fmtNum(geo.elevationM)} m elevation and ~${fmtNum(geo.coastDistKm, 1)} km from the coast, ${slrY.regional ? 'regional' : 'global mean'} sea level is +${fmtNum(slrY.median, 2)} m vs. 1995–2014 by ${y} (likely ${fmtNum(slrY.low, 2)}–${fmtNum(slrY.high, 2)} m). That lifts the baseline for tides and storm surge; local subsidence and defences are not resolved.`, level: lv,
            });
          }
          prev.coastal = lv;
        } else if (lv !== prev.coastal) {
          if (LEVEL_ORDER[lv] > LEVEL_ORDER[prev.coastal] && LEVEL_ORDER[lv] >= LEVEL_ORDER.High) {
            const desc = lv === 'High' ? 'a serious exposure' : lv === 'Extreme' ? 'an extreme exposure' : 'a severe exposure';
            const slrY = slrAt(sc, y, geo.lat, geo.lon);
            chapters.push({
              id: `story-coastal-${y}-${lv}`, kind: 'level', pillar: 'coastal', year: y, already: false, tailOnly: false,
              title: `Coastal flooding becomes ${desc}`, metricLine: `Coastal exposure score ${Math.round(score)}/100`, detail: `At ~${fmtNum(geo.elevationM)} m elevation and ~${fmtNum(geo.coastDistKm, 1)} km from the coast, ${slrY.regional ? 'regional' : 'global mean'} sea level is +${fmtNum(slrY.median, 2)} m vs. 1995–2014 by ${y} (likely ${fmtNum(slrY.low, 2)}–${fmtNum(slrY.high, 2)} m). That lifts the baseline for tides and storm surge; local subsidence and defences are not resolved.`, level: lv,
            });
          }
          prev.coastal = lv;
        }
      }
      for (const k of fallbackPillars) {
        const score = k === 'water' ? (pp.water?.score ?? null) : pp[k]?.score;
        if (score === null || score === undefined) continue;
        const lv = hazardLevel(score);
        if (y === 2025) {
          if (LEVEL_ORDER[lv] >= LEVEL_ORDER.High) { pushFallback(k, y, score, lv, true, pp); addedFallback[k]++; }
          prev[k] = lv;
        } else if (lv !== prev[k]) {
          if (LEVEL_ORDER[lv] > LEVEL_ORDER[prev[k]] && lv !== 'Low' && addedFallback[k] < 2) {
            pushFallback(k, y, score, lv, false, pp);
            addedFallback[k]++;
          }
          prev[k] = lv;
        }
      }
    }
  }

  // 4. Extreme Weather Index level transitions
  const addExtremeChapter = (rec, already) => {
    const res = rec.res;
    const lv = res.level;
    const score = res.index;
    const titles = {
      Moderate: already ? 'Extreme weather is already on the radar' : 'Extreme weather starts to register',
      High: already ? 'Extreme weather is already a High-severity issue' : 'Extreme weather becomes a High-severity issue',
      Severe: already ? 'Extreme weather is already a Severe issue' : 'Extreme weather becomes a Severe issue',
      Extreme: already ? 'Extreme weather is already Extreme' : 'Extreme weather becomes Extreme',
    };
    const comps = [...res.components].filter((c) => c.active).sort((a, b) => b.score - a.score);
    const top = comps.slice(0, 3).map((c) => `${c.title.toLowerCase()} ${Math.round(c.score)}/100`).join(' · ');
    const amoc = comps.find((c) => c.key === 'amoc');
    const extra = amoc ? ` AMOC collapse watch active (${Math.round(amoc.score)}/100 — a low-likelihood, high-impact watch score, not a probability).` : '';
    chapters.push({
      id: `story-extreme-${rec.year}-${lv}`, kind: 'level', pillar: 'extreme', year: rec.year, already, tailOnly: false,
      title: titles[lv] || `Extreme weather becomes ${lv}`, metricLine: `Extreme Weather Index ${Math.round(score)}/100 (${lv})`,
      detail: `By ${rec.year}, the Extreme Weather Index is ${Math.round(score)}/100 (${lv}). Leading active components: ${top}.${extra}`, level: lv,
    });
  };
  let prevE = eSeries[0].res.level;
  if (LEVEL_ORDER[prevE] >= 1) addExtremeChapter(eSeries[0], true);
  for (let i = 1; i < eSeries.length; i++) {
    const lv = eSeries[i].res.level;
    if (lv !== prevE) {
      if (LEVEL_ORDER[lv] > LEVEL_ORDER[prevE] && LEVEL_ORDER[lv] >= 1) addExtremeChapter(eSeries[i], false);
      prevE = lv;
    }
  }

  // 5. Migration horizon (Groundswell ends at 2050)
  const mig50 = lookupMigration({ lat: geo.lat, lon: geo.lon, iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: 2050, scenario: sc });
  const cb50 = lookupCrossBorder({ iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: 2050, scenario: sc });
  const mParts = [];
  if (mig50.covered) {
    mParts.push(`Groundswell projects about ${fmtM(mig50.country.migrants)} internal climate migrants across ${mig50.iso3} by 2050 (${mig50.country.sharePct.toFixed(1)}% of projected population; range ${fmtM(mig50.country.min)}–${fmtM(mig50.country.max)}).`);
    if (mig50.local?.found) {
      mParts.push(`At this 1/8° cell: ${mig50.local.label.toLowerCase()} (${signed(mig50.local.net, 0)} people, ${mig50.local.relPct >= 0 ? '+' : ''}${mig50.local.relPct}% vs. a no-climate world).`);
    }
  } else {
    mParts.push(`${geo.country || 'This country'} is outside Groundswell's 112-country internal-migration model — no local internal-migration number is invented. That is a blind spot, not a clean bill of health.`);
  }
  if (cb50.available) {
    if (cb50.inbound?.found) {
      mParts.push(`Inbound corridor-weighted ceiling via existing 2024 diaspora ties: about ${fmtM(cb50.inbound.migrants)} people${cb50.inbound.shareOfPopulationPct !== null ? ` (≈${cb50.inbound.shareOfPopulationPct.toFixed(1)}% of the 2024 population)` : ''}${cb50.inbound.topOrigins?.length ? `, mainly from ${cb50.inbound.topOrigins.slice(0, 3).map((o) => o.name).join(', ')}` : ''} — an upper bound, not a forecast.`);
    }
    if (cb50.outbound?.found && cb50.outbound.corridors?.length) {
      mParts.push(`Existing diaspora corridors point to ${cb50.outbound.corridors.slice(0, 3).map((c) => `${c.name} (${c.sharePct.toFixed(0)}% of emigrants)`).join(', ')}.`);
    }
  }
  if (mig50 || cb50.available) {
    chapters.push({
      id: 'story-migration-2050', kind: 'horizon', pillar: 'migration', year: 2050, already: false, tailOnly: false,
      title: 'By 2050: the migration horizon', metricLine: 'Groundswell internal migration + UN DESA 2024 corridor ceiling',
      detail: `${mParts.join(' ')} Groundswell's horizon ends in 2050.`, level: 'Horizon',
    });
  }

  // Sort chronologically; start first; same-year order by pillar.
  const pillarOrder = { start: 0, heat: 1, water: 2, dry: 3, wet: 4, coastal: 5, extreme: 6, migration: 7 };
  chapters.sort((a, b) => {
    if (a.kind === 'start') return -1;
    if (b.kind === 'start') return 1;
    return a.year - b.year || (pillarOrder[a.pillar] ?? 9) - (pillarOrder[b.pillar] ?? 9) || (a.tailOnly ? 1 : 0) - (b.tailOnly ? 1 : 0);
  });

  const journeyChapters = chapters.filter((c) => c.kind !== 'start' && c.pillar !== 'migration');
  const nowChapters = journeyChapters.filter((c) => c.already);
  const futureChapters = journeyChapters.filter((c) => !c.already);
  const lowerFirst = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);
  let summary = `${place} starts at ${Math.round(baseP.overall)}/100 on direct local physical hazard (${baseTier.short.toLowerCase()}, local only) in 2025`;
  if (nowChapters.length) {
    summary += ` — already at issue level: ${nowChapters.slice(0, 3).map((c) => c.title.replace(/ is already /, ' — ')).join('; ')}`;
  }
  summary += '.';
  if (futureChapters.length) {
    const journeyTitle = (t) => lowerFirst(t.replace(/^Hot-tail only:\s*/, 'Hot-tail: ').replace(/^Hot-tail: (.)/, (m, ch) => `Hot-tail: ${ch.toLowerCase()}`));
    const j = futureChapters.slice(0, 4).map((c) => `${c.year} — ${journeyTitle(c.title)}`).join('; ');
    summary += ` Under ${meta.scenarioCode}, the next chapters are ${j}${futureChapters.length > 4 ? `; plus ${futureChapters.length - 4} more below` : ''}.`;
  } else {
    summary += ` Under ${meta.scenarioCode}, no further tracked hazard thresholds or severity transitions are crossed by 2100.`;
  }
  if (chapters.some((c) => c.pillar === 'migration')) summary += ' The 2050 migration horizon is included.';

  const result = {
    place,
    scenario: sc,
    scenarioCode: meta.scenarioCode,
    scenarioName: meta.scenarioName,
    year: ySel,
    startScore: round1(baseP.overall),
    startTier: baseTier,
    chapters,
    summary,
  };
  let cacheMap = progressionCache.get(bundle);
  if (!cacheMap) { cacheMap = new Map(); progressionCache.set(bundle, cacheMap); }
  cacheMap.set(cacheKey, result);
  return result;
}

const HISTORY_METRICS = [
  { key: 'hd30', label: 'Days ≥30°C', unit: 'days/yr', decimals: 0, obs: 'days30', proj: 'hd30' },
  { key: 'hd33', label: 'Days ≥33°C', unit: 'days/yr', decimals: 0, obs: 'days33', proj: null },
  { key: 'hd35', label: 'Days ≥35°C', unit: 'days/yr', decimals: 1, obs: 'days35', proj: 'hd35' },
  { key: 'hd40', label: 'Days ≥40°C', unit: 'days/yr', decimals: 1, obs: 'days40', proj: 'hd40' },
  { key: 'feel35', label: 'Days feeling ≥35°C', unit: 'days/yr', decimals: 0, obs: 'feel35', proj: 'hi35', methodNote: 'Observed daily max apparent temperature; projection is NOAA heat index from daily max + humidity — similar intent, not identical method.' },
  { key: 'feel39', label: 'Days feeling ≥39°C', unit: 'days/yr', decimals: 0, obs: 'feel39', proj: 'hi39', methodNote: 'Observed daily max apparent temperature; projection is NOAA heat index from daily max + humidity — similar intent, not identical method.' },
  { key: 'tr', label: 'Tropical nights ≥20°C', unit: 'nights/yr', decimals: 0, obs: 'tr', proj: 'tr' },
  { key: 'max', label: 'Hottest day', unit: '°C', decimals: 1, obs: 'max', proj: null },
  { key: 'tas', label: 'Annual mean temperature', unit: '°C', decimals: 1, obs: 'tas', proj: 'tas' },
  { key: 'pr', label: 'Annual rainfall', unit: 'mm/yr', decimals: 0, obs: 'pr', proj: 'pr' },
  { key: 'rx5day', label: 'Heaviest 5-day rain', unit: 'mm', decimals: 0, obs: 'rx5day', proj: 'rx5day' },
  { key: 'rx1day', label: 'Heaviest 1-day rain', unit: 'mm', decimals: 0, obs: 'rx1day', proj: 'rx1day' },
  { key: 'cdd', label: 'Longest dry spell (<1 mm)', unit: 'days', decimals: 0, obs: 'cdd', proj: 'cdd' },
];

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null;
  return Number(v);
}
function roundOrNull(v, digits = 1) {
  const n = finiteOrNull(v);
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round((n + Number.EPSILON) * f) / f;
}
function observedMetricMap(row) {
  const out = {};
  for (const m of HISTORY_METRICS) out[m.key] = roundOrNull(row?.[m.obs], m.decimals);
  return out;
}
function projectionMetricMap(pp) {
  const h = pp?.heat?.raw || {}, w = pp?.wet?.raw || {}, d = pp?.dry?.raw || {};
  return {
    hd30: roundOrNull(h.hd30, 0), hd33: null, hd35: roundOrNull(h.hd35, 1), hd40: roundOrNull(h.hd40, 1),
    feel35: roundOrNull(h.hi35, 0), feel39: roundOrNull(h.hi39, 0), tr: roundOrNull(h.tr, 0),
    max: null, tas: roundOrNull(h.tas, 1),
    pr: roundOrNull(d.pr, 0), rx5day: roundOrNull(w.rx5day, 0), rx1day: roundOrNull(w.rx1day, 0), cdd: roundOrNull(d.cdd, 0),
  };
}
function projectionRangeMap(pp) {
  const hr = pp?.heat?.range || {}, wr = pp?.wet?.range || {}, dr = pp?.dry?.range || {};
  return {
    hd30: hr.hd30 || null, hd35: hr.hd35 || null, hd40: hr.hd40 || null,
    feel35: hr.hi35 || null, feel39: hr.hi39 || null,
    rx5day: wr.rx5day || null, rx1day: wr.rx1day || null, cdd: dr.cdd || null,
  };
}
function diffMetric(a, b, digits = 1) {
  const x = finiteOrNull(a), y = finiteOrNull(b);
  if (x === null || y === null) return null;
  return roundOrNull(x - y, digits);
}
function meanMetric(rows, getter) {
  const vals = rows.map(getter).map(finiteOrNull).filter((v) => v !== null);
  if (!vals.length) return null;
  return roundOrNull(vals.reduce((a, b) => a + b, 0) / vals.length, 1);
}

function buildObservedHistory(bundle, scenario, y, projectionP, selectedObsRow) {
  const obs = bundle.observed;
  if (!obs?.ok) return null;
  const endYear = historyEndYear();
  const allYears = (obs.years || [])
    .filter((r) => r.year >= HISTORY_START && r.year <= endYear)
    .sort((a, b) => a.year - b.year);
  if (!allYears.length) return null;
  const histMode = isObservedYear(y);
  const latest = allYears[allYears.length - 1];
  const completeObs = allYears.filter((r) => !r.ytd && r.days >= 330);
  const forecastCache = new Map();
  const forecastAt = (yy) => {
    if (yy === y && projectionP) return projectionP;
    if (!forecastCache.has(yy)) forecastCache.set(yy, computePillars(bundle, scenario, yy, { withUncertainty: true }));
    return forecastCache.get(yy);
  };
  const compareRow = histMode
    ? (selectedObsRow || allYears.find((r) => r.year === y) || latest)
    : (latest && latest.days >= 200 ? latest : (completeObs[completeObs.length - 1] || latest));
  const fSelected = projectionP;
  const fSameCompare = forecastAt(compareRow.year);
  const f2050 = forecastAt(2050);
  const f2100 = forecastAt(2100);
  const selectedObserved = observedMetricMap(compareRow);
  const forecastSelected = projectionMetricMap(fSelected);
  const forecastSameYearSelected = projectionMetricMap(fSameCompare);
  const forecast2050 = projectionMetricMap(f2050);
  const forecast2100 = projectionMetricMap(f2100);
  const rangeSelected = projectionRangeMap(fSelected);
  const range2050 = projectionRangeMap(f2050);

  const rows = HISTORY_METRICS.map((m) => {
    const observed = selectedObserved[m.key] ?? null;
    const forecastSelectedVal = m.proj ? (forecastSelected[m.key] ?? null) : null;
    const forecastSameYear = m.proj ? (forecastSameYearSelected[m.key] ?? null) : null;
    const forecast2050Val = m.proj ? (forecast2050[m.key] ?? null) : null;
    const forecast2100Val = m.proj ? (forecast2100[m.key] ?? null) : null;
    const diffSameYear = diffMetric(observed, forecastSameYear, m.decimals);
    const diffSelected = diffMetric(observed, forecastSelectedVal, m.decimals);
    const diff2050 = diffMetric(observed, forecast2050Val, m.decimals);
    const diff2100 = diffMetric(observed, forecast2100Val, m.decimals);
    return {
      key: m.key, label: m.label, unit: m.unit, decimals: m.decimals,
      methodNote: m.methodNote || null,
      observed, observedYear: compareRow.year ?? null, observedYtd: Boolean(compareRow.ytd),
      forecastSameYear, forecastSelected: forecastSelectedVal, forecast2050: forecast2050Val, forecast2100: forecast2100Val,
      forecastSelectedP10: roundOrNull(rangeSelected[m.key]?.[0], 1),
      forecastSelectedP90: roundOrNull(rangeSelected[m.key]?.[1], 1),
      forecast2050P10: roundOrNull(range2050[m.key]?.[0], 1),
      forecast2050P90: roundOrNull(range2050[m.key]?.[1], 1),
      diffSameYear, diffSelected, diff2050, diff2100,
      exceedsSameYear: observed !== null && forecastSameYear !== null && observed > forecastSameYear + 0.001,
      exceedsSelected: observed !== null && forecastSelectedVal !== null && observed > forecastSelectedVal + 0.001,
      exceeds2050: observed !== null && forecast2050Val !== null && observed > forecast2050Val + 0.001,
    };
  });

  const annual = allYears.map((row) => {
    const fSame = forecastAt(row.year);
    const observed = observedMetricMap(row);
    const forecastSameYear = projectionMetricMap(fSame);
    const deviationsSameYear = {};
    const deviations2050 = {};
    const exceedsSameYear = [];
    const exceeds2050 = [];
    for (const m of HISTORY_METRICS) {
      if (!m.proj) continue;
      const o = observed[m.key], s = forecastSameYear[m.key], p50 = forecast2050[m.key];
      deviationsSameYear[m.key] = diffMetric(o, s, m.decimals);
      deviations2050[m.key] = diffMetric(o, p50, m.decimals);
      if (o !== null && s !== null && o > s + 0.001) exceedsSameYear.push(m.key);
      if (o !== null && p50 !== null && o > p50 + 0.001) exceeds2050.push(m.key);
    }
    return {
      year: row.year, ytd: Boolean(row.ytd), lastDate: row.lastDate || null,
      days: row.days || 0, complete: Boolean(row.complete ?? (!row.ytd && row.days >= 330)),
      observed, forecastSameYear, forecast2050, deviationsSameYear, deviations2050,
      exceedsSameYear, exceeds2050,
      max: roundOrNull(row.max, 1),
    };
  });

  // Averages over complete observed years (normally 2020–2025; the current year is partial/ytd).
  const avgBase = completeObs.length ? completeObs : allYears.filter((r) => r.days >= 330);
  const avgObserved = {};
  const avgForecastSame = {};
  for (const m of HISTORY_METRICS) {
    avgObserved[m.key] = meanMetric(avgBase, (r) => r[m.obs]);
    avgForecastSame[m.key] = m.proj ? meanMetric(avgBase, (r) => projectionMetricMap(forecastAt(r.year))[m.key]) : null;
  }
  const avgPeriod = avgBase.length
    ? (avgBase.length === 1 ? String(avgBase[0].year) : `${avgBase[0].year}–${avgBase[avgBase.length - 1].year}`)
    : null;
  const deviations = [];
  for (const m of HISTORY_METRICS) {
    if (!m.proj) continue;
    const obsAvg = avgObserved[m.key], sameAvg = avgForecastSame[m.key], p50 = forecast2050[m.key];
    if (obsAvg === null || sameAvg === null) continue;
    const yearsAboveSame = avgBase.filter((r) => {
      const o = finiteOrNull(r[m.obs]), s = finiteOrNull(projectionMetricMap(forecastAt(r.year))[m.key]);
      return o !== null && s !== null && o > s + 0.001;
    }).map((r) => r.year);
    const yearsAbove2050 = avgBase.filter((r) => {
      const o = finiteOrNull(r[m.obs]), p = finiteOrNull(p50);
      return o !== null && p !== null && o > p + 0.001;
    }).map((r) => r.year);
    deviations.push({
      key: m.key, label: m.label, unit: m.unit, decimals: m.decimals,
      observedAvg: roundOrNull(obsAvg, m.decimals + 1),
      forecastSameAvg: roundOrNull(sameAvg, m.decimals + 1),
      diffSame: diffMetric(obsAvg, sameAvg, m.decimals + 1),
      forecast2050: p50,
      diff2050: diffMetric(obsAvg, p50, m.decimals + 1),
      yearsAboveSame, yearsAbove2050, completeYears: avgBase.map((r) => r.year),
    });
  }

  const hd35Dev = deviations.find((d) => d.key === 'hd35') || deviations.find((d) => d.key === 'hd30') || null;
  let headline = null;
  if (hd35Dev && avgPeriod) {
    const sign = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v}`);
    const d = hd35Dev;
    const aboveTxt = d.yearsAbove2050.length
      ? ` Observed was already above the 2050 median in ${d.yearsAbove2050.length} of ${avgBase.length} complete years (${d.yearsAbove2050.join(', ')}).`
      : '';
    headline = `${avgPeriod} observed average: ${fmtNum(d.observedAvg, 1)} ${d.label.replace('Days ', 'days ')} per year, versus ${fmtNum(d.forecastSameAvg, 1)} in same-year ${SCENARIO_META[scenario].code} forecasts (${alphaDelta(d.diffSame, 1)}) and ${fmtNum(d.forecast2050, 1)} in the 2050 forecast (${alphaDelta(d.diff2050, 1)}).${aboveTxt}`;
  }

  const h35Row = rows.find((r) => r.key === 'hd35');
  let alert = null;
  let alertLevel = 'ok';
  const maxOrNull = (v) => (v === null || v === undefined ? '—' : fmtNum(v, 0));
  if (histMode && h35Row?.observed !== null && h35Row?.forecastSameYear !== null) {
    const o = h35Row.observed, fS = h35Row.forecastSameYear, f50 = h35Row.forecast2050;
    const aboveS = h35Row.exceedsSameYear;
    const above50 = h35Row.exceeds2050;
    alertLevel = aboveS || above50 ? 'warn' : 'ok';
    const when = `${compareRow.year}${compareRow.ytd ? ` to ${compareRow.lastDate}` : ''}`;
    alert = `${when} observed ${countWord(o, 'day')} ≥35°C — ${cmpWord(o, fS)} the ${SCENARIO_META[scenario].code} same-year forecast (${maxOrNull(fS)}; ${alphaDelta(h35Row.diffSameYear, 0)}) and ${cmpWord(o, f50)} the 2050 forecast (${maxOrNull(f50)}; ${alphaDelta(h35Row.diff2050, 0)}). One year is weather; the 2020–2026 table shows the pattern.`;
  } else {
    const d = hd35Dev;
    if (d) {
      const compareObs = finiteOrNull(compareRow.days35);
      const compareSel = finiteOrNull(forecastSelected.hd35);
      alertLevel = (compareObs !== null && compareSel !== null && compareObs > compareSel + 0.001) || (d.diffSame !== null && d.diffSame > 0.05) ? 'warn' : 'ok';
      alert = `${avgPeriod || 'Observed'} average ${fmtNum(d.observedAvg, 1)} days ≥35°C/yr vs ${fmtNum(d.forecastSameAvg, 1)} in same-year ${SCENARIO_META[scenario].code} forecasts (${alphaDelta(d.diffSame, 1)}) and ${fmtNum(d.forecast2050, 1)} forecast for 2050 (${alphaDelta(d.diff2050, 1)}). Latest observed ${compareRow.year}${compareRow.ytd ? ` to ${compareRow.lastDate}` : ''}: ${compareObs === null ? '—' : countWord(compareObs, 'day')} ≥35°C vs ${maxOrNull(compareSel)} projected for ${y}.`;
    } else if (compareRow) {
      alert = `Observed ${compareRow.year}${compareRow.ytd ? ` to ${compareRow.lastDate}` : ''}: ${fmtNum(compareRow.days35, 0)} days ≥35°C; ${SCENARIO_META[scenario].code} projection for ${y}: ${maxOrNull(forecastSelected.hd35)} days. Single years are weather, not climate.`;
    }
  }

  return {
    available: true,
    schemaVersion: Number(obs.schemaVersion) || 1,
    startYear: HISTORY_START,
    endYear,
    selectedYear: y,
    mode: histMode ? 'observed' : 'projection',
    observedYear: compareRow.year ?? null,
    observedYtd: Boolean(compareRow.ytd),
    observedLastDate: compareRow.lastDate || null,
    forecastYear: y,
    scenario: scenario, scenarioCode: SCENARIO_META[scenario].code,
    forecastSelected,
    forecast2050,
    forecast2100,
    rows,
    annual,
    averages: {
      period: avgPeriod,
      years: avgBase.length,
      yearsList: avgBase.map((r) => r.year),
      observed: avgObserved,
      forecastSameYears: avgForecastSame,
    },
    deviations,
    headline,
    alert,
    alertLevel,
    why: [
      'CMIP6 projections are 20-year multi-model medians, not forecasts for a single summer; the 2020–2026 "same-year forecast" interpolates between the 1995–2014 baseline and the 2020–2039 window.',
      'Observed years are actual reanalysis weather (ERA5 / best-match, ~9–25 km), not a city-centre thermometer; urban heat islands, valleys, foehn winds and local elevation can make a place hotter than its grid cell.',
      'Core medians (including threshold heat days ≥30/35/40°C, tropical nights, rain extremes, dry spells and local-relative extremes) use a native 0.25° (~25 km) bilinear sample; model p10–p90 ranges and map rasters still use 0.5°. Even 25 km grid cells smooth coastlines, mountains and cities, and the median hides hotter model years — compare with the p90 hot-tail range and the weather-swing block.',
      'Observed feels-like days use daily maximum apparent temperature (humidity, wind and radiation); projections use a NOAA heat index from daily maximum and humidity — similar intent, different method.',
      'Observed rain-extreme scores compare reanalysis extremes with the CMIP6 1995–2014 baseline; the baseline is a model climatology, so that ratio is indicative rather than like-for-like.',
      'The current year is observed to its last available date and is not annualised; the 2020–2025 average uses complete years only.',
      'SPEI-12 drying, basin water stress and coastal exposure are not single-year observed series in this workflow; they are excluded from the observed-history score, never counted as zero.',
    ],
    note: `Observed 2020–${endYear} from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, ~9–25 km grid), fetched ${obs.fetchedAt || 'at query time'}; forecast columns are the ${SCENARIO_META[scenario].code} CMIP6 multi-model median for the selected pathway, not observations. Single observed years are weather; use the multi-year pattern and model range, not one number.`,
  };
}

function buildObserved(bundle, p, meta, { projectionP = null, history = null, selectedObsRow = null } = {}) {
  const obs = bundle.observed;
  if (!obs?.ok) {
    return {
      ok: false,
      source: obs?.source || 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: obs?.url || 'https://open-meteo.com/en/docs/historical-weather-api',
      error: obs?.error || 'not available',
      note: 'Observed 2020–2026 history unavailable for this point — projection context is shown without a reality check.',
    };
  }
  const allYears = (obs.years || []);
  const latest = obs.latest || allYears[allYears.length - 1];
  const completeYears = allYears.filter((r) => !r.ytd && r.days >= 330);
  const forecastP = projectionP || p;
  const histMode = meta.dataMode === 'observed' && selectedObsRow;
  const compare = histMode
    ? selectedObsRow
    : (latest && latest.days >= 200 ? latest : completeYears[completeYears.length - 1] || latest);
  const med = (v) => forecastP.heat.raw?.[v] ?? null;
  const p90 = (v) => forecastP.heat.range?.[v]?.[1] ?? null;
  const rows = [
    { key: 'hd30', label: 'Days ≥30°C', observed: compare?.days30 ?? null, projectedMedian: med('hd30'), projectedHotTail: p90('hd30') },
    { key: 'hd33', label: 'Days ≥33°C', observed: compare?.days33 ?? null, projectedMedian: null, projectedHotTail: null, observedOnly: true },
    { key: 'hd35', label: 'Days ≥35°C', observed: compare?.days35 ?? null, projectedMedian: med('hd35'), projectedHotTail: p90('hd35') },
    { key: 'hd40', label: 'Days ≥40°C', observed: compare?.days40 ?? null, projectedMedian: med('hd40'), projectedHotTail: p90('hd40') },
  ].map((r) => ({
    ...r,
    projectedMedian: r.projectedMedian === null || r.projectedMedian === undefined ? null : round1(r.projectedMedian),
    projectedHotTail: r.projectedHotTail === null || r.projectedHotTail === undefined ? null : round1(r.projectedHotTail),
  }));
  const exceeds = rows.filter((r) => r.projectedMedian !== null && r.observed !== null && r.observed > r.projectedMedian + 0.001);
  let alert = history?.alert || null;
  let alertLevel = history?.alertLevel || 'ok';
  if (!alert) {
    const when = compare ? `${compare.year}${compare.ytd ? ` (to ${compare.lastDate})` : ''}` : 'recent years';
    if (exceeds.length) {
      alertLevel = 'warn';
      const h35 = exceeds.find((r) => r.key === 'hd35') || exceeds.find((r) => r.key === 'hd40') || exceeds[0];
      const verb = compare?.ytd ? 'has already recorded' : 'recorded';
      const against = h35.projectedMedian !== null ? ` — above the ${meta.year} ${meta.scenarioCode} median projection of ${fmtNum(h35.projectedMedian, 0)}` : '';
      alert = `${compare?.year ?? 'Recent years'} ${verb} ${h35.observed} ${h35.label.replace('Days ', 'days ')}${against}. The median is not a ceiling.`;
    } else if (compare) {
      const h35 = rows.find((r) => r.key === 'hd35');
      const top = rows.find((r) => r.key === 'hd30');
      alert = `Observed heat (${when}) is within the ${meta.year} median path — but the median is not a ceiling: the 90th-percentile model path reaches ${fmtNum(h35.projectedHotTail, 0)} days ≥35°C${top.projectedHotTail !== null ? ` and ${fmtNum(top.projectedHotTail, 0)} days ≥30°C` : ''}.`;
    }
  }
  return {
    ok: true,
    schemaVersion: Number(obs.schemaVersion) || 1,
    source: obs.source,
    url: obs.url,
    fetchedAt: obs.fetchedAt,
    startDate: obs.startDate || null,
    endDate: obs.endDate || null,
    gridNote: obs.gridNote,
    methodNote: obs.methodNote || null,
    years: allYears,
    latest: compare || latest,
    compareYear: compare?.year ?? null,
    compareYtd: Boolean(compare?.ytd),
    compareLastDate: compare?.lastDate ?? null,
    recentAvg: obs.recentAvg || null,
    rows,
    exceedsKeys: exceeds.map((r) => r.key),
    alert,
    alertLevel,
    projected: {
      year: meta.year, scenarioCode: SCENARIO_META[meta.scenario]?.code || meta.scenarioCode,
      hd30: med('hd30'), hd30P90: p90('hd30'),
      hd35: med('hd35'), hd35P90: p90('hd35'),
      hd40: med('hd40'), hd40P90: p90('hd40'),
    },
    history,
    why: history?.why || [
      'Projection numbers are 20-year multi-model medians, not a forecast for one summer.',
      'Even the 0.25° heat-day grid (~25 km; bilinear point sample) still smooths city heat islands, valleys and foehn winds, so local thermometers can run hotter.',
      'The median hides the hotter half of model spread — look at the 90th-percentile (p90) hot tail.',
      'A 35°C cut-off misses many uncomfortably hot days; we also show ≥30°C and observed ≥33°C.',
    ],
    note: history?.note || 'Observed counts are from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, 2020–present, ~9–25 km grid), not a city-centre weather station. A single year is weather, not climate; compare it with the 20-year projection and the model range.',
  };
}

function buildSwings(bundle, scenario, year, projectionP, localRelative) {
  const y = year;
  const obs = bundle.observed;
  const allYears = obs?.ok
    ? (obs.years || []).filter((r) => r.year >= HISTORY_START).sort((a, b) => a.year - b.year)
    : [];
  const complete = allYears.filter((r) => !r.ytd && r.days >= 330);
  const obsStats = (field, digits = 0) => {
    const vals = complete.map((r) => finiteOrNull(r[field])).filter((v) => v !== null);
    if (!vals.length) return null;
    const mn = Math.min(...vals), mx = Math.max(...vals);
    return {
      min: roundOrNull(mn, digits), max: roundOrNull(mx, digits),
      swing: roundOrNull(mx - mn, digits),
      mean: roundOrNull(vals.reduce((a, b) => a + b, 0) / vals.length, digits),
      years: complete.length,
    };
  };
  const latestObs = allYears.length ? allYears[allYears.length - 1] : null;
  const latestComplete = complete.length ? complete[complete.length - 1] : null;
  const obsPeriod = complete.length
    ? (complete.length === 1 ? String(complete[0].year) : `${complete[0].year}–${complete[complete.length - 1].year}`)
    : null;
  const hottestObs = complete.map((r) => finiteOrNull(r.max)).filter((v) => v !== null);
  const observed = obs?.ok && complete.length ? {
    period: obsPeriod,
    years: complete.length,
    hotDays35: obsStats('days35', 0),
    hotDays40: obsStats('days40', 0),
    feel35: obsStats('feel35', 0),
    tropicalNights: obsStats('tr', 0),
    annualRain: obsStats('pr', 0),
    heaviest5DayRain: obsStats('rx5day', 0),
    heaviest1DayRain: obsStats('rx1day', 0),
    drySpellDays: obsStats('cdd', 0),
    hottestDay: hottestObs.length ? roundOrNull(Math.max(...hottestObs), 1) : null,
    latest: latestObs ? {
      year: latestObs.year, ytd: Boolean(latestObs.ytd), lastDate: latestObs.lastDate || null,
      hotRun35: finiteOrNull(latestObs.hotRun35),
      hotRun30: finiteOrNull(latestObs.hotRun30),
      heavyRain20: finiteOrNull(latestObs.heavyRain20),
      heavyRain10: finiteOrNull(latestObs.heavyRain10),
      cwd: finiteOrNull(latestObs.cwd),
      swingDays5: finiteOrNull(latestObs.swingDays5),
      swingDays7: finiteOrNull(latestObs.swingDays7),
      meanAbsSwing: finiteOrNull(latestObs.meanAbsSwing),
    } : null,
    latestComplete: latestComplete ? {
      year: latestComplete.year,
      hotRun35: finiteOrNull(latestComplete.hotRun35),
      heavyRain20: finiteOrNull(latestComplete.heavyRain20),
      swingDays5: finiteOrNull(latestComplete.swingDays5),
      meanAbsSwing: finiteOrNull(latestComplete.meanAbsSwing),
    } : null,
  } : null;

  const h = projectionP?.heat?.raw || {};
  const d = projectionP?.dry?.raw || {};
  const w = projectionP?.wet?.raw || {};
  const hr = projectionP?.heat?.range || {};
  const dr = projectionP?.dry?.range || {};
  const wr = projectionP?.wet?.range || {};
  const med = (v) => finiteOrNull(climateValue(bundle, v, 'median', scenario, y));
  const base = (v) => finiteOrNull(climateBase(bundle, v, 'median')) ?? finiteOrNull(bundle.climate?.[v]?.median?.[Object.keys(bundle.climate?.[v]?.median || {})[0]]?.base);
  const lr = localRelative?.variables || {};
  const lrv = (k) => finiteOrNull(lr[k]?.value);
  const lrb = (k) => finiteOrNull(lr[k]?.baseline);
  const twenty = med('r20mm');
  const twentyBase = base('r20mm');
  const cwd = med('cwd');
  const cwdBase = base('cwd');
  const txx = med('txx');
  const txxBase = base('txx');
  const rangePair = (r) => (Array.isArray(r) && r.length === 2 && r.every((v) => v !== null && v !== undefined) ? r.map((v) => roundOrNull(v, 1)) : null);
  const projected = {
    hottestDay: txx === null ? null : { value: roundOrNull(txx, 1), base: roundOrNull(txxBase, 1), delta: txxBase === null ? null : roundOrNull(txx - txxBase, 1) },
    warmSpellDays: lrv('wsdi') === null ? null : { value: roundOrNull(lrv('wsdi'), 1), base: roundOrNull(lrb('wsdi'), 1), delta: lrb('wsdi') === null ? null : roundOrNull(lrv('wsdi') - lrb('wsdi'), 1) },
    localExtremeHeatDays: lrv('tx95p') === null ? null : { value: roundOrNull(lrv('tx95p'), 1), base: roundOrNull(lrb('tx95p'), 1), ratio: lrb('tx95p') > 0 ? roundOrNull(lrv('tx95p') / lrb('tx95p'), 1) : null },
    tropicalNights: h.tr === undefined ? null : { value: roundOrNull(h.tr, 0), base: roundOrNull(h.baseTr, 0) },
    drySpellDays: { value: roundOrNull(d.cdd, 0), base: roundOrNull(d.baseCdd, 0), range: rangePair(dr.cdd) },
    heaviest5DayRain: { value: roundOrNull(w.rx5day, 0), base: roundOrNull(w.baseRx5, 0), range: rangePair(wr.rx5day) },
    heaviest1DayRain: { value: roundOrNull(w.rx1day, 0), base: roundOrNull(w.baseRx1, 0), range: rangePair(wr.rx1day) },
    heavyRainDays20mm: twenty === null ? null : { value: roundOrNull(twenty, 1), base: roundOrNull(twentyBase, 1) },
    wetSpellDays: cwd === null ? null : { value: roundOrNull(cwd, 1), base: roundOrNull(cwdBase, 1) },
    extremeRainAmount: lrv('r95p') === null ? null : { value: roundOrNull(lrv('r95p'), 0), base: roundOrNull(lrb('r95p'), 0), ratio: lrb('r95p') > 0 ? roundOrNull(lrv('r95p') / lrb('r95p'), 2) : null },
    hotTail: {
      hd35P90: roundOrNull(hr.hd35?.[1], 1),
      hd40P90: roundOrNull(hr.hd40?.[1], 1),
      rx5dayP90: roundOrNull(wr.rx5day?.[1], 0),
      cddP90: roundOrNull(dr.cdd?.[1], 0),
    },
  };
  const parts = [];
  if (projected.warmSpellDays?.value !== null) parts.push(`${fmtNum(projected.warmSpellDays.value, 1)} warm-spell days/yr (WSDI) vs ${fmtNum(projected.warmSpellDays.base, 1)} baseline`);
  if (projected.hottestDay?.value !== null) parts.push(`hottest day ${fmtNum(projected.hottestDay.value, 1)}°C (baseline ${fmtNum(projected.hottestDay.base, 1)}°C)`);
  if (projected.drySpellDays?.value !== null) parts.push(`longest dry spell ${fmtNum(projected.drySpellDays.value, 0)} days (p90 ${fmtNum(projected.drySpellDays.range?.[1] ?? projected.drySpellDays.value, 0)})`);
  if (projected.heaviest5DayRain?.value !== null) parts.push(`heaviest 5-day rain ${fmtNum(projected.heaviest5DayRain.value, 0)} mm (p90 ${fmtNum(projected.heaviest5DayRain.range?.[1] ?? projected.heaviest5DayRain.value, 0)})`);
  if (projected.extremeRainAmount?.ratio !== null) parts.push(`local extreme-rain amount ${fmtNum(projected.extremeRainAmount.ratio, 2)}× baseline`);
  let headline = parts.length ? `Weather swings & extremes by ${y}: ${parts.join('; ')}.` : `Weather-swing data unavailable at this grid cell.`;
  if (observed?.hotDays35 && observed?.annualRain) {
    headline += ` Observed ${observed.period} swung ${fmtNum(observed.hotDays35.min, 0)}–${fmtNum(observed.hotDays35.max, 0)} days ≥35°C/yr and ${fmtNum(observed.annualRain.min, 0)}–${fmtNum(observed.annualRain.max, 0)} mm rain/yr.`;
  }
  return {
    year: y, scenario,
    observed,
    projected,
    headline,
    note: 'Weather swings combine local-relative warm-spell/extreme-heat/extreme-rain indicators with hot-day, dry-spell, heavy-rain and wet-spell extremes. Values are 20-year multi-model medians except observed ranges (complete 2020–2025 years) and p90 model tails; an individual year can swing much further.',
  };
}

export function synthesizeReport(bundle, { year, scenario, name, workflow = [] }) {
  const y = Math.max(HISTORY_START, Math.min(2100, Math.round(Number(year) || 2050)));
  const sc = SCENARIO_ORDER.includes(scenario) ? scenario : 'ssp370';
  const sm = SCENARIO_META[sc];
  const geo = bundle.geo;
  const place = name || geo.name;
  const observedEnd = historyEndYear();
  const histWindow = y >= HISTORY_START && y <= observedEnd;
  const projectionP = computePillars(bundle, sc, y, { withUncertainty: true });
  const obsAll = (bundle.observed?.years || []).filter((r) => r.year >= HISTORY_START && r.year <= observedEnd);
  const selectedObsRow = histWindow && bundle.observed?.ok ? (obsAll.find((r) => r.year === y) || null) : null;
  const schema2 = Number(bundle.observed?.schemaVersion) >= OBSERVED_SCHEMA_VERSION;
  const observedP = histWindow && selectedObsRow && schema2 ? computeObservedPillars(bundle, sc, y, selectedObsRow) : null;
  const p = observedP || projectionP;
  const dataMode = observedP ? 'observed' : histWindow ? 'observed-unavailable' : 'projection';
  const win = interpolationInfo(y);
  const meta = {
    place, country: geo.country || '', year: y, scenario: sc, scenarioName: sm.name, scenarioCode: sm.code, scenarioBlurb: sm.blurb,
    dataMode, periodType: histWindow ? 'observed' : 'projected',
    historyStartYear: HISTORY_START, historyEndYear: observedEnd, projectionStartYear: 2025,
    windowLabel: dataMode === 'observed' ? 'observed annual record' : histWindow ? 'observed history unavailable' : win.windowLabel,
    windowCenter: histWindow ? y : win.center,
    interpolated: histWindow ? false : win.interpolated,
    generatedAt: new Date().toISOString(), dataVersion: '2026-12',
    lat: geo.lat, lon: geo.lon, warmingC: warmingFor(sc, y),
  };
  const tier = scoreTier(p.overall);
  const observedHistory = buildObservedHistory(bundle, sc, y, projectionP, selectedObsRow);
  const observed = buildObserved(bundle, p, meta, { projectionP, history: observedHistory, selectedObsRow });
  const coastalContext = lookupCoastalContext({ lat: geo.lat, lon: geo.lon, scenario: sc, year: y, coastalApplicable: projectionP.coastal.applicable });
  const hazards = buildHazards(p, bundle, sc, y, sm.name, coastalContext, { dataMode, observedRow: selectedObsRow });
  const migration = lookupMigration({ lat: geo.lat, lon: geo.lon, iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: y, scenario: sc });
  migration.crossBorder = lookupCrossBorder({ iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: y, scenario: sc });
  const extreme = lookupExtreme({ bundle, geo, year: y, scenario: sc });
  const thresholds = buildThresholds(bundle, sc, y, projectionP);
  const systemic = buildSystemic({ bundle, meta, p: projectionP, extreme });
  const humanToll = buildHumanToll({ bundle, meta, p: projectionP, systemic });
  const cooked = buildCooked({ p, meta, systemic, humanToll });
  const axisMatrix = buildAxisMatrix({ bundle, meta, p: projectionP, hazards, extreme, migration, systemic, humanToll });
  const progression = buildProgression({ bundle, meta, p: projectionP, thresholds, extreme, migration, cooked });
  const summary = buildSummary({ meta, p, hazards, bundle, migration, observedRow: selectedObsRow });
  const timeline = buildTimeline(bundle, sc, y);
  const scenarios = buildScenarios(bundle, y, sc);
  const breakdown = buildBreakdown(p);
  const actions = buildActions({ p, hazards, summary, meta, bundle, migration, extreme, systemic, humanToll, axisMatrix });
  const population = populationAtPoint(geo.lat, geo.lon, sc, y, geo.iso3);
  const localRelative = localRelativeAtPoint(geo.lat, geo.lon, sc, y, geo.iso3, bundle.climate);
  const swings = buildSwings(bundle, sc, y, projectionP, localRelative);
  const localSeries = buildLocalSeries(bundle, sc, geo);
  const foodSecurity = foodSecurityFor(geo.iso3);
  const localCloseup = buildLocalCloseup({ bundle, p, meta, hazards, extreme, localRelative, coastalContext });
  const receipts = buildReceipts(bundle, projectionP, meta, migration, systemic, humanToll, axisMatrix, { population, localRelative, swings, foodSecurity, coastalContext, localCloseup, history: observedHistory });

  return {
    meta,
    location: {
      name: place, country: geo.country || '', officialCountry: geo.countryOfficial || geo.country || '',
      iso3: geo.iso3 || null, iso2: geo.iso2 || null, continent: geo.continent || null, subregion: geo.subregion || null,
      lat: geo.lat, lon: geo.lon, elevationM: geo.elevationM, coastDistKm: geo.coastDistKm,
      nearestPlace: geo.nearestPlace || null,
    },
    score: {
      value: p.overall, low: p.overallLow, high: p.overallHigh, tier,
      landScore: p.landScore, weights: p.weights, breakdown,
      formulaNote: (() => {
        const names = { heat: 'heat', dry: p.families ? 'drought & wildfire' : 'drying', water: 'water stress', wet: 'rain & rivers', coastal: 'coastal exposure', storm: 'hurricanes' };
        const w = Object.entries(p.weights).map(([k, v]) => `${names[k]} ${Math.round(v * 100)}%`).join(' · ');
        if (meta.dataMode === 'observed') {
          return `Observed-history mode: 65% weighted blend + 35% worst-hazard penalty applied to the observed heat and rain-extreme pillars only. Effective weights here: ${w}. SPEI-12 drying, basin water stress and coastal exposure are not single-year observations in this workflow and are excluded (remaining weights renormalized) — not scored as zero. This observed screen is not comparable to the full five-pillar projection index.`;
        }
        const extraMissing = (p.missingPillars || []).filter((k) => !['water', 'coastal'].includes(k));
        const unavailablePrefix = meta.dataMode === 'observed-unavailable' ? 'Observed history was unavailable at query time, so this is the projection index: ' : '';
        return `${unavailablePrefix}Hazards are combined worst-first: the worst counts 55%, the second 30%, the third 15%, so being safe from one hazard cannot cancel out another. Drought is paired with wildfire weather, and downpours with river floods, so one cause is not counted twice. Weights here: ${w}. Heat scores whichever is higher: fixed danger thresholds (35/40 °C, humid heat) or change beyond what this place is used to.${p.coastal.applicable ? '' : ' Coastal exposure is not scored at this point.'}${p.pillars.water === null ? ' Water stress was unavailable and left out.' : ''}${extraMissing.length ? ` ${extraMissing.join(', ')} data unavailable at this cell and left out — missing data is not scored as zero.` : ''}`;
      })(),
    },
    summary,
    slr: {
      applicable: projectionP.coastal.applicable, target: p.slr.target, rise2025: p.slr.slr2025.median,
      rise2050: p.slr.slr2050.median, rise2100: p.slr.slr2100, rise2150: p.slr.slr2150 || null,
      highEnd2100: p.slr.slr2100 ? { p95: p.slr.slr2100.p95 ?? null, p99: p.slr.slr2100.p99 ?? null } : null,
      highEnd2150: p.slr.slr2150 ? { median: p.slr.slr2150.median, p95: p.slr.slr2150.p95 ?? null, p99: p.slr.slr2150.p99 ?? null } : null,
      regional: Boolean(p.slr.target.regional),
      global: p.slr.target.global || null,
      source: p.slr.target.source,
      reference: p.slr.target.reference,
      gridNote: p.slr.target.regional ? `Regional AR6 1° grid cell ${p.slr.target.cellLat}, ${p.slr.target.cellLon} (${p.slr.target.distanceKm} km from query); includes background vertical land motion, not local subsidence or storm surge.` : 'Global-mean fallback (regional projection unavailable).',
      lowConfidenceNote: 'Low-likelihood, high-impact ice-sheet outcomes could push global sea level approaching 2 m by 2100 and 5 m by 2150 under SSP5-8.5 (IPCC AR6 WGI Box TS.4 / SPM); these are not a central forecast and are additional to the p95/p99 tail shown above.',
    },
    hazards,
    timeline,
    scenarios,
    gap: summary.gap,
    observed,
    history: observedHistory,
    migration,
    extreme,
    thresholds,
    progression,
    systemic,
    humanToll,
    cooked,
    axisMatrix,
    population,
    localRelative,
    swings,
    localSeries,
    foodSecurity,
    coastalContext,
    localCloseup,
    actions,
    receipts,
    workflow,
    raw: {
      heat: p.heat.raw, dry: p.dry.raw, wet: p.wet.raw,
      water: p.water, coastal: p.coastal, slr: p.slr,
    },
  };
}

function speakLevel(levels) {
  const arr = Array.from(new Set(levels));
  return arr.map((x) => (x === 'Very high' ? 'Very high' : x)).join(' → ');
}
function buildActions({ p, hazards, summary, meta, bundle, migration, extreme, systemic, humanToll, axisMatrix }) {
  const actions = [];
  const place = meta.place;
  const H = hazards.heat.score, D = hazards.dry.score, W = hazards.wet.score, WS = hazards.water.score ?? 0, C = p.coastal.applicable ? p.coastal.score : 0;
  const g = bundle.geo;
  const hb = hazards.heat.bigStat;
  const hv = fmtNum(hb.value), hb0 = fmtNum(hb.base), hw = hb.what;
  const heatCards = {
    Extreme: {
      title: 'Heat-proof where you sleep',
      body: `${place} is heading into ${hazards.heat.level.toLowerCase()} heat. Prioritise a cool sleeping room (shade, insulation, fan or AC, or a safe night-time cooling spot), know the signs of heat stroke, and check daily on older neighbours and anyone living alone. If you work outdoors, look up your local heat-safety rules and push for water, shade and rest breaks.`,
    },
    Severe: {
      title: 'Make "too hot to sleep" part of your plan',
      body: `With about ${hv} ${hw} a year by ${meta.year}, plan for hot nights as well as hot days. Find the coolest room, add external shade, and know where the nearest air-conditioned public space is. Check on people with heart, lung or kidney conditions during heatwaves.`,
    },
    High: {
      title: 'Take heat seriously before it is an emergency',
      body: `Expect roughly ${hv} ${hw} a year by ${meta.year}${hb.value > hb.base ? ` (up from ${hb0})` : ''}. Identify cooling options for your home, tree-shade your block if you can, and support local heat plans, shaded public spaces and heat-safe workplaces.`,
    },
    Moderate: {
      title: 'Prepare for hotter summers',
      body: `Heat is rising here too: about ${hv} ${hw} a year by ${meta.year}${hb.value > hb.base ? ` (up from ${hb0})` : ''}. Shade, insulation and access to cooling matter more each decade; support street trees and cool public spaces before the first bad heatwave.`,
    },
    Low: {
      title: 'Keep heat on the radar — records will still break',
      body: `Heat is not the dominant score here by ${meta.year}, but the median still projects about ${hv} ${hw} a year${hb.value > hb.base ? ` (up from ${hb0})` : ''} and average temperature rises about ${signed(p.heat.raw.tas - p.heat.raw.baseTas, 1)}°C. A single hot summer can run well above the median: make sure your home and workplace have a plan for the next record-breaking week, and check the reality-check panel for recent observed heat.`,
    },
  };
  actions.push({ id: 'heat', kind: 'self', icon: 'thermometer', ...(heatCards[hazards.heat.level] || heatCards.Moderate), links: [{ label: 'Lancet Countdown 2025', url: 'https://lancetcountdown.org/2025-report/' }, { label: 'IPCC AR6 WGII — heat, health and adaptation', url: 'https://www.ipcc.ch/report/ar6/wg2/' }] });

  if (W >= 30 || C >= 40) {
    actions.push({
      id: 'flood', kind: 'self', icon: 'waves',
      title: 'Find your flood line before the water does',
      body: `Rain and coastal flood risk are material here. Check local flood-hazard maps (not just global ones), know your route to higher ground and whether your insurance covers flood. If you rent or buy, ask for the flood history of the building and look at where water would enter. Keep copies of key documents somewhere dry and off-site.`,
      links: [{ label: 'Climate Central coastal risk screening', url: 'https://coastal.climatecentral.org/' }, { label: 'WRI Aqueduct water risk atlas', url: 'https://aqueduct.wri.org/water-risk-atlas' }],
    });
  }
  if (D >= 35 || WS >= 55) {
    actions.push({
      id: 'water', kind: 'self', icon: 'droplets',
      title: WS >= 55 ? 'Treat water as the real constraint' : 'Plan for tighter water years',
      body: `${WS >= 55 ? `This basin's projected withdrawals reach ${fmtNum(p.water.ratio * 100)}% of renewable supply around ${meta.year}` : `Drying is a growing pressure`}${D >= 35 ? `, and SPEI-12 reaches ${fmtNum(p.dry.raw.spei12, 2)} by ${meta.year}` : ''}. Cut household waste (leaks, over-irrigation, long showers), choose climate-appropriate planting, and pay attention to local reservoir and groundwater news. If you own property, price in water risk and check whether your water source is renewable or being mined.`,
      links: [{ label: 'WRI Aqueduct basin data', url: 'https://www.wri.org/aqueduct' }],
    });
  }
  if (actions.length === 1) {
    actions.push({
      id: 'water', kind: 'self', icon: 'droplets',
      title: 'Follow the water, not the average',
      body: `Even where rainfall totals hold up, ${meta.place}'s water can be squeezed by demand and heat. Learn where your tap water comes from, how the local utility plans for drought, and support rules that keep rivers and aquifers from being overdrawn.`,
      links: [{ label: 'WRI Aqueduct water risk atlas', url: 'https://www.wri.org/aqueduct' }, { label: 'IPCC AR6 WGII — water security', url: 'https://www.ipcc.ch/report/ar6/wg2/' }],
    });
  }
  actions.push({
    id: 'community', kind: 'community', icon: 'users',
    title: 'Turn this into a local plan, not a doomscroll',
    body: `Show up at the next council, planning or utilities meeting with one concrete ask: ${chooseCommunityAsk({ H, D, W, WS, C, hazards })}. Local decisions on zoning, trees, drainage, cooling centres, water tariffs and emergency plans do not wait for global emissions to peak.`,
    links: [{ label: 'IPCC AR6 WGII — adaptation and local planning', url: 'https://www.ipcc.ch/report/ar6/wg2/' }],
  });

  // Climate-migration action (Groundswell internal migration hotspot)
  if (migration?.covered && migration.local?.found && migration.local.dir !== 'low') {
    const net = Math.abs(migration.local.net);
    const netTxt = net >= 1e6 ? `${(net / 1e6).toFixed(1)} million` : Math.round(net).toLocaleString('en-US');
    const countryTxt = migration.country.migrants >= 1e6 ? `${(migration.country.migrants / 1e6).toFixed(1)} million` : Math.round(migration.country.migrants).toLocaleString('en-US');
    const gwLink = { label: 'Groundswell: Acting on Internal Climate Migration', url: 'https://openknowledge.worldbank.org/entities/publication/2c9150df-52c3-58ed-9075-d78ea56c3267' };
    if (migration.local.dir === 'in') {
      actions.push({
        id: 'migration-in', kind: 'community', icon: 'users',
        title: 'People are coming. Plan for arrivals, not walls.',
        body: `Groundswell projects this cell to hold about ${netTxt} more people by ${migration.dataYear} than in a no-climate world, and about ${countryTxt} internal climate migrants across ${migration.countryName} by 2050 under its ${migration.scenario.mixLabel}. Receiving areas do best when growth is planned: housing that existing residents can still afford, water and power capacity, clinics and schools, and work permits or training that include newcomers instead of pushing them into informal settlements. Oppose speculative land grabs — and back a local reception plan.`,
        links: [gwLink],
      });
    } else {
      actions.push({
        id: 'migration-out', kind: 'community', icon: 'users',
        title: 'Make leaving a choice, not a last resort.',
        body: `Groundswell projects about ${netTxt} fewer people here by ${migration.dataYear} than in a no-climate world — a climate out-migration hotspot. People rarely want to leave home; they leave when water, crops or coastal safety fail. Invest in local water, soils and livelihoods so moving stays voluntary, make benefits and skills portable, and plan safe, dignified relocation for places that cannot be defended. Across ${migration.countryName}, the 2050 projection is about ${countryTxt} internal climate migrants.`,
        links: [gwLink],
      });
    }
  }

  // Rich-country coverage gap: do not let "outside Groundswell" read as "no migration pressure"
  if (migration && !migration.covered) {
    const rich = Boolean(systemic?.highIncome);
    const cbIn = migration.crossBorder?.inbound;
    const cbLine = cbIn?.found
      ? ` A corridor-weighted ceiling built from UN DESA diaspora shares puts inbound potential from Groundswell origin countries at about ${fmtM(cbIn.migrants)} by ${cbIn.dataYear}${cbIn.shareOfPopulationPct !== null ? ` (≈${cbIn.shareOfPopulationPct.toFixed(1)}% of today's population)` : ''} under the selected pathway${cbIn.topOrigins?.length ? `, concentrated along existing corridors from ${cbIn.topOrigins.slice(0, 3).map((o) => o.name).join(', ')}` : ''}. That is an upper-bound thought experiment, not a forecast — but it is not zero.`
      : '';
    actions.push({
      id: 'migration-gap', kind: 'system', icon: 'users',
      title: rich ? 'Rich countries don’t get a pass on migration' : 'A migration data gap is not a clean bill of health',
      body: `Groundswell does not count cross-border climate migration — and ${meta.place} sits outside its 112-country internal-migration model. That is a blind spot, not a clean bill of health. High-income countries host about 65% of the world's 304 million international migrants (UN DESA, 2024), while climate-driven displacement falls hardest on low- and middle-income countries.${cbLine} Back loss-and-damage finance and adaptation funding, open safe and legal migration pathways, and cut emissions at home.`,
      links: [
        { label: 'UN DESA International Migrant Stock 2024', url: 'https://www.un.org/development/desa/pd/content/international-migrant-stock' },
        { label: 'Groundswell Part II: Acting on Internal Climate Migration', url: 'https://openknowledge.worldbank.org/entities/publication/2c9150df-52c3-58ed-9075-d78ea56c3267' },
      ],
    });
  }

  // Extreme-weather & tipping-point actions
  if (extreme) {
    const amoc = extreme.components?.find((c) => c.key === 'amoc' && c.active);
    const topEv = extreme.events?.[0];
    if (amoc && amoc.score >= 38) {
      actions.push({
        id: 'amoc', kind: 'system', icon: 'zap',
        title: 'Treat AMOC collapse as a tail risk worth planning for',
        body: `This point is inside the North Atlantic AMOC footprint. The circulation is very likely to weaken this century; IPCC AR6 judges an abrupt collapse before 2100 unlikely but not ruled out, while some recent studies argue the risk is higher. Collapse would reshuffle European weather, shift tropical rain belts, raise sea level along the US Northeast coast and disrupt fisheries. That is a reason to cut emissions faster, fund ocean observing (RAPID/OSNAP) and stress-test infrastructure for abrupt shifts — not a deterministic doomsday forecast. The watch score here is ${Math.round(amoc.score)}/100 (Extreme Weather Index ${Math.round(extreme.index)}/100).`,
        links: [
          { label: 'IPCC AR6 WGI — Ocean, cryosphere and sea level (Ch. 9)', url: 'https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-9/' },
          { label: 'RAPID — Atlantic Meridional Overturning Circulation monitoring', url: 'https://rapid.ac.uk/rapidmoc' },
        ],
      });
    } else if (topEv || extreme.index >= 38) {
      const evTxt = topEv ? `${topEv.label} scores ${Math.round(topEv.score)}/100` : `the index scores ${Math.round(extreme.index)}/100`;
      actions.push({
        id: 'extreme', kind: 'self', icon: 'zap',
        title: 'Prepare for the extreme-weather season, not the average',
        body: `${evTxt} here under ${meta.scenarioCode} in ${meta.year}. Extreme weather is acute: heatwaves, wildfire weather, downpours and (where applicable) tropical cyclones arrive as events, not annual averages. Know your local warning system, evacuation route and insurance terms; keep an emergency kit; check on neighbours during heat and storms; and support local heat, flood and fire plans.`,
        links: [
          { label: 'IPCC AR6 WGI — Weather and climate extreme events', url: 'https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-11/' },
          { label: 'World Bank CCKP — country climate profiles', url: 'https://climateknowledgeportal.worldbank.org/' },
        ],
      });
    }
  }

  // Distant food-system & supply-chain exposure action (teleconnected; country/global evidence)
  if (systemic && (systemic.isUK || systemic.highIncome)) {
    const uk = systemic.ukExposure;
    const shef = uk?.sheffieldContext ? ` ${uk.sheffieldContext}` : '';
    const isUK = Boolean(systemic.isUK);
    actions.push({
      id: 'food-chain', kind: 'community', icon: 'wheat',
      title: 'Treat food as a supply-chain plan, not just a shelf',
      body: isUK
        ? `The UK imports ~40% of food by value, 44% of food/feed/drink imports come from five countries, 18% of import volume enters via the Short Straits, and ~60% of nitrogen fertiliser is imported (no phosphate-rock reserves; fertiliser products imported from >60 countries).${shef} A temperate local climate is not a food-security all-clear. Support local food partnerships and emergency-food networks, map households vulnerable to price shocks, and ask your council for a food-supply and affordability plan that covers price spikes, critical inputs and cold-chain/processing single points of failure — not only local flooding. At national level the Public Accounts Committee (Dec 2026) called the UK alarmingly exposed and recommended a comprehensive food strategy, a severe food-supply disruption risk on the National Risk Register, and key food assets in the Critical National Infrastructure Knowledge Base.`
        : `${meta.place} is in a high-income economy that relies on imported food, inputs and global trade. Global breadbasket, fertiliser, energy and shipping shocks reach households mainly through prices and critical inputs, even when local harvests hold up. A mild local climate is not a food-security all-clear. Support local food partnerships and emergency-food networks, map households vulnerable to price shocks, and ask your council for a food-supply and affordability plan covering price spikes, critical inputs and processing/cold-chain single points of failure. At national level, ask for a food-supply contingency plan and stress tests of critical imported inputs.`,
      links: isUK
        ? [
            { label: 'Defra — UK Food Security Report 2024', url: 'https://www.gov.uk/government/statistics/united-kingdom-food-security-report-2024' },
            { label: 'Public Accounts Committee (2026) — resilience of the UK food supply', url: 'https://publications.parliament.uk/pa/cm5902/cmselect/cmpubacc/717/report.html' },
            { label: 'Oxford ECI — UK systemic resilience (2025)', url: 'https://www.eci.ox.ac.uk/sites/default/files/2025-05/UK_Systemic_Resilience_Report_2025%5BWeb%5D.pdf' },
          ]
        : [
            { label: 'Sun et al. (2024), Nature — supply-chain amplification of heat risk', url: 'https://doi.org/10.1038/s41586-024-07147-z' },
            { label: 'IPCC AR6 WGII — food, water and supply-chain risks', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
            { label: 'Lancet Countdown 2025 — food insecurity and climate', url: 'https://lancetcountdown.org/2025-report/' },
          ],
    });
  }

  // Heat-health & human-toll action (especially where heat-only deaths rise with ageing and low cooling access)
  if (humanToll && (humanToll.local?.available || humanToll.level === 'High' || humanToll.level === 'Very high' || humanToll.level === 'Extreme')) {
    const loc = humanToll.local;
    const isUKLocal = Boolean(loc?.available);
    const localTxt = isUKLocal
      ? ` Here, illustrative scalings put heat-only deaths at ~${loc.climateOnly.annualDeaths === null || loc.climateOnly.annualDeaths === undefined ? '—' : Number(loc.climateOnly.annualDeaths).toLocaleString('en-US')}/yr on a constant-population, no-adaptation warming-level lens, rising to ~${loc.ageingStress.annualDeaths === null || loc.ageingStress.annualDeaths === undefined ? '—' : Number(loc.ageingStress.annualDeaths).toLocaleString('en-US')}/yr${loc.ageingStress.rangeLow !== null && loc.ageingStress.rangeHigh !== null ? ` (range ${Number(loc.ageingStress.rangeLow).toLocaleString('en-US')}–${Number(loc.ageingStress.rangeHigh).toLocaleString('en-US')})` : ''} in the HECC RCP8.5 ageing-population stress test${loc.isSheffield ? '; 17% of Sheffield residents are 65+, 27.8% face income deprivation and only 1.7% of Yorkshire & Humber households have AC' : ''}.`
      : '';
    actions.push({
      id: 'heat-health', kind: 'community', icon: 'heart',
      title: 'Heat is a health emergency, not just a temperature',
      body: isUKLocal
        ? `Globally, heat-related deaths already average ~546,000/yr (2012–2021), and England recorded 5,258 interim heat-associated deaths in May–September 2026 — the highest since UKHSA monitoring began. Most UK heat deaths come from moderate heat, ageing, care homes and hospitals, housing that overheats and lack of cooling, not only days above 35°C.${localTxt} Check on older and isolated neighbours, make sure care homes and hospitals have heat plans, push for shaded streets, cool public spaces and cooling access for vulnerable households, and back the UKHSA heat-health alerts.`
        : `Worldwide, heat-related deaths already average about 546,000 a year (2012–2021), and global heatwave-related deaths are projected to rise steeply with warming (Chen et al. 2026). ${(() => { const ha = axisMatrix?.agents?.find((a) => a.key === 'heatHealth'); return ha ? `In ${meta.place}, the Heat & health axis agent rates heat-health impact ${ha.level} (${ha.score}/100, ${ha.confidence} confidence; see the Impact matrix page). ` : ''; })()}Older people, people without cooling and people with existing health conditions are most at risk. Check on older and isolated neighbours, make sure care homes and hospitals have heat plans, push for shaded streets and cool public spaces, and support local heat-health warning systems.`,
      links: isUKLocal
        ? [
            { label: 'UKHSA — Heat mortality monitoring report: England 2025', url: 'https://www.gov.uk/government/statistics/heat-mortality-monitoring-report-england-2025/heat-mortality-monitoring-report-england-2025' },
            { label: 'UKHSA — Health Effects of Climate Change 2023 (temperature chapter)', url: 'https://assets.publishing.service.gov.uk/media/659ff712e96df5000df844bf/HECC-report-2023-chapter-2-temperature.pdf' },
            { label: 'Lancet Countdown 2025', url: 'https://lancetcountdown.org/2025-report/' },
          ]
        : [
            { label: 'Chen et al. (2026), eBioMedicine — global heatwave mortality projections', url: 'https://doi.org/10.1016/j.ebiom.2026.106419' },
            { label: 'Lancet Countdown 2025', url: 'https://lancetcountdown.org/2025-report/' },
            { label: 'IPCC AR6 WGII — heat, health and adaptation', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
          ],
    });
  }

  // System action with the exact gap numbers.
  const gap = summary.gap;
  const extraBits = [];
  if (gap.extraHd40 >= 3) extraBits.push(`+${fmtNum(gap.extraHd40)} days above 40°C`);
  if (gap.extraHi39 >= 5) extraBits.push(`+${fmtNum(gap.extraHi39)} days that feel like 39°C or hotter`);
  if (gap.extraRx5 >= 5) extraBits.push(`+${fmtNum(gap.extraRx5)} mm in the heaviest 5-day rain`);
  const extraText = extraBits.length ? extraBits.join(' and ') : 'measurably higher hazards across the board';
  const sysGapTxt = systemic
    ? ` Global systemic risk is ${systemic.level.toLowerCase()} under ${meta.scenarioCode} (warming-linked screening band); across the four pathways in 2100 it spans ${speakLevel(Object.values(systemic.pathwayLevels || {}).map((x) => x.level))}.`
    : '';
  const tollGapTxt = humanToll
    ? ` The global heat-mortality band spans ${humanToll.projections.ssp126.band} under SSP1-2.6 to ${humanToll.projections.ssp585.band} under SSP5-8.5 (~${(humanToll.projections.ssp126.central / 1e6).toFixed(1)}M vs ~${(humanToll.projections.ssp585.central / 1e6).toFixed(1)}M heatwave deaths/yr in the 2090s, central, heatwave-only).`
    : '';
  actions.push({
    id: 'system', kind: 'system', icon: 'zap',
    title: 'The biggest lever is still emissions',
    body: `At this location, the difference between rapid cuts (SSP1-2.6) and very high emissions (SSP5-8.5) in 2100 is ${gap.scoreGap} points on the local physical index — including ${extraText} every year.${sysGapTxt}${tollGapTxt} That gap is not fate; it is the sum of decisions about electricity, transport, buildings, food and industry this decade. Vote, organise, divest, and push for the policies with the biggest carbon cuts.`,
    links: [
      { label: 'IPCC AR6 WGIII: Climate Change 2022 — Mitigation of Climate Change', url: 'https://www.ipcc.ch/report/ar6/wg3/' },
      { label: 'Project Drawdown: ranked climate solutions', url: 'https://drawdown.org/solutions' },
      { label: 'IPCC AR6 WGIII Summary for Policymakers', url: 'https://www.ipcc.ch/report/ar6/wg3/chapter/summary-for-policymakers/' },
    ],
  });

  // If the exact chosen path matters to the user, explain adapt vs avoid.
  const mitig = p.coastal.applicable || WS >= 55 || H >= 55;
  if (mitig) {
    actions.push({
      id: 'adapt', kind: 'community', icon: 'shield',
      title: 'Adaptation buys time — it does not cancel the trend',
      body: `Everything in the "protect yourself" cards reduces harm in the next 10–20 years. But notice how the hazard scores keep climbing after ${Math.max(2030, Math.min(2080, meta.year))} even in the low-emissions path. Adaptation is essential; it is not a substitute for cutting emissions.`,
      links: [{ label: 'UNEP Adaptation Gap Report 2025', url: 'https://www.unep.org/resources/adaptation-gap-report-2025-running-empty' }, { label: 'IPCC AR6 WGII — adaptation limits', url: 'https://www.ipcc.ch/report/ar6/wg2/' }],
    });
  }
  return actions;
}

function chooseCommunityAsk({ H, D, W, WS, C, hazards }) {
  if (WS >= 65) return 'a binding basin water-allocations plan with real cuts to over-abstraction';
  if (C >= 45) return 'a published coastal-flood adaptation plan with clear triggers for defence, insurance and managed retreat';
  if (W >= 45) return 'a funded stormwater and river-flood plan that uses the latest rainfall projections, not 20th-century records';
  if (D >= 45) return 'a drought plan that protects drinking water and small farms before big users';
  if (H >= 50) return 'a heat action plan: cooling centres, shaded streets, tree canopy and heat-safe homes for vulnerable residents';
  return 'climate-proofed drainage, shade and cooling plans written into the next local budget';
}

function buildReceipts(bundle, p, meta, migration, systemic, humanToll, axisMatrix, extras = {}) {
  const g = bundle.geo;
  const r = [];
  r.push({
    name: 'CMIP6 downscaled projections (0.25°)', org: 'World Bank Climate Change Knowledge Portal / NASA NEX-GDDP-CMIP6',
    url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
    detail: `Multi-model median, 10th and 90th percentile for ${meta.scenarioCode} and 1995–2014 baseline. Native 0.25° bilinear median point samples are used for threshold heat days (≥30/35/40°C), thermal nights, heat index, SPEI-12, dry spells, rainfall extremes, local-relative extremes and weather-swing indicators; p10/p90 model ranges use 0.5° bilinear sampling and global map/symptom rasters remain 0.5° around ${g.lat.toFixed(2)}°, ${g.lon.toFixed(2)}°${bundle.climate?.meta?.fallbackToLand ? ` — nearest land cell (${bundle.climate.meta.fallbackDeg} km away; the nearest 0.5° cell was water)` : ''}. Projection windows: 2020–2039, 2040–2059, 2060–2079, 2080–2099.`,
  });
  if (extras.swings) {
    r.push({
      name: 'Weather swings & extremes', org: 'CCKP / NEX-GDDP-CMIP6 local-relative indicators + Open-Meteo observed history',
      url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
      detail: `${extras.swings.headline} Native 0.25° medians for WSDI, TX95p, R95p, hottest day (TXX), heavy-rain days ≥20 mm, wet-spell length, dry spells and rainfall extremes; observed ranges use complete 2020–2025 years. Weather swings are extremes indicators, not damage forecasts.`,
    });
  }
  const obs = bundle.observed;
  const hist = extras.history || null;
  if (obs?.ok) {
    const ol = obs.latest;
    const schema2 = Number(obs.schemaVersion) >= OBSERVED_SCHEMA_VERSION;
    const proj35 = p.heat.raw.hd35;
    const warnObs = ol && proj35 !== null && ol.days >= 200 && ol.days35 > proj35;
    const latestTxt = ol
      ? `${ol.year}${ol.ytd ? ` (to ${ol.lastDate})` : ''} recorded ${ol.days30} days ≥30°C, ${ol.days33} ≥33°C, ${ol.days35} ≥35°C and ${ol.days40} ≥40°C${ol.feel39 !== null && ol.feel39 !== undefined ? `, ${ol.feel39} days feeling ≥39°C` : ''}${ol.tr !== null && ol.tr !== undefined ? `, ${ol.tr} tropical nights` : ''}${ol.rx5day !== null && ol.rx5day !== undefined ? `; heaviest 5-day rain ${fmtNum(ol.rx5day, 1)} mm, annual rainfall ${fmtNum(ol.pr, 0)} mm` : ''}; hottest day ${fmtNum(ol.max, 1)}°C.`
      : 'No annual rows returned.';
    r.push({
      name: 'Observed 2020–2026 history (reality check)', org: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api', status: 'ok',
      detail: `${schema2 ? 'Daily maximum, minimum and mean temperature, precipitation and apparent temperature' : 'Daily maximum temperature'} at this point, ${obs.startDate || '2020-01-01'} to ${obs.endDate || 'present'}: ${latestTxt}${obs.recentAvg ? ` ${obs.recentAvg.period} average: ${obs.recentAvg.days30} days ≥30°C, ${obs.recentAvg.days35} ≥35°C${obs.recentAvg.feel39 !== null && obs.recentAvg.feel39 !== undefined ? `, ${obs.recentAvg.feel39} days feeling ≥39°C` : ''}${obs.recentAvg.tr !== null && obs.recentAvg.tr !== undefined ? `, ${obs.recentAvg.tr} tropical nights` : ''}.` : ''}${warnObs ? ` Observed ${ol.year} days ≥35°C exceed the ${meta.year} ${meta.scenarioCode} median projection (${fmtNum(proj35)}).` : ''} Reanalysis grid (~9–25 km), not a city-centre station; a single year is weather, not climate.`,
    });
  } else {
    r.push({
      name: 'Observed 2020–2026 history (reality check)', org: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api', status: 'warn',
      detail: `Observed history lookup unavailable at query time (${obs?.error || 'no data'}); the report is shown without an observed comparison.`,
    });
  }
  if (hist?.available) {
    const dev = hist.deviations?.find((d) => d.key === 'hd35');
    const meth = hist.rows?.find((r) => r.key === 'feel39')?.methodNote;
    r.push({
      name: 'Observed history vs forecast comparison', org: 'Open-Meteo Historical Weather API vs CMIP6 multi-model projections',
      url: 'https://open-meteo.com/en/docs/historical-weather-api', status: 'ok',
      detail: `${hist.headline || 'Observed 2020–2026 records compared with same-year and 2050 CMIP6 medians.'}${dev ? ` Complete observed years: ${dev.completeYears?.join(', ') || '2020–2025'}; observed above 2050 median in ${dev.yearsAbove2050.length} year(s)${dev.yearsAbove2050.length ? ` (${dev.yearsAbove2050.join(', ')})` : ''}.` : ''} Forecasts for 2020–2026 interpolate between the 1995–2014 baseline and 2020–2039 window (not annual forecasts). ${meth || 'Observed feels-like days use apparent temperature; projections use a NOAA heat index.'} SPEI-12, basin water stress and coastal exposure are not single-year observed series and are excluded from the observed-history score, not counted as zero.`,
    });
  }
  const aqBaseOk = p.water?.baselineRatio !== null && p.water?.baselineRatio !== undefined;
  r.push({
    name: 'Aqueduct 4.0 water risk', org: 'World Resources Institute (via Esri Living Atlas)',
    url: 'https://www.wri.org/aqueduct', status: bundle.aqueduct?.ok ? 'ok' : 'warn',
    detail: bundle.aqueduct?.ok
      ? `HydroBASINS level-6 sub-basin ${bundle.aqueduct.pfafId}: baseline water stress ${aqBaseOk ? fmtNum(p.water.baselineRatio * 100) + '%' : 'n/a (source sentinel/missing value rejected)'} (${aqBaseOk ? (p.water.baselineLabel || bundle.aqueduct.baseline?.bwsLabel || '—') : 'not scored'}); riverine flood risk "${bundle.aqueduct.baseline?.rfrLabel || '—'}"; coastal flood risk "${bundle.aqueduct.baseline?.cfrLabel || '—'}".`
      : String(bundle.aqueduct?.error || '').includes('No Aqueduct basin')
      ? 'No WRI Aqueduct basin polygon covers this point (common for small islands). Water stress is excluded from the score rather than guessed.'
      : `Aqueduct lookup failed at query time (${bundle.aqueduct?.error || 'unavailable'}). Water stress is excluded from the score.`,
  });
  r.push({
    name: 'GloFAS river discharge', org: 'Copernicus EMS / Open-Meteo Flood API (CC BY 4.0)',
    url: 'https://open-meteo.com/en/docs/flood-api', status: bundle.river?.ok ? 'ok' : 'warn',
    detail: bundle.river?.ok
      ? `${bundle.river.years} complete years (${bundle.river.recordStart}–${bundle.river.recordEnd}) at the nearest GloFAS river cell, ${fmtNum(bundle.river.distanceKm, 1)} km from the query point. Annual-maxima record: ${fmtNum(bundle.river.recordMax)} m³/s in ${bundle.river.recordYear}. Return levels are indicative Gumbel fits, not official warnings.`
      : String(bundle.river?.error || '').includes('Too few complete years')
      ? 'GloFAS returned too few complete annual records at this grid cell (intermittent or small channel, or sparse data). River signal excluded; the flood card relies on rainfall extremes and WRI basin risk.'
      : `Flood API lookup unavailable (${bundle.river?.error || 'unavailable'}).`,
  });
  r.push({
    name: 'Climate migration projections (1/8°)', org: 'World Bank Groundswell / CIESIN / CIDR (SEDAC)',
    url: 'https://sedac.ciesin.columbia.edu/data/set/climmig-groundswell-pop-mig-proj-1-8-ssps-rcps-2010-2050', status: migration?.covered ? 'ok' : 'warn',
    detail: migration?.covered
      ? `Groundswell internal climate-migration projections for ${migration.iso3}: ${migration.local?.found ? `local 1/8° cell (${migration.local.cellLat}, ${migration.local.cellLon}) = ${migration.local.label.toLowerCase()} (${signed(migration.local.net, 0)} people vs. no-climate world by ${migration.dataYear}); ` : ''}country total ${fmtNum(migration.country.migrants)} internal climate migrants by ${migration.dataYear} (${fmtNum(migration.country.sharePct, 1)}% of projected population; four-model range ${fmtNum(migration.country.min)}–${fmtNum(migration.country.max)}), under ${migration.scenario.mixLabel}. Internal migration only; horizon 2050.${migration.scenario.proxy ? ' The low-emissions slot uses the Climate-friendly scenario as a proxy because this region\'s release did not model the optimistic scenario.' : ''}`
      : `No Groundswell internal-migration estimate for ${g.country || 'this country'}: the 112-country model does not cover it. No local internal number is invented; cross-border corridor proxy below uses UN DESA diaspora shares.`,
  });
  const cb = migration?.crossBorder;
  if (cb?.available) {
    const cbBits = [];
    if (cb.inbound?.found) cbBits.push(`inbound corridor-weighted ceiling ${fmtNum(cb.inbound.migrants)} people by ${cb.inbound.dataYear}${cb.inbound.shareOfPopulationPct !== null ? ` (≈${fmtNum(cb.inbound.shareOfPopulationPct, 1)}% of 2024 population)` : ''}${cb.inbound.topOrigins?.length ? `, top origin corridors: ${cb.inbound.topOrigins.slice(0, 4).map((o) => o.name).join(', ')}` : ''}`);
    if (cb.outbound?.found) cbBits.push(`outbound corridors from ${cb.outbound.internalTotal.migrants ? fmtNum(cb.outbound.internalTotal.migrants) + ' projected internal climate migrants' : 'this origin'}: ${cb.outbound.corridors.slice(0, 4).map((c) => `${c.name} (${fmtNum(c.corridorSharePct ?? c.sharePct, 1)}% share → ${fmtNum(c.potential)})`).join(', ') || '—'}`);
    r.push({
      name: 'Cross-border migration corridor proxy', org: 'UN DESA International Migrant Stock 2024 + World Bank Groundswell',
      url: 'https://www.un.org/development/desa/pd/content/international-migrant-stock', status: 'ok',
      detail: `${cbBits.join('; ')}. Method: project each Groundswell origin country's internal climate migrants along existing 2024 diaspora shares (UN DESA bilateral matrix). Shared corridor weights are stored in server/data/crossborder_manifest.json. This is an upper-bound corridor-weighted thought experiment, not a forecast or a border-crossing estimate; Groundswell only covers internal movement in 112 low/middle-income countries to 2050.`,
    });
  }
  r.push({
    name: 'IPCC AR6 sea-level projections', org: 'IPCC WGI / NASA Sea Level Change Portal',
    url: 'https://sealevel.nasa.gov/ipcc-ar6-sea-level-projection-tool', status: 'ok',
    detail: `${p.slr.target.regional ? `Regional AR6 sea-level projection (medium-confidence total, 1° grid, includes background vertical land motion; cell ${p.slr.target.cellLat}, ${p.slr.target.cellLon}, ${p.slr.target.distanceKm} km from query)` : 'Global-mean sea-level projection'} (relative to 1995–2014) for ${meta.scenarioCode}: ${fmtNum(p.slr.target.median, 2)} m median (${fmtNum(p.slr.target.low, 2)}–${fmtNum(p.slr.target.high, 2)} m 17–83% range) around ${meta.year}; high-end tail p95/P99 and 2150 commitment horizon are attached; global-mean AR6 median ${fmtNum(p.slr.target.global?.median ?? p.slr.target.median, 2)} m for comparison. Local subsidence, storm surge and defences are not resolved in this screening tool.`,
  });
  r.push({
    name: 'Elevation', org: 'Open-Meteo Elevation API (Copernicus DEM 90 m)',
    url: 'https://open-meteo.com/en/docs/elevation-api', status: g.elevationM === null ? 'warn' : 'ok',
    detail: g.elevationM === null ? 'Elevation lookup unavailable; coastal exposure uses distance and Aqueduct only.' : `Point elevation ${fmtNum(g.elevationM)} m above sea level; approximate coast distance ${fmtNum(g.coastDistKm, 1)} km.`,
  });
  if (extras.population) {
    const pop = extras.population;
    r.push({
      name: 'Population exposure context (0.5° cell)', org: 'CCKP population count — GPWv4 Rev11 + Jones & O\'Neill (2020) SSP-consistent projections (DOI 10.7927/m30p-j498)',
      url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
      detail: `About ${fmtNum(pop.people)} people live in the ~0.5° grid cell around this point in ${pop.year} under ${meta.scenarioCode} (1995–2014 baseline ${pop.baselinePeople === null ? 'n/a' : fmtNum(pop.baselinePeople)} people${pop.changePct === null ? '' : `, ${pop.changePct >= 0 ? '+' : ''}${pop.changePct}%`}). Cell centre ${pop.cellLat}°, ${pop.cellLon}°; SSP-consistent population pathway (not a forecast of where any individual lives). Exposure context only — not deaths, damages or migration.`,
    });
  }
  if (extras.coastalContext) {
    const cc = extras.coastalContext;
    const bits = [];
    if (cc.extremes?.returnPeriods?.rp100) {
      const rp = cc.extremes.returnPeriods.rp100;
      bits.push(`nearest GTSR/ERA5 coastal point (${cc.extremes.nearestPoint.distanceKm} km): 1-in-100-year total water level ${fmtNum(rp.baseline, 2)} m above model MSL at baseline${rp.future !== null && rp.future !== undefined ? ` → ${fmtNum(rp.future, 2)} m by ${rp.horizon} (${rp.scenarioMapping})` : ''}`);
    }
    if (cc.verticalLandMotion?.hybridMmYr !== null && cc.verticalLandMotion?.hybridMmYr !== undefined) {
      const v = cc.verticalLandMotion;
      bits.push(`nearest hybrid VLM segment (${v.nearestSegment.distanceKm} km${v.nearestSegment.name ? `, ${v.nearestSegment.name}` : ''}): ${fmtNum(v.hybridMmYr, 2)} ± ${fmtNum(v.uncertaintyMmYr, 2)} mm/yr (${v.sign})`);
    }
    r.push({
      name: 'Coastal extreme sea level & vertical land motion context', org: 'Kirezci et al. GTSR/ERA5 extreme sea levels (DOI 10.26188/25874179.v1) + Oelsmann et al. (2025) hybrid VLM (Zenodo 10.5281/zenodo.19830370)',
      url: 'https://doi.org/10.26188/25874179.v1', status: 'ok',
      detail: `${bits.join('; ')}. Caveats: Kirezci values are modelled total coastal water levels at offshore output points relative to model MSL — not local flood depth, chart datum, or property-level risk; RCP2.6/4.5/8.5 approximate the selected SSP and no SSP3-7.0 scenario exists in the source; no defences assumed. VLM is segment-scale hybrid GPS/InSAR/GIA context (negative = subsidence), not parcel-level truth and not added to the AR6 regional total because AR6 total already includes background vertical land motion.`,
    });
  }
  if (extras.foodSecurity) {
    const fs = extras.foodSecurity;
    const bits = [];
    if (fs.cerealImportDependencyPct !== undefined) bits.push(`cereal import dependency ${fmtNum(fs.cerealImportDependencyPct, 1)}% (${fs.cerealImportDependencyPctPeriod || 'latest'})`);
    if (fs.fiesModerateSeverePct !== undefined) bits.push(`moderate/severe food insecurity ${fmtNum(fs.fiesModerateSeverePct, 1)}% of adults (${fs.fiesModerateSeverePctPeriod || 'latest'})`);
    if (fs.pouPct !== undefined) bits.push(`undernourishment ${fs.pouPctCensoredBelow ? 'at or below ' : ''}${fmtNum(fs.pouPct, 1)}% (${fs.pouPctPeriod || 'latest'})`);
    if (fs.dietaryEnergySupplyAdequacyPct !== undefined) bits.push(`dietary energy supply adequacy ${fmtNum(fs.dietaryEnergySupplyAdequacyPct, 0)}% (${fs.dietaryEnergySupplyAdequacyPctPeriod || 'latest'})`);
    r.push({
      name: 'FAOSTAT food security & import dependency (country context)', org: 'FAO Statistical Database — Suite of Food Security Indicators (FS)',
      url: 'https://www.fao.org/faostat/en/#data/FS', status: 'ok',
      detail: `${fs.name || g.country || 'Country'}: ${bits.join('; ')}. National observed/estimated statistics (not a city-level or future projection). Cereal import dependency measures reliance on imported cereals — distinct from local crop-climate vulnerability — while food insecurity also reflects affordability and access. FAO statistical database licence: CC BY 4.0 with no-endorsement/no-promotion conditions.`,
    });
  }
  if (extras.localRelative && extras.localRelative.variables) {
    const lr = extras.localRelative;
    const d = lr.derived || {};
    const inds = (lr.indicators || []).map((i) => `${i.label}: ${i.crossedYear ? (i.already ? 'already met' : `first crossed ${i.crossedYear}`) : 'not crossed by 2100'} (${i.thresholdText})`).join('; ');
    r.push({
      name: 'Local-relative climate change indicators', org: 'World Bank CCKP CMIP6 0.25° multi-model median (local 1995–2014 reference)',
      url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
      detail: `Against this location's own 1995–2014 baseline in ${meta.year} under ${meta.scenarioCode}: ${fmtNum(d.extremeHeatDays, 1)} days/yr above the local 95th-percentile maximum temperature (${fmtNum(lr.variables.tx95p?.baseline, 1)} baseline; ×${fmtNum(d.extremeHeatMultiplier, 1)}), ${fmtNum(d.warmSpellDays, 1)} warm-spell days (WSDI), extreme-rain amount ${fmtNum(d.extremeRainMm, 1)} mm (${fmtNum(d.extremeRainRatio, 2)}× baseline), growing season ${d.growingSeasonChangeDays >= 0 ? '+' : ''}${fmtNum(d.growingSeasonChangeDays, 1)} days, frost days ${d.frostDaysChange >= 0 ? '+' : ''}${fmtNum(d.frostDaysChange, 1)} (${fmtNum(d.frostDays, 1)} days/yr). Complementary local-relative indicators (not damage thresholds; interpolated 20-year medians): ${inds}.`,
    });
  }
  if (extras.localCloseup) {
    const lc = extras.localCloseup;
    const near = lc.historicalNearby || [];
    const byType = {};
    for (const e of near) byType[e.type] = (byType[e.type] || 0) + 1;
    const parts = [];
    const river = lc.sources?.find((x) => x.key === 'river');
    const fire = lc.sources?.find((x) => x.key === 'wildfire');
    const coast = lc.sources?.find((x) => x.key === 'coast');
    if (river?.marker) parts.push(river.markerLabel ? `${river.markerLabel} (${fmtNum(river.marker.distanceKm, 0)} km)` : 'river context attached');
    if (fire) parts.push(`wildfire-weather proxy ${Math.round(fire.severity)}/100 (${fire.level})`);
    if (coast?.present) parts.push(`coast ${fmtNum(g.coastDistKm, 1)} km · elevation ${g.elevationM === null || g.elevationM === undefined ? 'n/a' : fmtNum(g.elevationM, 0) + ' m'}`);
    r.push({
      name: 'Local close-up & observed 2020–2026 climate disasters', org: 'Natural Earth 1:10m coastline/rivers; EFFIS/JRC; NIFC WFPI; NASA EONET/IRWIN; GDACS; curated official-source heat records',
      url: '/api/historical-disasters', status: 'ok',
      detail: `Local close-up sources: ${parts.join('; ') || 'local river/coast/wildfire context computed'}. Observed 2020–2026 climate-related disasters within 150 km: ${near.length}${near.length ? ` (${Object.entries(byType).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}. This is a selected/open observed-event layer (GDACS Orange/Red, EFFIS ≥1000 ha, NIFC/EONET ≥5000 acres, plus curated heatwaves), not an exhaustive loss database; points are approximate. Historic events are shown to test whether forecast screening layers miss well-observed hazards such as temperate floods and wildfires.`,
    });
  }
  r.push({
    name: 'Extreme Weather Index inputs', org: 'CHAZ / World Bank CCKP; IPCC AR6 WGI',
    url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
    detail: `CHAZ 0.5° tropical-cyclone annual exceedance probability (1951–2014 vs. SSP2-4.5 2035–2064) sampled near ${g.lat.toFixed(2)}°, ${g.lon.toFixed(2)}°; wildfire-weather proxy from CMIP6 heat, SPEI-12, dry spells and rainfall; AMOC weakening/collapse watch from IPCC AR6 WGI Ch.9 (low-likelihood, high-impact, not a probability).`,
  });
  if (systemic) {
    const mods = systemic.modifierNotes?.length ? ` Place modifiers: ${systemic.modifierNotes.join('; ')}.` : '';
    const comps = systemic.components.map((c) => `${c.title} — ${c.level} (${c.confidence})`).join('; ');
    const cb = systemic.corridor?.inbound
      ? ` Inbound corridor ceiling for ${systemic.corridor.countryName}: ${fmtNum(systemic.corridor.inbound.migrants)} people by ${systemic.corridor.inbound.dataYear} (${fmtNum(systemic.corridor.inbound.shareOfPopulationPct, 1)}% of 2024 population) — upper bound along existing diaspora ties, not a forecast.`
      : '';
    r.push({
      name: 'Global & systemic chain risk (screening)', org: `IPCC AR6 WGII; Global Tipping Points Report; Lancet Countdown; Sun et al. 2024; Tigchelaar et al. 2018; Armstrong McKay et al. 2022${systemic.isUK ? '; Oxford ECI 2025; Defra' : ''}`,
      url: 'https://www.ipcc.ch/report/ar6/wg2/', status: 'ok',
      detail: `Shared-exposure screening band for ~${systemic.warmingC.toFixed(1)}°C warming: score ${fmtNum(systemic.score, 1)}/100 (${systemic.level}) = warming-linked baseline ${fmtNum(systemic.base, 1)} + modifiers ${systemic.modifier >= 0 ? '+' : ''}${systemic.modifier}.${mods} Components: ${comps}.${cb} This is a shared global/country exposure, NOT a local collapse probability; thresholds and modifiers are a disclosed communication heuristic, AMOC is a watch score and never drives the score alone.`,
    });
  }
  if (humanToll) {
    const sel = humanToll.selected;
    const loc = humanToll.local;
    const locTxt = loc?.available
      ? ` Local UK lens (illustrative scaling, not a forecast): ${loc.climateOnly.ratePer100k} per 100,000/yr ≈ ${Number(loc.climateOnly.annualDeaths ?? 0).toLocaleString('en-US')}/yr climate-only constant-population at ~${loc.warmingC.toFixed(1)}°C (Jenkins et al. 2022 warming-level relationship${loc.isSheffield ? ', scaled by Yorkshire & Humber / UK baseline ratio' : ''}); HECC 2023 RCP8.5 high-warming ageing-population reference stress test (linear interpolation between 2010s/2030s/2050s/2070s knots; 2070s held after 2075; UK-wide rates for non-Sheffield UK places): ${loc.ageingStress.ratePer100k} per 100,000/yr ≈ ${Number(loc.ageingStress.annualDeaths ?? 0).toLocaleString('en-US')}/yr${loc.ageingStress.rangeLow !== null && loc.ageingStress.rangeHigh !== null ? ` (range ${Number(loc.ageingStress.rangeLow).toLocaleString('en-US')}–${Number(loc.ageingStress.rangeHigh).toLocaleString('en-US')})` : ''}.`
      : ' No defensible local heat-mortality rate is scaled for this place; global/regional context shown instead.';
    r.push({
      name: 'Human lives impacted (evidence lens)', org: `Lancet Countdown 2025; Chen et al. 2026; Bressler 2021; Carleton et al. 2022; IPCC AR6 WGII; Kompas et al. 2024${loc?.available ? `; UKHSA; HECC 2023; Jenkins et al. 2022${loc.isSheffield ? '; Liu et al. 2017' : ''}; Climate Impact Lab 2026` : ''}`,
      url: 'https://doi.org/10.1016/j.ebiom.2026.106419', status: 'ok',
      detail: `Global heatwave-related deaths (Chen et al. 2026, heatwave-only, 2090s) under ${sel.scenarioCode}: ${fmtNum(sel.central)}/yr central (95% UI ${fmtNum(sel.low)}–${fmtNum(sel.high)}); stylised 5–10%/decade adaptation range ${fmtNum(sel.adaptedLow)}–${fmtNum(sel.adaptedHigh)}/yr. Ordinal human-toll band: ${humanToll.level} (${humanToll.bandScale}).${locTxt} Definitions differ — heatwave-only vs all-heat (observed ~546,000/yr 2012–2021) vs heat-associated episodes; exposure counts are not deaths.${loc?.available ? ' Net temperature mortality (heat minus cold) can be negative in UK 2050 projections with adaptation and is shown as context, not a pass.' : ''}`,
    });
  }
  if (axisMatrix) {
    const cov = axisMatrix.coverage;
    const prof = axisMatrix.country;
    const axesTxt = axisMatrix.areas.map((a) => `${a.title} — ${a.score}/100 ${a.level} (${a.confidence}; ${a.basis})`).join('; ');
    r.push({
      name: 'Country × impact-area matrix', org: 'How Cooked? scoring of World Bank Open Data (WDI) + local climate projections',
      url: 'https://data.worldbank.org/', status: 'ok',
      detail: `${prof.name} (${prof.iso3 || 'n/a'}; ${prof.income}; ${prof.region}) — ${cov.countryAxes} of ${cov.totalAxes} axes use country-specific indicator baselines, ${cov.proxyAxes} use income/region proxies. Country indicator coverage ${Math.round((prof.dataCoverage || 0) * 100)}%${prof.indicatorsYearRange ? `, indicator years ${prof.indicatorsYearRange}` : ''}. Matrix built ${axisMatrix.generatedAt || 'Dec 2026'}. Scores: ${axesTxt}. Static country baseline scores are screening indices (0–100, higher = more exposed / lower capacity); the per-axis cards layer the selected pathway, year and local projections on top. No country-specific death toll is invented for places without a documented local heat-health model.`,
    });
  }
  r.push({
    name: 'Boundaries and place names', org: 'Natural Earth',
    url: 'https://www.naturalearthdata.com/', status: 'ok',
    detail: `Country lookup and nearest populated place from Natural Earth 1:50m admin-0 and 1:10m populated places.`,
  });
  return r;
}
