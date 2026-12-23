#!/usr/bin/env node
/**
 * Permanent geographical benchmark sweep.
 *
 * Runs the baked climate/scoring/indicator stack (no live external APIs) for every benchmark
 * location × scenario × year (2025–2100 decadal), writes a machine-readable table and summary,
 * and checks for missing data / impossible values / cross-border sampling flags.
 *
 * Usage: node scripts/validate_benchmark.mjs [--full-report]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { locate, lakeAt } from '../server/geo.js';
import { extractLocation, SCENARIOS } from '../server/grid.js';
import { computePillars, slrAt, synthesizeReport } from '../server/synthesize.js';
import { lookupExtreme } from '../server/extreme.js';
import { lookupMigration } from '../server/migration.js';
import { localRelativeAtPoint } from '../server/localRelative.js';
import { populationAtPoint } from '../server/population.js';
import { regionalSlrAt } from '../server/regionalSlr.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT_JSON = path.join(ROOT, 'validation', 'geographic_validation.json');
const OUT_CSV = path.join(ROOT, 'validation', 'geographic_validation.csv');
const YEARS = [2025, 2030, 2040, 2050, 2060, 2070, 2080, 2090, 2100];

// [name, lat, lon, group]
const LOCATIONS = [
  // Europe
  ['London', 51.5074, -0.1278, 'Europe'], ['Manchester', 53.4808, -2.2426, 'Europe'], ['Sheffield', 53.3811, -1.4701, 'Europe'],
  ['Berlin', 52.52, 13.405, 'Europe'], ['Hamburg', 53.5511, 9.9937, 'Europe'], ['Paris', 48.8566, 2.3522, 'Europe'],
  ['Amsterdam', 52.3676, 4.9041, 'Europe'], ['Rotterdam', 51.9244, 4.4777, 'Europe'], ['Brussels', 50.8503, 4.3517, 'Europe'],
  ['Stockholm', 59.3293, 18.0686, 'Europe'], ['Oslo', 59.9139, 10.7522, 'Europe'], ['Helsinki', 60.1699, 24.9384, 'Europe'],
  ['Copenhagen', 55.6761, 12.5683, 'Europe'], ['Dublin', 53.3498, -6.2603, 'Europe'], ['Madrid', 40.4168, -3.7038, 'Europe'],
  ['Barcelona', 41.3874, 2.1686, 'Europe'], ['Lisbon', 38.7223, -9.1393, 'Europe'], ['Rome', 41.9028, 12.4964, 'Europe'],
  ['Venice', 45.4408, 12.3155, 'Europe'], ['Athens', 37.9838, 23.7275, 'Europe'], ['Warsaw', 52.2297, 21.0122, 'Europe'],
  ['Vienna', 48.2082, 16.3738, 'Europe'], ['Prague', 50.0755, 14.4378, 'Europe'], ['Zurich', 47.3769, 8.5417, 'Europe'],
  ['Zermatt (Alpine)', 46.0207, 7.7491, 'Europe'],
  // Turkey
  ['Istanbul', 41.0082, 28.9784, 'Turkey'], ['Ankara', 39.9334, 32.8597, 'Turkey'], ['Izmir', 38.4237, 27.1428, 'Turkey'],
  ['Antalya', 36.8969, 30.7133, 'Turkey'], ['Bodrum', 37.0344, 27.4305, 'Turkey'], ['Mugla', 37.2153, 28.3636, 'Turkey'],
  ['Konya', 37.8746, 32.4932, 'Turkey'], ['Adana', 37.0, 35.3213, 'Turkey'], ['Trabzon (Black Sea)', 41.0027, 39.7168, 'Turkey'],
  ['Diyarbakir (SE Turkey)', 37.9144, 40.2306, 'Turkey'],
  // North America
  ['Los Angeles', 34.0522, -118.2437, 'North America'], ['San Diego', 32.7157, -117.1611, 'North America'],
  ['San Francisco', 37.7749, -122.4194, 'North America'], ['Sacramento', 38.5816, -121.4944, 'North America'],
  ['Paradise CA', 39.7596, -121.6219, 'North America'], ['Phoenix', 33.4484, -112.074, 'North America'],
  ['Las Vegas', 36.1699, -115.1398, 'North America'], ['Miami', 25.7617, -80.1918, 'North America'],
  ['Houston', 29.7604, -95.3698, 'North America'], ['New Orleans', 29.9511, -90.0715, 'North America'],
  ['New York', 40.7128, -74.006, 'North America'], ['Chicago', 41.8781, -87.6298, 'North America'],
  ['Seattle', 47.6062, -122.3321, 'North America'], ['Vancouver', 49.2827, -123.1207, 'North America'],
  ['Toronto', 43.6532, -79.3832, 'North America'], ['Fort McMurray (boreal)', 56.7264, -111.381, 'North America'],
  ['Yellowknife (boreal)', 62.454, -114.3718, 'North America'],
  // South America
  ['Sao Paulo', -23.5505, -46.6333, 'South America'], ['Rio de Janeiro', -22.9068, -43.1729, 'South America'],
  ['Buenos Aires', -34.6037, -58.3816, 'South America'], ['Santiago', -33.4489, -70.6693, 'South America'],
  ['Lima', -12.0464, -77.0428, 'South America'], ['Bogota', 4.711, -74.0721, 'South America'],
  ['Manaus (Amazon)', -3.119, -60.0217, 'South America'], ['Iquitos (Amazon)', -3.7437, -73.2516, 'South America'],
  // Africa
  ['Cairo', 30.0444, 31.2357, 'Africa'], ['Lagos', 6.5244, 3.3792, 'Africa'], ['Nairobi', -1.2921, 36.8219, 'Africa'],
  ['Cape Town', -33.9249, 18.4241, 'Africa'], ['Johannesburg', -26.2041, 28.0473, 'Africa'], ['Dakar', 14.7167, -17.4677, 'Africa'],
  ['Addis Ababa', 9.03, 38.74, 'Africa'], ['Niamey (Sahel)', 13.5116, 2.1254, 'Africa'], ['Mogadishu (Horn)', 2.0469, 45.3182, 'Africa'],
  ['Khartoum', 15.5007, 32.5599, 'Africa'],
  // Asia
  ['Delhi', 28.6139, 77.209, 'Asia'], ['Mumbai', 19.076, 72.8777, 'Asia'], ['Dhaka', 23.8103, 90.4125, 'Asia'],
  ['Karachi', 24.8607, 67.0011, 'Asia'], ['Bangkok', 13.7563, 100.5018, 'Asia'], ['Jakarta', -6.2088, 106.8456, 'Asia'],
  ['Manila', 14.5995, 120.9842, 'Asia'], ['Beijing', 39.9042, 116.4074, 'Asia'], ['Shanghai', 31.2304, 121.4737, 'Asia'],
  ['Tokyo', 35.6762, 139.6503, 'Asia'], ['Seoul', 37.5665, 126.978, 'Asia'], ['Ho Chi Minh City', 10.8231, 106.6297, 'Asia'],
  ['Kathmandu (Himalaya)', 27.7172, 85.324, 'Asia'], ['Leh (Himalaya)', 34.1526, 77.5771, 'Asia'],
  ['Yakutsk (Siberia)', 62.0355, 129.6755, 'Asia'],
  // Oceania & islands
  ['Sydney', -33.8688, 151.2093, 'Oceania'], ['Melbourne', -37.8136, 144.9631, 'Oceania'], ['Perth', -31.9505, 115.8605, 'Oceania'],
  ['Auckland', -36.8485, 174.7633, 'Oceania'], ['Suva (Fiji)', -18.1416, 178.4419, 'Oceania'],
  ['Tarawa (Kiribati)', 1.3382, 173.0176, 'Oceania'], ['Funafuti (Tuvalu)', -8.5211, 179.1962, 'Oceania'],
  ['Male (Maldives)', 4.1755, 73.5093, 'Islands'], ['Victoria (Seychelles)', -4.6191, 55.4513, 'Islands'],
  ['Praia (Cape Verde)', 14.933, -23.5133, 'Islands'],
  // High latitude / Arctic
  ['Longyearbyen (Arctic)', 78.2232, 15.6267, 'Arctic'], ['Nuuk (Greenland)', 64.1814, -51.6941, 'Arctic'],
  ['Reykjavik', 64.1466, -21.9426, 'Arctic'], ['Tromso', 69.6492, 18.9553, 'Arctic'],
  // Borders / coastal deltas / deserts / mountains
  ['El Paso (US border)', 31.7619, -106.485, 'Border'], ['Ciudad Juarez (MX border)', 31.6904, -106.4245, 'Border'],
  ['Basel (CH border)', 47.5596, 7.5886, 'Border'], ['Detroit (US border)', 42.3314, -83.0458, 'Border'],
  ['Windsor (CA border)', 42.3149, -83.0364, 'Border'], ['Rotterdam delta', 51.9244, 4.4777, 'Delta'],
  ['Mississippi delta', 29.15, -89.25, 'Delta'], ['Po delta', 44.95, 12.5, 'Delta'], ['Brahmaputra delta', 23.8, 89.8, 'Delta'],
  ['Aswan (desert)', 24.0889, 32.8998, 'Desert'], ['Alice Springs (desert)', -23.698, 133.8807, 'Desert'],
  ['La Paz (Andes)', -16.4897, -68.1193, 'Mountain'],
];
// dedupe by rounded coords
const seen = new Set();
const locations = [];
for (const row of LOCATIONS) {
  const k = `${row[1].toFixed(2)},${row[2].toFixed(2)}`;
  if (seen.has(k)) continue;
  seen.add(k);
  locations.push(row);
}

const rows = [];
const errors = [];
const warnings = [];
let missingVarCases = 0, fallbackCases = 0, waterCellCases = 0, countryMismatchCases = 0;
let reportTests = 0, reportFailures = 0;
const nonMonotonic = [];
const fullReport = process.argv.includes('--full-report');

const t0 = Date.now();
for (const [name, lat, lon, group] of locations) {
  const geo = locate(lat, lon, name);
  let climate = null;
  if (!geo.isLand) {
    errors.push({ name, lat, lon, issue: 'not_land', waterType: geo.waterType || 'ocean' });
    continue;
  }
  climate = extractLocation(lat, lon, { iso3: geo.iso3 });
  const meta = climate.meta;
  if (meta.fallbackToLand) fallbackCases++;
  if (meta.waterCell) waterCellCases++;
  if (meta.countryMismatch) countryMismatchCases++;
  if (meta.countryMismatch || meta.waterCell || meta.noLandCell) {
    warnings.push({ name, lat, lon, iso3: geo.iso3, cellCountry: meta.cellCountry, fallbackToLand: meta.fallbackToLand, fallbackDeg: meta.fallbackDeg, waterCell: meta.waterCell, noLandCell: meta.noLandCell, noSameCountryLand: meta.noSameCountryLand, countryMismatch: meta.countryMismatch });
  }
  // missing baseline/future median check
  for (const [v, obj] of Object.entries(climate)) {
    if (v === 'meta') continue;
    const med = obj.median?.ssp585;
    if (!med) continue;
    if (med.base === null || med.base === undefined) {
      missingVarCases++;
      warnings.push({ name, variable: v, issue: 'missing_baseline' });
    }
  }
  const bundle = { geo, climate, observed: { ok: false }, aqueduct: { ok: false }, river: { ok: false }, workflow: [] };
  for (const sc of SCENARIOS) {
    const scoreSeries = [];
    for (const year of YEARS) {
      let p = null, ext = null, lr = null, pop = null, slr = null, mig = null;
      try {
        p = computePillars(bundle, sc, year);
        ext = lookupExtreme({ bundle, geo, year, scenario: sc });
        lr = localRelativeAtPoint(lat, lon, sc, year, geo.iso3, climate);
        pop = populationAtPoint(lat, lon, sc, year, geo.iso3);
        slr = slrAt(sc, year, lat, lon);
        mig = lookupMigration({ lat, lon, iso3: geo.iso3, countryName: geo.country, year, scenario: sc });
      } catch (e) {
        errors.push({ name, sc, year, issue: 'exception', message: e.message });
        continue;
      }
      scoreSeries.push({ year, score: p.overall });
      const raw = p.heat.raw;
      const dry = p.dry.raw;
      const wet = p.wet.raw;
      const finiteOrNull = (v) => v === null || v === undefined || Number.isFinite(Number(v));
      const fields = [p.overall, p.heat.score, p.dry.score, p.wet.score, ext.index, lr?.derived?.extremeHeatDays, pop?.people, slr?.median, mig?.country?.migrants];
      if (!fields.every(finiteOrNull)) {
        errors.push({ name, sc, year, issue: 'nonfinite', fields });
      }
      rows.push({
        location: name, group, lat, lon, iso3: geo.iso3, country: geo.country,
        coastDistKm: geo.coastDistKm, nearestPlace: geo.nearestPlace?.name || null,
        cellCountry: meta.cellCountry || null, fallbackToLand: Boolean(meta.fallbackToLand),
        countryMismatch: Boolean(meta.countryMismatch), waterCell: Boolean(meta.waterCell),
        scenario: sc, year,
        localScore: p.overall,
        localLow: p.overallLow, localHigh: p.overallHigh,
        heatScore: p.heat.score, dryScore: p.dry.score, wetScore: p.wet.score,
        waterScore: p.water?.score ?? null, coastalScore: p.coastal.applicable ? p.coastal.score : null,
        hd30: raw.hd30, hd35: raw.hd35, hd40: raw.hd40, hi35: raw.hi35, hi39: raw.hi39, tropicalNights: raw.tr,
        tas: raw.tas, baseTas: raw.baseTas,
        spei12: dry.spei12, pr: dry.pr, basePr: dry.basePr, cdd: dry.cdd,
        rx5day: wet.rx5day, baseRx5day: wet.baseRx5,
        ewi: ext.index, ewiLevel: ext.level,
        slrMedian: slr?.median ?? null, slrLow: slr?.low ?? null, slrHigh: slr?.high ?? null, slrRegional: Boolean(slr?.regional),
        popCell: pop?.people ?? null, popBaseline: pop?.baselinePeople ?? null,
        localExtremeHeatDays: lr?.derived?.extremeHeatDays ?? null,
        localExtremeHeatMultiplier: lr?.derived?.extremeHeatMultiplier ?? null,
        warmSpellDays: lr?.derived?.warmSpellDays ?? null,
        extremeRainRatio: lr?.derived?.extremeRainRatio ?? null,
        growingSeasonChangeDays: lr?.derived?.growingSeasonChangeDays ?? null,
        frostDaysChange: lr?.derived?.frostDaysChange ?? null,
        localIndicatorsCrossed: (lr?.indicators || []).filter((x) => x.crossedYear).map((x) => `${x.key}:${x.crossedYear}`).join(';'),
        migrationCovered: Boolean(mig?.covered), migrationCountryMigrants: mig?.country?.migrants ?? null,
      });
      if (year === 2100 && sc === 'ssp585') {
        // quick plausibility assertions
        if (raw.hd30 !== null && raw.hd30 < 0) errors.push({ name, issue: 'negative_hd30' });
        if (raw.hi39 !== null && raw.hi39 > 365.001) errors.push({ name, issue: 'hi39_gt_365', value: raw.hi39 });
        if (slr?.median !== null && slr?.median < 0) errors.push({ name, issue: 'negative_slr' });
        if (pop?.people !== null && pop?.people < 0) errors.push({ name, issue: 'negative_pop' });
      }
    }
    // monotonicity audit
    for (let i = 1; i < scoreSeries.length; i++) {
      if (scoreSeries[i].score < scoreSeries[i - 1].score - 0.05) {
        nonMonotonic.push({ location: name, scenario: sc, from: scoreSeries[i - 1], to: scoreSeries[i], delta: Math.round((scoreSeries[i].score - scoreSeries[i - 1].score) * 100) / 100 });
      }
    }
    // full report path on selected cases
    if (fullReport && (sc === 'ssp585' || sc === 'ssp126') && [2050, 2100].includes(2050)) {
      try {
        const r = synthesizeReport(bundle, { year: 2100, scenario: sc, name });
        reportTests++;
        if (!r.score || !r.localRelative || !r.population || !r.slr) reportFailures++;
        const bad = JSON.stringify(r).match(/NaN|Infinity|undefined/);
        if (bad) { reportFailures++; warnings.push({ name, scenario: sc, issue: 'report_serialization_token', token: bad[0] }); }
      } catch (e) {
        reportTests++; reportFailures++;
        errors.push({ name, scenario: sc, issue: 'report_exception', message: e.message });
      }
    }
  }
}

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
const summary = {
  generatedAt: new Date().toISOString(),
  locationsRequested: locations.length,
  locationsComputed: new Set(rows.map((r) => r.location)).size,
  rows: rows.length,
  scenarios: SCENARIOS,
  years: YEARS,
  errors: errors.slice(0, 100),
  errorCount: errors.length,
  warningCount: warnings.length,
  warnings: warnings.slice(0, 120),
  fallbackCases, waterCellCases, countryMismatchCases, missingVarCases,
  nonMonotonicCount: nonMonotonic.length,
  nonMonotonic: nonMonotonic.slice(0, 80),
  reportTests, reportFailures,
  elapsedSec: Math.round((Date.now() - t0) / 100) / 10,
};
fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify({ summary, rows }));
const header = ['location', 'group', 'iso3', 'scenario', 'year', 'localScore', 'heatScore', 'dryScore', 'wetScore', 'ewi', 'slrMedian', 'slrRegional', 'popCell', 'localExtremeHeatDays', 'extremeRainRatio', 'migrationCovered'];
fs.writeFileSync(OUT_CSV, [header.join(','), ...rows.map((r) => header.map((h) => {
  const v = r[h];
  return typeof v === 'string' && v.includes(',') ? `"${v}"` : v ?? '';
}).join(','))].join('\n'));

console.log(JSON.stringify({ ...summary, errors: undefined, warnings: undefined, nonMonotonic: undefined }, null, 1));
if (summary.errorCount) console.log('first errors', summary.errors.slice(0, 5));
console.log('wrote', OUT_JSON, OUT_CSV);
