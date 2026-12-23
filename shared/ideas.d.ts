export interface HeatRecord { first: number; hd30: number[]; tr: number[]; txx: number[] }
export type Series = 'hd30' | 'tr' | 'txx';
export interface Heat { record: HeatRecord; hotterBy: Record<string, number>; change: Record<'ssp126' | 'ssp245' | 'ssp585', Record<Series, Record<string, number>>> }
export interface Rarity { past: number; recent: number; in2060: number; in2090: number; normal: number | null; kind: 'record' | 'rare' | 'usual' | 'changed' | 'hot'; top: number; typical: number }
export function between(map: Record<string, number>, year: number): number;
export function span(r: HeatRecord, s: Series, from: number, to: number): number[];
export function average(r: HeatRecord, s: Series, from: number, to: number): number;
export function rarity(temp: number, h: Pick<Heat, 'record' | 'hotterBy'>, offset?: number, year?: number): Rarity;
export function heatAlert(day: { max: number; min: number }, typical: number): boolean;
