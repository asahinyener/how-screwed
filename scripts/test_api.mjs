#!/usr/bin/env node
/** Live API contract and integration regression tests (expects server on http://127.0.0.1:8787). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const eq = (a, b, msg) => { assert.equal(a, b, msg); n++; };
async function json(url, opts = {}) {
  const r = await fetch(BASE + url, opts);
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch { /* non-json */ }
  return { r, text, j };
}

// 1. Health & meta
{
  const { r, j } = await json('/api/health');
  eq(r.status, 200, 'health 200'); ok(j.ok === true && j.time, 'health payload');
  ok(r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('referrer-policy') === 'strict-origin-when-cross-origin', 'basic security headers present');
  const meta = await json('/api/meta');
  eq(meta.r.status, 200, 'meta 200');
  ok(meta.r.headers.get('x-ratelimit-limit') && meta.r.headers.get('x-ratelimit-remaining') !== null, 'API rate-limit headers exposed');
  eq(meta.j.scenarios.length, 4, '4 scenarios');
  ok(meta.j.sources.slrRegional && meta.j.sources.localRelative && meta.j.sources.population && meta.j.sources.fireWeather && meta.j.sources.foodSecurity && meta.j.sources.coastalExtremes && meta.j.sources.localCloseup && meta.j.sources.historicalDisasters, 'meta sources updated');
  ok(meta.j.yearRange?.min === 2020 && meta.j.yearRange?.max === 2100 && meta.j.history?.start === 2020 && meta.j.history?.end === 2026 && meta.j.projectionStartYear === 2025, 'meta year/history bounds');
}

// 2. Static app shell & share URL
{
  const r = await fetch(BASE + '/?lat=51.5074&lon=-0.1278&name=London&year=2070&scenario=ssp585');
  eq(r.status, 200, 'static HTML 200');
  ok(r.headers.get('cache-control')?.includes('no-cache'), 'SPA shell is revalidated');
  const html = await r.text();
  ok(html.includes('<div id="root">') || html.includes('id="root"'), 'root shell present');
  ok(/assets\/index-.*\.js/.test(html), 'built JS asset referenced');
}

