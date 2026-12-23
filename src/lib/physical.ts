import type { ImpactArea, ExtremeComponent, ExtremeData, Hazard, ProgressionChapter, ProgressionData, Report, ScenarioComparison, Stat } from '../types';
import { fmt, fmtSigned, scoreRounded } from './format';

/**
 * Physical-first presentation helpers.
 *
 * Every screen should lead with a quantity a person can picture (days above a
 * temperature, mm of rain, % of renewable supply, metres of sea-level rise,
 * °C of warming, people, deaths per year) or a plain risk band with those
 * physical drivers named. The 0–100 screening indices stay in the API,
 * receipts and method/arithmetic disclosures rather than acting as headlines.
 */

export function upperFirst(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The headline Cooked Index = direct local physical hazard score (partial observed screen in observed years). */
export function cookedIndexScore(r: Report): number | null {
  const v = r.cooked?.localScore ?? r.score?.value;
  if (v === null || v === undefined || Number.isNaN(Number(v))) return null;
  return Number(v);
}

export function cookedIndexBand(r: Report): string {
  return r.cooked?.localLevel || r.score?.tier?.short || r.cooked?.tier?.short || '—';
}

/** Plain hazard band mapped from a 0–100 screening score (same thresholds as the server). */
export function hazardBandForScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const s = Math.round(Number(value));
  if (s < 20) return 'Low';
  if (s < 38) return 'Moderate';
  if (s < 58) return 'High';
  if (s < 78) return 'Severe';
  return 'Extreme';
}

/** Plain tier band for the composite/local hazard scale (20/40/60/80 cuts). */
export function tierBandForScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const s = Number(value);
  if (s < 20) return 'Low';
  if (s < 40) return 'Moderate';
  if (s < 60) return 'High';
  if (s < 80) return 'Very high';
  return 'Extreme';
}

export function findStat(h: Hazard | undefined | null, key: string): Stat | undefined {
  return h?.stats?.find((s) => s.key === key);
}

function statNumber(stat: Stat | undefined | null): number | null {
  if (!stat || stat.value === null || stat.value === undefined || Number.isNaN(Number(stat.value))) return null;
  return Number(stat.value);
}

export function fmtStat(stat: Stat | undefined | null, compact = false): string {
  if (!stat) return '—';
  if (stat.value === null || stat.value === undefined || Number.isNaN(Number(stat.value))) {
    return stat.note || '—';
  }
  const v = fmt(stat.value, stat.decimals);
  const u = stat.unit || '';
  if (!u) return v;
  if (u === 'days/yr') return compact ? `${v} d/yr` : `${v} days/yr`;
  if (u === 'nights/yr') return compact ? `${v} n/yr` : `${v} nights/yr`;
  if (u === 'mm/yr') return `${v} mm/yr`;
  if (u === 'mm') return `${v} mm`;
  if (u === '%') return `${v}%`;
  if (u === '°C') return `${v}°C`;
  if (u === 'm³/s') return `${v} m³/s`;
  if (u === 'km') return `${v} km`;
  if (u === '%/yr') return `${v}%/yr`;
  return `${v} ${u}`;
}

function rangeText(stat: Stat | undefined | null): string | null {
  if (!stat?.range) return null;
  const [a, b] = stat.range;
  if (a === null || a === undefined || b === null || b === undefined) return null;
  return `${fmt(Math.min(a, b), stat.decimals)}–${fmt(Math.max(a, b), stat.decimals)}`;
}

function pctChangeText(stat: Stat | undefined | null): string | null {
  if (!stat || stat.percentChange === null || stat.percentChange === undefined) return null;
  return `${fmtSigned(stat.percentChange, 0)}%`;
}

export interface HazardLead {
  key: string;
  value: string;
  unit: string;
  plain: string;
  compact: string;
  stat?: Stat;
  range: string | null;
}

