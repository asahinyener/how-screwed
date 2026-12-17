export type ScenarioKey = 'ssp126' | 'ssp245' | 'ssp370' | 'ssp585';
export type MapMode = 'land' | 'heat' | 'dry' | 'wet' | 'extreme' | 'migration' | 'inbound';

export interface Tier {
  key: string;
  label: string;
  short: string;
}

export interface Stat {
  key: string;
  label: string;
  value: number | null;
  base: number | null;
  range: [number, number] | null;
  delta: number | null;
  deltaUnit: string;
  percentChange: number | null;
  unit: string;
  decimals: number;
  note: string | null;
}

export interface BigStat {
  value: number | null;
  base: number | null;
  unit: string;
  label: string;
  what?: string;
}

export interface Hazard {
  key: 'heat' | 'dry' | 'water' | 'wet' | 'coastal';
  title: string;
  score: number | null;
  low: number | null;
  high: number | null;
  level: string;
  headline: string;
  applicable?: boolean;
  bigStat: BigStat | null;
  stats: Stat[];
  mechanism: string;
  evidenceNote: string | null;
  label?: string;
  baselineLabel?: string;
  components?: { elevation: number; proximity: number; aqueduct: number; seaLevel: number } | null;
}

export interface BreakdownItem {
  key: string;
  label: string;
  score: number;
  weight: number;
  weightPct: number;
  points: number;
  level: string;
  isWorst?: boolean;
}

export interface TimelineData {
  years: number[];
  selected: number[];
  low: number[];
  high: number[];
  selectedYear: number;
  selectedScore: number;
  selectedScenario: ScenarioKey;
}

export interface ScenarioComparison {
  key: ScenarioKey;
  name: string;
  code: string;
  blurb: string;
  score: number;
  heat: number;
  dry: number;
  wet: number;
  water: number | null;
  coastal: number | null;
  hd35: number | null;
  hd40: number | null;
  hi39: number | null;
  selected: boolean;
  tier: Tier;
}

export interface ActionItem {
  id: string;
  kind: 'self' | 'community' | 'system';
  icon: string;
  title: string;
  body: string;
  links?: { label: string; url: string }[];
}

export interface Receipt {
  name: string;
  org: string;
  url: string;
  status: 'ok' | 'warn';
  detail: string;
}

export interface WorkflowStep {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'done' | 'warn';
  detail?: string;
  ms?: number;
  cached?: boolean;
}

export interface SlrSnapshot {
  median: number;
  low: number;
  high: number;
}

export interface MigrationScenario {
  key: ScenarioKey;
  selected: boolean;
  localNet: number | null;
  localRelPct: number | null;
  localDir: 'in' | 'out' | 'low' | null;
  countryMigrants: number;
  countryMin: number;
  countryMax: number;
  countrySharePct: number;
  mixLabel: string;
}

export interface MigrationData {
  covered: boolean;
  countryName: string;
  iso3?: string | null;
  source: string;
  horizonNote: string;
  dataYear?: number;
  requestYear?: number;
  clampedToHorizon?: boolean;
  scenario?: { key: ScenarioKey; mixLabel: string; proxy: boolean };
  local?: {
    found: boolean;
    net: number | null;
    relPct: number | null;
    dir: 'in' | 'out' | 'low';
    strength?: string;
    label: string;
    ncPop: number | null;
    cellLat?: number;
    cellLon?: number;
    cellDeg?: number;
    movedToPopulatedCell?: boolean;
  };
  country?: { migrants: number; min: number; max: number; population: number; sharePct: number; label: string };
  scenarios2050?: MigrationScenario[];
  pressure?: { score: number; level: string; direction: string; directionLabel: string };
  headline: string;
  mechanism: string;
  evidenceNote: string;
  global?: { upTo: number; lowEnd: number; countriesModelled: number; destinationSharePct?: number; internationalMigrants?: number; unDesaYear?: number; regions?: { name: string; upTo: number }[] };
  crossBorder?: CrossBorderData | null;
}

