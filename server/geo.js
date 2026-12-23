import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point } from '@turf/helpers';
import { openMeteo } from './openMeteo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');

const places = JSON.parse(fs.readFileSync(path.join(DATA, 'places.json'), 'utf8'));
// Prefer 10m admin-0 (simplified to ~0.005°, fixing 1:50m border errors such as El Paso,
// Ciudad Juárez, Basel, Detroit/Windsor and several islands); fall back to the historical 50m file.
const countriesFile = fs.existsSync(path.join(DATA, 'countries10.geojson')) ? 'countries10.geojson' : 'countries50.geojson';
const countries = JSON.parse(fs.readFileSync(path.join(DATA, countriesFile), 'utf8'));
const coastFd = fs.openSync(path.join(DATA, 'coast_0p05.bin'), 'r');
const COAST_H = 3600;
const COAST_W = 7200;
let COAST_XYZ = null;
try {
  const b = fs.readFileSync(path.join(DATA, 'coastline_xyz.bin'));
  COAST_XYZ = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
} catch { COAST_XYZ = null; }
const coastPointCache = new Map();
/** Accurate nearest ocean-coastline vertex (lat/lon + geodesic km) from the 1:10m coastline geometry. */
export function nearestCoastlinePoint(lat, lon) {
  if (!COAST_XYZ || !COAST_XYZ.length) return null;
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (coastPointCache.has(key)) return coastPointCache.get(key);
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const qx = Math.cos(la) * Math.cos(lo), qy = Math.cos(la) * Math.sin(lo), qz = Math.sin(la);
  let maxDot = -1, bi = -1;
  for (let i = 0; i < COAST_XYZ.length; i += 3) {
    const d = COAST_XYZ[i] * qx + COAST_XYZ[i + 1] * qy + COAST_XYZ[i + 2] * qz;
    if (d > maxDot) { maxDot = d; bi = i; }
  }
  if (bi < 0) return null;
  const x = COAST_XYZ[bi], y = COAST_XYZ[bi + 1], z = COAST_XYZ[bi + 2];
  const out = {
    lat: (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI,
    lon: (Math.atan2(y, x) * 180) / Math.PI,
    distanceKm: 6371.0088 * Math.acos(Math.max(-1, Math.min(1, maxDot))),
  };
  if (coastPointCache.size > 3000) coastPointCache.delete(coastPointCache.keys().next().value);
  coastPointCache.set(key, out);
  return out;
}
/** Accurate geodesic distance (km) from a point to the nearest ocean-coastline vertex (harbor fallback). */
function nearestCoastlineKm(lat, lon) {
  const p = nearestCoastlinePoint(lat, lon);
  return p ? p.distanceKm : null;
}
let lakeFeatures = [];
try {
  const lakes = JSON.parse(fs.readFileSync(path.join(DATA, 'lakes10.geojson'), 'utf8'));
  lakeFeatures = (lakes.features || [])
    .filter((f) => f.geometry && f.geometry.type && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    .map((f) => ({ feature: f, name: f.properties?.name || f.properties?.name_en || 'lake', bbox: geomBBox(f.geometry) }))
    .filter((x) => x.bbox);
} catch { /* lake layer optional */ }

function geomBBox(geom) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
    } else for (const x of c) walk(x);
  };
  walk(geom.coordinates);
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}
function cleanIso(v, len) {
  const s = v === null || v === undefined ? '' : String(v).trim().toUpperCase();
  if (!s || s === '-99' || s === 'N/A') return null;
  if (len === 2 && !/^[A-Z]{2}$/.test(s)) return null;
  if (len === 3 && !/^[A-Z]{3}$/.test(s)) return null;
  return s;
}
const ISO3_OVERRIDES = { KOS: 'XKX', KSV: 'XKX' }; // Kosovo: Natural Earth uses KOS; World Bank uses XKX