/** The physical quantity that should lead each hazard card, signal chip and overlay. */
export function hazardLead(hazard: Hazard, year?: number): HazardLead {
  const y = year ?? new Date().getFullYear();
  if (hazard.key === 'heat') {
    const stat = findStat(hazard, 'hd35');
    const v = statNumber(stat);
    const val = v === null ? '—' : fmt(v, 0);
    return {
      key: 'hd35', value: val, unit: 'days ≥35°C / yr',
      plain: v === null ? 'days ≥35°C data unavailable' : `${val} days ≥35°C a year`,
      compact: v === null ? '—' : `${val} d ≥35°C`,
      stat: stat || undefined, range: rangeText(stat),
    };
  }
  if (hazard.key === 'dry') {
    const cdd = findStat(hazard, 'cdd');
    const spei = findStat(hazard, 'spei12');
    const cv = statNumber(cdd);
    const sv = statNumber(spei);
    const pr = findStat(hazard, 'pr');
    const pct = pctChangeText(pr);
    if (cv !== null) {
      return {
        key: 'cdd', value: fmt(cv, 0), unit: 'day longest dry spell / yr',
        plain: `${fmt(cv, 0)}-day longest dry spell a year${pct ? ` · rainfall ${pct}` : ''}`,
        compact: `${fmt(cv, 0)} dry d`,
        stat: cdd, range: rangeText(cdd),
      };
    }
    return {
      key: 'spei12', value: sv === null ? '—' : fmt(sv, 2), unit: 'SPEI-12 drought index',
      plain: sv === null ? 'drying data unavailable' : `SPEI-12 ${fmt(sv, 2)} drought index`,
      compact: sv === null ? '—' : `SPEI ${fmt(sv, 2)}`,
      stat: spei, range: rangeText(spei),
    };
  }
  if (hazard.key === 'water') {
    const stat = findStat(hazard, 'bws');
    const v = statNumber(stat) ?? (hazard.bigStat?.unit === '%' ? hazard.bigStat.value : null);
    const val = v === null ? '—' : fmt(v, 0);
    return {
      key: 'bws', value: val, unit: '% of renewable supply withdrawn',
      plain: v === null ? 'basin withdrawal data unavailable' : `${val}% of renewable supply withdrawn`,
      compact: v === null ? '—' : `${val}% supply`,
      stat: stat || undefined, range: rangeText(stat),
    };
  }
  if (hazard.key === 'wet') {
    const stat = findStat(hazard, 'rx5day');
    const v = statNumber(stat);
    const pct = pctChangeText(stat);
    const val = v === null ? '—' : fmt(v, 0);
    return {
      key: 'rx5day', value: val, unit: 'mm heaviest 5-day rain',
      plain: v === null ? 'rainfall data unavailable' : `${val} mm in the heaviest 5-day rain${pct ? ` (${pct} vs baseline)` : ''}`,
      compact: v === null ? '—' : `${val} mm 5-day`,
      stat: stat || undefined, range: rangeText(stat),
    };
  }
  // coastal
  const slr = findStat(hazard, 'slr');
  const v = statNumber(slr) ?? (hazard.bigStat?.unit === 'm' ? hazard.bigStat.value : null);
  const val = v === null ? '—' : fmt(v, 2);
  return {
    key: 'slr', value: val, unit: `m sea-level rise by ${y}`,
    plain: v === null ? 'sea-level data unavailable' : `+${val} m sea-level rise by ${y}`,
    compact: v === null ? '—' : `${val} m SLR`,
    stat: slr || undefined, range: rangeText(slr),
  };
}

export function hazardPhysicalShort(hazard: Hazard, year?: number): string {
  const lead = hazardLead(hazard, year);
  if (hazard.key === 'dry') {
    const pr = findStat(hazard, 'pr');
    const spei = findStat(hazard, 'spei12');
    const sv = statNumber(spei);
    const pct = pctChangeText(pr);
    const leadTxt = lead.value === '—' ? 'drying data unavailable' : `${lead.value}-day longest dry spell a year`;
    const parts = [leadTxt];
    if (pct) parts.push(`rainfall ${pct}`);
    if (sv !== null) parts.push(`SPEI-12 ${fmt(sv, 2)}`);
    return parts.join(' · ');
  }
  if (hazard.key === 'wet') {
    const rx1 = findStat(hazard, 'rx1day');
    const one = statNumber(rx1);
    const parts = [lead.plain];
    if (one !== null) parts.push(`heaviest day ${fmt(one, 0)} mm`);
    return parts.join(' · ');
  }
  if (hazard.key === 'coastal') {
    const elev = findStat(hazard, 'elev');
    const dist = findStat(hazard, 'coastDist');
    const ev = statNumber(elev);
    const dv = statNumber(dist);
    const bits = [lead.plain];
    if (ev !== null) bits.push(`elevation ${fmt(ev, 0)} m`);
    if (dv !== null) bits.push(`${fmt(dv, dv < 10 ? 1 : 0)} km from coast`);
    return bits.join(' · ');
  }
  return lead.plain;
}

/** Compact physical sentence for a hazard card / breakdown row. */
export function hazardDriverCompact(hazard: Hazard, year?: number): string {
  const lead = hazardLead(hazard, year);
  if (hazard.key === 'heat') {
    const feelsStat = findStat(hazard, 'hi35');
    const hd40Stat = findStat(hazard, 'hd40');
    const feels = statNumber(feelsStat);
    const hd40 = statNumber(hd40Stat);
    const extra: string[] = [];
    if (hd40 !== null && hd40 > 0) extra.push(`${fmt(hd40, hd40Stat?.decimals ?? 0)} d ≥40°C`);
    else if (feels !== null && feels > 0) extra.push(`${fmt(feels, 0)} d feels ≥35°C`);
    return `${lead.plain}${extra.length ? ` · ${extra[0]}` : ''}`;
  }
  if (hazard.key === 'dry') {
    const pr = findStat(hazard, 'pr');
    const spei = findStat(hazard, 'spei12');
    const sv = statNumber(spei);
    const pct = pctChangeText(pr);
    const bits = [lead.plain];
    if (pct) bits.push(`rain ${pct}`);
    if (sv !== null) bits.push(`SPEI ${fmt(sv, 2)}`);
    return bits.join(' · ');
  }
  if (hazard.key === 'water') {
    return `${lead.plain}${hazard.label ? ` · ${hazard.label.replace(/\s*\([^)]*\)\s*/g, '')} basin` : ''}`;
  }
  if (hazard.key === 'wet') {
    const rx1 = statNumber(findStat(hazard, 'rx1day'));
    return `${lead.plain}${rx1 !== null ? ` · 1-day ${fmt(rx1, 0)} mm` : ''}`;
  }
  const elev = statNumber(findStat(hazard, 'elev'));
  const dist = statNumber(findStat(hazard, 'coastDist'));
  if (hazard.applicable === false) {
    return `${lead.plain} · outside low-lying coastal scoring band${dist !== null ? ` (${fmt(dist, dist < 10 ? 1 : 0)} km inland)` : ''}`;
  }
  return `${lead.plain}${elev !== null ? ` · ${fmt(elev, 0)} m elevation` : ''}${dist !== null ? ` · ${fmt(dist, dist < 10 ? 1 : 0)} km from coast` : ''}`;
}

