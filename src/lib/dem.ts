/** Terrain heights for the map and the video, with US tiles stored in feet converted (see shared/terrain.js). */
import { heights, mayBeFeet, terrain, tileUrl } from '../../shared/terrain.js';

type Pic = [HTMLCanvasElement, CanvasRenderingContext2D];
const sheet = (): Pic => { const c = document.createElement('canvas'); c.width = c.height = 256; return [c, c.getContext('2d', { willReadFrequently: true })!]; };
const seen = new Map<string, Promise<Float32Array>>(); // neighbouring tiles share the same zoom-11 reference
const get = (z: number, x: number, y: number) => {
  const url = tileUrl(z, x, y);
  let p = seen.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`terrain ${r.status}`);
      const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), [, g] = sheet();
      g.drawImage(im, 0, 0); im.close();
      return heights(g.getImageData(0, 0, 256, 256).data);
    });
    if (seen.size > 60) seen.delete(seen.keys().next().value!);
    seen.set(url, p); p.catch(() => seen.delete(url));
  }
  return p.then((h) => h.slice());
};
/** A terrain tile as a picture in the usual "terrarium" colours. */
export async function demTile(z: number, x: number, y: number): Promise<HTMLCanvasElement> {
  const h = await terrain(get, z, x, y), [c, g] = sheet(), im = g.createImageData(256, 256);
  for (let i = 0; i < h.length; i++) { const v = Math.round((h[i] + 32768) * 256); im.data[i * 4] = v >> 16; im.data[i * 4 + 1] = (v >> 8) & 255; im.data[i * 4 + 2] = v & 255; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0); return c;
}
/** MapLibre protocol "dem://z/x/y": repaired where needed, untouched elsewhere. */
export async function demProtocol({ url }: { url: string }, stop: AbortController): Promise<{ data: ArrayBuffer }> {
  const [z, x, y] = url.replace('dem://', '').split('/').map(Number);
  if (!mayBeFeet(z, x, y)) { const r = await fetch(tileUrl(z, x, y), { signal: stop.signal }); if (!r.ok) throw new Error(`terrain ${r.status}`); return { data: await r.arrayBuffer() }; }
  const c = await demTile(z, x, y), b = await new Promise<Blob | null>((f) => c.toBlob(f));
  if (!b) throw new Error('terrain');
  return { data: await b.arrayBuffer() };
}
