/**
 * How Cooked? — systemic/global chain risk and human-toll evidence layer.
 *
 * The original 0–100 index is a DIRECT LOCAL physical hazard score (heat, drying, rain-flood,
 * basin water stress, coastal exposure). On its own, this local-only score can look reassuring for
 * temperate, high-latitude, food-importing cities even under SSP5-8.5. This module adds,
 * separately and transparently:
 *   1. Global & systemic chain risk (0–100 screening band; shared exposure, not a local probability)
 *   2. Human lives impacted (published global mortality/exposure ranges + UK/Sheffield lens;
 *      ordinal global burden band — no single 0–100 "toll score")
 *   3. A full-picture "How Cooked?" verdict using a worst-dimension rule:
 *        max(direct local physical hazard band, global & systemic chain-risk band)
 *      — never an average. Human-toll band sits alongside as global context and is named in the
 *      verdict copy but is not folded into the place band (it is global and shared everywhere).
 *
 * All numbers are cited, rounded screening estimates with explicit caveats — not forecasts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { interp, round1, round2, scoreTier } from './scoring.js';
import { lookupCrossBorder } from './crossborder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CB = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'crossborder_manifest.json'), 'utf8'));
const HIGH_INCOME = new Set(
  Object.entries(CB.destinations || {}).filter(([, d]) => d && d.highIncome).map(([code]) => code.toLowerCase()),
);

const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const SCENARIO_CODES = { ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0', ssp585: 'SSP5-8.5' };

/** Approximate global mean warming above 1850–1900 (°C) for each SSP pathway/year (AR6 WGI best estimates). */
const WARMING = {
  ssp126: { 2025: 1.3, 2050: 1.55, 2100: 1.8 },
  ssp245: { 2025: 1.3, 2050: 1.95, 2100: 2.7 },
  ssp370: { 2025: 1.3, 2050: 2.35, 2100: 3.6 },
  ssp585: { 2025: 1.3, 2050: 2.55, 2100: 4.4 },
};
export function warmingFor(scenario, year) {
  const sc = WARMING[scenario] ? scenario : 'ssp370';
  const y = Math.max(2025, Math.min(2100, Number(year) || 2050));
  const w = WARMING[sc];
  if (y <= 2050) return round2(w[2025] + ((w[2050] - w[2025]) * (y - 2025)) / 25);
  return round2(w[2050] + ((w[2100] - w[2050]) * (y - 2050)) / 50);
}

const SYS_LEVELS = [
  [25, 'Low'],
  [45, 'Moderate'],
  [65, 'High'],
  [101, 'Very high'],
];
function systemicLevel(score) {
  for (const [max, label] of SYS_LEVELS) if (score < max) return label;
  return 'Very high';
}
function levelForWarming(warming, knots) {
  const v = interp(warming, knots);
  if (v >= 3.5) return 'Very high';
  if (v >= 2.5) return 'High';
  if (v >= 1.5) return 'Moderate';
  return 'Low';
}

/**
 * Ordinal global heat-mortality burden band from Chen et al. 2026 central 2090s
 * heatwave-related deaths/year (no additional adaptation beyond the scenario's baseline).
 * Screening labels, not probabilities. No 0–100 human-toll score is produced.
 */
const HUMAN_BANDS = [
  [1e6, 'Low'],
  [6e6, 'Moderate'],
  [11e6, 'High'],
  [15e6, 'Very high'],
  [Infinity, 'Extreme'],
];
export function humanBurdenBand(centralDeaths) {
  for (const [max, label] of HUMAN_BANDS) if (centralDeaths < max) return label;
  return 'Extreme';
}

const SYS_KNOTS = [
  [1.2, 20], [1.5, 28], [1.8, 36], [2.0, 41], [2.5, 50], [3.0, 60], [3.5, 73], [4.0, 84], [4.4, 90], [4.6, 93],
];