export interface DriverItem { key: string; label: string; short: string; long: string }

export function localDriverItems(r: Report): DriverItem[] {
  const observedMode = r.meta.dataMode === 'observed';
  const latest = r.observed?.ok ? r.observed.latest : null;
  if (observedMode && latest) {
    const items: DriverItem[] = [];
    const yLabel = `${latest.year}${latest.ytd ? ' to date' : ''}`;
    if (latest.days35 !== null && latest.days35 !== undefined) {
      items.push({
        key: 'heat', label: 'Heat',
        short: `${fmt(latest.days35, 0)} d ≥35°C`,
        long: `${fmt(latest.days35, 0)} ${Number(latest.days35) === 1 ? 'day' : 'days'} ≥35°C in ${yLabel} (hottest day ${fmt(latest.max, 1)}°C)`,
      });
    }
    if (latest.rx5day !== null && latest.rx5day !== undefined) {
      items.push({
        key: 'wet', label: 'Rain',
        short: `${fmt(latest.rx5day, 0)} mm 5-day rain`,
        long: `${fmt(latest.rx5day, 0)} mm heaviest 5-day rain in ${yLabel}`,
      });
    }
    return items;
  }
  const keys: string[] = Array.isArray(r.summary?.topHazards) && r.summary.topHazards.length
    ? r.summary.topHazards
    : Object.values(r.hazards)
        .filter((h) => h.score !== null && h.score !== undefined && h.applicable !== false)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .map((h) => h.key);
  const items: DriverItem[] = [];
  for (const key of keys) {
    const h = (r.hazards as Record<string, Hazard>)[key];
    if (!h) continue;
    if (r.meta.dataMode === 'observed' && (key === 'dry' || key === 'water' || key === 'coastal')) continue;
    const lead = hazardLead(h, r.meta.year);
    if (lead.value === '—' && !h.level) continue;
    let short = lead.compact;
    let long = hazardPhysicalShort(h, r.meta.year);
    if (key === 'heat') {
      const feels = statNumber(findStat(h, 'hi35'));
      short = `${lead.compact}`;
      long = hazardPhysicalShort(h, r.meta.year) + (feels !== null && feels > 0 ? ` (${fmt(feels, 0)} days feel ≥35°C)` : '');
    } else if (key === 'dry') {
      const pr = findStat(h, 'pr');
      const pct = pctChangeText(pr);
      short = `${lead.compact}${pct ? ` · rain ${pct}` : ''}`;
    } else if (key === 'water') {
      short = `${lead.value === '—' ? '—' : `${lead.value}% supply`}`;
      long = h.label ? `${lead.plain} (Aqueduct: ${h.label})` : lead.plain;
    } else if (key === 'wet') {
      const pct = pctChangeText(findStat(h, 'rx5day'));
      short = `${lead.compact}${pct ? ` (${pct})` : ''}`;
    } else if (key === 'coastal') {
      short = lead.compact;
    }
    items.push({ key, label: h.title, short, long });
  }
  return items;
}

export function localDriversShort(r: Report, max = 2): string {
  const items = localDriverItems(r).slice(0, max);
  return items.length ? items.map((i) => i.short).join(' · ') : `${r.cooked.localLevel} local hazard band`;
}

export function localDriversLong(r: Report, max = 2): string {
  const items = localDriverItems(r).slice(0, max);
  return items.length ? items.map((i) => i.long).join('; ') : `${r.cooked.localLevel} local hazard band`;
}

export function systemicPhysicalDriver(r: Report): { short: string; long: string } {
  const s = r.systemic;
  const warm = `${fmt(s.warmingC, 1)}°C warming`;
  const uk = s.ukExposure;
  let short = `~${warm} · food, trade & tipping exposure`;
  let long = `shared worldwide exposure at ~${warm} — imported food, trade, supply chains, tipping points and conflict; not a local probability`;
  if (uk && uk.foodImportsPct !== null && uk.foodImportsPct !== undefined) {
    short = `~${warm} · ~${Math.round(uk.foodImportsPct)}% food imported`;
    long = `shared worldwide exposure at ~${warm}, including ~${Math.round(uk.foodImportsPct)}% of food imported by value, trade, ports and AMOC-sensitive agriculture; not a local probability`;
  } else if (s.modifierNotes?.some((m) => /high-income/i.test(m))) {
    short = `~${warm} · high-income trade exposure`;
    long = `shared worldwide exposure at ~${warm}, including high-income trade, finance and imported-supply exposure; not a local probability`;
  }
  return { short, long };
}

export function extremeStatsFor(e: ExtremeData, key: string): ExtremeComponent | undefined {
  return e.components?.find((c) => c.key === key);
}

function exStat(c: ExtremeComponent | undefined, label: string): number | null {
  const s = c?.stats?.find((x) => x.label === label);
  if (!s || s.value === null || s.value === undefined || Number.isNaN(Number(s.value))) return null;
  return Number(s.value);
}

export function extremeActiveDrivers(e: ExtremeData): string[] {
  if (e.events?.length) return e.events.map((ev) => ev.label);
  const names: Record<string, string> = {
    heat: 'Extreme heat', wildfire: 'Wildfire weather', rain: 'Extreme rainfall', cyclone: 'Tropical cyclone exposure', amoc: 'AMOC collapse watch',
  };
  return e.components.filter((c) => c.active && c.key !== 'heat' && c.key !== 'rain' && c.level !== 'Low').map((c) => names[c.key] || c.title);
}