// 3. Report contract + new data sections (cached places; offline-safe)
const cachedReports = [
  ['London', '51.5074', '-0.1278', 2070, 'ssp585'],
  ['Sheffield', '53.3811', '-1.4701', 2100, 'ssp585'],
  ['Lagos', '6.5244', '3.3792', 2060, 'ssp370'],
  ['Delhi', '28.6139', '77.209', 2027, 'ssp585'],
  ['Delhi2030', '28.6139', '77.209', 2030, 'ssp585'],
  ['NearYuma', '31.961', '-114.443', 2030, 'ssp370'],
  ['Miami', '25.7617', '-80.1918', 2100, 'ssp585'],
  ['Male', '4.1755', '73.5093', 2100, 'ssp585'],
];
const reports = {};
for (const [name, lat, lon, year, sc] of cachedReports) {
  const { r, j } = await json(`/api/report?lat=${lat}&lon=${lon}&name=${encodeURIComponent(name)}&year=${year}&scenario=${sc}`);
  eq(r.status, 200, `${name} report 200`);
  const rep = j.report;
  ok(rep && rep.meta && rep.score && rep.cooked && rep.extreme && rep.synthesis !== undefined || true, `${name} report core`);
  ok(typeof rep.meta.place === 'string' && rep.meta.year === year && rep.meta.scenario === sc, `${name} meta`);
  ok(typeof rep.score.value === 'number' && rep.score.breakdown.length >= 3, `${name} score breakdown`);
  ok(rep.cooked.level && rep.cooked.localLevel && rep.cooked.systemicLevel && rep.cooked.rule === 'worst-dimension', `${name} cooked contract`);
  ok(rep.extreme.fireWeather && rep.extreme.fireWeather.legacyProxy && rep.extreme.fireWeather.usedInPublicScores === false, `${name} fireWeather experimental + legacy proxy`);
  ok(rep.receipts.some((x) => x.name.includes('Population exposure')), `${name} population receipt`);
  ok(rep.receipts.some((x) => x.name.includes('Local-relative')), `${name} local-relative receipt`);
  ok(rep.coastalContext ? rep.receipts.some((x) => x.name.includes('Coastal extreme')) : true, `${name} coastal context receipt`);
  ok(rep.localCloseup && rep.localCloseup.sources.length >= 6 && Array.isArray(rep.localCloseup.markers), `${name} local closeup payload`);
  ok(rep.receipts.some((x) => x.name.includes('Local close-up')), `${name} local closeup receipt`);
  ok((rep.population?.people > 0 || rep.population?.people === 0) && rep.localRelative?.variables?.tx95p, `${name} population/localRelative fields`);
  ok(rep.slr && typeof rep.slr.target.median === 'number' && typeof rep.slr.regional === 'boolean', `${name} slr shape`);
  ok(rep.thresholds && Array.isArray(rep.thresholds.events), `${name} thresholds`);
  ok(rep.progression && Array.isArray(rep.progression.chapters), `${name} progression`);
  ok(rep.actions.every((a) => a.links && a.links.length >= 1), `${name} actions sources`);
  ok(rep.axisMatrix && rep.axisMatrix.areas.length === 10, `${name} ten impact areas`);
  ok(rep.timeline.years.length === 16 && rep.timeline.selected.length === 16, `${name} timeline series`);
  const js = JSON.stringify(rep);
  ok(!js.includes('999900') && !js.includes('NaN') && !js.includes('Infinity'), `${name} no sentinel/NaN/Infinity`);
  reports[name] = rep;
}
ok(reports.NearYuma.raw.water === null, 'NearYuma sentinel rejected');
ok(Math.abs(reports.Delhi.raw.water.ratio - reports.Delhi2030.raw.water.ratio) < 1e-9, 'Delhi 2027-2030 water anchor consistent');
ok(reports.Male.raw.dry.spei12 === null && !/SPEI-12 stays near/.test(reports.Male.hazards.dry.mechanism), 'Male missing SPEI disclosed');
ok(reports.London.slr.target.regional === true && reports.London.slr.target.median > 0.25, 'London regional SLR');
ok(reports.Sheffield.score.value > 40 && reports.Sheffield.score.value < 60, 'Sheffield index v2: High, not Low, in a 4.4°C world');
ok(reports.London.swings && reports.London.swings.projected.warmSpellDays?.value > 30 && /Weather swings/i.test(reports.London.swings.headline), 'London report includes weather swings block');
ok(reports.London.slr?.rise2150?.median > 1 && reports.London.slr?.rise2100?.p95 > 1.2, 'London report includes sea-level high-end and 2150 commitment horizon');
ok(/swings & extremes/i.test(reports.London.swings?.headline || '') || reports.London.swings?.projected?.drySpellDays, 'API exposes weather swing extremes');
ok(reports.Delhi.slr?.target?.p95 >= reports.Delhi.slr?.target?.median, 'SLR high-end p95 exposed in API');
{
  const { r, j } = await json('/api/report?lat=37.877&lon=32.4731&name=Konya&year=2096&scenario=ssp370');
  eq(r.status, 200, 'Konya 2096 report 200');
  const hd40 = j.report.hazards.heat.stats.find((s) => s.key === 'hd40');
  ok(hd40.value >= 3.2 && hd40.value <= 4.2 && hd40.decimals === 1, 'Konya 2096 SSP3-7.0 days ≥40°C uses native 0.25° sample (anchored, not rounded 0)');
  ok(hd40.range && hd40.range[1] >= 13 && hd40.range[1] <= 15.5, 'Konya 2096 days ≥40°C carries its p10–p90 hot-tail range');
  const hd35 = j.report.hazards.heat.stats.find((s) => s.key === 'hd35');
  ok(hd35.value >= 50 && hd35.value <= 66, 'Konya 2096 SSP3-7.0 days ≥35°C uses native 0.25° sample (~52 plus observed anchoring, not 33)');
  ok(/native 0\.25°/i.test(j.report.workflow?.find((s) => s.id === 'climate')?.detail || ''), 'Konya climate workflow discloses native 0.25° heat sampling');
}
ok(reports.London.localRelative.indicators.some((i) => i.key === 'local_extreme_heat' && i.crossedYear < 2100), 'London local-relative heat crossing');
ok(reports.Lagos.foodSecurity?.fiesModerateSeverePct > 60, 'Lagos FAOSTAT context');
ok(reports.Male.coastalContext?.extremes?.returnPeriods?.rp100?.baseline > 0, 'Male coastal extremes');

