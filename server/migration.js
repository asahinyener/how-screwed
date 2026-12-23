/**
 * Groundswell (World Bank) internal climate-migration lookup.
 *
 * Reads baked 1/8° cell records (population with climate impacts minus a no-climate SSP
 * population) and country totals derived from four crop/water/climate model runs.
 * All values are projections, not observations or forecasts of individual moves.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hazardLevel, interp, round1, round2 } from './scoring.js';
import { lookupCrossBorder, crossBorderSummary } from './crossborder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'groundswell_manifest.json'), 'utf8'));
const fd = fs.openSync(path.join(DATA, 'groundswell_cells.bin'), 'r');

const REC = manifest.record_bytes; // 76
const YEARS = [2030, 2040, 2050];
const GS_NAMES = ['optimistic', 'climate_friendly', 'inclusive', 'pessimistic'];
const bubbleCache = new Map();

// Weighted mixes of Groundswell scenario slots for our four SSP slider values.
// Slot 0 is "optimistic" in the Africa release and the low-emissions climate-friendly proxy elsewhere.
const MIX = {
  ssp126: [{ slot: 0, w: 1 }],
  ssp245: [{ slot: 0, w: 0.5 }, { slot: 2, w: 0.5 }],
  ssp370: [{ slot: 2, w: 0.5 }, { slot: 3, w: 0.5 }],
  ssp585: [{ slot: 3, w: 1 }],
};
export const MIGRATION_MIX_LABELS = {
  ssp126: { africa: 'Optimistic (RCP2.6 + SSP2)', proxy: 'Climate-friendly (RCP2.6 + SSP4; low-emissions proxy)' },
  ssp245: {
    africa: 'midpoint of Optimistic and Inclusive development (RCP2.6/SSP2 ↔ RCP8.5/SSP2)',
    proxy: 'midpoint of Climate-friendly and Inclusive development (RCP2.6/SSP4 ↔ RCP8.5/SSP2)',
  },
  ssp370: { africa: 'midpoint of Inclusive development and Pessimistic reference (RCP8.5/SSP2 ↔ RCP8.5/SSP4)', proxy: 'midpoint of Inclusive development and Pessimistic reference (RCP8.5/SSP2 ↔ RCP8.5/SSP4)' },
  ssp585: { africa: 'Pessimistic reference (RCP8.5 + SSP4)', proxy: 'Pessimistic reference (RCP8.5 + SSP4)' },
};

function getBuffer(code) {
  if (bubbleCache.has(code)) return bubbleCache.get(code);
  const meta = manifest.countries[code];
  if (!meta) return null;
  const buf = Buffer.allocUnsafe(meta.bytes);
  fs.readSync(fd, buf, 0, meta.bytes, meta.offset);
  if (bubbleCache.size > 18) bubbleCache.delete(bubbleCache.keys().next().value);
  bubbleCache.set(code, buf);
  return buf;
}

function interp3(arr, year) {
  // arr is indexed by YEARS [2030, 2040, 2050]
  if (arr === null || arr === undefined) return 0;
  if (year <= 2030) return arr[0];
  if (year >= 2050) return arr[2];
  const t = (year - 2030) / 20; // 0..1 across two intervals
  if (year <= 2040) {
    const u = (year - 2030) / 10;
    return arr[0] + (arr[1] - arr[0]) * u;
  }
  const u = (year - 2040) / 10;
  return arr[1] + (arr[2] - arr[1]) * u;
}

/** Which NC slot (0 = SSP2, 1 = SSP4) a Groundswell scenario slot uses. */
function ncSlotFor(slot, proxy) {
  if (slot === 0) return proxy ? 1 : 0; // low slot: Africa optimistic uses SSP2; proxy uses climate-friendly SSP4
  if (slot === 1) return 1; // climate-friendly (SSP4)
  if (slot === 2) return 0; // inclusive (SSP2)
  return 1; // pessimistic (SSP4)
}

