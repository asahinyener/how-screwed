import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point } from '@turf/helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data');

const places = JSON.parse(fs.readFileSync(path.join(DATA, 'places.json'), 'utf8'));
const countries = JSON.parse(fs.readFileSync(path.join(DATA, 'countries50.geojson'), 'utf8'));
const coastFd = fs.openSync(path.join(DATA, 'coast_0p05.bin'), 'r');
const COAST_H = 3600;
const COAST_W = 7200;

const countryFeatures = countries.features
  .filter((f) => f.geometry && f.properties && f.properties.ADMIN)
  .map((f) => ({ feature: f, p: f.properties }));

const countryByName = new Map();
const countryByIso2 = new Map();
const countryInfo = (p) => ({
  name: p.ADMIN || p.NAME,
  official: p.NAME_LONG || p.ADMIN,
  iso2: p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : p.ISO_A2_EH,
  iso3: p.ISO_A3 && p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ISO_A3_EH,
  continent: p.CONTINENT || '',
  subregion: p.SUBREGION || '',
});
for (const { p } of countryFeatures) {
  const info = countryInfo(p);
  for (const code of [p.ISO_A2, p.ISO_A2_EH, p.ISO_A3, p.ISO_A3_EH]) {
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
  const pt = point([normalizeLon(lon), Number(lat)]);
  for (const { feature, p } of countryFeatures) {
    try {
      if (booleanPointInPolygon(pt, feature)) {
        return {
          name: p.ADMIN || p.NAME,
          official: p.NAME_LONG || p.ADMIN,
          iso2: p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : p.ISO_A2_EH,
          iso3: p.ISO_A3 && p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ISO_A3_EH,
          continent: p.CONTINENT || '',
          subregion: p.SUBREGION || '',
        };
      }
    } catch {
      /* invalid geometry for one feature; skip */
    }
  }
  return null;
}

export function nearestPlace(lat, lon) {
  let best = null;
  let bestD = Infinity;
  for (const p of places) {
    // quick lat filter before haversine
    if (Math.abs(p.lat - lat) > 25) continue;
    const d = haversineKm(lat, lon, p.lat, p.lon);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) return null;
  return {
    name: best.name,
    country: best.country,
    cc: best.cc,
    continent: best.continent,
    lat: best.lat,
    lon: best.lon,
    pop: best.pop,
    distanceKm: Math.round(bestD * 10) / 10,
  };
}

/** Approximate distance to the coast in km; 0 only for ocean. */
export function coastDistanceKm(lat, lon) {
  const row = Math.max(0, Math.min(COAST_H - 1, Math.floor((90 - lat) / 0.05)));
  const col = Math.floor((((normalizeLon(lon) + 180) % 360) + 360) % 360 / 0.05) % COAST_W;
  const buf = Buffer.allocUnsafe(1);
  fs.readSync(coastFd, buf, 0, 1, row * COAST_W + col);
  const code = buf[0];
  if (code > 0) return Math.round(((code - 1) / 2) * 10) / 10; // 0.5 km units
  return null; // ocean cell
}

export function locate(lat, lon, providedName) {
  const la = Number(lat);
  const lo = normalizeLon(Number(lon));
  const nearest = nearestPlace(la, lo);
  let country = countryAt(la, lo);
  // Generalized 1:50m coastlines cut off some harbor/barrier-island city centers (Miami, New York, Lagos, Venice...).
  // If the nearest populated place is within 15 km, treat the point as that country's land.
  if (!country && nearest && nearest.distanceKm <= 15 && nearest.pop >= 500) {
    country = countryByNearest(nearest.country, nearest.cc) || {
      name: nearest.country, official: nearest.country, iso2: (nearest.cc || '').toUpperCase() || null, iso3: null,
      continent: nearest.continent || '', subregion: '',
    };
  }
  let coast = coastDistanceKm(la, lo);
  if (country && (coast === null || coast <= 0)) {
    // Natural Earth knows this is land; the 0.05° cell hit a harbor, lagoon or a coarse coastal cell.
    coast = 1.0;
  }
  const isLand = Boolean(country) || (coast !== null && coast > 0);
  let name = providedName ? String(providedName).trim() : null;
  if (!name && nearest) {
    name = nearest.distanceKm <= 25 ? nearest.name : `Near ${nearest.name}`;
  }
  if (!name) name = isLand ? 'Unnamed land' : 'Open ocean';
  let countryName = country?.name || nearest?.country || null;
  if (providedName && nearest && nearest.distanceKm <= 30 && !providedName.toLowerCase().includes(nearest.country.toLowerCase()) && country?.name) {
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
    continent: country?.continent || nearest?.continent || null,
    subregion: country?.subregion || null,
    isLand,
    elevationM: null,
    coastDistKm: coast,
    nearestPlace: nearest,
    locatedBy: providedName ? 'search' : 'coordinates',
  };
}

// --- Elevation (Open-Meteo, free, cached) ---
const elevCache = new Map();
export async function elevationAt(lat, lon) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (elevCache.has(key)) return elevCache.get(key);
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'how-screwed.app/1.0' } });
    if (!res.ok) throw new Error(`elevation HTTP ${res.status}`);
    const data = await res.json();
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
export async function searchPlaces(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const ck = q.toLowerCase();
  if (searchCache.has(ck)) return searchCache.get(ck);
  let results = [];
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'how-screwed.app/1.0' } });
    if (!res.ok) throw new Error(`geocoding HTTP ${res.status}`);
    const data = await res.json();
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
    // fallback: local populated places
    const needle = q.toLowerCase();
    results = places
      .filter((p) => p.name.toLowerCase().includes(needle) || p.country.toLowerCase().includes(needle))
      .sort((a, b) => b.pop - a.pop)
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
  if (searchCache.size > 400) searchCache.delete(searchCache.keys().next().value);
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