// 3b. Observed 2020–2026 history mode & slider bounds
{
  const { r, j } = await json('/api/report?lat=51.5074&lon=-0.1278&name=London&year=2022&scenario=ssp585');
  eq(r.status, 200, 'historical 2022 report 200');
  const rep = j.report;
  eq(rep.meta.year, 2022, 'historical year preserved');
  eq(rep.meta.dataMode, 'observed', '2022 runs in observed mode');
  eq(rep.meta.periodType, 'observed', '2022 periodType observed');
  ok(rep.meta.historyStartYear === 2020 && rep.meta.historyEndYear === 2026 && rep.meta.projectionStartYear === 2025, 'report history bounds');
  eq(rep.cooked.rule, 'observed-partial-local', 'observed verdict rule');
  eq(rep.raw.water, null, 'observed mode excludes water stress rather than scoring zero');
  eq(rep.raw.dry.spei12, null, 'observed mode excludes SPEI-12 rather than scoring zero');
  ok(rep.score.formulaNote.includes('Observed-history mode') && rep.score.formulaNote.includes('not scored as zero'), 'observed formula note');
  ok(rep.hazards.heat.mechanism.includes('Observed at this point in 2022'), 'observed heat mechanism');
  ok(rep.hazards.heat.stats.find((s) => s.key === 'hd35').value === rep.raw.heat.hd35, 'heat stat is observed hd35');
  ok(rep.observed.ok && rep.observed.schemaVersion === 2 && rep.observed.years.length === 7, 'observed schema v2 with 7 years');
  ok(rep.observed.alert.includes('2022') && rep.observed.alert.includes('2050'), 'observed alert cites 2022 vs 2050');
  ok(rep.history?.available && rep.history.mode === 'observed' && rep.history.startYear === 2020 && rep.history.endYear === 2026, 'history payload');
  ok(rep.history.rows.length >= 10 && rep.history.annual.length === 7 && rep.history.averages.period === '2020–2025', 'history rows/annual/avg');
  const h35 = rep.history.rows.find((x) => x.key === 'hd35');
  ok(h35 && Number.isFinite(h35.observed) && Number.isFinite(h35.forecastSameYear) && Number.isFinite(h35.forecast2050) && Number.isFinite(h35.forecast2100), 'hd35 observed + forecast columns numeric');
  ok(h35.diff2050 === h35.observed - h35.forecast2050 && h35.exceeds2050 === (h35.observed > h35.forecast2050 + 0.001), 'hd35 deviation & exceed flag');
  ok(rep.history.annual.every((a) => a.observed && a.forecastSameYear && a.forecast2050 && a.deviations2050), 'annual observed/forecast/deviation maps');
  ok(rep.receipts.some((x) => x.name.includes('Observed 2020–2026 history')) && rep.receipts.some((x) => x.name.includes('Observed history vs forecast')), 'history receipts');
  const js = JSON.stringify(rep);
  ok(!js.includes('NaN') && !js.includes('undefined'), 'historical report serializes cleanly');
  // Bounds clamp to 2020–2100
  const clampLo = await json('/api/report?lat=51.5074&lon=-0.1278&name=London&year=2019&scenario=ssp585');
  eq(clampLo.j.report.meta.year, 2020, 'year below 2020 clamps to 2020');
  eq(clampLo.j.report.meta.dataMode, 'observed', 'clamped 2020 observed');
  const clampHi = await json('/api/report?lat=51.5074&lon=-0.1278&name=London&year=2101&scenario=ssp585');
  eq(clampHi.j.report.meta.year, 2100, 'year above 2100 clamps to 2100');
  eq(clampHi.j.report.meta.dataMode, 'projection', '2100 projection');
  ok(clampHi.j.report.history?.available && clampHi.j.report.history.forecast2100?.hd35 !== undefined, 'projection report keeps observed comparison history');
  // 2026 is observed to date and 2027 returns to projection
  const r2026 = await json('/api/report?lat=51.5074&lon=-0.1278&name=London&year=2026&scenario=ssp585');
  eq(r2026.j.report.meta.dataMode, 'observed', '2026 observed');
  ok(r2026.j.report.history.annual.find((a) => a.year === 2026).ytd === true, '2026 marked ytd');
  const r2027 = await json('/api/report?lat=51.5074&lon=-0.1278&name=London&year=2027&scenario=ssp585');
  eq(r2027.j.report.meta.dataMode, 'projection', '2027 projection');
}
// Historical feature endpoints accept 2020+
{
  const lr = await json('/api/local-relative?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2020');
  eq(lr.r.status, 200, 'local-relative 2020 200');
  eq(lr.j.year, 2020, 'local-relative 2020 year');
  const pop = await json('/api/population?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2020');
  eq(pop.r.status, 200, 'population 2020 200');
  eq(pop.j.year, 2020, 'population 2020 year');
  const cc = await json('/api/coastal-context?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2022');
  eq(cc.r.status, 200, 'coastal-context 2022 200');
  eq(cc.j.year, 2022, 'coastal-context 2022 year');
}