export interface ExtremeLead {
  value: string;
  unit: string;
  label: string;
  compact: string;
  plain: string;
  drivers: string[];
}

export function extremeLead(e: ExtremeData): ExtremeLead {
  const heat = extremeStatsFor(e, 'heat');
  const rain = extremeStatsFor(e, 'rain');
  const cyclone = extremeStatsFor(e, 'cyclone');
  const hd35 = exStat(heat, 'Days above 35°C');
  const hd40 = exStat(heat, 'Days above 40°C');
  const feels39 = exStat(heat, 'Days that feel ≥39°C');
  const rx5 = exStat(rain, 'Heaviest 5-day rain');
  const cycloneChance = exStat(cyclone, 'Cat 1+ storm chance, SSP2-4.5 2035–2064')
    ?? exStat(cyclone, 'Cat 1+ storm chance, 1951–2014');
  const drivers = extremeActiveDrivers(e);
  const make = (v: string, unit: string, label: string, compact: string): ExtremeLead => ({
    value: v, unit, label, compact, plain: `${v} ${label}`, drivers,
  });
  if (hd35 !== null && hd35 >= 5) return make(fmt(hd35, 0), 'days ≥35°C / yr', 'days ≥35°C a year', `${fmt(hd35, 0)} d ≥35°C`);
  if (hd40 !== null && hd40 >= 1) return make(fmt(hd40, hd40 < 10 ? 1 : 0), 'days ≥40°C / yr', 'days ≥40°C a year', `${fmt(hd40, hd40 < 10 ? 1 : 0)} d ≥40°C`);
  if (feels39 !== null && feels39 >= 5) return make(fmt(feels39, 0), 'days feeling ≥39°C / yr', 'days feeling ≥39°C a year', `${fmt(feels39, 0)} d feels ≥39°C`);
  if (cyclone?.active && cycloneChance !== null && cycloneChance >= 1) {
    return make(`${fmt(cycloneChance, 1)}%`, 'Cat 1+ storm chance / yr', 'annual chance of a Category 1+ storm', `${fmt(cycloneChance, 1)}%/yr cyclone`);
  }
  if (rx5 !== null && rx5 >= 1) return make(fmt(rx5, 0), 'mm heaviest 5-day rain', 'mm in the heaviest 5-day rain', `${fmt(rx5, 0)} mm 5-day`);
  if (hd35 !== null && hd35 > 0) return make(fmt(hd35, 1), 'days ≥35°C / yr', 'days ≥35°C a year', `${fmt(hd35, 1)} d ≥35°C`);
  return make(e.level, 'extreme-weather band', 'extreme-weather band', `${e.level} band`);
}

export function extremePhysicalLine(e: ExtremeData): string {
  const lead = extremeLead(e);
  const drivers = lead.drivers.slice(0, 2).join(' + ');
  return `${e.level} extreme-weather band · ${lead.compact}${drivers ? ` · ${drivers} active` : ''}`;
}

export function extremeShort(e: ExtremeData): string {
  const lead = extremeLead(e);
  const driver = lead.drivers[0];
  return `${lead.compact}${driver ? ` · ${driver}` : ''}`;
}

export interface GapPhysical {
  value: string;
  unit: string;
  label: string;
  plain: string;
  compact: string;
  extras: { key: string; label: string; value: string }[];
}

export function gapPhysical(r: Report): GapPhysical {
  const g = r.gap;
  const hd35 = Number(g.extraHd35) || 0;
  const hd40 = Number(g.extraHd40) || 0;
  const hi39 = Number(g.extraHi39) || 0;
  const rx5 = Number(g.extraRx5) || 0;
  const extras = [
    { key: 'hd35', label: 'Extra days ≥35°C', value: `${fmtSigned(hd35, hd35 > 0 && hd35 < 10 ? 1 : 0)} d/yr` },
    { key: 'hd40', label: 'Extra days ≥40°C', value: `${fmtSigned(hd40, hd40 > 0 && hd40 < 10 ? 1 : 0)} d/yr` },
    { key: 'hi39', label: 'Extra days feeling ≥39°C', value: `${fmtSigned(hi39, hi39 > 0 && hi39 < 10 ? 1 : 0)} d/yr` },
    { key: 'rx5', label: 'Extra heaviest 5-day rain', value: `${fmtSigned(rx5, Math.abs(rx5) < 10 ? 1 : 0)} mm` },
  ];
  const heatOpts = [
    { v: hd35, unit: 'd ≥35°C / yr', label: 'more days ≥35°C a year', compact: `${fmtSigned(hd35, hd35 < 10 ? 1 : 0)} d ≥35°C` },
    { v: hd40, unit: 'd ≥40°C / yr', label: 'more days ≥40°C a year', compact: `${fmtSigned(hd40, hd40 < 10 ? 1 : 0)} d ≥40°C` },
    { v: hi39, unit: 'days feeling ≥39°C / yr', label: 'more days feeling ≥39°C a year', compact: `${fmtSigned(hi39, hi39 < 10 ? 1 : 0)} d feels ≥39°C` },
  ];
  const heatPick = [...heatOpts].sort((a, b) => b.v - a.v)[0];
  if (heatPick.v >= 1) {
    const value = `${fmtSigned(heatPick.v, heatPick.v < 10 ? 1 : 0)}${heatPick.unit.startsWith('d ') ? ' d' : ' d'}`;
    return {
      value, unit: heatPick.unit, label: heatPick.label,
      plain: `${fmtSigned(heatPick.v, heatPick.v < 10 ? 1 : 0)} ${heatPick.unit}`,
      compact: heatPick.compact, extras,
    };
  }
  if (Math.abs(rx5) >= 1) {
    const dec = Math.abs(rx5) < 10 ? 1 : 0;
    const value = `${fmtSigned(rx5, dec)} mm`;
    return {
      value, unit: 'heaviest 5-day rain', label: rx5 >= 0 ? 'heavier 5-day rain' : 'lighter 5-day rain',
      plain: `${value} in the heaviest 5-day rain`, compact: value, extras,
    };
  }
  if (hd35 > 0) {
    return {
      value: `${fmtSigned(hd35, 1)} d`, unit: '≥35°C / yr', label: 'more days ≥35°C a year',
      plain: `${fmtSigned(hd35, 1)} days ≥35°C a year`, compact: `${fmtSigned(hd35, 1)} d ≥35°C`, extras,
    };
  }
  return {
    value: '≈0', unit: 'physical gap', label: 'similar heat & rain extremes',
    plain: 'little difference in heat or rainfall extremes', compact: 'similar extremes', extras,
  };
}