const countryFeatures = countries.features
  .filter((f) => f.geometry && f.properties && f.properties.ADMIN)
  .map((f) => ({ feature: f, p: f.properties, bbox: geomBBox(f.geometry) }));

const countryByName = new Map();
const countryByIso2 = new Map();
const countryInfo = (p) => {
  let iso3 = cleanIso(p.ISO_A3, 3) || cleanIso(p.ISO_A3_EH, 3) || cleanIso(p.ADM0_A3, 3) || cleanIso(p.WB_A3, 3);
  if (iso3 && ISO3_OVERRIDES[iso3]) iso3 = ISO3_OVERRIDES[iso3];
  return {
    name: p.ADMIN || p.NAME,
    official: p.NAME_LONG || p.ADMIN,
    iso2: cleanIso(p.ISO_A2, 2) || cleanIso(p.ISO_A2_EH, 2) || null,
    iso3: iso3 || null,
    continent: p.CONTINENT || '',
    subregion: p.SUBREGION || '',
  };
};
for (const { p } of countryFeatures) {
  const info = countryInfo(p);
  for (const code of [p.ISO_A2, p.ISO_A2_EH, info.iso2, p.ISO_A3, p.ISO_A3_EH, p.ADM0_A3, p.WB_A3, info.iso3]) {
    if (code && code !== '-99') countryByIso2.set(String(code).toUpperCase(), info);
  }
  for (const k of [p.ADMIN, p.NAME, p.NAME_LONG, p.NAME_EN, p.NAME_SORT]) {
    if (k && !countryByName.has(String(k).toLowerCase())) countryByName.set(String(k).toLowerCase(), info);
  }
}
function countryByNearest(name, cc) {
  if (cc) {
    const byIso = countryByIso2.get(String(cc).toUpperCase());
    if (byIso) return byIso;
  }
  if (!name) return null;
  return countryByName.get(String(name).toLowerCase()) || null;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function normalizeLon(lon) {
  return ((((Number(lon) + 180) % 360) + 360) % 360) - 180;
}

export function countryAt(lat, lon) {
  const lo = normalizeLon(lon);
  const pt = point([lo, Number(lat)]);
  for (const { feature, p, bbox } of countryFeatures) {
    if (bbox && (lo < bbox[0] - 1e-9 || lo > bbox[2] + 1e-9 || lat < bbox[1] - 1e-9 || lat > bbox[3] + 1e-9)) continue;
    try {
      if (booleanPointInPolygon(pt, feature)) return countryInfo(p);
    } catch {
      /* invalid geometry for one feature; skip */
    }
  }
  return null;
}

/** Return an inland lake name if the point lies inside a Natural Earth 10m lake polygon. */
export function lakeAt(lat, lon) {
  if (!lakeFeatures.length) return null;
  const lo = normalizeLon(lon);
  const pt = point([lo, Number(lat)]);
  for (const { feature, name, bbox } of lakeFeatures) {
    if (lo < bbox[0] || lo > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
    try {
      if (booleanPointInPolygon(pt, feature)) return name;
    } catch { /* skip invalid lake geometry */ }
  }
  return null;
}

export function nearestPlace(lat, lon) {
  let nearest = null;
  let nearestD = Infinity;
  for (const p of places) {
    const d = haversineKm(lat, lon, p.lat, p.lon);
    if (d < nearestD) { nearestD = d; nearest = p; }
  }
  if (!nearest) return null;
  // For conurbations with adjacent municipal entries (e.g. New Delhi vs Delhi, Miami Beach vs
  // Miami), within 10 km prefer the largest population in the same country as the nearest place,
  // so a capital's "nearest place population" is not off by 50× and border cities do not swap country.
  let largestNear = null;
  let largestPop = -1;
  if (nearestD <= 10) {
    const nearKey = String(nearest.cc || nearest.country || '').toUpperCase();
    for (const p of places) {
      const d = haversineKm(lat, lon, p.lat, p.lon);
      if (d > 10) continue;
      const key = String(p.cc || p.country || '').toUpperCase();
      if (nearKey && key !== nearKey) continue;
      const pop = Number.isFinite(Number(p.pop)) ? Math.max(0, Number(p.pop)) : 0;
      if (pop > largestPop) { largestPop = pop; largestNear = { p, d }; }
    }
  }
  const chosen = (largestNear && nearestD <= 10 ? largestNear : { p: nearest, d: nearestD });
  const p = chosen.p;
  return {
    name: p.name,
    country: p.country,
    cc: p.cc,
    continent: p.continent,
    lat: p.lat,
    lon: p.lon,
    pop: Number.isFinite(Number(p.pop)) ? Math.max(0, Number(p.pop)) : 0,
    distanceKm: Math.round(chosen.d * 10) / 10,
  };
}

/** Decode the nonlinear uint8 coast-distance grid (see scripts/rebake_coast.py). */
function decodeCoastCode(code) {
  if (!code) return null;
  if (code <= 128) return code * 0.5; // 0.5–64 km
  if (code <= 229) return 65 + (code - 129) * 5; // 65–565 km
  if (code <= 253) return 600 + (code - 230) * 50; // 600–1750 km
  return 1800; // >= 1800 km
}

function coastCode(lat, lon) {
  const row = Math.max(0, Math.min(COAST_H - 1, Math.floor((90 - lat) / 0.05)));
  const col = Math.floor((((normalizeLon(lon) + 180) % 360) + 360) % 360 / 0.05) % COAST_W;
  const buf = Buffer.allocUnsafe(1);
  fs.readSync(coastFd, buf, 0, 1, row * COAST_W + col);
  return buf[0];
}

/** Approximate geodesic distance to the ocean coast in km; null for ocean/lake cells. */
export function coastDistanceKm(lat, lon) {
  return decodeCoastCode(coastCode(lat, lon));
}

function hasLandWithinCells(lat, lon, radius = 1) {
  const row = Math.max(0, Math.min(COAST_H - 1, Math.floor((90 - lat) / 0.05)));
  const col = Math.floor((((normalizeLon(lon) + 180) % 360) + 360) % 360 / 0.05) % COAST_W;
  for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
    const rr = row + dr;
    if (rr < 0 || rr >= COAST_H) continue;
    const cc = ((col + dc) % COAST_W + COAST_W) % COAST_W;
    if (coastCode(90 - (rr + 0.5) * 0.05, -180 + (cc + 0.5) * 0.05) > 0) return true;
  }
  return false;
}

function countryFromPlace(nearest) {
  if (!nearest) return null;
  const cc = cleanIso(nearest.cc, 2);
  return countryByNearest(nearest.country, cc) || {
    name: nearest.country || 'Unknown', official: nearest.country || 'Unknown',
    iso2: cc, iso3: null, continent: nearest.continent || '', subregion: '',
  };
}

export function locate(lat, lon, providedName) {
  const la = Number(lat);
  const lo = normalizeLon(Number(lon));
  const nearest = nearestPlace(la, lo);
  const lake = lakeAt(la, lo);
  // A city centre can fall just inside a generalized lake polygon (e.g. Detroit at the Detroit
  // River / Lake St Clair edge); only treat as a lake when it is not effectively on the settlement.
  const onCity = nearest && nearest.distanceKm <= 1.5 && nearest.pop >= 1000;
  if (lake && !onCity) {
    return {
      lat: la, lon: lo, name: lake, country: null, countryOfficial: null, iso2: null, iso3: null,
      continent: nearest?.continent || null, subregion: null, isLand: false, waterType: 'lake',
      elevationM: null, coastDistKm: null, nearestPlace: nearest, locatedBy: providedName ? 'search' : 'coordinates',
      _geoVersion: 2,
    };
  }
  let country = countryAt(la, lo);
  let coast = coastDistanceKm(la, lo);
  let rawCoast = coastCode(la, lo);
  // Land-mask coastline can include small islands/atolls missing from generalized admin-0 polygons.
  // Attribute nearby land points (<=25 km) to their nearest settlement's country with a clean ISO.
  if (!country && nearest && (coast ?? 0) > 0 && nearest.distanceKm <= 25) {
    country = countryFromPlace(nearest);
  }
  // Harbor/barrier-island city centres can fall in water in generalized land masks. Accept a point
  // as land only when it is very close to the nearest settlement AND close to the real 1:10m
  // coastline; open-ocean points near a coastal city remain water.
  if (!country && nearest && nearest.distanceKm <= 15 && nearest.pop >= 500 && coast === null) {
    const ncd = nearestCoastlineKm(la, lo);
    // City centres on a harbour, bay or barrier island (e.g. Miami's downtown coordinate)
    // can fall in the coarse water mask while the settlement itself is on land. Accept them
    // when they are clearly within the built-up coastal area; remote open-ocean clicks stay ocean.
    const providedNorm = normSearch(providedName || '');
    const nearestNorm = normSearch(nearest.name || '');
    const nameMatches = Boolean(providedNorm && nearestNorm && providedNorm.startsWith(nearestNorm));
    const harbor = ncd !== null && (
      (nearest.distanceKm <= 2.5 && ncd <= 5) ||
      ncd <= 1.5 ||
      (nameMatches && nearest.distanceKm <= 12 && ncd <= 6)
    );
    if (harbor) {
      country = countryFromPlace(nearest);
      coast = Math.max(0.5, Math.round(ncd * 2) / 2);
      rawCoast = 1;
    }
  }
  if (country && (coast === null || coast <= 0)) {
    // Natural Earth knows this is land; the 0.05° cell hit a harbor, lagoon or coarse coastal cell.
    coast = 1.0;
  }
  const isLand = Boolean(country) || (coast !== null && coast > 0);
  let name = providedName ? String(providedName).trim() : null;
  if (!name && nearest) {
    if (!isLand) name = 'Open ocean';
    else if (nearest.distanceKm <= 25) name = nearest.name;
    else if (nearest.distanceKm <= 300) name = `Near ${nearest.name}`;
    else name = 'Unnamed land';
  }
  if (!name) name = isLand ? 'Unnamed land' : 'Open ocean';
  let countryName = country?.name || (isLand ? nearest?.country : null) || null;
  if (providedName && nearest && nearest.distanceKm <= 30 && country?.name && !providedName.toLowerCase().includes(country.name.toLowerCase())) {
    countryName = country.name;
  }
  return {
    lat: la,
    lon: lo,
    name,
    country: countryName,
    countryOfficial: country?.official || countryName,
    iso2: country?.iso2 || null,
    iso3: country?.iso3 || null,
    continent: country?.continent || (isLand ? nearest?.continent : null) || null,
    subregion: country?.subregion || null,
    isLand,
    waterType: isLand ? null : 'ocean',
    elevationM: null,
    coastDistKm: coast,
    coastDistSaturated: isLand && rawCoast === 254,
    nearestPlace: nearest,
    locatedBy: providedName ? 'search' : 'coordinates',
    _geoVersion: 2,
  };
}

// --- Elevation (Open-Meteo, free, cached) ---
const elevCache = new Map();
export async function elevationAt(lat, lon) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (elevCache.has(key)) return elevCache.get(key);
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`;
    const data = await openMeteo(url);
    const v = Array.isArray(data.elevation) ? data.elevation[0] : null;
    if (v === null || v === undefined || !Number.isFinite(Number(v))) throw new Error('no elevation value');
    const val = Math.round(Number(v) * 10) / 10;
    elevCache.set(key, val);
    if (elevCache.size > 5000) elevCache.delete(elevCache.keys().next().value);
    return val;
  } catch (e) {
    return null;
  }
}

// --- Forward geocoding (Open-Meteo, cached; local fallback) ---
const searchCache = new Map();
function normSearch(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
const COUNTRY_ALIASES = {
  usa: 'united states', us: 'united states', 'united states of america': 'united states',
  uk: 'united kingdom', 'great britain': 'united kingdom', britain: 'united kingdom',
  turkiye: 'turkey', 'republic of turkiye': 'turkey', 'türkiye': 'turkey',
  uae: 'united arab emirates', 'south korea': 'south korea', 'republic of korea': 'south korea',
  russia: 'russia', 'russian federation': 'russia', czechia: 'czechia', 'czech republic': 'czechia',
};
function localCountryMatches(q) {
  if (!places.length) return [];
  const nq = normSearch(q);
  const target = COUNTRY_ALIASES[nq] || nq;
  const matches = places.filter((p) => {
    const c = normSearch(p.country);
    return c === target || normSearch(p.cc) === nq;
  });
  if (!matches.length) return [];
  const seen = new Set();
  return matches
    .sort((a, b) => (b.pop || 0) - (a.pop || 0))
    .filter((p) => {
      const k = `${normSearch(p.name)}|${Math.round(p.lat * 2)}|${Math.round(p.lon * 2)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 8)
    .map((p) => ({
      id: `local-country-${p.name}-${p.lat}-${p.lon}`,
      name: p.name,
      admin1: '',
      country: p.country,
      countryCode: String(p.cc || '').toUpperCase(),
      lat: p.lat,
      lon: p.lon,
      population: p.pop || 0,
      timezone: '',
    }));
}
const SEARCH_ALIASES = {
  '東京': 'tokyo', '大阪': 'osaka', '京都': 'kyoto', '北京': 'beijing', '上海': 'shanghai', '深圳': 'shenzhen',
  '香港': 'hong kong', '台北': 'taipei', '首尔': 'seoul', '서울': 'seoul', '도쿄': 'tokyo', '오사카': 'osaka',
  'парis': 'paris', 'париж': 'paris', 'москва': 'moscow', 'рим': 'rome', '罗马': 'rome', 'i̇stanbul': 'istanbul',
  'istanbul': 'istanbul', 'lisboa': 'lisbon', 'lisbon': 'lisbon', 'roma': 'rome', 'münchen': 'munich',
  'köln': 'cologne', 'wien': 'vienna', 'praha': 'prague', 'warszawa': 'warsaw', 'københavn': 'copenhagen',
  'καιρο': 'cairo', 'القاهرة': 'cairo', 'دبي': 'dubai', 'الرياض': 'riyadh', 'tehran': 'tehran', 'تهران': 'tehran',
  'मुंबई': 'mumbai', 'दिल्ली': 'delhi', 'bombay': 'mumbai', 'calcutta': 'kolkata', 'kolkata': 'kolkata',
  'sao paulo': 'sao paulo', 'são paulo': 'sao paulo', 'mexico city': 'mexico city', 'cdmx': 'mexico city',
};
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
      if (rowMin > 2) { /* continue for tiny strings */ }
    }
    if (rowMin > 2) return 3;
    prev.length = 0;
    for (const v of cur) prev.push(v);
  }
  return prev[b.length];
}
function fuzzyLocalPlaces(q) {
  const nq = normSearch(q);
  if (nq.length < 3) return [];
  const maxD = nq.length <= 4 ? 1 : 2;
  const hits = [];
  for (const p of places) {
    const n = normSearch(p.name);
    if (Math.abs(n.length - nq.length) > maxD && !n.startsWith(nq.slice(0, Math.max(2, nq.length - 1)))) continue;
    const d = editDistance(nq, n);
    if (d <= maxD || (nq.length >= 4 && n.startsWith(nq.slice(0, Math.max(3, nq.length - 1))))) hits.push({ p, d });
  }
  const seen = new Set();
  return hits.sort((a, b) => a.d - b.d || (b.p.pop || 0) - (a.p.pop || 0))
    .filter(({ p }) => {
      const k = `${normSearch(p.name)}|${Math.round(p.lat * 2)}|${Math.round(p.lon * 2)}`;
      if (seen.has(k)) return false; seen.add(k); return true;
    })
    .slice(0, 8)
    .map(({ p }) => ({
      id: `local-fuzzy-${p.name}-${p.lat}-${p.lon}`, name: p.name, admin1: '', country: p.country,
      countryCode: String(p.cc || '').toUpperCase(), lat: p.lat, lon: p.lon, population: p.pop || 0, timezone: '',
    }));
}
export async function searchPlaces(query, lang = 'en') {
  const rawQ = String(query || '').trim();
  if (rawQ.length < 2) return [];
  const aliased = SEARCH_ALIASES[rawQ.toLowerCase()] || SEARCH_ALIASES[rawQ] || rawQ;
  const q = aliased;
  const ck = `${lang}|${rawQ.toLowerCase()}`;
  if (searchCache.has(ck)) return searchCache.get(ck);
  let results = [], offline = false;
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=${lang}&format=json`;
    const data = await openMeteo(url);
    results = (data.results || []).map((r) => ({
      id: `om-${r.id}`,
      name: r.name,
      admin1: r.admin1 || '',
      country: r.country || '',
      countryCode: r.country_code || '',
      lat: Number(r.latitude),
      lon: Number(r.longitude),
      population: r.population || 0,
      timezone: r.timezone || '',
    }));
  } catch {
    offline = true;
    // fallback: local populated places
    const needle = normSearch(q);
    results = places
      .filter((p) => normSearch(p.name).includes(needle) || normSearch(p.country).includes(needle))
      .sort((a, b) => (b.pop || 0) - (a.pop || 0))
      .slice(0, 8)
      .map((p) => ({
        id: `local-${p.name}-${p.lat}-${p.lon}`,
        name: p.name,
        admin1: '',
        country: p.country,
        countryCode: (p.cc || '').toUpperCase(),
        lat: p.lat,
        lon: p.lon,
        population: p.pop,
        timezone: '',
      }));
  }
  if (!results.length) {
    const fuzzy = fuzzyLocalPlaces(q);
    if (fuzzy.length) results = fuzzy;
  }
  // Country queries ("Turkey", "United States") should find that country's major cities,
  // not a small town that happens to share the name (e.g. Turkey, Texas).
  const countryResults = localCountryMatches(q);
  if (countryResults.length) {
    const seen = new Set();
    const merged = [...countryResults, ...results].filter((r) => {
      const k = `${normSearch(r.name)}|${Math.round(r.lat * 3)}|${Math.round(r.lon * 3)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    results = merged.slice(0, 8);
  } else {
    const nq = normSearch(q);
    results = results
      .map((r, i) => ({ r, i, n: normSearch(r.name) }))
      .sort((a, b) => {
        // Only treat an exact name match as its own top tier when it is a real settlement
        // (not a tiny village), so partial queries like "Istan" still put Istanbul first while
        // "Male" puts Malé, Maldives above Malegaon/other prefixes.
        const aStrongExact = a.n === nq && (a.r.population || 0) >= 10000;
        const bStrongExact = b.n === nq && (b.r.population || 0) >= 10000;
        const ae = aStrongExact ? 0 : (a.n === nq || a.n.startsWith(nq)) ? 1 : 2;
        const be = bStrongExact ? 0 : (b.n === nq || b.n.startsWith(nq)) ? 1 : 2;
        if (ae !== be) return ae - be;
        if (ae === 0 || ae === 1) return (b.r.population || 0) - (a.r.population || 0) || a.i - b.i;
        return a.i - b.i;
      })
      .map((x) => x.r);
  }
  // A stand-in answer is not remembered: the full place list is asked again next time.
  if (offline) return results;
  if (searchCache.size > 3000) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(ck, results);
  return results;
}