export interface CrossBorderOrigin {
  code: string;
  name: string;
  stock2024: number;
  corridorSharePct: number;
  potential: number;
}
export interface CrossBorderCorridor {
  code: string;
  name: string;
  stock2024: number;
  sharePct: number;
  destStock2024?: number | null;
  destPopulation2024?: number | null;
  potential: number;
}
export interface CrossBorderData {
  available: boolean;
  iso3?: string | null;
  countryName?: string | null;
  scenario?: ScenarioKey;
  mixLabel?: string;
  dataYear?: number;
  requestYear?: number;
  clampedToHorizon?: boolean;
  reason?: string;
  inbound?: {
    found: boolean;
    countryName: string;
    dataYear: number;
    clampedToHorizon: boolean;
    migrants: number;
    byYear: { year: number; migrants: number }[];
    shareOfPopulationPct: number | null;
    per1000Residents: number | null;
    population2024: number | null;
    stock2024: number | null;
    stockPctPopulation: number | null;
    topOrigins: CrossBorderOrigin[];
    p2050: number;
  } | null;
  outbound?: {
    found: boolean;
    countryName: string;
    dataYear: number;
    clampedToHorizon: boolean;
    internalTotal: { migrants: number; min: number; max: number; population: number; sharePct: number } | null;
    corridors: CrossBorderCorridor[];
  } | null;
  world?: { stock2024: number; population2024: number; highIncomeStock2024: number; highIncomeSharePct: number };
  source?: string;
  method?: string;
  caveats?: string[];
}

