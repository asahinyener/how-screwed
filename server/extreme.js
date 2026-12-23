/**
 * Extreme Weather & Tipping Points Index.
 *
 * Components:
 *  - Extreme heat (from the CMIP6 heat pillar)
 *  - Wildfire weather (transparent proxy from heat, SPEI-12, dry spells and rainfall; not an ignition/fuel model)
 *  - Extreme rainfall (from the CMIP6 rain-flood pillar)
 *  - Tropical cyclones (CHAZ 0.5° annual exceedance probability, historical 1951–2014 + SSP2-4.5 2035–2064, adjusted by warming level)
 *  - AMOC weakening / collapse watch (regional qualitative low-likelihood, high-impact score for Europe and the US Northeast coast)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { interpSeries, readGrid, GRID, periodBlend } from './grid.js';
import { heatScore, wetScore, hazardLevel, interp, round1, round2 } from './scoring.js';
import { lookupFireWeather } from './fireWeather.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const CHAZ = JSON.parse(fs.readFileSync(path.join(DATA, 'chaz_manifest.json'), 'utf8'));
const chazFd = fs.openSync(path.join(DATA, 'chaz_0p5.bin'), 'r');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];

function chazCell(varName, period, lat, lon) {
  const meta = CHAZ.slices[`${varName}|${period}`];
  if (!meta) return 0;
  const g = CHAZ.grid;
  const row = Math.max(0, Math.min(g.nlat - 1, Math.round((lat - g.lat_min) / g.res)));
  const col = ((Math.round((lon - g.lon_min) / g.res) % g.nlon) + g.nlon) % g.nlon;
  const idx = row * g.nlon + col;
  const buf = Buffer.allocUnsafe(2);
  fs.readSync(chazFd, buf, 0, 2, meta.offset + idx * 2);
  const q = buf.readInt16LE(0);
  return q === meta.missing ? 0 : q * meta.scale;
}

const chazFullCache = new Map();
function chazFullSlice(varName, period) {
  const key = `${varName}|${period}`;
  if (chazFullCache.has(key)) return chazFullCache.get(key);
  const meta = CHAZ.slices[key];
  const n = CHAZ.grid.nlat * CHAZ.grid.nlon;
  const out = new Float32Array(n);
  if (meta) {
    const buf = Buffer.allocUnsafe(meta.bytes);
    fs.readSync(chazFd, buf, 0, meta.bytes, meta.offset);
    for (let i = 0; i < n; i++) {
      const q = buf.readInt16LE(i * 2);
      out[i] = q === meta.missing ? 0 : q * meta.scale;
    }
  }
  chazFullCache.set(key, out);
  return out;
}

export function wildfireWeather(hd35, spei12, cdd, pr) {
  const hot = interp(Math.max(0, hd35 || 0), [[0, 0], [5, 12], [15, 30], [30, 50], [60, 72], [100, 88], [150, 100]]);
  const arid = interp(Math.max(0, -(spei12 || 0)), [[0, 0], [0.5, 18], [1, 42], [1.5, 65], [2, 82], [2.5, 93], [3, 100]]);
  const spell = interp(Math.max(0, cdd || 0), [[15, 0], [30, 10], [60, 28], [100, 50], [150, 70], [220, 88], [300, 100]]);
  const lowRain = interp(Math.max(0, pr || 0), [[50, 90], [150, 75], [300, 55], [500, 35], [800, 16], [1200, 5], [1800, 0]]);
  const score = round2(0.34 * hot + 0.40 * arid + 0.14 * spell + 0.12 * lowRain);
  return { score, hot, arid, spell, lowRain };
}

/** Wildfire weather, faded out where it is too dry for enough plants to grow and burn. */
export function fireDanger(hd35, spei12, cdd, pr, basePr) {
  return round2(wildfireWeather(hd35, spei12, cdd, pr).score * interp(Math.max(0, basePr ?? pr ?? 0), [[80, 0], [250, 1]]));
}

/**
 * Hurricane danger at a year, or null outside cyclone regions. Yearly odds of a hurricane-strength storm move from
 * CHAZ history to CHAZ mid-century; strength adds 5% per degree beyond today, for the stronger, wetter storms IPCC AR6 expects.
 */
