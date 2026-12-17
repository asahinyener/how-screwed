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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const slrData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'reference', 'ar6_global_slr.json'), 'utf8'));

const SCENARIO_ORDER = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const ANCHOR_YEARS = [2030, 2050, 2070, 2090];
const BASELINE_YEAR = 2005;

// Effective weights for the 0-100 "Screwed Index".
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

/** Compute every hazard pillar and raw metric for one (scenario, year). */
export function computePillars(bundle, scenario, year, { withUncertainty = false } = {}) {
  const y = Number(year);
  const med = (v) => climateValue(bundle, v, 'median', scenario, y);
  const base = (v) => climateBase(bundle, v, 'median');
  const pct = (v, p) => climateValue(bundle, v, p, scenario, y);

  // --- Heat ---
  const hd35 = med('hd35'), hd40 = med('hd40'), tr = med('tr'), hi35 = med('hi35'), hi39 = med('hi39'), tas = med('tas');
  const baseHd35 = base('hd35'), baseHd40 = base('hd40'), baseTr = base('tr'), baseHi35 = base('hi35'), baseHi39 = base('hi39'), baseTas = base('tas');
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
      raw: { hd35, hd40, tr, hi35, hi39, tas, baseHd35, baseHd40, baseTr, baseHi35, baseHi39, baseTas },
      range: withUncertainty ? { hd35: [pct('hd35', 'p10'), pct('hd35', 'p90')], hd40: [pct('hd40', 'p10'), pct('hd40', 'p90')], hi35: [pct('hi35', 'p10'), pct('hi35', 'p90')], hi39: [pct('hi39', 'p10'), pct('hi39', 'p90')] } : null,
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
      Low: 'Heat stays manageable — relative to today',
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
    statistic({ key: 'hd35', label: 'Days above 35°C', value: h.hd35, base: h.baseHd35, unit: 'days/yr', decimals: 0, range: p.heat.range?.hd35 }),
    statistic({ key: 'hd40', label: 'Days above 40°C', value: h.hd40, base: h.baseHd40, unit: 'days/yr', decimals: 0, range: p.heat.range?.hd40 }),
    statistic({ key: 'hi35', label: 'Days that feel ≥35°C', value: h.hi35, base: h.baseHi35, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi35, note: 'NOAA heat index' }),
    statistic({ key: 'hi39', label: 'Days that feel ≥39°C', value: h.hi39, base: h.baseHi39, unit: 'days/yr', decimals: 0, range: p.heat.range?.hi39, note: 'NOAA heat index' }),
    statistic({ key: 'tr', label: 'Tropical nights (≥20°C)', value: h.tr, base: h.baseTr, unit: 'nights/yr', decimals: 0 }),
    statistic({ key: 'tas', label: 'Average temperature', value: h.tas, base: h.baseTas, unit: '°C', decimals: 1 }),
  ];
  const heatLevel = hazardLevel(p.heat.score);
  const humid = h.hi39 >= 15 || h.hi35 >= 60;
  let heatMechanism;
  if (humid && p.heat.score >= 30) {
    heatMechanism = `Humidity is what makes this dangerous. By ${year}, ${fmtNum(h.hi35)} days a year are expected to feel like 35°C or hotter, and ${fmtNum(h.hi39)} feel like 39°C or hotter — even when the air temperature stays below 40°C. In humid heat, sweat cools you less efficiently; outdoor work, sleep and survival for older or unwell people get harder, and nights stay hot (${fmtNum(h.tr)} tropical nights).`;
  } else if (p.heat.score >= 45) {
    heatMechanism = `This is oven heat. By ${year}, ${fmtNum(h.hd40)} days a year are projected above 40°C (up from ${fmtNum(h.baseHd40)}), with ${fmtNum(h.hd35)} days above 35°C. That drives dehydration, crop failure and dangerous homes; nights barely recover (${fmtNum(h.tr)} nights above 20°C).`;
  } else if (p.heat.score >= 20) {
    heatMechanism = `Warming is real but not yet catastrophic at this point: ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.hi35)} days that feel at least 35°C by ${year}, with ${fmtNum(h.tr)} tropical nights. The bigger risks here are water and rainfall — see below.`;
  } else {
    heatMechanism = `Heat is the least of this place's problems. By ${year}, expect about ${fmtNum(h.hd35)} days above 35°C and ${fmtNum(h.tr)} tropical nights — though ${signed(h.tas - h.baseTas, 1)}°C of average warming still shifts seasons, snow and ecosystems.`;
  }
  const heat = {
    key: 'heat', title: 'Heat', score: p.heat.score, low: p.heat.low, high: p.heat.high, level: heatLevel,
    headline: hazardHeadline('heat', p.heat.score),
    bigStat: { value: h.hi35 > h.hd35 + 10 && h.hi35 >= 15 ? h.hi35 : h.hd35, base: h.hi35 > h.hd35 + 10 && h.hi35 >= 15 ? h.baseHi35 : h.baseHd35, unit: 'days/yr', label: `${h.hi35 > h.hd35 + 10 && h.hi35 >= 15 ? 'that feel at least 35°C' : 'above 35°C'} by ${year}`, what: h.hi35 > h.hd35 + 10 && h.hi35 >= 15 ? 'days that feel like 35°C or hotter' : 'days above 35°C' },
    stats: heatStats,
    mechanism: heatMechanism,
    evidenceNote: p.heat.low !== null ? `CMIP6 multi-model spread: ${fmtNum(p.heat.low)}–${fmtNum(p.heat.high)}/100 for this hazard. Based on daily maximum temperature, heat index and overnight minimums.` : null,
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
    'mostly-fine': 'Not a climate hotspot — yet. The data says the bigger risks here are elsewhere, or still avoidable.',
    'heating-up': 'Uncomfortable, not unlivable. The trend bends upward in every scenario.',
    'in-trouble': 'This place is in for real disruption. The bill arrives through heat, water and floods.',
    'deep-trouble': 'Multiple systems come under real strain. This is a place to plan around, not wing it.',
    'existential': 'The combination of hazards here is severe. Business-as-usual is not a safe plan for this place.',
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
  const cv = (name, y) => climateValue(bundle, name, 'median', sc, y);
  const basePr = climateBase(bundle, 'pr', 'median');
  const pts = [];
  const addSeries = (key, pillar, metricLabel, unit, decimals, thresholds, cmp, titleFn, becauseFn) => {
    for (const th of thresholds) {
      let cross = null;
      for (let y = 2025; y <= 2100; y++) {
        const val = cv(key, y);
        if (val === null || val === undefined) continue;
        const ok = cmp === 'lte' ? val <= th : val >= th;
        if (ok) { cross = { y, val }; break; }
      }
      if (!cross) continue;
      const already = cross.y === 2025;
      const yUse = already ? 2026 : cross.y;
      pts.push({
        id: `${key}-${th}`, pillar, year: cross.y, already,
        title: titleFn(th), metric: metricLabel, threshold: th, value: round2(cross.val), unit, decimals,
        thresholdText: `${cmp === 'lte' ? '≤' : '≥'} ${th}${unit ? ' ' + unit : ''}`,
        because: becauseFn(yUse, cross.val),
      });
    }
  };
  const heatBecause = (y) => {
    const dt = (cv('tas', y) ?? 0) - (climateBase(bundle, 'tas', 'median') ?? 0);
    return `Because the local average warms ${dt >= 0 ? '+' : ''}${fmtNum(dt, 1)}°C vs. 1995–2014 and heatwaves intensify: ${fmtNum(cv('hd35', y))} days above 35°C, ${fmtNum(cv('hd40', y))} above 40°C, and ${fmtNum(cv('hi39', y))} days that feel like 39°C or hotter.`;
  };
  const humidBecause = (y) => `Because humidity stacks on top of warming: ${fmtNum(cv('hi35', y))} days a year feel like 35°C or hotter and ${fmtNum(cv('hi39', y))} feel like 39°C or hotter, with ${fmtNum(cv('tr', y))} nights staying above 20°C.`;
  addSeries('hd35', 'heat', 'Days above 35°C', 'days/yr', 0, [10, 30, 60, 100], 'gte', (t) => `Days above 35°C pass ${t} a year`, heatBecause);
  addSeries('hd40', 'heat', 'Days above 40°C', 'days/yr', 0, [1, 10, 30, 60], 'gte', (t) => `Days above 40°C pass ${t} a year`, heatBecause);
  addSeries('hi39', 'heat', 'Days that feel ≥39°C', 'days/yr', 0, [10, 30, 60], 'gte', (t) => `Humid heat: days that feel like 39°C+ pass ${t} a year`, humidBecause);
  addSeries('spei12', 'dry', 'SPEI-12 drought index', '', 2, [-1.0, -1.5, -2.0], 'lte', (t) => `SPEI-12 crosses ${t} (${t <= -2 ? 'extreme' : t <= -1.5 ? 'severe' : 'moderate'} drought)`, (y) => {
    const pr = cv('pr', y) ?? 0; const pc = basePr ? ((pr - basePr) / basePr) * 100 : 0;
    return `Because rainfall moves ${pc >= 0 ? '+' : ''}${fmtNum(pc, 0)}% (${fmtNum(basePr)} → ${fmtNum(pr)} mm) while heat raises evaporation demand; SPEI-12 reaches ${fmtNum(cv('spei12', y), 2)} (below −1 is drought, −1.5 severe, −2 extreme).`;
  });
  addSeries('cdd', 'dry', 'Longest dry spell', 'days/yr', 0, [60, 100, 150], 'gte', (t) => `Longest dry spell passes ${t} days`, (y) => `Because rainfall becomes less reliable and evaporation rises: the longest annual run of days with under 1 mm of rain stretches to ${fmtNum(cv('cdd', y))} days.`);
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
      pts.push({
        id: `prdecl-${pctTh}`, pillar: 'dry', year: cross.y, already: cross.y === 2025,
        title: `Annual rainfall falls ${Math.abs(pctTh)}% below 1995–2014`,
        metric: 'Annual rainfall', threshold: pctTh, value: round2(cross.pc), unit: '%', decimals: 0,
        thresholdText: `≤ ${pctTh}%`, because: `Because annual rainfall drops ${fmtNum(cross.pc, 0)}% (${fmtNum(basePr)} → ${fmtNum(cross.pr)} mm) as warming shifts rain patterns and dries soils.`,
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
        pts.push({
          id: `rx5-${pctTh}`, pillar: 'wet', year: cross.y, already: cross.y === 2025,
          title: `Heaviest 5-day rain rises ${pctTh}% above 1995–2014`,
          metric: 'Heaviest 5-day rain', threshold: pctTh, value: round2(cross.pc), unit: '%', decimals: 0,
          thresholdText: `+${pctTh}%`, because: `Because a warmer atmosphere holds about 7% more moisture per °C: the heaviest 5-day rain climbs to ${fmtNum(cross.rx)} mm (heaviest day ${fmtNum(cv('rx1day', cross.y))} mm), so storms have more water to dump.`,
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
          id: `bws-${th}`, pillar: 'water', year: cross.y, already: cross.y === 2025,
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
          id: `slr-${th}`, pillar: 'coastal', year: cross.y, already: cross.y === 2025,
          title: `Global sea level rise passes +${th.toFixed(2)} m`,
          metric: 'Global mean sea level', threshold: th, value: round2(cross.s), unit: 'm', decimals: 2,
          thresholdText: `≥ ${th} m`, because: `Because ocean warming and land-ice melt are raising global mean sea level (vs. 1995–2014). At this point (~${fmtNum(geoElev(bundle), 0)} m elevation, ~${fmtNum(bundle.geo.coastDistKm, 1)} km from the coast), every centimetre lifts the baseline for tides and storm surge; local subsidence can make it worse.`,
        });
      }
    }
  }
  // Collapse redundant "already crossed" thresholds: if 100 days >35°C is already true, 30 and 60 add nothing.
  const alreadyBest = new Map();
  for (const e of pts) {
    if (!e.already) continue;
    const g = e.id.split('-')[0];
    const cur = alreadyBest.get(g);
    if (!cur || Math.abs(e.threshold) > Math.abs(cur.threshold)) alreadyBest.set(g, e);
  }
  const pruned = pts.filter((e) => !e.already || alreadyBest.get(e.id.split('-')[0]) === e);
  const order = { heat: 0, dry: 1, wet: 2, water: 3, coastal: 4 };
  pruned.sort((a, b) => a.year - b.year || (a.already === b.already ? 0 : a.already ? -1 : 1) || order[a.pillar] - order[b.pillar] || b.threshold - a.threshold);
  pts.length = 0;
  pts.push(...pruned);
  return {
    scenario: sc, scenarioCode: SCENARIO_META[sc].code, scenarioName: SCENARIO_META[sc].name, year,
    events: pts,
  };
}
const MIGRATION_STYLE_WRI = { ssp126: 'optimistic', ssp245: 'midpoint', ssp370: 'business-as-usual', ssp585: 'pessimistic' };
function geoElev(bundle) { return bundle.geo.elevationM; }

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
    lat: geo.lat, lon: geo.lon,
  };
  const tier = scoreTier(p.overall);
  const hazards = buildHazards(p, bundle, sc, y, sm.name);
  const migration = lookupMigration({ lat: geo.lat, lon: geo.lon, iso3: geo.iso3, countryName: geo.countryOfficial || geo.country, year: y, scenario: sc });
  const extreme = lookupExtreme({ bundle, geo, year: y, scenario: sc });
  const thresholds = buildThresholds(bundle, sc, y, p);
  const summary = buildSummary({ meta, p, hazards, bundle, migration });
  const timeline = buildTimeline(bundle, sc, y);
  const scenarios = buildScenarios(bundle, y, sc);
  const breakdown = buildBreakdown(p);
  const actions = buildActions({ p, hazards, summary, meta, bundle, migration });
  const receipts = buildReceipts(bundle, p, meta, migration);

  return {
    meta,
    location: {
      name: place, country: geo.country || '', officialCountry: geo.countryOfficial || geo.country || '',
      iso2: geo.iso2 || null, continent: geo.continent || null, subregion: geo.subregion || null,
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
    migration,
    extreme,
    thresholds,
    actions,
    receipts,
    workflow,
    raw: {
      heat: p.heat.raw, dry: p.dry.raw, wet: p.wet.raw,
      water: p.water, coastal: p.coastal, slr: p.slr,
    },
  };
}

