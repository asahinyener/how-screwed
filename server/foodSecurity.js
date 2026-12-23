/** Country food-security and cereal import-dependency context (FAOSTAT FS). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let DATA = null;
try { DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'food_security.json'), 'utf8')); } catch { DATA = null; }

export function foodSecurityFor(iso3) {
  if (!DATA || !iso3) return null;
  const key = String(iso3).toLowerCase();
  const rec = DATA.countries?.[key];
  if (!rec) return null;
  return {
    ...rec,
    source: 'FAOSTAT Suite of Food Security Indicators (FS) — national, latest available',
    url: 'https://www.fao.org/faostat/en/#data/FS',
    caveats: [
      'National indicators, not city-level; latest available periods vary by country.',
      'Cereal import dependency measures reliance on imported cereals; it is distinct from local production climate vulnerability and from food insecurity driven by affordability.',
      'FAOSTAT values are observed/estimated historical statistics, not future projections.',
    ],
  };
}