function cellRecord(code, lat, lon) {
  const meta = manifest.countries[code];
  const buf = getBuffer(code);
  if (!meta || !buf) return null;
  const tLat = Math.round((lat + 90) / 0.125);
  const tLon = Math.round((lon + 180) / 0.125);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestD = Infinity;
  let bestO = -1;
  let popO = -1;
  let popD = Infinity;
  const popOffset = 4 + 48; // nc array starts after 12 net int32s
  for (let i = 0; i < meta.cells; i++) {
    const o = i * REC;
    const la = buf.readUInt16LE(o);
    const lo = buf.readUInt16LE(o + 2);
    const dy = la - tLat;
    const dx = (lo - tLon) * cosLat;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      bestO = o;
    }
    if (d <= 36) {
      const pop50 = Math.max(buf.readInt32LE(o + popOffset + 2 * 4), buf.readInt32LE(o + popOffset + 5 * 4));
      if (pop50 >= 1000 && d < popD) {
        popD = d;
        popO = o;
      }
    }
  }
  if (bestO < 0 || bestD > 64) return null; // no cell within ~1° (safety for out-of-country queries)
  // City centers can fall in a harbor, park or mountain cell with almost nobody in it. If so, sample the
  // nearest populated cell within ~0.6° instead, so the local signal reflects where people actually live.
  const nearestPop50 = Math.max(buf.readInt32LE(bestO + popOffset + 2 * 4), buf.readInt32LE(bestO + popOffset + 5 * 4));
  let chosenO = bestO;
  let movedToPopulated = false;
  if (nearestPop50 < 1000 && popO >= 0) {
    chosenO = popO;
    movedToPopulated = true;
  }
  const bestO2 = chosenO;
  const nets = [];
  for (let s = 0; s < 4; s++) {
    const arr = [];
    for (let y = 0; y < 3; y++) arr.push(buf.readInt32LE(bestO2 + 4 + (s * 3 + y) * 4));
    nets.push(arr);
  }
  const nc = [[], []];
  for (let k = 0; k < 6; k++) nc[Math.floor(k / 3)].push(buf.readInt32LE(bestO2 + popOffset + k * 4));
  const latC = buf.readUInt16LE(bestO2) * 0.125 - 90;
  const lonC = buf.readUInt16LE(bestO2 + 2) * 0.125 - 180;
  return { nets, nc, cellLat: latC, cellLon: lonC, movedToPopulated };
}

function localValueAt(cell, mix, proxy, year) {
  let net = 0;
  let pop = 0;
  for (const { slot, w } of mix) {
    net += w * interp3(cell.nets[slot], year);
    pop += w * interp3(cell.nc[ncSlotFor(slot, proxy)], year);
  }
  return { net, ncPop: pop };
}

function countryValueAt(meta, mix, year) {
  const roundYear = year <= 2030 ? 0 : year <= 2040 ? 1 : 2;
  // For exactness we interpolate between year indexes using country totals at 2030/2040/2050.
  const weights = year <= 2030 ? [1, 0, 0] : year >= 2050 ? [0, 0, 1] : year <= 2040 ? [(2040 - year) / 10, (year - 2030) / 10, 0] : [0, (2050 - year) / 10, 1 - (2050 - year) / 10];
  let migrants = 0, min = 0, max = 0, population = 0;
  for (const { slot, w } of mix) {
    const t = meta.totals[GS_NAMES[slot]];
    for (let yi = 0; yi < 3; yi++) {
      if (!weights[yi]) continue;
      migrants += w * weights[yi] * t[yi].migrants;
      min += w * weights[yi] * t[yi].min;
      max += w * weights[yi] * t[yi].max;
      population += w * weights[yi] * t[yi].population;
    }
  }
  return { migrants, min, max, population, sharePct: population > 0 ? (migrants / population) * 100 : 0 };
}

