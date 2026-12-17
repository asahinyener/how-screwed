const CITIES = [
  ['Lagos', '6.4541', '3.3947'],
  ['Phoenix', '33.4484', '-112.0740'],
  ['London', '51.5074', '-0.1278'],
  ['Cairo', '30.0444', '31.2357'],
  ['Miami', '25.7617', '-80.1918'],
  ['New York', '40.7128', '-74.0060'],
  ['Tokyo', '35.6762', '139.6503'],
  ['Cape Town', '-33.9249', '18.4241'],
  ['Dhaka', '23.8103', '90.4125'],
  ['Venice', '45.4408', '12.3155'],
  ['Reykjavik', '64.1466', '-21.9426'],
  ['Sydney', '-33.8688', '151.2093'],
  ['Lima', '-12.0464', '-77.0428'],
  ['Malé', '4.1755', '73.5093'],
  ['Montreal', '45.5019', '-73.5674'],
  ['Yakutsk', '62.0355', '129.6755'],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let first = true;
for (const [name, lat, lon] of CITIES) {
  if (!first) await sleep(13500);
  first = false;
  const t0 = Date.now();
  try {
    const url = `http://127.0.0.1:8787/api/report?lat=${lat}&lon=${lon}&name=${encodeURIComponent(name)}&year=2060&scenario=ssp370`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.report) {
      const rec = data.report.receipts;
      const warns = rec.filter((r) => r.status !== 'ok').map((r) => r.name);
      console.log(`${name}: ${Math.round(data.report.score.value)} ${data.report.score.tier.label} | cached=${data.cached} | ${((Date.now() - t0) / 1000).toFixed(1)}s | warns=${warns.join(',') || 'none'}`);
    } else console.log(`${name}: ERROR ${JSON.stringify(data).slice(0, 160)}`);
  } catch (e) {
    console.log(`${name}: FAIL ${e.message}`);
  }
}
console.log('PREWARM DONE');
