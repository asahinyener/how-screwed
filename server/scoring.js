/** Shared scoring heuristics. Must stay in sync with scripts/scoring.py (used for map baking). */

export function interp(x, knots) {
  if (x === null || x === undefined || Number.isNaN(Number(x))) return 0;
  const v = Number(x);
  if (v <= knots[0][0]) return knots[0][1];
  if (v >= knots[knots.length - 1][0]) return knots[knots.length - 1][1];
  for (let i = 0; i < knots.length - 1; i++) {
    const [x0, y0] = knots[i];
    const [x1, y1] = knots[i + 1];
    if (v <= x1) return y0 + ((y1 - y0) * (v - x0)) / (x1 - x0);
  }
  return knots[knots.length - 1][1];
}

const n = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));

export function heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35 }) {
  const a = Math.max(0, n(hd35));
  const b = Math.max(0, n(hd40));
  const c = Math.max(0, n(tr));
  const d = Math.max(0, n(hi35));
  const e = Math.max(0, n(hi39));
  const sA = interp(a, [[0, 0], [1, 8], [5, 22], [15, 42], [30, 58], [60, 74], [120, 88], [200, 96], [300, 100]]);
  const sB = interp(b, [[0, 0], [1, 10], [5, 30], [15, 55], [30, 74], [60, 90], [120, 100]]);
  const sC = interp(c, [[0, 0], [10, 10], [30, 22], [60, 38], [120, 58], [200, 78], [300, 95], [365, 100]]);
  const sD = interp(d, [[0, 0], [5, 10], [15, 22], [30, 36], [60, 52], [100, 66], [150, 78], [220, 90], [300, 100]]);
  const sE = interp(e, [[0, 0], [1, 10], [5, 28], [15, 48], [30, 65], [60, 82], [100, 92], [150, 98], [220, 100]]);
  const sChange = interp(Math.max(0, a - n(baseHd35)), [[0, 0], [5, 15], [15, 35], [30, 55], [60, 78], [120, 95], [200, 100]]);
  return round2(0.20 * sA + 0.15 * sB + 0.25 * sD + 0.20 * sE + 0.10 * sC + 0.10 * sChange);
}

/**
 * Heat relative to what this place is built for (index v2).
 *
 * Fixed 35/40 °C thresholds score London, Berlin or Vancouver as ~0 even though heat there already
 * kills thousands (Europe: >60,000 heat-related deaths in summer 2022, Ballester et al. 2023,
 * Nature Medicine). Mortality risk rises from roughly each city's own upper temperature
 * percentiles, not from one global number, so we also score:
 *   - extra days/yr above the local 1995–2014 95th percentile of daily maximum temperature
 *   - how much hotter the hottest day of the year becomes
 * Returns null when the local-relative inputs are missing (the absolute score is then used alone).
 */
export function heatChangeScore({ tx95p, txx, baseTxx, wsdi, baseWsdi }) {
  const has = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  if (!has(tx95p)) return null;
  const extraDays = Math.max(0, Number(tx95p) - 18.25);
  const sDays = interp(extraDays, [[0, 0], [10, 14], [20, 28], [40, 48], [60, 62], [90, 76], [130, 87], [200, 96], [300, 100]]);
  if (!has(txx) || !has(baseTxx)) return round2(sDays);
  const sPeak = interp(Math.max(0, Number(txx) - Number(baseTxx)), [[0, 0], [1, 15], [2, 32], [3, 48], [4, 62], [5, 75], [6, 85], [8, 100]]);
  if (!has(wsdi) || !has(baseWsdi)) return round2(0.6 * sDays + 0.4 * sPeak);
  // Heatwave length: extra days a year spent in runs of 6 or more unusually hot days.
  const sSpell = interp(Math.max(0, Number(wsdi) - Number(baseWsdi)), [[0, 0], [10, 20], [25, 38], [50, 58], [100, 78], [200, 95], [300, 100]]);
  return round2(0.5 * sDays + 0.3 * sPeak + 0.2 * sSpell);
}

/** Either route to dangerous heat counts; when both apply they compound (never above 100). */
export function combineHeat(absolute, change) {
  if (change === null || change === undefined) return absolute;
  if (absolute === null || absolute === undefined) return change;
  const hi = Math.max(absolute, change), lo = Math.min(absolute, change);
  return round2(hi + 0.25 * lo * (1 - hi / 100));
}

/** Two dangers with a shared cause: the worse one counts in full, the other adds a little. Never above 100. */
export const compound = (a, b) => combineHeat(a ?? null, b ?? null);

