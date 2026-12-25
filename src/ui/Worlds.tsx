/** The four futures as one choice. With a place open, each shows what it means there in 2100. */
import { WORLDS, type Sc } from '../../shared/story.js';
import { t } from '../../shared/i18n.js';

export function Worlds({ sc, onSc, values }: { sc: Sc; onSc: (s: Sc) => void; values?: Record<Sc, { label: string }> }) {
  return <div className="worlds" role="radiogroup" aria-label={t('How much the world warms by 2100')}>
    {(Object.keys(WORLDS) as Sc[]).map((s) => <button key={s} role="radio" aria-checked={sc === s} onClick={() => onSc(s)} title={WORLDS[s].code}><b>{WORLDS[s].temp}</b><span>{t(WORLDS[s].name)}</span>{values && <strong>{values[s].label}</strong>}</button>)}
  </div>;
}
