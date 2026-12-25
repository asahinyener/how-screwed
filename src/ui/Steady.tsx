/** Text that changes with the year or under the pointer never moves its surroundings: it always takes the room of its longest version. */
import { type ReactNode } from 'react';

/** `of` lists every version it can have. `text` turns one version into what is shown. */
export function Steady({ now, of, text = (x) => x, block }: { now: string | null; of: (string | null)[]; text?: (x: string) => ReactNode; block?: boolean }) {
  const ghosts = [...new Set(of)].filter((x): x is string => Boolean(x) && x !== now).sort((a, b) => b.length - a.length).slice(0, 5);
  if (!now && !ghosts.length) return null;
  return <span className={block ? 'steady full' : 'steady'}><span>{now ? text(now) : null}</span>{ghosts.map((x) => <span key={x} className="ghost" aria-hidden>{text(x)}</span>)}</span>;
}