function buildActions({ p, hazards, summary, meta, bundle, migration }) {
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
      title: 'Keep heat on the radar',
      body: `Heat is not the main threat at this point by ${meta.year}, though average temperature still rises about ${signed(p.heat.raw.tas - p.heat.raw.baseTas, 1)}°C. Make sure your home and workplace have a plan for the next record-breaking week.`,
    },
  };
  actions.push({ id: 'heat', kind: 'self', icon: 'thermometer', ...heatCards[hazards.heat.level] || heatCards.Moderate });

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
    });
  }
  actions.push({
    id: 'community', kind: 'community', icon: 'users',
    title: 'Turn this into a local plan, not a doomscroll',
    body: `Show up at the next council, planning or utilities meeting with one concrete ask: ${chooseCommunityAsk({ H, D, W, WS, C, hazards })}. Local decisions on zoning, trees, drainage, cooling centres, water tariffs and emergency plans do not wait for global emissions to peak.`,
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
    actions.push({
      id: 'migration-gap', kind: 'system', icon: 'users',
      title: 'Rich countries don’t get a pass on migration',
      body: `Groundswell does not count cross-border climate migration — and most high-income countries are outside its 112-country model. That is a blind spot, not a clean bill of health. High-income countries host roughly 64% of the world's 281 million international migrants (UN DESA, 2020), while climate-driven displacement falls hardest on low- and middle-income countries. Back loss-and-damage finance and adaptation funding, open safe and legal migration pathways, and cut emissions at home.`,
      links: [
        { label: 'UN DESA International Migrant Stock 2020', url: 'https://www.un.org/development/desa/pd/content/international-migrant-stock' },
        { label: 'Groundswell Part II: Acting on Internal Climate Migration', url: 'https://openknowledge.worldbank.org/entities/publication/2c9150df-52c3-58ed-9075-d78ea56c3267' },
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
  actions.push({
    id: 'system', kind: 'system', icon: 'zap',
    title: 'The biggest lever is still emissions',
    body: `At this location, the difference between rapid cuts (SSP1-2.6) and very high emissions (SSP5-8.5) in 2100 is ${gap.scoreGap} points on this index — including ${extraText} every year. That gap is not fate; it is the sum of decisions about electricity, transport, buildings, food and industry this decade. Vote, organise, divest, and push for the policies with the biggest carbon cuts.`,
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

function buildReceipts(bundle, p, meta, migration) {
  const g = bundle.geo;
  const r = [];
  r.push({
    name: 'CMIP6 downscaled projections (0.25°)', org: 'World Bank Climate Change Knowledge Portal / NASA NEX-GDDP-CMIP6',
    url: 'https://climateknowledgeportal.worldbank.org/', status: 'ok',
    detail: `Multi-model median, 10th and 90th percentile for ${meta.scenarioCode} and 1995–2014 baseline. Heat, heat-index, SPEI-12, dry-spell and rainfall-extreme indices sampled from the 0.5° lattice around ${g.lat.toFixed(2)}°, ${g.lon.toFixed(2)}°. Projection windows: 2020–2039, 2040–2059, 2060–2079, 2080–2099.`,
  });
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
      : `No Groundswell cell for ${g.country || 'this country'}: the 112-country model does not cover it. Global context only; no local migration estimate is invented.`,
  });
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
  r.push({
    name: 'Boundaries and place names', org: 'Natural Earth',
    url: 'https://www.naturalearthdata.com/', status: 'ok',
    detail: `Country lookup and nearest populated place from Natural Earth 1:50m admin-0 and 1:10m populated places.`,
  });
  return r;
}