// --- Random-city pool: global spread across six inhabited continents ---
const HIDDEN_GEMS = [
  ['Venice', 'Italy', 45.4408, 12.3155, 'Europe'],
  ['Tromsø', 'Norway', 69.6492, 18.9553, 'Europe'],
  ['Reykjavík', 'Iceland', 64.1466, -21.9426, 'Europe'],
  ['Hobart', 'Australia', -42.8821, 147.3272, 'Oceania'],
  ['Nuuk', 'Greenland', 64.1814, -51.6941, 'North America'],
  ['Marrakesh', 'Morocco', 31.6295, -7.9811, 'Africa'],
  ['Zanzibar City', 'Tanzania', -6.1659, 39.2026, 'Africa'],
  ['Chiang Mai', 'Thailand', 18.7883, 98.9853, 'Asia'],
  ['Queenstown', 'New Zealand', -45.0312, 168.6626, 'Oceania'],
  ['Galway', 'Ireland', 53.2707, -9.0568, 'Europe'],
  ['Bergen', 'Norway', 60.3913, 5.3221, 'Europe'],
  ['Valparaíso', 'Chile', -33.0472, -71.6127, 'South America'],
  ['Salvador', 'Brazil', -12.9777, -38.5016, 'South America'],
  ['New Orleans', 'United States', 29.9511, -90.0715, 'North America'],
  ['Miami', 'United States', 25.7617, -80.1918, 'North America'],
  ['San Francisco', 'United States', 37.7749, -122.4194, 'North America'],
  ['Anchorage', 'United States', 61.2181, -149.9003, 'North America'],
  ['Ushuaia', 'Argentina', -54.8019, -68.3030, 'South America'],
  ['Aswan', 'Egypt', 24.0889, 32.8998, 'Africa'],
  ['Sharm El Sheikh', 'Egypt', 27.9158, 34.3300, 'Africa'],
  ['Timbuktu', 'Mali', 16.7666, -3.0026, 'Africa'],
  ['Kisumu', 'Kenya', -0.0917, 34.7680, 'Africa'],
  ['Dar es Salaam', 'Tanzania', -6.7924, 39.2083, 'Africa'],
  ['Maputo', 'Mozambique', -25.9692, 32.5732, 'Africa'],
  ['Malé', 'Maldives', 4.1755, 73.5093, 'Asia'],
  ['Suva', 'Fiji', -18.1416, 178.4419, 'Oceania'],
  ['Port Moresby', 'Papua New Guinea', -9.4438, 147.1803, 'Oceania'],
  ['Perth', 'Australia', -31.9505, 115.8605, 'Oceania'],
  ['Adelaide', 'Australia', -34.9285, 138.6007, 'Oceania'],
  ['Busan', 'South Korea', 35.1796, 129.0756, 'Asia'],
  ['Varanasi', 'India', 25.3176, 82.9739, 'Asia'],
  ['Multan', 'Pakistan', 30.1575, 71.5249, 'Asia'],
  ['Basra', 'Iraq', 30.5081, 47.7835, 'Asia'],
  ['Aleppo', 'Syria', 36.2021, 37.1343, 'Asia'],
  ['Sanaa', 'Yemen', 15.3694, 44.1910, 'Asia'],
  ['Almaty', 'Kazakhstan', 43.2220, 76.8512, 'Asia'],
  ['Ulaanbaatar', 'Mongolia', 47.8864, 106.9057, 'Asia'],
  ['Vladivostok', 'Russia', 43.1155, 131.8855, 'Asia'],
  ['Murmansk', 'Russia', 68.9585, 33.0827, 'Europe'],
  ['Yakutsk', 'Russia', 62.0355, 129.6755, 'Asia'],
  ['Nuuk', 'Greenland', 64.1814, -51.6941, 'North America'],
  ['Panama City', 'Panama', 8.9824, -79.5199, 'North America'],
  ['San Juan', 'Puerto Rico', 18.4655, -66.1057, 'North America'],
  ['Kingston', 'Jamaica', 17.9712, -76.7928, 'North America'],
  ['Port-au-Prince', 'Haiti', 18.5944, -72.3074, 'North America'],
  ['Houston', 'United States', 29.7604, -95.3698, 'North America'],
  ['Phoenix', 'United States', 33.4484, -112.0740, 'North America'],
  ['Monterrey', 'Mexico', 25.6866, -100.3161, 'North America'],
  ['Bogotá', 'Colombia', 4.7110, -74.0721, 'South America'],
  ['La Paz', 'Bolivia', -16.4897, -68.1193, 'South America'],
  ['Recife', 'Brazil', -8.0476, -34.8770, 'South America'],
  ['Manaus', 'Brazil', -3.1190, -60.0217, 'South America'],
  ['Georgetown', 'Guyana', 6.8013, -58.1551, 'South America'],
];