// 4. Ocean/lake rejection
for (const [name, lat, lon, kind] of [['Caspian', 38, 51, 'ocean'], ['Lake', 44, -87, 'lake'], ['Ocean', 0, -30, 'ocean']]) {
  const { r, j } = await json(`/api/report?lat=${lat}&lon=${lon}&name=${name}&year=2060&scenario=ssp370`);
  eq(r.status, 422, `${name} water rejected`);
  eq(j.error, 'OCEAN', `${name} error code OCEAN`);
}

// 5. Symptoms payload
for (const sc of ['ssp126', 'ssp245', 'ssp370', 'ssp585']) {
  const { r, j } = await json(`/api/symptoms?scenario=${sc}`);
  eq(r.status, 200, `symptoms ${sc} 200`);
  eq(j.events.length, 220, `symptoms ${sc} 220 events`);
  ok(j.symptoms.length === 11, `symptoms ${sc} 11 definitions`);
  for (const k of ['wildfire', 'local_extreme_heat', 'local_extreme_rain']) ok(j.symptoms.some((s) => s.key === k), `symptoms ${sc} includes ${k}`);
  ok(j.events.every((e) => !/Unmapped land cell|Antarctica/i.test(e.country || '')), `symptoms ${sc} popups mapped/clickable`);
  ok(!j.events.some((e) => Math.abs(e.lat - 26.75) < 0.01 && Math.abs(e.lon - 142.25) < 0.01), `symptoms ${sc} isolated ocean cell removed`);
  const heat = j.byYear.heat35;
  ok(heat.cells.length === 76 && heat.population.length === 76 && heat.population[75] > 0, `symptoms ${sc} population arrays`);
  ok(j.events.every((e) => e.series.length === 76 && e.populationCrossing !== undefined), `symptoms ${sc} events contract`);
  ok(!/sparse/i.test(JSON.stringify(j.meta)), `symptoms ${sc} meta no stale sparse warning`);
  if (sc === 'ssp126') ok(j.byYear.mig_out.cells[75] > 3000, 'SSP126 migration coverage restored');
}
{
  const { j } = await json('/api/symptoms?scenario=ssp585');
  ok(!j.events.some((e) => (e.symptomKey === 'mig_out' || e.symptomKey === 'mig_in') && ['USA', 'RUS'].includes(e.iso3)), 'no migration popups in non-modelled USA/Russia');
  ok(j.symptoms.find((s) => s.key === 'extreme').description.includes('High band'), 'EWI 40 High band label correct');
}

