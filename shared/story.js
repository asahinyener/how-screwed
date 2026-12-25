/**
 * Plain-language story logic shared by the browser (panel, clip) and the server (link previews),
 * so the number a friend sees in a shared card is always the number in the app.
 */

import { country, k, num, pct as per, t } from './i18n.js';

/** Emissions pathways named by where they lead. `code` stays visible for experts. */
export const WORLDS = {
  ssp126: { temp: '1.8°C', name: k('Fast cuts'), code: 'SSP1-2.6', blurb: k('Emissions fall fast from now and reach net zero in the 2070s.') },
  ssp245: { temp: '2.7°C', name: k('Current path'), code: 'SSP2-4.5', blurb: k('Roughly where policies in place today lead.') },
  ssp370: { temp: '3.6°C', name: k('Backsliding'), code: 'SSP3-7.0', blurb: k('Countries turn inward and climate action stalls.') },
  ssp585: { temp: '4.4°C', name: k('Worst case'), code: 'SSP5-8.5', blurb: k('Fossil fuel use keeps growing. Considered unlikely now, but not impossible.') },
};

const STOPS = [[0, [38, 96, 98]], [20, [74, 142, 118]], [34, [226, 196, 92]], [48, [242, 145, 58]], [62, [232, 72, 50]], [78, [208, 32, 98]], [100, [176, 62, 220]]];
/** Danger colour as [r,g,b]. */
export function dangerRgb(v) {
  const x = Math.max(0, Math.min(100, Number(v) || 0));
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i], [a, ca] = STOPS[i - 1];
    if (x <= b) return ca.map((c, k) => Math.round(c + ((cb[k] - c) * (x - a)) / (b - a)));
  }
  return STOPS.at(-1)[1];
}
export const dangerColor = (v) => `rgb(${dangerRgb(v).join(',')})`;
const band = (v) => (v < 20 ? 0 : v < 40 ? 1 : v < 60 ? 2 : v < 80 ? 3 : 4);
export const BANDS = [k('Low'), k('Moderate'), k('High'), k('Very high'), k('Extreme')];
export const dangerWord = (v) => t(BANDS[band(v)]);
export const dangerLabel = (v) => t([k('Low danger'), k('Moderate danger'), k('High danger'), k('Very high danger'), k('Extreme danger')][band(v)]);

/** Linear read of a 5-yearly series at any year. */
export function at(data, series, year, digits = 0) {
  const ys = data.years;
  const x = Math.max(ys[0], Math.min(ys.at(-1), year));
  const i = Math.min(ys.length - 2, Math.floor((x - ys[0]) / 5));
  const a = series[i], b = series[i + 1];
  if (a === null || a === undefined || b === null || b === undefined) return a ?? b ?? null;
  const v = a + ((b - a) * (x - ys[i])) / 5;
  return Math.round(v * 10 ** digits) / 10 ** digits;
}
/** Values that are objects (climate twins): take the nearest 5-year step. */
export const nearest = (data, series, year) => series[Math.max(0, Math.min(series.length - 1, Math.round((year - data.years[0]) / 5)))];

/** This year: where "today" sits on every scale. */
export const NOW = Math.max(2025, Math.min(2100, new Date().getFullYear()));
const n = (v) => num(Math.round(v));
const n1 = (v) => (Math.abs(v) < 10 && v % 1 ? num(v, 1) : n(v));
const days = (v) => t('{n} days', { n: n1(v), count: v });
const deg = (v) => `${Math.round(v)}°C`;
export const TITLE = { heat: k('Heat'), water: k('Water supply'), dry: k('Drought'), wet: k('Downpours'), coast: k('Rising sea'), fire: k('Wildfire'), flood: k('River floods'), storm: k('Hurricanes') };
const RIVER = { Low: [k('Low'), '<1'], 'Low - Medium': [k('Low to medium'), '1–2'], 'Medium - High': [k('Medium to high'), '2–6'], High: [k('High'), '6–10'], 'Extremely High': [k('Extremely high'), '>10'] };
const updown = (v) => (v === 0 ? per('±0') : `${v > 0 ? '+' : '−'}${per(Math.abs(v))}`);

