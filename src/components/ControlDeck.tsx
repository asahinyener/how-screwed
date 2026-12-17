import { useEffect, useRef, useState } from 'react';
import { Dices, Loader2, MapPin, Pause, Play, Search, X } from 'lucide-react';
import type { Meta, PlaceResult, ScenarioKey } from '../types';

const SHORT: Record<ScenarioKey, string> = {
  ssp126: 'Low',
  ssp245: 'Middle',
  ssp370: 'High',
  ssp585: 'Very high',
};

interface Props {
  meta: Meta | null;
  year: number;
  scenario: ScenarioKey;
  poolSize?: number;
  spinning: boolean;
  playing: boolean;
  onSpin: () => void;
  onTogglePlay: () => void;
  onYearChange: (y: number) => void;
  onScenarioChange: (s: ScenarioKey) => void;
  onSelectPlace: (p: { name: string; lat: number; lon: number; country?: string }) => void;
}

function fmtPop(n: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

export function ControlDeck({ meta, year, scenario, poolSize, spinning, playing, onSpin, onTogglePlay, onYearChange, onScenarioChange, onSelectPlace }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setOpen(false);
      setSearching(false);
      return;
    }
    setOpen(true);
    setSearching(true);
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (id !== seq.current) return;
        setResults(data.results || []);
        setActive(0);
      } catch {
        if (id !== seq.current) return;
        setResults([]);
      } finally {
        if (id === seq.current) setSearching(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (r: PlaceResult) => {
    onSelectPlace({ name: r.name, lat: r.lat, lon: r.lon, country: r.country });
    setQuery('');
    setOpen(false);
    setResults(null);
    inputRef.current?.blur();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || !results?.length) {
      if (e.key === 'Escape') setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const selected = meta?.scenarios.find((s) => s.key === scenario);
  const pct = ((year - 2025) / 75) * 100;

  return (
    <div className="deck">
      <div className="search-row">
        <div className="search-box" ref={boxRef}>
          <Search size={17} className="search-icon" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => query.trim().length >= 2 && setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search a city or town…"
            aria-label="Search for a city or town"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              className="search-clear"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={15} />
            </button>
          ) : (
            <kbd className="search-kbd">⌘K</kbd>
          )}
          {open && (
            <div className="search-results" role="listbox">
              {searching && (
                <div className="search-state">
                  <Loader2 size={15} className="spin" /> Looking for places…
                </div>
              )}
              {!searching && results && results.length === 0 && (
                <div className="search-state">No match. Try a nearby town or city.</div>
              )}
              {!searching &&
                results?.map((r, i) => (
                  <button
                    key={r.id}
                    role="option"
                    aria-selected={i === active}
                    className={`search-result ${i === active ? 'active' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(r)}
                  >
                    <MapPin size={15} />
                    <span className="sr-main">
                      <b>{r.name}</b>
                      <small>
                        {[r.admin1, r.country].filter(Boolean).join(', ')}
                      </small>
                    </span>
                    {r.population > 0 && <span className="sr-pop">{fmtPop(r.population)}</span>}
                  </button>
                ))}
            </div>
          )}
        </div>
        <button className="spin-btn" onClick={onSpin} disabled={spinning} title="Pick a random city somewhere on Earth">
          {spinning ? <Loader2 size={17} className="spin" /> : <Dices size={18} />}
          <span>{spinning ? 'Spinning…' : 'Spin a place'}</span>
        </button>
      </div>

      <div className="year-row">
        <div className="year-readout">
          <span className="ctl-label">PROJECTED YEAR</span>
          <span className="year-num">{year}</span>
        </div>
        <div className="slider-wrap">
          <input
            type="range"
            min={2025}
            max={2100}
            step={1}
            value={year}
            onChange={(e) => onYearChange(Number(e.target.value))}
            className="year-slider"
            style={{ ['--pct' as string]: `${pct}%` }}
            aria-label="Projection year"
          />
          <div className="slider-ticks" aria-hidden="true">
            <span>2025</span>
            <span>2050</span>
            <span>2075</span>
            <span>2100</span>
          </div>
        </div>
        <button
          className={`year-play-btn ${playing ? 'playing' : ''}`}
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause timeline movie' : 'Play timeline movie'}
          title={playing ? 'Pause timeline movie' : 'Play timeline movie on the map'}
        >
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
      </div>

      <div className="scenario-control" role="group" aria-label="Emissions pathway">
        {meta?.scenarios.map((s) => (
          <button
            key={s.key}
            className={`scenario-btn ${scenario === s.key ? 'active' : ''} sc-${s.key}`}
            onClick={() => onScenarioChange(s.key)}
            aria-pressed={scenario === s.key}
          >
            <span className="sc-code">{s.code}</span>
            <span className="sc-name">{SHORT[s.key]}</span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="scenario-blurb">
          <span className="blurb-dot" />
          <span>
            <b>{selected.name}:</b> {selected.blurb}
          </span>
          {poolSize ? <span className="pool-note">{poolSize.toLocaleString('en-US')} cities in the spinner</span> : null}
        </div>
      )}
    </div>
  );
}