export interface PhysicalVerdict {
  short: string;
  oneBreath: string;
  localDriversShort: string;
  localDriversLong: string;
  systemicShort: string;
  systemicLong: string;
  localBand: string;
  systemicBand: string;
  tierShort: string;
  observedMode: boolean;
  observedUnavailable: boolean;
}

function observedOneBreath(r: Report): string {
  const latest = r.observed?.ok ? r.observed.latest : null;
  if (!latest) {
    return `Observed ${r.meta.year} history is unavailable for ${r.meta.place} (${r.observed?.error || 'no data'}). Projection context is shown for comparison, not as an observed value.`;
  }
  const dateLabel = `${latest.year}${latest.ytd ? ` to ${latest.lastDate}` : ''}`;
  const bits: string[] = [];
  const dayWord = (n: number | null | undefined) => Number(n) === 1 ? 'day' : 'days';
  bits.push(`${fmt(latest.days35, 0)} ${dayWord(latest.days35)} ≥35°C`);
  if (latest.days40 !== null && latest.days40 !== undefined) bits.push(`${fmt(latest.days40, 0)} ${dayWord(latest.days40)} ≥40°C`);
  if (latest.feel35 !== null && latest.feel35 !== undefined) bits.push(`${fmt(latest.feel35, 0)} ${dayWord(latest.feel35)} feeling ≥35°C`);
  if (latest.rx5day !== null && latest.rx5day !== undefined) bits.push(`${fmt(latest.rx5day, 0)} mm heaviest 5-day rain`);
  if (latest.max !== null && latest.max !== undefined) bits.push(`hottest day ${fmt(latest.max, 1)}°C`);
  return `In ${dateLabel}, observed reanalysis at ${r.meta.place} recorded ${bits.join(', ')}. The partial observed local screen is ${r.cooked.localLevel.toLowerCase()} (heat + rain extremes only; SPEI-12 drying, basin water stress and coastal exposure are not single-year observations and are excluded, not scored as zero). Compare with the ${r.meta.scenarioCode} same-year and 2050 forecasts in the Reality check.`;
}

/**
 * Frontend-built, physical-first verdict copy. Replaces server verdict strings
 * that embed raw 0–100 numbers, while preserving the same honesty caveats.
 */
export function physicalVerdict(r: Report): PhysicalVerdict {
  const observedMode = r.meta.dataMode === 'observed';
  const observedUnavailable = r.meta.dataMode === 'observed-unavailable';
  const place = r.meta.place;
  const localBand = r.cooked.localLevel;
  const systemicBand = r.cooked.systemicLevel;
  const tierShort = r.cooked.tier.short;
  const localShort = localDriversShort(r);
  const localLong = localDriversLong(r);
  const sys = systemicPhysicalDriver(r);
  const htM = (r.humanToll.selected.central / 1e6).toFixed(1);
  const warm = fmt(r.systemic.warmingC, 1);

  let short: string;
  let oneBreath: string;
  if (observedMode) {
    const latest = r.observed?.ok ? r.observed.latest : null;
    if (latest) {
      const ytd = latest.ytd ? ' to date' : '';
      short = `Observed ${r.meta.year} at ${place}: ${fmt(latest.days35, 0)} ${Number(latest.days35) === 1 ? 'day' : 'days'} ≥35°C${ytd}, hottest ${fmt(latest.max, 1)}°C and ${fmt(latest.rx5day, 0)} mm heaviest 5-day rain. Partial local screen: ${localBand.toLowerCase()} (heat + rain extremes only; drying, water stress and coastal exposure are not observed for one year).`;
    } else {
      short = `Observed ${r.meta.year} history is unavailable for ${place}; projection context is shown, not an observed value.`;
    }
    oneBreath = observedOneBreath(r);
  } else {
    short = `Overall risk ${tierShort.toLowerCase()} — worse of local hazard and global chain risk, never an average. Local hazard ${localBand.toLowerCase()} (${localShort}); global chain risk ${systemicBand.toLowerCase()} at ~${warm}°C shared worldwide. Worldwide heatwave deaths ~${htM}M/yr in the 2090s (${r.humanToll.level} global band, not ${place}).`;
    const summary = sanitizeScoreCopy(r.summary?.oneBreath || '');
    const sysLine = `The overall band is ${tierShort.toLowerCase()} because the worse of local (${localBand.toLowerCase()}) and shared global chain risk (${systemicBand.toLowerCase()} at ~${warm}°C) governs; worldwide heatwave deaths are a separate ${r.humanToll.level.toLowerCase()} global burden (~${htM}M/yr in the 2090s, heatwave-only, not ${place}).`;
    oneBreath = summary ? `${summary} ${sysLine}` : `${localLong}. ${sys.long}.`;
    if (observedUnavailable) {
      oneBreath = `Observed ${r.meta.year} history is unavailable for ${place}; the projection context below is shown for comparison, not as an observed value. ${oneBreath}`;
    }
  }
  return {
    short, oneBreath,
    localDriversShort: localShort, localDriversLong: localLong,
    systemicShort: sys.short, systemicLong: sys.long,
    localBand, systemicBand, tierShort, observedMode, observedUnavailable,
  };
}