export function stormScore(lat, lon, year, warming) {
  const hist = chazCell('tccat1', 'hist', lat, lon);
  if (hist < 0.01) return null;
  const odds = hist + (chazCell('tccat1', 'fut', lat, lon) - hist) * clamp((year - 2005) / 45, 0, 1);
  return round2(clamp(interp(odds * 100, [[0.5, 15], [1.5, 28], [3, 42], [6, 58], [10, 72], [15, 82], [25, 92], [40, 100]]) * (1 + 0.05 * Math.max(0, warming - 1.3)), 0, 100));
}

export function cycloneComponents({ aepAnyHist, aepAnyFut, aepSevHist, aepSevFut, scenario }) {
  const tcFootprint = aepAnyHist >= 0.01;
  const tcScale = { ssp126: 0.92, ssp245: 1.0, ssp370: 1.05, ssp585: 1.1 }[scenario] || 1;
  const sevRatio = clamp(aepSevFut / Math.max(aepSevHist, 0.0005), 0.7, 1.6);
  const tcBase = interp(aepAnyHist * 100, [[0.5, 15], [1.5, 28], [3, 42], [6, 58], [10, 72], [15, 82], [25, 92], [40, 100]]);
  const cyclone = tcFootprint
    ? round2(clamp(tcBase * tcScale * clamp(0.85 + 0.15 * sevRatio, 0.92, 1.08), 0, 100))
    : round2(clamp(aepAnyHist * 100 * 1.5, 0, 8));
  return { cyclone, tcFootprint, sevRatio };
}

/** Annual chance of a hurricane-strength storm here (CHAZ, 2035–2064), or null outside cyclone regions. */
export function cycloneChance(lat, lon) {
  const hist = chazCell('tccat1', 'hist', lat, lon), fut = chazCell('tccat1', 'fut', lat, lon), major = ['3', '4', '5'].reduce((a, n) => a + chazCell(`tccat${n}`, 'fut', lat, lon), 0);
  if (hist < 0.01) return null;
  return { any: Math.round(fut * 1000) / 10, major: Math.round(major * 1000) / 10, score: Math.round(cycloneComponents({ aepAnyHist: hist, aepAnyFut: fut, aepSevHist: 0.01, aepSevFut: 0.01, scenario: 'ssp245' }).cyclone) };
}

/** Combine components with the same weights used by the report and the baked map. */
export function combineExtreme({ heat, wild, rain, cyclone, amocActive, amocScore }) {
  let rawW = { heat: 0.28, wildfire: 0.22, rain: 0.20, cyclone: 0.20 };
  if (amocActive) {
    rawW = Object.fromEntries(Object.entries(rawW).map(([k, w]) => [k, w * 0.9]));
    rawW.amoc = 0.10;
  }
  const sumW = Object.values(rawW).reduce((a, b) => a + b, 0);
  const weights = Object.fromEntries(Object.entries(rawW).map(([k, w]) => [k, w / sumW]));
  const vals = { heat, wildfire: wild, rain, cyclone, ...(amocActive ? { amoc: amocScore } : {}) };
  let avg = 0;
  let worst = 0;
  let worstKey = 'heat';
  for (const [k, v] of Object.entries(vals)) {
    const w = weights[k] || 0;
    avg += w * v;
    if (v > worst) { worst = v; worstKey = k; }
  }
  return { index: round2(0.65 * avg + 0.35 * worst), avg: round2(avg), worst: round2(worst), worstKey, weights };
}

function amocFactor(scenario) {
  return { ssp126: 0.72, ssp245: 0.84, ssp370: 0.97, ssp585: 1.1 }[scenario] || 1;
}

