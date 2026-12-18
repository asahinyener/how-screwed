import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIO_META, interpSeries, windowForYear } from './grid.js';
import {
  heatScore, dryScore, wetScore, waterStressScore, waterStressLabel,
  coastalScore, scoreTier, hazardLevel, round1, round2, interp,
} from './scoring.js';
import { lookupMigration } from './migration.js';
import { lookupExtreme } from './extreme.js';
import { lookupCrossBorder } from './crossborder.js';
import { buildSystemic, buildHumanToll, buildCooked, warmingFor } from './cooked.js';
import { buildAxisMatrix } from './axes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const slrData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'reference', 'ar6_global_slr.json'), 'utf8'));

const SCENARIO_ORDER = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const ANCHOR_YEARS = [2030, 2050, 2070, 2090];
const BASELINE_YEAR = 2005;

// Effective weights for the 0-100 direct local physical hazard index (local only).
// Without a coastal-exposure result: heat .37 + dry .25 + water .16 + wet .22 = 1.
// With coastal exposure: scale those four by .85 and add coastal .15.
// 65% weighted average + 35% worst hazard, so one severe threat is not diluted.
const BASE_WEIGHTS = { heat: 0.353, dry: 0.235, water: 0.2, wet: 0.212 };
const COASTAL_WEIGHT = 0.15;
const WORST_BLEND = 0.35;

export function slrAt(scenario, year) {
  const total = slrData?.[scenario]?.total || slrData?.ssp370?.total;
  const years = total.year;
  const y = Math.max(years[0], Math.min(2100, Number(year)));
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
  };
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

export function aqueductStressAt(aqueduct, scenario, year) {
  if (!aqueduct?.ok) return null;
  const base = aqueduct.baseline?.bwsRaw ?? null;
  const pick = { ssp126: ['opt'], ssp245: ['opt', 'bau'], ssp370: ['bau'], ssp585: ['pes'] }[scenario] || ['bau'];
  const getAvg = (yk) => {
    const vals = pick.map((s) => aqueduct.future?.[s]?.[yk]?.raw).filter((v) => v !== null && v !== undefined);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };
  const anchors = [
    [2025, base],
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
    wriScenario: pick.length > 1 ? 'midpoint of optimistic + business-as-usual' : { opt: 'optimistic', bau: 'business-as-usual', pes: 'pessimistic' }[pick[0]],
  };
}

const pillarsCache = new WeakMap();
/** Compute every hazard pillar and raw metric for one (scenario, year), memoized per research bundle. */
export function computePillars(bundle, scenario, year, { withUncertainty = false } = {}) {
  const yy = Number(year);
  let byBundle = pillarsCache.get(bundle);
  if (!byBundle) { byBundle = new Map(); pillarsCache.set(bundle, byBundle); }
  const key = `${scenario}|${yy}|${withUncertainty ? 1 : 0}`;
  if (byBundle.has(key)) return byBundle.get(key);
  const res = computePillarsRaw(bundle, scenario, yy, withUncertainty);
  if (byBundle.size > 1200) byBundle.delete(byBundle.keys().next().value);
  byBundle.set(key, res);
  return res;
}

