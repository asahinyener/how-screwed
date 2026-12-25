export type Sc = 'ssp126' | 'ssp245' | 'ssp370' | 'ssp585';
export type Series = (number | null)[];
export interface Twin { none?: boolean; name?: string; country?: string; cc?: string; lat?: number; lon?: number; fit?: number; km?: number }
export interface PlaceData {
  place: { name: string; country: string; cc: string; lat: number; lon: number; elevation: number | null; coastKm: number | null; coastal: boolean };
  years: number[];
  base: Record<string, number | null>;
  sc: Record<Sc, Record<string, Series> & { like: (Twin | null)[] }>;
  river: string | null;
  storm: { any: number; major: number; score: number } | null;
  seaFlood: { rp100: number; scale: number; cyclone?: boolean } | null;
  observed: { y: number; max: number; tas: number; d30: number; d35: number; tr: number; rx1: number }[];
  events: { radiusKm: number; total: number; byType: Record<string, number>; closest: { type: string; title: string; date: string; km: number; lat: number; lon: number } | null; recent: { type: string; title: string; date: string; km: number; url: string }[] };
  anchored: boolean;
  missing: { water: boolean; observed: boolean };
}
export interface Fact { key: 'heat' | 'water' | 'dry' | 'wet' | 'coast' | 'fire' | 'flood' | 'storm'; title: string; series: string | null; score: number; big: string; short: string; detail: string; was: string; more: string | null; T?: number; often?: number }
export const WORLDS: Record<Sc, { temp: string; name: string; code: string; blurb: string }>;
export const NOW: number;
export function dangerRgb(v: number | null): [number, number, number];
export function dangerColor(v: number | null): string;
export function dangerWord(v: number): string;
export function at(d: PlaceData, s: Series, year: number, digits?: number): number;
export function nearest<T>(d: PlaceData, s: T[], year: number): T;
export function facts(d: PlaceData, sc: Sc, year: number): Fact[];
export function twin(d: PlaceData, sc: Sc, year: number): Twin | null;
export function headline(d: PlaceData, sc: Sc, year: number): Fact & { series: string; sentence: string; mark: string };
export interface Moment { year: number; key: Fact['key'] | 'twin'; score: number; big: string; text: string; note: string | null; when: 'past' | 'now' | 'future'; twin?: Twin; at?: { lat: number; lon: number } }
export function timeline(d: PlaceData, sc: Sc, max?: number): Moment[];
export const BANDS: string[];
export const TITLE: Record<Fact['key'], string>;
export const EVENT_WORD: Record<string, string>;
export function dangerLabel(v: number): string;
export interface Part { key: Fact['key']; title: string; with: string | null; score: number; weight: number; points: number }
export function why(d: PlaceData, sc: Sc, year: number): Part[];
export interface Reasons { rows: { label: string; then: string; now: string; hint?: string }[]; since: string; today: number; sources: { name: string; url: string }[] }
export function reasons(d: PlaceData, sc: Sc, year: number, key: Fact['key']): Reasons;
export function share(v: number): string;
export interface LifeItem { key: Fact['key']; rank: number; score: number; big: string; text: string; was: string | null }
export function life(d: PlaceData, sc: Sc, year: number, max?: number): LifeItem[];
export function endings(d: PlaceData, sc: Sc, year?: number): { text: string; title: string; fast: { value: number; label: string }; worst: { value: number; label: string }; all: Record<Sc, { value: number; label: string }> };
export function shareLine(d: PlaceData, sc: Sc, year: number): string;
export const MEANS: Record<Fact['key'], string>;
export const MAP_SHOWS: Record<string, string>;