function amocWatch(geo, scenario) {
  const lat = Number(geo.lat), lon = Number(geo.lon);
  const cont = geo.continent || '';
  const coast = geo.coastDistKm;
  const isEurope = cont === 'Europe';
  const isNAEast = cont === 'North America' && lat >= 33 && lat <= 48 && lon >= -82 && lon <= -60;
  const isNatl = lat >= 35 && lat <= 75 && lon >= -50 && lon <= 30;
  if (!isEurope && !isNAEast && !isNatl) {
    return { active: false, score: 0, region: 'outside', label: 'Outside the North Atlantic AMOC footprint' };
  }
  const factor = amocFactor(scenario);
  if (isEurope || isNatl) {
    let base = 48;
    if (lat >= 52) base += 10;
    if (lat >= 60) base += 8;
    if (coast !== null && coast !== undefined && coast <= 50) base += 8;
    if (lon > 25) base -= 8;
    const score = round2(clamp(base * factor, 0, 100));
    return {
      active: true, score, region: 'europe',
      label: isEurope ? 'Europe & North Atlantic AMOC watch' : 'North Atlantic AMOC watch',
      mechanism: `The Atlantic Meridional Overturning Circulation is very likely to weaken this century. IPCC AR6 judges an abrupt collapse before 2100 unlikely but not ruled out (medium confidence); some recent studies argue the risk is higher. Collapse would cool the North Atlantic and Europe, shift tropical rain belts south, raise sea level along the US Northeast coast and disrupt marine ecosystems. This is a low-likelihood, high-impact watch score — not a collapse probability — and higher emissions raise the pressure on the circulation.`,
    };
  }
  // US Northeast / Mid-Atlantic coast: AMOC weakening amplifies regional sea-level rise
  let base = 34;
  if (coast !== null && coast !== undefined && coast <= 50) base += 10;
  if (lat >= 38) base += 6;
  const score = round2(clamp(base * factor, 0, 100));
  return {
    active: true, score, region: 'us-east',
    label: 'US East Coast AMOC sea-level watch',
    mechanism: `A weakening AMOC alters ocean circulation along the US Northeast coast and adds to regional sea-level rise, on top of global warming. IPCC AR6 judges abrupt collapse before 2100 unlikely but not ruled out (medium confidence), and higher emissions increase the pressure on the circulation. This is a watch score, not a probability.`,
  };
}

// Approximate land-region mask for the 0.5° global map (reports use exact country classification).
function isEuropeGrid(lat, lon) {
  const inBox = (la0, la1, lo0, lo1) => lat >= la0 && lat <= la1 && lon >= lo0 && lon <= lo1;
  return (
    inBox(36, 44.5, -10, 3.5) || // Iberia
    inBox(43, 55.5, -6, 24) || // France, Benelux, Germany, Poland, Central Europe
    inBox(49.5, 61.5, -11, 2.5) || // UK & Ireland
    inBox(54, 71.5, 4, 32) || // Scandinavia
    inBox(36, 48.5, 3, 30) || // Italy, Balkans, Greece
    inBox(36, 52.5, 24, 42) || // Eastern Europe, western Turkey
    inBox(62, 68, -26, -12) // Iceland
  );
}

function amocGrid(lat, lon, scenario) {
  const factor = amocFactor(scenario);
  if (isEuropeGrid(lat, lon)) {
    let base = 48;
    if (lat >= 52) base += 10;
    if (lat >= 60) base += 8;
    if (lon > 25) base -= 8;
    return { active: true, score: round2(clamp(base * factor, 0, 100)) };
  }
  if (lat >= 33 && lat <= 48 && lon >= -82 && lon <= -60) {
    let base = 34;
    if (lat >= 38) base += 6;
    return { active: true, score: round2(clamp(base * factor, 0, 100)) };
  }
  return { active: false, score: 0 };
}

/**
 * @param {{bundle:any, geo:any, year:number, scenario:string}} args
 */
