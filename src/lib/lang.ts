import { LANGS, isRtl, useDict, type Dict } from '../../shared/i18n.js';
const files = import.meta.glob<{ default: Dict }>('../i18n/*.json');
const saved = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
/** `?lang=` first, then the last choice, then the browser's languages. */
export const pickLang = () => [new URLSearchParams(window.location.search).get('lang'), saved(), ...(navigator.languages || [])].map((l) => (l || '').toLowerCase().split('-')[0].replace(/^in$/, 'id')).find((l) => l in LANGS) || 'en';
/** Only the chosen language is downloaded; English needs no file. */
export async function setLang(l: string, remember = false) {
  try { useDict(l, l === 'en' ? {} : (await files[`../i18n/${l}.json`]()).default); } catch { useDict('en', {}); l = 'en'; }
  document.documentElement.lang = l; document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
  if (remember) try { localStorage.setItem('lang', l); } catch { /* private window */ }
}
