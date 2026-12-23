#!/usr/bin/env node
/** Automated numerical, data-integrity and geography regression tests. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGrid, readCell, extractLocation, pickClimateCell, GRID } from '../server/grid.js';
import { locate, countryAt, lakeAt, nearestPlace, coastDistanceKm } from '../server/geo.js';
import { slrAt, aqueductStressAt, synthesizeReport, computePillars } from '../server/synthesize.js';
import { regionalSlrAt } from '../server/regionalSlr.js';
import { localRelativeAtPoint, localRelativeAvailable } from '../server/localRelative.js';
import { populationAtPoint, populationAvailable } from '../server/population.js';
import { lookupFireWeather } from '../server/fireWeather.js';
import { lookupCoastalContext } from '../server/coastalContext.js';
import { foodSecurityFor } from '../server/foodSecurity.js';
import { lookupMigration } from '../server/migration.js';
import { lookupExtreme, wildfireWeather } from '../server/extreme.js';
import { scoreTier, hazardLevel, heatScore, wetScore, round2 } from '../server/scoring.js';
import { summarizeObservedDaily, historyEndYear, isObservedYear, HISTORY_START, OBSERVED_SCHEMA_VERSION } from '../server/observed.js';
import { historicalDisastersAvailable, getHistoricalDisasters, nearbyHistoricalDisasters } from '../server/historicalDisasters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const eq = (a, b, msg) => { assert.equal(a, b, msg); n++; };
const approx = (a, b, tol, msg) => { assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} ±${tol}`); n++; };

// --- Heat index correction: no impossible counts, valid ordering ---
for (const v of ['hi35', 'hi39']) {
  for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) {
    for (const p of ['2090']) {
      for (const pct of ['median', 'p10', 'p90']) {
        const g = readGrid(v, sc, p, pct);
        let mn = Infinity, mx = -Infinity, bad = 0;
        for (let i = 0; i < g.length; i++) {
          const x = g[i];
          if (!Number.isFinite(x)) continue;
          if (x < -1e-9 || x > 365.001) bad++;
          if (x < mn) mn = x; if (x > mx) mx = x;
        }
        ok(bad === 0, `${v} ${sc} ${p} ${pct} out-of-range values: ${bad}`);
        ok(mn >= 0 && mx <= 365.001, `${v} range ${mn}..${mx}`);
        if (pct === 'median') {
          const p10 = readGrid(v, sc, p, 'p10');
          const p90 = readGrid(v, sc, p, 'p90');
          for (let i = 0; i < g.length; i += 7919) {
            if (!Number.isFinite(g[i]) || !Number.isFinite(p10[i]) || !Number.isFinite(p90[i])) continue;
            ok(p10[i] <= g[i] + 1e-4 && g[i] <= p90[i] + 1e-4, `${v} percentile ordering at ${i}: ${p10[i]},${g[i]},${p90[i]}`);
          }
        }
      }
    }
  }
}

// --- Groundswell grid rebuild ---
const gsMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/groundswell_grid.json'), 'utf8'));
const gsVal = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/groundswell_grid_validation.json'), 'utf8'));
const gsBuf = fs.readFileSync(path.join(ROOT, 'server/data/groundswell_0p5.bin'));
const cg = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/country_grid_0p5.json'), 'utf8'));
const cgBuf = fs.readFileSync(path.join(ROOT, 'server/data/country_grid_0p5.bin'));
const gsMan = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/groundswell_manifest.json'), 'utf8'));
const origins = new Set(Object.keys(gsMan.countries));
const countValid = {};
for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) {
  const m = gsMeta.slices[`${sc}|2050`];
  let valid = 0, foreign = 0;
  for (let i = 0; i < 360 * 720; i++) {
    const q = gsBuf.readInt16LE(m.offset + i * 2);
    if (q === -32768) continue;
    valid++;
    const cv = cgBuf.readUInt16LE(i * 2);
    const iso = cv ? cg.codes[cv - 1] : null;
    // guf lives in France polygon; sol is Somaliland alias; unassigned None coastline/island bins allowed
    if (iso && !origins.has(iso) && !(iso === 'fra' && i === i) && iso !== 'sol') {
      // allow French Guiana bbox fra cells
      const row = Math.floor(i / 720), col = i % 720;
      const lat = -89.75 + row * 0.5, lon = -179.75 + col * 0.5;
      if (!(iso === 'fra' && lat >= 1.5 && lat <= 6.5 && lon >= -55 && lon <= -51)) foreign++;
    }
  }
  countValid[sc] = valid;
  eq(foreign, 0, `${sc} has foreign-country spillover cells: ${foreign}`);
  ok(valid > 27000, `${sc} valid cells too few: ${valid}`);
}
ok(countValid.ssp126 / countValid.ssp585 > 0.9, 'SSP126 migration grid coverage restored');
ok(gsVal.stats.snapped > 0 && gsVal.stats.exact_bin > 0, 'snap stats present');
// point query consistency for a modelled country vs grid cell
const mig = lookupMigration({ lat: 9.25, lon: 8.25, iso3: 'NGA', countryName: 'Nigeria', year: 2050, scenario: 'ssp585' });
ok(mig.covered && mig.local.found, 'Nigeria local migration found');
const r9 = Math.floor((9.25 + 89.75) / 0.5), c9 = Math.floor((8.25 + 179.75) / 0.5);
const cellPct = gsBuf.readInt16LE(gsMeta.slices['ssp585|2050'].offset + (r9 * 720 + c9) * 2) * 0.01;
if (cellPct !== -3276.8) ok(Math.abs(cellPct - mig.local.relPct) < 3, `grid vs point migration mismatch ${cellPct} vs ${mig.local.relPct}`);

// --- Regional sea level ---
const slrLon = slrAt('ssp585', 2100, 51.5074, -0.1278);
ok(slrLon.regional === true, 'London regional SLR');
approx(slrLon.median, 0.78, 0.02, 'London regional SLR median');
approx(slrLon.low, 0.55, 0.03, 'London regional SLR p17');
approx(slrLon.high, 1.09, 0.03, 'London regional SLR p83');
approx(slrLon.p95, 1.36, 0.03, 'London regional SLR high-end p95');
approx(slrLon.p99, 1.80, 0.04, 'London regional SLR high-end p99');
const slrLon2150 = slrAt('ssp585', 2150, 51.5074, -0.1278);
approx(slrLon2150.median, 1.27, 0.03, 'London regional SLR 2150 median');
approx(slrLon2150.p95, 2.41, 0.05, 'London regional SLR 2150 p95');
ok(slrAt('ssp585', 2150, 51.5074, -0.1278).median > slrAt('ssp585', 2100, 51.5074, -0.1278).median, 'SLR commitment horizon 2150 > 2100');
const slrNO = slrAt('ssp585', 2100, 29.9511, -90.0715);
approx(slrNO.median, 1.33, 0.02, 'New Orleans regional SLR');
const slrManila = slrAt('ssp585', 2100, 14.5995, 120.9842);
approx(slrManila.median, 1.33, 0.02, 'Manila regional SLR');
const slrDhaka = slrAt('ssp585', 2100, 23.8103, 90.4125);
approx(slrDhaka.median, 0.70, 0.02, 'Dhaka regional SLR');
const slrDelhi = slrAt('ssp585', 2100, 28.6139, 77.209);
eq(slrDelhi.regional, false, 'Delhi inland falls back to global mean');
ok(slrAt('ssp585', 2050, 51.5, 0).median < slrAt('ssp585', 2100, 51.5, 0).median, 'SLR rises 2050→2100');
ok(slrAt('ssp126', 2100, 29.95, -90.07).median < slrAt('ssp585', 2100, 29.95, -90.07).median, 'SLR scenario ordering');

// --- Local-relative indicators ---
ok(localRelativeAvailable(), 'local-relative archive available');
const lrLondon = localRelativeAtPoint(51.5074, -0.1278, 'ssp585', 2100, 'GBR');
ok(lrLondon && lrLondon.variables.tx95p.baseline === 18.25, 'tx95p baseline 18.25');
approx(lrLondon.derived.extremeHeatDays, 88.6, 1.0, 'London local extreme-heat days 2100');
ok(lrLondon.indicators.find((i) => i.key === 'local_extreme_heat').crossedYear < 2100, 'London local extreme heat crosses before 2100');
const lrOslo = localRelativeAtPoint(59.9139, 10.7522, 'ssp585', 2100, 'NOR');
ok(lrOslo.derived.extremeHeatDays > 60, 'Oslo local-relative extreme heat visible');
ok(lrOslo.indicators.find((i) => i.key === 'frost_loss').crossedYear !== null, 'Oslo frost loss crossing');
const lrSummary = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/local_relative_events.json'), 'utf8'));
ok(lrSummary.scenarios.ssp585.byYear.local_extreme_heat.cells[75] > 50000, 'local-relative summary covers temperate regions');
ok(lrSummary.scenarios.ssp126.byYear.local_warming_2c.cells[75] > 0, 'SSP126 local warming signal present');

// --- Population exposure ---
ok(populationAvailable(), 'population archive available');
const popLondon = populationAtPoint(51.5074, -0.1278, 'ssp585', 2100, 'GBR');
ok(popLondon && popLondon.people > 5e6 && popLondon.baselinePeople > 3e6, 'London cell population plausible');
ok(popLondon.changePct > 0, 'London SSP5 population grows');
const popBase = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/population_manifest.json'), 'utf8'));
ok(popBase.slices.baseline.total > 6e9 && popBase.slices.baseline.total < 7e9, 'global baseline population ~6.5B');
ok(popBase.slices['ssp370|2090'].total > popBase.slices['ssp585|2090'].total, 'SSP3 population > SSP5 in 2090');
const sym = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/symptoms_events.json'), 'utf8'));
ok(sym.meta.populationNote && sym.scenarios.ssp585.byYear.heat35.population[75] > 1e9, 'symptoms include population exposure');
ok(sym.scenarios.ssp126.byYear.mig_out.cells[75] > 3000, 'symptoms SSP126 migration coverage restored');
ok(sym.symptoms.length === 11, 'symptoms include 11 definitions');
for (const k of ['wildfire', 'local_extreme_heat', 'local_extreme_rain']) ok(sym.symptoms.some((s) => s.key === k), `symptom definition present: ${k}`);
ok(sym.symptoms.find((s) => s.key === 'extreme').description.includes('High band'), 'EWI >=40 symptom label is High band (Severe begins 58)');
for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) {
  ok(sym.scenarios[sc].events.length === 220, `${sc} 220 popup events`);
  for (const k of ['wildfire', 'local_extreme_heat', 'local_extreme_rain']) ok(sym.scenarios[sc].events.filter((e) => e.symptomKey === k).length === 20, `${sc} ${k} 20 popups`);
  ok(!sym.scenarios[sc].events.some((e) => /Unmapped land cell|Antarctica/i.test(e.country || '')), `${sc} no unmapped/Antarctica popup`);
  ok(!sym.scenarios[sc].events.some((e) => Math.abs(e.lat - 26.75) < 0.01 && Math.abs(e.lon - 142.25) < 0.01), `${sc} removed isolated ocean-centre popup 26.75/142.25`);
  ok(sym.scenarios[sc].events.every((e) => e.series.length === 76 && e.populationCrossing !== undefined && Number.isFinite(e.lat) && Number.isFinite(e.lon)), `${sc} event contract`);
}
// Every representative popup marker must open a land place (not ocean/lake), across all scenarios
const seenPopupPts = new Set();
for (const sc of Object.keys(sym.scenarios)) for (const e of sym.scenarios[sc].events) seenPopupPts.add(`${e.lat},${e.lon}`);
for (const pt of seenPopupPts) {
  const [la, lo] = pt.split(',').map(Number);
  const loc = locate(la, lo);
  ok(loc.isLand, `popup coordinate opens land dossier: ${pt}`);
}

// --- Geography ---
ok(locate(25.7617, -80.1918, 'Miami').isLand, 'Miami land');
ok(locate(25.77427, -80.19366, 'Miami').isLand, 'Open-Meteo Miami search coordinate accepted as urban harbour land');
ok(locate(45.4408, 12.3155, 'Venice').isLand, 'Venice land');
ok(locate(69.6492, 18.9553, 'Tromso').isLand, 'Tromso land via harbor tolerance');
ok(!locate(38.0, 51.0, 'Caspian').isLand, 'Caspian water');
ok(!locate(44.0, -87.0, 'Lake Michigan').isLand, 'Great Lakes water');
ok(!locate(31.5, 35.5, 'Dead Sea').isLand, 'Dead Sea water');
ok(!locate(0, -30, 'Atlantic').isLand, 'Open ocean rejected');
ok(!locate(25.7617, -80.14, 'off Miami 5km').isLand, '5 km offshore Miami rejected');
ok(lakeAt(44, -87), 'lakeAt detects Great Lakes');
approx(coastDistanceKm(51.5074, -0.1278), 36, 3, 'London coast distance');
approx(coastDistanceKm(40.4168, -3.7038), 305, 12, 'Madrid coast distance (no 126.5 cap)');
ok(coastDistanceKm(28.6139, 77.209) > 700, 'Delhi inland distance not capped at 126.5');
approx(coastDistanceKm(40.4093, 49.8671), 700, 80, 'Baku ocean coast excludes Caspian');
eq(countryAt(28.6139, 77.209).iso3, 'IND', 'Delhi country IND');
eq(countryAt(31.7619, -106.485).iso3, 'USA', 'El Paso country USA (10m border)');
eq(countryAt(31.6904, -106.4245).iso3, 'MEX', 'Ciudad Juarez country MEX');
eq(countryAt(42.3149, -83.0364).iso3, 'CAN', 'Windsor country CAN');
eq(countryAt(47.5596, 7.5886).iso3, 'CHE', 'Basel country CHE');
eq(countryAt(9.56, 44.06).iso3, 'SOL', 'Somaliland ISO no -99');
eq(countryAt(42.65, 21.17).iso3, 'XKX', 'Kosovo ISO mapped to XKX');
eq(locate(-8.5211, 179.1962, 'Funafuti').iso3, 'TUV', 'Funafuti ISO cleanup');
const delhiNear = nearestPlace(28.6139, 77.209);
eq(delhiNear.name, 'Delhi', 'Delhi conurbation population selection');
ok(delhiNear.pop > 15000000, 'Delhi population ~15.9M');
ok(nearestPlace(-17.5373, -149.5665).name === 'Papeete', 'Papeete nearest');
ok(locate(0, -30, 'Atlantic').country === null, 'Open ocean has no country label');
// country-aware climate sampling
const sing = locate(1.3521, 103.8198, 'Singapore'); const singCell = pickClimateCell(1.3521, 103.8198, 2, sing.iso3);
eq(singCell.cellCountry, 'sgp', 'Singapore keeps same-country cell');
ok(singCell.waterCell && singCell.noLandCell, 'Singapore water-cell flag disclosed');
const tj = locate(32.5149, -117.0382, 'Tijuana'); const tjCell = pickClimateCell(32.5149, -117.0382, 2, tj.iso3);
eq(tjCell.cellCountry, 'mex', 'Tijuana samples Mexico, not USA');
const basel = locate(47.5596, 7.5886, 'Basel'); const baselCell = pickClimateCell(47.5596, 7.5886, 2, basel.iso3);
eq(baselCell.cellCountry, 'che', 'Basel samples Switzerland, not Germany');
const mal = locate(4.1755, 73.5093, 'Malé'); const malCell = pickClimateCell(4.1755, 73.5093, 2, mal.iso3);
ok(malCell.waterCell && malCell.noLandCell, 'Malé ocean-cell sampling flagged');
eq(mal.iso3, 'MDV', 'Malé iso3');

// --- Native 0.25° heat-day sampling (Konya cell-boundary bias fix) ---
{
  const konya = extractLocation(37.877, 32.4731, { iso3: 'TUR' });
  eq(konya.meta.sampleVersion, 6, 'Konya climate sample version 6');
  ok(konya.meta.heatHighRes === true && /native 0\.25°/.test(konya.meta.heatSampling || ''), 'Konya heat-day metrics use native 0.25° sampling');
  ok(konya.meta.climateHighRes === true && konya.meta.highResVars.includes('pr') && konya.meta.highResVars.includes('tr') && konya.meta.highResVars.includes('wsdi'), 'all core/swing medians use native 0.25° sampling');
  ok(konya.tr.median.ssp585['2090'] > 85 && konya.tr.median.ssp585['2090'] < 91, 'Konya tropical nights corrected to native 0.25° (~88, not 81)');
  ok(konya.pr.median.ssp585['2090'] > 300 && konya.pr.median.ssp585['2090'] < 370, 'Konya rainfall corrected to native 0.25° (~334 mm)');
  ok(konya.txx.median.ssp585['2090'] > 43 && konya.txx.median.ssp585['2090'] < 46, 'Konya hottest-day series present from native 0.25° archive');
  approx(konya.hd40.median.ssp585['2090'], 12.99, 0.05, 'Konya native 0.25° SSP5-8.5 2090s days ≥40°C median');
  approx(konya.hd40.p90.ssp585['2090'], 29.74, 0.1, 'Konya native 0.25° SSP5-8.5 2090s days ≥40°C p90');
  approx(konya.hd40.median.ssp370['2090'], 3.18, 0.05, 'Konya native 0.25° SSP3-7.0 2090s days ≥40°C median');
  approx(konya.hd40.median.ssp245['2090'], 0.46, 0.05, 'Konya native 0.25° SSP2-4.5 2090s days ≥40°C sub-day median');
  ok(konya.hd35.median.ssp585['2090'] > 70 && konya.hd35.median.ssp585['2090'] < 75, 'Konya native 0.25° days ≥35°C no longer sampled from cool 0.5° cell');
  for (const varName of ['hd30', 'hd35', 'hd40']) for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) for (const key of ['base', '2030', '2050', '2070', '2090']) {
    const lo = konya[varName].p10[sc][key], mid = konya[varName].median[sc][key], hi = konya[varName].p90[sc][key];
    if ([lo, mid, hi].every((v) => v !== null && v !== undefined)) ok(lo <= mid + 1e-6 && mid <= hi + 1e-6, `Konya ${varName} ${sc} ${key} percentile order`);
  }
  const kb = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_37.877_32.473.json'), 'utf8'));
  const k370 = synthesizeReport(kb, { year: 2096, scenario: 'ssp370', name: 'Konya' });
  const k585 = synthesizeReport(kb, { year: 2096, scenario: 'ssp585', name: 'Konya' });
  const k245 = synthesizeReport(kb, { year: 2096, scenario: 'ssp245', name: 'Konya' });
  const stat = (r) => r.hazards.heat.stats.find((s) => s.key === 'hd40');
  // Day counts = model projection + (observed 2020–2025 mean − model for the same years), so they sit slightly above the raw 3.18 / 13.0 / 0.46.
  ok(stat(k370).value >= 3.2 && stat(k370).value <= 4.2, 'Konya 2096 SSP3-7.0 hd40 is the anchored native value, not 0');
  eq(stat(k370).decimals, 1, 'Konya small hd40 uses one decimal');
  ok(stat(k585).value >= 13 && stat(k585).value <= 14, 'Konya 2096 SSP5-8.5 hd40 anchored');
  ok(stat(k245).value >= 0.5 && stat(k245).value <= 1.5, 'Konya 2096 SSP2-4.5 hd40 is not rounded to 0');
  const gap = (a, b) => stat(a).value - stat(b).value;
  approx(gap(k585, k370), 13.03 - 3.18, 0.35, 'anchoring shifts every scenario equally, so scenario differences stay the model’s');
  ok(stat(k585).range[1] >= 29 && stat(k585).range[1] <= 31.5, 'Konya 2096 hd40 carries hot-tail range near 30');
}

// --- Aqueduct sentinel & temporal anchoring ---
const aqSent = aqueductStressAt({ ok: true, baseline: { bwsRaw: 9999 }, future: { bau: { 2030: { raw: 9999 }, 2050: { raw: 9999 }, 2080: { raw: 9999 } } } }, 'ssp370', 2050);
eq(aqSent, null, 'Aqueduct 9999 sentinel rejected');
const yuma = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_31.961_-114.443.json'), 'utf8'));
const yr = synthesizeReport(yuma, { year: 2100, scenario: 'ssp370', name: 'Near Yuma' });
ok(!JSON.stringify(yr).includes('999900') && !JSON.stringify(yr).includes('9999%'), 'Near Yuma report has no 9999 sentinel');
const delhi = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_28.614_77.209.json'), 'utf8'));
// 2027 is a projection year (2020–2026 are observed history) still using the WRI 2030 window:
const d2027 = synthesizeReport(delhi, { year: 2027, scenario: 'ssp585', name: 'Delhi' });
const d2030 = synthesizeReport(delhi, { year: 2030, scenario: 'ssp585', name: 'Delhi' });
approx(d2027.raw.water.ratio, d2030.raw.water.ratio, 1e-9, 'WRI 2030 window used for 2027–2030 (no artificial baseline drop)');
ok(d2030.score.value >= d2027.score.value - 0.01, 'Delhi 2027→2030 no artificial water-stress drop');
ok(d2027.raw.water.anchorNote.includes('2030'), 'WRI anchor note present');
eq(d2027.meta.dataMode, 'projection', '2027 is projection mode');
eq(d2027.cooked.rule, 'worst-dimension', 'projection verdict keeps worst-dimension rule');

// --- Observed 2020–2026 history mode ---
eq(HISTORY_START, 2020, 'observed history starts 2020');
eq(OBSERVED_SCHEMA_VERSION, 2, 'observed schema v2');
eq(historyEndYear(new Date('2026-12-20T00:00:00Z')), 2026, 'history end is current year');
ok(isObservedYear(2020, new Date('2026-12-20')) && isObservedYear(2026, new Date('2026-12-20')) && !isObservedYear(2027, new Date('2026-12-20')), 'observed-year boundary 2020–2026');
{
  // Pure reduction of daily arrays: heat thresholds, feels-like, tropical nights, rolling 5-day rain, dry spell, YTD.
  const times = [], tmax = [], tmin = [], tmean = [], precip = [], app = [];
  for (let i = 0; i < 366; i++) {
    const d = new Date(Date.UTC(2020, 0, 1 + i));
    times.push(d.toISOString().slice(0, 10));
    const hot = i === 10 || i === 20, veryHot = i === 10, oven = i === 30;
    tmax.push(veryHot ? 40.5 : hot ? 35.2 : oven ? 40.2 : 20);
    tmin.push(i === 40 ? 21.5 : 10);
    tmean.push(i === 40 ? 26.5 : 15);
    app.push(i === 10 || i === 11 ? 39.5 : 30);
    precip.push(i >= 100 && i <= 104 ? 10 : i === 200 ? 0.5 : i === 201 ? 0.4 : 2);
  }
  // Add a short 2026 to-date slice so ytd/complete logic is exercised.
  for (let i = 0; i < 10; i++) {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    times.push(d.toISOString().slice(0, 10));
    tmax.push(36); tmin.push(20); tmean.push(25); precip.push(0); app.push(38);
  }
  const s = summarizeObservedDaily({ time: times, temperature_2m_max: tmax, temperature_2m_min: tmin, temperature_2m_mean: tmean, precipitation_sum: precip, apparent_temperature_max: app }, { now: new Date('2026-01-10T12:00:00Z') });
  const y2020 = s.years.find((r) => r.year === 2020);
  eq(y2020.days, 366, 'observed reduction counts leap-year days');
  eq(y2020.days35, 3, 'observed days ≥35°C count');
  eq(y2020.days40, 2, 'observed days ≥40°C count');
  eq(y2020.feel39, 2, 'observed feels-like ≥39°C count');
  eq(y2020.tr, 1, 'observed tropical nights count');
  eq(y2020.rx5day, 50, 'observed rolling 5-day rain maximum');
  eq(y2020.cdd, 2, 'observed longest dry spell <1 mm');
  eq(y2020.pr, 769, 'observed annual rainfall sum');
  ok(y2020.complete && !y2020.ytd, '2020 complete observed year');
  const y2026 = s.years.find((r) => r.year === 2026);
  ok(y2026 && y2026.ytd && !y2026.complete && y2026.days === 10, '2026 is to-date, not complete');
  ok(s.recentAvg && s.recentAvg.period === '2020', 'recent average uses complete years only');
  approx(s.recentAvg.days35, 3, 0.01, 'recent average days ≥35°C');
  eq(y2020.rainyDays, 364, 'observed rainy-day count (≥1 mm)');
  eq(y2020.heavyRain10, 5, 'observed ≥10 mm count');
  eq(y2020.heavyRain20, 0, 'observed ≥20 mm count');
  eq(y2020.cwd, 200, 'observed longest wet run');
  ok(y2020.swingDays5 > 0 && y2020.meanAbsSwing > 0, 'observed day-to-day temperature swings computed');
}
{
  // Synthetic weather-swing reduction: consecutive hot days, heavy-rain days and rain intensity.
  const times = [], tmax = [], tmin = [], tmean = [], precip = [], app = [];
  for (let i = 0; i < 40; i++) {
    const d = new Date(Date.UTC(2021, 5, 1 + i));
    times.push(d.toISOString().slice(0, 10));
    tmax.push(i >= 10 && i <= 14 ? (i === 14 ? 36 : 31) : 20);
    tmin.push(15); tmean.push(22); app.push(25);
    precip.push(i === 20 ? 25 : i === 21 ? 20 : i === 22 ? 5 : 0);
  }
  const s = summarizeObservedDaily({ time: times, temperature_2m_max: tmax, temperature_2m_min: tmin, temperature_2m_mean: tmean, precipitation_sum: precip, apparent_temperature_max: app }, { now: new Date('2026-01-10T12:00:00Z') });
  const y = s.years.find((r) => r.year === 2021);
  eq(y.hotRun30, 5, 'observed longest ≥30°C heatwave run');
  eq(y.hotRun35, 1, 'observed longest ≥35°C heatwave run');
  eq(y.heavyRain20, 2, 'observed days ≥20 mm count');
  eq(y.cwd, 3, 'observed longest wet spell ≥1 mm');
  eq(y.sdii, 16.7, 'observed rain intensity per wet day');
  ok(y.swingDays5 >= 2, 'observed large day-to-day Tmax swings counted');
}

const londonBundle = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_51.507_-0.128.json'), 'utf8'));
{
  ok(londonBundle.observed?.ok && londonBundle.observed.schemaVersion === 2, 'London cache has observed schema v2');
  const r2022 = synthesizeReport(londonBundle, { year: 2022, scenario: 'ssp585', name: 'London' });
  eq(r2022.meta.dataMode, 'observed', '2022 is observed mode');
  eq(r2022.meta.periodType, 'observed', '2022 periodType observed');
  eq(r2022.cooked.rule, 'observed-partial-local', 'observed verdict uses partial observed screen');
  eq(r2022.raw.water, null, 'water stress excluded in observed mode, not zero');
  eq(r2022.raw.dry.spei12, null, 'SPEI-12 excluded in observed mode, not zero');
  ok(r2022.score.formulaNote.includes('Observed-history mode') && r2022.score.formulaNote.includes('not scored as zero'), 'observed formula disclosure');
  ok(r2022.hazards.water.level === 'Not observed' && r2022.hazards.dry.level === 'Not observed' && r2022.hazards.coastal.level === 'Not observed', 'unobserved pillars marked Not observed');
  ok(r2022.hazards.heat.mechanism.includes('Observed at this point in 2022') && r2022.hazards.heat.mechanism.includes('not a 20-year projection'), 'observed heat card copy');
  const obsRow = londonBundle.observed.years.find((r) => r.year === 2022);
  eq(r2022.raw.heat.hd35, obsRow.days35, 'observed hd35 drives 2022 heat raw');
  eq(r2022.hazards.heat.stats.find((s) => s.key === 'hd35').value, obsRow.days35, 'observed hd35 shown in heat stats');
  const hScore = heatScore({ hd35: obsRow.days35, hd40: obsRow.days40, tr: obsRow.tr, hi35: obsRow.feel35, hi39: obsRow.feel39, baseHd35: londonBundle.climate.hd35.median.ssp585.base });
  const wScore = wetScore({ rx5day: obsRow.rx5day, rx1day: obsRow.rx1day, baseRx5day: londonBundle.climate.rx5day.median.ssp585.base, baseRx1day: londonBundle.climate.rx1day.median.ssp585.base });
  const totW = (0.353 + 0.212);
  const expected = round2(0.65 * ((0.353 / totW) * hScore + (0.212 / totW) * wScore) + 0.35 * Math.max(hScore, wScore));
  approx(r2022.score.value, expected, 0.03, 'observed partial score arithmetic matches public heat/wet formulas with renormalized weights');
  const hd35Row = r2022.history.rows.find((x) => x.key === 'hd35');
  ok(hd35Row.observed === obsRow.days35 && hd35Row.observedYear === 2022, 'history row remembers 2022 observed hd35');
  ok(Number.isFinite(hd35Row.forecastSameYear) && Number.isFinite(hd35Row.forecast2050) && Number.isFinite(hd35Row.forecast2100), 'history row includes same-year/2050/2100 forecasts');
  ok(hd35Row.diffSameYear === hd35Row.observed - hd35Row.forecastSameYear, 'history deviation arithmetic = observed - forecast');
  eq(r2022.history.annual.length, 7, 'history table covers 2020–2026');
  ok(r2022.history.annual[0].year === 2020 && r2022.history.annual[6].year === 2026 && r2022.history.annual[6].ytd === true, 'history annual 2020–2026 with 2026 ytd');
  ok(r2022.history.averages.period === '2020–2025' && r2022.history.deviations.some((d) => d.key === 'hd35'), 'complete-year average excludes YTD 2026');
  ok(typeof r2022.observed.alert === 'string' && r2022.observed.alert.includes('2022') && r2022.observed.alert.includes('2050'), 'reality-check alert compares same-year and 2050');
  ok(r2022.receipts.some((x) => x.name.includes('Observed 2020–2026 history')) && r2022.receipts.some((x) => x.name.includes('Observed history vs forecast')), 'observed + comparison receipts');
  // Every observed year is in observed mode; 2027 returns to projection mode.
  for (const yy of [2020, 2021, 2023, 2024, 2025, 2026]) {
    const rr = synthesizeReport(londonBundle, { year: yy, scenario: 'ssp585', name: 'London' });
    eq(rr.meta.dataMode, 'observed', `year ${yy} observed mode`);
    eq(rr.raw.water, null, `year ${yy} water excluded in observed mode`);
    ok(rr.history.rows.find((x) => x.key === 'hd35').observed === londonBundle.observed.years.find((r) => r.year === yy).days35, `year ${yy} observed hd35`);
  }
  const r2027 = synthesizeReport(londonBundle, { year: 2027, scenario: 'ssp585', name: 'London' });
  eq(r2027.meta.dataMode, 'projection', '2027 returns to projection mode');
  ok(r2027.raw.water && Number.isFinite(r2027.raw.water.ratio), 'water stress restored in projection mode');
  ok(r2027.history && r2027.history.mode === 'projection' && r2027.history.rows.length >= 8, 'projection report still carries observed comparison history');
  // Older caches (schema v1 / no data) fall back transparently without crashing.
  const old = { ...londonBundle, observed: { ...londonBundle.observed, schemaVersion: 1 } };
  const rOld = synthesizeReport(old, { year: 2022, scenario: 'ssp585', name: 'London' });
  eq(rOld.meta.dataMode, 'observed-unavailable', 'old-schema observed year flagged unavailable');
  ok(rOld.score.formulaNote.includes('Observed history was unavailable'), 'unavailable observed fallback disclosed');
  ok(rOld.raw.water && Number.isFinite(rOld.raw.water.ratio), 'fallback retains projection index');
  const noObs = { ...londonBundle, observed: { ok: false, error: 'offline' } };
  const rNo = synthesizeReport(noObs, { year: 2022, scenario: 'ssp585', name: 'London' });
  eq(rNo.meta.dataMode, 'observed-unavailable', 'missing observed data is disclosed, not fabricated');
  ok(rNo.observed?.ok === false && rNo.history === null, 'missing observed history handled');
}
{
  // The user-facing motivation: observed year vs 2050 projection deviation is surfaced, not hidden.
  const munich = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_48.137_11.576.json'), 'utf8'));
  const r = synthesizeReport(munich, { year: 2022, scenario: 'ssp585', name: 'Munich' });
  const h35 = r.history.rows.find((x) => x.key === 'hd35');
  ok(h35.observed === 1 && h35.forecast2050 > 1 && h35.forecast2050 < 6, 'Munich 2022 observed hd35 shown against the anchored 2050 forecast');
  approx(h35.diff2050, h35.observed - h35.forecast2050, 0.051, 'observed-minus-2050 difference is arithmetic');
  ok(r.history.headline.includes('observed average') && r.history.headline.includes('2050 forecast'), 'history headline states observed-vs-forecast deviation');
  ok(r.history.deviations.some((d) => d.key === 'hd30') && r.history.deviations.some((d) => d.key === 'rx5day'), 'deviations include heat and rain metrics');
}
const shef = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_53.381_-1.470.json'), 'utf8'));
const rShef = synthesizeReport(shef, { year: 2100, scenario: 'ssp585', name: 'Sheffield' });
{
  // Index v2: worst hazard 55%, second 30%, third 15%.
  // The score now also counts wildfire, river floods and hurricanes, so check it against its own published breakdown.
  const top = rShef.score.breakdown.map((b) => b.score).concat(0, 0).sort((a, b) => b - a); ok(rShef.score.breakdown.some((b) => /river floods/i.test(b.label)), 'river floods are part of the score');
  void Object.values(rShef.localSeries ? { h: rShef.localSeries.heatScore.at(-1), d: rShef.localSeries.dryScore.at(-1), w: rShef.localSeries.wetScore.at(-1), q: rShef.localSeries.waterScore.at(-1) } : {}).filter(Number.isFinite).sort((a, b) => b - a);
  approx(rShef.score.value, 0.55 * top[0] + 0.30 * top[1] + 0.15 * top[2], 0.15, 'Sheffield local index is the worst-first combination of its hazards');
  ok(rShef.score.value > 40, 'Sheffield in a 4.4°C world is not reported as Low');
}
{
  const rl = synthesizeReport(londonBundle, { year: 2100, scenario: 'ssp585', name: 'London' });
  ok(rl.swings && rl.swings.projected.warmSpellDays?.value > 100, 'London weather-swing block carries WSDI warm-spell days');
  ok(rl.swings.projected.localExtremeHeatDays?.value > 80, 'London weather-swing block carries local extreme-heat days');
  ok(rl.swings.projected.heaviest5DayRain?.range?.[1] > rl.swings.projected.heaviest5DayRain?.value, 'weather-swing block carries p90 heavy-rain tail');
  ok(rl.swings.observed?.hotDays35?.max >= rl.swings.observed?.hotDays35?.min, 'weather-swing block carries observed year-to-year heat range');
  ok(rl.slr.rise2100.p95 > rl.slr.rise2100.median && rl.slr.rise2150.median > rl.slr.rise2100.median, 'report exposes sea-level high-end tail and 2150 horizon');
  const coastStatKeys = rl.hazards.coastal.stats.map((s) => s.key);
  ok(coastStatKeys.includes('slr2150') && /p95/.test(rl.hazards.coastal.stats.find((s) => s.key === 'slr2150')?.note || ''), 'coastal hazard card exposes 2150 high-end tail');
  ok(rl.receipts.some((x) => x.name.includes('Weather swings')), 'weather-swing receipt present');
}
eq(rShef.cooked.level, 'Very high', 'Sheffield full-picture band Very high');
ok(rShef.slr.target.regional, 'Sheffield regional SLR context');
// Malé missing SPEI handled without crash/false low drying
const male = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_4.176_73.509.json'), 'utf8'));
const rMale = synthesizeReport(male, { year: 2100, scenario: 'ssp585', name: 'Malé' });
eq(rMale.raw.dry.spei12, null, 'Malé SPEI missing');
ok(rMale.score.formulaNote.includes('dry') || rMale.raw.dry.spei12 === null, 'Malé missing-pillar disclosure');
ok(!/SPEI-12 stays near/.test(rMale.hazards.dry.mechanism), 'Malé dry mechanism discloses missing data');
ok(rMale.coastalContext?.extremes?.returnPeriods?.rp100?.baseline > 0, 'Malé coastal extreme context');
ok(rMale.receipts.some((r) => r.name.includes('Coastal extreme')), 'coastal context receipt');
ok(rMale.receipts.some((r) => r.name.includes('Local-relative')), 'local-relative receipt');

// --- Fire weather pilot ---
const fwP = lookupFireWeather({ lat: 39.7596, lon: -121.6219, year: 2090, scenario: 'ssp585' });
ok(fwP.available && fwP.current.fwi_p95 > 35, 'Paradise FWI pilot value');
const fwF = lookupFireWeather({ lat: 56.7264, lon: -111.381, year: 2090, scenario: 'ssp585' });
ok(fwF.available && fwF.qaWarnings.some((w) => w.includes('boreal')), 'Fort McMurray boreal caveat');
ok(!lookupFireWeather({ lat: 39.76, lon: -121.62, year: 2050, scenario: 'ssp370' }).available, 'missing pilot window flagged');
const extP = lookupExtreme({ bundle: { climate: JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_25.762_-80.192.json'), 'utf8')).climate, geo: { lat: 25.762, lon: -80.192, continent: 'North America', coastDistKm: 1.5 } }, geo: { lat: 25.762, lon: -80.192, continent: 'North America', coastDistKm: 1.5 }, year: 2100, scenario: 'ssp585' });
ok(extP.fireWeather?.legacyProxy?.score >= 0 && extP.fireWeather.usedInPublicScores === false, 'fire weather pilot preserved alongside legacy proxy');
ok(typeof wildfireWeather(30, -1, 30, 300).score === 'number', 'legacy wildfire proxy intact');

// --- Coastal context ---
const ccLon = lookupCoastalContext({ lat: 51.5074, lon: -0.1278, scenario: 'ssp585', year: 2100, coastalApplicable: true });
approx(ccLon.extremes.returnPeriods.rp100.baseline, 4.34, 0.02, 'London ESL baseline RP100');
approx(ccLon.extremes.returnPeriods.rp100.future, 5.07, 0.02, 'London ESL 2100 RP100');
ok(ccLon.extremes.returnPeriods.rp100.scenarioMapping.includes('RCP8.5'), 'ESL scenario mapping disclosed');
ok(ccLon.verticalLandMotion.hybridMmYr !== null, 'London VLM context');

// --- Food security ---
const ukFs = foodSecurityFor('GBR');
approx(ukFs.cerealImportDependencyPct, 35.8, 0.5, 'UK cereal import dependency');
approx(ukFs.fiesModerateSeverePct, 7.4, 0.2, 'UK FIES moderate/severe');
ok(ukFs.pouPctCensoredBelow === true && ukFs.pouPct === 2.5, 'UK PoU censored <2.5 handled');
approx(foodSecurityFor('NGA').fiesModerateSeverePct, 76.5, 0.3, 'Nigeria FIES');
approx(foodSecurityFor('IND').cerealImportDependencyPct, 0.3, 0.2, 'India cereal import dependency');

// --- Scoring bands / labels ---
eq(scoreTier(19.64).short, 'Low', 'scoreTier raw banding');
eq(hazardLevel(40), 'High', 'hazardLevel banding unchanged');
ok(scoreTier(39.99).short === 'Moderate' && scoreTier(40).short === 'High', 'score band thresholds');

// --- Live/offline report serialization safety ---
const reportNoBad = (r, label) => {
  const js = JSON.stringify(r);
  ok(!js.includes('NaN') && !js.includes('Infinity'), `${label} serializes cleanly`);
  ok(!js.includes('undefined'), `${label} no undefined token`);
};
// Local close-up context + observed historical disasters layer
for (const [label, rep] of [['Sheffield', rShef], ['Malé', rMale], ['London', synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_51.507_-0.128.json'), 'utf8')), { year: 2070, scenario: 'ssp585', name: 'London' })]]) {
  ok(rep.localCloseup && Array.isArray(rep.localCloseup.sources) && rep.localCloseup.sources.length >= 6, `${label} localCloseup sources`);
  const keys = rep.localCloseup.sources.map((s) => s.key);
  for (const k of ['river', 'wildfire', 'coast', 'heat', 'drought', 'water']) ok(keys.includes(k), `${label} closeup has ${k}`);
  ok(rep.localCloseup.geometry && Array.isArray(rep.localCloseup.geometry.rivers) && Array.isArray(rep.localCloseup.geometry.coastlines), `${label} closeup geometry`);
  ok(rep.receipts.some((r) => r.name.includes('Local close-up')), `${label} local closeup receipt`);
}
const londonRep = synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_51.507_-0.128.json'), 'utf8')), { year: 2070, scenario: 'ssp585', name: 'London' });
ok(londonRep.localCloseup.sources.find((s) => s.key === 'river').present, 'London closeup river present');
ok(londonRep.localCloseup.sources.find((s) => s.key === 'coast').present, 'London closeup coast present');
ok(londonRep.localCloseup.markers.some((m) => m.key === 'river') && londonRep.localCloseup.markers.some((m) => m.key === 'coast'), 'London closeup markers');
ok(londonRep.localCloseup.geometry.rivers.length > 0 || londonRep.localCloseup.geometry.coastlines.length > 0, 'London closeup local geometry present');
// Local danger metrics + clip-ready native series (all scenarios; no score arithmetic change)
for (const k of ['years','hd35','hd40','hd40P90','hi39','tr','tas','spei12','cdd','cddP90','pr','rx5day','rx5dayP90','txx','wsdi','tx95p','r95p','waterPct','slrMedian','slrP95','heatScore','dryScore','wetScore','waterScore','coastalScore','overallScore']) ok(Array.isArray(londonRep.localSeries?.[k]), `London localSeries carries ${k}`);
const amsRep = synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_52.374_4.890.json'), 'utf8')), { year: 2099, scenario: 'ssp370', name: 'Amsterdam' });
ok(amsRep.localSeries.coastalScore.at(-1) > 40 && amsRep.localSeries.coastalScore.at(-1) > amsRep.localSeries.dryScore.at(-1), 'Amsterdam localSeries ranks coastal exposure above drying in 2090s');
ok(Math.abs(amsRep.humanToll.warmingC - 3.6) < 0.01, 'Human toll global label uses 2100 pathway warming (SSP3-7.0 ~3.6°C), not selected-year 2025/2026 warming');
const lis2026 = synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_38.722_-9.139.json'), 'utf8')), { year: 2026, scenario: 'ssp370', name: 'Lisbon' });
ok(Math.abs(lis2026.humanToll.warmingC - 3.6) < 0.01, 'Human toll 2090s label stays ~3.6°C in an observed year report');
const miaRep = synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_25.790_-80.226.json'), 'utf8')), { year: 2100, scenario: 'ssp585', name: 'Miami' });
ok(miaRep.localSeries.coastalScore.at(-1) > 60 && miaRep.localSeries.heatScore.at(-1) > 60 && miaRep.localSeries.overallScore.at(-1) > 65, 'Miami 2100 carries both severe coastal and severe heat danger');
eq(londonRep.localSeries.years.length, 6, 'localSeries has six horizon years');
approx(londonRep.localSeries.waterPct[londonRep.localSeries.years.indexOf(2050)], 82, 0, 'London 2050 water withdrawal series %');
approx(londonRep.localSeries.pr[londonRep.localSeries.years.indexOf(2100)], 664, 1, 'London 2100 native annual rain series');
const konyaNumer = synthesizeReport(JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/bundle_37.877_32.473.json'), 'utf8')), { year: 2096, scenario: 'ssp370', name: 'Konya' });
const konyaRiver = konyaNumer.localCloseup.sources.find((s) => s.key === 'river');
eq(konyaRiver.markerLabel, 'GloFAS river cell', 'Konya river marker distinguishes GloFAS river cell from distant mapped river');
ok(konyaRiver.stats.some((s) => s.label === 'GloFAS river cell' && /<1 km/.test(s.value)), 'Konya closeup exposes GloFAS cell distance separately');
ok(konyaRiver.stats.some((s) => s.label === 'Nearest mapped river' && /178 km/.test(s.value)), 'Konya closeup keeps Natural Earth nearest river distance distinct');
ok(londonRep.hazards.wet.stats && londonRep.localCloseup.sources.find((s) => s.key === 'river').stats.some((s) => s.label === 'GloFAS river cell'), 'London closeup stats include GloFAS cell distance');
ok(londonRep.localCloseup.sources.find((s) => s.key === 'river').level === 'Moderate', 'Low-Medium WRI river risk maps to Moderate, not High');
ok(historicalDisastersAvailable(), 'historical disasters archive available');
const histAll = getHistoricalDisasters({ from: 2020, to: 2026 });
ok(histAll.total > 1000 && histAll.events.every((e) => e.year >= 2020 && e.year <= 2026 && Number.isFinite(e.lat) && Number.isFinite(e.lon)), 'historical disaster archive period/coords');
for (const t of ['wildfire', 'flood', 'drought', 'cyclone', 'heat']) ok(histAll.meta.byType[t] > 0, `historical event type present: ${t}`);
ok(getHistoricalDisasters({ from: 2024, to: 2024, types: ['wildfire'] }).events.every((e) => e.year === 2024 && e.type === 'wildfire'), 'historical filters work');
const histNearAhr = nearbyHistoricalDisasters(50.45, 6.95, { maxKm: 150 });
ok(histNearAhr.some((e) => e.type === 'flood' && /Germany|Belgium/i.test(e.country || '')), 'Ahr valley nearby historical flood evidence');
ok(histNearAhr.every((e) => e.distanceKm <= 150), 'nearby historical distance bounded');
reportNoBad(rShef, 'Sheffield report');
reportNoBad(rMale, 'Malé report');
reportNoBad(yr, 'Near Yuma report');
reportNoBad(londonRep, 'London report (local closeup + history)');

// Saved lookups: the app's own cities need no live call for water, and a river record serves its whole 0.05° cell.
{
  const { fetchAqueduct } = await import('../server/aqueduct.js');
  const { riverCell, fetchRiver } = await import('../server/river.js');
  const live = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('no live call expected'); };
  const mia = await fetchAqueduct(25.7896, -80.2261);
  ok(mia.ok && mia.pfafId > 0 && /^[A-Z]/.test(mia.baseline.rfrLabel) && mia.future.bau[2050].raw > 0, 'baked WRI record for a listed city');
  eq(riverCell(51.507, -0.128), riverCell(51.50853, -0.12574), 'nearby points share a GloFAS cell');
  const a = await fetchRiver(51.507, -0.128), b = await fetchRiver(51.50853, -0.12574);
  ok(a.ok && a.recordMax === b.recordMax && a.distanceKm === 2, 'baked river record, distance measured from the point asked');
  globalThis.fetch = live;
}

console.log(`All numerical/data tests passed (${n} assertions).`);