export function lookupExtreme({ bundle, geo, year, scenario }) {
  const y = Number(year);
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const v = (name) => interpSeries(bundle.climate?.[name]?.median?.[sc], y) ?? 0;
  const vp = (name, pct) => interpSeries(bundle.climate?.[name]?.[pct]?.[sc], y) ?? 0;
  const hd35 = v('hd35'), hd40 = v('hd40'), tr = v('tr'), hi35 = v('hi35'), hi39 = v('hi39');
  const baseHd35 = bundle.climate?.hd35?.median?.[sc]?.base ?? 0;
  const heat = heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35 });
  const spei12 = v('spei12'), pr = v('pr'), cdd = v('cdd');
  const rx5day = v('rx5day'), rx1day = v('rx1day');
  const baseRx5 = bundle.climate?.rx5day?.median?.[sc]?.base ?? 0;
  const baseRx1 = bundle.climate?.rx1day?.median?.[sc]?.base ?? 0;
  const rain = wetScore({ rx5day, rx1day, baseRx5day: baseRx5, baseRx1day: baseRx1 });
  const wild = wildfireWeather(hd35, spei12, cdd, pr);

  // Hot-tail (90th percentile model) heat score, used when warming-level-adjusted grid is built.
  // (Kept separate from the median index; exposed for future tail views.)

  // --- Tropical cyclones (CHAZ) ---
  const lat = Number(geo.lat), lon = Number(geo.lon);
  const cat = (n, p) => chazCell(`tccat${n}`, p, lat, lon);
  const aepAnyHist = cat(1, 'hist'), aepAnyFut = cat(1, 'fut');
  const aepSevHist = cat(3, 'hist') + cat(4, 'hist') + cat(5, 'hist');
  const aepSevFut = cat(3, 'fut') + cat(4, 'fut') + cat(5, 'fut');
  const tc = cycloneComponents({ aepAnyHist, aepAnyFut, aepSevHist, aepSevFut, scenario: sc });
  const cyclone = tc.cyclone;
  const tcFootprint = tc.tcFootprint;
  const cycloneMechanism = tcFootprint
    ? `This cell sits in a tropical-cyclone footprint: CHAZ gives a ${(aepAnyHist * 100).toFixed(1)}% annual chance of a Category 1+ hurricane/typhoon in 1951–2014 and a ${(aepSevHist * 100).toFixed(1)}% chance of a Category 3+ major storm (SSP2-4.5 2035–2064: ${(aepAnyFut * 100).toFixed(1)}% / ${(aepSevFut * 100).toFixed(1)}%). CHAZ's median change is modest, but IPCC AR6 assesses with high confidence that warming raises the share of major tropical cyclones, peak intensities and extreme rainfall rates (about 7% more moisture per °C), while storm surge rides on higher seas. The score applies a small warming-level adjustment to the CHAZ footprint.`
    : `Outside CHAZ's tropical-cyclone footprint at this cell (annual Category 1+ probability below 1% in 1951–2014). Cyclones can still reach unusual places, but this location is not a baseline hotspot.`;

  // --- AMOC ---
  const amoc = amocWatch(geo, sc);
  const comb = combineExtreme({ heat, wild: wild.score, rain, cyclone, amocActive: amoc.active, amocScore: amoc.score });

  const comps = [
    {
      key: 'heat', title: 'Extreme heat', score: heat, level: hazardLevel(heat), active: true, weight: comb.weights.heat,
      stats: [
        { label: 'Days above 35°C', value: round1(hd35), unit: 'days/yr', decimals: hd35 < 10 ? 1 : 0 },
        { label: 'Days above 40°C', value: round1(hd40), unit: 'days/yr', decimals: hd40 < 30 ? 1 : 0 },
        { label: 'Days that feel ≥39°C', value: round1(hi39), unit: 'days/yr', decimals: hi39 < 10 ? 1 : 0 },
      ],
      mechanism: `Heatwaves are becoming more frequent, longer and more intense. By ${y}, expect about ${Math.round(hd35)} days above 35°C and ${Math.round(hd40)} above 40°C; humid heat pushes the feels-like temperature to 39°C or more on about ${Math.round(hi39)} days.`,
    },
    {
      key: 'wildfire', title: 'Wildfire weather', score: wild.score, level: hazardLevel(wild.score), active: wild.score >= 20, weight: comb.weights.wildfire,
      stats: [
        { label: 'Days above 35°C', value: round1(hd35), unit: 'days/yr', decimals: 0 },
        { label: 'SPEI-12 drought index', value: round1(spei12), unit: '', decimals: 2 },
        { label: 'Longest dry spell', value: round1(cdd), unit: 'days/yr', decimals: 0 },
        { label: 'Annual rainfall', value: round1(pr), unit: 'mm/yr', decimals: 0 },
      ],
      mechanism: wild.score >= 45
        ? `Hot, dry, long-dry-spell conditions make vegetation easier to ignite and fire spread faster: about ${Math.round(hd35)} days above 35°C, SPEI-12 at ${spei12.toFixed(2)} (below −1 is drought territory), dry spells up to ${Math.round(cdd)} days and roughly ${Math.round(pr)} mm of rain a year. This is a fire-weather proxy from temperature, drought and dry spells — it does not model ignition, fuel load or wind.`
        : wild.score >= 20
        ? `Fire weather is a secondary but real risk: about ${Math.round(hd35)} hot days above 35°C, SPEI-12 around ${spei12.toFixed(2)} and dry spells up to ${Math.round(cdd)} days. This proxy combines heat, drought and dry spells; it does not model ignition, fuel or wind.`
        : `Wildfire weather is currently low on this proxy: ${Math.round(hd35)} days above 35°C, SPEI-12 around ${spei12.toFixed(2)} and about ${Math.round(pr)} mm of rain a year. Fire weather still varies sharply year to year.`,
      note: 'Proxy: 34% heat + 40% SPEI aridity + 14% dry-spell length + 12% low rainfall. Not an ignition, fuel or wind model.',
    },
    {
      key: 'rain', title: 'Extreme rainfall', score: rain, level: hazardLevel(rain), active: true, weight: comb.weights.rain,
      stats: [
        { label: 'Heaviest 5-day rain', value: round1(rx5day), unit: 'mm', decimals: 0 },
        { label: 'Heaviest 1-day rain', value: round1(rx1day), unit: 'mm', decimals: 0 },
      ],
      mechanism: `A warmer atmosphere holds roughly 7% more moisture per °C, so downpours get heavier even where annual totals barely change. By ${y}, the heaviest 5-day rain is projected at about ${Math.round(rx5day)} mm (${baseRx5 ? (rx5day >= baseRx5 ? '+' : '') + Math.round(((rx5day - baseRx5) / baseRx5) * 100) + '%' : '—'} vs. 1995–2014) and the heaviest day at ${Math.round(rx1day)} mm. Flash floods depend on local drains and terrain that global data cannot see.`,
    },
    {
      key: 'cyclone', title: 'Tropical cyclones', score: cyclone, level: hazardLevel(cyclone), active: tcFootprint, weight: comb.weights.cyclone,
      stats: [
        { label: 'Cat 1+ storm chance, 1951–2014', value: round1(aepAnyHist * 100), unit: '%/yr', decimals: 1 },
        { label: 'Cat 1+ storm chance, SSP2-4.5 2035–2064', value: round1(aepAnyFut * 100), unit: '%/yr', decimals: 1 },
        { label: 'Cat 3+ storm chance, 1951–2014', value: round1(aepSevHist * 100), unit: '%/yr', decimals: 1 },
        { label: 'Cat 3+ storm chance, SSP2-4.5 2035–2064', value: round1(aepSevFut * 100), unit: '%/yr', decimals: 1 },
      ],
      mechanism: cycloneMechanism,
      note: 'CHAZ 0.5° annual exceedance probability (median); future column is SSP2-4.5 2035–2064, the only projection in the CHAZ archive. Score applies a disclosed warming-level factor.',
    },
    {
      key: 'amoc', title: 'AMOC collapse watch', score: amoc.score, level: hazardLevel(amoc.score), active: amoc.active, weight: amoc.active ? comb.weights.amoc : 0,
      stats: [],
      mechanism: amoc.active ? amoc.mechanism : `This point is outside the North Atlantic AMOC footprint; no AMOC watch score is applied.`,
      note: amoc.active ? 'Low-likelihood, high-impact watch score (Europe & North Atlantic, US Northeast coast), not a probability. IPCC AR6 WGI Ch.9 / SPM; Ditlevsen & Ditlevsen (2023) argue the risk may be higher.' : 'AMOC collapse is a North Atlantic/European and US Northeast-coast risk, not a global score.',
    },
  ];

  const activeEvents = comps
    .filter((c) => c.active && c.score >= 38)
    .sort((a, b) => b.score - a.score)
    .map((c) => {
      const map = {
        heat: 'Extreme heat', wildfire: 'Wildfire weather', rain: 'Extreme rainfall', cyclone: 'Tropical cyclone exposure', amoc: 'AMOC collapse watch',
      };
      return { key: c.key, label: map[c.key], score: c.score, level: c.level };
    });

  const fireWeather = lookupFireWeather({ lat, lon, year: y, scenario: sc, iso3: geo.iso3 || null });
  const fireWeatherWithLegacy = {
    ...fireWeather,
    legacyProxy: { score: wild.score, hot: wild.hot, arid: wild.arid, spell: wild.spell, lowRain: wild.lowRain, stats: { hd35, spei12, cdd, pr } },
  };
  return {
    index: comb.index, level: hazardLevel(comb.index), avg: comb.avg, worst: comb.worst, worstKey: comb.worstKey,
    fireWeather: fireWeatherWithLegacy,
    components: comps.map((c) => ({ ...c, weight: undefined, weightPct: Math.round((comb.weights[c.key] || 0) * 100) })),
    events: activeEvents,
    scenario: sc,
    source: 'CHAZ / CCKP, IPCC AR6, CMIP6 indicators',
    note: `Extreme Weather Index = 65% weighted blend + 35% worst component. Weights here: ${comps.filter((c) => (comb.weights[c.key] || 0) > 0).map((c) => `${c.title.toLowerCase()} ${Math.round((comb.weights[c.key] || 0) * 100)}%`).join(', ')}${amoc.active ? '' : ' (AMOC watch not applicable, weights renormalized)'}. Wildfire weather is a proxy, not an ignition/fuel model; AMOC is a qualitative low-likelihood, high-impact watch score.`,
    evidenceNote: 'Tropical-cyclone probabilities: CHAZ 0.5° annual exceedance (historical 1951–2014, SSP2-4.5 2035–2064) via World Bank CCKP. Heat, drying and rainfall: CMIP6 multi-model projections. AMOC: IPCC AR6 WGI Ch.9 / SPM qualitative assessment; Ditlevsen & Ditlevsen (2023) for higher-risk view. The index is a screening heuristic, not an official warning.',
  };
}

