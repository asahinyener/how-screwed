import { BookOpen, Globe2 } from 'lucide-react';

export function Header({ onOpenMethod }: { onOpenMethod: () => void }) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Globe2 size={19} strokeWidth={2.2} />
          <i />
        </span>
        <span className="brand-name">
          HOW SCREWED<span className="brand-q">?</span>
        </span>
        <span className="brand-tag">A climate reality check, with receipts</span>
      </div>
      <div className="topbar-right">
        <span className="topbar-chip">CMIP6 · 0.25° · 2025–2100</span>
        <button className="ghost-btn" onClick={onOpenMethod}>
          <BookOpen size={15} />
          <span>Method &amp; limits</span>
        </button>
      </div>
    </header>
  );
}