function classify(net, ncPop) {
  const relPct = ncPop > 0 ? (net / ncPop) * 100 : 0;
  let dir = 'low';
  if (Math.abs(net) >= 25 && Math.abs(relPct) >= 0.5) dir = net > 0 ? 'in' : 'out';
  let strength = 'low';
  if (dir !== 'low') {
    const a = Math.abs(relPct), n = Math.abs(net);
    strength = a >= 4 || n >= 50000 ? 'strong' : a >= 1.5 || n >= 10000 ? 'moderate' : 'mild';
  }
  return { net: Math.round(net), relPct: round2(relPct), dir, strength };
}
function dirLabel(dir) {
  if (dir === 'in') return 'Climate in-migration hotspot';
  if (dir === 'out') return 'Climate out-migration hotspot';
  return 'Low local migration signal';
}
function pressureScore(countrySharePct, localRelPct, localFound) {
  const c = interp(countrySharePct, [[0, 0], [0.5, 15], [1, 30], [2, 50], [3, 65], [5, 82], [8, 94], [12, 100]]);
  const l = interp(Math.abs(localRelPct), [[0, 0], [0.5, 12], [1, 25], [2.5, 45], [5, 68], [8, 85], [12, 96], [20, 100]]);
  return localFound ? round2(0.55 * c + 0.45 * l) : round2(c * 0.8);
}

