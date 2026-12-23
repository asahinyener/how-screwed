/** Link previews: per-place <meta> tags and a 1200×630 card, so a pasted link already tells the story. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { headline, dangerColor, dangerWord, WORLDS, at } from '../shared/story.js';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
const fontFiles = fs.readdirSync(FONT_DIR).filter((f) => f.endsWith('.ttf')).map((f) => path.join(FONT_DIR, f));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Pick a font size so a line fits the given width (Bricolage 800 averages ~0.54 em per character). */
const fit = (text, max, width) => Math.min(max, Math.floor(width / (Math.max(1, String(text).length) * 0.54)));
function wrap(text, chars) {
  const lines = [''];
  for (const w of String(text).split(' ')) {
    if ((lines.at(-1) + ' ' + w).trim().length > chars) lines.push(w); else lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim();
  }
  return lines;
}

export function cardSvg(data, scenario, year) {
  const h = headline(data, scenario, year);
  const d = data.sc[scenario];
  const now = at(data, d.overall, 2025), then = at(data, d.overall, year);
  const T = (x, y, size, fill, text, w = 800, extra = '') => `<text x="${x}" y="${y}" font-family="Bricolage${w}" font-size="${size}" fill="${fill}" ${extra}>${esc(text)}</text>`;
  // The bars are the headline number itself, coloured by that hazard's danger score.
  const series = d[h.series], scores = d[h.key], top = Math.max(...series, 1e-6);
  const bars = data.years.map((y, i) => {
    const bh = 8 + (Math.max(0, series[i] ?? 0) / top) * 232;
    return `<rect x="${748 + i * 25}" y="${470 - bh}" width="19" height="${bh}" rx="4" fill="${dangerColor(scores[i])}" opacity="${y <= year ? 1 : 0.3}"/>`;
  }).join('');
  const lines = wrap(h.detail, 34).slice(0, 3);
  const big = fit(h.big, 128, 620);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0e1214"/><rect width="1200" height="12" fill="${dangerColor(then)}"/>
  ${T(64, 104, fit(`${data.place.name}, ${year}`, 60, 640), '#f6f1e7', `${data.place.name}, ${year}`)}
  ${T(64, 146, 28, '#a9b1ad', `if the world warms ${WORLDS[scenario].temp} by 2100`, 500)}
  ${T(60, 296, big, dangerColor(Math.max(h.score, 40)), h.big)}
  ${lines.map((l, i) => T(64, 352 + i * 44, 36, '#f6f1e7', l, 500)).join('')}
  ${bars}
  ${T(748, 512, 24, '#a9b1ad', '2025', 500)}${T(1144, 512, 24, '#a9b1ad', '2100', 500, 'text-anchor="end"')}
  ${T(748, 146, 28, '#a9b1ad', 'Overall climate danger', 500)}
  ${T(748, 196, 44, dangerColor(Math.max(then, 30)), dangerWord(then))}
  ${T(64, 580, 32, '#f6f1e7', 'How cooked is your place?')}
  ${T(1144, 580, 26, '#a9b1ad', `from ${now} today to ${then} out of 100`, 500, 'text-anchor="end"')}
</svg>`;
}

const cards = new Map();
export function cardPng(data, scenario, year) {
  const key = `${data.place.lat},${data.place.lon},${data.place.name},${scenario},${year}`;
  if (cards.has(key)) return cards.get(key);
  const png = new Resvg(cardSvg(data, scenario, year), { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Bricolage500' } }).render().asPng();
  if (cards.size > 200) cards.delete(cards.keys().next().value);
  cards.set(key, png);
  return png;
}

/** Fill the social tags in index.html. `data` is null for the landing page or an uncached place. */
export function injectMeta(html, { origin, query, data, scenario, year, place }) {
  const name = data?.place.name || place;
  const h = data ? headline(data, scenario, year) : null;
  const title = h ? `${name}, ${year}: ${h.big} ${h.short}` : name ? `How cooked is ${name}?` : 'How cooked is your place?';
  const desc = h ? `${h.sentence} See your own place, year by year to 2100.` : 'Pick any place on Earth and watch what climate change does to it, year by year to 2100.';
  const image = name ? `${origin}/og.png?${query}` : `${origin}/og-default.png`;
  const url = query ? `${origin}/?${query}` : `${origin}/`;
  const tags = [
    ['property', 'og:type', 'website'], ['property', 'og:site_name', 'How Cooked?'], ['property', 'og:title', title], ['property', 'og:description', desc],
    ['property', 'og:url', url], ['property', 'og:image', image], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', title], ['name', 'twitter:description', desc], ['name', 'twitter:image', image],
  ].map(([a, k, v]) => `<meta ${a}="${k}" content="${esc(v)}" />`).join('\n    ');
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>\n    ${tags}`);
}
