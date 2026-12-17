#!/usr/bin/env node
/**
 * Ensures the large baked CMIP6 archive exists.
 * The 284 MB data/baked/cckp_0p5.bin is not stored in git; it is published as a release asset.
 * If missing, download it from the v1.0.0 GitHub release. Run the Python bake pipeline instead if you prefer.
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'data', 'baked', 'cckp_0p5.bin');
const URL = process.env.CCKP_ARCHIVE_URL || 'https://github.com/asahinyener/how-screwed/releases/download/v1.0.0/cckp_0p5.bin';
const MIN_BYTES = 270_000_000;

if (fs.existsSync(DEST) && fs.statSync(DEST).size >= MIN_BYTES) {
  process.exit(0);
}

fs.mkdirSync(path.dirname(DEST), { recursive: true });
const tmp = DEST + '.part';

function download(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'how-screwed-data-fetch' } }, (res) => {
      const { statusCode, headers } = res;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        res.resume();
        if (redirects > 6) return reject(new Error('Too many redirects'));
        return download(headers.location, redirects + 1).then(resolve, reject);
      }
      if (statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${statusCode} while downloading ${url}`));
      }
      const total = Number(headers['content-length'] || 0);
      let got = 0;
      let lastPrint = 0;
      const out = fs.createWriteStream(tmp);
      res.on('data', (chunk) => {
        got += chunk.length;
        if (Date.now() - lastPrint > 1500) {
          lastPrint = Date.now();
          const pct = total ? ` (${Math.round((got / total) * 100)}%)` : '';
          process.stdout.write(`Downloading cckp_0p5.bin… ${(got / 1e6).toFixed(0)} MB${pct}\n`);
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(got)));
      out.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60_000, () => req.destroy(new Error('Download timed out')));
  });
}

try {
  console.log(`Missing ${path.relative(ROOT, DEST)} — fetching the baked CMIP6 archive from GitHub Releases…`);
  const bytes = await download(URL);
  if (bytes < MIN_BYTES) throw new Error(`Downloaded file is unexpectedly small (${bytes} bytes)`);
  fs.renameSync(tmp, DEST);
  console.log(`Saved ${(bytes / 1e6).toFixed(0)} MB → ${path.relative(ROOT, DEST)}`);
} catch (e) {
  try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  console.error(`\nCould not fetch the archive automatically: ${e.message}`);
  console.error('Options:');
  console.error(`  1. Download it manually from ${URL} and save as data/baked/cckp_0p5.bin`);
  console.error('  2. Or rebuild it from source: see "Rebuilding the baked data" in README.md (Python, ~1.7 GB download).');
  process.exit(1);
}