const REGIONS = ['Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'South America'];
const randomPool = [];
const seen = new Set();
for (const p of places) {
  if (p.pop < 200000 || !REGIONS.includes(p.continent)) continue;
  const key = `${p.name.toLowerCase()}|${p.country.toLowerCase()}`;
  if (seen.has(key)) continue;
  seen.add(key);
  randomPool.push({ name: p.name, country: p.country, lat: p.lat, lon: p.lon, pop: p.pop, continent: p.continent, gem: false });
}
for (const [name, country, lat, lon, continent] of HIDDEN_GEMS) {
  const key = `${name.toLowerCase()}|${country.toLowerCase()}`;
  if (seen.has(key)) continue;
  seen.add(key);
  randomPool.push({ name, country, lat, lon, pop: 300000, continent, gem: true });
}
const poolByRegion = {};
for (const r of REGIONS) poolByRegion[r] = randomPool.filter((p) => p.continent === r);

export function randomCity(excludeKey) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const region = REGIONS[Math.floor(Math.random() * REGIONS.length)];
    const pool = poolByRegion[region];
    // 25% chance to feature a hidden gem
    let p;
    if (Math.random() < 0.22) {
      const gems = pool.filter((x) => x.gem);
      p = gems[Math.floor(Math.random() * gems.length)] || pool[Math.floor(Math.random() * pool.length)];
    } else {
      // sample 3 and take the most populated to keep names recognizable, without making it always megacities
      const cands = [0, 1, 2].map(() => pool[Math.floor(Math.random() * pool.length)]);
      cands.sort((a, b) => b.pop - a.pop);
      p = Math.random() < 0.6 ? cands[0] : cands[1];
    }
    const key = `${p.name}|${p.country}`;
    if (key !== excludeKey) return { ...p, key, poolSize: randomPool.length };
  }
  const p = randomPool[Math.floor(Math.random() * randomPool.length)];
  return { ...p, key: `${p.name}|${p.country}`, poolSize: randomPool.length };
}

