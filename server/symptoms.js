/**
 * Global symptom timeline API payload.
 *
 * Baked by scripts/bake_symptoms.mjs from the same 0.5° archives that power the map layers:
 *  - threshold crossings of heat, humid heat, extreme heat, severe drought, rain-flood extremes,
 *    the Extreme Weather Index, and Groundswell internal out-/in-migration hotspots;
 *  - 76-year (2025–2100) cumulative/new cells, area and country counts per symptom;
 *  - representative, spatially spread popup events with metric series.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIO_META, SCENARIOS } from './grid.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'symptoms_events.json'), 'utf8'));

export const SYMPTOM_SCENARIOS = SCENARIOS;
export function getSymptomsPayload(scenario) {
  const sc = SCENARIOS.includes(String(scenario)) ? String(scenario) : 'ssp370';
  const d = DATA.scenarios[sc];
  return {
    scenario: sc,
    scenarioCode: SCENARIO_META[sc].code,
    scenarioName: SCENARIO_META[sc].name,
    meta: DATA.meta,
    symptoms: DATA.symptoms,
    byYear: d.byYear,
    events: d.events,
  };
}
