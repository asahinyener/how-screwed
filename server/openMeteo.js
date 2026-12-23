/**
 * One door for every Open-Meteo call, so the free limits (600 a minute, 5,000 an hour, 10,000 a day) are shared sensibly.
 *
 * A request counts as (days / 14) × (variables / 10) calls, at least 1, for each place, so one weather history costs ~60–90 while a
 * search costs 1. Large requests stop short of each limit so small ones keep working, and after a refusal we stay
 * quiet until the limit resets. Whether the limits are per API or shared is not documented; we assume shared.
 */
const LIMITS = [[60e3, 600, 0.7], [3600e3, 5000, 0.8], [86400e3, 10000, 0.8]]; // span, units, share open to large requests
const spent = []; // [time, units], oldest first
const quietUntil = new Map(); // host → time

export const RATE_LIMITED = 'Open-Meteo rate limit reached';

function allowed(units) {
  const now = Date.now();
  while (spent.length && now - spent[0][0] > 86400e3) spent.shift();
  return LIMITS.every(([span, max, share]) => {
    let sum = units;
    for (let i = spent.length - 1; i >= 0 && now - spent[i][0] < span; i--) sum += spent[i][1];
    return sum <= max * (units > 5 ? share : 1);
  });
}

function quietMs(reason) {
  const now = Date.now();
  if (/daily/i.test(reason)) return 86400e3 - (now % 86400e3);
  if (/hourly/i.test(reason)) return 3600e3 - (now % 3600e3);
  return 60e3;
}

/** Parsed JSON, or an error; RATE_LIMITED means "worth trying again soon". */
export async function openMeteo(url, { timeoutMs = 8000 } = {}) {
  const { host, searchParams: q } = new URL(url);
  const days = (Date.parse(q.get('end_date')) - Date.parse(q.get('start_date'))) / 86400e3 + 1 || 1;
  const places = (q.get('latitude') || '').split(',').length;
  const units = places * Math.max(1, (days / 14) * ((q.get('daily') || '').split(',').length / 10));
  if (Date.now() < (quietUntil.get(host) || 0) || !allowed(units)) throw new Error(RATE_LIMITED);
  spent.push([Date.now(), units]);
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'how-cooked/1.0' } });
  if (res.status === 429) {
    const { reason = '' } = await res.json().catch(() => ({}));
    quietUntil.set(host, Date.now() + quietMs(reason));
    throw new Error(RATE_LIMITED);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
