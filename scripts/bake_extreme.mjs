#!/usr/bin/env node
/**
 * Bake the Extreme Weather Index at 0.5° for all 4 scenarios × 4 period anchors into a compact
 * int16 archive for the global map layer. Shares scoring code with server/extreme.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExtremeGrid } from '../server/extreme.js';
import { GRID } from '../server/grid.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(__dirname);
const OUT = path.join(ROOT, 'server', 'data', 'extreme_0p5.bin');
const MAN = path.join(ROOT, 'server', 'data', 'extreme_manifest.json');
const SCENARIOS = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const KEYS = ['2030', '2050', '2070', '2090'];

const fd = fs.openSync(OUT, 'w');
const slices = {};
let offset = 0;
const t0 = Date.now();
for (const sc of SCENARIOS) {
  for (const key of KEYS) {
    const arr = buildExtremeGrid(sc, key);
    const buf = Buffer.allocUnsafe(arr.length * 2);
    for (let i = 0; i < arr.length; i++) {
      const v = Number.isFinite(arr[i]) ? Math.max(0, Math.min(100, arr[i])) : 0;
      buf.writeInt16LE(Math.round(v * 100), i * 2);
    }
    if (offset % 4) {
      const pad = 4 - (offset % 4);
      fs.writeSync(fd, Buffer.alloc(pad), 0, pad, offset);
      offset += pad;
    }
    fs.writeSync(fd, buf, 0, buf.length, offset);
    slices[`${sc}|${key}`] = { offset, bytes: buf.length, scale: 0.01, zero: 0 };
    offset += buf.length;
    console.log(`baked extreme ${sc} ${key} [${((Date.now() - t0) / 1000).toFixed(1)}s]`);
  }
}
fs.closeSync(fd);
fs.writeFileSync(MAN, JSON.stringify({
  grid: { nlat: GRID.nlat, nlon: GRID.nlon, lat_min: GRID.lat_min, lon_min: GRID.lon_min, res: GRID.res },
  note: 'Extreme Weather Index 0–100 (65% weighted blend + 35% worst component) on 0.5° grid: heat + wildfire-weather proxy + extreme rain + CHAZ cyclones + regional AMOC watch. Same scoring as server/extreme.js; AMOC map mask is an approximate regional overlay.',
  slices,
}, null, 1));
console.log('extreme archive bytes', offset, 'slices', Object.keys(slices).length);