const SOURCES = {
  ar6_wg1: { label: 'IPCC AR6 WGI (2021) — warming levels, AMOC, extremes', url: 'https://www.ipcc.ch/report/ar6/wg1/' },
  ar6_wg2: { label: 'IPCC AR6 WGII (2022) — impacts, adaptation, vulnerability', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
  ar6_syr: { label: 'IPCC AR6 Synthesis Report (2023)', url: 'https://www.ipcc.ch/report/ar6/syr/' },
  hecc: { label: 'UKHSA Health Effects of Climate Change (HECC) 2023 — temperature chapter', url: 'https://assets.publishing.service.gov.uk/media/659ff712e96df5000df844bf/HECC-report-2023-chapter-2-temperature.pdf' },
  jenkins: { label: 'Jenkins et al. (2022), Environmental Research Letters — UK heat mortality warming levels', url: 'https://doi.org/10.1088/1748-9326/ac9cf3' },
  liu: { label: 'Liu et al. (2017), Building and Environment — Sheffield overheating & mortality', url: 'https://doi.org/10.1016/j.buildenv.2017.05.028' },
  ukhsa: { label: 'UKHSA heat mortality monitoring reports (2024, 2025, 2026 interim)', url: 'https://www.gov.uk/government/publications/interim-heat-mortality-monitoring-report-england-may-and-june-2026/interim-heat-mortality-monitoring-report-england-summer-2026' },
  lancet: { label: 'Lancet Countdown 2025 report', url: 'https://doi.org/10.1016/S0140-6736(25)01919-1' },
  chen: { label: 'Chen et al. (2026), eBioMedicine — global heatwave mortality projections', url: 'https://doi.org/10.1016/j.ebiom.2026.106419' },
  bressler: { label: 'Bressler (2021), Nature Communications — mortality cost of carbon', url: 'https://doi.org/10.1038/s41467-021-24487-w' },
  carleton: { label: 'Carleton et al. (2022), Quarterly Journal of Economics — global mortality damages', url: 'https://doi.org/10.1093/qje/qjac020' },
  xu: { label: 'Xu et al. (2020), PNAS — human climate niche', url: 'https://doi.org/10.1073/pnas.1910114117' },
  mora17: { label: 'Mora et al. (2017), Nature Climate Change — deadly heat exposure', url: 'https://doi.org/10.1038/nclimate3322' },
  mora18: { label: 'Mora et al. (2018), Nature Climate Change — cumulative hazards', url: 'https://doi.org/10.1038/s41558-018-0315-6' },
  tigchelaar: { label: 'Tigchelaar et al. (2018), PNAS — synchronised maize shocks', url: 'https://doi.org/10.1073/pnas.1718031115' },
  tabari: { label: 'Tabari & Hosseinzadehtalaei (2026), Nature Communications — breadbasket multi-hazard exposure', url: 'https://doi.org/10.1038/s41467-026-74617-5' },
  kompas: { label: 'Kompas et al. (2024), Scientific Reports — heat/water food-production stress test', url: 'https://doi.org/10.1038/s41598-024-65274-z' },
  mach: { label: 'Mach et al. (2019), Nature — climate as a risk factor for armed conflict', url: 'https://doi.org/10.1038/s41586-019-1300-6' },
  sun: { label: 'Sun et al. (2024), Nature — supply-chain amplification of heat risk', url: 'https://doi.org/10.1038/s41586-024-07147-z' },
  oxford: { label: 'Ranger et al. (2025), Oxford Environmental Change Institute — UK systemic resilience', url: 'https://www.eci.ox.ac.uk/sites/default/files/2025-05/UK_Systemic_Resilience_Report_2025%5BWeb%5D.pdf' },
  defra: { label: 'Defra (2024/2026) — UK Food Security Report & Food Security Digest', url: 'https://www.gov.uk/government/statistics/united-kingdom-food-security-report-2024' },
  pac: { label: 'House of Commons Public Accounts Committee (2026) — resilience of the UK food supply', url: 'https://publications.parliament.uk/pa/cm5902/cmselect/cmpubacc/717/report.html' },
  sheffieldFood: { label: 'Sheffield City Council (2022) — A Food Strategy for Sheffield', url: 'https://sheffield.gov.uk/sites/default/files/2026-04/sheffield-food-strategy.pdf' },
  jasechko: { label: 'Jasechko et al. (2024), Nature — global groundwater decline', url: 'https://doi.org/10.1038/s41586-023-06879-8' },
  idmc: { label: 'IDMC Global Report on Internal Displacement 2025', url: 'https://www.internal-displacement.org/global-report/grid2025/' },
  amckay: { label: 'Armstrong McKay et al. (2022), Science — climate tipping points', url: 'https://doi.org/10.1126/science.abn7950' },
  gtp: { label: 'Global Tipping Points Report 2025', url: 'https://global-tipping-points.org/resources-gtp/report-2025/' },
  baker: { label: 'Baker et al. (2025), Nature — Atlantic overturning under climate extremes', url: 'https://doi.org/10.1038/s41586-024-08544-0' },
  ditlevsen: { label: 'Ditlevsen & Ditlevsen (2023; author correction 2025, DOI 10.1038/s41467-025-63201-y), Nature Communications — AMOC warning', url: 'https://doi.org/10.1038/s41467-023-39810-w' },
  ritchie: { label: 'Ritchie et al. (2020), Nature Food — GB land use after AMOC tipping', url: 'https://doi.org/10.1038/s43016-019-0011-3' },
  cil: { label: 'Climate Impact Lab (2026) — mortality and adaptation (UK regions and global)', url: 'https://impactlab.org/research/human-health-measuring-the-impact-of-rising-temperatures-on-mortality-to-target-adaptation-planning/' },
};

function src(...keys) {
  return keys.map((k) => ({ key: k, ...SOURCES[k] })).filter((x) => x.label);
}

/** Chen et al. 2026, eBioMedicine — global heatwave-related deaths/year in the 2090s (heatwave-only definition). */
const SYSTEMS_TABLE = {
  ssp126: { central: 5.29e6, low: 2.67e6, high: 8.29e6 },
  ssp245: { central: 8.81e6, low: 5.06e6, high: 13.73e6 },
  ssp370: { central: 13.69e6, low: 9.90e6, high: 19.25e6 },
  ssp585: { central: 16.13e6, low: 11.56e6, high: 21.30e6 },
};

const fmtM = (n) => `${(n / 1e6).toFixed(1)}M`;
const fmtMillions = (n) => `${(n / 1e6).toFixed(1)} million`;
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');

/** A compact, explicit corridor context block for the systemic panel. */
function corridorContext({ bundle, meta }) {
  const iso3 = bundle.geo?.iso3 || null;
  const countryName = bundle.geo?.countryOfficial || bundle.geo?.country || null;
  try {
    const cb = lookupCrossBorder({ iso3, countryName, year: meta.year, scenario: meta.scenario });
    const inbound = cb?.inbound?.found ? cb.inbound : null;
    return {
      available: Boolean(cb?.available),
      iso3,
      countryName,
      inbound: inbound ? {
        migrants: inbound.migrants, shareOfPopulationPct: inbound.shareOfPopulationPct,
        dataYear: inbound.dataYear, clampedToHorizon: Boolean(inbound.clampedToHorizon),
        topOrigins: (inbound.topOrigins || []).slice(0, 3).map((o) => ({ name: o.name, potential: o.potential })),
      } : null,
      world: cb?.world || null,
    };
  } catch {
    return { available: false, iso3, countryName, inbound: null, world: null };
  }
}

/** Global & systemic chain-risk exposure (shared; not a local probability). */
export function buildSystemic({ bundle, meta, p, extreme }) {
  const sc = SCENARIOS.includes(meta.scenario) ? meta.scenario : 'ssp370';
  const year = meta.year;
  const warming = warmingFor(sc, year);
  const g = bundle.geo || {};
  const iso = g.iso3 ? String(g.iso3).toLowerCase() : null;
  const isUK = iso === 'gbr';
  const highIncome = iso ? HIGH_INCOME.has(iso) : false;
  const continent = g.continent || '';
  const lat = Number(g.lat), lon = Number(g.lon);
  const amocRelevant = continent === 'Europe' || (continent === 'North America' && lat >= 33 && lat <= 48 && lon >= -82 && lon <= -60);
  const amocComp = extreme?.components?.find((c) => c.key === 'amoc');
  const amocActive = Boolean(amocComp?.active);
  const corridor = corridorContext({ bundle, meta });
  const placeName = String(meta.place || '').toLowerCase();
  const isSheffield = isUK && (/sheffield/.test(placeName) || (lat >= 53.2 && lat <= 53.6 && lon >= -1.8 && lon <= -1.2));

  // Warming-linked global baseline (screening band; anchors informed by AR6 / Global Tipping Points synthesis).
  // Calibrated so 2100 floors are: SSP1-2.6 ≥ Moderate, SSP2-4.5 ≥ High, SSP5-8.5 ≥ Very high.
  const baselineAt = (w) => interp(w, SYS_KNOTS);
  const base = baselineAt(warming);
  let modifier = 0;
  const modifierNotes = [];
  if (isUK) {
    modifier += 6;
    modifierNotes.push('UK exposure: ~40% of food imported by value, trade, port and finance channels, AMOC-sensitive agriculture (+6)');
  } else if (highIncome) {
    modifier += 2;
    modifierNotes.push('High-income economy: trade, finance and imported-supply exposure (+2)');
  }
  if (!isUK && amocRelevant) {
    modifier += 3;
    modifierNotes.push('North Atlantic / Europe AMOC exposure (+3)');
  }
  // Explicit late-century floors (Shared exposure; never below these).
  const floorScore = year >= 2080
    ? (sc === 'ssp585' ? 65 : sc === 'ssp245' ? 45 : sc === 'ssp126' ? 25 : 0)
    : 0;
  const score = round1(Math.max(floorScore, Math.min(100, base + modifier)));
  const level = systemicLevel(score);

  const tippingLevel = levelForWarming(warming, [[1.1, 1.55], [1.3, 2.5], [1.9, 3.6], [4.6, 3.7]]);
  const foodLevel = levelForWarming(warming, [[1.2, 1.55], [1.8, 2.55], [2.7, 2.6], [3.5, 3.6], [4.6, 3.7]]);
  const tradeLevel = levelForWarming(warming, [[1.5, 1.55], [2.4, 2.55], [3.4, 3.6], [4.6, 3.7]]);
  const compoundLevel = levelForWarming(warming, [[1.2, 1.55], [2.0, 2.55], [3.0, 3.6], [4.6, 3.7]]);
  const ecoLevel = levelForWarming(warming, [[1.0, 2.5], [1.4, 2.55], [1.9, 3.6], [4.6, 3.7]]);

  const corridorLine = corridor.inbound
    ? `${corridor.countryName || 'Destination'} corridor ceiling ~${(corridor.inbound.migrants / 1e6).toFixed(1)} million people by ${corridor.inbound.dataYear}${corridor.inbound.shareOfPopulationPct !== null ? ` (${corridor.inbound.shareOfPopulationPct.toFixed(1)}% of 2024 population)` : ''}`
    : null;

  const components = [
    {
      key: 'tipping', title: 'Tipping points & Earth-system', level: tippingLevel, confidence: 'Mixed / contested (AMOC)',
      stats: [
        { label: 'Global warming', value: `${warming.toFixed(1)}°C` },
        { label: 'Tipping elements', value: '5 within lower threshold ranges at ~1.1°C; 6 likely by 1.5–<2°C', note: 'of 16 assessed' },
        { label: 'AMOC watch', value: amocActive ? `${Math.round(amocComp.score)}/100 (${amocComp.level})` : 'Outside direct footprint', note: 'watch score, not a probability' },
      ],
      detail: `At ~${warming.toFixed(1)}°C global warming, several Earth-system tipping elements are under stress. Coral reefs are the clearest: >99% of warm-water reefs are projected lost at 2°C, and the 2023–25 bleaching event hit ~84% of reef area. AMOC weakening is very likely; abrupt collapse before 2100 is judged unlikely but not ruled out (IPCC AR6 medium confidence), while statistical studies argue for higher risk (corrected Ditlevsen estimate 2065, 95% CI 2037–2109) and process models find collapse this century unlikely (Baker et al. 2025).${isUK ? ' If AMOC collapsed, GB arable land could fall from ~32% to ~7% without prohibitive irrigation (Ritchie et al. 2020).' : (amocRelevant ? ' If AMOC collapsed it would reshuffle North Atlantic and European weather, shift tropical rain belts and disrupt fisheries and coastal economies.' : '')} Treat this as a low-likelihood/uncertain, high-impact tail risk — not a dated forecast; it is shown as a watch score and does not drive the systemic score alone.`,
      source: `Armstrong McKay et al. 2022; Global Tipping Points Report 2025; IPCC AR6 WGI; Baker et al. 2025; Ditlevsen & Ditlevsen 2023/2025${isUK ? '; Ritchie et al. 2020' : ''}`,
    },
    {
      key: 'food', title: 'Food system & imported calories', level: foodLevel, confidence: 'High direction; wide ranges',
      stats: [
        { label: 'Hunger risk by 2050', value: '8–80 million', note: 'additional people at risk vs no-climate world (RCP6.0); up to 183 million under high vulnerability and warming' },
        { label: 'Synchronised maize shock', value: '~0% → 7% at 2°C → 86% at 4°C', note: 'top 4 exporters each losing >10% in the same year (Tigchelaar et al. 2018)' },
        { label: isUK ? 'UK food imports' : 'Import exposure', value: isUK ? '~40% by value' : 'Varies by country', note: isUK ? '60% production-to-supply (2025); all rice, 84% of fruit, 47% of fresh veg imported; ~60% of nitrogen fertiliser imported; no phosphate-rock reserves; fertiliser products imported from >60 countries' : 'Import-dependent economies are exposed to global price and breadbasket shocks; the size of that exposure varies by country' },
      ],
      detail: `Even where local harvests hold up, heat, drought and export restrictions in breadbaskets transmit through prices and supply chains. The 2025 Lancet Countdown (data year 2023) estimated that 123.7 million more people experienced moderate or severe food insecurity in association with drought and heatwave days; AR6 projects 8–80 million more at risk of hunger by 2050 (RCP6.0), with up to 183 million additional undernourished in low-income countries under high vulnerability and warming. A single-model economic stress test projects 556 million (RCP4.5-SSP2), 935 million (RCP8.5-SSP2) to 1.36 billion (RCP8.5-SSP3) additional severely food-insecure people by 2050 (Kompas et al. 2024) — an upper-tail stress test, not a central forecast.${isUK ? ` The UK imports ~40% of food by value; 44% of food/feed/drink imports come from five countries; 18% of import volume enters via the Short Straits${isSheffield ? '; and Sheffield already reported 22% adult food insecurity in 2021' : ''} — so global price shocks can hit household budgets even if shelves stay stocked.` : ' Rich importing countries are not insulated from global price shocks: import dependence, supplier concentration and household affordability decide who feels a shock first.'}`,
      source: `IPCC AR6 WGII Ch.5/16; Lancet Countdown 2025; Tigchelaar et al. 2018; Kompas et al. 2024; Tabari & Hosseinzadehtalaei 2026${isUK ? '; Defra UKFSR 2024 / UKFSD 2026; PAC 2026; Oxford ECI 2025' : ''}`,
    },
    {
      key: 'trade', title: 'Trade, ports & supply chains', level: tradeLevel, confidence: 'Medium–high',
      stats: [
        { label: 'Global GDP loss from heat stress', value: '0.6–4.6% by 2060', note: '~3.9% under SSP5-8.5, of which ~38% is indirect supply-chain loss (Sun et al. 2024)' },
        { label: isUK ? 'UK trade at risk' : 'Trade exposure', value: isUK ? 'US$60+ billion a year' : 'Varies by economy', note: isUK ? 'Oxford ECI 2025 (UK); about US$2.5 billion a year in port-related disruption' : 'Trade openness and imports (% GDP) set how much global price and supply shocks pass through; see World Bank indicators below' },
        { label: isUK ? 'UK supply-chain shock' : 'Supply-chain shock', value: isUK ? '≥6% GDP loss within a decade' : 'Global input shocks', note: isUK ? 'major supply-chain shock scenario (Oxford ECI 2025) — share of GDP lost within a decade' : 'A major global supply-chain shock can cut output through imported inputs and demand (Sun et al. 2024; IPCC AR6 WGII)' },
      ],
      detail: `Interconnected economies transmit climate shocks across borders through ports, shipping, just-in-time supply chains, fertiliser, energy and finance. Sun et al. (2024) estimate global GDP losses of 0.6–4.6% by 2060 across SSPs; under SSP5-8.5 ~3.9%, with ~38% due to indirect supply-chain effects.${isUK ? ' UK-specific dependencies include the Short Straits (18% of food/feed/drink import volume; 42% of dairy and eggs), five countries supplying 44% of imports, ~60% of nitrogen fertiliser imported; no phosphate-rock reserves; fertiliser products imported from >60 countries, and 70–90% of food-grade CO₂ imported from the Netherlands.' : ''} Any city in an open, importing economy is exposed through these channels even if local hazard is modest.`,
      source: `Sun et al. 2024 (Nature); IPCC AR6 WGII Ch.16${isUK ? '; Oxford ECI 2025; Defra UKFSR 2024 / UKFSD 2026; PAC 2026' : ''}`,
    },
    {
      key: 'compound', title: 'Compound hazards, conflict & fragility', level: compoundLevel, confidence: 'Medium for exposure; low for conflict mechanisms',
      stats: [
        { label: 'Concurrent hazards by 2100', value: '~1 (mitigation) → ~3 (no mitigation)', note: 'average person; up to 6 in tropical coastal areas (Mora et al. 2018, 467 pathways)' },
        { label: 'Climate-related conflict increase', value: '13% at ~2°C → 26% at ~4°C', note: 'probability of substantial increase, expert elicitation; mechanism uncertainty low (Mach et al. 2019)' },
        { label: 'Human climate niche', value: '1–3 billion outside niche', note: 'if people do not migrate; about 3.5 billion in areas above 29°C mean annual temperature by 2070 under RCP8.5/SSP3 (Xu et al. 2020)' },
      ],
      detail: `Single-hazard averages miss compound and cascading events: heat, drought, fire, floods and disease interact, and impacts cascade through food, water, infrastructure, markets and security. By 2100 the average person could face about three concurrent hazards without mitigation (Mora et al. 2018); climate is estimated to have influenced 3–20% of armed-conflict risk over the past century, with expert-elicited probabilities of substantial conflict increases rising from 13% at ~2°C to 26% at ~4°C (Mach et al. 2019, low confidence in mechanisms). Displacement context: 45.8 million disaster displacements in 2024 and 83.4 million internally displaced people at end-2024 (IDMC); high-income countries host 65.5% of the world's 304 million international migrants (UN DESA 2024).${corridor.inbound ? ` A corridor-weighted inbound ceiling for ${corridor.countryName} is ~${(corridor.inbound.migrants / 1e6).toFixed(1)} million people by ${corridor.inbound.dataYear}${corridor.inbound.shareOfPopulationPct !== null ? ` (≈${corridor.inbound.shareOfPopulationPct.toFixed(1)}% of 2024 population)` : ''} along existing 2024 diaspora ties — an upper-bound thought experiment, not a forecast.` : ''}`,
      source: 'Mora et al. 2018; Mach et al. 2019; Xu et al. 2020; IDMC GRID 2025; UN DESA 2024 + World Bank Groundswell; IPCC AR6 WGII',
    },
    {
      key: 'ecosystem', title: 'Ecosystem services & biodiversity', level: ecoLevel, confidence: 'High / very high for coral & fisheries',
      stats: [
        { label: 'Coral reefs', value: '70–90% loss at 1.5°C; >99% at 2°C', note: 'central tipping threshold ~1.2°C already crossed; ~84% reef area bleached 2023–25' },
        { label: 'Ocean animal biomass', value: '−15.5% ± 8.5% by 2080–2099', note: 'SSP5-8.5 vs 1995–2014; −5.7% ± 4.1% SSP1-2.6' },
        { label: 'Biome shifts & extinction', value: '~35% of land area; ~50% tropical marine species locally extinct', note: 'at/beyond ~4°C (medium confidence)' },
      ],
      detail: 'Ecosystem collapse is not only an ecological loss: coral reefs support the wellbeing of up to ~1 billion people, ~200 million people derive livelihoods from small-scale fisheries, and reef/fishery losses hit food security and coastal protection. At ~4°C, AR6 projects biome shifts across ~35% of global land and local extinction of ~50% of tropical marine species (medium confidence). Groundwater decline >0.5 m/yr is widespread and accelerated in 30% of regional aquifers (Jasechko et al. 2024), adding a slow-onset water and food risk.',
      source: 'IPCC AR6 WGII TS & Ch.16; IPCC SR1.5; Global Tipping Points Report 2025; Jasechko et al. 2024',
    },
  ];

  const globalMetrics = [
    { label: 'People facing water scarcity', value: '~4 billion at ~4°C', context: '800 million–3 billion at 2°C, up to ~4 billion at 4°C with a 9 billion population, climate change alone; exposure, not deaths', source: 'IPCC AR6 WGII FAQ 3 / SYR' },
    { label: 'Deadly heat exposure', value: '~48% (RCP2.6) → ~74% (RCP8.5) of people', context: '≥20 days/yr of conditions linked to lethal heat events by 2100', source: 'Mora et al. 2017' },
    { label: 'Outside human climate niche', value: '1–3 billion people', context: 'Within 50 years if people do not migrate; about 3.5 billion in areas with mean annual temperature above 29°C by 2070 (RCP8.5/SSP3). Exposure, not deaths.', source: 'Xu et al. 2020' },
    { label: 'Coral reefs & fisheries', value: '>99% reef loss at 2°C; ocean biomass −15.5%', context: 'SSP5-8.5 2080–2099; about 200 million fishery livelihoods at severe risk at ≥1.5°C', source: 'IPCC AR6 WGII; SR1.5' },
    { label: 'Synchronised maize shock risk', value: '7% at 2°C → 86% at 4°C', context: 'top 4 exporters each losing >10% in the same year; a global statistic, not a local food-shortage probability', source: 'Tigchelaar et al. 2018' },
    { label: 'Disaster displacement & corridors', value: corridorLine || '45.8 million displaced in 2024', context: '45.8 million disaster displacements in 2024; 83.4 million people internally displaced at end-2024; high-income countries host 65.5% of 304 million international migrants. Corridor ceiling is an upper bound, not a forecast.', source: 'IDMC GRID 2025; UN DESA 2024 + Groundswell' },
  ];

  const ukExposure = isUK ? {
    foodImportsPct: 40,
    suppliersPct: 44,
    shortStraitsPct: 18,
    fertiliserImportsPct: 60,
    tradeAtRisk: 'US$60+ billion a year',
    portLosses: 'US$2.5 billion a year',
    supplyShockGdp: '≥6% GDP loss within a decade (scenario)',
    amocArable: 'GB arable share ~32% → ~7% under AMOC collapse (Ritchie et al. 2020)',
    note: 'UK-specific exposure channels: ~40% of food imported by value (60% production-to-supply, 2025; all rice, 84% of fruit, 47% of fresh veg imported), 44% of food/feed/drink imports from five countries, 18% of import volume via the Short Straits, ~60% of nitrogen fertiliser imported; no phosphate-rock reserves; fertiliser products imported from >60 countries, trade and ports, finance, and AMOC-sensitive agriculture. These are shared systemic exposures, not a local collapse probability.',
    sheffieldContext: isSheffield
      ? 'Sheffield context: 22% of adults reported some food insecurity in 2021 and 2.5% went hungry (Sheffield Food Strategy, 2022); S6 Foodbank fed 46,359 people in 2025. A global price shock lands on household budgets even if supermarket shelves stay stocked; the PAC (Dec 2026) found the UK has no comprehensive food-supply contingency plan.'
      : null,
    sources: ['oxford', 'sun', 'ritchie', 'defra', 'pac', 'ar6_wg2'],
  } : null;

  const floorNote = year >= 2080
    ? `Systemic risk floor for ${SCENARIO_CODES[sc]} in ${year}: ${systemicLevel(floorScore)} or above${sc === 'ssp585' ? ' — at ~4.4°C the assessments indicate near-universal global food/water/ecosystem stress regardless of local geography' : ''}.`
    : 'Systemic risk is a shared global exposure; it is shown separately from the direct local physical hazard score.';

  let headline;
  if (level === 'Very high' || level === 'High') {
    headline = `Worldwide systems are under ${level.toLowerCase()} strain under ${meta.scenarioCode} at about ${warming.toFixed(1)}°C of warming. Even where the local climate hazard is low, imported food, trade, supply chains, tipping points and compound risks mean ${meta.place || 'this place'} is not insulated. This is shared worldwide exposure, not a local probability.`;
  } else {
    headline = `Worldwide systems are under ${level.toLowerCase()} strain under ${meta.scenarioCode} at about ${warming.toFixed(1)}°C of warming. This score is shared across places and shown separately from local hazard.`;
  }

  const sources = src('ar6_wg1', 'ar6_wg2', 'ar6_syr', 'lancet', 'sun', 'tigchelaar', 'tabari', 'kompas', 'amckay', 'gtp', 'baker', 'ditlevsen', 'mora18', 'mach', 'xu', 'jasechko', 'idmc', ...(isUK ? ['defra', 'pac', 'oxford', 'ritchie'] : []));

  // 2100 systemic band across all four pathways (same curve + place modifiers) for the gap card.
  const pathwayLevels = {};
  for (const k of SCENARIOS) {
    const b = baselineAt(warmingFor(k, 2100));
    const fl = k === 'ssp585' ? 65 : k === 'ssp245' ? 45 : k === 'ssp126' ? 25 : 0;
    const sc2100 = round1(Math.max(fl, Math.min(100, b + modifier)));
    pathwayLevels[k] = { scenarioCode: SCENARIO_CODES[k], score: sc2100, level: systemicLevel(sc2100) };
  }

  return {
    score, level, band: level, warmingC: warming, base: round1(base), modifier, modifierNotes, floor: floorScore ? systemicLevel(floorScore) : null,
    pathwayLevels,
    headline, components, globalMetrics, ukExposure, corridor, highIncome, isUK, amocRelevant,
    note: `${floorNote} Screening band only — not a probability of collapse or conflict. Components are qualitative bands mapped from warming-level evidence; confidence and counter-evidence are noted. Shared-exposure score; not a local probability.`,
    sources,
  };
}

/** Human lives impacted: global published ranges + UK/Sheffield evidence lens. */
export function buildHumanToll({ bundle, meta, p, systemic }) {
  const sc = SCENARIOS.includes(meta.scenario) ? meta.scenario : 'ssp370';
  const year = meta.year;
  const g = bundle.geo || {};
  const iso = g.iso3 ? String(g.iso3).toLowerCase() : null;
  const isUK = iso === 'gbr';
  // Global 2090s burden labels use end-of-century pathway warming; UK local scaling uses selected-year warming.
  const warming2100 = warmingFor(sc, 2100);
  const warmingYear = warmingFor(sc, year);

  const projections = {};
  for (const key of SCENARIOS) {
    const t = SYSTEMS_TABLE[key];
    projections[key] = {
      key,
      scenarioCode: SCENARIO_CODES[key],
      central: Math.round(t.central),
      low: Math.round(t.low),
      high: Math.round(t.high),
      adaptedLow: Math.round(t.central * 0.38),
      adaptedHigh: Math.round(t.central * 0.62),
      band: humanBurdenBand(t.central),
    };
  }
  const selected = projections[sc];
  const level = selected.band;

  const headline = `Worldwide total: under ${meta.scenarioCode} (~${warming2100.toFixed(1)}°C by 2100), heatwave-related deaths are projected at about ${fmtMillions(selected.central)} a year in the 2090s (95% uncertainty range ${fmtMillions(selected.low)}–${fmtMillions(selected.high)}) — worldwide burden band: ${level}. With stylised adaptation of 5–10% per decade that could fall by 38–62% (to about ${fmtMillions(selected.adaptedLow)}–${fmtMillions(selected.adaptedHigh)} a year). These are worldwide heatwave-only projections (2090s, SSP2 population baseline, no adaptation); they exclude most food-, water-, conflict- and disease-related deaths.`;

  // ---- UK / Sheffield local evidence lens ----
  let local = null;
  const placeName = (meta.place || '').toLowerCase();
  const lat = Number(g.lat), lon = Number(g.lon);
  const isSheffield = isUK && (/sheffield/.test(placeName) || (lat >= 53.2 && lat <= 53.6 && lon >= -1.8 && lon <= -1.2));
  if (isUK) {
    const nearest = g.nearestPlace || null;
    const pop = isSheffield ? 582493 : (nearest?.pop && nearest.distanceKm <= 50 ? Math.round(nearest.pop) : null);
    const popNote = isSheffield
      ? 'Population: 582,493 (ONS 2024 estimate via Sheffield City Council).'
      : (pop ? `Nearest populated place population ~${fmtInt(pop)} (Natural Earth urban population, illustrative).` : 'Population unavailable for local scaling.');
    // Jenkins et al. 2022 climate-only UK rate per 100,000 (derived from UK deaths / ~63.6m implied HECC baseline population)
    const ukRateClimate = interp(warmingYear, [[1.2, 2.19], [1.5, 3.75], [2.0, 4.93], [4.0, 14.07], [4.6, 16.5]]);
    const regionalFactor = isSheffield ? (1.41 / 2.52) : 1.0; // Yorkshire & Humber vs UK baseline HECC 2023
    const rateClimate = Number((ukRateClimate * regionalFactor).toFixed(2));
    // HECC 2023 RCP8.5 (~4.3°C) no-adaptation dynamic population rates (per 100,000/yr) at 2030s/2050s/2070s
    const heccKnots = isSheffield
      ? [[2010, 1.41], [2035, 3.25], [2055, 7.33], [2075, 13.65]]
      : [[2010, 2.52], [2035, 6.04], [2055, 15.06], [2075, 29.39]];
    const heccRate = Number(interp(year, heccKnots).toFixed(2));
    const heccRange = isSheffield
      ? (year >= 2070 ? [6.68, 17.80] : year >= 2050 ? [3.72, 11.93] : [null, null])
      : (year >= 2070 ? [14.13, 38.44] : [null, null]);
    const annualClimate = pop ? Math.round((rateClimate * pop) / 1e5) : null;
    const annualAgeing = pop ? Math.round((heccRate * pop) / 1e5) : null;
    const annualAgeingLow = pop && heccRange[0] ? Math.round((heccRange[0] * pop) / 1e5) : null;
    const annualAgeingHigh = pop && heccRange[1] ? Math.round((heccRange[1] * pop) / 1e5) : null;

    local = {
      available: true,
      place: isSheffield ? 'Sheffield' : meta.place,
      region: isSheffield ? 'Yorkshire & Humber' : 'UK-wide',
      isSheffield,
      population: pop,
      populationNote: popNote,
      warmingC: warmingYear,
      climateOnly: {
        ratePer100k: rateClimate,
        annualDeaths: annualClimate,
        label: `Illustrative, constant population, no adaptation — Jenkins et al. 2022 warming-level relationship${isSheffield ? ' scaled by Yorkshire & Humber / UK baseline ratio' : ''}`,
      },
      ageingStress: {
        ratePer100k: heccRate,
        annualDeaths: annualAgeing,
        rangeLow: annualAgeingLow,
        rangeHigh: annualAgeingHigh,
        referenceOnly: true,
        rangeLabel: 'HECC 2023 RCP8.5 (UKCP18; ≈4.4°C in AR6, ~4.3°C UKCP18 framing) high-warming reference stress test with dynamic population & ageing, no adaptation; values are linearly interpolated between 2010s/2030s/2050s/2070s knots and after 2075 hold the 2070s rate (2100 likely higher). For non-Sheffield UK places the UK-wide rate is applied to local population (not a regional rate). This is an RCP8.5 reference, not the selected pathway when warming is lower.',
      },
      vuln: isSheffield ? {
        pop65Pct: 17.0, pop75Pct: 8.2, incomeDeprivationPct: 27.8, acHouseholdsPct: 1.7, uhiC: '~2°C (spring transect; likely larger in summer)',
        note: 'Sheffield-specific: 17.0% aged 65+, 8.2% aged 75+, 27.8% income deprivation; Yorkshire & Humber household AC only 1.7%; eastern Sheffield has higher modelled heat mortality than west.',
      } : {
        acHouseholdsPct: 4.3,
        note: 'England-wide household AC access is 4.3%; 12% of English homes reported overheating in 2024. Local age and deprivation figures are not shown for this place.',
      },
      observed: {
        englandHeatDeaths: [
          { year: 2024, value: 1311, note: 'UKHSA; 929–1,692' },
          { year: 2025, value: 1504, note: 'UKHSA; 936–2,072' },
          { year: 2026, value: 5258, note: 'UKHSA interim May–September 2026; 4,410–6,105; provisional, highest since 2016' },
        ],
        note: isSheffield
          ? 'England-wide heat-associated deaths, not a Sheffield count. Sheffield recorded its longest sustained extreme-heat period on record in 2026 (Sheffield City Council).'
          : 'England-wide heat-associated deaths, not a local count for this place. UK heat episodes vary by region and year.',
      },
      studies: [
        ...(isSheffield ? [{ label: 'Liu et al. 2017 — Sheffield', value: '2020s: 0.7–1.2 deaths per 100,000/yr; 2050s no adaptation: 2.1–3.9 per 100,000/yr (~tripling); full adaptation: 0.6–1.6 per 100,000/yr', note: 'UKCP09 A1FI, 2050s, static 2011 population; east Sheffield significantly higher than west.' }] : []),
        { label: 'Jenkins et al. 2022 — UK warming levels', value: 'Climate-only UK heat deaths: 2,386/yr at 1.5°C, 3,136 at 2°C, 8,949 at 4°C; 54–76% from moderate 1–5°C exceedances above local thresholds', note: isSheffield ? 'Yorkshire & Humber daily-mean mortality threshold ~17.5°C; +2.0%/°C all ages, +3.3%/°C ages 85+.' : 'UK study; local mortality thresholds vary by region. +2.0%/°C all ages, +3.3%/°C ages 85+.' },
        isSheffield
          ? { label: 'HECC 2023 — UK / Yorkshire & Humber', value: 'UK 2050s: 10,889 deaths/yr (15.06 per 100,000); 2070s: 21,545/yr (29.39 per 100,000; range 14.13–38.44). Yorkshire & Humber 2050s: 7.33 (3.72–11.93); 2070s: 13.65 (6.68–17.80).', note: 'RCP8.5 ~4.3°C, dynamic population and ageing, no additional adaptation; not predictions, stress tests.' }
          : { label: 'HECC 2023 — UK average', value: 'UK 2050s: 10,889 deaths/yr (15.06 per 100,000); 2070s: 21,545/yr (29.39 per 100,000; range 14.13–38.44).', note: 'RCP8.5 ~4.3°C, dynamic population and ageing, no additional adaptation; not predictions, stress tests.' },
      ],
      netMortality: {
        label: 'Net temperature mortality (heat minus cold) — UK context only',
        value: isSheffield ? 'South Yorkshire −9.4 per 100,000/yr (UK −6.8) in 2050' : 'UK regional example: −9.4 per 100,000/yr (UK average −6.8) in 2050',
        detail: isSheffield
          ? 'Climate Impact Lab (2026): South Yorkshire at SSP2 and ~3°C by 2100, with income-driven adaptation, mean only; negative = fewer cold deaths. This is not 2100/SSP5-8.5 and not a Sheffield forecast. A negative net figure is not a pass: heat-only deaths still rise with ageing and high warming, and both can be true.'
          : 'Climate Impact Lab (2026): a UK regional example at SSP2 and ~3°C by 2100, with income-driven adaptation, mean only; negative = fewer cold deaths. This is not 2100/SSP5-8.5 and not specific to this place. A negative net figure is not a pass: heat-only deaths still rise with ageing and high warming, and both can be true.',
        source: 'Climate Impact Lab 2026',
        url: SOURCES.cil.url,
      },
      caveats: `Local deaths are illustrative scalings from regional/national models, not a local forecast. Most UK heat deaths come from moderate heat, ageing, care homes/hospitals, housing and lack of cooling — not days >35°C. Cooling access is low (${isSheffield ? 'Yorkshire & Humber 1.7% of households have AC' : 'England-wide 4.3% of households have AC'}), urban heat island and indoor heat are not fully captured, and adaptation may reduce but cannot be assumed to keep pace. Definitions differ: UKHSA counts heat-associated deaths during defined episodes; ${isSheffield ? 'Jenkins/HECC/Liu model' : 'Jenkins/HECC model'} heat-attributable excess deaths; Chen et al. count heatwave-day deaths on a relative definition. Do not compare them as one series.`,
      sources: src('hecc', 'jenkins', ...(isSheffield ? ['liu'] : []), 'ukhsa', 'cil'),
    };
  }

  const peopleAtRisk = [
    { label: 'Heat-related deaths worldwide — observed now', value: '~546,000 a year', context: 'Worldwide all-heat average for 2012–2021 (95% CI 362,000–688,000); WHO/WMO estimate ~489,000 a year for 2000–2019. Under-recording is likely; all-heat definition, wider than heatwave-only.', type: 'Observed', source: 'Lancet Countdown 2025; Zhao et al. 2021' },
    { label: `Heatwave deaths worldwide — ${SCENARIO_CODES[sc]}, 2090s`, value: `~${fmtMillions(selected.central)} a year`, context: `95% uncertainty range ${fmtMillions(selected.low)}–${fmtMillions(selected.high)} a year; with stylised adaptation of 5–10% per decade, about ${fmtMillions(selected.adaptedLow)}–${fmtMillions(selected.adaptedHigh)} a year. Heatwave-only (at least 2 days above the local 95th-percentile daily mean), includes population ageing; not directly comparable to all-heat estimates.`, type: 'Modelled projection', source: 'Chen et al. 2026' },
    { label: 'Cumulative direct temperature-related deaths, 2020–2100', value: '~83 million total', context: 'Worldwide central estimate at ~4.1°C (~4.6M in 2100); ~9M on the optimal ~2.4°C mitigation path. Direct heat only; excludes food, water, conflict and disease pathways — the author calls it a possible vast underestimate.', type: 'Modelled projection', source: 'Bressler 2021' },
    { label: 'Global mortality rate increase by 2100', value: '+73 per 100,000 people', context: 'Worldwide, RCP8.5 with income growth and adaptation; +221 without adaptation or income growth; worth about 3.2% of global GDP (IQR −5.4% to 9.1%). Temperature-related mortality only.', type: 'Modelled projection', source: 'Carleton et al. 2022' },
    { label: 'People facing water scarcity worldwide', value: '~4 billion people', context: 'At ~4°C of warming with a 9 billion population, climate change alone (800 million–3 billion at 2°C); this is exposure, not deaths.', type: 'Exposure', source: 'IPCC AR6 WGII/SYR' },
    { label: 'People exposed to deadly heat worldwide', value: '~48% → ~74% of people', context: 'RCP2.6 vs RCP8.5 by 2100: share facing at least 20 days a year of conditions linked to lethal heat events; exposure, not deaths.', type: 'Exposure', source: 'Mora et al. 2017' },
    { label: 'People outside the human climate niche', value: '1–3 billion people', context: 'Within 50 years if people do not migrate; about 3.5 billion in areas with mean annual temperature above 29°C by 2070 under RCP8.5/SSP3. Exposure, not deaths.', type: 'Exposure', source: 'Xu et al. 2020' },
    { label: 'Additional people at risk of hunger by 2050', value: '8–80 million people', context: 'Across scenarios (RCP6.0); up to 183 million additional undernourished people in low-income countries under high vulnerability and warming (SSP3-RCP6.0). A single-model economic stress test reaches 0.56 billion (RCP4.5-SSP2), 0.94 billion (RCP8.5-SSP2) or 1.36 billion (RCP8.5-SSP3) additional severely food insecure by 2050 — an upper-tail estimate, not central.', type: 'Modelled projection', source: 'IPCC AR6 WGII Ch.16/FAQ3; Kompas et al. 2024' },
    { label: 'Extra people in moderate or severe food insecurity (2023)', value: '+123 million people', context: 'Worldwide, associated with droughts and heatwaves; observed attribution.', type: 'Observed', source: 'Lancet Countdown 2025' },
    { label: 'People exposed to coastal flooding at 2 m sea-level rise', value: '~480 million people', context: 'Worldwide annual coastal flooding exposure in a low-likelihood, high-impact sea-level tail (2 m); not a forecast.', type: 'Exposure', source: 'Global Tipping Points Report 2023' },
  ];

  const regionalNote = !isUK
    ? (g.continent === 'Europe'
      ? 'Regional context (Chen et al. 2026): Western Europe ~798,000 heatwave deaths/year in the 2090s under SSP5-8.5 (432,716–1,260,991).'
      : (systemic?.highIncome
        ? 'Regional context (Chen et al. 2026): high-income regions ~1.35 million heatwave deaths/year in the 2090s under SSP5-8.5 (784,280–2,061,015).'
        : 'Global heatwave, exposure and vulnerability evidence is shown above instead.'))
    : null;

  return {
    level,
    band: level,
    bandScale: 'Ordinal worldwide burden band from central 2090s heatwave-related deaths (Chen et al. 2026, no extra adaptation): Moderate under 6 million · High 6–11 million · Very high 11–15 million · Extreme over 15 million deaths a year. A simple screening label, not a probability; heatwave-only definition.',
    warmingC: warming2100,
    scenario: sc,
    selected,
    projections,
    headline,
    global: {
      currentHeatDeaths: { central: 546000, low: 362127, high: 687553, who: 489000, period: '2012–2021', source: 'Lancet Countdown 2025; WHO/WMO' },
      adaptationNote: isUK
        ? 'Chen et al. 2026 stylised adaptation of 5% or 10% per decade reduces SSP5-8.5 2090s heatwave deaths by ~38% (to 10.3M) or ~62% (to 6.4M). Observed 2025 England deaths were below modelled expectation (1,504 vs 3,039), while 2026 set a record (5,258 interim) — adaptation cannot be assumed to keep pace.'
        : 'Chen et al. 2026 stylised adaptation of 5% or 10% per decade reduces SSP5-8.5 2090s heatwave deaths by ~38% (to 10.3M) or ~62% (to 6.4M). This is a sensitivity, not a forecast: real-world heat mortality depends on alerts, behaviour, cooling access and health systems, and adaptation cannot be assumed to keep pace.',
      peopleAtRisk,
      regionalNote,
    },
    local,
    note: `Human-toll band is an ordinal screening label mapped from the central Chen et al. 2026 heatwave mortality projection for the selected pathway; it is not a probability and no 0–100 toll score is produced. It excludes most food-, water-, conflict- and disease-mediated deaths; the paper's SSP5-8.5 stylised adaptation sensitivity could cut heat mortality 38–62%; exposure counts are not deaths.${isUK ? ' UK local numbers are illustrative scalings from regional/national models, not a forecast for any individual place.' : ''}`,
    sources: src('lancet', 'chen', 'bressler', 'carleton', 'xu', 'mora17', 'ar6_wg2', 'gtp', 'kompas', ...(isUK ? ['hecc', 'jenkins', 'ukhsa', 'cil'] : []), ...(isSheffield ? ['liu'] : [])),
  };
}

/**
 * Full-picture "How Cooked?" verdict.
 * Rule: worst-dimension between direct local physical hazard band and global & systemic chain-risk band.
 * The human-toll band sits alongside as equal global context and is named in the copy, but is not
 * averaged or folded into the place band (it is global and shared across places).
 */
const BAND_ORDER = ['Low', 'Moderate', 'High', 'Very high', 'Extreme'];
const TIER_KEY_BY_LEVEL = { Low: 'mostly-fine', Moderate: 'heating-up', High: 'in-trouble', 'Very high': 'deep-trouble', Extreme: 'existential' };
function worstBand(a, b) {
  return BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b) ? a : b;
}