function computePillarsRaw(bundle, scenario, y, withUncertainty) {
  const med = (v) => climateValue(bundle, v, 'median', scenario, y);
  const base = (v) => climateBase(bundle, v, 'median');
  const pct = (v, p) => climateValue(bundle, v, p, scenario, y);

  // --- Heat ---
  const hd30 = med('hd30'), hd35 = med('hd35'), hd40 = med('hd40'), tr = med('tr'), hi35 = med('hi35'), hi39 = med('hi39'), tas = med('tas');
  const baseHd30 = base('hd30'), baseHd35 = base('hd35'), baseHd40 = base('hd40'), baseTr = base('tr'), baseHi35 = base('hi35'), baseHi39 = base('hi39'), baseTas = base('tas');
  const heat = heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35 });
  let heatLow = null, heatHigh = null;
  if (withUncertainty) {
    heatLow = heatScore({
      hd35: pct('hd35', 'p10'), hd40: pct('hd40', 'p10'), tr, hi35: pct('hi35', 'p10'), hi39: pct('hi39', 'p10'), baseHd35,
    });
    heatHigh = heatScore({
      hd35: pct('hd35', 'p90'), hd40: pct('hd40', 'p90'), tr, hi35: pct('hi35', 'p90'), hi39: pct('hi39', 'p90'), baseHd35,
    });
  }

  // --- Dry ---
  const spei12 = med('spei12'), cdd = med('cdd'), pr = med('pr');
  const baseSpei = base('spei12'), baseCdd = base('cdd'), basePr = base('pr');
  const dry = dryScore({ spei12, cdd, pr, basePr });
  let dryLow = null, dryHigh = null;
  if (withUncertainty) {
    dryLow = dryScore({ spei12: pct('spei12', 'p90'), cdd: pct('cdd', 'p10'), pr: pct('pr', 'p90'), basePr });
    dryHigh = dryScore({ spei12: pct('spei12', 'p10'), cdd: pct('cdd', 'p90'), pr: pct('pr', 'p10'), basePr });
  }

  // --- Wet / rain-flood ---
  const rx5day = med('rx5day'), rx1day = med('rx1day');
  const baseRx5 = base('rx5day'), baseRx1 = base('rx1day');
  const wet = wetScore({ rx5day, rx1day, baseRx5day: baseRx5, baseRx1day: baseRx1 });
  let wetLow = null, wetHigh = null;
  if (withUncertainty) {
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
  const coastalApplicable = Boolean(nearCoast && lowEnough);
  const slr = slrAt(scenario, y);
  const slr2025 = slrAt(scenario, 2025);
  const slr2050 = slrAt(scenario, 2050);
  const slr2100 = slrAt(scenario, 2100);
  let coastal = null;
  if (coastalApplicable) {
    const c = coastalScore({
      elevation: elev,
      coastDistKm: dist,
      slrMedianM: slr.median,
      slrHighM: slr.high,
      aqueductCfrScore: bundle.aqueduct?.baseline?.cfrScore ?? null,
    });
    coastal = { applicable: true, ...c };
  } else {
    coastal = { applicable: false, score: null };
  }

  // --- Weighted overall ---
  const pillars = { heat, dry, wet, water: water ? water.score : null, coastal: coastal.applicable ? coastal.score : null };
  const weights = {};
  let rawW = { ...BASE_WEIGHTS };
  if (coastal.applicable) {
    rawW = { heat: rawW.heat * (1 - COASTAL_WEIGHT), dry: rawW.dry * (1 - COASTAL_WEIGHT), water: rawW.water * (1 - COASTAL_WEIGHT), wet: rawW.wet * (1 - COASTAL_WEIGHT), coastal: COASTAL_WEIGHT };
  }
  const activeKeys = Object.keys(rawW).filter((k) => pillars[k] !== null && pillars[k] !== undefined);
  const sumW = activeKeys.reduce((s, k) => s + rawW[k], 0) || 1;
  let weightedAvg = 0;
  let worstPillar = 0;
  for (const k of activeKeys) {
    weights[k] = rawW[k] / sumW;
    weightedAvg += weights[k] * pillars[k];
    worstPillar = Math.max(worstPillar, pillars[k]);
  }
  const combine = (avg, worst) => round2((1 - WORST_BLEND) * avg + WORST_BLEND * worst);
  const overall = combine(weightedAvg, worstPillar);
  const worstKey = activeKeys.reduce((best, k) => (pillars[k] > (pillars[best] ?? -1) ? k : best), activeKeys[0]);

  let overallLow = null, overallHigh = null;
  let lowAvg = 0, highAvg = 0, lowWorst = 0, highWorst = 0;
  if (withUncertainty) {
    const lowP = { heat: heatLow, dry: dryLow, wet: wetLow, water: pillars.water, coastal: pillars.coastal };
    const highP = { heat: heatHigh, dry: dryHigh, wet: wetHigh, water: pillars.water, coastal: pillars.coastal };
    for (const k of activeKeys) {
      lowAvg += weights[k] * (lowP[k] ?? pillars[k] ?? 0);
      highAvg += weights[k] * (highP[k] ?? pillars[k] ?? 0);
      lowWorst = Math.max(lowWorst, lowP[k] ?? pillars[k] ?? 0);
      highWorst = Math.max(highWorst, highP[k] ?? pillars[k] ?? 0);
    }
    overallLow = combine(lowAvg, lowWorst);
    overallHigh = combine(highAvg, highWorst);
  }

  const landScore = round2(0.65 * (0.40 * heat + 0.35 * dry + 0.25 * wet) + 0.35 * Math.max(heat, dry, wet));

  return {
    year: y, scenario,
    heat: {
      score: heat, low: heatLow, high: heatHigh,
      raw: { hd30, hd35, hd40, tr, hi35, hi39, tas, baseHd30, baseHd35, baseHd40, baseTr, baseHi35, baseHi39, baseTas },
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
    slr: { target: slr, slr2025, slr2050, slr2100 },
    pillars, weights, overall, overallLow, overallHigh, weightedAvg: round2(weightedAvg), worstPillar: round2(worstPillar), worstKey, landScore,
  };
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
function pctChange(future, base) {
  if (future === null || future === undefined || !base || Math.abs(base) < 1e-9) return null;
  return ((future - base) / Math.abs(base)) * 100;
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

function buildHazards(p, bundle, scenario, year, scenarioName) {
  const g = bundle.geo;
  const h = p.heat.raw, d = p.dry.raw, w = p.wet.raw;
  const slr = p.slr;
  const basePr = d.basePr;
  const prepDeltaPct = pctChange(d.pr, basePr);
  const rx5Pct = pctChange(w.rx5day, w.baseRx5);
  const C = p.coastal;

  // ----- HEAT -----
  const heatStats = [
    statistic({ key: 'hd30', label: 'Days above 30°C', value: h.hd30, base: h.baseHd30, unit: 'days/yr', decimals: 0, range: p.heat.range?.hd30 }),
    statistic({ key: 'hd35', label: 'Days above 35°C', value: h.hd35, base: h.baseHd35, unit: 'days/yr', decimals: 0, range: p.heat.range?.hd35 }),
    statistic({ key: 'hd40', label: 'Days above 40°C', value: h.hd40, base: h.baseHd40, unit: 'days/yr', decimals: 0, range: p.heat.range?.hd40 }),
    statistic({ key: 'hi35', label: 'Days that feel ≥35°C', value: h.hi35, base: h.baseHi35, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi35, note: 'NOAA heat index' }),
    statistic({ key: 'hi39', label: 'Days that feel ≥39°C', value: h.hi39, base: h.baseHi39, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi39, note: 'NOAA heat index' }),
    statistic({ key: 'tr', label: 'Tropical nights (≥20°C)', value: h.tr, base: h.baseTr, unit: 'nights/yr', decimals: 0 }),
    statistic({ key: 'tas', label: 'Average temperature', value: h.tas, base: h.baseTas, unit: '°C', decimals: 1 }),
  ];
  const heatLevel = hazardLevel(p.heat.score);
  const humid = h.hi39 >= 15 || h.hi35 >= 60;
  const useHumidStat = h.hi35 > h.hd35 + 10 && h.hi35 >= 15;
  const useHd40Stat = !useHumidStat && (h.hd40 ?? 0) >= 15;
  const obsL = bundle.observed?.ok ? bundle.observed.latest : null;
  const obsLine = obsL && obsL.days35 > (h.hd35 ?? 0) && obsL.days >= 200
    ? ` Reality check: reanalysis already recorded ${obsL.days35} days ≥35°C here in ${obsL.year}${obsL.ytd ? ` (to ${obsL.lastDate})` : ''}, above this median path.`
    : '';
  let heatMechanism;
  if (humid && p.heat.score >= 30) {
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
      ? { value: h.hi35, base: h.baseHi35, unit: 'days/yr', label: `that feel at least 35°C by ${year}`, what: 'days that feel like 35°C or hotter' }
      : useHd40Stat
      ? { value: h.hd40, base: h.baseHd40, unit: 'days/yr', label: `above 40°C by ${year}`, what: 'days above 40°C' }
      : { value: h.hd30, base: h.baseHd30, unit: 'days/yr', label: `above 30°C by ${year}`, what: 'days above 30°C' },
    stats: heatStats,
    mechanism: heatMechanism,
    evidenceNote: p.heat.low !== null ? `CMIP6 multi-model spread: ${fmtNum(p.heat.low)}–${fmtNum(p.heat.high)}/100 for this hazard. Based on daily maximum temperature, heat index and overnight minimums. Median projections are 20-year averages, not single-year forecasts.` : null,
  };

  // ----- DRY -----
  const dryStats = [
    statistic({ key: 'spei12', label: 'SPEI-12 drought index', value: d.spei12, base: d.baseSpei, unit: '', decimals: 2, range: p.dry.range?.spei12, note: 'More negative = drier' }),
    statistic({ key: 'cdd', label: 'Longest dry spell', value: d.cdd, base: d.baseCdd, unit: 'days/yr', decimals: 0, range: p.dry.range?.cdd }),
    statistic({ key: 'pr', label: 'Annual rainfall', value: d.pr, base: basePr, unit: 'mm/yr', decimals: 0, range: p.dry.range?.pr, percentChange: prepDeltaPct }),
  ];
  const dryLevel = hazardLevel(p.dry.score);
  let dryMechanism;
  const prLoss = prepDeltaPct !== null && prepDeltaPct < -2 ? `annual rainfall slips ${fmtNum(Math.abs(prepDeltaPct))}% (${fmtNum(basePr)} → ${fmtNum(d.pr)} mm)` : `annual rainfall changes ${prepDeltaPct === null ? 'little' : signed(prepDeltaPct, 0) + '%'} (${fmtNum(basePr)} → ${fmtNum(d.pr)} mm)`;
  if (p.dry.score >= 45) {
    dryMechanism = `The atmosphere pulls harder on the land. By ${year}, SPEI-12 drops to ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}); below −1 is drought territory and below −1.5 is severe. ${prLoss.charAt(0).toUpperCase() + prLoss.slice(1)}, and dry spells run up to ${fmtNum(d.cdd)} days. Soils, rivers and reservoirs refill less reliably, and heat makes the same rainfall go less far.`;
  } else if (p.dry.score >= 22) {
    dryMechanism = `Drying is a secondary but real stress. SPEI-12 falls to ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}), ${prLoss}, and the longest dry spell reaches ${fmtNum(d.cdd)} days. Expect more years that tip into agricultural or reservoir drought.`;
  } else {
    dryMechanism = `Drying is not the main story here. SPEI-12 stays near ${fmtNum(d.spei12, 2)} (from ${fmtNum(d.baseSpei, 2)}), ${prLoss}; the longest dry spell averages ${fmtNum(d.cdd)} days. Water stress below is about demand, not just rainfall.`;
  }
  const dry = {
    key: 'dry', title: 'Drying', score: p.dry.score, low: p.dry.low, high: p.dry.high, level: dryLevel,
    headline: hazardHeadline('dry', p.dry.score),
    bigStat: { value: d.spei12, base: d.baseSpei, unit: '', label: `SPEI-12 drought index by ${year}`, decimals: 2 },
    stats: dryStats,
    mechanism: dryMechanism,
    evidenceNote: p.dry.low !== null ? `SPEI-12 combines rainfall, temperature and evaporation demand; it is standardized to local conditions. Model spread for this hazard: ${fmtNum(p.dry.low)}–${fmtNum(p.dry.high)}/100.` : null,
  };

  // ----- WATER -----
  const water = p.water;
  const wb = bundle.aqueduct?.baseline;
  const waterLevel = water ? hazardLevel(water.score) : 'No data';
  const waterStats = water ? [
    statistic({ key: 'bws', label: 'Withdrawals vs. renewable supply', value: water.ratio * 100, base: water.baselineRatio !== null ? water.baselineRatio * 100 : null, unit: '%', decimals: 0, note: 'WRI Aqueduct sub-basin' }),
    ...(wb?.cfrLabel ? [statistic({ key: 'cfr', label: 'Coastal flood risk (Aqueduct)', value: null, base: null, unit: '', decimals: 0, note: wb.cfrLabel })] : []),
  ] : [];
  let waterMechanism;
  if (water) {
    const pctBase = water.baselineRatio !== null ? fmtNum(water.baselineRatio * 100) : '—';
    waterMechanism = `This is a demand-and-supply squeeze, not just a dry year. WRI Aqueduct puts this sub-basin (HYBAS ${bundle.aqueduct?.pfafId ?? '—'}) at ${fmtNum(water.ratio * 100)}% water stress around ${year}: withdrawals are projected to equal ${fmtNum(water.ratio * 100)}% of renewable surface and groundwater supply, versus ${pctBase}% in the recent baseline. Above 40% is high; above 80% is extremely high. Aqueduct maps this basin as "${water.label}" under its ${water.wriScenario} pathway.`;
  } else {
    waterMechanism = `WRI Aqueduct did not return a basin result for this point, so water stress is left out of the score here rather than guessed.`;
  }
  const waterHazard = {
    key: 'water', title: 'Water stress', score: p.water?.score ?? null, low: null, high: null, level: waterLevel,
    headline: hazardHeadline('water', p.water?.score ?? 0),
    bigStat: water ? { value: water.ratio * 100, base: water.baselineRatio !== null ? water.baselineRatio * 100 : null, unit: '%', label: `of renewable supply withdrawn around ${year}` } : null,
    stats: waterStats,
    label: water?.label || 'No Aqueduct data',
    baselineLabel: water?.baselineLabel || (wb?.bwsLabel || 'No data'),
    mechanism: waterMechanism,
    evidenceNote: `WRI Aqueduct 4.0: ratio of total withdrawals to available renewable surface and groundwater in the HydroBASINS level-6 sub-basin. Baseline is 1979–2019; projections are 2030 (2015–2045), 2050 (2035–2065) and 2080 (2065–2095).`,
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
  if (p.wet.score >= 40) {
    wetMechanism = `Rain arrives in heavier bursts. By ${year}, the heaviest 5-day rainfall rises to ${fmtNum(w.rx5day)} mm (${signed(rx5Pct, 0)}% vs. ${fmtNum(w.baseRx5)} mm in 1995–2014) and the heaviest day reaches ${fmtNum(w.rx1day)} mm. A warmer atmosphere holds roughly 7% more moisture per °C, so downpours intensify even where annual totals don't. WRI Aqueduct rates riverine flood risk here as "${baseCfr}". ${riverLine}`;
  } else if (p.wet.score >= 22) {
    wetMechanism = `Rainfall extremes edge up: the heaviest 5-day rain reaches ${fmtNum(w.rx5day)} mm (${signed(rx5Pct, 0)}% vs. ${fmtNum(w.baseRx5)} mm) and the heaviest day ${fmtNum(w.rx1day)} mm by ${year}. That is enough to overload drains, culverts and small rivers in the right storm. WRI Aqueduct rates riverine flood risk "${baseCfr}". ${riverLine}`;
  } else {
    wetMechanism = `Rainfall extremes are not the headline here: the heaviest 5-day rain changes ${signed(rx5Pct, 0)}% to ${fmtNum(w.rx5day)} mm and the heaviest day is ${fmtNum(w.rx1day)} mm by ${year}. Local flash floods can still happen — global models cannot see your street's drains. WRI Aqueduct rates riverine flood risk "${baseCfr}". ${riverLine}`;
  }
  const wet = {
    key: 'wet', title: 'Rain & rivers', score: p.wet.score, low: p.wet.low, high: p.wet.high, level: wetLevel,
    headline: hazardHeadline('wet', p.wet.score),
    bigStat: { value: w.rx5day, base: w.baseRx5, unit: 'mm', label: `heaviest 5-day rain by ${year}` },
    stats: wetStats,
    mechanism: wetMechanism,
    evidenceNote: p.wet.low !== null ? `Rain-flood hazard combines 5-day and 1-day rainfall extremes with their amplification. Model spread: ${fmtNum(p.wet.low)}–${fmtNum(p.wet.high)}/100. Pluvial (street) flooding is not directly modelled.` : null,
  };

  // ----- COASTAL -----
  const slrT = slr.target;
  let coastal;
  if (C.applicable) {
    const coastalLevel = hazardLevel(C.score);
    const cStats = [
      statistic({ key: 'slr', label: `Global sea level by ${year}`, value: slrT.median, base: null, unit: 'm vs 1995–2014', decimals: 2, range: [slrT.low, slrT.high] }),
      statistic({ key: 'slr2100', label: 'Global sea level by 2100', value: slr.slr2100.median, base: null, unit: 'm vs 1995–2014', decimals: 2, range: [slr.slr2100.low, slr.slr2100.high] }),
      statistic({ key: 'elev', label: 'Elevation at this point', value: g.elevationM, base: null, unit: 'm above sea level', decimals: 0, note: g.elevationM === null ? 'Elevation lookup unavailable' : 'Open-Meteo 90 m DEM' }),
      statistic({ key: 'coastDist', label: 'Distance to coast', value: g.coastDistKm, base: null, unit: 'km', decimals: 1, note: 'Approximate' }),
    ];
    const cfrText = wb?.cfrLabel ? `WRI Aqueduct rates coastal flood risk in this basin as "${wb.cfrLabel}".` : '';
    const elevText = g.elevationM === null ? 'Elevation could not be retrieved for this point.' : `This point sits about ${fmtNum(g.elevationM)} m above sea level and roughly ${fmtNum(g.coastDistKm, 1)} km from the coast.`;
    const mechanism = `Sea-level rise lifts the baseline for every high tide and storm surge, so the flood that used to be rare comes more often. ${elevText} Under ${scenarioName} (${SCENARIO_META[scenario]?.code}), global mean sea level is projected at +${fmtNum(slrT.median, 2)} m by ${year} (likely range ${fmtNum(slrT.low, 2)}–${fmtNum(slrT.high, 2)} m) and +${fmtNum(slr.slr2100.median, 2)} m by 2100 vs. 1995–2014. ${cfrText} This is a screening flag, not a property-level flood map: local subsidence, sea walls, storm surge, tides and street elevation are not resolved.`;
    coastal = {
      key: 'coastal', title: 'Coastal exposure', score: C.score, low: null, high: null, level: coastalLevel,
      headline: hazardHeadline('coastal', C.score),
      bigStat: { value: slrT.median, base: null, unit: 'm', label: `global sea-level rise by ${year}`, decimals: 2 },
      stats: cStats,
      mechanism,
      components: { elevation: C.elevScore, proximity: C.proxScore, aqueduct: C.cfrScore, seaLevel: C.slrScore },
      evidenceNote: `Coastal exposure combines elevation, distance to coast, sea-level rise and WRI's coastal flood risk. It is a coarse screening flag and only applies within 50 km of the coast and at ≤50 m elevation. Low-lying neighborhoods of a higher-elevation city are not captured.`,
    };
  } else {
    const dist = g.coastDistKm;
    const elev = g.elevationM;
    let why;
    if (dist !== null && dist !== undefined && dist > 50) why = `This point is about ${fmtNum(dist, 0)} km inland`;
    else if (elev !== null && elev !== undefined && elev > 50) why = `This point sits about ${fmtNum(elev, 0)} m above sea level (${fmtNum(dist, 0)} km from the coast)`;
    else why = 'This point is not in the low-lying coastal band';
    coastal = {
      key: 'coastal', title: 'Coastal exposure', score: null, low: null, high: null, level: 'Not applicable', applicable: false,
      headline: 'Not a direct coastal-flood hotspot at this point',
      bigStat: { value: slrT.median, base: null, unit: 'm', label: `global sea-level rise by ${year}`, decimals: 2 },
      stats: [
        statistic({ key: 'slr', label: `Global sea level by ${year}`, value: slrT.median, base: null, unit: 'm vs 1995–2014', decimals: 2, range: [slrT.low, slrT.high] }),
        statistic({ key: 'slr2100', label: 'Global sea level by 2100', value: slr.slr2100.median, base: null, unit: 'm vs 1995–2014', decimals: 2, range: [slr.slr2100.low, slr.slr2100.high] }),
      ],
      mechanism: `${why}, so direct sea-level flooding is not counted in this point's score. Global mean sea level still rises +${fmtNum(slrT.median, 2)} m by ${year} and +${fmtNum(slr.slr2100.median, 2)} m by 2100 under ${scenarioName} vs. 1995–2014 — which matters for coastal supply chains, ports, migration and any low-lying neighborhoods you care about.`,
      components: null,
      evidenceNote: `Coastal exposure is scored only for low-lying points within 50 km of the coast; the global sea-level rise shown is the IPCC AR6 global mean projection.`,
    };
  }

  return { heat, dry, water: waterHazard, wet, coastal };
}

function buildSummary({ meta, p, hazards, bundle, migration }) {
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
    coastal: () => `By ${y}, global sea level is up +${fmtNum(p.slr.target.median, 2)} m and ${place} sits on low coastal land (~${fmtNum(bundle.geo.elevationM)} m elevation, ~${fmtNum(bundle.geo.coastDistKm, 1)} km from the sea).`,
  };
  const first = leadByKey[topKeys[0]]?.() || `By ${y}, ${place} faces a changing climate.`;
  const secondKey = topKeys[1];
  let second = '';
  if (secondKey === 'heat') {
    if (p.pillars.heat >= 30) second = `On top of that, heat is no small matter: ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.hi35)} days that feel at least 35°C a year by ${y}.`;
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
  let people = '';
  if (migration?.covered && migration.local?.found && migration.local.dir !== 'low') {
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
  const verdictShort = {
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
  return SCENARIO_ORDER.map((key) => {
    const p = computePillars(bundle, key, year);
    return {
      key, ...SCENARIO_META[key],
      score: p.overall, heat: p.heat.score, dry: p.dry.score, wet: p.wet.score,
      water: p.water?.score ?? null, coastal: p.coastal.applicable ? p.coastal.score : null,
      hd35: p.heat.raw.hd35, hd40: p.heat.raw.hd40, hi39: p.heat.raw.hi39,
      selected: key === scenario,
      tier: scoreTier(p.overall),
    };
  });
}

export function buildBreakdown(p) {
  const meta = {
    heat: 'Heat', dry: 'Drying', water: 'Water stress', wet: 'Rain & rivers', coastal: 'Coastal exposure',
  };
  const keys = Object.keys(p.weights);
  const worst = p.worstKey;
  return keys.map((k) => ({
    key: k, label: meta[k],
    score: p.pillars[k],
    weight: Math.round(p.weights[k] * 100) / 100,
    weightPct: Math.round(p.weights[k] * 100),
    points: round1((1 - WORST_BLEND) * p.weights[k] * (p.pillars[k] ?? 0) + (k === worst ? WORST_BLEND * (p.pillars[k] ?? 0) : 0)),
    level: hazardLevel(p.pillars[k]),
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
    for (const th of [0.25, 0.5, 0.75, 1.0]) {
      let cross = null;
      for (let y = 2025; y <= 2100; y++) {
        const s = slrAt(sc, y).median;
        if (s >= th) { cross = { y, s }; break; }
      }
      if (cross) {
        pts.push({
          id: `slr-${th}`, group: 'slr', pillar: 'coastal', year: cross.y, already: cross.y === 2025,
          title: `Global sea level rise passes +${th.toFixed(2)} m`,
          metric: 'Global mean sea level', threshold: th, value: round2(cross.s), unit: 'm', decimals: 2,
          thresholdText: `≥ ${th} m`, because: `Because ocean warming and land-ice melt are raising global mean sea level (vs. 1995–2014). At this point (~${fmtNum(geoElev(bundle), 0)} m elevation, ~${fmtNum(bundle.geo.coastDistKm, 1)} km from the coast), every centimetre lifts the baseline for tides and storm surge; local subsidence can make it worse.`,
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
            const slrY = slrAt(sc, y);
            chapters.push({
              id: `story-coastal-${y}-${lv}`, kind: 'level', pillar: 'coastal', year: y, already: true, tailOnly: false,
              title: `Coastal flooding is already ${desc}`, metricLine: `Coastal exposure score ${Math.round(score)}/100`, detail: `At ~${fmtNum(geo.elevationM)} m elevation and ~${fmtNum(geo.coastDistKm, 1)} km from the coast, global sea level is +${fmtNum(slrY.median, 2)} m vs. 1995–2014 by ${y} (likely ${fmtNum(slrY.low, 2)}–${fmtNum(slrY.high, 2)} m). That lifts the baseline for tides and storm surge; local subsidence and defences are not resolved.`, level: lv,
            });
          }
          prev.coastal = lv;
        } else if (lv !== prev.coastal) {
          if (LEVEL_ORDER[lv] > LEVEL_ORDER[prev.coastal] && LEVEL_ORDER[lv] >= LEVEL_ORDER.High) {
            const desc = lv === 'High' ? 'a serious exposure' : lv === 'Extreme' ? 'an extreme exposure' : 'a severe exposure';
            const slrY = slrAt(sc, y);
            chapters.push({
              id: `story-coastal-${y}-${lv}`, kind: 'level', pillar: 'coastal', year: y, already: false, tailOnly: false,
              title: `Coastal flooding becomes ${desc}`, metricLine: `Coastal exposure score ${Math.round(score)}/100`, detail: `At ~${fmtNum(geo.elevationM)} m elevation and ~${fmtNum(geo.coastDistKm, 1)} km from the coast, global sea level is +${fmtNum(slrY.median, 2)} m vs. 1995–2014 by ${y} (likely ${fmtNum(slrY.low, 2)}–${fmtNum(slrY.high, 2)} m). That lifts the baseline for tides and storm surge; local subsidence and defences are not resolved.`, level: lv,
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

function buildObserved(bundle, p, meta) {
  const obs = bundle.observed;
  if (!obs?.ok) {
    return {
      ok: false,
      source: obs?.source || 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: obs?.url || 'https://open-meteo.com/en/docs/historical-weather-api',
      error: obs?.error || 'not available',
      note: 'Recent observed heat check unavailable for this point — the projection is shown without a reality check.',
    };
  }
  const latest = obs.latest;
  const completeYears = (obs.years || []).filter((r) => !r.ytd && r.days >= 330);
  const compare = latest && latest.days >= 200 ? latest : completeYears[completeYears.length - 1] || latest;
  const med = (v) => p.heat.raw?.[v] ?? null;
  const p90 = (v) => p.heat.range?.[v]?.[1] ?? null;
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
  const when = compare ? `${compare.year}${compare.ytd ? ` (to ${compare.lastDate})` : ''}` : 'recent years';
  let alert = null;
  let alertLevel = 'ok';
  if (exceeds.length) {
    alertLevel = 'warn';
    const h35 = exceeds.find((r) => r.key === 'hd35') || exceeds.find((r) => r.key === 'hd40') || exceeds[0];
    const verb = compare?.ytd ? 'has already recorded' : 'recorded';
    const against = h35.projectedMedian !== null ? ` — above the ${meta.year} ${meta.scenarioCode} median projection of ${fmtNum(h35.projectedMedian, 0)}` : '';
    alert = `${compare?.year ?? 'Recent years'} ${verb} ${h35.observed} ${h35.label.replace('Days ', 'days ')}${against}. The median is not a ceiling.`;
  } else if (compare) {
    const h35 = rows.find((r) => r.key === 'hd35');
    const top = rows.find((r) => r.key === 'hd30');
    alert = `Recent observed heat (${when}) is still within the ${meta.year} median path — but the median is not a ceiling: the 90th-percentile model path reaches ${fmtNum(h35.projectedHotTail, 0)} days ≥35°C${top.projectedHotTail !== null ? ` and ${fmtNum(top.projectedHotTail, 0)} days ≥30°C` : ''}.`;
  }
  return {
    ok: true,
    source: obs.source,
    url: obs.url,
    fetchedAt: obs.fetchedAt,
    gridNote: obs.gridNote,
    years: obs.years || [],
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
      year: meta.year, scenarioCode: meta.scenarioCode,
      hd30: med('hd30'), hd30P90: p90('hd30'),
      hd35: med('hd35'), hd35P90: p90('hd35'),
      hd40: med('hd40'), hd40P90: p90('hd40'),
    },
    why: [
      'Projection numbers are 20-year multi-model medians, not a forecast for one summer.',
      'The 0.5° grid smooths away city heat islands, valleys and foehn winds, so local thermometers often run hotter.',
      'The median hides the hotter half of model spread — look at the 90th-percentile (p90) hot tail.',
      'A 35°C cut-off misses many uncomfortably hot days; we also show ≥30°C and recent observed ≥33°C.',
    ],
    note: 'Observed counts are from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, ~9–25 km grid), not a city-centre weather station. A single year is weather, not climate; compare it with the 20-year projection and the model range.',
  };
}

export function synthesizeReport(bundle, { year, scenario, name, workflow = [] }) {
  const y = Math.max(2025, Math.min(2100, Math.round(Number(year) || 2050)));
  const sc = SCENARIO_ORDER.includes(scenario) ? scenario : 'ssp370';
  const sm = SCENARIO_META[sc];
  const win = interpolationInfo(y);
  const p = computePillars(bundle, sc, y, { withUncertainty: true });
  const geo = bundle.geo;
  const place = name || geo.name;
  const meta = {
    place, country: geo.country || '', year: y, scenario: sc, scenarioName: sm.name, scenarioCode: sm.code, scenarioBlurb: sm.blurb,
    windowLabel: win.windowLabel, windowCenter: win.center, interpolated: win.interpolated,
    generatedAt: new Date().toISOString(), dataVersion: '2026-12',
    lat: geo.lat, lon: geo.lon, warmingC: warmingFor(sc, y),
  };
  const tier = scoreTier(p.overall);
  const observed = buildObserved(bundle, p, meta);
  const hazards = buildHazards(p, bundle, sc, y, sm.name);
  const migration = lookupMigration({ lat: geo.lat, lon: geo.lon, iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: y, scenario: sc });
  migration.crossBorder = lookupCrossBorder({ iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: y, scenario: sc });
  const extreme = lookupExtreme({ bundle, geo, year: y, scenario: sc });
  const thresholds = buildThresholds(bundle, sc, y, p);
  const systemic = buildSystemic({ bundle, meta, p, extreme });
  const humanToll = buildHumanToll({ bundle, meta, p, systemic });
  const cooked = buildCooked({ p, meta, systemic, humanToll });
  const axisMatrix = buildAxisMatrix({ bundle, meta, p, hazards, extreme, migration, systemic, humanToll });
  const progression = buildProgression({ bundle, meta, p, thresholds, extreme, migration, cooked });
  const summary = buildSummary({ meta, p, hazards, bundle, migration });
  const timeline = buildTimeline(bundle, sc, y);
  const scenarios = buildScenarios(bundle, y, sc);
  const breakdown = buildBreakdown(p);
  const actions = buildActions({ p, hazards, summary, meta, bundle, migration, extreme, systemic, humanToll, axisMatrix });
  const receipts = buildReceipts(bundle, p, meta, migration, systemic, humanToll, axisMatrix);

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
        const names = { heat: 'heat', dry: 'drying', water: 'water stress', wet: 'rain & rivers', coastal: 'coastal exposure' };
        const w = Object.entries(p.weights).map(([k, v]) => `${names[k]} ${Math.round(v * 100)}%`).join(' · ');
        return `65% weighted blend + 35% worst-hazard penalty. Effective weights here: ${w}.${p.coastal.applicable ? '' : ' Coastal exposure is not scored at this point, so the other weights were renormalized.'}${p.pillars.water === null ? ' Water stress was unavailable and excluded from the blend.' : ''}`;
      })(),
    },
    summary,
    slr: {
      applicable: p.coastal.applicable, target: p.slr.target, rise2025: p.slr.slr2025.median,
      rise2050: p.slr.slr2050.median, rise2100: p.slr.slr2100, lowConfidenceNote: 'Low-likelihood, high-impact ice-sheet outcomes could push 2100 sea level close to 1.6 m under SSP5-8.5 (IPCC AR6).',
    },
    hazards,
    timeline,
    scenarios,
    gap: summary.gap,
    observed,
    migration,
    extreme,
    thresholds,
    progression,
    systemic,
    humanToll,
    cooked,
    axisMatrix,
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
        ? `The UK imports ~40% of food by value, 44% of food/feed/drink imports come from five countries, 18% of import volume enters via the Short Straits, and ~70% of fertiliser is imported.${shef} A temperate local climate is not a food-security all-clear. Support local food partnerships and emergency-food networks, map households vulnerable to price shocks, and ask your council for a food-supply and affordability plan that covers price spikes, critical inputs and cold-chain/processing single points of failure — not only local flooding. At national level the Public Accounts Committee (Dec 2026) called the UK alarmingly exposed and recommended a comprehensive food strategy, a severe food-supply disruption risk on the National Risk Register, and key food assets in the Critical National Infrastructure Knowledge Base.`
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

function buildReceipts(bundle, p, meta, migration, systemic, humanToll, axisMatrix) {
  const g = bundle.geo;
  const r = [];
  r.push({
    name: 'CMIP6 downscaled projections (0.25°)', org: 'World Bank Climate Change Knowledge Portal / NASA NEX-GDDP-CMIP6',
    url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
    detail: `Multi-model median, 10th and 90th percentile for ${meta.scenarioCode} and 1995–2014 baseline. Heat (including days >30°C), heat-index, SPEI-12, dry-spell and rainfall-extreme indices sampled from the 0.5° lattice around ${g.lat.toFixed(2)}°, ${g.lon.toFixed(2)}°${bundle.climate?.meta?.fallbackToLand ? ` — nearest land cell (${bundle.climate.meta.fallbackDeg} km away; the nearest 0.5° cell was water)` : ''}. Projection windows: 2020–2039, 2040–2059, 2060–2079, 2080–2099.`,
  });
  const obs = bundle.observed;
  if (obs?.ok) {
    const ol = obs.latest;
    const proj35 = p.heat.raw.hd35;
    const warnObs = ol && proj35 !== null && ol.days >= 200 && ol.days35 > proj35;
    r.push({
      name: 'Recent observed heat (reality check)', org: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api', status: 'ok',
      detail: `Daily maximum temperature at this point, ${obs.startDate} to ${obs.endDate}: ${ol.year}${ol.ytd ? ` (to ${ol.lastDate})` : ''} recorded ${ol.days30} days ≥30°C, ${ol.days33} ≥33°C, ${ol.days35} ≥35°C and ${ol.days40} ≥40°C; hottest day ${ol.max.toFixed(1)}°C.${obs.recentAvg ? ` ${obs.recentAvg.period} average: ${obs.recentAvg.days30} days ≥30°C, ${obs.recentAvg.days35} ≥35°C.` : ''}${warnObs ? ` Observed ${ol.year} days ≥35°C already exceed the ${meta.year} ${meta.scenarioCode} median projection (${fmtNum(proj35)}).` : ''} Reanalysis grid (~9–25 km), not a city-centre station; a single year is weather, not climate.`,
    });
  } else {
    r.push({
      name: 'Recent observed heat (reality check)', org: 'Open-Meteo Historical Weather API (ERA5 / best-match reanalysis)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api', status: 'warn',
      detail: `Observed heat lookup unavailable at query time (${obs?.error || 'no data'}); the report is shown without a reality check.`,
    });
  }
  r.push({
    name: 'Aqueduct 4.0 water risk', org: 'World Resources Institute (via Esri Living Atlas)',
    url: 'https://www.wri.org/aqueduct', status: bundle.aqueduct?.ok ? 'ok' : 'warn',
    detail: bundle.aqueduct?.ok
      ? `HydroBASINS level-6 sub-basin ${bundle.aqueduct.pfafId}: baseline water stress ${bundle.aqueduct.baseline?.bwsRaw !== null ? fmtNum(bundle.aqueduct.baseline?.bwsRaw * 100) + '%' : 'n/a'} (${bundle.aqueduct.baseline?.bwsLabel || '—'}); riverine flood risk "${bundle.aqueduct.baseline?.rfrLabel || '—'}"; coastal flood risk "${bundle.aqueduct.baseline?.cfrLabel || '—'}".`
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
    detail: `Global-mean sea level (relative to 1995–2014, medium confidence) for ${meta.scenarioCode}: ${fmtNum(p.slr.target.median, 2)} m median (${fmtNum(p.slr.target.low, 2)}–${fmtNum(p.slr.target.high, 2)} m likely range) around ${meta.year}. Local projections, vertical land motion and storm surge are not resolved in this screening tool.`,
  });
  r.push({
    name: 'Elevation', org: 'Open-Meteo Elevation API (Copernicus DEM 90 m)',
    url: 'https://open-meteo.com/en/docs/elevation-api', status: g.elevationM === null ? 'warn' : 'ok',
    detail: g.elevationM === null ? 'Elevation lookup unavailable; coastal exposure uses distance and Aqueduct only.' : `Point elevation ${fmtNum(g.elevationM)} m above sea level; approximate coast distance ${fmtNum(g.coastDistKm, 1)} km.`,
  });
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
      ? ` Local UK lens (illustrative scaling, not a forecast): ${loc.climateOnly.ratePer100k} per 100,000/yr ≈ ${Number(loc.climateOnly.annualDeaths ?? 0).toLocaleString('en-US')}/yr climate-only constant-population at ~${loc.warmingC.toFixed(1)}°C (Jenkins et al. 2022 warming-level relationship${loc.isSheffield ? ', scaled by Yorkshire & Humber / UK baseline ratio' : ''}); HECC 2023 RCP8.5 high-warming ageing-population reference stress test (nearest period): ${loc.ageingStress.ratePer100k} per 100,000/yr ≈ ${Number(loc.ageingStress.annualDeaths ?? 0).toLocaleString('en-US')}/yr${loc.ageingStress.rangeLow !== null && loc.ageingStress.rangeHigh !== null ? ` (range ${Number(loc.ageingStress.rangeLow).toLocaleString('en-US')}–${Number(loc.ageingStress.rangeHigh).toLocaleString('en-US')})` : ''}.`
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
    const axesTxt = axisMatrix.agents.map((a) => `${a.title} — ${a.score}/100 ${a.level} (${a.confidence}; ${a.basis})`).join('; ');
    r.push({
      name: 'Country × axis matrix & axis agents', org: 'HOW COOKED? axis agents on World Bank Open Data (WDI) + local climate projections',
      url: 'https://data.worldbank.org/', status: 'ok',
      detail: `${prof.name} (${prof.iso3 || 'n/a'}; ${prof.income}; ${prof.region}) — ${cov.countryAxes} of ${cov.totalAxes} axes use country-specific indicator baselines, ${cov.proxyAxes} use income/region proxies. Country indicator coverage ${Math.round((prof.dataCoverage || 0) * 100)}%${prof.indicatorsYearRange ? `, indicator years ${prof.indicatorsYearRange}` : ''}. Matrix built ${axisMatrix.generatedAt || 'Dec 2026'}. Agent findings: ${axesTxt}. Static country baseline scores are screening indices (0–100, higher = more exposed / lower capacity); the per-axis cards layer the selected pathway, year and local projections on top. No country-specific death toll is invented for places without a documented local heat-health model.`,
    });
  }
  r.push({
    name: 'Research council & fact-check synthesis', org: 'HOW COOKED? model fact-check synthesis (four research briefs + council review)',
    url: 'https://github.com/asahinyener/how-screwed/blob/main/research/COUNCIL_REVIEW.md', status: 'ok',
    detail: 'The systemic and human-toll layers and the full-picture verdict were added after four independent fact-check briefs (heat & health, tipping/systemic/mortality, food/water/supply chains, model red-team). research/COUNCIL_REVIEW.md records agreements, disagreements and final modelling decisions; the local physical index arithmetic is unchanged and labelled local-only.',
  });
  r.push({
    name: 'Boundaries and place names', org: 'Natural Earth',
    url: 'https://www.naturalearthdata.com/', status: 'ok',
    detail: `Country lookup and nearest populated place from Natural Earth 1:50m admin-0 and 1:10m populated places.`,
  });
  return r;
}