const fmtP = (n) => `${Math.round(n).toLocaleString('en-US')}`;
const fmtSP = (n) => `${n >= 0 ? '+' : '−'}${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
const fmtM = (n) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : `${Math.round(n).toLocaleString('en-US')}`);
const fmt1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const fmtRel = (n) => (Math.abs(n) < 1 ? (Math.round(n * 100) / 100).toFixed(2) : (Math.round(n * 10) / 10).toFixed(1));

function uncoveredMigration(countryName, iso3) {
  return {
    covered: false,
    countryName: countryName || 'This country',
    iso3: iso3 || null,
    source: 'World Bank Groundswell (2021–2023)',
    horizonNote: 'Groundswell projects to 2050 and covers 112 low- and middle-income countries.',
    global: {
      upTo: 216000000,
      lowEnd: 44000000,
      countriesModelled: 112,
      destinationSharePct: 65.48,
      internationalMigrants: 304000000,
      unDesaYear: 2024,
      regions: [
        { name: 'Sub-Saharan Africa', upTo: 85700000 },
        { name: 'East Asia & Pacific', upTo: 48400000 },
        { name: 'South Asia', upTo: 40500000 },
        { name: 'North Africa', upTo: 19300000 },
        { name: 'Latin America', upTo: 17100000 },
        { name: 'Eastern Europe & Central Asia', upTo: 5100000 },
      ],
    },
    headline: 'Unrated — rich-country blind spot',
    mechanism: `Groundswell's 112-country model does not cover this country (${countryName || 'not in the model'}) — most high-income countries, the Middle East and many small island states are missing. That is a blind spot, not a clean bill of health. Globally, high-income countries host about 65% of the world's 304 million international migrants (UN DESA, 2024), while climate-driven displacement falls hardest on low- and middle-income countries. Across the countries Groundswell does model, the World Bank projects up to 216 million internal climate migrants by 2050 under its pessimistic scenario, and as few as 44 million in the more climate-friendly scenario (91 million with more inclusive development). Groundswell does not count cross-border climate movement — so the cross-border corridor proxy below uses UN DESA diaspora shares to show the pressure rich countries would face along existing corridors. It is an upper-bound thought experiment, not a forecast, and not a pass.`,
    evidenceNote: 'Groundswell estimates internal climate migration driven by slow-onset water, crop, ecosystem and coastal impacts. It does not model international immigration and stops at 2050. Coverage gap: this country is not among the 112 modelled.',
  };
}

/**
 * Look up climate-migration evidence for a point + selected year/scenario.
 * @param {{lat:number, lon:number, iso3?:string|null, countryName?:string|null, year:number, scenario:string}} args
 */
export function lookupMigration({ lat, lon, iso3, countryName, year, scenario }) {
  const sc = MIX[scenario] ? scenario : 'ssp370';
  const code = iso3 ? String(iso3).toLowerCase() : null;
  const meta = code ? manifest.countries[code] : null;
  if (!meta) return uncoveredMigration(countryName, iso3);
  const proxy = Boolean(meta.optimistic_proxy);
  const y = Number(year) || 2050;
  const dataYear = Math.max(2030, Math.min(2050, y));
  const clamped = y > 2050;
  const mix = MIX[sc];
  const mixLabel = proxy ? MIGRATION_MIX_LABELS[sc].proxy : MIGRATION_MIX_LABELS[sc].africa;
  const cell = cellRecord(code, Number(lat), Number(lon));
  const country = countryValueAt(meta, mix, dataYear);
  let local;
  if (cell) {
    const lv = localValueAt(cell, mix, proxy, dataYear);
    const cls = classify(lv.net, lv.ncPop);
    local = {
      found: true,
      ...cls,
      label: dirLabel(cls.dir),
      ncPop: Math.round(lv.ncPop),
      cellLat: round2(cell.cellLat),
      cellLon: round2(cell.cellLon),
      cellDeg: 0.125,
      movedToPopulatedCell: Boolean(cell.movedToPopulated),
    };
  } else {
    local = { found: false, net: null, relPct: null, dir: 'low', strength: 'low', label: 'No Groundswell cell at this point', ncPop: null, cellDeg: 0.125 };
  }
  const localAbs = local.found ? Math.abs(local.relPct) : 0;
  const pressure = pressureScore(country.sharePct, localAbs, Boolean(cell));
  const pressureLvl = hazardLevel(pressure);

  // All four of our pathways by Groundswell's 2050 horizon, for the scenario mini-comparison.
  const scenarios = ['ssp126', 'ssp245', 'ssp370', 'ssp585'].map((key) => {
    const mx = MIX[key];
    const cv = countryValueAt(meta, mx, 2050);
    let lv = null;
    if (cell) {
      const raw = localValueAt(cell, mx, proxy, 2050);
      lv = classify(raw.net, raw.ncPop);
    }
    return {
      key, selected: key === sc,
      localNet: lv ? lv.net : null,
      localRelPct: lv ? lv.relPct : null,
      localDir: lv ? lv.dir : null,
      countryMigrants: Math.round(cv.migrants),
      countryMin: Math.round(cv.min),
      countryMax: Math.round(cv.max),
      countrySharePct: round2(cv.sharePct),
      mixLabel: proxy ? MIGRATION_MIX_LABELS[key].proxy : MIGRATION_MIX_LABELS[key].africa,
    };
  });

  // Narrative
  const cClause = `Country-wide, Groundswell projects about ${fmtM(country.migrants)} internal climate migrants by ${Math.round(dataYear)} (${fmt1(country.sharePct)}% of projected population; four-model range ${fmtM(country.min)}–${fmtM(country.max)}) under the ${mixLabel}${proxy ? '' : ''}.`;
  let mechanism;
  if (local.found && local.dir === 'in') {
    mechanism = `Climate impacts rearrange where people live. By ${Math.round(dataYear)}, this 1/8° cell (~14 km) is projected to hold about ${fmtP(local.net)} more people (${local.relPct >= 0 ? '+' : ''}${fmtRel(local.relPct)}% versus a no-climate world). That makes it a climate in-migration hotspot: as water, crops and coasts deteriorate elsewhere, this area becomes a relative magnet. ${cClause}`;
  } else if (local.found && local.dir === 'out') {
    mechanism = `Climate impacts rearrange where people live. By ${Math.round(dataYear)}, this 1/8° cell (~14 km) is projected to hold about ${fmtP(Math.abs(local.net))} fewer people (${fmtRel(local.relPct)}% versus a no-climate world). That makes it a climate out-migration hotspot: livelihoods and water or coastal safety erode, so people leave sooner or arrive less. ${cClause}`;
  } else if (local.found) {
    mechanism = `This cell shows a modest climate-migration signal by ${Math.round(dataYear)}: net ${fmtSP(local.net)} people (${local.relPct >= 0 ? '+' : ''}${fmtRel(local.relPct)}% versus a no-climate world), not enough to call it a hotspot under our thresholds. ${cClause}`;
  } else {
    mechanism = `No Groundswell 1/8° cell covers this exact point, so only the national picture is shown. ${cClause}`;
  }
  const proxyNote = proxy
    ? ' This country comes from the 2021 Groundswell release, which did not model the RCP2.6 + SSP2 "optimistic" scenario; the low-emissions slot uses the Climate-friendly (RCP2.6 + SSP4) scenario as the closest proxy and SSP2-4.5 blends it with Inclusive development.'
    : '';
  const evidenceNote = `Groundswell models internal climate migration only — people moving within their own country — driven by slow-onset water, crop, ecosystem and coastal impacts. It does not estimate cross-border immigration or trace who moves where, and its horizon ends in 2050. Local cell values use the ensemble-mean population field; national totals follow Groundswell's method (average total climate in-migration across four crop/water/climate model runs; range = min–max).${proxyNote}`;

  return {
    covered: true,
    countryName: countryName || code.toUpperCase(),
    iso3: code.toUpperCase(),
    source: 'Groundswell spatial population & migration projections (World Bank / CIESIN / CIDR)',
    horizonNote: clamped
      ? `Groundswell ends in 2050 — showing its 2050 projection for your ${y} selection.`
      : `Groundswell projection window: 2030–2050 (showing ${Math.round(dataYear)}).`,
    dataYear: Math.round(dataYear),
    requestYear: y,
    clampedToHorizon: clamped,
    scenario: { key: sc, mixLabel, proxy, optimisticProxy: proxy },
    local,
    country: {
      migrants: Math.round(country.migrants),
      min: Math.round(country.min),
      max: Math.round(country.max),
      population: Math.round(country.population),
      sharePct: round2(country.sharePct),
      label: 'Internal climate migrants by ' + Math.round(dataYear),
    },
    scenarios2050: scenarios,
    pressure: { score: pressure, level: pressureLvl, direction: local.found ? local.dir : 'none', directionLabel: local.found ? dirLabel(local.dir) : 'National picture only' },
    headline: local.found ? dirLabel(local.dir) : 'National picture only',
    mechanism,
    evidenceNote,
    global: {
      upTo: 216000000,
      lowEnd: 44000000,
      countriesModelled: 112,
      destinationSharePct: 65.48,
      internationalMigrants: 304000000,
      unDesaYear: 2024,
    },
  };
}

