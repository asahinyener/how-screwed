import { Languages } from 'lucide-react';
import { LANGS } from '../../shared/i18n.js';
/** Same list everywhere, each language in its own script. `wide` shows the current name beside the icon. */
export function LangMenu({ lang, onLang, wide }: { lang: string; onLang: (l: string) => void; wide?: string }) {
  return <label className={wide ? 'lang-wide' : 'lang'} title={LANGS[lang]}><Languages size={wide ? 18 : 20} aria-hidden />{wide && <span>{wide}: <b>{LANGS[lang]}</b></span>}
    <select aria-label={wide || 'Language'} value={lang} onChange={(e) => onLang(e.target.value)}>{Object.entries(LANGS).map(([c, n]) => <option key={c} value={c} lang={c}>{n}</option>)}</select></label>;
}