/** 59%, but 5.7× once it passes everything that rain refills. */
export const share = (v) => (v > 105 ? `${num(v / 100, 1)}×` : per(n(v)));
/** Water use in litres people can picture: the part of 10 litres that is taken, or that rain does not replace. */
const litres = (v) => ({ big: t('{n} of 10 litres', { n: Math.max(1, Math.min(10, Math.round(v > 105 ? 10 * (1 - 100 / v) : v / 10))) }) });

/** The heat number for this place: days past a temperature people know, or the hottest day where such days are rare. Fixed per place and future. */
function heatUnit(data, scenario) {
  const v = (x) => at(data, data.sc[scenario][x] || [], 2070, 1) ?? 0;
  return v('hd40') >= 10 ? 40 : v('hd35') >= 15 ? 35 : v('hd30') >= 10 ? 30 : null;
}

/**
 * Every hazard as a fact a non-expert can repeat: one number, what it was, one sentence.
 * Ordered by how bad each gets by 2100.
 */
export function facts(data, scenario, year) {
  const s = data.sc[scenario], b = data.base;
  const v = (x, d = 0) => at(data, s[x], year, d);
  const out = [], add = (key, f) => out.push({ key, title: t(TITLE[key]), score: v(key), ...f });
  if (v('heat') !== null) {
    const T = heatUnit(data, scenario), txx = v('txx', 1), more = t('This counts air temperature in the shade. Humidity can make it feel hotter.');
    if (T) add('heat', { series: `hd${T}`, big: days(v(`hd${T}`, 1)), short: t('above {t}°C a year', { t: T }), detail: t('above {t}°C a year', { t: T }), was: t('{v} around 2000', { v: days(b[`hd${T}`] ?? 0) }), more, T });
    else if (txx !== null) add('heat', { series: 'txx', big: deg(txx), short: t('on the hottest day of the year'), detail: t('on the hottest day of the year'), was: t('{v} around 2000', { v: deg(b.txx) }), more });
  }
  const pct = v('waterPct');
  if (v('water') !== null && pct !== null) add('water', { series: 'waterPct', ...litres(pct), short: pct > 105 ? t('used here are not refilled by rain') : t('that rain refills here are taken'), detail: pct > 105 ? t('used here are not refilled by rain') : t('that rain refills here are taken'), was: t('taken: {v} of what rain refills', { v: share(pct) }), more: t('Part of it flows back after use, for example from power plants. The rating counts everything that is taken.') });
  const spei = v('spei12', 2), cdd = v('cdd');
  if (v('dry') !== null) add('dry', { series: 'dry', big: spei <= -1.5 ? t('Severe drought') : spei <= -1 ? t('Drought') : spei <= -0.5 ? t('Drier') : t('Little change'), short: t('in an ordinary year'), detail: t('in an ordinary year, by past standards'), was: t('longest dry spell {a} days, it was {b}', { a: n(cdd), b: n(b.cdd) }), more: t('Hotter air pulls more water out of the soil, even where rain does not change.') });
  const rx = v('rx1day'), up = (x) => (b[x] ? Math.round(((v(x) - b[x]) / b[x]) * 100) : 0);
  if (v('wet') !== null && rx !== null) add('wet', { series: 'rx1day', big: `${n(rx)} mm`, short: t('on the wettest day'), detail: t('of rain on the wettest day of the year'), was: t('{v} around 2000', { v: `${n(b.rx1day)} mm` }), more: t('City drains are usually sized for the rain of the past.') });
  if (data.place.coastal && v('coast') !== null) {
    const sea = v('sea', 2), high = v('seaHigh', 2), km = v('floodKm', 1), yrs = v('floodYears', 1), cm = (x) => `+${Math.round(x * 100)} cm`;
    if ((s.floodKm.at(-1) ?? 0) >= 0.3 && yrs !== null) add('coast', { series: 'sea', big: yrs <= 1.5 ? t('Every year') : t('Every {n} years', { n: Math.round(yrs) }), short: t('for a 1-in-100-year flood'), detail: t('the sea could reach what used to be a once-in-100-years flood'), was: t('sea {a}, or {b} if ice melts faster', { a: cm(sea), b: cm(high) }), more: `${t('About {km} km² of shore within 10 km lies below that flood. Sea walls are not counted: they can hold water back if they are kept up and raised.', { km: n1(km) })}${data.seaFlood?.cyclone ? ` ${t('A direct hurricane hit can push the sea much higher.')}` : ''}`, often: yrs });
    else add('coast', { series: 'sea', big: cm(sea), short: t('higher sea'), detail: t('sea-level rise at this coast'), was: t('{v} if ice melts faster', { v: cm(high) }), more: t('This point is {h} m above the sea and {km} km from the coast. Floods come first during storms.', { h: data.place.elevation ?? '?', km: data.place.coastKm }) });
  }
  const fire = v('fire'), fires = data.events?.byType?.wildfire || 0;
  if (fire !== null && (Math.max(...s.fire) >= 20 || fires)) add('fire', { series: 'fire', big: dangerWord(fire), short: t('wildfire weather'), detail: t('danger from heat, dry air and long dry spells'), was: t('large fires within {km} km since 2020: {n}', { km: data.events?.radiusKm ?? 150, n: fires }), more: t('Counts weather only. Wind, sparks and how land is managed decide whether a fire starts.') });
  if (data.river && v('flood') !== null) { const r = RIVER[data.river] || [data.river, '?']; add('flood', { series: 'rx5day', big: t(r[0]), short: t('river-flood risk'), detail: t('river-flood risk: {p} in 1,000 people here are flooded in a typical year', { p: r[1] }), was: t('heaviest 5-day rain {v} by {year}', { v: updown(up('rx5day')), year }), more: t('The risk rating is for the whole river basin, not one street.') }); }
  if (data.storm) { const every = (p) => t('Every {n} years', { n: Math.round(100 / p) }), { any, major } = data.storm; add('storm', { series: 'storm', big: any >= 60 ? t('Every year') : any >= 0.5 ? every(any) : per(any), short: t('a hurricane on average'), detail: t('a hurricane-strength storm here on average, by mid-century'), was: major >= 0.5 ? t('Every {n} years a major one', { n: Math.round(100 / major) }) : t('{v} for a major one', { v: per(major) }), more: t('Warmer seas make the strongest storms stronger and wetter, and they arrive on a higher sea.') }); }
  // Rows keep their place while the years play.
  const end = (x) => s[x]?.at(-1) ?? 0;
  return out.sort((x, y) => end(y.key) - end(x.key));
}

