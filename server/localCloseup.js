/**
 * Local close-up "where danger comes from" context.
 *
 * For any selected place, combines the place report with local spatial context:
 *  - nearest mapped river (Natural Earth 1:10m centerlines) + GloFAS river cell + WRI basin flood risk
 *  - nearest coast (1:10m coastline) + AR6 regional SLR + Kirezci extreme sea level + Oelsmann VLM
 *  - wildfire-weather proxy + experimental NEX-GDDP-FWI pilot + nearby observed wildfires
 *  - local-relative heat/rain + drought + water stress
 *  - observed 2020–2026 climate disasters within ~150 km
 * and returns local geometry (clipped coast/river lines + connector lines) for the close-up map.
 *
 * Everything is derived from public/open datasets and works for every point; nothing is place-hardcoded.
 * Caveats are attached: Natural Earth rivers are major rivers only; GloFAS is historical context;
 * wildfire proxy is not ignition/fuel/wind; Kirezci points are offshore modelled water levels; etc.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineKm, normalizeLon, nearestCoastlinePoint } from './geo.js';
import { nearbyHistoricalDisasters } from './historicalDisasters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');

function readLineFeatures(file, propertyKeys) {
  try {
    const gj = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
    const out = [];
    for (const f of gj.features || []) {
      const g = f.geometry;
      if (!g) continue;
      const lines = [];
      const pushCoords = (coords) => {
        if (!Array.isArray(coords) || !coords.length) return;
        if (typeof coords[0][0] === 'number') lines.push(coords);
        else for (const c of coords) pushCoords(c);
      };
      if (g.type === 'LineString') lines.push(g.coordinates);
      else if (g.type === 'MultiLineString') for (const c of g.coordinates) lines.push(c);
      else continue;
      const pts = [];
      let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (const line of lines) {
        for (const c of line) {
          const lon = Number(c[0]), lat = Number(c[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          pts.push([lon, lat]);
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
      if (!pts.length) continue;
      const props = {};
      for (const k of propertyKeys) if (f.properties?.[k] !== undefined && f.properties?.[k] !== null) props[k] = f.properties[k];
      out.push({ lines, pts, bbox: [minLon, minLat, maxLon, maxLat], props, name: props.name || props.name_en || null });
    }
    return out;
  } catch {
    return [];
  }
}

let RIVERS = null;
let COAST = null;
function ensureGeo() {
  if (RIVERS === null) RIVERS = readLineFeatures('local_rivers.geojson', ['name', 'name_en', 'scalerank', 'featurecla']);
  if (COAST === null) COAST = readLineFeatures('local_coastline.geojson', ['featurecla']);
}
function validCoords(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

/** Nearest point on a collection of line features (vertex-based; simplified Natural Earth geometry). */
function nearestLine(features, lat, lon, maxKm = 400) {
  ensureGeo();
  let best = null;
  for (const f of features) {
    const [minLon, minLat, maxLon, maxLat] = f.bbox;
    // quick bbox reject (rough degrees; generous)
    const dLon = Math.abs(normalizeLon(lon) - (minLon + maxLon) / 2) - (maxLon - minLon) / 2;
    const dLat = Math.abs(lat - (minLat + maxLat) / 2) - (maxLat - minLat) / 2;
    if (Math.max(0, dLat) * 111 > maxKm || Math.max(0, dLon) * 111 > maxKm * 1.5) continue;
    for (const p of f.pts) {
      const d = haversineKm(lat, lon, p[1], p[0]);
      if (!best || d < best.distanceKm) best = { distanceKm: d, lat: p[1], lon: p[0], feature: f };
    }
  }
  return best;
}

