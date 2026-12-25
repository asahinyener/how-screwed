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
// Every step from the first screen: a sign opens its card, More/All dangers opens the rest, Back leads up.
const home = async (p) => { while (await p.locator('.back').count()) await p.locator('.back').click(); };
const view = async (p, v) => { await home(p); if (!(await p.locator(`[data-view=${v}]`).count())) await p.locator('.sign.rest').click(); await p.locator(`[data-view=${v}]`).click(); await p.locator(`.view-${v}`).waitFor(); };
const allDangers = async (p) => { await home(p); await p.locator('.sign.rest').click(); await p.locator('.view-all').waitFor(); };
const VIEWS = ['life', 'when', 'act', 'more'];
const settled = (p, t) => p.waitForFunction((x) => document.querySelector('.panel h1')?.textContent.includes(x) && !document.querySelector('.skel'), t, { timeout: 30000 });

const flows = {
  async search(p) {
    await p.goto(BASE); await p.getByText('How cooked is your place?').waitFor(); ok(await fits(p), 'landing fits'); ok(/^20(2[5-9]|3)/.test(await p.locator('.time output').innerText()), 'globe starts at 2025');
    ok(await p.getByRole('button', { name: 'Use my location' }).count() === 1 && !(await p.locator('.now').count()), 'the start page asks for a place and little else');
    const yr = () => p.getByRole('slider', { name: 'Year' }).inputValue();
    await p.waitForFunction(() => Number(document.querySelector('.time input[type=range]')?.value) > 2030, null, { timeout: 30000 });
    await p.getByRole('button', { name: 'What the map shows' }).click(); await p.locator('.now-big').waitFor(); ok(/%/.test(await p.locator('.now-big').innerText()), 'the map key tells the state of the world');
    await p.locator('.layer-pick').selectOption('events'); await p.locator('.now li button').first().waitFor(); ok(await p.locator('.now li').count() === 3, 'and lists the latest disasters');
    const box = p.getByPlaceholder('Search your city or town'); await box.fill('sao pau'); await p.locator('[role=option]').first().waitFor();
    ok(/S[ãa]o Paulo/.test(await p.locator('[role=option]').first().innerText()), 'accent-free search'); await box.press('Enter'); await settled(p, 'Paulo'); ok(await yr() === '2025', 'a place picked while the globe plays opens at 2025');
    await p.screenshot({ path: 'node_modules/.cache/hc/open2025.png' });
    ok(/\/100 in 20/.test(await p.locator('.meter').getAttribute('aria-label')) && /danger/.test(await p.locator('.meter').innerText()), 'danger level shown'); await p.waitForURL(/lat=/); ok(true, 'shareable URL');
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
    await p.goto(BASE); await p.locator('h1.hero').waitFor(); await p.waitForTimeout(1500); for (const l of ['heat', 'dry', 'wet', 'flood', 'storm', 'water', 'fire', 'sea', 'events']) { await p.locator('.layer-pick').selectOption(l); ok((await p.locator('.now p').first().innerText()).length > 20, `${l} says what the colours show`); await p.waitForTimeout(150); }
    ok(!(await p.locator('.map-fail').count()), 'every layer loads');
    await p.goto(BASE + LONDON); await settled(p, 'London'); let api = 0; p.on('request', (r) => { if (r.url().includes('/api/')) api++; });
    const before = await p.locator('.panel').innerText(); await p.getByRole('slider', { name: 'Year' }).fill('2095'); ok(/2095/.test(await p.locator('.panel').innerText()), 'year updates panel'); ok(before !== await p.locator('.panel').innerText(), 'and its numbers');
    const lead = await p.locator('.lead').innerText(); await view(p, 'act'); ok(await p.locator('.worlds strong').count() === 4, 'every future shows what it means here'); await p.getByRole('radio', { name: /4.4°C/ }).click(); await home(p); ok(lead !== await p.locator('.lead').innerText(), 'future updates panel');
    // A danger and its map layer are the same choice.
    for (const [sign, layer] of [['Heat', 'heat'], ['Drought', 'dry'], ['Downpours', 'wet'], ['River floods', 'flood'], ['Water supply', 'water'], ['Rising sea', 'sea']]) { await allDangers(p); await p.locator('.sign').filter({ hasText: sign }).click(); await p.locator('.detail').waitFor(); await p.waitForURL(new RegExp(`layer=${layer}`)); ok(/On the map/.test(await p.locator('.detail').innerText()), `${sign} opens its card and its map layer`); }
    await p.locator('.back').click(); await p.waitForURL((u) => !/layer=/.test(u.href)); ok(await p.locator('.view-all').count() === 1, 'back returns to the list and clears the layer');
    ok(api === 0, 'years, futures and layers need no server call'); ok(!(await p.locator('.map-fail').count()), 'every layer loads here');
  },
  async story(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); await p.getByRole('button', { name: 'Zoom in' }).waitFor(); ok(true, 'zoom buttons'); ok(await p.locator('.sign:not(.rest)').count() === 3 && !(await p.locator('.when, .detail, .worlds, table').count()), 'a place opens with one sentence and three signs'); ok(!/\d{3}%/.test(await p.locator('.panel').innerText()), 'in units people know');
    await view(p, 'life'); ok(await p.locator('.life li').count() >= 3, 'daily life'); await view(p, 'when'); ok(await p.locator('.when li').count() >= 4, 'timeline has moments');
    await p.locator('.when button').last().click(); await p.waitForFunction(() => /20[3-9]\d|2100/.test(document.querySelector('.time output').textContent)); await allDangers(p); ok(await p.locator('.sign').count() >= 5, 'hazards listed');
    await p.locator('.sign').first().click(); ok(!(await p.locator('.detail table, .detail svg text').count()), 'a card starts without tables'); await p.getByRole('button', { name: 'Four futures' }).click(); ok(await p.locator('.detail svg text').count() >= 4, 'chart labels every future');
    await view(p, 'more'); await p.locator('.twin-card').click(); await p.locator('.pin.twin').waitFor(); ok(true, 'twin city on globe');
    await p.locator('.actions .video').click(); await p.locator('.studio canvas').waitFor(); await p.keyboard.press('Escape'); await p.locator('.studio').waitFor({ state: 'detached' }); ok(true, 'clip studio opens and closes');
  },
  // One tap on Share gives a sentence and a link; a device without a share sheet gets a small menu.
  async share(p) {
    await p.addInitScript(() => { navigator.share = async (x) => { window.shared = x; }; }); await p.goto(BASE + LONDON.replace('2070', '2025')); await settled(p, 'London'); await p.getByRole('button', { name: 'Share', exact: true }).click();
    const s = await p.evaluate(() => window.shared); ok(/^[^.]*London[^.]* by 2050\. How cooked is your place\?$/.test(s.text.replace(/[\u2066-\u2069]/g, '')) && /year=2050/.test(s.url) && !s.files, `one tap shares: ${JSON.stringify(s)}`); ok(!(await p.locator('.studio').count()), 'no video window in the way');
    await p.evaluate(() => { navigator.share = undefined; }); await p.getByRole('button', { name: 'Share', exact: true }).click(); const wa = await p.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'); ok(/wa\.me/.test(wa) && decodeURIComponent(wa).includes('year=2050') && await p.getByRole('button', { name: 'Copy link' }).isVisible() && await p.getByRole('link', { name: 'X' }).count() === 1, 'share menu'); await p.keyboard.press('Escape'); ok(!(await p.locator('.share-menu').count()), 'menu closes');
  },
  // The browser is asked for a location only after a tap; a refusal leads to typing.
  async locate(p) {
    const c = p.context(); await p.goto(BASE); await p.evaluate(() => { navigator.geolocation.getCurrentPosition = (_, no) => { window.asked = 1; no({ code: 1 }); }; }); ok(!(await p.evaluate(() => window.asked)), 'no prompt on arrival');
    await p.getByRole('button', { name: 'Use my location' }).click(); await p.getByText('Location is blocked').waitFor(); ok(await p.evaluate(() => document.activeElement.tagName) === 'INPUT', 'refusal puts the cursor in the search');
    await c.grantPermissions(['geolocation']); await c.setGeolocation({ latitude: 48.137, longitude: 11.575 }); await p.reload(); await p.getByRole('button', { name: 'Use my location' }).click(); await p.locator('.lead').waitFor({ timeout: 40000 }); ok(/lat=48\.1/.test(p.url()) || await p.waitForURL(/lat=48\.1/).then(() => true), 'the location opens its place');
  },
  async closeUp(p) {
    await p.goto(BASE + '/?lat=50.3755&lon=-4.1427&name=Plymouth&year=2090&scenario=ssp245'); await settled(p, 'Plymouth'); await allDangers(p);
    const all = await p.locator('.signs').innerText(); for (const t of ['Rising sea', 'River floods', 'Heat', 'Drought']) ok(all.includes(t), `all dangers show ${t}`);
    await home(p); await p.locator('.paint-key.on').waitFor({ timeout: 30000 }); ok(/Rising sea/.test(await p.locator('.paint-key').innerText()), 'the close-up paints the dangers and says what the colours mean');
    await p.locator('.paint-key button').filter({ hasText: 'Heat' }).click(); await p.locator('.card-head').filter({ hasText: 'Heat' }).waitFor(); ok(await p.locator('.paint-key').count() === 0, 'choosing one danger shows it alone'); await allDangers(p);
    await p.locator('.sign').filter({ hasText: 'Rising sea' }).click(); await p.locator('.detail').waitFor(); ok(/Rising sea/.test(await p.locator('.card-head').innerText()), 'a danger can be singled out');
    await home(p); await p.locator('.panel-bar .icon-btn').first().click(); await p.locator('h1.hero').waitFor(); await p.waitForTimeout(4000);
    const a = await p.locator('.globe').screenshot(); await p.waitForTimeout(1200); ok(Buffer.compare(a, await p.locator('.globe').screenshot()) === 0, 'globe stays still after leaving a place');
  },
  // Nothing may move while the years play or the pointer wanders: only the words themselves change.
  async still(p) {
    const spots = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.panel *, .dock *, .paint-key *')].flatMap((e, i) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).visibility !== 'hidden' && r.width && !e.closest('svg, .steady, .meter-bar, .parts i') ? [[`${i} ${e.tagName}.${e.className} ${e.textContent.slice(0, 20)}`.replace(/[\d.,]+/g, (x, at) => (at ? '#' : x)), [r.left, r.top, r.right]]] : []; })));
    const same = (a, b, what) => { for (const [key, r] of Object.entries(a)) { const q = b[key]; if (q) assert.ok(Math.abs(q[1] - r[1]) <= 1 && (Math.abs(q[0] - r[0]) <= 1 || Math.abs(q[2] - r[2]) <= 1), `${what} moved ${key}: ${r} -> ${q}`); } n++; };
    for (const [size, place] of [[D, 'lat=36.892&lon=30.698&name=Antalya'], [M, 'lat=25.79&lon=-80.19&name=Miami']]) {
      await p.setViewportSize(size); await p.goto(`${BASE}/?${place}&year=2025`); await p.locator('.lead').waitFor({ timeout: 30000 }); await p.locator('.paint-key.on').waitFor({ timeout: 30000 });
      for (const step of ['home', 'why', 'life', 'more', 'card', 'reasons', 'chart']) {
        await home(p);
        if (step === 'why') await p.locator('.meter').click(); else if (step === 'life' || step === 'more') await view(p, step); else if (step !== 'home') await p.locator('.sign').filter({ hasText: 'Heat' }).click();
        if (step === 'reasons') await p.locator('.deeper .ask').click(); if (step === 'chart') await p.locator('.deeper button').last().click();
        await p.waitForTimeout(300); const slider = p.getByRole('slider', { name: 'Year' }); await slider.fill('2025'); const before = await spots();
        for (const y of [2027, 2034, 2043, 2055, 2068, 2081, 2100]) { await slider.fill(String(y)); same(before, await spots(), `${size.width}px ${step} ${y}`); }
        if (size === D) { const a = await spots(); for (const b of await p.locator('.panel button:visible').all()) { await b.hover(); same(a, await spots(), `hover ${step}`); } }
      }
    }
  },
  async dossier(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); await view(p, 'more'); await p.locator('.wide').click(); await p.getByText('Local hazard', { exact: false }).first().waitFor({ timeout: 20000 });
    for (const t of ['Timeline', 'Futures', 'Observed', 'Hazards', 'Actions', 'Sources']) { const x = p.locator('.expert'); await x.getByRole('tab', { name: t }).or(x.getByRole('button', { name: t, exact: true })).first().click(); }
    ok(await fits(p), 'dossier fits'); ok(!/NaN|undefined/.test(await p.locator('.expert').innerText()), 'no broken values');
  },
  async phone(p) {
    await p.goto(BASE + LONDON); await settled(p, 'London'); ok(await fits(p), 'phone has no sideways scroll');
    const small = await p.evaluate(() => [...document.querySelectorAll('.panel button:not(.grip), .dock button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 36).map((b) => b.textContent)); ok(small.length === 0, `touch targets too small: ${small}`);
    ok(await p.locator('.time input').isVisible(), 'timeline reachable on a phone'); await p.getByRole('button', { name: 'Zoom in' }).waitFor(); ok(true, 'zoom buttons on a phone');
    const map = () => p.locator('.globe').boundingBox().then((b) => b.height / p.viewportSize().height);
    ok(await map() > 0.38, `the map leads on a phone: ${await map()}`); ok(await p.getByRole('button', { name: 'Share', exact: true }).isVisible() && await p.getByRole('button', { name: 'Make a video' }).isVisible(), 'share and video say what they do');
    await p.locator('.sign').first().tap(); await p.locator('.detail').waitFor(); ok(await map() > 0.38, `a danger opens under the map: ${await map()}`); await p.locator('.back').tap();
    await view(p, 'when'); await home(p); await p.locator('.when').waitFor({ state: 'detached' }); ok(await map() > 0.38, 'the sheet goes back down');
  },
  async phoneVideo(p) {
    await p.addInitScript(() => { navigator.canShare = () => true; navigator.share = async (x) => { window.shared = x.files[0].size; }; });
    await p.setViewportSize(M); await p.goto(BASE + LONDON); await settled(p, 'London'); await p.getByRole('button', { name: 'Make a video' }).click();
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
for (const [name, path, view, ready] of [['a11yHome', '/', D, 'h1'], ['a11yPlace', LONDON, D, '.sign'], ['a11yPhone', LONDON, M, '.lead'], ['a11yEvidence', '/evidence', D, '.bars'], ['a11yLicenses', '/licenses', D, 'table'], ['a11yToday', '/today?name=Paris&lat=48.857&lon=2.352&date=2003-08-12', D, '.i-dots'], ['a11yTown', '/town?name=Munich&lat=48.137&lon=11.575', D, '.i-letter'], ['a11yScore', '/scorecard', D, '.i-score']]) flows[name] = async (p) => {
  await p.setViewportSize(view); await p.goto(BASE + path); await p.locator(ready).first().waitFor(); await p.waitForTimeout(1500); await p.addScriptTag({ path: AXE });
  const v = await p.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.slice(0, 4).map((n) => n.target + ' ' + (n.any[0]?.message || '')).join(' | ')}`)));
  ok(v.length === 0, v.join('\n'));
};
flows.a11yCard = async (p) => {
  await p.emulateMedia({ reducedMotion: 'reduce' }); // colours are measured once the view has faded in
  await p.goto(BASE + LONDON + '&layer=heat'); await p.locator('.detail').waitFor({ timeout: 40000 }); await p.addScriptTag({ path: AXE });
  for (const step of [() => {}, () => p.locator('.detail .ask').click(), () => allDangers(p), ...VIEWS.map((v) => () => view(p, v))]) { await step(); await p.waitForTimeout(350); const v = await p.evaluate(() => window.axe.run('.panel', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.slice(0, 3).map((n) => n.target + ' ' + (n.any[0]?.message || '')).join(' | ')}`))); ok(v.length === 0, v.join('\n')); }
};
// These and the languages only measure the page, so they run without the 3D map: many times faster.
// One screen, no scrolling: every view and every danger, one level at a time, at real window sizes.
for (const [w, h] of [[1920, 960], [1366, 650], [1280, 560], [1024, 700], [390, 780], [375, 640]]) flows[`fits${w}x${h}`] = async (p) => {
  await p.setViewportSize({ width: w, height: h }); await p.goto(BASE); await p.locator('h1.hero').waitFor();
  const cut = () => p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.hc, .panel, .view, .fit, .detail, .dock, .map-key')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.className || e.tagName} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`)
    .concat([...document.querySelectorAll('.panel, .dock')].filter((e) => e.getBoundingClientRect().bottom > innerHeight + 1).map((e) => `${e.className} below the screen`)));
  const bad = [], look = async (at) => { const c = await cut(); if (c.length) bad.push(`${at}: ${c}`); }; await look('landing'); await p.locator('.map-key .icon-btn').click(); await p.locator('.now-big').waitFor(); await look('map key');
  for (const [name, q] of [['Miami', 'lat=25.762&lon=-80.192'], ['Istanbul', 'lat=41.014&lon=28.95'], ['Riyadh', 'lat=24.71&lon=46.68']]) {
    await p.goto(`${BASE}/?${q}&name=${name}&year=2070&scenario=ssp245`); await settled(p, name); await look(`${name} opened`);
    await p.locator('.ask').click(); await look(`${name} why`); await p.locator('.parts button').first().click(); await look(`${name} from why`);
    for (const v of VIEWS) { await view(p, v); await look(`${name} ${v}`); }
    await allDangers(p); await look(`${name} all dangers`);
    for (let i = 0; i < await p.locator('.sign').count(); i++) { const f = p.locator('.sign').nth(i), n = (await f.innerText()).split('\n')[0]; await f.click(); await p.locator('.detail').waitFor(); await look(`${name} ${n}`); for (const b of await p.locator('.deeper button').all()) { await b.click(); await p.waitForTimeout(60); await look(`${name} ${n} ${await b.innerText()}`); } await p.locator('.back').click(); }
  }
  ok(bad.length === 0, bad.join('\n'));
};
// Everything on the map explains itself, and the sentence does not jump while the years play.
flows.hover = async (p) => {
  await p.goto(BASE); await p.locator('.map-key').waitFor(); const box = await p.locator('.globe-map').boundingBox(), x = box.x + box.width / 2, y = box.y + (20 + box.height - 240) / 2;
  const tip = async (px, py) => { for (let i = 0; i < 12; i++) { await p.mouse.move(px + (i % 2), py); await p.waitForTimeout(350); if (await p.locator('.tip').count()) return p.locator('.tip').innerText(); } return ''; };
  await p.waitForFunction(() => document.querySelector('.time output').textContent > '2028', null, { timeout: 20000 });
  const land = await tip(x, y); ok(/danger, \d+\/100/.test(land) && /Click to open/.test(land), `globe hover explains the spot: ${land}`);
  await p.mouse.move(5, 5); await p.locator('.layer-pick').selectOption('events'); await p.locator('.now li button').nth(2).click(); await p.waitForTimeout(5000);
  const ev = await tip(x, y); ok(/Click for the source/.test(ev), `disaster dots explain themselves: ${ev}`);
};
// "Why?" adds up to the score on screen, and every danger shows its numbers and a source.
flows.why = async (p) => {
  for (const q of ['lat=49.4539&lon=11.0773&name=Nuremberg', 'lat=25.762&lon=-80.192&name=Miami', 'lat=6.5&lon=3.4&name=Lagos']) {
    await p.goto(`${BASE}/?${q}&year=2089&scenario=ssp245`); await p.locator('.ask').first().waitFor({ timeout: 30000 });
    const score = Number((await p.locator('.meter').getAttribute('aria-label')).match(/(\d+)\/100/)[1]); await p.locator('.ask').click(); ok((await p.locator('.detail h2').innerText()).includes(`${score}/100`), 'the reasons are for the score shown');
    const sum = (await p.locator('.parts small').allInnerTexts()).reduce((a, x) => a + Number(x.match(/adds ([\d.]+)/)[1]), 0); ok(Math.abs(sum - score) <= 1.2, `${q}: parts add to ${sum}, score is ${score}`);
    await allDangers(p); const n = await p.locator('.sign').count();
    for (let i = 0; i < n; i++) { await p.locator('.sign').nth(i).click(); await p.locator('.detail').waitFor(); if (!(await p.locator('.past-list').count())) { await p.locator('.detail .ask').click(); ok(await p.locator('.why tbody tr').count() >= 1 && /^https/.test(await p.locator('.why .src a').first().getAttribute('href')), 'numbers and a source'); } else ok(/^https/.test(await p.locator('.past-list a').first().getAttribute('href')), 'disasters link to a source'); await p.locator('.back').click(); }
  }
};
// Every language: translated, readable direction, still one screen.
for (const l of ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur', 'id', 'de', 'tr']) flows[`lang-${l}`] = async (p) => {
  const bad = [], cut = async (at) => { const c = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.hc, .panel, .view, .fit, .detail, .dock, .map-key')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.className || e.tagName} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`)); if (c.length) bad.push(`${at}: ${c}`); };
  for (const [w, h] of [[1366, 700], [390, 780]]) {
    await p.setViewportSize({ width: w, height: h }); await p.goto(`${BASE}/?lang=${l}`); await p.locator('h1.hero').waitFor(); ok(!/How cooked is/.test(await p.locator('h1').innerText()), 'start page translated'); await cut(`${w} landing`); await p.locator('.map-key .icon-btn').click(); await p.locator('.now-big').waitFor(); await cut(`${w} map key`);
    await p.goto(`${BASE}/?lang=${l}&lat=25.762&lon=-80.192&name=Miami&year=2070&scenario=ssp245`); await p.locator('.ask').first().waitFor({ timeout: 30000 });
    const txt = await p.locator('.hc').innerText(); ok(!/\{\w+\}|undefined|NaN/.test(txt), 'no broken text'); ok(await p.evaluate(() => document.dir) === (['ar', 'ur'].includes(l) ? 'rtl' : 'ltr'), 'direction');
    await cut(`${w} opened`); await p.locator('.ask').click(); await cut(`${w} why`); for (const v of VIEWS) { await view(p, v); await cut(`${w} ${v}`); } await allDangers(p); await cut(`${w} all`);
    for (let i = 0; i < await p.locator('.sign').count(); i++) { await p.locator('.sign').nth(i).click(); await p.locator('.detail').waitFor(); await cut(`${w} card ${i}`); for (const b of await p.locator('.deeper button').all()) { await b.click(); await p.waitForTimeout(60); await cut(`${w} card ${i} open`); } await p.locator('.back').click(); }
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
  await p.goto(BASE + LONDON.replace('2070', '2030')); await settled(p, 'London'); await p.waitForTimeout(600); const seen = new Set(), tops = new Set();
  for (const y of [2030, 2045, 2060, 2075, 2090, 2100]) { await p.getByRole('slider', { name: 'Year' }).fill(String(y)); seen.add((await p.locator('.lead').innerText()).replace(/[\d,.]+/g, '#')); tops.add(Math.round((await p.locator('.signs').boundingBox()).y)); }
  await p.locator('.sign').filter({ hasText: 'Heat' }).or(p.locator('.sign').first()).first().click(); await p.waitForTimeout(500); const cards = new Set(); for (const y of [2030, 2060, 2100]) { await p.getByRole('slider', { name: 'Year' }).fill(String(y)); cards.add(Math.round((await p.locator('.deeper').boundingBox()).y)); } ok(cards.size === 1, `nothing in a card moves: ${[...cards]}`);
  ok(seen.size === 1, `headline keeps one sentence: ${[...seen]}`); ok(tops.size === 1, 'nothing below the headline moves');
};
flows.evidence = async (p) => {
  await p.goto(BASE + '/evidence'); await p.locator('.bars').waitFor(); ok(await fits(p), 'evidence fits');
  const href = await p.locator('.files a').first().getAttribute('href'), res = await p.request.get(BASE + href); ok(res.ok() && (await res.body()).subarray(0, 2).toString() === 'II', 'GeoTIFF downloads');
  await p.goto(BASE + LONDON + '&embed=1'); await settled(p, 'London'); ok(!(await p.locator('.dock').isVisible()) && await p.locator('.embed-open').isVisible(), 'embed is compact and links out');
  await p.goto(BASE + LONDON); await settled(p, 'London'); await view(p, 'more'); const dl = p.waitForEvent('download'); await p.getByRole('button', { name: /Download data/ }).click(); ok(/london.*csv/.test((await dl).suggestedFilename()), 'CSV downloads');
};
const failed = [];
const only = process.argv[2] && new RegExp(process.argv[2]);
const queue = Object.entries(flows).filter(([k]) => !only || only.test(k));
await Promise.all([0, 1, 2].map(async () => {
  for (let job; (job = queue.shift());) {
    const [name, fn] = job, c = await (/^(noWebgl|fits|lang)/.test(name) ? noGl : browser).newContext(name === 'phone' ? { viewport: M, isMobile: true, hasTouch: true } : /^(fits|lang)/.test(name) ? { viewport: D, reducedMotion: 'reduce' } : { viewport: D });
    const p = await c.newPage(); p.setDefaultTimeout(20000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    try { await fn(p); assert.equal(errs.length, 0, `page errors: ${errs}`); console.log('ok  ', name); } catch (e) { failed.push(name); console.log('FAIL', name, e.message.slice(0, 1800)); }
    await c.close();
  }
}));
await Promise.all([browser.close(), noGl.close()]);
if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1); }
console.log(`Browser tests passed (${n} assertions).`);
