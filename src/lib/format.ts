import type { Hazard, Stat, Tier } from '../types';

export const TIER_COLORS: Record<string, string> = {
  'mostly-fine': '#7fe3b6',
  'heating-up': '#f4df5a',
  'in-trouble': '#ff9d45',
  'deep-trouble': '#ff5b3d',
  existential: '#ff3d8b',
};

export const HAZARD_COLORS: Record<string, string> = {
  heat: '#ff7a3d',
  dry: '#e0a84b',
  water: '#63c7f2',
  wet: '#6c8cff',
  coastal: '#4fd8e8',
};

export const LEVEL_COLORS: Record<string, string> = {
  Low: '#7fe3b6',
  Moderate: '#f4df5a',
  High: '#ff9d45',
  'Very high': '#ff5b3d',
  Severe: '#ff5b3d',
  Extreme: '#ff3d8b',
  'No data': '#8f9994',
  'Not applicable': '#8f9994',
};

export function bandPosition(level: string | undefined | null): number {
  return ({ Low: 10, Moderate: 30, High: 50, 'Very high': 70, Extreme: 90, Severe: 82 } as Record<string, number>)[level || ''] ?? 50;
}

const LEVEL_TIER_COLORS: Record<string, string> = {
  Low: '#7fe3b6', Moderate: '#f4df5a', High: '#ff9d45', 'Very high': '#ff5b3d', Extreme: '#ff3d8b',
};

export function tierColor(tier: Tier | string | undefined | null): string {
  const key = typeof tier === 'string' ? tier : tier?.key;
  return TIER_COLORS[key || ''] || LEVEL_TIER_COLORS[key || ''] || '#f4df5a';
}
export function levelColor(level: string): string {
  return LEVEL_COLORS[level] || '#f4df5a';
}
export function hazardColor(key: string): string {
  return HAZARD_COLORS[key] || '#f4df5a';
}

export function fmt(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const v = Number(value);
  if (Math.abs(v) >= 10000) {
    return v.toLocaleString('en-US', { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
  }
  return v.toFixed(decimals);
}

export function fmtSigned(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '';
  const v = Number(value);
  if (Math.abs(v) < 10 ** (-decimals) / 2) return (0).toFixed(decimals);
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(decimals)}`;
}

export function fmtCompact(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const v = Number(value);
  if (Math.abs(v) >= 1000) {
    return v.toLocaleString('en-US', { maximumFractionDigits: decimals });
  }
  return v.toFixed(decimals);
}

export function unitLabel(unit: string): string {
  switch (unit) {
    case 'days/yr':
      return 'days / year';
    case 'nights/yr':
      return 'nights / year';
    case 'mm/yr':
      return 'mm / year';
    case 'm vs 1995–2014':
      return 'm vs 1995–2014';
    default:
      return unit;
  }
}

export function bigDecimals(hazardKey: string): number {
  if (hazardKey === 'dry' || hazardKey === 'coastal') return 2;
  return 0;
}

/** Whether a change in a stat is in the bad direction. */
export function isWorseChange(stat: Stat): boolean {
  if (stat.delta === null || stat.delta === undefined) return false;
  if (stat.key === 'spei12') return stat.delta < 0;
  return stat.delta > 0;
}

export function rangeText(range: [number, number] | null, decimals: number): string | null {
  if (!range) return null;
  const [a, b] = range;
  if (a === null || b === null) return null;
  return `${fmt(Math.min(a, b), decimals)}–${fmt(Math.max(a, b), decimals)}`;
}

export function coords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}°${ns}, ${Math.abs(lon).toFixed(3)}°${ew}`;
}

export function scoreRounded(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return String(Math.round(Number(value)));
}

export function hazardSortValue(h: Hazard): number {
  if (h.key === 'coastal' && h.applicable === false) return -2;
  if (h.score === null || h.score === undefined) return -1;
  return h.score;
}

export function tierVerdict(tier: Tier): string {
  return tier.label;
}

export function relativeYear(year: number): string {
  const delta = year - 2026;
  if (delta <= 0) return 'now';
  return `+${delta} yr`;
}