function clipSegments(features, bbox, limitFeatures = 16, maxPoints = 1800) {
  const [w, s, e, n] = bbox;
  const pieces = [];
  let pointBudget = maxPoints;
  for (const f of features) {
    const [minLon, minLat, maxLon, maxLat] = f.bbox;
    if (maxLon < w || minLon > e || maxLat < s || minLat > n) continue;
    if (pointBudget <= 0 || pieces.length >= limitFeatures) break;
    const coords = [];
    for (const line of f.lines) {
      let cur = [];
      for (const c of line) {
        const lon = c[0], lat = c[1];
        const inside = lon >= w && lon <= e && lat >= s && lat <= n;
        if (inside) {
          cur.push([Math.round(lon * 10000) / 10000, Math.round(lat * 10000) / 10000]);
          if (cur.length >= 2 && cur.length % 120 === 0) {
            pieces.push({ name: f.name || null, coords: cur });
            pointBudget -= cur.length;
            cur = [];
            if (pointBudget <= 0) break;
          }
        } else if (cur.length >= 2) {
          coords.push(cur);
          pointBudget -= cur.length;
          cur = [];
          if (pointBudget <= 0) break;
        } else cur = [];
      }
      if (cur.length >= 2) {
        coords.push(cur);
        pointBudget -= cur.length;
      }
      if (pointBudget <= 0) break;
    }
    for (const c of coords) pieces.push({ name: f.name || null, coords: c });
  }
  return pieces;
}

