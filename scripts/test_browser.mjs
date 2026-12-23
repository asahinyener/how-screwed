#!/usr/bin/env node
/** UI regression tests: Playwright-core + system Chrome, independent flows run side by side. BASE_URL picks the server. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const noGl = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-3d-apis'] });
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const D = { width: 1366, height: 768 }, M = { width: 390, height: 844 };
const LONDON = '/?lat=51.507&lon=-0.128&name=London&year=2070&scenario=ssp245';
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const settled = (p, t) => p.waitForFunction((x) => document.querySelector('.panel h1')?.textContent.includes(x) && !document.querySelector('.skel'), t, { timeout: 30000 });

const flows = {
  async search(p) {
    await p.goto(BASE); await p.getByText('How cooked is your place?').waitFor(); ok(await fits(p), 'landing fits'); ok(/^20(2[5-9]|3)/.test(await p.locator('.time output').innerText()), 'globe starts at 2025');
    await p.locator('.now li button').first().waitFor(); ok(await p.locator('.now li').count() === 3 && /%/.test(await p.locator('.now-big').innerText()), 'landing shows the state of the world and the latest disasters');
    const yr = () => p.getByRole('slider', { name: 'Year' }).inputValue();
    await p.waitForFunction(() => Number(document.querySelector('.time input[type=range]')?.value) > 2030, null, { timeout: 30000 });
    const box = p.getByPlaceholder('Search your city or town'); await box.fill('sao pau'); await p.locator('[role=option]').first().waitFor();
    ok(/S[ãa]o Paulo/.test(await p.locator('[role=option]').first().innerText()), 'accent-free search'); await box.press('Enter'); await settled(p, 'Paulo'); ok(await yr() === '2025', 'a place picked while the globe plays opens at 2025');
    await p.screenshot({ path: 'node_modules/.cache/hc/open2025.png' });
    ok(/\/100 in 20/.test(await p.locator('.panel').innerText()), 'score shown'); await p.waitForURL(/lat=/); ok(true, 'shareable URL');
    await p.goBack(); await p.getByText('How cooked is your place?').waitFor(); ok(true, 'back returns home');
  },
  async ideas(p) {
    const Q = 'name=Munich&lat=48.137&lon=11.575', go = async (u, sel) => { await p.goto(BASE + u); await p.locator(sel).first().waitFor({ timeout: 45000 }); ok(await fits(p) && !(await p.locator('.i-main [role=alert]').count()), `${u} loads and fits`); };
    await go('/today?name=Paris&lat=48.857&lon=2.352&date=2003-08-12', '.i-dots'); ok(/Hotter than any day here since 1950/.test(await p.locator('.i-main').innerText()) && await p.locator('.i-act').count() === 1, 'the 2003 heatwave reads as a record and asks for action');
    await go(`/today?${Q}&date=2024-05-15`, '.i-temp'); ok(/Nothing unusual/.test(await p.locator('.i-main').innerText()) && !(await p.locator('.i-act').count()), 'a mild day stays quiet');
    await go(`/summers?${Q}`, '.i-chart rect'); const a = await p.locator('.i-three').innerText(); await p.getByRole('slider').fill('1960'); ok(a !== await p.locator('.i-three').innerText() && /born=1960/.test(p.url()), 'birth year changes the summers and the link');
    await go(`/home?${Q}`, '.i-checks li'); const g = await p.locator('.i-checks').innerText(); await p.getByRole('button', { name: 'Top floor' }).click(); ok(g !== await p.locator('.i-checks').innerText(), 'the kind of home changes the questions');
    await go(`/town?${Q}`, '.i-letter'); ok(/I live in Munich/.test(await p.locator('.i-letter').innerText()) && await p.locator('.i-ask li').count() === 3, 'town answers and message');
    await go('/scorecard', '.i-score'); ok(await p.getByText('Waiting').count() >= 15, 'locked-in expectations are listed');
  },
  async time(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); let api = 0; p.on('request', (r) => { if (r.url().includes('/api/')) api++; });
    const before = await p.locator('.panel').innerText(); await p.getByRole('slider', { name: 'Year' }).fill('2095'); ok(/2095/.test(await p.locator('.panel').innerText()), 'year updates panel');
    await p.getByRole('radio', { name: /4.4°C/ }).click(); ok(before !== await p.locator('.panel').innerText(), 'future updates panel');
    for (const l of ['Heat', 'Drought', 'Downpours', 'River floods', 'Hurricanes', 'Water', 'Wildfire', 'Rising sea', 'Disasters']) await p.locator('.layers').getByRole('button', { name: l, exact: true }).click();
    ok(api === 0, 'years, futures and layers need no server call'); ok(!(await p.locator('.map-fail').count()), 'every layer loads');
  },
  async story(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); ok(await p.locator('.life li').count() >= 3 && !/\d{3}%/.test(await p.locator('.panel').innerText()), 'daily life comes first, in units people know'); await p.getByRole('tab', { name: 'Timeline' }).click(); ok(await p.locator('.when li').count() >= 4, 'timeline has moments');
    await p.locator('.when button').last().click(); await p.waitForFunction(() => /20[3-9]\d|2100/.test(document.querySelector('.time output').textContent)); await p.getByRole('tab', { name: 'Dangers' }).click(); const facts = p.locator('.fact button'); ok(await facts.count() >= 4, 'hazards listed');
    await facts.first().click(); ok(await p.locator('.detail svg text').count() >= 4, 'chart labels every future'); await p.getByRole('tab', { name: 'More' }).click(); await p.locator('.twin-card').click(); await p.locator('.pin.twin').waitFor(); ok(true, 'twin city on globe');
    await p.locator('.actions .primary').click(); await p.locator('.studio canvas').waitFor(); await p.keyboard.press('Escape'); await p.locator('.studio').waitFor({ state: 'detached' }); ok(true, 'clip studio opens and closes');
  },
  async closeUp(p) {
    await p.goto(BASE + '/?lat=50.3755&lon=-4.1427&name=Plymouth&year=2090&scenario=ssp245'); await settled(p, 'Plymouth'); await p.locator('.harms li').first().waitFor({ timeout: 30000 });
    const legend = await p.locator('.harms').innerText(); for (const t of ['Rising sea', 'River floods', 'Heat', 'Drought']) ok(legend.includes(t), `close-up shows ${t}`);
    await p.locator('.harms').getByRole('button', { name: /Rising sea/ }).click(); ok(await p.locator('.harms [aria-pressed=true]').count() === 1, 'a danger can be singled out');
    await p.locator('.panel-bar .icon-btn').first().click(); await p.locator('.harms').waitFor({ state: 'detached' }); await p.waitForTimeout(4000);
    const a = await p.locator('.globe').screenshot(); await p.waitForTimeout(1200); ok(Buffer.compare(a, await p.locator('.globe').screenshot()) === 0, 'globe stays still after leaving a place');
  },
  async dossier(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); await p.getByRole('tab', { name: 'More' }).click(); await p.locator('.wide').click(); await p.getByText('Local hazard', { exact: false }).first().waitFor({ timeout: 20000 });
    for (const t of ['Timeline', 'Futures', 'Observed', 'Hazards', 'Actions', 'Sources']) { const x = p.locator('.expert'); await x.getByRole('tab', { name: t }).or(x.getByRole('button', { name: t, exact: true })).first().click(); }
    ok(await fits(p), 'dossier fits'); ok(!/NaN|undefined/.test(await p.locator('.expert').innerText()), 'no broken values');
  },
  async phone(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); ok(await fits(p), 'phone has no sideways scroll');
    const small = await p.evaluate(() => [...document.querySelectorAll('.panel button:not(.grip), .dock button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 36).map((b) => b.textContent)); ok(small.length === 0, `touch targets too small: ${small}`);
    ok(await p.locator('.time input').isVisible(), 'timeline reachable on a phone');
    const map = () => p.locator('.globe').boundingBox().then((b) => b.height / p.viewportSize().height);
    ok(await map() > 0.38, `the map leads on a phone: ${await map()}`); ok(await p.getByRole('button', { name: 'Make a video to share' }).isVisible(), 'the video button says what it does');
    await p.getByRole('tab', { name: 'Timeline' }).tap(); await p.locator('.when').waitFor(); await p.getByRole('button', { name: 'Show the map' }).tap(); await p.locator('.when').waitFor({ state: 'detached' }); ok(await map() > 0.38, 'the sheet goes back down');
  },
  async phoneVideo(p) {
    await p.addInitScript(() => { navigator.canShare = () => true; navigator.share = async (x) => { window.shared = x.files[0].size; }; });
    await p.setViewportSize(M); await p.goto(BASE + LONDON); await settled(p, 'London'); await p.getByRole('button', { name: 'Make a video to share' }).click();
    const go = p.getByRole('button', { name: 'Share video' }); await go.waitFor({ timeout: 90000 }); await go.click(); ok(await p.evaluate(() => window.shared) > 200000, 'on a phone the video makes itself and is shared with one tap');
    ok(await p.evaluate(() => { const e = document.querySelector('.studio'); return e.scrollHeight <= e.clientHeight + 2; }), 'video window needs no scrolling');
  },
  async ocean(p) {
    await p.goto(BASE + '/?lat=0&lon=-30'); await p.getByText('That’s water').waitFor(); ok(true, 'ocean explained');
    await p.route('**/api/place**', (r) => r.abort()); await p.goto(BASE + LONDON); await p.getByText('No connection to the server').waitFor(); ok(await p.getByRole('button', { name: 'Try again' }).count() === 1, 'offline retry');
  },
  async noWebgl(p) { await p.goto(BASE + LONDON); await settled(p, 'London'); await p.locator('.flat-globe canvas').waitFor(); ok(true, 'still globe without WebGL'); },
};
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
for (const [name, path, view, ready] of [['a11yHome', '/', D, 'h1'], ['a11yPlace', LONDON, D, '.when'], ['a11yPhone', LONDON, M, '.lead'], ['a11yEvidence', '/evidence', D, '.bars'], ['a11yLicenses', '/licenses', D, 'table'], ['a11yToday', '/today?name=Paris&lat=48.857&lon=2.352&date=2003-08-12', D, '.i-dots'], ['a11yTown', '/town?name=Munich&lat=48.137&lon=11.575', D, '.i-letter'], ['a11yScore', '/scorecard', D, '.i-score']]) flows[name] = async (p) => {
  await p.setViewportSize(view); await p.goto(BASE + path); await p.locator(ready).first().waitFor(); await p.waitForTimeout(1500); await p.addScriptTag({ path: AXE });
  const v = await p.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.slice(0, 4).map((n) => n.target + ' ' + (n.any[0]?.message || '')).join(' | ')}`)));
  ok(v.length === 0, v.join('\n'));
};
// One screen, no scrolling: every tab and every danger's detail, at real window sizes.
for (const [w, h] of [[1920, 960], [1366, 650], [1280, 560], [1024, 700], [390, 780], [375, 640]]) flows[`fits${w}x${h}`] = async (p) => {
  await p.setViewportSize({ width: w, height: h }); await p.goto(BASE); await p.locator('h1.hero').waitFor();
  const cut = () => p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.hc, .panel, .tabpanel, .dock, .layers, .harms')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.className || e.tagName} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`)
    .concat([...document.querySelectorAll('.panel, .dock')].filter((e) => e.getBoundingClientRect().bottom > innerHeight + 1).map((e) => `${e.className} below the screen`)));
  const bad = [], look = async (at) => { const c = await cut(); if (c.length) bad.push(`${at}: ${c}`); }; await look('landing');
  for (const [name, q] of [['Miami', 'lat=25.762&lon=-80.192'], ['Istanbul', 'lat=41.014&lon=28.95'], ['Riyadh', 'lat=24.71&lon=46.68']]) {
    await p.goto(`${BASE}/?${q}&name=${name}&year=2070&scenario=ssp245`); await settled(p, name); await look(`${name} opened`);
    await p.locator('.ask').first().click().catch(() => {}); await look(`${name} why`); if (await p.locator('.parts button').count()) { await p.locator('.parts button').first().click(); await look(`${name} reasons`); await p.locator('.back').click(); }
    for (const t of await p.getByRole('tab').all()) { const label = await t.innerText(); await t.click(); await look(`${name} ${label}`); if (label === 'Dangers') for (let i = 0; i < await p.locator('.fact button').count(); i++) { const f = p.locator('.fact button').nth(i), n = (await f.innerText()).split('\n')[0]; await f.click(); await look(`${name} ${n}`); await p.locator('.back').click(); } }
  }
  ok(bad.length === 0, bad.join('\n'));
  if (w < 820) await p.getByRole('button', { name: 'Show the map' }).click();
  const z = p.getByRole('button', { name: 'Zoom in' }); ok(await z.isVisible(), 'zoom buttons');
};
// Everything on the map explains itself, and the sentence does not jump while the years play.
flows.hover = async (p) => {
  await p.goto(BASE); await p.locator('.now li button').first().waitFor(); const box = await p.locator('.globe-map').boundingBox(), x = box.x + box.width / 2, y = box.y + (20 + box.height - 240) / 2;
  const tip = async (px, py) => { for (let i = 0; i < 12; i++) { await p.mouse.move(px + (i % 2), py); await p.waitForTimeout(350); if (await p.locator('.tip').count()) return p.locator('.tip').innerText(); } return ''; };
  await p.waitForFunction(() => document.querySelector('.time output').textContent > '2028', null, { timeout: 20000 });
  const land = await tip(x, y); ok(/danger, \d+\/100/.test(land) && /Click to open/.test(land), `globe hover explains the spot: ${land}`);
  await p.mouse.move(5, 5); await p.locator('.now li button').nth(2).click(); await p.waitForTimeout(5000);
  const ev = await tip(x, y); ok(/Click for the source/.test(ev), `disaster dots explain themselves: ${ev}`);
};
// "Why?" adds up to the score on screen, and every danger shows its numbers and a source.
flows.why = async (p) => {
  for (const q of ['lat=49.4539&lon=11.0773&name=Nuremberg', 'lat=25.762&lon=-80.192&name=Miami', 'lat=6.5&lon=3.4&name=Lagos']) {
    await p.goto(`${BASE}/?${q}&year=2089&scenario=ssp245`); await p.locator('.ask').first().waitFor({ timeout: 30000 });
    const score = Number((await p.locator('.meter-top span').innerText()).match(/^\d+/)[0]); await p.locator('.ask').first().click();
    const sum = (await p.locator('.parts small').allInnerTexts()).reduce((a, x) => a + Number(x.match(/adds ([\d.]+)/)[1]), 0); ok(Math.abs(sum - score) <= 1.2, `${q}: parts add to ${sum}, score is ${score}`);
    const n = await p.locator('.parts button').count();
    for (let i = 0; i < n; i++) { await p.locator('.parts button').nth(i).click(); ok(await p.locator('.why tbody tr').count() >= 1 && /^https/.test(await p.locator('.why .src a').first().getAttribute('href')), 'numbers and a source'); await p.locator('.back').click(); await p.locator('.fact button').first().waitFor(); await p.locator('.ask').first().click().catch(() => {}); if (!(await p.locator('.parts').count())) { await p.getByRole('tab', { name: 'Timeline' }).click(); await p.locator('.ask').first().click(); } }
  }
};
// Every language: translated, readable direction, still one screen.
for (const l of ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur', 'id', 'de', 'tr']) flows[`lang-${l}`] = async (p) => {
  const bad = [], cut = async (at) => { const c = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.hc, .panel, .tabpanel, .dock, .layers')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.className || e.tagName} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`)); if (c.length) bad.push(`${at}: ${c}`); };
  for (const [w, h] of [[1366, 700], [390, 780]]) {
    await p.setViewportSize({ width: w, height: h }); await p.goto(`${BASE}/?lang=${l}`); await p.locator('.now-big').waitFor(); ok(!/How cooked is/.test(await p.locator('h1').innerText()), 'start page translated'); await cut(`${w} landing`);
    await p.goto(`${BASE}/?lang=${l}&lat=25.762&lon=-80.192&name=Miami&year=2070&scenario=ssp245`); await p.locator('.ask').first().waitFor({ timeout: 30000 });
    const txt = await p.locator('.hc').innerText(); ok(!/\{\w+\}|undefined|NaN/.test(txt), 'no broken text'); ok(await p.evaluate(() => document.dir) === (['ar', 'ur'].includes(l) ? 'rtl' : 'ltr'), 'direction');
    await p.locator('.ask').first().click(); await cut(`${w} why`); await p.locator('.parts button').first().click(); await cut(`${w} reasons`); await p.locator('.back').click();
    for (const i of (await p.getByRole('tab').all()).keys()) { await p.getByRole('tab').nth(i).click(); await cut(`${w} tab ${i}`); }
  }
  ok(bad.length === 0, bad.join('\n'));
};
// The video follows the chosen language, place name included, and can be switched in its own window.
flows.video = async (p) => {
  await p.goto(`${BASE}/?lang=tr&lat=24.71&lon=46.68&name=Riyadh&year=2070&scenario=ssp245&clip=1`); await p.locator('.lang-wide').waitFor({ timeout: 40000 });
  await p.locator('.drawing').waitFor({ state: 'detached', timeout: 60000 }); ok(/Riyad\b/.test(await p.locator('.studio h2').innerText()), 'place name in Turkish');
  await p.locator('.lang-wide select').selectOption('ar'); await p.getByText('الرياض').first().waitFor({ timeout: 20000 }); ok(await p.locator('.studio h2').isVisible(), 'video window stays open in the new language');
};
flows.steady = async (p) => {
  await p.goto(BASE + LONDON.replace('2070', '2030')); await settled(p, 'London'); const seen = new Set(), tops = new Set();
  for (const y of [2030, 2045, 2060, 2075, 2090, 2100]) { await p.getByRole('slider', { name: 'Year' }).fill(String(y)); seen.add((await p.locator('.lead').innerText()).replace(/[\d,.]+/g, '#')); tops.add(Math.round((await p.locator('.tabs').boundingBox()).y)); }
  ok(seen.size === 1, `headline keeps one sentence: ${[...seen]}`); ok(tops.size === 1, 'nothing below the headline moves');
};
flows.evidence = async (p) => {
  await p.goto(BASE + '/evidence'); await p.locator('.bars').waitFor(); ok(await fits(p), 'evidence fits');
  const href = await p.locator('.files a').first().getAttribute('href'), res = await p.request.get(BASE + href); ok(res.ok() && (await res.body()).subarray(0, 2).toString() === 'II', 'GeoTIFF downloads');
  await p.goto(BASE + LONDON + '&embed=1'); await settled(p, 'London'); ok(!(await p.locator('.dock').isVisible()) && await p.locator('.embed-open').isVisible(), 'embed is compact and links out');
  await p.goto(BASE + LONDON); await settled(p, 'London'); await p.getByRole('tab', { name: 'More' }).click(); const dl = p.waitForEvent('download'); await p.getByRole('button', { name: /Download data/ }).click(); ok(/london.*csv/.test((await dl).suggestedFilename()), 'CSV downloads');
};
const failed = [];
const only = process.argv[2] && new RegExp(process.argv[2]);
const queue = Object.entries(flows).filter(([k]) => !only || only.test(k));
await Promise.all([0, 1, 2].map(async () => {
  for (let job; (job = queue.shift());) {
    const [name, fn] = job, c = await (name === 'noWebgl' ? noGl : browser).newContext(name === 'phone' ? { viewport: M, isMobile: true, hasTouch: true } : { viewport: D });
    const p = await c.newPage(); p.setDefaultTimeout(20000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    try { await fn(p); assert.equal(errs.length, 0, `page errors: ${errs}`); console.log('ok  ', name); } catch (e) { failed.push(name); console.log('FAIL', name, e.message.slice(0, 1800)); }
    await c.close();
  }
}));
await Promise.all([browser.close(), noGl.close()]);
if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1); }
console.log(`Browser tests passed (${n} assertions).`);
