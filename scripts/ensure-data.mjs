#!/usr/bin/env node
/**
 * Ensures the large baked CMIP6 archives exist.
 * They are not stored in git; they are published as v1.0.0 GitHub release assets:
 *   data/baked/cckp_0p5.bin  (~284 MB — core CMIP6 indicators and derived scores)
 *   data/baked/hd30_0p5.bin  (~26 MB — days above 30°C, added later as a separate slice archive)
 * Run the Python bake pipeline instead if you prefer rebuilding from source.
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.CCKP_RELEASE_URL || 'https://github.com/asahinyener/how-screwed/releases/download/v1.0.0';
const FILES = [
  {
    name: 'cckp_0p5.bin',
    url: process.env.CCKP_ARCHIVE_URL || `${BASE_URL}/cckp_0p5.bin`,
    minBytes: 270_000_000,
    note: 'If this fails, download it manually from the release and save as data/baked/cckp_0p5.bin, or rebuild from source (see README).',
  },
  {
    name: 'hd30_0p5.bin',
    url: process.env.HD30_ARCHIVE_URL || `${BASE_URL}/hd30_0p5.bin`,
    minBytes: 25_000_000,
    note: 'This small archive adds days above 30°C. You can also run .venv/bin/python scripts/bake_hd30.py.',
  },
];

function download(url, dest, label) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'how-screwed-data-fetch' } }, (res) => {
      const { statusCode, headers } = res;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        res.resume();
        return download(headers.location, dest, label).then(resolve, reject);
      }
      if (statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${statusCode} while downloading ${url}`));
      }
      const total = Number(headers['content-length'] || 0);
      let got = 0;
      let lastPrint = 0;
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.on('data', (chunk) => {
        got += chunk.length;
        if (Date.now() - lastPrint > 1500) {
          lastPrint = Date.now();
          const pct = total ? ` (${Math.round((got / total) * 100)}%)` : '';
          process.stdout.write(`Downloading ${label}… ${(got / 1e6).toFixed(0)} MB${pct}\n`);
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve({ bytes: got, tmp })));
      out.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60_000, () => req.destroy(new Error('Download timed out')));
  });
}

let missing = false;
for (const f of FILES) {
  const dest = path.join(ROOT, 'data', 'baked', f.name);
  const ok = fs.existsSync(dest) && fs.statSync(dest).size >= f.minBytes;
  if (ok) continue;
  missing = true;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    console.log(`Missing ${path.relative(ROOT, dest)} — fetching from GitHub Releases…`);
    const { bytes, tmp } = await download(f.url, dest, f.name);
    if (bytes < f.minBytes) {
      try { fs.unlinkSync(tmp); } catch {}
      throw new Error(`Downloaded file is unexpectedly small (${bytes} bytes)`);
    }
    fs.renameSync(tmp, dest);
    console.log(`Saved ${(bytes / 1e6).toFixed(0)} MB → ${path.relative(ROOT, dest)}`);
  } catch (e) {
    console.error(`\nCould not fetch ${f.name} automatically: ${e.message}`);
    console.error(`  URL: ${f.url}`);
    console.error(`  ${f.note}`);
    process.exit(1);
  }
}
if (!missing) process.exit(0);
