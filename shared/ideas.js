/** The sums behind the idea pages. Plain functions, so the replay script checks the same code the pages run. */
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
/** Straight line between the listed years. */
export function between(map, year) {
  const ys = Object.keys(map).map(Number).sort((a, b) => a - b), y = Math.max(ys[0], Math.min(ys.at(-1), year)), i = Math.max(1, ys.findIndex((v) => v >= y));
  return map[ys[i - 1]] + ((map[ys[i]] - map[ys[i - 1]]) * (y - ys[i - 1])) / (ys[i] - ys[i - 1]);
}
export const span = (record, series, from, to) => record[series].slice(Math.max(0, from - record.first), to - record.first + 1);
export const average = (record, series, from, to) => mean(span(record, series, from, to));

/**
 * How unusual a temperature is at one place: in how many years out of 20 did the hottest day reach it?
 * Past and present are counted from the record. The future takes the last 20 years and adds the models' extra heat.
 * offset lines the record's 25 km average up with the weather service's reading for this spot.
 */
export function rarity(temp, { record, hotterBy }, offset = 0, year = new Date().getFullYear()) {
  const last = Math.min(year - 1, record.first + record.txx.length - 1), hit = (a, add = 0) => Math.round((a.filter((x) => x + offset + add >= temp).length / a.length) * 20);
  const now = span(record, 'txx', 2006, 2025), later = (y) => hit(now, between(hotterBy, y));
  let normal = null; for (let y = 2026; y <= 2100 && !normal; y++) if (later(y) >= 10) normal = y;
  const before = span(record, 'txx', record.first, last), past = hit(span(record, 'txx', 1961, 1980)), recent = hit(span(record, 'txx', last - 19, last)), top = Math.max(...before) + offset;
  const kind = temp > top + 0.3 ? 'record' : recent <= 4 ? 'rare' : recent >= 18 && past >= 16 ? 'usual' : past <= 6 && recent >= 10 ? 'changed' : 'hot';
  return { past, recent, in2060: later(2060), in2090: later(2090), normal, kind, top: Math.round(top * 10) / 10, typical: Math.round((mean(span(record, 'txx', last - 19, last)) + offset) * 10) / 10 };
}
/** Is it hot enough to act on? High for this place, or a hot day with a night that does not cool. */
export const heatAlert = (day, typical) => day.max >= 40 || (day.max >= 30 && day.max >= typical - 1.5) || (day.max >= 32 && day.min >= 21);
