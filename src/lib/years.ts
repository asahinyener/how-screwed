/** Shared slider/timeline year bounds. 2020–current year is observed history; later years are projections. */
export const YEAR_MIN = 2020;
export const YEAR_MAX = 2100;
export const PROJECTION_START_YEAR = 2025;
/** Fallback observed-history end; server /api/meta and report.meta carry the live value (2026 today). */
export const FALLBACK_HISTORY_END_YEAR = 2026;

export function clampYear(year: number): number {
  const y = Math.round(Number(year));
  if (!Number.isFinite(y)) return 2060;
  return Math.max(YEAR_MIN, Math.min(YEAR_MAX, y));
}

export function isObservedYear(year: number, historyEndYear = FALLBACK_HISTORY_END_YEAR): boolean {
  return Number(year) >= YEAR_MIN && Number(year) <= historyEndYear;
}