/**
 * What goes into the overall score. Dangers that share a cause are paired first, so one dry spell or one wet
 * storm is not counted twice: drought with wildfire weather, downpours with river floods.
 */
export function families({ heat, dry, fire, wet, flood, water, coastal, storm }) {
  return { heat, dry: compound(dry, fire), wet: compound(wet, flood), water, coastal, storm };
}

/** WRI river-flood category (0 low .. 4 extremely high) scored, then scaled by how much heavier 5-day rain gets. */
// Scored by yearly odds like hurricanes: "extremely high" means about 1 person in 100 or more flooded each year.
export const RIVER_SCORES = [5, 15, 28, 42, 60];
export function riverCategory(label) {
  const s = String(label || '').toLowerCase();
  return ['low - medium', 'medium - high', 'high', 'extremely'].reduce((c, k, i) => (s.startsWith(k) ? i + 1 : c), s.startsWith('low') ? 0 : null);
}
export function floodScore(category, rx5day, baseRx5day) {
  if (category === null || category === undefined) return null;
  const change = Number.isFinite(rx5day) && baseRx5day > 0 ? Math.max(0.85, Math.min(1.5, rx5day / baseRx5day)) : 1;
  return round2(Math.min(100, RIVER_SCORES[category] * change));
}

/** Worst-first weights: the worst hazard counts 55%, the second 30%, the third 15%. */
export const RANK_WEIGHTS = [0.55, 0.30, 0.15];

/**
 * Combine hazards worst-first (an ordered weighted average). Being safe from one hazard does not
 * make you safer from another, so low scores cannot average a severe one away.
 * Returns { score, weights } with the weights actually applied to each key.
 */
export function combineHazards(pillars) {
  const active = Object.entries(pillars).filter(([, v]) => v !== null && v !== undefined && Number.isFinite(Number(v)))
    .sort((a, b) => b[1] - a[1]);
  const used = RANK_WEIGHTS.slice(0, active.length);
  const sum = used.reduce((a, b) => a + b, 0) || 1;
  const weights = {};
  let score = 0;
  active.forEach(([k, v], i) => { weights[k] = (used[i] || 0) / sum; score += weights[k] * v; });
  return { score: round2(score), weights };
}

export function dryScore({ spei12, cdd, pr, basePr }) {
  const dryness = Math.max(0, -n(spei12));
  const sSpei = interp(dryness, [[0, 0], [0.25, 8], [0.5, 20], [0.75, 35], [1.0, 50], [1.25, 65], [1.5, 78], [2.0, 92], [2.5, 100]]);
  const sCdd = interp(Math.max(0, n(cdd)), [[10, 0], [20, 5], [40, 15], [60, 27], [90, 42], [120, 56], [150, 68], [200, 82], [250, 92], [365, 100]]);
  const bp = n(basePr);
  const precipLoss = bp > 1.0 && pr !== null && pr !== undefined ? Math.max(0, ((bp - n(pr)) / bp) * 100) : 0;
  const sPr = interp(precipLoss, [[0, 0], [5, 10], [10, 22], [20, 45], [30, 65], [40, 82], [50, 95], [60, 100]]);
  return round2(0.50 * sSpei + 0.25 * sCdd + 0.25 * sPr);
}

export function wetScore({ rx5day, rx1day, baseRx5day, baseRx1day, r95p, baseR95p }) {
  const rx5 = Math.max(0, n(rx5day));
  const rx1 = Math.max(0, n(rx1day));
  const sRx5 = interp(rx5, [[10, 0], [25, 6], [50, 15], [75, 24], [100, 33], [150, 48], [200, 62], [300, 78], [400, 88], [600, 97], [800, 100]]);
  const sRx1 = interp(rx1, [[5, 0], [10, 5], [25, 15], [50, 30], [75, 42], [100, 52], [150, 68], [200, 80], [300, 93], [400, 100]]);
  const ratio = rx5 / Math.max(n(baseRx5day), 5.0);
  const sRatio = interp(ratio, [[1.0, 0], [1.05, 8], [1.1, 18], [1.2, 35], [1.35, 55], [1.5, 70], [1.75, 85], [2.0, 94], [2.5, 100]]);
  // Rain falling on extreme days (above the local 95th percentile), as a multiple of the past.
  const has = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const sHeavy = has(r95p) && has(baseR95p) ? interp(Number(r95p) / Math.max(Number(baseR95p), 20), [[1, 0], [1.1, 10], [1.25, 28], [1.5, 50], [2, 75], [3, 100]]) : 0;
  const sRatioEff = Math.min(Math.max(sRatio, sHeavy), sRx5 + 30);
  return round2(0.45 * sRx5 + 0.25 * sRx1 + 0.30 * sRatioEff);
}

