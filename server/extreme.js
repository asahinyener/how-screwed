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
import { interpSeries } from './grid.js';
import { heatScore, wetScore, hazardLevel, interp, round1, round2 } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const CHAZ = JSON.parse(fs.readFileSync(path.join(DATA, 'chaz_manifest.json'), 'utf8'));
const chazFd = fs.openSync(path.join(DATA, 'chaz_0p5.bin'), 'r');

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

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function wildfireWeather(hd35, spei12, cdd, pr) {
  const hot = interp(Math.max(0, hd35 || 0), [[0, 0], [5, 12], [15, 30], [30, 50], [60, 72], [100, 88], [150, 100]]);
  const arid = interp(Math.max(0, -(spei12 || 0)), [[0, 0], [0.5, 18], [1, 42], [1.5, 65], [2, 82], [2.5, 93], [3, 100]]);
  const spell = interp(Math.max(0, cdd || 0), [[15, 0], [30, 10], [60, 28], [100, 50], [150, 70], [220, 88], [300, 100]]);
  const lowRain = interp(Math.max(0, pr || 0), [[50, 90], [150, 75], [300, 55], [500, 35], [800, 16], [1200, 5], [1800, 0]]);
  const score = round2(0.34 * hot + 0.40 * arid + 0.14 * spell + 0.12 * lowRain);
  return { score, hot, arid, spell, lowRain };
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
  const factor = { ssp126: 0.72, ssp245: 0.84, ssp370: 0.97, ssp585: 1.1 }[scenario] || 1;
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

/**
 * @param {{bundle:any, geo:any, year:number, scenario:string}} args
 */
export function lookupExtreme({ bundle, geo, year, scenario }) {
  const y = Number(year);
  const sc = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].includes(scenario) ? scenario : 'ssp370';
  const v = (name) => interpSeries(bundle.climate?.[name]?.median?.[sc], y) ?? 0;
  const hd35 = v('hd35'), hd40 = v('hd40'), tr = v('tr'), hi35 = v('hi35'), hi39 = v('hi39');
  const baseHd35 = bundle.climate?.hd35?.median?.[sc]?.base ?? 0;
  const heat = heatScore({ hd35, hd40, tr, hi35, hi39, baseHd35 });
  const spei12 = v('spei12'), pr = v('pr'), cdd = v('cdd');
  const rx5day = v('rx5day'), rx1day = v('rx1day');
  const baseRx5 = bundle.climate?.rx5day?.median?.[sc]?.base ?? 0;
  const baseRx1 = bundle.climate?.rx1day?.median?.[sc]?.base ?? 0;
  const rain = wetScore({ rx5day, rx1day, baseRx5day: baseRx5, baseRx1day: baseRx1 });
  const wild = wildfireWeather(hd35, spei12, cdd, pr);

  // --- Tropical cyclones (CHAZ) ---
  const lat = Number(geo.lat), lon = Number(geo.lon);
  const cat = (n, p) => chazCell(`tccat${n}`, p, lat, lon);
  const aepAnyHist = cat(1, 'hist'), aepAnyFut = cat(1, 'fut');
  const aepSevHist = cat(3, 'hist') + cat(4, 'hist') + cat(5, 'hist');
  const aepSevFut = cat(3, 'fut') + cat(4, 'fut') + cat(5, 'fut');
  const tcFootprint = aepAnyHist >= 0.01;
  const tcScale = { ssp126: 0.92, ssp245: 1.0, ssp370: 1.05, ssp585: 1.1 }[sc] || 1;
  const sevRatio = clamp(aepSevFut / Math.max(aepSevHist, 0.0005), 0.7, 1.6);
  const tcBase = interp(aepAnyHist * 100, [[0.5, 15], [1.5, 28], [3, 42], [6, 58], [10, 72], [15, 82], [25, 92], [40, 100]]);
  const cyclone = tcFootprint ? round2(clamp(tcBase * tcScale * clamp(0.85 + 0.15 * sevRatio, 0.92, 1.08), 0, 100)) : round2(clamp(aepAnyHist * 100 * 1.5, 0, 8));
  const cycloneMechanism = tcFootprint
    ? `This cell sits in a tropical-cyclone footprint: CHAZ gives a ${(aepAnyHist * 100).toFixed(1)}% annual chance of a Category 1+ hurricane/typhoon in 1951–2014 and a ${(aepSevHist * 100).toFixed(1)}% chance of a Category 3+ major storm (SSP2-4.5 2035–2064: ${(aepAnyFut * 100).toFixed(1)}% / ${(aepSevFut * 100).toFixed(1)}%). CHAZ's median change is modest, but IPCC AR6 assesses with high confidence that warming raises the share of major tropical cyclones, peak intensities and extreme rainfall rates (about 7% more moisture per °C), while storm surge rides on higher seas. The score applies a small warming-level adjustment to the CHAZ footprint.`
    : `Outside CHAZ's tropical-cyclone footprint at this cell (annual Category 1+ probability below 0.5% in 1951–2014). Cyclones can still reach unusual places, but this location is not a baseline hotspot.`;

  // --- AMOC ---
  const amoc = amocWatch(geo, sc);

  const comps = [
    {
      key: 'heat', title: 'Extreme heat', score: heat, level: hazardLevel(heat), active: true, weight: 0.28,
      stats: [
        { label: 'Days above 35°C', value: round1(hd35), unit: 'days/yr', decimals: 0 },
        { label: 'Days above 40°C', value: round1(hd40), unit: 'days/yr', decimals: 0 },
        { label: 'Days that feel ≥39°C', value: round1(hi39), unit: 'days/yr', decimals: 0 },
      ],
      mechanism: `Heatwaves are becoming more frequent, longer and more intense. By ${y}, expect about ${Math.round(hd35)} days above 35°C and ${Math.round(hd40)} above 40°C; humid heat pushes the feels-like temperature to 39°C or more on about ${Math.round(hi39)} days.`,
    },
    {
      key: 'wildfire', title: 'Wildfire weather', score: wild.score, level: hazardLevel(wild.score), active: wild.score >= 20, weight: 0.22,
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
      key: 'rain', title: 'Extreme rainfall', score: rain, level: hazardLevel(rain), active: true, weight: 0.20,
      stats: [
        { label: 'Heaviest 5-day rain', value: round1(rx5day), unit: 'mm', decimals: 0 },
        { label: 'Heaviest 1-day rain', value: round1(rx1day), unit: 'mm', decimals: 0 },
      ],
      mechanism: `A warmer atmosphere holds roughly 7% more moisture per °C, so downpours get heavier even where annual totals barely change. By ${y}, the heaviest 5-day rain is projected at about ${Math.round(rx5day)} mm (${baseRx5 ? (rx5day >= baseRx5 ? '+' : '') + Math.round(((rx5day - baseRx5) / baseRx5) * 100) + '%' : '—'} vs. 1995–2014) and the heaviest day at ${Math.round(rx1day)} mm. Flash floods depend on local drains and terrain that global data cannot see.`,
    },
    {
      key: 'cyclone', title: 'Tropical cyclones', score: cyclone, level: hazardLevel(cyclone), active: tcFootprint, weight: 0.20,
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
      key: 'amoc', title: 'AMOC collapse watch', score: amoc.score, level: hazardLevel(amoc.score), active: amoc.active, weight: amoc.active ? 0.1 : 0,
      stats: [],
      mechanism: amoc.active ? amoc.mechanism : `This point is outside the North Atlantic AMOC footprint; no AMOC watch score is applied.`,
      note: amoc.active ? 'Low-likelihood, high-impact watch score (Europe & North Atlantic, US Northeast coast), not a probability. IPCC AR6 WGI Ch.9 / SPM; Ditlevsen & Ditlevsen (2023) argue the risk may be higher.' : 'AMOC collapse is a North Atlantic/European and US Northeast-coast risk, not a global score.',
    },
  ];

  // Effective weights: active AMOC adds 10% and scales others to 90%.
  let rawW = { heat: 0.28, wildfire: 0.22, rain: 0.20, cyclone: 0.20 };
  if (amoc.active) {
    rawW = Object.fromEntries(Object.entries(rawW).map(([k, w]) => [k, w * 0.9]));
    rawW.amoc = 0.10;
  }
  const sumW = Object.values(rawW).reduce((a, b) => a + b, 0);
  const weights = Object.fromEntries(Object.entries(rawW).map(([k, w]) => [k, w / sumW]));
  let avg = 0, worst = 0, worstKey = 'heat';
  for (const c of comps) {
    const w = weights[c.key] || 0;
    c.weightPct = Math.round(w * 100);
    avg += w * c.score;
    if (c.score > worst) { worst = c.score; worstKey = c.key; }
  }
  const index = round2(0.65 * avg + 0.35 * worst);
  const level = hazardLevel(index);
  const activeEvents = comps.filter((c) => c.active && c.score >= 38).sort((a, b) => b.score - a.score).map((c) => {
    const map = {
      heat: 'Extreme heat', wildfire: 'Wildfire weather', rain: 'Extreme rainfall', cyclone: 'Tropical cyclone exposure', amoc: 'AMOC collapse watch',
    };
    return { key: c.key, label: map[c.key], score: c.score, level: c.level };
  });

  return {
    index, level, avg: round2(avg), worst: round2(worst), worstKey,
    components: comps.map((c) => ({ ...c, weight: undefined })),
    events: activeEvents,
    scenario: sc,
    source: 'CHAZ / CCKP, IPCC AR6, CMIP6 indicators',
    note: `Extreme Weather Index = 65% weighted blend + 35% worst component. Weights here: ${comps.filter((c) => (weights[c.key] || 0) > 0).map((c) => `${c.title.toLowerCase()} ${Math.round((weights[c.key] || 0) * 100)}%`).join(', ')}${amoc.active ? '' : ' (AMOC watch not applicable, weights renormalized)'}. Wildfire weather is a proxy, not an ignition/fuel model; AMOC is a qualitative low-likelihood, high-impact watch score.`,
    evidenceNote: 'Tropical-cyclone probabilities: CHAZ 0.5° annual exceedance (historical 1951–2014, SSP2-4.5 2035–2064) via World Bank CCKP. Heat, drying and rainfall: CMIP6 multi-model projections. AMOC: IPCC AR6 WGI Ch.9 / SPM qualitative assessment; Ditlevsen & Ditlevsen (2023) for higher-risk view. The index is a screening heuristic, not an official warning.',
  };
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