export function poolStats() {
  return { total: randomPool.length, byRegion: Object.fromEntries(REGIONS.map((r) => [r, poolByRegion[r].length])) };
}

/** A city's name in another language: find it once in English, then read the same record in `lang`. Null when unknown. */
const nameCache = new Map();
export async function placeName(name, lat, lon, lang) {
  const key = `${lang}|${name}|${lat.toFixed(1)}|${lon.toFixed(1)}`;
  if (nameCache.has(key)) return nameCache.get(key);
  const found = await searchPlaces(name);
  if (found.length && !found.some((r) => String(r.id).startsWith('om-'))) throw new Error('place names unavailable'); // offline stand-in: ask again later
  const hit = found.filter((r) => String(r.id).startsWith('om-') && r.population > 0 && Math.hypot(r.lat - lat, (r.lon - lon) * Math.cos((lat * Math.PI) / 180)) < 0.4).sort((a, b) => b.population - a.population)[0];
  let out = null;
  if (hit) {
    out = (await openMeteo(`https://geocoding-api.open-meteo.com/v1/get?id=${hit.id.slice(3)}&language=${lang}&format=json`)).name || null;
  }
  if (nameCache.size > 5000) nameCache.delete(nameCache.keys().next().value);
  nameCache.set(key, out);
  return out;
}
