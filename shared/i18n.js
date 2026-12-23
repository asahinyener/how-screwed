/**
 * Translations. English text is the key, so a missing translation shows English instead of a code.
 * `k('…')` only marks text that is translated later through a variable; scripts/test_i18n.mjs collects both.
 */
export const LANGS = { en: 'English', zh: '中文', hi: 'हिन्दी', es: 'Español', ar: 'العربية', fr: 'Français', bn: 'বাংলা', pt: 'Português', ru: 'Русский', ur: 'اردو', id: 'Bahasa Indonesia', de: 'Deutsch', tr: 'Türkçe' };
const EN = Object.fromEntries(['day', 'night', 'week', 'bathtub'].map((w) => [`{n} ${w}s`, { one: `{n} ${w}`, other: `{n} ${w}s` }]));
let lang = 'en', dict = EN, plural = new Intl.PluralRules('en');
export const k = (s) => s;
export const getLang = () => lang;
export const isRtl = () => lang === 'ar' || lang === 'ur';
export function useDict(l, d) { lang = l; dict = l === 'en' ? EN : d; plural = new Intl.PluralRules(l); regions = null; }
export function t(s, p = {}) {
  let v = dict[s] ?? s;
  if (typeof v === 'object') v = v[plural.select(Number(p.count ?? p.n) || 0)] ?? v.other;
  const out = v.replace(/\{(\w+)\}/g, (m, x) => (p[x] === undefined ? m : String(p[x])));
  // Keep '30°C', '+40 cm' and '51/100' in order inside right-to-left text.
  return isRtl() ? out.replace(/\u2066|\u2069/g, '').replace(/[+−]?\d[\d.,]*(?:–\d+)?(?:°C|%|\/100| (?:cm|mm))/g, '\u2066$&\u2069') : out;
}
// Western digits everywhere, so numbers match the map, the slider and shared pictures.
export const num = (v, digits = 0) => Number(v).toLocaleString(`${lang === 'en' ? 'en-US' : lang}-u-nu-latn`, { maximumFractionDigits: digits });
/** Percent sign where the language puts it: 59%, in Turkish %59. */
export const pct = (v) => (lang === 'tr' ? `%${v}` : `${v}%`);
export const date = (d) => new Date(`${d}T12:00`).toLocaleDateString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric' });
const ALIAS = { 'United States of America': 'US', 'Democratic Republic of the Congo': 'CD', 'Republic of the Congo': 'CG', 'Ivory Coast': 'CI', Turkey: 'TR', Czechia: 'CZ', 'United Republic of Tanzania': 'TZ', 'Republic of Serbia': 'RS', Myanmar: 'MM', Palestine: 'PS', 'East Timor': 'TL', eSwatini: 'SZ', Bosnia: 'BA', 'Bosnia and Herzegovina': 'BA', 'North Macedonia': 'MK', Macedonia: 'MK' };
let codes = null, regions = null;
/** Country name in the current language, from the English name in our data. */
export function country(name) {
  if (lang === 'en' || !name) return name;
  if (!codes) { codes = { ...ALIAS }; const en = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; for (const a of A) for (const b of A) { const x = en.of(a + b); if (x) codes[x] ??= a + b; } }
  regions ??= new Intl.DisplayNames(lang, { type: 'region' });
  return codes[name] ? regions.of(codes[name]) : name;
}