export function migrationPill(r: Report): string {
  const m = r.migration;
  const inbound = m.crossBorder?.inbound?.found ? m.crossBorder.inbound : null;
  if (!m.covered) {
    if (inbound) return `Migration: internal model blind spot · inbound ceiling ${fmtPeopleShort(inbound.migrants)} people by ${inbound.dataYear} (not a forecast)`;
    return 'Migration: internal model blind spot (rich-country gap)';
  }
  if (m.local?.found) {
    const rel = m.local.relPct !== null && m.local.relPct !== undefined
      ? `${m.local.relPct > 0 ? '+' : '−'}${Math.abs(m.local.relPct).toFixed(Math.abs(m.local.relPct) < 1 ? 2 : 1)}%`
      : null;
    const people = m.local.net !== null ? ` (${m.local.net > 0 ? '+' : '−'}${fmtPeopleShort(Math.abs(m.local.net))} people)` : '';
    return `Migration: ${m.local.label.toLowerCase()}${rel ? ` · ${rel} vs no-climate world by ${m.dataYear || 2050}` : ''}${people}`;
  }
  if (m.country) return `Migration: national picture only · ${fmtPeopleShort(m.country.migrants)} internal climate migrants by ${m.dataYear || 2050} (${fmt(m.country.sharePct, 1)}% of population)`;
  return 'Migration: national picture only';
}

export function fmtPeopleShort(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  const a = Math.abs(Number(n));
  if (a >= 1e6) return `${(Number(n) / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(Number(n) / 1e3)}k`;
  return String(Math.round(Number(n)));
}

export function fmtPeopleLong(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('en-US');
}

export function scenarioPhysical(s: ScenarioComparison): string {
  const hd35 = s.hd35 === null || s.hd35 === undefined ? '—' : fmt(s.hd35, 0);
  return `${hd35} d ≥35°C/yr · ${s.tier.short} band`;
}

export function scenarioPhysicalShort(s: ScenarioComparison): string {
  const hd35 = s.hd35 === null || s.hd35 === undefined ? '—' : fmt(s.hd35, 0);
  return `${hd35} d ≥35°C`;
}

export interface AreaDisplay {
  level: string;
  driver: string;
  estimateValue: string;
  context: string;
  metrics: { label: string; value: string; note?: string }[];
}

function isBandOnly(text: string): boolean {
  const t = text.trim();
  return /^(low|moderate|high|severe|very high|extreme)(\s+band)?$/i.test(t) || /^(low|moderate|high|very high|extreme)\s+·\s+band$/i.test(t);
}

function hasPhysicalUnit(text: string): boolean {
  return /(%|°c|mm|m³|km|\bm\b|\bpeople\b|\bdeaths?\b|\ba year\b|\/yr|billion|million|days?|nights?|×)/i.test(text);
}

export function areaDisplay(a: ImpactArea): AreaDisplay {
  const metrics = (a.metrics || []).map((m) => ({
    label: m.label.replace(/\bimpact score\b/gi, 'impact'),
    value: sanitizeScoreCopy(m.value),
    note: m.note ? sanitizeScoreCopy(m.note) : undefined,
  }));
  const estVal = sanitizeScoreCopy(a.estimate?.value || '');
  let driver = estVal;
  if (!driver || isBandOnly(driver)) {
    const physicalMetrics = metrics.filter((m) => !isBandOnly(m.value) && hasPhysicalUnit(m.value));
    const physical = physicalMetrics.find((m) => /local|climate|heat|rain|drought|flood|cyclone|hazard|withdraw|freshwater/i.test(m.label)) || physicalMetrics[0];
    if (physical) driver = `${physical.value}${physical.label ? ` · ${physical.label.replace(/\s*\([^)]*\)\s*/g, ' ').trim()}` : ''}`;
    else driver = `${a.level} band`;
  }
  const label = (a.estimate?.label || '').replace(/\bimpact score\b/gi, 'impact').replace(/\bexposure score\b/gi, 'exposure');
  const context = sanitizeScoreCopy(a.estimate?.context || '');
  return {
    level: a.level,
    driver,
    estimateValue: estVal && !isBandOnly(estVal) ? estVal : `${a.level} band`,
    context,
    metrics,
    ...(label ? {} : {}),
  };
}

export function areaEstimateLabel(a: ImpactArea): string {
  return (a.estimate?.label || '').replace(/\bimpact score\b/gi, 'impact').replace(/\bexposure score\b/gi, 'exposure');
}