/**
 * Compute the Extreme Weather Index for one 0.5° global grid slice (scenario + period anchor).
 * Used by scripts/bake_extreme.mjs to produce the map layer, and shares the exact scoring
 * functions/weights with lookupExtreme above. AMOC region masking is approximated (no coast
 * distance), and land masking happens at render time.
 */
export function buildExtremeGrid(scenario, periodKey) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const N = GRID.nlat * GRID.nlon;
  const out = new Float32Array(N);
  const g = (name) => readGrid(name, sc, periodKey, 'median');
  const base = (name) => readGrid(name, 'baseline', '', 'median');
  const hd35A = g('hd35'), hd40A = g('hd40'), trA = g('tr'), hi35A = g('hi35'), hi39A = g('hi39');
  const speiA = g('spei12'), cddA = g('cdd'), prA = g('pr'), rx5A = g('rx5day'), rx1A = g('rx1day');
  const baseHd35 = base('hd35'), baseRx5 = base('rx5day'), baseRx1 = base('rx1day');
  const c1h = chazFullSlice('tccat1', 'hist'), c1f = chazFullSlice('tccat1', 'fut');
  const c3h = chazFullSlice('tccat3', 'hist'), c3f = chazFullSlice('tccat3', 'fut');
  const c4h = chazFullSlice('tccat4', 'hist'), c4f = chazFullSlice('tccat4', 'fut');
  const c5h = chazFullSlice('tccat5', 'hist'), c5f = chazFullSlice('tccat5', 'fut');
  const cg = CHAZ.grid;
  const nlon = GRID.nlon;
  for (let r = 0; r < GRID.nlat; r++) {
    const lat = GRID.lat_min + r * GRID.res;
    const cr = Math.max(0, Math.min(cg.nlat - 1, Math.round((lat - cg.lat_min) / cg.res)));
    for (let c = 0; c < nlon; c++) {
      const i = r * nlon + c;
      const lon = GRID.lon_min + c * GRID.res;
      const cc = ((Math.round((lon - cg.lon_min) / cg.res) % cg.nlon) + cg.nlon) % cg.nlon;
      const ci = cr * cg.nlon + cc;
      const hd35 = hd35A[i], hd40 = hd40A[i], tr = trA[i], hi35 = hi35A[i], hi39 = hi39A[i];
      const heat = heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35: baseHd35[i] });
      const rain = wetScore({ rx5day: rx5A[i], rx1day: rx1A[i], baseRx5day: baseRx5[i], baseRx1day: baseRx1[i] });
      const wild = wildfireWeather(hd35, speiA[i], cddA[i], prA[i]).score;
      const aepAnyHist = c1h[ci], aepAnyFut = c1f[ci];
      const aepSevHist = c3h[ci] + c4h[ci] + c5h[ci];
      const aepSevFut = c3f[ci] + c4f[ci] + c5f[ci];
      const tc = cycloneComponents({ aepAnyHist, aepAnyFut, aepSevHist, aepSevFut, scenario: sc });
      const amoc = amocGrid(lat, lon, sc);
      const comb = combineExtreme({ heat, wild, rain, cyclone: tc.cyclone, amocActive: amoc.active, amocScore: amoc.score });
      out[i] = comb.index;
    }
  }
  return out;
}

/** One-line workflow log for the extreme-weather step. */
export function extremeStepDetail(bundle, year, scenario) {
  const geo = bundle.geo;
  const e = lookupExtreme({ bundle, geo, year, scenario });
  const top = [...e.components].sort((a, b) => b.score - a.score).slice(0, 2).map((c) => `${c.title}: ${Math.round(c.score)}/100`).join(' · ');
  const amoc = e.components.find((c) => c.key === 'amoc');
  return {
    status: 'done',
    detail: `Extreme Weather Index ${Math.round(e.index)}/100 (${e.level}) · ${top}${amoc?.active ? ` · AMOC watch active (${Math.round(amoc.score)}/100)` : ''}. CHAZ cyclone footprint + wildfire-weather proxy + IPCC AR6 AMOC assessment loaded.`,
  };
}
