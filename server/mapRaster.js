import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { readGrid, periodBlend, GRID, SCENARIOS } from './grid.js';
import { crossBorderMapData } from './crossborder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAND = fs.readFileSync(path.join(__dirname, 'data', 'land_0p5.bin')); // 360*720, row 0 = south
const W = 720;
const H = 720;
const COS_TOP = 85.051129;

// Groundswell migration map grids (0.5°, relative % net climate-driven population change; horizon 2050)
const MIG_META = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'groundswell_grid.json'), 'utf8'));
const MIG_FD = fs.openSync(path.join(__dirname, 'data', 'groundswell_0p5.bin'), 'r');
const EXTREME_META = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'extreme_manifest.json'), 'utf8'));
const EXTREME_FD = fs.openSync(path.join(__dirname, 'data', 'extreme_0p5.bin'), 'r');
const COUNTRY_META = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'country_grid_0p5.json'), 'utf8'));
const COUNTRY_FD = fs.openSync(path.join(__dirname, 'data', 'country_grid_0p5.bin'), 'r');
const COUNTRY_BUF = Buffer.allocUnsafe(360 * 720 * 2);
fs.readSync(COUNTRY_FD, COUNTRY_BUF, 0, COUNTRY_BUF.length, 0);
const inboundGridCache = new Map();

const RAMPS = {
  land: [
    [0, [80, 215, 170, 0]],
    [6, [80, 215, 170, 0.08]],
    [18, [214, 255, 75, 0.34]],
    [34, [255, 214, 64, 0.52]],
    [50, [255, 148, 54, 0.66]],
    [66, [255, 84, 54, 0.76]],
    [80, [255, 46, 102, 0.84]],
    [92, [228, 64, 220, 0.89]],
    [100, [255, 240, 255, 0.93]],
  ],
  heat: [
    [0, [255, 220, 100, 0]],
    [8, [255, 228, 110, 0.12]],
    [22, [255, 214, 80, 0.36]],
    [40, [255, 166, 56, 0.56]],
    [60, [255, 94, 46, 0.72]],
    [80, [255, 44, 86, 0.84]],
    [100, [255, 228, 240, 0.94]],
  ],
  dry: [
    [0, [240, 210, 130, 0]],
    [8, [240, 210, 130, 0.14]],
    [22, [238, 190, 96, 0.36]],
    [40, [224, 152, 72, 0.56]],
    [60, [198, 98, 52, 0.72]],
    [80, [150, 56, 56, 0.84]],
    [100, [120, 30, 96, 0.92]],
  ],
  wet: [
    [0, [88, 220, 225, 0]],
    [8, [88, 220, 225, 0.14]],
    [22, [66, 200, 236, 0.36]],
    [40, [52, 156, 250, 0.56]],
    [60, [52, 108, 255, 0.72]],
    [80, [102, 84, 255, 0.84]],
    [100, [204, 128, 255, 0.93]],
  ],
  extreme: [
    [0, [96, 224, 196, 0]],
    [8, [96, 224, 196, 0.10]],
    [20, [255, 228, 84, 0.34]],
    [34, [255, 164, 54, 0.56]],
    [48, [255, 86, 58, 0.72]],
    [62, [255, 46, 118, 0.84]],
    [78, [214, 74, 246, 0.90]],
    [92, [255, 238, 255, 0.95]],
  ],
  // Inbound corridor-weighted ceiling as % of 2024 population (high-income destinations only; others transparent).
  inbound: [
    [0, [255, 190, 210, 0]],
    [0.25, [255, 190, 210, 0.14]],
    [0.75, [255, 160, 185, 0.36]],
    [1.5, [255, 120, 150, 0.56]],
    [3, [255, 84, 120, 0.72]],
    [6, [255, 52, 115, 0.84]],
    [12, [235, 45, 165, 0.90]],
    [20, [205, 60, 255, 0.95]],
  ],
};
// Diverging migration ramp: negative = out-migration (blue), 0 = transparent, positive = in-migration (pink/coral)
const MIG_RAMP = [
  [-10, [62, 110, 255, 0.86]],
  [-5, [68, 156, 255, 0.7]],
  [-2, [78, 198, 250, 0.48]],
  [-0.6, [105, 222, 240, 0.22]],
  [0, [255, 255, 255, 0]],
  [0.6, [255, 160, 130, 0.22]],
  [2, [255, 112, 104, 0.5]],
  [5, [255, 76, 120, 0.74]],
  [10, [255, 64, 170, 0.88]],
];

const SCORE_VAR = { land: 'score_land', heat: 'score_heat', dry: 'score_dry', wet: 'score_wet' };

