import type { SymptomDef, SymptomEvent } from '../types';
import { hazardBandForScore } from './physical';

export const SYMPTOM_KEYS = ['heat35', 'hi39', 'heat40', 'drought', 'flood', 'wildfire', 'local_extreme_heat', 'local_extreme_rain', 'extreme', 'mig_out', 'mig_in'] as const;
export const START_YEAR = 2025;
export const END_YEAR = 2100;
export const YEAR_COUNT = END_YEAR - START_YEAR + 1;

export function yearIndex(year: number): number {
  return Math.max(0, Math.min(YEAR_COUNT - 1, Math.round(Number(year) || START_YEAR) - START_YEAR));
}

export function defaultSymptomFilter(): Record<string, boolean> {
  return Object.fromEntries(SYMPTOM_KEYS.map((k) => [k, true]));
}

export function formatNumber(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** Human-readable metric value for a symptom event at a given year. */
export function formatSymptomValue(sym: Pick<SymptomDef, 'key'>, ev: Pick<SymptomEvent, 'series' | 'baseline'>, year: number): string {
  if (Number(year) < START_YEAR) return `projection starts ${START_YEAR}`;
  const v = ev.series[yearIndex(year)];
  if (v === null || v === undefined || Number.isNaN(Number(v))) return 'no median data';
  const n = Number(v);
  switch (sym.key) {
    case 'heat35':
      return `${n.toFixed(1)} days ≥35°C a year`;
    case 'hi39':
      return `${n.toFixed(1)} days feeling ≥39°C a year`;
    case 'heat40':
      return `${n.toFixed(1)} days ≥40°C a year`;
    case 'drought':
      return `SPEI-12 ${n.toFixed(2)}`;
    case 'flood': {
      const b = ev.baseline;
      const hasBase = b !== null && b > 0;
      const pct = hasBase ? Math.round(((n - (b as number)) / (b as number)) * 100) : null;
      return `${n.toFixed(1)} mm in the heaviest 5 days${hasBase ? ` (${(pct as number) >= 0 ? '+' : ''}${pct}% vs 1995–2014 baseline of ${(b as number).toFixed(1)} mm)` : ''}`;
    }
    case 'wildfire':
      return `Wildfire-weather ${hazardBandForScore(n)} band`;
    case 'local_extreme_heat':
      return `${n.toFixed(1)} days/yr above local 1995–2014 p95 Tmax`;
    case 'local_extreme_rain': {
      const b = ev.baseline;
      const ratio = b !== null && b > 0 ? ` (${(n / b).toFixed(2)}× baseline ${Number(b).toFixed(1)} mm)` : '';
      return `${n.toFixed(1)} mm/yr above local p95 wet day${ratio}`;
    }
    case 'extreme':
      return `Extreme weather ${hazardBandForScore(n)} band`;
    case 'mig_out':
    case 'mig_in':
      return `${n >= 0 ? '+' : ''}${n.toFixed(1)}% net population vs no-climate world (Groundswell 2050 horizon)`;
    default:
      return String(n);
  }
}

/** Short value for bubble popups on the map. */
export function shortSymptomValue(sym: Pick<SymptomDef, 'key'>, ev: Pick<SymptomEvent, 'series' | 'baseline'>, year: number): string {
  if (Number(year) < START_YEAR) return 'projection starts 2025';
  const v = ev.series[yearIndex(year)];
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  switch (sym.key) {
    case 'heat35': return `${n.toFixed(0)} d ≥35°C`;
    case 'hi39': return `feels ≥39°C ${n.toFixed(0)} d`;
    case 'heat40': return `${n.toFixed(0)} d ≥40°C`;
    case 'drought': return `SPEI ${n.toFixed(2)}`;
    case 'flood': return `+${formatNumber(n - (ev.baseline || 0), 0)} mm 5-day`;
    case 'wildfire': return `fire weather ${hazardBandForScore(n)} band`;
    case 'local_extreme_heat': return `${n.toFixed(0)} d local p95 heat`;
    case 'local_extreme_rain': return `${n.toFixed(0)} mm local p95 rain`;
    case 'extreme': return `extreme weather ${hazardBandForScore(n)} band`;
    case 'mig_out': return `${n.toFixed(0)}% people`;
    case 'mig_in': return `+${n.toFixed(0)}% people`;
    default: return String(n);
  }
}

/** Threshold counts are defined only on the projected timeline (2025–2100). */
export function symptomCountAtYear(data: { byYear: Record<string, { cells: number[]; areaMkm2: number[]; countries: number[] }> } | null, key: string, year: number) {
  if (Number(year) < START_YEAR) return { cells: 0, areaMkm2: 0, countries: 0, active: false };
  const s = data?.byYear?.[key];
  const idx = yearIndex(year);
  return {
    cells: s?.cells?.[idx] ?? 0,
    areaMkm2: s?.areaMkm2?.[idx] ?? 0,
    countries: s?.countries?.[idx] ?? 0,
    active: (s?.cells?.[idx] ?? 0) > 0,
  };
}

/** First year any cell crossed a symptom's threshold. */
export function firstCrossingYear(data: { byYear: Record<string, { newCells: number[] }> } | null, key: string): number | null {
  const arr = data?.byYear?.[key]?.newCells;
  if (!arr) return null;
  const i = arr.findIndex((n) => n > 0);
  return i >= 0 ? START_YEAR + i : null;
}

/** Compact formatted area for checklist rows. */
export function formatAreaMkm2(area: number): string {
  if (!area) return '0';
  if (area < 0.1) return '<0.1M km²';
  return `${area < 10 ? area.toFixed(1) : Math.round(area)}M km²`;
}


/** Physical / plain-band threshold wording for symptom rows and popups. */
export function displayThresholdText(sym: Pick<SymptomDef, 'key' | 'thresholdText'>): string {
  if (sym.key === 'wildfire') return 'Wildfire-weather proxy reaches the High band (heat + drought + dry spells + low rainfall)';
  if (sym.key === 'extreme') return 'Extreme-weather band reaches High or above (Severe from 58)';
  return sym.thresholdText;
}

export function displaySymptomDescription(sym: Pick<SymptomDef, 'key' | 'description'>): string {
  let d = sym.description;
  d = d.replace(/crosses 40\/100/gi, 'crosses into the High band');
  d = d.replace(/\b40\/100\b/g, 'the High-band threshold');
  d = d.replace(/\bExtreme Weather Index\b/g, 'extreme-weather band');
  return d;
}