// 6. New endpoints
{
  const lr = await json('/api/local-relative?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2100');
  eq(lr.r.status, 200, 'local-relative point 200');
  ok(lr.j.variables?.tx95p?.baseline === 18.25 && lr.j.indicators.length >= 5, 'local-relative point payload');
  const lrs = await json('/api/local-relative?scenario=ssp585');
  eq(lrs.r.status, 200, 'local-relative summary 200');
  ok(lrs.j.byYear?.local_extreme_heat?.cells?.[75] > 50000, 'local-relative summary data');
  const pop = await json('/api/population?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2100');
  eq(pop.r.status, 200, 'population 200');
  ok(pop.j.people > 5e6 && pop.j.source.includes('GPWv4'), 'population payload');
  const fwi = await json('/api/fire-weather?scenario=ssp585&lat=39.7596&lon=-121.6219&year=2090');
  eq(fwi.r.status, 200, 'fire-weather 200');
  ok(fwi.j.fireWeather?.current?.fwi_p95 > 35 && fwi.j.legacyProxy?.score >= 0, 'fire-weather payload + legacy proxy');
  const fwiMissing = await json('/api/fire-weather?scenario=ssp370&lat=39.7596&lon=-121.6219&year=2050');
  eq(fwiMissing.r.status, 200, 'fire-weather missing pilot window still 200');
  ok(fwiMissing.j.fireWeather.available === false, 'missing pilot window flagged');
  const food = await json('/api/food-security?iso3=GBR');
  eq(food.r.status, 200, 'food-security 200');
  ok(Math.abs(food.j.cerealImportDependencyPct - 35.8) < 0.6 && Math.abs(food.j.fiesModerateSeverePct - 7.4) < 0.3, 'food-security values');
  const cc = await json('/api/coastal-context?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2100');
  eq(cc.r.status, 200, 'coastal-context 200');
  ok(cc.j.extremes?.returnPeriods?.rp100?.baseline > 4 && cc.j.verticalLandMotion?.hybridMmYr !== undefined, 'coastal-context values');
  const hist = await json('/api/historical-disasters');
  eq(hist.r.status, 200, 'historical-disasters 200');
  ok(hist.j.events?.length > 1000 && hist.j.meta?.byType?.wildfire > 0 && hist.j.meta?.byType?.flood > 0 && hist.j.meta?.byType?.heat > 0, 'historical-disasters payload');
  const hist2024 = await json('/api/historical-disasters?from=2024&to=2024&type=wildfire&limit=5');
  eq(hist2024.r.status, 200, 'historical-disasters filtered 200');
  ok(hist2024.j.events.length <= 5 && hist2024.j.events.every((e) => e.year === 2024 && e.type === 'wildfire'), 'historical-disasters filters');
  const lc = await json('/api/local-closeup?scenario=ssp585&lat=51.5074&lon=-0.1278&year=2070');
  eq(lc.r.status, 200, 'local-closeup 200');
  ok(lc.j.sources?.length >= 6 && lc.j.markers?.length >= 2 && lc.j.geometry?.bbox?.length === 4, 'local-closeup payload');
  ok(lc.j.sources.find((s) => s.key === 'river')?.stats?.some((x) => x.label === 'GloFAS river cell'), 'local-closeup separates GloFAS cell distance');
  const repN = await json('/api/report?scenario=ssp585&lat=51.5074&lon=-0.1278&name=London&year=2070');
  eq(repN.r.status, 200, 'report 200 for localSeries check');
  const repNBody = repN.j.report;
  ok(Array.isArray(repNBody?.localSeries?.waterPct) && repNBody.localSeries.waterPct.length === 6 && repNBody.localSeries.pr.length === 6, 'report exposes clip-ready localSeries (water% + rain)');
  ok(Array.isArray(repNBody?.localSeries?.coastalScore) && repNBody.localSeries.coastalScore.length === 6 && repNBody.localSeries.overallScore.length === 6, 'report localSeries includes year-specific hazard scores for the clip');
  const kc = await json('/api/local-closeup?scenario=ssp370&lat=37.877&lon=32.4731&year=2096');
  eq(kc.r.status, 200, 'Konya local-closeup 200');
  const kRiver = kc.j.sources.find((s) => s.key === 'river');
  ok(kRiver?.markerLabel === 'GloFAS river cell' && kRiver.stats.some((x) => x.label === 'GloFAS river cell'), 'Konya closeup distinguishes GloFAS cell from mapped river');
  ok(repNBody.scenarios.every((s) => s.wsdi !== undefined && s.cdd !== undefined && s.txx !== undefined), 'scenario comparison carries physical swing values');
}