export function buildCooked({ p, meta, systemic, humanToll }) {
  const observedMode = meta.dataMode === 'observed';
  const localScore = round1(p.overall);
  const localTier = scoreTier(localScore);
  const localLevel = localTier.short;
  const systemicLevel = systemic.level;
  const humanLevel = humanToll.level;
  // In observed-history mode the top-line verdict reflects the actual observed heat + rain
  // screen; global systemic risk and the 2090s human-toll projections stay as separate
  // context and are not blended into an observed-year verdict.
  const overallLevel = observedMode ? localLevel : worstBand(localLevel, systemicLevel);
  const tier = observedMode
    ? { key: localTier.key, label: `${localTier.label} (observed year, partial)`, short: localTier.short }
    : { key: TIER_KEY_BY_LEVEL[overallLevel], label: `${overallLevel} risk`, short: overallLevel };
  const localLow = localLevel === 'Low';
  const sysSevere = systemicLevel === 'High' || systemicLevel === 'Very high';
  const scenarioCode = meta.scenarioCode || SCENARIO_CODES[meta.scenario] || 'the selected pathway';
  const tone = (word) => (word === 'Very high' ? 'very high' : word.toLowerCase());
  const article = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
  const centralTxt = fmtMillions(humanToll.selected.central);
  const lowTxt = fmtMillions(humanToll.selected.low);
  const highTxt = fmtMillions(humanToll.selected.high);

  const place = meta.place || 'This place';
  const localWord = (word) => word.toLowerCase();
  const observedHeadline = `Observed ${meta.year} at ${place}: the actual reanalysis heat + rain-extreme screen is ${localWord(localLevel)} (${Math.round(localScore)}/100, partial — SPEI-12 drying, basin water stress and coastal exposure are not single-year observations and are excluded, not scored as zero). Shared global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100, projection context), and the ~${centralTxt} worldwide heatwave deaths a year figure is a 2090s projection — not an observed ${meta.year} count.`;
  const observedVerdict = `Observed ${meta.year} history at ${place}: ${Math.round(localScore)}/100 on the partial local screen (${localWord(localLevel)}; heat + rain extremes only). Compare with the ${scenarioCode} same-year and 2050 forecasts in the Reality check — one observed year is weather, not climate.`;
  const headline = observedMode ? observedHeadline : `Overall risk is ${tone(overallLevel)}. It is the worse of two scores, never an average: ${place}'s own local hazard is ${localWord(localLevel)} (${Math.round(localScore)}/100, local only), while global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100, shared worldwide exposure to food, trade, tipping points and conflict). Human toll is tracked separately as a worldwide issue: about ${centralTxt} heatwave-related deaths a year in the 2090s (95% range ${lowTxt}–${highTxt}; ${humanLevel}; heatwave-only, includes population ageing, excludes most food, water, conflict and disease deaths).`;

  let verdictShort;
  if (observedMode) {
    verdictShort = observedVerdict;
  } else if (localLow && sysSevere) {
    verdictShort = `${place}'s own climate hazard is low (${Math.round(localScore)}/100, local only), but the wider world it depends on is in trouble: global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100) and worldwide heatwave deaths could reach about ${centralTxt} a year in the 2090s (${humanLevel} burden band — a worldwide total, heatwave-only). Locally mild does not mean safe under ${scenarioCode}.`;
  } else if (localLow) {
    verdictShort = `${place}'s own climate hazard is low (${Math.round(localScore)}/100, local only), and global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100). Worldwide heatwave deaths are projected at about ${centralTxt} a year in the 2090s (${humanLevel} burden band — a worldwide total). Not safe — but far less dangerous than high-emissions pathways.`;
  } else if (overallLevel === 'Moderate') {
    verdictShort = `${place}'s own climate hazard is moderate (${Math.round(localScore)}/100) and global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100). Worldwide heatwave deaths: about ${centralTxt} a year in the 2090s (${humanLevel}). Adaptation and emissions cuts both matter.`;
  } else if (overallLevel === 'High') {
    verdictShort = `${place}'s own climate hazard is ${tone(localLevel)} (${Math.round(localScore)}/100) and global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100). The risks arrive through local extremes and global food, trade and supply chains. Worldwide heatwave deaths: about ${centralTxt} a year in the 2090s.`;
  } else if (overallLevel === 'Very high') {
    verdictShort = `${place}'s own climate hazard is ${tone(localLevel)} (${Math.round(localScore)}/100) and global chain risk is ${tone(systemicLevel)} (${Math.round(systemic.score)}/100). Multiple systems are under real strain. Worldwide heatwave deaths: about ${centralTxt} a year in the 2090s.`;
  } else {
    verdictShort = `${place}'s own climate hazard is extreme (${Math.round(localScore)}/100). This needs transformative adaptation and rapid emissions cuts. Worldwide heatwave deaths: about ${centralTxt} a year in the 2090s.`;
  }

  return {
    level: overallLevel,
    band: overallLevel,
    tier,
    localScore,
    localTier,
    localLevel,
    systemicScore: systemic.score,
    systemicLevel,
    humanTollLevel: humanLevel,
    humanTollBand: humanLevel,
    humanTollCentral: humanToll.selected.central,
    rule: observedMode ? 'observed-partial-local' : 'worst-dimension',
    headline,
    verdictShort,
    formulaNote: observedMode
      ? 'Observed-history band = partial direct local screen from observed heat and rain extremes only (65% weighted blend + 35% worst hazard; SPEI-12 drying, water stress and coastal exposure not observed and excluded, not scored as zero). Shared global chain risk and the 2090s human-toll band are shown as separate projection context, not blended into this observed-year verdict.'
      : 'How Cooked? full-picture band = worse of direct local physical hazard band and global & systemic chain-risk band (worst-dimension rule, never an average or weighted sum). Local physical arithmetic is unchanged. The global human-toll band is shown alongside as equal context and is named in the verdict copy, but is not folded into the place band because it is a global burden shared across places.',
  };
}