// Precompute latitude row lookup for each output row.
const ROW_LOOKUP = new Int16Array(H);
for (let j = 0; j < H; j++) {
  const yn = 1 - (2 * (j + 0.5)) / H;
  const lat = (Math.atan(Math.sinh(Math.PI * yn)) * 180) / Math.PI;
  const r = Math.round((lat - GRID.lat_min) / GRID.res);
  ROW_LOOKUP[j] = Math.max(0, Math.min(GRID.nlat - 1, r));
}

function rampColor(stops, value) {
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (value <= v1) {
      const t = (value - v0) / (v1 - v0);
      return [
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
        c0[3] + (c1[3] - c0[3]) * t,
      ];
    }
  }
  return stops[stops.length - 1][1];
}

function readMigSlice(scenario, year) {
  const meta = MIG_META.slices[`${scenario}|${year}`];
  const n = MIG_META.grid.nlat * MIG_META.grid.nlon;
  const out = new Float32Array(n);
  if (!meta) {
    out.fill(NaN);
    return out;
  }
  const buf = Buffer.allocUnsafe(meta.bytes);
  fs.readSync(MIG_FD, buf, 0, meta.bytes, meta.offset);
  for (let i = 0; i < n; i++) {
    const q = buf.readInt16LE(i * 2);
    out[i] = q === -32768 ? NaN : q * meta.scale;
  }
  return out;
}

/** Relative net change (%) grid at 0.5°, linearly interpolated 2030/2040/2050 (clamped outside). */
function migrationGrid(scenario, year) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const y = Math.max(2030, Math.min(2050, Number(year) || 2050));
  if (y <= 2030) return readMigSlice(sc, 2030);
  if (y >= 2050) return readMigSlice(sc, 2050);
  if (y <= 2040) {
    const a = readMigSlice(sc, 2030), b = readMigSlice(sc, 2040), t = (y - 2030) / 10;
    const out = new Float32Array(a.length);
    for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    return out;
  }
  const a = readMigSlice(sc, 2040), b = readMigSlice(sc, 2050), t = (y - 2040) / 10;
  const out = new Float32Array(a.length);
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

const extremeCache = new Map();
function readExtremeSlice(scenario, key) {
  const ck = `${scenario}|${key}`;
  if (extremeCache.has(ck)) return extremeCache.get(ck);
  const meta = EXTREME_META.slices[ck];
  const n = EXTREME_META.grid.nlat * EXTREME_META.grid.nlon;
  const out = new Float32Array(n);
  if (meta) {
    const buf = Buffer.allocUnsafe(meta.bytes);
    fs.readSync(EXTREME_FD, buf, 0, meta.bytes, meta.offset);
    for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(i * 2) * meta.scale;
  }
  extremeCache.set(ck, out);
  return out;
}
function extremeGrid(scenario, year) {
  const { t, keyA, keyB } = periodBlend(year);
  const a = readExtremeSlice(scenario, keyA);
  if (t <= 0.0001 || keyB === keyA) return a;
  const b = readExtremeSlice(scenario, keyB);
  const out = new Float32Array(a.length);
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}
function inboundShareGrid(scenario, year) {
  const key = `${scenario}|${year}`;
  if (inboundGridCache.has(key)) return inboundGridCache.get(key);
  const data = crossBorderMapData({ scenario, year });
  const shareByCode = new Map();
  for (const d of data.destinations) {
    if (d.highIncome && d.sharePct !== null && d.sharePct !== undefined) shareByCode.set(d.code, d.sharePct);
  }
  const g = new Float32Array(360 * 720);
  g.fill(NaN);
  for (let i = 0; i < g.length; i++) {
    const idx = COUNTRY_BUF.readUInt16LE(i * 2);
    if (!idx) continue;
    const code = COUNTRY_META.codes[idx - 1];
    if (!code) continue;
    const v = shareByCode.get(code);
    if (v !== undefined) g[i] = v;
  }
  if (inboundGridCache.size > 40) inboundGridCache.delete(inboundGridCache.keys().next().value);
  inboundGridCache.set(key, g);
  return g;
}
function rasterGrid(md, sc, y) {
  if (md === 'extreme') {
    const g = extremeGrid(sc, y);
    return { gridA: g, gridB: g, t: 0 };
  }
  if (md === 'inbound') {
    const g = inboundShareGrid(sc, y);
    return { gridA: g, gridB: g, t: 0 };
  }
  const { t, keyA, keyB } = periodBlend(y);
  const varName = SCORE_VAR[md];
  const gridA = readGrid(varName, sc, keyA, 'median');
  const gridB = t > 0.0001 && keyB !== keyA ? readGrid(varName, sc, keyB, 'median') : gridA;
  return { gridA, gridB, t };
}

const cache = new Map();
const MAX_CACHE = 80;