export function landScore(heat, dry, wet) {
  return combineHazards({ heat, dry, wet }).score;
}

/**
 * Water use is a slow pressure (limits, prices), not a danger that hurts people overnight, so it tops out at 70.
 * Without this, a basin with heavy water use outranked floods, storms and deadly heat.
 */
export const WATER_SHARE = 0.7;
export function waterStressScore(ratio) {
  if (ratio === null || ratio === undefined || Number.isNaN(Number(ratio))) return null;
  return round2(WATER_SHARE * interp(Math.max(0, Number(ratio)), [[0, 0], [0.1, 8], [0.2, 20], [0.3, 32], [0.4, 45], [0.6, 68], [0.8, 84], [1.0, 94], [1.5, 100]]));
}

export function waterStressLabel(ratio) {
  if (ratio === null || ratio === undefined || Number.isNaN(Number(ratio))) return 'No data';
  const r = Number(ratio);
  if (r < 0.1) return 'Low (<10%)';
  if (r < 0.2) return 'Low–medium (10–20%)';
  if (r < 0.4) return 'Medium–high (20–40%)';
  if (r < 0.8) return 'High (40–80%)';
  return 'Extremely high (>80%)';
}

export function coastalScore({ elevation, coastDistKm, slrMedianM, slrHighM, aqueductCfrScore }) {
  const elev = elevation === null || elevation === undefined ? null : Number(elevation);
  const dist = Number(coastDistKm);
  const slrMed = n(slrMedianM);
  const slrHigh = n(slrHighM);
  const lowElev = elev === null ? 45 : interp(elev, [[0, 100], [1, 96], [2, 88], [3, 82], [5, 72], [8, 60], [10, 52], [15, 36], [20, 24], [30, 8], [50, 0]]);
  const marginM = elev === null ? 2 : elev - slrHigh - 1.5; // rough storm-surge + high-end SLR freeboard
  const marginScore = elev === null ? 45 : interp(marginM, [[0, 100], [1, 88], [2, 72], [3, 58], [5, 38], [10, 16], [20, 0]]);
  const elevScore = Math.max(lowElev, marginScore);
  const proxScore = interp(dist, [[0, 100], [1, 98], [2, 92], [5, 78], [10, 60], [20, 38], [35, 20], [50, 8], [75, 0]]);
  const cfrScore = aqueductCfrScore === null || aqueductCfrScore === undefined ? 0 : Math.max(0, Math.min(100, Number(aqueductCfrScore) * 20));
  const slrScore = interp(slrMed * 100, [[0, 10], [20, 20], [30, 32], [40, 45], [50, 58], [70, 76], [90, 90], [120, 100]]);
  const score = round2(0.35 * elevScore + 0.30 * proxScore + 0.20 * cfrScore + 0.15 * slrScore);
  return { score, elevScore: round2(elevScore), proxScore: round2(proxScore), cfrScore: round2(cfrScore), slrScore: round2(slrScore) };
}

export function scoreTier(score) {
  // Band on the raw score (no pre-rounding: 19.64 stays Low, not pushed into 20+).
  // Labels are neutral local-hazard bands — the full-picture verdict is built separately.
  const s = Number(score) || 0;
  if (s < 20) return { key: 'mostly-fine', label: 'Low direct local hazard', short: 'Low' };
  if (s < 40) return { key: 'heating-up', label: 'Moderate direct local hazard', short: 'Moderate' };
  if (s < 60) return { key: 'in-trouble', label: 'High direct local hazard', short: 'High' };
  if (s < 80) return { key: 'deep-trouble', label: 'Very high direct local hazard', short: 'Very high' };
  return { key: 'existential', label: 'Extreme direct local hazard', short: 'Extreme' };
}

export function hazardLevel(score) {
  if (score === null || score === undefined) return 'No data';
  const s = Math.round(Number(score));
  if (s < 20) return 'Low';
  if (s < 38) return 'Moderate';
  if (s < 58) return 'High';
  if (s < 78) return 'Severe';
  return 'Extreme';
}

export function round2(x) {
  return Math.round((Number(x) + Number.EPSILON) * 100) / 100;
}
export function round1(x) {
  return Math.round((Number(x) + Number.EPSILON) * 10) / 10;
}
