/** Names of places in the reader's language, from the same geocoder as the search box. Missing ones stay as they are. */
import { getLang } from '../../shared/i18n.js';
import type { PlaceData, Sc } from '../../shared/story.js';
const known = new Map<string, string>();
const id = (n: string, la: number, lo: number) => `${getLang()}|${n}|${la.toFixed(1)}|${lo.toFixed(1)}`;
const asked = new Map<string, Promise<void>>();
function look(name: string, lat: number, lon: number) {
  const key = id(name, lat, lon);
  if (!asked.has(key)) asked.set(key, fetch(`/api/name?lang=${getLang()}&lat=${lat}&lon=${lon}&q=${encodeURIComponent(name)}`).then((r) => r.json()).then(({ name: local }) => { if (local) known.set(key, local); }).catch(() => { asked.delete(key); }));
  return asked.get(key)!;
}
/** Looks up the place and the cities its climate will resemble. Resolves true when there is something new to show. */
export async function localName(d: PlaceData, sc: Sc) {
  if (getLang() === 'en') return false;
  const todo = new Map([[d.place.name, [d.place.lat, d.place.lon]]]);
  for (const t of d.sc[sc].like) if (t?.name && !todo.has(t.name) && todo.size < 6) todo.set(t.name, [t.lat!, t.lon!]);
  await Promise.all([...todo].map(([n, [a, b]]) => look(n, a, b)));
  return true;
}
export function localNames(d: PlaceData): PlaceData {
  if (getLang() === 'en') return d;
  const say = (n: string, a: number, b: number) => known.get(id(n, a, b)) || n;
  const sc = Object.fromEntries(Object.entries(d.sc).map(([s, v]) => [s, { ...v, like: v.like.map((t) => (t?.name ? { ...t, name: say(t.name, t.lat!, t.lon!) } : t)) }])) as PlaceData['sc'];
  return { ...d, place: { ...d.place, name: say(d.place.name, d.place.lat, d.place.lon) }, sc };
}