/** Country-level Groundswell total for a given pathway/year (exported for cross-border corridor model). */
export function groundswellCountryValue(iso3, scenario, year) {
  const code = String(iso3 || '').toLowerCase();
  const meta = manifest.countries[code];
  if (!meta) return null;
  const sc = MIX[scenario] ? scenario : 'ssp370';
  const y = Math.max(2030, Math.min(2050, Number(year) || 2050));
  const v = countryValueAt(meta, MIX[sc], y);
  return {
    iso3: code,
    name: meta.name || code.toUpperCase(),
    migrants: Math.round(v.migrants),
    min: Math.round(v.min),
    max: Math.round(v.max),
    population: Math.round(v.population),
    sharePct: round2(v.sharePct),
    proxy: Boolean(meta.optimistic_proxy),
  };
}

/** Workflow log line for the migration step. */
export function migrationStepDetail(bundle, year, scenario) {
  const geo = bundle.geo;
  const m = lookupMigration({ lat: geo.lat, lon: geo.lon, iso3: geo.iso3, countryName: geo.country, year, scenario });
  const cb = lookupCrossBorder({ iso3: geo.iso3, countryName: geo.country, year, scenario });
  const cbt = crossBorderSummary(cb, 'inbound');
  if (!m.covered) {
    return {
      status: 'warn',
      detail: `Groundswell's 112-country model does not cover this country (${geo.country || 'outside the model'}) — no internal estimate; ${cbt ? `UN DESA/Groundswell corridor proxy: ${cbt}. ` : ''}Global context added instead.`,
    };
  }
  const loc = m.local.found
    ? `this 1/8° cell: ${m.local.label.toLowerCase()} (${fmtSP(m.local.net)} people vs. no-climate world by ${m.dataYear})`
    : 'no cell-level value';
  return {
    status: 'done',
    detail: `Groundswell (World Bank): ${loc} · ${m.iso3} total ${fmtM(m.country.migrants)} internal climate migrants by ${m.dataYear} (${fmt1(m.country.sharePct)}% of population; range ${fmtM(m.country.min)}–${fmtM(m.country.max)}).${cbt ? ` Cross-border corridor proxy: ${cbt} (upper-bound ceiling, not a forecast).` : ''}`,
  };
}