function band(score: number): string {
  return hazardBandForScore(score);
}

/**
 * Remove raw 0–100 index numbers from server-authored prose, turning them into
 * plain bands where needed. Physical numbers (days, mm, %, °C, people, years)
 * are preserved. Method, receipts and API payloads remain the numerical record.
 */
export function sanitizeScoreCopy(input: string | null | undefined): string {
  if (!input) return '';
  let s = String(input);
  s = s.replace(/\bLocal physical hazard (\d+(?:\.\d+)?)\s*\/\s*100\s*[—–-]\s*/gi, (_m, n) => `${band(Number(n)).toLowerCase()} direct local hazard — `);
  s = s.replace(/Extreme Weather Index is (\d+(?:\.\d+)?)\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, _n, b) => `extreme-weather band is ${b}`);
  s = s.replace(/Extreme Weather Index (\d+(?:\.\d+)?)\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, _n, b) => `extreme-weather band: ${b}`);
  s = s.replace(/Extreme Weather Index is (\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, n) => `extreme-weather band is ${band(Number(n))}`);
  s = s.replace(/Extreme Weather Index (\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, n) => `extreme-weather band: ${band(Number(n))}`);
  s = s.replace(/\bEWI\s+(\d+(?:\.\d+)?)\s*\/\s*100\s*(?:\(([^)]+)\))?/gi, (_m, n, b) => `extreme-weather band ${b || band(Number(n))}`);
  // Component lists: "extreme heat 69/100 · wildfire 36/100 · extreme rainfall 27/100."
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s+(\d+(?:\.\d+)?)\s*\/\s*100(?=\s*(?:·|\.|,|;|$))/gi, (_m, subject) => subject.trim());
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s+\d+(?:\.\d+)?\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, subject, b) => `${subject} (${b} band)`);
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s+scores?\s+(\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, subject, n) => `${subject} is in the ${band(Number(n))} band`);
  s = s.replace(/screening score\s+(\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, n) => `screening band: ${band(Number(n))}`);
  s = s.replace(/\bscore of\s+(\d+(?:\.\d+)?)\s*\/\s*100(?:\s*\(([^)]+)\))?/gi, (_m, n, b) => `${b || band(Number(n))} band`);
  s = s.replace(/\bscore\s+(\d+(?:\.\d+)?)\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, _n, b) => `${b} band`);
  s = s.replace(/\bscore\s+(\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, n) => `${band(Number(n))} band`);
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s+(?:score|index)\s*(\d+(?:\.\d+)?)\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, subject, _n, b) => `${subject} ${b} band`);
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s+(?:score|index)\s*(\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, subject, n) => `${subject} ${band(Number(n))} band`);
  s = s.replace(/([A-Za-z][A-Za-z &-]+?)\s*\((\d+(?:\.\d+)?)\s*\/\s*100\)/gi, (_m, subject) => subject.trim());
  s = s.replace(/(\d+(?:\.\d+)?)\s*\/\s*100\s*·\s*(Low|Moderate|High|Severe|Very high|Extreme)\b/gi, (_m, _n, b) => `${b} band`);
  s = s.replace(/\b(Low|Moderate|High|Severe|Very high|Extreme)\s*·\s*(\d+(?:\.\d+)?)\s*\/\s*100/gi, (_m, b) => `${b} band`);
  s = s.replace(/(\d+(?:\.\d+)?)\s*\/\s*100\s*\(([^)]+)\)/gi, (_m, _n, b) => `${b} band`);
  s = s.replace(/\b(\d+(?:\.\d+)?)\s*\/\s*100\b/gi, (_m, n) => `${band(Number(n))} band`);
  s = s.replace(/\bdominant score\b/gi, 'dominant hazard');
  s = s.replace(/\bhazard scores keep climbing\b/gi, 'hazard bands keep climbing');
  s = s.replace(/\blocal physical hazard score\b/gi, 'local physical hazard band');
  s = s.replace(/\bshared-exposure score\b/gi, 'shared-exposure band');
  s = s.replace(/\bheat-related death score\b/gi, 'heat-related death estimate');
  s = s.replace(/\bwatch score\b/gi, 'watch band');
  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([.,;])/g, '$1');
  return s;
}

export function physicalProgressionSummary(p: ProgressionData, r?: Report | null): string {
  let s = p.summary || '';
  const m = s.match(/^(.*?) starts at [\d.]+\s*\/\s*100 on direct local physical hazard \(([^)]+)\) in 2025 [—–-] (.*)$/s);
  if (m) {
    const localBand = (p.startTier?.short || r?.cooked?.localLevel || 'local').toLowerCase();
    s = `${m[1]} starts with a ${localBand} direct local hazard (local only) in 2025 — ${m[3]}`;
  } else {
    s = s.replace(/starts at [\d.]+\s*\/\s*100 on direct local physical hazard \(([^)]+)\)/i, 'starts with $1 direct local hazard');
  }
  return sanitizeScoreCopy(s);
}

export interface ChapterDisplay {
  title: string;
  metricLine: string | null;
  detail: string;
}

const PILLAR_TITLE: Record<string, string> = {
  heat: 'Heat', dry: 'Drying', water: 'Water stress', wet: 'Rain & rivers', coastal: 'Coastal exposure', extreme: 'Extreme weather', migration: 'Migration',
};