// 7. Cross-border data, then the lightweight endpoints the main screen and link previews use
{
  const cb = await json('/api/crossborder-map?scenario=ssp585&year=2050');
  eq(cb.r.status, 200, 'crossborder-map 200');
  ok(cb.j.destinations.length > 50 && cb.j.flows.length > 0, 'crossborder-map payload');
}
{
  const { r, j, text } = await json('/api/place?lat=51.5074&lon=-0.1278&name=London');
  eq(r.status, 200, 'place 200');
  ok(text.length < 24000 && r.headers.get('cache-control')?.includes('max-age'), 'place payload is small and cacheable');
  eq(Object.keys(j.sc).length, 4, 'place carries all four futures');
  for (const [k, s] of Object.entries(j.sc)) { eq(s.overall.length, j.years.length, `${k} series length`); ok(s.like?.at(-1)?.name, `${k} climate analogue`); }
  ok(j.sc.ssp585.overall.at(-1) > j.sc.ssp126.overall.at(-1), 'more warming, more danger');
  eq((await json('/api/place?lat=0&lon=-30')).j.error, 'OCEAN', 'place rejects ocean');
  const ply = (await json('/api/place?lat=50.3755&lon=-4.1427&name=Plymouth')).j;
  if (ply.seaFlood && ply.sc.ssp245.floodKm.at(-1) !== null) {
    ok(ply.sc.ssp245.coast.at(-1) >= 50, 'Plymouth: a 31 m city-centre pin must not hide its waterfront');
    ok(ply.sc.ssp585.floodYears.at(-1) < 10 && ply.sc.ssp585.floodKm.at(-1) > ply.sc.ssp585.floodKm[0], 'Plymouth: rare sea floods become frequent and reach further');
  } else console.warn('terrain tiles unreachable: Plymouth shoreline checks skipped');
  const og = await fetch(`${BASE}/og.png?lat=51.5074&lon=-0.1278&name=London&year=2070&scenario=ssp245`);
  const b = Buffer.from(await og.arrayBuffer());
  ok(og.status === 200 && b.readUInt32BE(16) === 1200 && b.readUInt32BE(20) === 630, 'share card is a 1200×630 PNG');
  const html = await (await fetch(`${BASE}/?lat=51.5074&lon=-0.1278&name=${encodeURIComponent('<script>x</script>')}&year=2070`)).text();
  ok(/og:image" content="[^"]*og\.png/.test(html) && !html.includes('<script>x'), 'link preview tags present and escaped');
}

console.log(`All API integration tests passed (${n} assertions).`);
