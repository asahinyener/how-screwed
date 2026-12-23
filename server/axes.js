/**
 * Country × impact-area matrix.
 *
 * Each axis is scored by fixed rules that combine:
 *   1. Real country indicators from the baked World Bank matrix (server/data/country_axes.json)
 *      — demographics, health spending, food imports, undernourishment, freshwater, electricity,
 *      trade openness, debt, forest cover, etc., with data year and coverage;
 *   2. Local climate projections for the selected place, year and pathway (heat, drying, rain,
 *      basin water stress, coast, extreme-weather/AMOC watch, migration and corridor data);
 *   3. Published global/regional evidence anchors (Chen et al. 2026, HECC/Jenkins/Liu, Sun et al.
 *      2024, Oxford ECI 2025, Groundswell + UN DESA, IPCC AR6, etc.).
 *
 * Every area returns a transparent 0–100 screening score (higher = more exposed / lower capacity),
 * an ordinal band, key country metrics, an impact estimate with definition/context, a confidence
 * label, a data-basis label (country data vs income/region proxy) and sources. Where a country
 * indicator is missing, we use the income-group/region/world average and say so.
 * No country-specific death toll is fabricated outside the documented UK heat-health evidence lens.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { warmingFor } from './cooked.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'country_axes.json'), 'utf8'));

export const AXES = [
  { key: 'heatHealth', title: 'Heat & health', question: 'How many people are vulnerable to dangerous heat, and how strong is the health system?' },
  { key: 'food', title: 'Food & agriculture', question: 'How exposed is food supply to local crop stress and global food-system shocks?' },
  { key: 'water', title: 'Water', question: 'Is freshwater scarce per person, and how stressed is the local basin?' },
  { key: 'infrastructure', title: 'Energy & infrastructure', question: 'How exposed are power, buildings and transport to local extremes?' },
  { key: 'trade', title: 'Trade & supply chains', question: 'How exposed is the economy to imported food, inputs and global supply-chain shocks?' },
  { key: 'conflict', title: 'Conflict & fragility', question: 'What is the country fragility context, and how does climate interact with conflict risk?' },
  { key: 'migration', title: 'Migration & displacement', question: 'What do climate-migration projections or corridor ceilings show for this country?' },
  { key: 'ecosystems', title: 'Ecosystems & fisheries', question: 'How exposed are forests, soil, reefs and fisheries?' },
  { key: 'tipping', title: 'Tipping points & sea level', question: 'How close are Earth-system tipping watches and sea-level rise for this place?' },
  { key: 'adaptation', title: 'Adaptation & fiscal capacity', question: 'Can the country fund and deliver adaptation when impacts arrive?' },
];

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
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
export function band(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return 'No data';
  const s = Number(score);
  if (s < 20) return 'Low';
  if (s < 40) return 'Moderate';
  if (s < 60) return 'High';
  if (s < 80) return 'Very high';
  return 'Extreme';
}
function weighted(parts) {
  const valid = parts.filter(([v, w]) => v !== null && v !== undefined && !Number.isNaN(v) && w > 0);
  if (!valid.length) return 0;
  const wsum = valid.reduce((s, [, w]) => s + w, 0);
  return clamp(valid.reduce((s, [v, w]) => s + v * w, 0) / wsum);
}
const round1 = (v) => Math.round(v * 10) / 10;
const fmtInt = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
const fmtM = (n) => {
  if (n === null || n === undefined) return '—';
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(1)} billion`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  if (Math.abs(n) >= 1e4) return `${Math.round(n / 1e3).toLocaleString('en-US')},000`;
  return fmtInt(n);
};
const fmtPct = (v, d = 1) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(d)}%`);
const fmtNum = (v, d = 0) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));

const SOURCES = {
  wb: { label: 'World Bank Open Data (WDI) — country indicators', url: 'https://data.worldbank.org/' },
  chen: { label: 'Chen et al. (2026), eBioMedicine — global heatwave mortality projections', url: 'https://doi.org/10.1016/j.ebiom.2026.106419' },
  hecc: { label: 'UKHSA HECC 2023 — temperature chapter', url: 'https://assets.publishing.service.gov.uk/media/659ff712e96df5000df844bf/HECC-report-2023-chapter-2-temperature.pdf' },
  jenkins: { label: 'Jenkins et al. (2022), Environmental Research Letters — UK heat mortality', url: 'https://doi.org/10.1088/1748-9326/ac9cf3' },
  liu: { label: 'Liu et al. (2017), Building and Environment — Sheffield overheating & mortality', url: 'https://doi.org/10.1016/j.buildenv.2017.05.028' },
  ar6wg2: { label: 'IPCC AR6 WGII (2022) — impacts, adaptation and vulnerability', url: 'https://www.ipcc.ch/report/ar6/wg2/' },
  defra: { label: 'Defra — UK Food Security Report 2024 / Food Security Digest 2026', url: 'https://www.gov.uk/government/statistics/united-kingdom-food-security-report-2024' },
  pac: { label: 'Public Accounts Committee (2026) — resilience of the UK food supply', url: 'https://publications.parliament.uk/pa/cm5902/cmselect/cmpubacc/717/report.html' },
  sheffieldFood: { label: 'Sheffield City Council (2022) — A Food Strategy for Sheffield', url: 'https://sheffield.gov.uk/sites/default/files/2026-04/sheffield-food-strategy.pdf' },
  sun: { label: 'Sun et al. (2024), Nature — supply-chain amplification of heat risk', url: 'https://doi.org/10.1038/s41586-024-07147-z' },
  oxford: { label: 'Oxford ECI (2025) — UK Systemic Resilience Report', url: 'https://www.eci.ox.ac.uk/sites/default/files/2025-05/UK_Systemic_Resilience_Report_2025%5BWeb%5D.pdf' },
  tigchelaar: { label: 'Tigchelaar et al. (2018), PNAS — synchronised maize shocks', url: 'https://doi.org/10.1073/pnas.1718031115' },
  mach: { label: 'Mach et al. (2019), Nature — climate as a risk factor for armed conflict', url: 'https://doi.org/10.1038/s41586-019-1300-6' },
  groundswell: { label: 'World Bank Groundswell — internal climate migration projections', url: 'https://sedac.ciesin.columbia.edu/data/set/climmig-groundswell-pop-mig-proj-1-8-ssps-rcps-2010-2050' },
  undesal: { label: 'UN DESA International Migrant Stock 2024', url: 'https://www.un.org/development/desa/pd/content/international-migrant-stock' },
  idmc: { label: 'IDMC Global Report on Internal Displacement 2025', url: 'https://www.internal-displacement.org/global-report/grid2025/' },
  amckay: { label: 'Armstrong McKay et al. (2022), Science — climate tipping points', url: 'https://doi.org/10.1126/science.abn7950' },
  gtp: { label: 'Global Tipping Points Report 2025', url: 'https://global-tipping-points.org/resources-gtp/report-2025/' },
  ar6wg1: { label: 'IPCC AR6 WGI (2021) — AMOC, sea level and extremes', url: 'https://www.ipcc.ch/report/ar6/wg1/' },
  wri: { label: 'WRI Aqueduct 4.0 — water risk indicators', url: 'https://www.wri.org/aqueduct' },
  baker: { label: 'Baker et al. (2025), Nature — Atlantic overturning under climate extremes', url: 'https://doi.org/10.1038/s41586-024-08544-0' },
  ditlevsen: { label: 'Ditlevsen & Ditlevsen (2023; correction 2025), Nature Communications — AMOC warning', url: 'https://doi.org/10.1038/s41467-023-39810-w' },
  ritchie: { label: 'Ritchie et al. (2020), Nature Food — GB land use after AMOC tipping', url: 'https://doi.org/10.1038/s43016-019-0011-3' },
  lancet: { label: 'Lancet Countdown 2025 report', url: 'https://lancetcountdown.org/2025-report/' },
  unep: { label: 'UNEP Adaptation Gap Report 2025', url: 'https://www.unep.org/resources/adaptation-gap-report-2025-running-empty' },
  jasechko: { label: 'Jasechko et al. (2024), Nature — global groundwater decline', url: 'https://doi.org/10.1038/s41586-023-06879-8' },
};
const src = (...keys) => [...new Set(keys)].map((k) => ({ key: k, ...SOURCES[k] })).filter((x) => x && x.label);

function wbRegionFor(geo) {
  const continent = geo?.continent || '';
  const sub = geo?.subregion || '';
  if (/Europe/i.test(continent)) return 'Europe & Central Asia';
  if (/Africa/i.test(continent)) return /Northern Africa/i.test(sub) ? 'Middle East, North Africa, Afghanistan & Pakistan' : 'Sub-Saharan Africa';
  if (/North America/i.test(continent)) return /Central America|Caribbean/i.test(sub) ? 'Latin America & Caribbean' : 'North America';
  if (/South America/i.test(continent)) return 'Latin America & Caribbean';
  if (/Oceania/i.test(continent)) return 'East Asia & Pacific';
  if (/Asia/i.test(continent)) {
    if (/Southern Asia/i.test(sub)) return 'South Asia';
    if (/Western Asia/i.test(sub)) return 'Middle East, North Africa, Afghanistan & Pakistan';
    return 'East Asia & Pacific';
  }
  return null;
}

export function buildAxisMatrix({ bundle, meta, p, hazards, extreme, migration, systemic, humanToll }) {
  const geo = bundle.geo || {};
  const iso3 = String(geo.iso3 || '').toUpperCase();
  const wbCountry = DATA.countries[iso3] || null;
  const regionKey = wbCountry?.region || wbRegionFor(geo);
  const regionAgg = (regionKey && DATA.aggregates.regions[regionKey]) || null;
  const incomeKey = wbCountry?.income || null;
  const incomeAgg = (incomeKey && DATA.aggregates.incomes[incomeKey]) || null;
  const worldAgg = DATA.aggregates.world;
  const countryName = wbCountry?.name || geo.countryOfficial || geo.country || meta.place;
  const incomeName = wbCountry?.incomeName || 'income group n/a';
  const place = meta.place;
  const warming = meta.warmingC ?? warmingFor(meta.scenario, meta.year);
  const isUK = String(geo.iso3 || '').toUpperCase() === 'GBR';
  const placeNameLower = String(place || '').toLowerCase();
  const isSheffield = isUK && (/sheffield/.test(placeNameLower) || (Math.abs(Number(geo.lat) - 53.38) < 0.25 && Math.abs(Number(geo.lon) + 1.47) < 0.35));
  const indicators = wbCountry?.indicators || {};
  const ind = (k) => (indicators[k] && indicators[k].value !== null && indicators[k].value !== undefined ? indicators[k].value : null);
  const indYear = (k) => (indicators[k] && indicators[k].year ? indicators[k].year : null);

  const baseFor = (key) => {
    const c = wbCountry?.axisBaseline?.[key];
    if (c && c.score !== null && c.score !== undefined && (c.coverage ?? 1) >= 0.4) {
      return { score: c.score, basis: 'country', coverage: c.coverage ?? 1, level: c.level || band(c.score) };
    }
    if (incomeAgg && incomeAgg[key] !== null && incomeAgg[key] !== undefined) {
      return { score: incomeAgg[key], basis: 'income', coverage: 0, level: band(incomeAgg[key]) };
    }
    if (regionAgg && regionAgg[key] !== null && regionAgg[key] !== undefined) {
      return { score: regionAgg[key], basis: 'region', coverage: 0, level: band(regionAgg[key]) };
    }
    return { score: worldAgg[key] ?? 50, basis: 'world', coverage: 0, level: band(worldAgg[key] ?? 50) };
  };
  const basisLabel = (b, extra = '') => {
    if (b.basis === 'country') return `Country data${extra ? ' + ' + extra : ''}`;
    if (b.basis === 'income') return `Income-group proxy${extra ? ' + ' + extra : ''} (country indicator missing)`;
    if (b.basis === 'region') return `Regional proxy${extra ? ' + ' + extra : ''} (country indicator missing)`;
    return `World-average proxy${extra ? ' + ' + extra : ''} (country data missing)`;
  };
  const confidenceFor = (b, local = true) => {
    if (b.basis === 'country' && b.coverage >= 0.7) return local ? 'Medium–High' : 'Medium';
    if (b.basis === 'country' && b.coverage >= 0.45) return 'Medium';
    return 'Low–Medium';
  };

  const d = p.dry.raw, h = p.heat.raw;
  const hd30 = h.hd30 ?? 0, hd35 = h.hd35 ?? 0, hd40 = h.hd40 ?? 0, tr = h.tr ?? 0;
  const pop = ind('population');
  const pop65 = ind('pop65');
  const olderPeople = pop !== null && pop65 !== null ? (pop * pop65) / 100 : null;
  const waterRatio = p.water?.ratio ?? null;

  // ---------- the ten areas ----------
  const areas = [];

  // 1. Heat & health
  {
    const b = baseFor('heatHealth');
    const localHeat = weighted([
      [p.pillars.heat ?? 0, 0.55],
      [interp(hd30, [[0, 0], [5, 12], [15, 32], [35, 60], [70, 85], [110, 100]]), 0.25],
      [interp(warming, [[1.3, 8], [1.8, 22], [2.7, 42], [3.6, 64], [4.4, 84]]), 0.2],
    ]);
    const score = round1(weighted([[b.score, 0.42], [localHeat, 0.58]]));
    const level = band(score);
    const localToll = humanToll.local?.available ? humanToll.local : null;
    const healthExp = ind('healthExp'), oop = ind('oopHealth');
    areas.push({
      key: 'heatHealth', title: 'Heat & health', question: AXES[0].question,
      score, level, confidence: localToll ? 'Medium–High' : confidenceFor(b, 'local projections'), basis: basisLabel(b, 'local climate projections'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `People aged 65+ (${countryName})`, value: olderPeople !== null ? `${(olderPeople / 1e6).toFixed(1)} million` : 'Country data missing', note: pop65 !== null ? `${pop65.toFixed(1)}% of ${fmtM(pop)} people (World Bank, ${indYear('pop65') || 'latest'})` : 'Using an income/region proxy for age structure' },
        { label: `Local heat by ${meta.year}`, value: hd30 === null ? 'Local heat data unavailable' : `${fmtNum(hd30,1)} days ≥30°C`, note: `${fmtNum(hd35,1)} days ≥35°C · ${fmtNum(tr,1)} tropical nights · about +${fmtNum((h.tas ?? 0) - (h.baseTas ?? 0),1)}°C mean warming` },
        { label: `Health spending (${countryName})`, value: healthExp !== null ? `${healthExp.toFixed(1)}% of GDP` : 'Country data missing', note: oop !== null ? `${oop.toFixed(1)}% paid out-of-pocket (World Bank, ${indYear('oopHealth') || 'latest'})` : `Income group: ${incomeName}` },
      ],
      estimate: localToll ? {
        label: `Heat-only deaths in ${localToll.place} — illustrative local estimate`,
        value: `~${localToll.climateOnly.annualDeaths === null || localToll.climateOnly.annualDeaths === undefined ? '—' : Number(localToll.climateOnly.annualDeaths).toLocaleString('en-US')} a year at ${localToll.warmingC.toFixed(1)}°C`,
        context: `Local scaling: ${localToll.climateOnly.ratePer100k} per 100,000 a year, constant population and no adaptation (Jenkins et al. 2022). HECC 2023 RCP8.5 ageing-population stress test (linear interpolation between 2010s/2030s/2050s/2070s knots; 2070s held after 2075; UK-wide rates for non-Sheffield UK places): ~${Number(localToll.ageingStress.annualDeaths).toLocaleString('en-US')} a year${localToll.ageingStress.rangeLow !== null && localToll.ageingStress.rangeHigh !== null ? ` (range ${Number(localToll.ageingStress.rangeLow).toLocaleString('en-US')}–${Number(localToll.ageingStress.rangeHigh).toLocaleString('en-US')})` : ''}. Not a forecast.`,
      } : {
        label: 'Heat-health impact score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `Screening estimate from country age structure and health-system capacity plus local projected heat. No country-specific death forecast is invented for places without a documented local heat-health model.`,
      },
      detail: `Heat-health impact is ${level.toLowerCase()} here. ${pop65 !== null ? `In ${countryName}, about ${pop65.toFixed(1)}% of people are aged 65+ (${olderPeople !== null ? (olderPeople / 1e6).toFixed(1) + ' million people' : 'older population'}), and health spending is ${healthExp !== null ? healthExp.toFixed(1) + '% of GDP' : 'not available'}. ` : ''}Locally, the median projection reaches ${fmtNum(hd30,1)} days ≥30°C and ${fmtNum(hd35,1)} days ≥35°C a year by ${meta.year}, with ${fmtNum(tr,1)} tropical nights. ${isUK ? 'Most UK heat deaths come from moderate heat, ageing and housing rather than only days above 35°C, so the score blends local heat with who is vulnerable rather than relying on the 35°C threshold alone.' : 'Heat deaths are concentrated among older people and people without cooling or adequate housing, so the score blends local projected heat with age structure and health-system capacity rather than relying on the 35°C threshold alone.'}`,
      sources: src('wb', 'chen', 'ar6wg2', ...(isUK ? ['jenkins', 'hecc'] : []), ...(isSheffield ? ['liu'] : [])),
    });
  }

  // 2. Food & agriculture
  {
    const b = baseFor('food');
    const under = ind('undernourish'), agri = ind('agriGdp'), foodImp = ind('foodImports'), yieldKg = ind('cerealYield'), arable = ind('arable');
    const localAg = weighted([
      [p.pillars.dry ?? 0, 0.4], [p.pillars.wet ?? 0, 0.25], [p.pillars.heat ?? 0, 0.2], [p.pillars.water ?? 0, 0.15],
    ]);
    const globalFood = interp(warming, [[1.3, 15], [1.8, 28], [2.7, 50], [3.6, 70], [4.4, 86]]);
    const score = round1(weighted([[b.score, 0.4], [localAg, 0.25], [globalFood, 0.35]]));
    const level = band(score);
    const underPeople = pop !== null && under !== null ? (pop * under) / 100 : null;
    // World Bank reports 2.5% as the minimum threshold for prevalence of undernourishment (values below it are recorded as 2.5).
    const underIsFloor = under !== null && under <= 2.5;
    const isShef = isSheffield;
    areas.push({
      key: 'food', title: 'Food & agriculture', question: AXES[1].question,
      score, level, confidence: confidenceFor(b, 'local climate-hazard proxy'), basis: basisLabel(b, 'local climate-hazard proxy'), countrySpecific: b.basis === 'country',
      metrics: isUK ? [
        { label: 'Food imported (UK)', value: '~40% of food by value', note: `Defra 2024/2026: 60% production-to-supply in 2025; 44% of food/feed/drink imports from five countries` },
        { label: `Local climate-hazard proxy (${place})`, value: `${Math.round(localAg)}/100`, note: `Heat, drying, rain and water stress in ${place} by ${meta.year} — not a crop-model yield projection` },
        isShef
          ? { label: 'Sheffield food insecurity', value: '22% of adults (2021)', note: '2.5% went hungry; S6 Foodbank fed 46,359 people in 2025 — affordability channel' }
          : { label: 'Global food-system stress', value: `${Math.round(globalFood)}/100`, note: `Worldwide food-system stress at ~${warming.toFixed(1)}°C; UK food vulnerability baseline ${Math.round(b.score)}/100` },
      ] : [
        { label: `Undernourishment (${countryName})`, value: under === null ? 'Country data missing' : underIsFloor ? 'At or below 2.5%' : `${under.toFixed(1)}% of people`, note: under === null ? 'Using an income/region proxy' : underIsFloor ? `World Bank minimum reporting threshold (${indYear('undernourish') || 'latest'}); could be lower — not a precise count` : `About ${fmtM(underPeople)} people (World Bank, ${indYear('undernourish') || 'latest'})` },
        { label: `Agriculture (${countryName})`, value: agri !== null ? `${agri.toFixed(1)}% of GDP` : 'Country data missing', note: arable !== null ? `${arable.toFixed(1)}% arable land · cereal yield ${yieldKg !== null ? fmtNum(yieldKg) + ' kg/ha' : 'n/a'}` : `Cereal yield ${yieldKg !== null ? fmtNum(yieldKg) + ' kg/ha' : 'n/a'}` },
        { label: `Food imports (${countryName})`, value: foodImp !== null ? `${foodImp.toFixed(1)}% of merchandise imports` : 'Country data missing', note: 'Share of goods imports, not of calories eaten — rich importers understate food dependence this way' },
      ],
      estimate: isUK ? {
        label: 'UK food-import exposure',
        value: '~40% of food imported by value',
        context: `44% of food/feed/drink imports come from five countries; 18% of import volume enters via the Short Straits (42% of dairy and eggs); ~60% of nitrogen fertiliser is imported (and no phosphate-rock reserves).${isShef ? ' 22% of Sheffield adults reported some food insecurity in 2021 and 2.5% went hungry (Sheffield Food Strategy 2022).' : ''} Global food-system stress at ~${warming.toFixed(1)}°C adds price and supply-chain risk.`,
      } : {
        label: underPeople !== null && !underIsFloor ? 'People undernourished today (country data)' : 'Food-system impact score',
        value: underPeople !== null && !underIsFloor ? `~${fmtM(underPeople)} people (${under.toFixed(1)}%)` : `${Math.round(score)}/100 · ${level}`,
        context: `World Bank, ${indYear('undernourish') || 'latest'}${underIsFloor ? ' (undernourishment at or below the 2.5% minimum reporting threshold)' : ''}. Climate food-system impact score: ${Math.round(score)}/100 (${level}) — blends country food vulnerability (${Math.round(b.score)}/100), local crop hazard (${Math.round(localAg)}/100) and global food-system stress at ~${warming.toFixed(1)}°C (${Math.round(globalFood)}/100).`,
      },
      detail: `Food-system impact is ${level.toLowerCase()} here. ${isUK ? 'The UK imports about 40% of its food by value and is exposed to global breadbasket, fertiliser and shipping shocks mainly through prices and critical inputs, even where local harvests hold up.' : `${under === null ? 'Country undernourishment data is missing' : underIsFloor ? `In ${countryName}, the World Bank reports undernourishment at or below its 2.5% minimum reporting threshold (${indYear('undernourish') || 'latest'})` : `In ${countryName}, about ${under.toFixed(1)}% of people are undernourished today`}; agriculture is ${agri !== null ? agri.toFixed(1) + '% of GDP' : 'a small or unrecorded share of GDP'}. The local climate-hazard proxy is ${Math.round(localAg)}/100 by ${meta.year} (not a crop-yield model).`} At ~${warming.toFixed(1)}°C, global food-system stress is ${level === 'Low' ? 'moderate' : 'high'}: AR6 projects 8–80 million more people at risk of hunger by 2050 (RCP6.0) and the annual probability that the top four maize exporters each lose >10% in the same year is ~7% at 2°C and 86% at 4°C (global; no adaptation or breeding gains assumed). ${isUK ? 'A rich importing country is not insulated from global food-price and supply shocks even where local harvests hold up.' : incomeKey === 'HIC' ? 'A high-income importing economy is not insulated from global food-price and supply shocks even where local harvests hold up.' : (incomeKey === 'LIC' || incomeKey === 'LMC' ? 'A lower-income agrarian economy faces both local crop stress and global food-price shocks, with less fiscal room to buffer them.' : 'This economy faces both local crop stress and global food-price shocks.')}`,
      sources: src('wb', 'ar6wg2', 'tigchelaar', 'sun', ...(isUK ? ['defra', 'pac', 'oxford'] : []), ...(isShef ? ['sheffieldFood'] : [])),
    });
  }

  // 3. Water
  {
    const b = baseFor('water');
    const fresh = ind('freshwaterPc');
    const localWater = weighted([
      [p.pillars.water ?? 0, 0.65],
      [interp(p.pillars.dry ?? 0, [[0, 0], [20, 25], [40, 55], [70, 85], [100, 100]]), 0.35],
    ]);
    const score = round1(weighted([[b.score, 0.45], [localWater, 0.55]]));
    const level = band(score);
    const freshKnots = [[200, 98], [500, 85], [1000, 65], [1700, 48], [3000, 28], [6000, 12], [12000, 4]];
    const freshScore = fresh !== null ? interp(fresh, freshKnots) : null;
    areas.push({
      key: 'water', title: 'Water', question: AXES[2].question,
      score, level, confidence: confidenceFor(b, 'WRI basin data'), basis: basisLabel(b, 'local basin projections'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `Renewable freshwater per person (${countryName})`, value: fresh !== null ? `${fmtNum(fresh)} m³/yr` : 'Country data missing', note: fresh !== null ? `World Bank, ${indYear('freshwaterPc') || 'latest'}; below 1,700 m³/person/yr is a common water-stress threshold${freshScore !== null ? ` (screening score ${Math.round(freshScore)}/100)` : ''}` : 'Using an income/region proxy' },
        { label: `Local basin withdrawals (${place})`, value: waterRatio !== null ? `${(waterRatio * 100).toFixed(1)}% of renewable supply` : 'WRI data unavailable', note: waterRatio !== null ? `WRI Aqueduct 4.0 sub-basin (${p.water?.label || 'rating'}); 2080 projection is used for 2100` : 'Basin stress excluded from the local score; country water-resource data used instead' },
        { label: `Drying by ${meta.year} (${place})`, value: d.spei12 === null ? 'SPEI-12 unavailable at this cell' : `SPEI-12 ${fmtNum(d.spei12,2)}`, note: d.cdd === null || d.pr === null ? 'Dry-spell/rainfall data missing at this grid cell (common for small islands/ocean-sampled cells)' : `Longest dry spell ${fmtNum(d.cdd,0)} days · rainfall ${d.pr - d.basePr >= 0 ? '+' : ''}${fmtNum(((d.pr - d.basePr) / (d.basePr || 1)) * 100,0)}% vs baseline` },
      ],
      estimate: {
        label: 'Water impact score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `Blends country freshwater availability (${Math.round(b.score)}/100) with local basin withdrawals (${waterRatio !== null ? (waterRatio * 100).toFixed(1) + '% of renewable supply' : 'n/a'}) and local drying by ${meta.year}. Country freshwater per person is national; the basin figure is the local water constraint.`,
      },
      detail: `Water stress is ${level.toLowerCase()} here. ${fresh !== null ? `The country has about ${fmtNum(fresh)} m³ of renewable freshwater per person per year (World Bank, ${indYear('freshwaterPc') || 'latest'})${fresh < 1700 ? ', below the common 1,700 m³ water-stress threshold' : ''}. ` : 'Country freshwater data is missing, so the agent leans on an income/region proxy. '}${waterRatio !== null ? `The local WRI Aqueduct basin is projected to use ${(waterRatio * 100).toFixed(1)}% of renewable supply by 2100 (${p.water?.label || '—'})` : 'Local WRI basin data was unavailable'} and ${d.spei12 === null ? 'SPEI-12 is unavailable at this ocean/island-sampled cell (so local drying is not scored)' : `SPEI-12 reaches ${fmtNum(d.spei12,2)} by ${meta.year}`}. Water stress is also a food risk: agriculture uses about 70% of global freshwater withdrawals, and AR6 projects up to ~4 billion people in chronic water scarcity at 4°C.`,
      sources: src('wb', 'wri', 'ar6wg2', 'jasechko'),
    });
  }

  // 4. Energy & infrastructure
  {
    const b = baseFor('infrastructure');
    const elec = ind('electricity'), urban = ind('urban');
    const localStress = weighted([
      [p.pillars.heat ?? 0, 0.45], [p.pillars.wet ?? 0, 0.3], [p.coastal.applicable ? p.pillars.coastal ?? 0 : 0, 0.25],
    ]);
    const score = round1(weighted([[b.score, 0.55], [localStress, 0.45]]));
    const level = band(score);
    const withoutElec = pop !== null && elec !== null ? (pop * (100 - elec)) / 100 : null;
    areas.push({
      key: 'infrastructure', title: 'Energy & infrastructure', question: AXES[3].question,
      score, level, confidence: confidenceFor(b, 'local hazard projections'), basis: basisLabel(b, 'local hazard projections'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `Electricity access (${countryName})`, value: elec !== null ? `${elec.toFixed(1)}% of people` : 'Country data missing', note: withoutElec !== null && withoutElec >= 1000 ? `About ${fmtM(withoutElec)} people without electricity (World Bank, ${indYear('electricity') || 'latest'})` : elec !== null ? 'Nearly universal access in country data' : 'Using an income/region proxy' },
        { label: `Urban population (${countryName})`, value: urban !== null ? `${urban.toFixed(1)}%` : 'Country data missing', note: `World Bank, ${indYear('urban') || 'latest'}; urban heat and drainage exposure vary sharply within countries` },
        { label: `Local hazard by ${meta.year} (${place})`, value: `${Math.round(localStress)}/100`, note: `Heat ${Math.round(p.pillars.heat ?? 0)}, rain ${Math.round(p.pillars.wet ?? 0)}${p.coastal.applicable ? `, coast ${Math.round(p.pillars.coastal ?? 0)}` : ''} · 0–100 local scores` },
      ],
      estimate: {
        label: 'Infrastructure impact score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `Blends country power/infrastructure capacity (${Math.round(b.score)}/100) with local heat, rain and coastal hazard (${Math.round(localStress)}/100) by ${meta.year}. Screening index; site-level grid, drainage and building data are not resolved.`,
      },
      detail: `Infrastructure exposure is ${level.toLowerCase()} here. ${elec !== null && elec < 98 ? `About ${withoutElec !== null ? fmtM(withoutElec) + ' people' : 'part of the population'} (${(100 - elec).toFixed(1)}%) still lack electricity access, so heatwaves and floods hit health, cooling, water pumping and communications harder. ` : 'Electricity access is near-universal in country data, so the score is driven mainly by local heat, rainfall and coastal hazard rather than grid access. '}Heat and rain extremes stress transformers, roads, rail, drainage and buildings; adaptation (cooling, flood defence, resilient grids) can cut the damage but does not remove the trend.`,
      sources: src('wb', 'ar6wg2', 'ar6wg1'),
    });
  }

  // 5. Trade & supply chains
  {
    const b = baseFor('trade');
    const tradeGdp = ind('tradeGdp'), importsGdp = ind('importsGdp'), foodImp = ind('foodImports');
    const globalTrade = interp(warming, [[1.3, 14], [1.8, 28], [2.7, 48], [3.6, 68], [4.4, 86]]);
    let score = weighted([[b.score, 0.5], [globalTrade, 0.5]]);
    if (isUK) score = Math.max(score, 62);
    else if (incomeKey === 'HIC') score += 6;
    score = round1(clamp(score));
    const level = band(score);
    areas.push({
      key: 'trade', title: 'Trade & supply chains', question: AXES[4].question,
      score, level, confidence: 'Medium', basis: basisLabel(b, 'global supply-chain evidence'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `Trade openness (${countryName})`, value: tradeGdp !== null ? `${tradeGdp.toFixed(1)}% of GDP` : 'Country data missing', note: `Sum of exports and imports (World Bank, ${indYear('tradeGdp') || 'latest'})` },
        { label: `Imports (${countryName})`, value: importsGdp !== null ? `${importsGdp.toFixed(1)}% of GDP` : 'Country data missing', note: foodImp !== null ? `Food is ${foodImp.toFixed(1)}% of merchandise imports` : 'Food-import share missing' },
        { label: 'Country income group', value: incomeName, note: 'High-income economies rely more on services, finance and imported inputs; low-income economies are more exposed through food and input prices' },
      ],
      estimate: isUK ? {
        label: 'UK trade at risk from climate shocks abroad',
        value: 'US$60+ billion a year',
        context: 'Oxford ECI (2025): UK trade at risk annually; about US$2.5 billion a year in climate-related port disruption; a major supply-chain shock scenario puts ≥6% of GDP at risk within a decade. Sun et al. (2024): global GDP losses 0.6–4.6% by 2060 from heat stress, ~38% indirect.',
      } : {
        label: 'Trade & supply-chain impact score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `Blends country trade/import exposure (${Math.round(b.score)}/100) with global supply-chain stress at ~${warming.toFixed(1)}°C (${Math.round(globalTrade)}/100). Sun et al. (2024): heat stress puts 0.6–4.6% of global GDP at risk by 2060, mostly through indirect supply-chain losses.`,
      },
      detail: `Trade and supply-chain exposure is ${level.toLowerCase()} here. ${isUK ? 'The UK is a services-heavy, food-importing economy: Oxford ECI estimates more than US$60 billion a year of UK trade at risk and about US$2.5 billion a year of port-related disruption, while about 40% of food is imported by value (Defra). ' : `Trade is ${tradeGdp !== null ? tradeGdp.toFixed(1) + '% of GDP' : 'not recorded'} and imports are ${importsGdp !== null ? importsGdp.toFixed(1) + '% of GDP' : 'not recorded'}; global supply-chain shocks reach this economy through prices, imported inputs and demand. `}Interconnected grids, ports, shipping, fertiliser, energy and finance mean a shock in one breadbasket or port can arrive anywhere.`,
      sources: src('wb', 'sun', ...(isUK ? ['oxford', 'defra', 'pac'] : ['ar6wg2'])),
    });
  }

  // 6. Conflict & fragility
  {
    const b = baseFor('conflict');
    const poverty = ind('poverty'), under = ind('undernourish'), life = ind('lifeExp');
    const globalConflict = interp(warming, [[1.3, 10], [1.8, 18], [2.7, 32], [3.6, 46], [4.4, 60]]);
    const score = round1(weighted([[b.score, 0.85], [globalConflict, 0.15]]));
    const level = band(score);
    areas.push({
      key: 'conflict', title: 'Conflict & fragility', question: AXES[5].question,
      score, level, confidence: 'Low–Medium', basis: basisLabel(b, 'global conflict evidence'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `Poverty at $2.15/day (${countryName})`, value: poverty !== null ? `${poverty.toFixed(1)}% of people` : 'Country data missing', note: `World Bank, ${indYear('poverty') || 'latest'}; latest survey year varies by country` },
        { label: `Undernourishment (${countryName})`, value: under === null ? 'Country data missing' : under <= 2.5 ? 'At or below 2.5%' : `${under.toFixed(1)}%`, note: `World Bank, ${indYear('undernourish') || 'latest'}${under !== null && under <= 2.5 ? ' (minimum reporting threshold)' : ''}; a food-stress amplifier` },
        { label: `Fragility baseline (${countryName})`, value: `${Math.round(b.score)}/100`, note: 'Built from income, poverty and undernourishment; governance indicators were not available in this matrix bake' },
      ],
      estimate: {
        label: 'Climate–conflict risk context (global expert elicitation)',
        value: '13% at ~2°C → 26% at ~4°C',
        context: `Expert-elicited probability of a substantial climate-influenced increase in armed-conflict risk globally (Mach et al. 2019; low confidence in mechanisms) — not a country probability. Country fragility score: ${Math.round(score)}/100 (${level}).`,
      },
      detail: `Conflict and fragility context is ${level.toLowerCase()} here. Climate is estimated to have influenced 3–20% of armed-conflict risk over the past century, with expert-elicited probabilities of substantial increases rising from 13% at ~2°C to 26% at ~4°C (global, low confidence in mechanisms). ${poverty !== null ? `About ${poverty.toFixed(1)}% of people live below $2.15 a day` : 'Poverty data is missing'} and ${under === null ? 'undernourishment data is missing' : under <= 2.5 ? 'undernourishment is at or below the World Bank 2.5% minimum reporting threshold' : `${under.toFixed(1)}% are undernourished`}. This agent reports context and a fragility score; it does not predict conflict or assign country probabilities.`,
      sources: src('wb', 'mach', 'ar6wg2'),
    });
  }

  // 7. Migration & displacement
  {
    const b = baseFor('migration');
    const cb = migration?.crossBorder || null;
    const inbound = cb?.inbound?.found ? cb.inbound : null;
    const outbound = cb?.outbound?.found ? cb.outbound : null;
    const covered = Boolean(migration?.covered && migration.country);
    let localPressure = null;
    if (covered) {
      localPressure = interp(migration.country.sharePct ?? 0, [[0.5, 20], [1, 32], [2, 50], [4, 70], [8, 88], [15, 100]]);
      if (migration.local?.found) localPressure = clamp(localPressure + (migration.local.dir === 'out' ? 12 : migration.local.dir === 'in' ? 8 : 0));
    } else if (inbound) {
      localPressure = interp(inbound.shareOfPopulationPct ?? 0, [[0.5, 20], [2, 38], [5, 60], [8, 75], [12, 88], [25, 100]]);
    }
    const score = round1(clamp(localPressure !== null ? weighted([[b.score, 0.4], [localPressure, 0.6]]) : b.score));
    const level = band(score);
    const hasProjection = covered || Boolean(inbound);
    areas.push({
      key: 'migration', title: 'Migration & displacement', question: AXES[6].question,
      score, level, confidence: hasProjection ? 'Medium' : 'Low–Medium', basis: covered ? 'Groundswell country + local projection' : (inbound ? 'Country corridor proxy (upper bound)' : 'Income-group proxy + global context'), countrySpecific: covered || Boolean(inbound),
      metrics: covered ? [
        { label: `Internal climate migrants by 2050 (${countryName})`, value: fmtM(migration.country.migrants), note: `${fmtPct(migration.country.sharePct)} of projected population; range ${fmtM(migration.country.min)}–${fmtM(migration.country.max)} (Groundswell) — internal movement only` },
        { label: `Local 1/8° cell signal (${place})`, value: migration.local?.found ? `${migration.local.dir === 'in' ? 'In-migration' : migration.local.dir === 'out' ? 'Out-migration' : 'Low signal'}` : 'Not sampled', note: migration.local?.found ? `${migration.local.net >= 0 ? '+' : ''}${fmtNum(migration.local.net)} people vs no-climate world by ${migration.dataYear}` : 'No populated cell at this point' },
        { label: 'Global displacement context', value: '45.8 million', note: 'Disaster displacements worldwide in 2024 (IDMC GRID 2025); 83.4 million people internally displaced at end-2024' },
      ] : [
        { label: `Inbound corridor ceiling (${countryName})`, value: inbound ? `~${fmtM(inbound.migrants)} people` : 'No corridor data', note: inbound ? `${fmtPct(inbound.shareOfPopulationPct)} of 2024 population by ${inbound.dataYear}; upper-bound thought experiment, not a forecast` : 'No UN DESA corridor entry for this country' },
        { label: 'Groundswell internal model', value: 'Not covered', note: 'Groundswell’s 112-country model omits most high-income countries — a data gap, not a clean bill of health' },
        { label: 'Global displacement context', value: '45.8 million', note: 'Disaster displacements worldwide in 2024 (IDMC GRID 2025)' },
      ],
      estimate: covered ? {
        label: 'Internal climate migrants by 2050 — Groundswell projection',
        value: `~${fmtM(migration.country.migrants)} people (${fmtPct(migration.country.sharePct)})`,
        context: `Range ${fmtM(migration.country.min)}–${fmtM(migration.country.max)}; internal movement within ${countryName} only, horizon 2050. This is not a cross-border forecast; any corridor ceiling is a separate upper bound.${inbound ? ` Inbound corridor ceiling ~${fmtM(inbound.migrants)} people (${fmtPct(inbound.shareOfPopulationPct)} of 2024 population).` : ''}`,
      } : inbound ? {
        label: 'Inbound corridor-weighted ceiling — upper bound, not a forecast',
        value: `~${fmtM(inbound.migrants)} people by ${inbound.dataYear} (${fmtPct(inbound.shareOfPopulationPct)} of 2024 population)`,
        context: `Method: routes projected internal climate migrants along existing 2024 diaspora ties. ${inbound.topOrigins?.length ? `Top corridors: ${inbound.topOrigins.slice(0, 3).map((o) => o.name).join(', ')}. ` : ''}Assumes every projected internal migrant could move abroad and fixed diaspora shares; ignores policy, cost and future corridors.`,
      } : {
        label: 'Migration pressure score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: 'No country-specific migration projection or corridor data is available; score uses the country vulnerability baseline only.',
      },
      detail: `Migration and displacement pressure is ${level.toLowerCase()} in this read-out. ${covered ? `${countryName} is covered by Groundswell: about ${fmtM(migration.country.migrants)} internal climate migrants by 2050 (${fmtPct(migration.country.sharePct)} of projected population; range ${fmtM(migration.country.min)}–${fmtM(migration.country.max)}). ` : `Most high-income countries are outside Groundswell’s 112-country internal-migration model. That is a blind spot, not zero pressure: `}${inbound ? `The separate UN DESA corridor ceiling for inbound movement is ~${fmtM(inbound.migrants)} people (${fmtPct(inbound.shareOfPopulationPct)} of 2024 population) along existing diaspora corridors — deliberately an upper bound, not a forecast. ` : ''}${inbound ? 'High-income countries already host about 65% of the world’s 304 million international migrants; destination countries do best when they plan reception, fund adaptation and open safe legal pathways rather than treat migration as a threat.' : 'Richer destination countries already host about 65% of the world’s 304 million international migrants, so internal-only projections leave the cross-border policy question unanswered.'}`,
      sources: src('groundswell', 'undesal', 'idmc', 'ar6wg2'),
    });
  }

  // 8. Ecosystems & fisheries
  {
    const b = baseFor('ecosystems');
    const forest = ind('forest'), arable = ind('arable');
    const absLat = Math.abs(Number(geo.lat));
    const tropicalCoast = Number.isFinite(absLat) && absLat < 24 && p.coastal.applicable;
    const localEco = weighted([
      [p.pillars.heat ?? 0, 0.35], [p.pillars.dry ?? 0, 0.25], [p.pillars.wet ?? 0, 0.2], [p.coastal.applicable ? p.pillars.coastal ?? 0 : 0, 0.2],
    ]);
    const score = round1(weighted([[b.score, 0.5], [localEco, 0.5]]));
    const level = band(score);
    areas.push({
      key: 'ecosystems', title: 'Ecosystems & fisheries', question: AXES[7].question,
      score, level, confidence: 'Medium', basis: basisLabel(b, 'local hazard projections'), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `Forest cover (${countryName})`, value: forest !== null ? `${forest.toFixed(1)}% of land` : 'Country data missing', note: `World Bank, ${indYear('forest') || 'latest'}; forests regulate water, soil and local cooling` },
        { label: `Arable land (${countryName})`, value: arable !== null ? `${arable.toFixed(1)}% of land` : 'Country data missing', note: `World Bank, ${indYear('arable') || 'latest'}; farming depends on soil health and pollinators` },
        { label: `Local ecosystem hazard (${place})`, value: `${Math.round(localEco)}/100`, note: `Heat, drying, rain and coastal stress at this point by ${meta.year}${tropicalCoast ? ' · tropical coast: coral reef exposure applies' : ''}` },
      ],
      estimate: tropicalCoast ? {
        label: 'Coral reef & fishery exposure (tropical coast)',
        value: '>99% of warm-water reefs lost at 2°C',
        context: `Global assessment; local reef condition is not resolved at 0.5°. About 200 million people derive livelihoods from small-scale fisheries worldwide, and reefs also protect coasts and food security. Local ecosystem impact score: ${Math.round(score)}/100 (${level}).`,
      } : {
        label: 'Ecosystem impact score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `Blends country ecosystem dependence (forest, agriculture, freshwater: ${Math.round(b.score)}/100) with local heat, drying, rain and coastal stress (${Math.round(localEco)}/100). Global anchors: coral >99% loss at 2°C; ocean animal biomass −15.5% ± 8.5% under SSP5-8.5.`,
      },
      detail: `Ecosystem exposure is ${level.toLowerCase()} here. ${forest !== null ? `Forest covers ${forest.toFixed(1)}% of the country’s land` : 'Forest cover data is missing'} and ${arable !== null ? `arable land is ${arable.toFixed(1)}%` : 'arable land data is missing'}. ${tropicalCoast ? 'Because this is a tropical coastal point, coral reef loss and coastal fishery collapse are first-order risks: warm-water reefs face >99% loss at 2°C globally. ' : ''}Ecosystem collapse is not only an ecological loss: it hits food, water, coastal protection and livelihoods. At ~4°C, AR6 projects biome shifts across ~35% of global land and local extinction of ~50% of tropical marine species (medium confidence).`,
      sources: src('wb', 'ar6wg2', 'gtp', 'jasechko'),
    });
  }

  // 9. Tipping points & sea level
  {
    const b = baseFor('tipping');
    const amoc = extreme?.components?.find((c) => c.key === 'amoc');
    const amocActive = Boolean(amoc?.active);
    const coastalScore = p.coastal.applicable ? (p.pillars.coastal ?? 0) : null;
    const globalTip = interp(warming, [[1.2, 22], [1.5, 35], [1.8, 45], [2.0, 55], [2.7, 68], [3.6, 80], [4.4, 88], [4.6, 90]]);
    const score = round1(weighted([
      [b.score, 0.1], [globalTip, 0.5],
      ...(amocActive ? [[amoc.score, 0.25]] : []),
      ...(coastalScore !== null ? [[coastalScore, 0.25]] : []),
    ]));
    const level = band(score);
    const slr = p.slr?.target;
    areas.push({
      key: 'tipping', title: 'Tipping points & sea level', question: AXES[8].question,
      score, level, confidence: 'Low–Medium', basis: amocActive || p.coastal.applicable ? 'Place-specific tipping/coastal indicators + global tipping evidence' : 'Global tipping evidence + place proxy', countrySpecific: amocActive || p.coastal.applicable || b.basis === 'country',
      metrics: [
        { label: 'Global warming', value: `${warming.toFixed(1)}°C above 1850–1900`, note: `${meta.scenarioCode} in ${meta.year}; 5 of 16 tipping elements are already within their lower threshold ranges at ~1.1°C` },
        { label: 'AMOC collapse watch', value: amocActive ? `${Math.round(amoc.score)}/100 (${amoc.level})` : 'Outside direct footprint', note: amocActive ? 'Low-likelihood, high-impact watch score — not a probability. IPCC AR6: abrupt collapse before 2100 unlikely but not ruled out (medium confidence)' : 'This point is outside the North Atlantic AMOC footprint, so no AMOC watch score is applied' },
        { label: slr?.regional ? 'Regional sea level by 2100' : 'Global sea level by 2100', value: slr ? `+${slr.median.toFixed(2)} m` : '—', note: slr ? `17–83% range +${slr.low.toFixed(2)}–${slr.high.toFixed(2)} m vs 1995–2014; ${slr.regional ? 'AR6 regional 1° grid (includes background VLM; not local subsidence)' : 'global mean, not local'}` : 'Sea-level projection unavailable' },
      ],
      estimate: {
        label: 'Tipping-point exposure score',
        value: `${Math.round(score)}/100 · ${level}`,
        context: `${amocActive ? `Includes an active AMOC watch score of ${Math.round(amoc.score)}/100 (not a probability). ` : ''}${p.coastal.applicable ? `Coastal exposure at this point is ${Math.round(coastalScore ?? 0)}/100 locally, with ${slr?.regional ? 'regional AR6 sea level' : 'global sea level'} +${slr?.median.toFixed(2) ?? '—'} m by 2100. ` : 'This point is not scored for direct coastal flooding. '}Global tipping exposure at ~${warming.toFixed(1)}°C is ${Math.round(globalTip)}/100. Low-likelihood/high-impact tail, not a forecast.`,
      },
      detail: `Tipping-point exposure is ${level.toLowerCase()} here. At ~${warming.toFixed(1)}°C of global warming (${meta.scenarioCode}, ${meta.year}), ${amocActive ? `this place sits in the North Atlantic AMOC watch region (watch score ${Math.round(amoc.score)}/100; abrupt collapse before 2100 is judged unlikely but not ruled out, and process models such as Baker et al. 2025 are more sceptical than statistical estimates such as Ditlevsen). ${isUK ? 'If AMOC collapsed, GB arable land could fall from ~32% to ~7% (Ritchie et al. 2020).' : 'If AMOC collapsed it would reshuffle North Atlantic and European weather, shift tropical rain belts and disrupt fisheries and coastal economies.'}` : 'the main global tipping risks are coral reef loss (>99% at 2°C), ice-sheet commitment, permafrost and biome shifts; this place is outside the direct AMOC watch footprint.'} ${p.coastal.applicable ? `At this coastal point, ${slr?.regional ? 'regional AR6' : 'global mean'} sea level rises +${slr?.median.toFixed(2)} m by 2100 (17–83% range +${slr?.low.toFixed(2)}–${slr?.high.toFixed(2)} m), on top of local elevation and storm surge.` : ''} This is a risk watch, not a dated forecast or a collapse probability.`,
      sources: src('ar6wg1', 'ar6wg2', 'amckay', 'gtp', 'baker', ...(amocActive ? ['ditlevsen'] : []), ...(isUK ? ['ritchie'] : [])),
    });
  }

  // 10. Adaptation & fiscal capacity
  {
    const b = baseFor('adaptation');
    const gdpPc = ind('gdpPcPPP') ?? ind('gdpPc');
    const healthExp = ind('healthExp');
    const debt = ind('debtGdp');
    const score = round1(b.score ?? 50);
    const level = band(score);
    const capacity = score < 25 ? 'Strong' : score < 45 ? 'Moderate' : score < 65 ? 'Limited' : score < 80 ? 'Weak' : 'Very weak';
    areas.push({
      key: 'adaptation', title: 'Adaptation & fiscal capacity', question: AXES[9].question,
      score, level: level, confidence: confidenceFor(b, ''), basis: basisLabel(b, ''), countrySpecific: b.basis === 'country',
      metrics: [
        { label: `GDP per person (PPP, ${countryName})`, value: gdpPc !== null ? `US$${fmtInt(gdpPc)}` : 'Country data missing', note: `World Bank, ${indYear('gdpPcPPP') || indYear('gdpPc') || 'latest'}; higher income means more fiscal and household capacity` },
        { label: `Public debt (${countryName})`, value: debt !== null ? `${debt.toFixed(0)}% of GDP` : 'Country data missing', note: `Central government debt (World Bank, ${indYear('debtGdp') || 'latest'}); limits fiscal room to adapt` },
        { label: `Health spending (${countryName})`, value: healthExp !== null ? `${healthExp.toFixed(1)}% of GDP` : 'Country data missing', note: `World Bank, ${indYear('healthExp') || 'latest'}; proxy for public-service capacity` },
      ],
      estimate: {
        label: 'Adaptive capacity (higher score = lower capacity)',
        value: `${capacity} · ${Math.round(score)}/100`,
        context: `Screening capacity band from income, health spending, debt and related indicators. Capacity shapes how hazards become impacts, but adaptation buys time and reduces harm — it does not cancel the climate trend. The UNEP Adaptation Gap Report 2025 puts the developing-country adaptation finance gap at US$284–339 billion a year.`,
      },
      detail: `Adaptive capacity is ${capacity.toLowerCase()} here (vulnerability score ${Math.round(score)}/100; higher means less capacity). In ${countryName}, GDP per person is ${gdpPc !== null ? 'US$' + fmtInt(gdpPc) : 'not available'}, public debt is ${debt !== null ? debt.toFixed(0) + '% of GDP' : 'not available'} and health spending is ${healthExp !== null ? healthExp.toFixed(1) + '% of GDP' : 'not available'}. ${incomeKey === 'HIC' ? 'High-income countries can insure, cool, build defences and import food, but ageing, inequality and fiscal limits still leave people exposed.' : 'Lower-income countries often cannot insure or build defences at the same scale, so the same local thermometer reading becomes a very different human outcome.'} This score is a screening index, not a budget forecast.`,
      sources: src('wb', 'unep', 'ar6wg2'),
    });
  }

  // ---------- Country × comparator matrix for the heatmap table ----------
  // Country column = this place's area scores for the selected year/pathway (country indicators + local projections).
  // Region/income/world columns = static baseline vulnerability averages (country indicators only).
  const areaByKey = Object.fromEntries(areas.map((a) => [a.key, a]));
  const cols = [
    { key: 'country', label: `${countryName} · ${meta.year}`, scoreFor: (k) => (areaByKey[k]?.score ?? null), proxiedFor: (k) => !areaByKey[k]?.countrySpecific },
    { key: 'region', label: `${regionKey || 'Region'} baseline`, scoreFor: (k) => (regionAgg?.[k] ?? worldAgg?.[k] ?? null), proxiedFor: () => false },
    { key: 'income', label: `${incomeName} baseline`, scoreFor: (k) => (incomeAgg?.[k] ?? worldAgg?.[k] ?? null), proxiedFor: () => false },
    { key: 'world', label: 'World baseline', scoreFor: (k) => (worldAgg?.[k] ?? null), proxiedFor: () => false },
  ];
  const rows = AXES.map((ax) => ({
    key: ax.key,
    title: ax.title,
    cells: Object.fromEntries(cols.map((col) => {
      let s = col.scoreFor(ax.key);
      let proxied = Boolean(col.proxiedFor?.(ax.key));
      if ((s === null || s === undefined) && col.key === 'country') {
        s = incomeAgg?.[ax.key] ?? regionAgg?.[ax.key] ?? worldAgg?.[ax.key] ?? null;
        proxied = true;
      }
      return [col.key, { score: s === null || s === undefined ? null : Math.round(s), level: band(s), proxied }];
    })),
  }));
  const countryAxes = areas.filter((a) => a.countrySpecific).length;
  return {
    country: {
      iso3: wbCountry?.iso3 || iso3 || null,
      name: countryName,
      region: regionKey,
      income: incomeName,
      incomeKey,
      capital: wbCountry?.capital || null,
      population: pop,
      dataCoverage: wbCountry?.coverage ?? 0,
      proxy: !wbCountry,
      indicatorsYearRange: (() => {
        const years = Object.values(indicators).map((x) => x.year).filter(Boolean);
        return years.length ? `${Math.min(...years)}–${Math.max(...years)}` : null;
      })(),
    },
    columns: cols.map((c) => ({ key: c.key, label: c.label })),
    year: meta.year,
    scenarioCode: meta.scenarioCode,
    rows,
    areas,
    coverage: { countryAxes, proxyAxes: areas.length - countryAxes, totalAxes: areas.length },
    source: { label: 'World Bank Open Data (WDI) + place climate projections', url: 'https://data.worldbank.org/' },
    generatedAt: DATA.meta?.generatedAt || null,
    note: 'Screening indices only: each area combines real country indicators (World Bank), local climate projections for this place and year, and published evidence. Scores run 0–100 (higher = more exposed or lower adaptive capacity). Country baseline cells are static vulnerability indicators; the per-axis cards layer the selected year and pathway on top. Missing country indicators use income-group or regional averages and are labelled as proxies. No country-specific death toll is invented for places without a documented local heat-health model; the human-toll panel carries global deaths separately.',
  };
}