export function renderMapPng({ scenario, year, mode }) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const md = mode === 'migration' ? 'migration' : RAMPS[mode] ? mode : 'land';
  const yRaw = Math.max(2025, Math.min(2100, Math.round(Number(year) || 2050)));
  const y = md === 'migration' || md === 'inbound' ? Math.max(2030, Math.min(2050, yRaw)) : yRaw;
  const key = `${sc}|${y}|${md}`;
  if (cache.has(key)) return cache.get(key);

  const png = new PNG({ width: W, height: H });
  const data = png.data;

  if (md === 'migration') {
    const mg = migrationGrid(sc, y);
    for (let j = 0; j < H; j++) {
      const r = ROW_LOOKUP[j];
      if (r < 60) {
        for (let c = 0; c < W; c++) {
          const o = (j * W + c) * 4;
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
        }
        continue;
      }
      for (let c = 0; c < W; c++) {
        const o = (j * W + c) * 4;
        const v = mg[r * 720 + c];
        if (!Number.isFinite(v)) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const [cr, cg, cb, ca] = rampColor(MIG_RAMP, Math.max(-10, Math.min(10, v)));
        data[o] = Math.round(cr); data[o + 1] = Math.round(cg); data[o + 2] = Math.round(cb); data[o + 3] = Math.round(ca * 255);
      }
    }
  } else {
    const { gridA, gridB, t } = rasterGrid(md, sc, y);
    const stops = RAMPS[md];
    for (let j = 0; j < H; j++) {
      const r = ROW_LOOKUP[j];
      // blank Antarctica and the far southern ocean (below ~60°S)
      if (r < 60) {
        for (let c = 0; c < W; c++) {
          const o = (j * W + c) * 4;
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
        }
        continue;
      }
      for (let c = 0; c < W; c++) {
        const o = (j * W + c) * 4;
        const gi = r * GRID.nlon + c;
        if (!LAND[gi]) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const va = gridA[gi];
        const vb = gridB[gi];
        const v = va + ((vb - va) * t);
        if (!Number.isFinite(v)) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const [cr, cg, cb, ca] = rampColor(stops, v);
        data[o] = Math.round(cr); data[o + 1] = Math.round(cg); data[o + 2] = Math.round(cb); data[o + 3] = Math.round(ca * 255);
      }
    }
  }
  const buf = PNG.sync.write(png, { colorType: 6, deflateLevel: 6 });
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, buf);
  return buf;
}

/** Equirectangular 720×360 RGBA raster for the no-WebGL fallback map. Row 0 = north. */
const flatCache = new Map();
export function renderMapFlatPng({ scenario, year, mode }) {
  const sc = SCENARIOS.includes(scenario) ? scenario : 'ssp370';
  const md = mode === 'migration' ? 'migration' : RAMPS[mode] ? mode : 'land';
  const yRaw = Math.max(2025, Math.min(2100, Math.round(Number(year) || 2050)));
  const y = md === 'migration' || md === 'inbound' ? Math.max(2030, Math.min(2050, yRaw)) : yRaw;
  const key = `${sc}|${y}|${md}`;
  if (flatCache.has(key)) return flatCache.get(key);
  const FW = 720;
  const FH = 360;
  const png = new PNG({ width: FW, height: FH });
  const data = png.data;

  if (md === 'migration') {
    const mg = migrationGrid(sc, y);
    for (let j = 0; j < FH; j++) {
      const r = GRID.nlat - 1 - j;
      for (let c = 0; c < FW; c++) {
        const o = (j * FW + c) * 4;
        const v = mg[r * 720 + c];
        if (r < 60 || !Number.isFinite(v)) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const [cr, cg, cb, ca] = rampColor(MIG_RAMP, Math.max(-10, Math.min(10, v)));
        data[o] = Math.round(cr); data[o + 1] = Math.round(cg); data[o + 2] = Math.round(cb); data[o + 3] = Math.round(ca * 255);
      }
    }
  } else {
    const { gridA, gridB, t } = rasterGrid(md, sc, y);
    const stops = RAMPS[md];
    for (let j = 0; j < FH; j++) {
      const r = GRID.nlat - 1 - j; // north row → highest grid row
      for (let c = 0; c < FW; c++) {
        const o = (j * FW + c) * 4;
        const gi = r * GRID.nlon + c;
        if (r < 60 || !LAND[gi]) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const va = gridA[gi];
        const vb = gridB[gi];
        const v = va + (vb - va) * t;
        if (!Number.isFinite(v)) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
          continue;
        }
        const [cr, cg, cb, ca] = rampColor(stops, v);
        data[o] = Math.round(cr); data[o + 1] = Math.round(cg); data[o + 2] = Math.round(cb); data[o + 3] = Math.round(ca * 255);
      }
    }
  }
  const buf = PNG.sync.write(png, { colorType: 6, deflateLevel: 6 });
  if (flatCache.size > 80) flatCache.delete(flatCache.keys().next().value);
  flatCache.set(key, buf);
  return buf;
}

export const MAP_CORNERS = [
  [-180, COS_TOP],
  [180, COS_TOP],
  [180, -COS_TOP],
  [-180, -COS_TOP],
];
