/** WRI Aqueduct 4.0 at a point: from the baked table for the app's own cities, else the public Esri Living Atlas service. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let baked = null;
try { baked = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'aqueduct_places.json'), 'utf8')); } catch { /* not baked: ask live */ }
/** [baseline, future] attributes exactly as the service returns them (scripts/bake_aqueduct_places.py), or null. */
function bakedBasins(lat, lon) {
  const at = baked?.places[`${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`];
  const row = (names, values) => Object.fromEntries(names.map((n, i) => [n, values[i]]));
  return at ? [row(baked.baseFields, baked.base[at[0]]), row(baked.futureFields, baked.future[at[1]])] : null;
}

const SERVICE = 'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/aqueduct_water_risk/FeatureServer';

const BASE_FIELDS = [
  'pfaf_id', 'name_0', 'gid_0', 'area_km2',
  'bws_raw', 'bws_score', 'bws_label', 'bws_cat',
  'bwd_raw', 'bwd_score', 'bwd_label',
  'drr_raw', 'drr_score', 'drr_label', 'drr_cat',
  'rfr_raw', 'rfr_score', 'rfr_label', 'rfr_cat',
  'cfr_raw', 'cfr_score', 'cfr_label', 'cfr_cat',
  'gtd_label', 'iav_label', 'sev_label',
];
const FUTURE_FIELDS = ['pfaf_id'];
for (const s of ['bau', 'opt', 'pes']) {
  for (const y of ['30', '50', '80']) {
    for (const t of ['r', 's', 'l']) FUTURE_FIELDS.push(`${s}${y}_ws_x_${t}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryLayer(layer, lat, lon, outFields, timeoutMs = 14000) {
  const params = new URLSearchParams({
    f: 'json',
    where: '1=1',
    outFields: outFields.join(','),
    returnGeometry: 'false',
    geometry: `${lon},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    resultRecordCount: '1',
  });
  const url = `${SERVICE}/${layer}/query?${params.toString()}`;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'how-screwed.app/1.0' } });
      if (!res.ok) throw new Error(`Aqueduct HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(`Aqueduct: ${data.error.message || 'query error'}`);
      return data.features?.[0]?.attributes || null;
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await sleep(450 + attempt * 700);
    }
  }
  throw lastErr;
}

export async function fetchAqueduct(lat, lon) {
  // Live, both layers at once: each takes one to nine seconds and the visitor waits for both. Retries absorb occasional 502/503s.
  const [base, future] = bakedBasins(lat, lon) || await Promise.all([queryLayer(1, lat, lon, BASE_FIELDS), queryLayer(0, lat, lon, FUTURE_FIELDS)]);
  if (!base && !future) return { ok: false, error: 'No Aqueduct basin found for this point' };
  const out = {
    ok: true,
    source: 'WRI Aqueduct 4.0 (Esri Living Atlas feature service)',
    pfafId: base?.pfaf_id ?? future?.pfaf_id ?? null,
    areaKm2: base?.area_km2 ?? null,
    countryName: base?.name_0 || null,
    baseline: null,
    future: { opt: {}, bau: {}, pes: {} },
  };
  if (base) {
    out.baseline = {
      bwsRaw: num(base.bws_raw),
      bwsScore: num(base.bws_score),
      bwsLabel: base.bws_label || null,
      bwdRaw: num(base.bwd_raw),
      bwdLabel: base.bwd_label || null,
      rfrRaw: num(base.rfr_raw),
      rfrScore: num(base.rfr_score),
      rfrLabel: base.rfr_label || null,
      cfrRaw: num(base.cfr_raw),
      cfrScore: num(base.cfr_score),
      cfrLabel: base.cfr_label || null,
      drrRaw: num(base.drr_raw),
      drrScore: num(base.drr_score),
      drrLabel: base.drr_label || null,
      gtdLabel: base.gtd_label || null,
      iavLabel: base.iav_label || null,
      sevLabel: base.sev_label || null,
    };
  }
  if (future) {
    for (const s of ['opt', 'bau', 'pes']) {
      for (const [yk, year] of [['30', '2030'], ['50', '2050'], ['80', '2080']]) {
        const raw = num(future[`${s}${yk}_ws_x_r`]);
        if (raw !== null) {
          out.future[s][year] = {
            raw,
            score: num(future[`${s}${yk}_ws_x_s`]),
            label: future[`${s}${yk}_ws_x_l`] || null,
          };
        }
      }
    }
  }
  return out;
}

function num(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null;
  const n = Number(v);
  // WRI Aqueduct uses ±9999 as a missing/no-data sentinel; never treat it as a ratio/score.
  if (!Number.isFinite(n) || n === 9999 || n === -9999 || Math.abs(n) >= 1000) return null;
  return n;
}
