// Every text in the app has a translation in every language, with the same {placeholders}.
import fs from 'node:fs';
import { LANGS } from '../shared/i18n.js';
const files = ['shared/story.js', 'src/App.tsx', ...['Globe', 'Panel', 'Search', 'ClipStudio', 'Today', 'Share', 'Worlds'].map((f) => `src/ui/${f}.tsx`), 'src/ui/closeup.ts', 'src/lib/clip.ts', 'src/lib/stills.ts'];
export const keys = [...new Set(files.flatMap((f) => [...fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').matchAll(/\b(?:t|tr|k)\('((?:[^'\\]|\\.)+)'/g)].map((m) => m[1])))];
if (process.argv.includes('--list')) { console.log(keys.join('\n')); process.exit(); }
let bad = 0; const marks = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join();
for (const l of Object.keys(LANGS).filter((x) => x !== 'en')) {
  const d = JSON.parse(fs.readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8'));
  for (const key of keys) {
    if (!d[key]) { console.log(`${l}: missing "${key}"`); bad++; continue; }
    const forms = typeof d[key] === 'object' ? d[key] : { other: d[key] }; if (!forms.other) { console.log(`${l}: no "other" form for "${key}"`); bad++; }
    for (const [f, v] of Object.entries(forms)) if (marks(v) !== marks(key) && !(typeof d[key] === 'object' && f !== 'other')) { console.log(`${l}: placeholders differ in "${key}" -> "${v}"`); bad++; }
  }
  for (const key of Object.keys(d)) if (!keys.includes(key)) { console.log(`${l}: unused "${key}"`); bad++; }
}
if (bad) { console.log(`${bad} translation problems`); process.exit(1); }
console.log(`Translation tests passed (${keys.length} texts, ${Object.keys(LANGS).length} languages).`);
