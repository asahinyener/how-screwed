export function tileUrl(z: number, x: number, y: number): string;
export function heights(px: ArrayLike<number>): Float32Array;
export function mayBeFeet(z: number, x: number, y: number): boolean;
export function feetToMetres(h: Float32Array, ref: Float32Array): number;
export function terrain(get: (z: number, x: number, y: number) => Promise<Float32Array>, z: number, x: number, y: number): Promise<Float32Array>;