export interface ThresholdEvent {
  id: string; group?: string; pillar: string; year: number; already: boolean; title: string; metric: string;
  threshold: number; value: number; unit: string; decimals: number; thresholdText: string; because: string;
  tailPct?: string; tailYear?: number | null; tailValue?: number | null; tailLabel?: string | null; tailOnly?: boolean;
}
export interface ThresholdsData {
  scenario: ScenarioKey; scenarioCode: string; scenarioName: string; year: number; events: ThresholdEvent[];
}
export interface ExtremeComponent {
  key: string; title: string; score: number; level: string; active: boolean; weightPct: number;
  stats: { label: string; value: number | null; unit: string; decimals: number }[];
  mechanism: string; note?: string;
}
export interface ExtremeData {
  index: number; level: string; avg: number; worst: number; worstKey: string;
  components: ExtremeComponent[];
  events: { key: string; label: string; score: number; level: string }[];
  scenario: ScenarioKey; source: string; note: string; evidenceNote: string;
}
export interface ObservedYear {
  year: number; days: number; lastDate: string; ytd: boolean; max: number;
  days30: number; days33: number; days35: number; days40: number;
}
export interface ObservedRow {
  key: string; label: string; observed: number | null; projectedMedian: number | null; projectedHotTail: number | null; observedOnly?: boolean;
}
export interface ObservedData {
  ok: boolean;
  source?: string;
  url?: string;
  fetchedAt?: string;
  gridNote?: string;
  error?: string;
  note?: string;
  years?: ObservedYear[];
  latest?: ObservedYear;
  compareYear?: number | null;
  compareYtd?: boolean;
  compareLastDate?: string | null;
  recentAvg?: { years: number; period: string; days30: number; days33: number; days35: number; days40: number } | null;
  rows?: ObservedRow[];
  exceedsKeys?: string[];
  alert?: string | null;
  alertLevel?: 'warn' | 'ok';
  projected?: { year: number; scenarioCode: string; hd30: number | null; hd30P90: number | null; hd35: number | null; hd35P90: number | null; hd40: number | null; hd40P90: number | null };
  why?: string[];
}
export interface ProgressionChapter {
  id: string;
  kind: 'start' | 'threshold' | 'level' | 'horizon';
  pillar: string;
  group?: string;
  year: number;
  already: boolean;
  tailOnly?: boolean;
  level?: string | null;
  score?: number | null;
  title: string;
  metricLine?: string;
  detail: string;
  tailYear?: number | null;
  tailValue?: number | null;
  tailLabel?: string | null;
  tailPct?: string;
  value?: number;
  threshold?: number;
  unit?: string;
  decimals?: number;
}
export interface ProgressionData {
  place: string;
  scenario: ScenarioKey;
  scenarioCode: string;
  scenarioName: string;
  year: number;
  startScore: number;
  startTier: Tier;
  chapters: ProgressionChapter[];
  summary: string;
}
export interface InboundDestination {
  code: string;
  name: string;
  lat: number;
  lon: number;
  highIncome: boolean;
  migrants: number;
  sharePct: number | null;
  per1000: number | null;
  population2024: number | null;
  stock2024: number | null;
}
export interface InboundFlow {
  originCode: string;
  originName: string;
  originLat: number;
  originLon: number;
  destCode: string;
  destName: string;
  destLat: number;
  destLon: number;
  highIncome: boolean;
  potential: number;
  corridorSharePct: number;
}
export interface CrossBorderMapData {
  scenario: ScenarioKey;
  year: number;
  dataYear: number;
  clampedToHorizon: boolean;
  mixLabel: string;
  incomeSource: string;
  world: { stock2024: number; population2024: number; highIncomeStock2024: number; highIncomeSharePct: number };
  destinations: InboundDestination[];
  flows: InboundFlow[];
  flowCountTotal: number;
  source: string;
  method: string;
  caveats: string[];
  note: string;
}
export interface Report {
  meta: {
    place: string;
    country: string;
    year: number;
    scenario: ScenarioKey;
    scenarioName: string;
    scenarioCode: string;
    scenarioBlurb: string;
    windowLabel: string;
    windowCenter: number;
    interpolated: boolean;
    generatedAt: string;
    dataVersion: string;
    lat: number;
    lon: number;
  };
  location: {
    name: string;
    country: string;
    officialCountry: string;
    iso3?: string | null;
    iso2: string | null;
    continent: string | null;
    subregion: string | null;
    lat: number;
    lon: number;
    elevationM: number | null;
    coastDistKm: number | null;
    nearestPlace: { name: string; country: string; distanceKm: number } | null;
  };
  score: {
    value: number;
    low: number | null;
    high: number | null;
    tier: Tier;
    landScore: number;
    weights: Record<string, number>;
    breakdown: BreakdownItem[];
    formulaNote: string;
  };
  summary: {
    oneBreath: string;
    topHazards: string[];
    verdictShort: string;
    gap: {
      lowScore: number;
      selectedScore: number;
      highScore: number;
      lowTier: Tier;
      highTier: Tier;
      extraHd35: number;
      extraHd40: number;
      extraHi39: number;
      extraRx5: number;
      scoreGap: number;
    };
  };
  slr: {
    applicable: boolean;
    target: SlrSnapshot;
    rise2025: number;
    rise2050: number;
    rise2100: SlrSnapshot;
    lowConfidenceNote: string;
  };
  hazards: Record<'heat' | 'dry' | 'water' | 'wet' | 'coastal', Hazard>;
  timeline: TimelineData;
  scenarios: ScenarioComparison[];
  gap: Report['summary']['gap'];
  observed: ObservedData;
  migration: MigrationData;
  extreme: ExtremeData;
  thresholds: ThresholdsData;
  progression: ProgressionData;
  actions: ActionItem[];
  receipts: Receipt[];
  workflow: WorkflowStep[];
}

export interface ScenarioMeta {
  key: ScenarioKey;
  name: string;
  code: string;
  blurb: string;
  warming2100: string;
}

export interface Meta {
  scenarios: ScenarioMeta[];
  steps: { id: string; title: string }[];
  pool: { total: number; byRegion: Record<string, number> };
  dataVersion: string;
}

export interface PlaceResult {
  id: string;
  name: string;
  admin1: string;
  country: string;
  countryCode: string;
  lat: number;
  lon: number;
  population: number;
  timezone: string;
}

export interface RandomCity {
  name: string;
  country: string;
  lat: number;
  lon: number;
  pop: number;
  continent: string;
  gem?: boolean;
  key: string;
  poolSize?: number;
}

export interface VisitedPin {
  key: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  score: number;
  tier: Tier;
  year: number;
  scenario: ScenarioKey;
}