const geoCache = new Map();
function localGeoContext(lat, lon) {
  ensureGeo();
  const la = Number(lat), lo = normalizeLon(Number(lon));
  const key = `${la.toFixed(3)},${lo.toFixed(3)}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const river = nearestLine(RIVERS, la, lo, 350);
  const coast = nearestCoastlinePoint(la, lo);
  const dLat = 0.55;
  const dLon = Math.min(1.2, dLat / Math.max(0.35, Math.cos((la * Math.PI) / 180)));
  const bbox = [Math.max(-180, lo - dLon), Math.max(-90, la - dLat), Math.min(180, lo + dLon), Math.min(90, la + dLat)];
  const localRivers = clipSegments(RIVERS, bbox, 10, 750);
  const localCoast = clipSegments(COAST, bbox, 10, 900);
  const nearbyHistorical = nearbyHistoricalDisasters(la, lo, { maxKm: 150, limit: 18 });
  const nearbyWildfires = nearbyHistoricalDisasters(la, lo, { maxKm: 100, limit: 10, types: ['wildfire'] });
  const out = { river, coast, bbox, localRivers, localCoast, nearbyHistorical, nearbyWildfires };
  if (geoCache.size > 250) geoCache.delete(geoCache.keys().next().value);
  geoCache.set(key, out);
  return out;
}

function fmt(v, d = 1) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toFixed(d);
}
function fmtInt(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Math.round(Number(v)).toLocaleString('en-US');
}
function hazardLevelText(score) {
  if (score === null || score === undefined) return 'No data';
  const s = Math.round(Number(score));
  if (s < 20) return 'Low';
  if (s < 38) return 'Moderate';
  if (s < 58) return 'High';
  if (s < 78) return 'Severe';
  return 'Extreme';
}

function wriRfrSeverity(label) {
  if (!label) return null;
  const s = String(label).toLowerCase();
  if (s.includes('very high') || s.includes('extremely')) return 85;
  if (s.includes('low - medium') || s.includes('low-medium') || s.includes('medium - low')) return 32;
  if (s.includes('medium - high') || s.includes('medium-high') || s.includes('high - medium')) return 58;
  if (s.includes('high')) return 68;
  if (s.includes('medium')) return 48;
  if (s.includes('low')) return 20;
  return null;
}

/**
 * Build local close-up context for a synthesized report.
 * Called from synthesizeReport() using already-fetched data (no extra network calls).
 */
export function buildLocalCloseup({ bundle, p, meta, hazards, extreme, localRelative, coastalContext }) {
  const geo = bundle.geo;
  const lat = Number(geo.lat), lon = normalizeLon(Number(geo.lon));
  if (!validCoords(lat, lon)) return null;
  const ctx = localGeoContext(lat, lon);
  const year = meta.year;
  const scenario = meta.scenario;
  const sources = [];

  // ---- River / flood ----
  const riverInfo = bundle.river?.ok ? bundle.river : null;
  const wri = bundle.aqueduct?.baseline || null;
  const rfrLabel = wri?.rfrLabel || null;
  const nearestRiverDist = ctx.river ? Math.round(ctx.river.distanceKm * 10) / 10 : null;
  const nearestRiverPresent = nearestRiverDist !== null && nearestRiverDist <= 120;
  const glofasMarker = riverInfo?.snapped && validCoords(riverInfo.snapped.lat, riverInfo.snapped.lon)
    ? { lat: riverInfo.snapped.lat, lon: normalizeLon(riverInfo.snapped.lon), distanceKm: riverInfo.distanceKm }
    : null;
  const riverMarker = glofasMarker || (nearestRiverPresent ? { lat: ctx.river.lat, lon: ctx.river.lon, distanceKm: nearestRiverDist } : null);
  const wetHazard = hazards.wet;
  const r95p = localRelative?.variables?.r95p || null;
  const r95Ratio = r95p && r95p.baseline > 0 ? r95p.value / r95p.baseline : null;
  const rx5 = p.wet?.raw;
  const rx5Pct = rx5 && rx5.baseRx5 > 0 ? ((rx5.rx5day - rx5.baseRx5) / rx5.baseRx5) * 100 : null;
  const riverSeverity = Math.max(Number(wetHazard?.score) || 0, wriRfrSeverity(rfrLabel) ?? 0);
  sources.push({
    key: 'river',
    title: 'River & flood',
    present: nearestRiverPresent || Boolean(riverInfo?.ok),
    active: riverSeverity >= 22 || (rfrLabel && !/low|no risk/i.test(rfrLabel)),
    severity: Math.round(riverSeverity),
    level: hazardLevelText(riverSeverity),
    summary: riverInfo?.ok
      ? `Nearest GloFAS river cell ${fmt(riverInfo.distanceKm, 0)} km away: recorded peak ${fmtInt(riverInfo.recordMax)} m³/s in ${riverInfo.recordYear}; estimated 10-year flood ${riverInfo.est10yr === null ? 'n/a' : fmtInt(riverInfo.est10yr) + ' m³/s'}.`
      : nearestRiverPresent
      ? `Nearest mapped river centerline (Natural Earth) is ${fmt(nearestRiverDist, 0)} km away${ctx.river.name ? ` (${ctx.river.name})` : ''}.`
      : 'No mapped major river within 120 km; local flash flooding from heavy rain still depends on drainage and small channels.',
    marker: riverMarker,
    markerLabel: riverMarker
      ? (ctx.river?.name ? `${ctx.river.name} river` : (glofasMarker ? 'GloFAS river cell' : 'Nearest mapped river'))
      : null,
    stats: [
      { label: 'Nearest mapped river', value: nearestRiverDist === null ? '—' : `${fmt(nearestRiverDist, 0)} km`, note: ctx.river?.name || 'Natural Earth 1:10m major rivers' },
      ...(glofasMarker ? [{ label: 'GloFAS river cell', value: riverInfo.distanceKm < 1 ? '<1 km' : `${fmt(riverInfo.distanceKm, 1)} km`, note: 'nearest ~5 km GloFAS river grid cell' }] : []),
      { label: 'GloFAS annual peak', value: riverInfo?.ok ? `${fmtInt(riverInfo.recordMax)} m³/s` : 'n/a', note: riverInfo?.ok ? `${riverInfo.recordYear}; record ${riverInfo.recordStart}–${riverInfo.recordEnd}` : 'river lookup unavailable / no complete record' },
      { label: 'GloFAS 10-yr estimate', value: riverInfo?.ok && riverInfo.est10yr !== null ? `${fmtInt(riverInfo.est10yr)} m³/s` : 'n/a', note: riverInfo?.ok ? (riverInfo.smallRiver ? 'small flow at cell — not necessarily the main river' : 'indicative Gumbel fit, not an official warning') : '' },
      { label: 'WRI riverine flood risk', value: rfrLabel || 'n/a', note: 'HydroBASINS sub-basin screening' },
      { label: 'Heaviest 5-day rain change', value: rx5 ? `${rx5.rx5day.toFixed(0)} mm${rx5Pct === null ? '' : ` (${rx5Pct >= 0 ? '+' : ''}${fmt(rx5Pct, 0)}%)`}` : '—', note: `by ${year} vs 1995–2014` },
      { label: 'Local extreme-rain trend', value: r95p && r95Ratio !== null ? `${r95p.value.toFixed(0)} mm (${r95Ratio.toFixed(2)}× baseline)` : 'n/a', note: r95p?.label || 'r95p above local p95 wet-day threshold' },
    ],
    detail: `Flood danger comes from both the mapped river network and rainfall extremes. ${ctx.localRivers.length ? 'Local river geometry is highlighted on the close-up map.' : 'Zoom in on the basemap for smaller streams.'} ${riverInfo?.ok ? 'GloFAS is a historical reanalysis (1997–2025), not a future river forecast.' : 'The river record was unavailable at this location; use WRI basin risk and rainfall extremes.'}`,
    caveat: 'Natural Earth 1:10m rivers show major river centerlines only (small streams are not drawn); GloFAS is historical context at the nearest ~5 km river cell; WRI Aqueduct riverine flood risk is basin-level screening. No projected flood-inundation depth or protection standard is modelled.',
    sources: [
      { label: 'GloFAS v4 via Open-Meteo Flood API', url: 'https://open-meteo.com/en/docs/flood-api' },
      { label: 'WRI Aqueduct 4.0', url: 'https://www.wri.org/aqueduct' },
      { label: 'Natural Earth rivers (public domain)', url: 'https://www.naturalearthdata.com/' },
    ],
  });

  // ---- Wildfire / forest ----
  const fw = extreme?.fireWeather || null;
  const proxy = fw?.legacyProxy || null;
  const proxyScore = proxy?.score ?? null;
  const nearbyFires = ctx.nearbyWildfires || [];
  const fwiAvail = Boolean(fw?.available);
  const fireActive = (proxyScore !== null && proxyScore >= 40) || nearbyFires.length > 0;
  const proxySeverity = proxyScore === null ? 0 : proxyScore;
  const latestFire = nearbyFires[0] || null;
  sources.push({
    key: 'wildfire',
    title: 'Wildfire & forest',
    present: proxyScore !== null || fwiAvail || nearbyFires.length > 0,
    active: fireActive,
    severity: Math.round(proxySeverity),
    level: hazardLevelText(proxySeverity),
    summary: proxyScore !== null
      ? `Wildfire-weather proxy ${Math.round(proxyScore)}/100 (${hazardLevelText(proxyScore)}) by ${year}${proxyScore >= 40 ? ' — above the 40/100 screening threshold' : ''}${nearbyFires.length ? `; ${nearbyFires.length} observed wildfire${nearbyFires.length === 1 ? '' : 's'} within 100 km in 2020–2026.` : '.'}`
      : 'Wildfire-weather proxy unavailable at this cell.',
    marker: latestFire ? { lat: latestFire.lat, lon: latestFire.lon, distanceKm: latestFire.distanceKm } : null,
    markerLabel: latestFire ? `Observed wildfire: ${latestFire.title}` : null,
    stats: [
      { label: 'Wildfire-weather proxy', value: proxyScore === null ? '—' : `${Math.round(proxyScore)}/100`, note: proxyScore === null ? '' : `heat ${Math.round(proxy.hot)} · aridity ${Math.round(proxy.arid)} · dry spell ${Math.round(proxy.spell)} · low rain ${Math.round(proxy.lowRain)}` },
      { label: 'NEX-GDDP-FWI pilot (experimental)', value: fwiAvail ? `${fmt(fw.current?.fwi_p95, 1)} P95` : 'not covered / not in pilot window', note: fwiAvail ? `${fw.window || ''} · baseline ${fmt(fw.baseline?.fwi_p95, 1)} · days >30 = ${fmt(fw.current?.fwi_n30, 0)}` : 'pilot windows: baseline, SSP2-4.5 2050, SSP5-8.5 2090; 60°S–90°N' },
      { label: 'Observed wildfires nearby', value: nearbyFires.length ? `${nearbyFires.length} within 100 km` : 'none in open 2020–2026 set', note: latestFire ? `${latestFire.startDate || latestFire.year || ''} · ${latestFire.title}` : 'EFFIS/NIFC/EONET/GDACS coverage varies' },
      { label: 'Local heat signal', value: localRelative?.variables?.tx95p?.value !== undefined ? `${fmt(localRelative.variables.tx95p.value, 1)} d/yr above local p95` : '—', note: localRelative?.variables?.tx95p?.baseline !== undefined ? `baseline ${fmt(localRelative.variables.tx95p.baseline, 1)} d/yr` : '' },
    ],
    detail: 'Forest/woodland landcover from OpenStreetMap/OpenFreeMap vector tiles is highlighted in this close-up where mapped, alongside the projected wildfire-weather risk and nearby observed fires. ' + (fwiAvail ? 'The NEX-GDDP-FWI pilot is experimental and provisional; it is shown for context only and is not used in public scores.' : 'The NEX-GDDP-FWI pilot is not available for this scenario/year window.'),
    caveat: 'Wildfire-weather proxy combines heat, SPEI-12 aridity, dry spells and low rainfall; it has no wind, ignition, fuel-type, land-management or burned-area physics. NEX-GDDP-FWI is provisional/unreviewed, has stale portal checksums, severe boreal suppression and no data south of 60°S. Observed fire records are selected/open-source events, not a full fire inventory.',
    sources: [
      { label: 'CCKP CMIP6 indicators', url: 'https://climateknowledgeportal.worldbank.org/' },
      { label: 'NASA NEX-GDDP-FWI pilot', url: 'https://data.nas.nasa.gov/gddpimpact/FWI/' },
      { label: 'EFFIS/JRC burnt areas', url: 'https://effis.jrc.ec.europa.eu/' },
      { label: 'NIFC fire perimeters', url: 'https://www.nifc.gov/fire-information/statistics/wildfires' },
      { label: 'NASA EONET', url: 'https://eonet.gsfc.nasa.gov/' },
    ],
  });

  // ---- Coast / sea level ----
  const coastExt = coastalContext?.extremes || null;
  const vlm = coastalContext?.verticalLandMotion || null;
  const coastDist = geo.coastDistKm;
  const coastPoint = ctx.coast ? { lat: ctx.coast.lat, lon: ctx.coast.lon, distanceKm: ctx.coast.distanceKm } : null;
  const coastPresent = (coastDist !== null && coastDist !== undefined && coastDist <= 150) || Boolean(coastExt);
  const slrTarget = p.slr?.target || null;
  const slr2050 = p.slr?.slr2050?.median ?? null;
  const slr2100 = p.slr?.slr2100?.median ?? null;
  const slr2150 = p.slr?.slr2150?.median ?? null;
  const slr2100P95 = p.slr?.slr2100?.p95 ?? null;
  const slr2100P99 = p.slr?.slr2100?.p99 ?? null;
  const slr2150P95 = p.slr?.slr2150?.p95 ?? null;
  const rp100 = coastExt?.returnPeriods?.rp100 || null;
  const coastSeverity = p.coastal?.applicable ? (p.coastal?.score ?? 0) : (coastPresent ? Math.min(45, Math.max(0, (coastDist ?? 150) <= 50 && (geo.elevationM ?? 100) <= 20 ? 35 : 18)) : 0);
  sources.push({
    key: 'coast',
    title: 'Coast & sea level',
    present: coastPresent,
    active: Boolean(p.coastal?.applicable) || (coastDist !== null && coastDist !== undefined && coastDist <= 50 && rp100?.future !== null && rp100?.future !== undefined && rp100?.baseline !== undefined && rp100.future - rp100.baseline >= 0.4),
    severity: Math.round(coastSeverity || 0),
    level: hazardLevelText(coastSeverity || 0),
    summary: coastPresent
      ? `${fmt(coastDist, 1)} km from the nearest coast, elevation ${geo.elevationM === null || geo.elevationM === undefined ? 'n/a' : fmtInt(geo.elevationM) + ' m'}. ${slrTarget?.regional ? 'Regional AR6' : 'Global-mean'} sea level rises to +${fmt(slr2100, 2)} m by 2100 (17–83% ${fmt(slrTarget?.low, 2)}–${fmt(slrTarget?.high, 2)} m; high-end p95 +${fmt(slr2100P95, 2)} m${slr2100P99 !== null ? `, p99 +${fmt(slr2100P99, 2)} m` : ''}; +${fmt(slr2150, 2)} m by 2150)${rp100?.future !== null && rp100?.future !== undefined ? `; nearest modelled 1-in-100-year coastal water level ${fmt(rp100.baseline, 2)} → ${fmt(rp100.future, 2)} m (${rp100.horizon}, ${rp100.scenarioMapping})` : ''}.`
      : 'This point is far inland (no coast within 150 km); sea-level rise does not directly flood it, though imported goods and coastal supply chains can be affected.',
    marker: coastPresent && coastPoint ? coastPoint : (coastExt?.nearestPoint ? { lat: coastExt.nearestPoint.lat, lon: coastExt.nearestPoint.lon, distanceKm: coastExt.nearestPoint.distanceKm } : null),
    markerLabel: coastPoint ? `Nearest coast ~${fmt(coastPoint.distanceKm, 0)} km` : (coastExt?.nearestPoint ? 'Nearest coastal extreme-sea-level point' : null),
    stats: [
      { label: 'Coast distance', value: coastDist === null || coastDist === undefined ? '—' : `${fmt(coastDist, 1)} km`, note: 'geodesic 1:10m coastline' },
      { label: 'Elevation', value: geo.elevationM === null || geo.elevationM === undefined ? '—' : `${fmtInt(geo.elevationM)} m`, note: 'Copernicus DEM ~90 m' },
      { label: 'Sea level by 2050', value: slr2050 === null ? '—' : `+${fmt(slr2050, 2)} m`, note: slrTarget?.regional ? 'AR6 regional, 1995–2014' : 'AR6 global-mean fallback' },
      { label: 'Sea level by 2100', value: slr2100 === null ? '—' : `+${fmt(slr2100, 2)} m`, note: slrTarget?.regional ? `AR6 regional ${fmt(slrTarget.low, 2)}–${fmt(slrTarget.high, 2)} m (17–83%); high-end p95 +${fmt(slr2100P95, 2)} m${slr2100P99 !== null ? `, p99 +${fmt(slr2100P99, 2)} m` : ''}; includes background VLM` : `AR6 global-mean fallback; p95 +${fmt(slr2100P95, 2)} m` },
      { label: 'Sea level by 2150', value: slr2150 === null ? '—' : `+${fmt(slr2150, 2)} m`, note: `commitment horizon; p95 +${fmt(slr2150P95, 2)} m (low-confidence ice-sheet tail can approach 5 m by 2150 under SSP5-8.5)` },
      { label: '1-in-100-yr coastal water level', value: rp100 ? `${fmt(rp100.baseline, 2)} → ${rp100.future === null || rp100.future === undefined ? '—' : fmt(rp100.future, 2)} m` : 'n/a', note: coastExt ? `Kirezci/GTSR-ERA5 nearest point ${coastExt.nearestPoint.distanceKm} km; model MSL datum, no defences` : 'no coastal output point within range' },
      { label: 'Vertical land motion (segment)', value: vlm?.hybridMmYr === null || vlm?.hybridMmYr === undefined ? 'n/a' : `${fmt(vlm.hybridMmYr, 2)} ± ${fmt(vlm.uncertaintyMmYr, 2)} mm/yr (${vlm.sign})`, note: vlm?.nearestSegment ? `${vlm.nearestSegment.distanceKm} km away; not added to AR6 (already includes background VLM)` : 'no nearby segment' },
    ],
    detail: coastPresent
      ? `The close-up map highlights the nearest coastline and its direction from the place pin. ${p.coastal?.applicable ? 'The point is in the low-lying coastal band (≤50 km from coast and ≤50 m elevation), so the coastal hazard pillar applies.' : 'The point is outside the low-lying coastal scoring band (≤50 km and ≤50 m), so coastal exposure is context only.'}`
      : 'No direct local coastal exposure; the nearest coast is shown only if it enters the local map window.',
    caveat: 'Regional AR6 grid is 1° (~111 km) and includes background VLM but excludes local subsidence, storm surge, erosion and defences. p95/p99 are high-end quantiles of the AR6 distribution; low-confidence ice-sheet outcomes can exceed them (approaching 2 m by 2100 and 5 m by 2150 under SSP5-8.5). Kirezci extreme sea levels are offshore modelled water levels relative to model MSL, not local flood depths/chart datum; RCP scenarios approximate SSPs and no SSP3-7.0 source exists. VLM is segment-scale context only.',
    sources: [
      { label: 'IPCC AR6 regional sea level (Zenodo)', url: 'https://doi.org/10.5281/zenodo.6382554' },
      { label: 'Kirezci extreme sea levels', url: 'https://doi.org/10.26188/25874179.v1' },
      { label: 'Oelsmann et al. VLM', url: 'https://doi.org/10.5281/zenodo.19830370' },
      { label: 'Natural Earth coastline (public domain)', url: 'https://www.naturalearthdata.com/' },
    ],
  });

  // ---- Heat / drying / water cards (no extra map marker; place pin carries them) ----
  const tx = localRelative?.variables?.tx95p || null;
  const heatSeverity = Math.round(Number(hazards.heat?.score) || 0);
  const localHeatInd = (localRelative?.indicators || []).find((x) => x.key === 'local_extreme_heat');
  sources.push({
    key: 'heat',
    title: 'Heat',
    present: true,
    active: heatSeverity >= 40 || (tx?.value !== undefined && tx.value >= 60) || Boolean(localHeatInd?.crossedYear && localHeatInd.crossedYear <= year),
    severity: heatSeverity,
    level: hazardLevelText(heatSeverity),
    summary: `Local physical heat score ${fmt(hazards.heat?.score, 0)}/100 (${hazards.heat?.level || 'n/a'}); ${fmt(p.heat?.raw?.hd35, 1)} days ≥35°C and ${fmt(p.heat?.raw?.hd40, 1)} days ≥40°C by ${year}; local extreme-heat days (above 1995–2014 p95) ${fmt(tx?.value, 1)} vs ${fmt(tx?.baseline, 1)} baseline.`,
    marker: null,
    stats: [
      { label: 'Days ≥35°C / ≥40°C', value: `${fmt(p.heat?.raw?.hd35, 1)} / ${fmt(p.heat?.raw?.hd40, 1)} d`, note: `by ${year} vs baseline ${fmt(p.heat?.raw?.baseHd35, 1)} / ${fmt(p.heat?.raw?.baseHd40, 1)} d` },
      { label: 'Local percentile heat days', value: tx ? `${fmt(tx.value, 1)} d/yr` : '—', note: tx ? `above local 1995–2014 p95 Tmax (baseline ${fmt(tx.baseline, 1)} d)` : '' },
      { label: 'Warm-spell days (WSDI)', value: localRelative?.variables?.wsdi ? `${fmt(localRelative.variables.wsdi.value, 1)} d/yr` : '—', note: localRelative?.variables?.wsdi ? `baseline ${fmt(localRelative.variables.wsdi.baseline, 1)} d` : '' },
    ],
    detail: hazards.heat?.mechanism || 'Heat is rising with average temperature; local extremes can be far above the median.',
    caveat: 'Absolute heat thresholds (35/40°C) can miss temperate heat impacts; local-relative tx95p/WSDI are change indicators, not damage forecasts. Core medians are bilinearly sampled from the native 0.25° (~25 km) grid, which still smooths urban heat islands and terrain; map/symptom rasters remain 0.5°.',
    sources: [{ label: 'CCKP / NEX-GDDP-CMIP6', url: 'https://climateknowledgeportal.worldbank.org/' }, { label: 'Local-relative indicators', url: 'https://climateknowledgeportal.worldbank.org/' }],
  });
  sources.push({
    key: 'drought',
    title: 'Drying & drought',
    present: true,
    active: (hazards.dry?.score ?? 0) >= 35,
    severity: Math.round(Number(hazards.dry?.score) || 0),
    level: hazards.dry?.level || hazardLevelText(hazards.dry?.score),
    summary: `SPEI-12 ${fmt(p.dry?.raw?.spei12, 2)} by ${year} (baseline ${fmt(p.dry?.raw?.baseSpei, 2)}); longest dry spell ${fmt(p.dry?.raw?.cdd, 0)} days; annual rainfall ${fmt(p.dry?.raw?.pr, 0)} mm.`,
    marker: null,
    stats: [
      { label: 'SPEI-12', value: fmt(p.dry?.raw?.spei12, 2), note: `more negative = drier; baseline ${fmt(p.dry?.raw?.baseSpei, 2)}` },
      { label: 'Longest dry spell', value: `${fmt(p.dry?.raw?.cdd, 0)} d`, note: `baseline ${fmt(p.dry?.raw?.baseCdd, 0)} d` },
      { label: 'Annual rainfall', value: `${fmt(p.dry?.raw?.pr, 0)} mm`, note: `baseline ${fmt(p.dry?.raw?.basePr, 0)} mm` },
    ],
    detail: hazards.dry?.mechanism || 'Drying combines rainfall deficits, higher evaporative demand and dry spells.',
    caveat: 'SPEI is a standardized drought index sampled from the native 0.25° grid (map rasters remain 0.5°); local soil moisture, irrigation and groundwater are not resolved. Missing SPEI at some small-island/ocean cells is excluded rather than scored as zero.',
    sources: [{ label: 'CCKP / NEX-GDDP-CMIP6', url: 'https://climateknowledgeportal.worldbank.org/' }],
  });
  sources.push({
    key: 'water',
    title: 'Water stress',
    present: hazards.water?.score !== null && hazards.water?.score !== undefined,
    active: (hazards.water?.score ?? 0) >= 40,
    severity: Math.round(Number(hazards.water?.score) || 0),
    level: hazards.water?.level || hazardLevelText(hazards.water?.score),
    summary: p.water?.ratio !== null && p.water?.ratio !== undefined
      ? `WRI Aqueduct basin withdrawals reach ${fmt(p.water.ratio * 100, 0)}% of renewable supply by ${year} (${p.water.label || 'n/a'}); baseline ${p.water.baselineRatio !== null && p.water.baselineRatio !== undefined ? fmt(p.water.baselineRatio * 100, 0) + '%' : 'n/a'} (context only).`
      : 'WRI Aqueduct basin data unavailable (no basin polygon or lookup failure); water stress is excluded, not scored as zero.',
    marker: null,
    stats: [
      { label: 'Withdrawals / renewable supply', value: p.water?.ratio !== null && p.water?.ratio !== undefined ? `${fmt(p.water.ratio * 100, 0)}%` : '—', note: `${p.water?.label || 'n/a'} (${p.water?.wriScenario || 'n/a'} pathway map)` },
      { label: 'Basin coastal flood risk', value: wri?.cfrLabel || 'n/a', note: 'WRI Aqueduct 4.0 sub-basin' },
      { label: 'Basin', value: bundle.aqueduct?.pfafId ? `HYBAS ${bundle.aqueduct.pfafId}` : '—', note: bundle.aqueduct?.areaKm2 ? `${fmtInt(bundle.aqueduct.areaKm2)} km²` : '' },
    ],
    detail: hazards.water?.mechanism || 'Water stress compares withdrawals with renewable supply.',
    caveat: 'WRI Aqueduct is basin-level (HydroBASINS level-6) and maps optimistic/BAU/pessimistic pathways onto SSPs approximately; 2080 is held to 2100. It is not a local water-supply forecast.',
    sources: [{ label: 'WRI Aqueduct 4.0', url: 'https://www.wri.org/aqueduct' }],
  });

  // ---- Local geometry & connectors for the close-up map ----
  const markers = sources.filter((s) => s.marker).map((s) => ({
    key: s.key, lat: s.marker.lat, lon: s.marker.lon, label: s.markerLabel || s.title, severity: s.severity, level: s.level, distanceKm: s.marker.distanceKm,
  }));
  const connections = [];
  for (const m of markers) {
    if (m.key === 'river' || m.key === 'coast') {
      if (haversineKm(lat, lon, m.lat, m.lon) <= 150) {
        connections.push({ key: m.key, coords: [[Math.round(lon * 10000) / 10000, Math.round(lat * 10000) / 10000], [Math.round(m.lon * 10000) / 10000, Math.round(m.lat * 10000) / 10000]] });
      }
    }
  }
  return {
    version: 1,
    center: { lat, lon },
    place: meta.place,
    year,
    scenario,
    bbox: ctx.bbox,
    sources,
    markers,
    geometry: {
      rivers: ctx.localRivers,
      coastlines: ctx.localCoast,
      connections,
      bbox: ctx.bbox,
    },
    historicalNearby: ctx.nearbyHistorical,
    historicalNearbyWildfires: ctx.nearbyWildfires,
    note: 'Local close-up uses open global data (Natural Earth coastline/rivers, CCKP CMIP6, AR6 regional SLR, Kirezci/Oelsmann coastal context, WRI Aqueduct, GloFAS, EFFIS/NIFC/EONET/GDACS observed disasters). It shows where local hazard sources lie; it is a screening view, not a property-level risk assessment.',
    attribution: [
      { name: 'Natural Earth 1:10m coastline & rivers', url: 'https://www.naturalearthdata.com/', licence: 'Public domain' },
      { name: 'OpenStreetMap / OpenFreeMap landcover & waterways (basemap layers)', url: 'https://openfreemap.org/', licence: 'ODbL / OpenMapTiles terms' },
      { name: 'Observed climate disasters 2020–2026 compilation', url: '/api/historical-disasters', licence: 'Mixed open sources; see meta' },
    ],
  };
}