/** Physical-first chapter copy for progression lists, story view and the clip. */
export function chapterDisplay(c: ProgressionChapter, r?: Report | null): ChapterDisplay {
  const pillar = PILLAR_TITLE[c.pillar] || c.pillar;
  if (c.kind === 'start') {
    // Always use the 2025 baseline captured by the progression, never the currently selected
    // year's report values (which previously made the 2025 card show 2100 numbers/bands).
    const observedCaveat = r?.meta.dataMode === 'observed' ? ' Projection baseline for 2025 — observed actuals are in the Reality check.' : '';
    const level = c.level ? sanitizeScoreCopy(c.level) : '';
    const detail = sanitizeScoreCopy(c.detail);
    return {
      title: c.title,
      metricLine: level ? `Starting point in 2025: ${level} (local only)` : (c.metricLine ? sanitizeScoreCopy(c.metricLine) : null),
      detail: `${detail}${observedCaveat}`,
    };
  }
  if (c.kind === 'level') {
    const level = c.level || (c.score !== null && c.score !== undefined ? band(Number(c.score)) : '—');
    let metricLine = sanitizeScoreCopy(c.metricLine || '');
    if (c.metricLine && /\/\s*100/.test(c.metricLine)) {
      if (c.pillar === 'extreme') metricLine = `Extreme-weather band: ${level}`;
      else metricLine = `${pillar} band: ${level}`;
    }
    let detail = sanitizeScoreCopy(c.detail);
    if (c.pillar === 'extreme') detail = detail.replace(/extreme-weather band is (\w+)/gi, 'extreme-weather band is $1');
    return {
      title: c.title,
      metricLine: metricLine || null,
      detail,
    };
  }
  return {
    title: c.title,
    metricLine: c.metricLine ? sanitizeScoreCopy(c.metricLine) : null,
    detail: sanitizeScoreCopy(c.detail),
  };
}

/** One-line physical driver summary used in chart footers / cards. */
export function physicalDriversInline(r: Report): string {
  const bits: string[] = [];
  const lead = (k: string) => localDriverItems(r).find((i) => i.key === k);
  const keys: string[] = r.meta.dataMode === 'observed' ? ['heat', 'wet'] : (r.summary?.topHazards?.length ? r.summary.topHazards : ['heat', 'dry', 'water', 'wet', 'coastal']);
  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    const item = lead(k);
    if (item) bits.push(item.long);
    if (bits.length >= 2) break;
  }
  return bits.join('; ');
}

export function tierColorName(level: string): string {
  return level;
}

/** Extract a local hazard's physical lead in a short unit for breakdown rows. */
export function breakdownPhysical(h: Hazard | undefined, r: Report): string {
  if (!h) return '—';
  if (r.meta.dataMode === 'observed' && (h.key === 'dry' || h.key === 'water' || h.key === 'coastal')) return h.level === 'Not observed' ? 'Not observed' : hazardPhysicalShort(h, r.meta.year);
  if (h.key === 'heat') {
    const lead = hazardLead(h, r.meta.year);
    const feelsStat = findStat(h, 'hi35');
    const hd40Stat = findStat(h, 'hd40');
    const feels = statNumber(feelsStat);
    const hd40 = statNumber(hd40Stat);
    if (lead.value === '—') return 'Not observed';
    if (hd40 !== null && hd40 > 0) return `${lead.value} d ≥35°C/yr · ${fmt(hd40, hd40Stat?.decimals ?? 0)} d ≥40°C`;
    if (feels !== null && feels > 0) return `${lead.value} d ≥35°C/yr · ${fmt(feels, feelsStat?.decimals ?? 0)} d feels ≥35°C`;
    const hd30 = statNumber(findStat(h, 'hd30'));
    return `${lead.value} d ≥35°C/yr${hd30 !== null && hd30 > 0 ? ` · ${fmt(hd30, 0)} d ≥30°C` : ''}`;
  }
  if (h.key === 'dry') {
    const lead = hazardLead(h, r.meta.year);
    const pct = pctChangeText(findStat(h, 'pr'));
    const spei = statNumber(findStat(h, 'spei12'));
    const bits = [lead.value === '—' ? 'Not observed' : lead.plain];
    if (pct) bits.push(`rain ${pct}`);
    if (spei !== null) bits.push(`SPEI ${fmt(spei, 2)}`);
    return bits.join(' · ');
  }
  if (h.key === 'water') {
    const lead = hazardLead(h, r.meta.year);
    if (lead.value === '—') return h.level === 'Not observed' ? 'Not observed' : 'No basin data';
    return `${lead.value}% renewable supply withdrawn`;
  }
  if (h.key === 'wet') {
    const lead = hazardLead(h, r.meta.year);
    const pct = pctChangeText(findStat(h, 'rx5day'));
    return `${lead.value === '—' ? 'Not observed' : `${lead.value} mm heaviest 5-day rain`}${pct ? ` (${pct})` : ''}`;
  }
  const lead = hazardLead(h, r.meta.year);
  const elev = statNumber(findStat(h, 'elev'));
  const dist = statNumber(findStat(h, 'coastDist'));
  return `${lead.value === '—' ? 'No SLR data' : `+${lead.value} m SLR by ${r.meta.year}`}${h.applicable === false ? ' · outside low-lying coastal band' : ''}${elev !== null ? ` · ${fmt(elev, 0)} m elev.` : ''}${dist !== null ? ` · ${fmt(dist, dist < 10 ? 1 : 0)} km coast` : ''}`;
}

export function scoreDisclosureText(r: Report): string {
  return `${scoreRounded(r.score.value)}/100`;
}