// Same rule as server/scoring.js: dangers with one cause are paired, then the worst counts most.
const PAIRS = [['heat'], ['dry', 'fire'], ['wet', 'flood'], ['water'], ['coast'], ['storm']], WEIGHTS = [0.55, 0.3, 0.15];
/** How the overall score adds up: the dangers that count, the share of each, and the points each one brings. */
export function why(data, scenario, year) {
  const s = data.sc[scenario], v = (x) => at(data, s[x] || [], year, 1);
  const parts = PAIRS.map((ks) => {
    const l = ks.filter((x) => v(x) !== null).sort((a, b) => v(b) - v(a)); if (!l.length) return null;
    const hi = v(l[0]), lo = l[1] ? v(l[1]) : 0;
    return { key: l[0], title: t(TITLE[l[0]]), with: l[1] && lo >= 5 ? t(TITLE[l[1]]) : null, score: hi + 0.25 * lo * (1 - hi / 100) };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3);
  const sum = parts.reduce((a, _, i) => a + WEIGHTS[i], 0) || 1;
  return parts.map((p, i) => ({ ...p, weight: Math.round((WEIGHTS[i] / sum) * 100), points: (WEIGHTS[i] / sum) * p.score }));
}

export const SOURCE = {
  climate: { name: 'NASA NEX-GDDP-CMIP6, World Bank', url: 'https://climateknowledgeportal.worldbank.org/' },
  water: { name: 'WRI Aqueduct 4.0', url: 'https://www.wri.org/aqueduct' },
  sea: { name: 'IPCC AR6', url: 'https://doi.org/10.5281/zenodo.6382554' },
  surge: { name: 'Kirezci et al.', url: 'https://doi.org/10.26188/25874179.v1' },
  storm: { name: 'CHAZ', url: 'https://doi.org/10.1002/2017MS001186' },
};
/** The measurements behind one danger's score, then and now, and where to look them up. */
export function reasons(data, scenario, year, key) {
  const s = data.sc[scenario], b = data.base, v = (x, d = 1) => at(data, s[x] || [], year, d);
  const row = (label, x, f, hint) => (v(x) === null ? null : { label: t(label), then: b[x] === null || b[x] === undefined ? '–' : f(b[x]), now: f(v(x)), hint: hint && t(hint) });
  const d = (x) => n1(x), C = (x) => `${num(x, 1)}°C`, mm = (x) => `${n(x)} mm`, one = (label, now, then = '–') => ({ label: t(label), then, now });
  const src = { heat: ['climate'], dry: ['climate'], fire: ['climate'], wet: ['climate'], water: ['water'], flood: ['water', 'climate'], coast: ['sea', 'surge'], storm: ['storm'] }[key].map((x) => SOURCE[x]);
  const rows = {
    heat: () => [row(k('Days above 30°C'), 'hd30', d), row(k('Days above 35°C'), 'hd35', d), row(k('Hottest day of the year'), 'txx', C), row(k('Nights that stay above 20°C'), 'tr', d), row(k('Days that are extreme for this place'), 'tx95p', d, k('Hotter than 95 of 100 days here around 2000.')), row(k('Days in long hot spells'), 'wsdi', d, k('Six or more unusually hot days in a row.'))],
    dry: () => [row(k('Longest dry spell, days'), 'cdd', d), row(k('Rain in a year'), 'pr', mm), row(k('Dryness index'), 'spei12', (x) => num(x, 1), k('0 is a normal year in the past. Below −1 is a drought.'))],
    fire: () => [row(k('Hottest day of the year'), 'txx', C), row(k('Longest dry spell, days'), 'cdd', d), row(k('Dryness index'), 'spei12', (x) => num(x, 1), k('0 is a normal year in the past. Below −1 is a drought.')), one(k('Large fires nearby since 2020'), n(data.events?.byType?.wildfire || 0))],
    wet: () => [row(k('Rain on the wettest day'), 'rx1day', mm), row(k('Rain in the wettest 5 days'), 'rx5day', mm), row(k('Rain from very heavy days in a year'), 'r95p', mm)],
    flood: () => [one(k('Flooded in a typical year, per 1,000 people'), (RIVER[data.river] || ['', '?'])[1]), row(k('Rain in the wettest 5 days'), 'rx5day', mm)],
    water: () => [one(k('Share of renewable water taken'), share(v('waterPct')), share(at(data, s.waterPct, NOW))), one(k('High stress starts at'), per(40), per(40))],
    coast: () => [one(k('Sea-level rise'), `+${Math.round(v('sea', 2) * 100)} cm`, '0'), one(k('If ice melts faster'), `+${Math.round(v('seaHigh', 2) * 100)} cm`, '0'), v('floodYears') === null ? null : one(k('Years between 1-in-100-year floods'), n1(v('floodYears')), '100'), v('floodKm') === null ? null : one(k('Low shore within 10 km, km²'), n1(v('floodKm')))],
    storm: () => (data.storm ? [one(k('Hurricane chance each year'), per(data.storm.any)), one(k('Major hurricane chance each year'), per(data.storm.major))] : []),
  }[key]().filter(Boolean);
  return { rows, since: key === 'water' ? String(NOW) : t('Around 2000'), today: at(data, s[key], NOW), sources: src };
}

/** City whose recent climate is closest to this place in `year`; null when it has not moved noticeably. */
export function twin(data, scenario, year) {
  const t = nearest(data, data.sc[scenario].like, year);
  if (!t) return null;
  if (t.none) return { none: true };
  return t.km < 150 ? null : t;
}

/**
 * The one line worth sharing. Heat change is preferred over water stress because it is what
 * changes between today and `year`; water stress is often already high today.
 */
export function headline(data, scenario, year) {
  // The danger is chosen by where it stands in 2070, so the sentence stays put and only its numbers move.
  const all = facts(data, scenario, year), fs = facts(data, scenario, 2070).filter((f) => !['fire', 'flood', 'storm', 'water'].includes(f.key));
  const now = Object.fromEntries(facts(data, scenario, NOW).map((f) => [f.key, f.score]));
  const lead = fs.map((f) => ({ f, w: f.score + Math.max(0, f.score - (now[f.key] ?? 0)) - (f.key === 'dry' ? 25 : 0) })).sort((a, b) => b.w - a.w)[0]?.f || fs[0];
  const pick = all.find((f) => f.key === lead.key) || lead;
  const place = data.place.name, p = { year, place }, was = pick.was;
  const now0 = year <= NOW; // the past and present are stated, only the future "could"
  const say = (s, mark, more = {}) => ({ mark, sentence: t(s, { ...p, big: mark, ...more }) });
  const b = data.base, line = pick.key === 'heat' ? (pick.T ? say(now0 ? k('{place} now has {big} a year above {t}°C. It was {was} around 2000.') : k('By {year}, {place} could have {big} a year above {t}°C. It was {was} around 2000.'), pick.big, { t: pick.T, was: days(b[pick.series] ?? 0) }) : say(now0 ? k('The hottest day of the year in {place} now reaches {big}. It was {was} around 2000.') : k('By {year}, the hottest day of the year in {place} could reach {big}. It was {was} around 2000.'), pick.big, { was: deg(b.txx) }))
    : pick.key === 'coast' ? (pick.often === undefined ? say(now0 ? k('The sea at {place} is now {big} higher than around 2005.') : k('By {year}, the sea at {place} could be {big} higher than around 2005.'), pick.big.replace('+', '')) : say(now0 ? k('A sea flood that hit {place} once in 100 years now comes {big}.') : k('By {year}, a sea flood that hit {place} once in 100 years could come {big}.'), pick.often <= 1.5 ? t('every year or more often') : t('every {n} years', { n: Math.round(pick.often) })))
    : pick.key === 'wet' ? say(now0 ? k('The wettest day of the year in {place} now brings {big} of rain. It was {was} around 2000.') : k('By {year}, the wettest day of the year in {place} could bring {big} of rain. It was {was} around 2000.'), pick.big, { was: `${n(b.rx1day)} mm` })
    : say(now0 ? k('An ordinary year in {place} now looks like this by past standards: {big}.') : k('By {year}, an ordinary year in {place} could look like this by past standards: {big}.'), pick.big);
  return { ...pick, was, ...line };
}

/** What a friend reads next to the link: one short sentence in people's units. Always about the future. */
export function shareLine(data, scenario, year) {
  const h = headline(data, scenario, year), p = { year, place: data.place.name, big: h.mark, t: h.T };
  return h.key === 'heat' ? (h.T ? t('{place} could have {big} a year above {t}°C by {year}.', p) : t('The hottest day of the year in {place} could reach {big} by {year}.', p))
    : h.key === 'wet' ? t('The wettest day of the year in {place} could bring {big} of rain by {year}.', p) : h.sentence;
}

/** What each danger does to people. Fixed sentences, so nothing jumps while the years play. */
export const MEANS = {
  heat: k('Work, sport and sleep get harder. Older people, babies and outdoor workers are hit first.'),
  water: k('Limits on water use and higher bills get more likely, most of all in dry years.'),
  dry: k('Gardens and harvests suffer, and food can get more expensive.'),
  wet: k('Streets and cellars flood when the drains cannot keep up.'),
  coast: k('The sea reaches homes, roads and drains near the shore more often.'),
  fire: k('Smoke in the air, and days when you must be ready to leave.'),
  flood: k('Homes and roads near the river can go under water.'),
  storm: k('Roofs torn off, days without power, and sea water pushed inland.'),
};
/** What the colours of each map layer show. */
export const MAP_SHOWS = {
  overall: k('All dangers together. The worst ones count most.'),
  heat: k('Hot days and warm nights, scored from what people can bear.'),
  sea: k('Coasts that a rising sea can flood.'),
  fire: k('How often the weather is hot and dry enough for big fires.'),
  dry: k('How dry an ordinary year gets, compared with the past.'),
  wet: k('How heavy the heaviest rain of the year gets.'),
  flood: k('How many people rivers flood, and how much heavier the rain gets.'),
  storm: k('How likely a hurricane is in any one year.'),
  water: k('How much of the water that rain refills is already being used.'),
  events: k('Floods, fires, storms, droughts and heatwaves since 2020. Tap a dot for its source.'),
};

const GROW = 18; // years a child takes to grow up
/**
 * What the numbers mean for a day, a home and a childhood here. Sudden dangers come first, slow pressures last.
 * Chances over a childhood treat each year as independent: 1 − Π(1 − yearly chance).
 */
export function life(data, scenario, year, max = 5) {
  const s = data.sc[scenario], b = data.base, v = (x, d = 1) => at(data, s[x] || [], year, d), end = (x) => s[x]?.at(-1) ?? 0, out = [];
  const peak = (x) => Math.max(...(s[x] || [0]).map((q) => q ?? 0)); // the same rows in every year: only their numbers change
  const add = (key, rank, score, big, text, was) => out.push({ key, rank, score, big, text, was: was ? t('{v} around 2000', { v: was }) : null });
  const chance = (yearly) => { let safe = 1; for (let i = 0; i < GROW; i++) safe *= 1 - Math.min(1, yearly(Math.min(2100, year + i))); return 1 - safe; };
  const odds = (p) => (p > 0.95 ? t('Almost certain') : p < 0.095 ? per(Math.max(1, Math.round(p * 100))) : t('{n} in 10', { n: Math.round(p * 10) }));
  if (data.storm?.any >= 1) add('storm', 130, v('storm'), odds(chance(() => data.storm.any / 100)), t('chance of a hurricane here while a child born in {year} grows up', { year }));
  if (data.seaFlood && end('floodKm') >= 0.3 && v('floodYears') !== null) add('coast', 60 + end('coast'), v('coast'), odds(chance((y) => 1 / Math.max(1, at(data, s.floodYears, y, 2)))), t('chance of a sea flood that used to come once in 100 years, while a child born in {year} grows up', { year }));
  if (data.events?.total) add(EVENT_KEY[Object.entries(data.events.byType).sort((x, y) => y[1] - x[1])[0][0]], 110, 60, n(data.events.total), `${t('major disasters within {km} km since 2020', { km: data.events.radiusKm })} (${Object.keys(data.events.byType).map((x) => t(EVENT_WORD[x])).join(', ')})`);
  if (['High', 'Extremely High', 'Medium - High'].includes(data.river)) add('flood', 75 + end('flood') / 2, v('flood'), RIVER[data.river][1], t('of 1,000 people here are flooded by rivers in a typical year'));
  const T = heatUnit(data, scenario);
  if (T) add('heat', 100, v('heat'), days(v(`hd${T}`)), t({ 30: k('a year above 30°C: classrooms and offices without cooling get hard to bear'), 35: k('a year above 35°C: hard work and sport outside at midday get dangerous'), 40: k('a year above 40°C: staying outside for long is dangerous for anyone') }[T]), days(b[`hd${T}`] ?? 0));
  else if (v('txx') !== null) add('heat', 60, v('heat'), deg(v('txx')), t('on the hottest day of the year'), deg(b.txx));
  const nights = (x) => t('{n} nights', { n: n(x), count: Math.round(x) });
  if (peak('tr') >= (b.tr ?? 0) + 5) add('heat', 85, v('heat'), nights(v('tr')), t('a year stay above 20°C: hard to sleep without cooling'), nights(b.tr ?? 0));
  if (peak('fire') >= 40) add('fire', 45 + end('fire') / 2, v('fire'), `${t(TITLE.fire)}: ${dangerWord(v('fire'))}`, t('smoke in the air, and days when you must be ready to leave'));
  const tubs = (x) => t('{n} bathtubs', { n: Math.round((x * 100) / 150), count: Math.round((x * 100) / 150) }); // 1 mm on a 100 m² roof is 100 litres; a tub holds 150
  if (peak('rx1day') >= 8) add('wet', 40 + end('wet') / 2, v('wet'), tubs(v('rx1day')), t('of rain on one house roof on the wettest day of the year'), tubs(b.rx1day));
  const pct = v('waterPct', 0);
  if (peak('waterPct') >= 40) add('water', 35, v('water'), litres(pct).big, pct > 105 ? t('used here are not refilled by rain: limits and higher bills get more likely') : t('that rain refills here are taken: a dry year can bring limits on water use'));
  const weeks = (x) => t('{n} weeks', { n: Math.round(x / 7), count: Math.round(x / 7) });
  if (peak('cdd') >= Math.max(28, b.cdd + 3)) add('dry', 30, v('dry'), weeks(v('cdd')), t('without real rain at a stretch: hard on gardens, crops and food prices'), weeks(b.cdd));
  return out.sort((x, y) => y.rank - x.rank).slice(0, max);
}

/** The two ends of the century, in the headline's own unit. */
export function endings(data, scenario, year = 2100) {
  const h = headline(data, scenario, year), f = (x) => { const v = at(data, data.sc[x][h.series] || [], year, 2) ?? 0; return { value: v, label: h.series.startsWith('hd') ? days(v) : h.series === 'txx' ? deg(v) : h.series === 'sea' ? `+${Math.round(v * 100)} cm` : h.series === 'rx1day' ? `${n(v)} mm` : `${Math.round(v)}/100` }; };
  if (h.often !== undefined) { const g = (x) => { const y = at(data, data.sc[x].floodYears, year, 1) ?? 100; return { value: 100 / Math.max(1, y), label: y <= 1.5 ? t('Every year') : t('Every {n} years', { n: Math.round(y) }) }; }; return { text: h.detail, title: h.title, fast: g('ssp126'), worst: g('ssp585'), all: Object.fromEntries(Object.keys(WORLDS).map((x) => [x, g(x)])) }; }
  return { text: h.series === 'sea' ? t('sea-level rise at this coast') : h.short, title: h.title, fast: f('ssp126'), worst: f('ssp585'), all: Object.fromEntries(Object.keys(WORLDS).map((x) => [x, f(x)])) };
}

const MONTHS = [[14, k('Two weeks')], [21, k('Three weeks')], [30, k('A month')], [60, k('Two months')], [90, k('Three months')], [120, k('Four months')], [180, k('Six months')], [240, k('Eight months')], [300, k('Ten months')]];
const EVENT_KEY = { wildfire: 'fire', flood: 'flood', drought: 'dry', cyclone: 'storm', heat: 'heat' };
export const EVENT_WORD = { wildfire: k('Wildfire'), flood: k('Flood'), drought: k('Drought'), cyclone: k('Storm'), heat: k('Heatwave') };

/**
 * What happens here, in order: what already hit, what is dangerous today, then the years each danger crosses a line
 * people can picture. Years are the first five-year step past the line, so they read as "by 2045", never a forecast date.
 * Returns 3 to `max` moments: { year, key, score, big, text, note, when: 'past'|'now'|'future', twin? }.
 */
export function timeline(data, scenario, max = 6) {
  const s = data.sc[scenario], b = data.base, ys = data.years, name = data.place.name, future = [];
  const cross = (k, test) => { const i = (s[k] || []).findIndex((v) => v !== null && v !== undefined && test(v)); return i > 0 ? i : -1; };
  const add = (i, key, big, text, note, extra) => { if (i > 0) future.push({ year: ys[i], key, score: s[key === 'twin' ? 'overall' : key]?.[i] ?? 0, big, text, note, when: 'future', ...extra }); };
  // Count days past a temperature people know where they are rising; otherwise days that are extreme for this place.
  const hot = [40, 35, 30].find((T) => MONTHS.some(([d]) => cross(`hd${T}`, (v) => v >= d) > 0));
  for (const [d, word] of MONTHS) if (hot) add(cross(`hd${hot}`, (v) => v >= d), 'heat', t(word), t('above {t}°C a year', { t: hot }), t('{v} around 2000', { v: days(b[`hd${hot}`] ?? 0) }));
    else if (d >= 30) add(cross('tx95p', (v) => v >= d), 'heat', t(word), t('of days that were rare heat here around 2000'), t('{v} around 2000', { v: days(18) }));
  const flood = t('the sea could reach what used to be a once-in-100-years flood'), walls = t('If sea walls do not hold it back');
  if (data.seaFlood && (s.floodKm?.at(-1) ?? 0) >= 0.3) {
    for (const y of [50, 20, 10, 5]) add(cross('floodYears', (v) => v <= y), 'coast', t('Every {n} years', { n: y }), flood, walls);
    add(cross('floodYears', (v) => v <= 1), 'coast', t('Every year'), flood, walls);
  } else if (data.place.coastal) for (const m of [0.25, 0.5, 1]) add(cross('sea', (v) => v >= m), 'coast', `+${m * 100} cm`, t('sea-level rise at this coast'), null);
  add(cross('waterPct', (v) => v >= 40), 'water', t('{n} of 10 litres', { n: 4 }), t('of the water that rain refills here is taken: high stress'), null);
  add(cross('waterPct', (v) => v >= 100), 'water', t('Water runs short'), t('more is taken than rain refills'), null);
  add(cross('spei12', (v) => v <= -0.5), 'dry', t('Drier ground'), t('an ordinary year is drier than most years used to be'), null);
  add(cross('spei12', (v) => v <= -1), 'dry', t('Drought is normal'), t('an ordinary year is what used to count as a drought'), null);
  add(cross('spei12', (v) => v <= -1.5), 'dry', t('Severe drought'), t('in an ordinary year, by past standards'), null);
  for (const y of [40, 60, 80]) add(cross('fire', (v) => v >= y), 'fire', `${t(TITLE.fire)}: ${dangerWord(y)}`, t('danger from heat, dry air and long dry spells'), null);
  for (const y of [10, 20, 30, 50]) add(cross('rx1day', (v) => b.rx1day >= 10 && v >= b.rx1day * (1 + y / 100)), 'wet', t('{n}% more rain', { n: y }), t('falls on the wettest day of the year'), t('City drains are usually sized for the rain of the past.'));
  const ti = s.like.findIndex((t, i) => i > 0 && t && !t.none && t.km >= 150), nowhere = s.like.findIndex((t) => t?.none);
  if (ti > 0) add(ti, 'twin', t('Like {city}', { city: s.like[ti].name }), t('The climate here is closest to what {city}, {country} had around 2000', { city: s.like[ti].name, country: country(s.like[ti].country) }), null, { twin: s.like[ti] });
  else if (nowhere > 0) add(nowhere, 'twin', t('Off the map'), t('No large city has lived with a climate like this'), null);

  const head = [];
  const hit = data.events?.closest;
  const max0 = (data.observed || []).reduce((m, o) => (!m || o.max > m.max ? o : m), null);
  if (hit) head.push({ year: Number(hit.date.slice(0, 4)), key: EVENT_KEY[hit.type], score: 60, big: t(EVENT_WORD[hit.type]), text: hit.title.replace(new RegExp(`^${EVENT_WORD[hit.type]}\\s*[—:-]*\\s*`, 'i'), ''), note: hit.km < 5 ? t('Right here') : t('{km} km from {place}', { km: hit.km, place: name }), when: 'past', at: { lat: hit.lat, lon: hit.lon } });
  else if (max0) head.push({ year: max0.y, key: 'heat', score: 60, big: `${num(max0.max, 1)}°C`, text: t('the hottest day here since 2020'), note: null, when: 'past' });
  const today = facts(data, scenario, NOW).filter((f) => f.score >= 40 && !(f.key === 'fire' && f.score < 60)).sort((x, y) => y.score - (y.key === 'water' ? 100 : 0) - x.score + (x.key === 'water' ? 100 : 0))[0];
  if (today) head.push({ year: NOW, key: today.key, score: today.score, big: today.big, text: today.detail, note: `${dangerLabel(today.score)}, ${num(today.score)}/100`, when: 'now' });

  // Every kind of danger first, by how bad it gets; then second milestones for the worst ones. Neighbours in time are fine.
  const best = {};
  for (const e of future) (best[e.key] ??= []).push(e);
  const firsts = Object.values(best).map((l) => l[0]).sort((x, y) => (y.key === 'twin' ? 55 : y.score) - (x.key === 'twin' ? 55 : x.score));
  const lasts = Object.values(best).filter((l) => l.length > 1).map((l) => l.at(-1)).sort((x, y) => y.score - x.score);
  const room = Math.max(1, max - head.length), keep = firsts.slice(0, lasts.length && firsts.length >= room ? room - 1 : room);
  for (const e of lasts) if (keep.length < room) keep.push(e);
  return [...head, ...keep.sort((x, y) => x.year - y.year)];
}
