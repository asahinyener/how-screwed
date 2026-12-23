/**
 * Coastal extremes (Kirezci et al. GTSR/ERA5) and vertical land motion (Oelsmann et al. 2025)
 * point context. Both are small baked JSON tables; nearest-point lookup is a simple scan over
 * ~10–12k points (sub-millisecond) with a distance disclosure and datum/subgrid caveats.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { round1, round2 } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');
let ESL = null, VLM = null;
try { ESL = JSON.parse(fs.readFileSync(path.join(DATA, 'coastal_extremes.json'), 'utf8')); } catch { ESL = null; }
try { VLM = JSON.parse(fs.readFileSync(path.join(DATA, 'coastal_vlm.json'), 'utf8')); } catch { VLM = null; }

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  let dLon = (lon2 - lon1) * rad;
  dLon = ((dLon + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function nearestPoint(lats, lons, lat, lon) {
  let bi = -1, bd = Infinity;
  for (let i = 0; i < lats.length; i++) {
    const d = haversineKm(lat, lon, lats[i], lons[i]);
    if (d < bd) { bd = d; bi = i; }
  }
  return { index: bi, distanceKm: round1(bd) };
}

const RCP_BY_SSP = {
  ssp126: { key: 'rcp26', label: 'RCP2.6 approximation (source has RCP2.6/4.5/8.5, no SSPs)' },
  ssp245: { key: 'rcp45', label: 'RCP4.5 approximation (source has RCP2.6/4.5/8.5, no SSPs)' },
  ssp370: { key: 'rcp85', label: 'RCP8.5 approximation (no SSP3-7.0 scenario in source)' },
  ssp585: { key: 'rcp85', label: 'RCP8.5 approximation (no SSP5-8.5 scenario in source)' },
};

export function lookupCoastalExtremes({ lat, lon, scenario, year, maxKm = 150 }) {
  if (!ESL) return null;
  const near = nearestPoint(ESL.lat, ESL.lon, lat, lon);
  if (near.index < 0 || near.distanceKm > maxKm) return null;
  const map = RCP_BY_SSP[scenario] || RCP_BY_SSP.ssp370;
  const y = Number(year);
  const horizon = y >= 2075 ? '2100' : y >= 2045 ? '2050' : 'baseline';
  const sel = (sliceKey, rpIndex) => {
    const arr = ESL.values?.[sliceKey]?.[rpIndex];
    return arr ? arr[near.index] : null;
  };
  const rp100 = {
    baseline: sel('baseline', 1),
    future: horizon === 'baseline' ? null : sel(`${horizon}_${map.key}`, 1),
    horizon,
    scenarioMapping: map.label,
  };
  const rp10 = { baseline: sel('baseline', 0), future: horizon === 'baseline' ? null : sel(`${horizon}_${map.key}`, 0) };
  const rp1000 = { baseline: sel('baseline', 2), future: horizon === 'baseline' ? null : sel(`${horizon}_${map.key}`, 2) };
  return {
    available: true,
    source: ESL.source,
    licence: ESL.licence,
    reference: ESL.reference,
    units: ESL.units,
    caveat: ESL.caveat,
    nearestPoint: { lat: ESL.lat[near.index], lon: ESL.lon[near.index], distanceKm: near.distanceKm },
    returnPeriods: { rp10, rp100, rp1000 },
    note: 'Modelled coastal total water level (surge + tide + wave setup + sea-level rise) at the nearest offshore coastal point; not a local flood depth or chart datum, and no defences/erosion are included.',
  };
}

export function lookupVerticalLandMotion({ lat, lon, maxKm = 120 }) {
  if (!VLM) return null;
  const near = nearestPoint(VLM.lat, VLM.lon, lat, lon);
  if (near.index < 0 || near.distanceKm > maxKm) return null;
  const i = near.index;
  return {
    available: true,
    source: VLM.source,
    licence: VLM.licence,
    units: VLM.units,
    caveat: VLM.caveat,
    nearestSegment: {
      name: VLM.names?.[i] || null,
      lat: VLM.lat[i], lon: VLM.lon[i], distanceKm: near.distanceKm,
    },
    hybridMmYr: VLM.vlm?.[i] ?? null,
    uncertaintyMmYr: VLM.uncertainty?.[i] ?? null,
    citySubsidenceMmYr: VLM.citySubsidence?.[i] ?? null,
    deltaSubsidenceMmYr: VLM.deltaSubsidence?.[i] ?? null,
    sign: VLM.vlm?.[i] === null || VLM.vlm?.[i] === undefined ? null : (VLM.vlm[i] < 0 ? 'subsidence' : 'uplift'),
    note: 'Segment-scale hybrid GPS/InSAR/GIA vertical land motion (negative = subsidence). Context only — not added to the AR6 regional total (which already includes background VLM) and not a substitute for local subsidence measurements.',
  };
}

export function lookupCoastalContext({ lat, lon, scenario, year, coastalApplicable }) {
  const extremes = lookupCoastalExtremes({ lat, lon, scenario, year, maxKm: coastalApplicable ? 150 : 100 });
  const vlm = lookupVerticalLandMotion({ lat, lon, maxKm: coastalApplicable ? 120 : 80 });
  if (!extremes && !vlm) return null;
  return { extremes, verticalLandMotion: vlm };
}
