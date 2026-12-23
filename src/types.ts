export type ScenarioKey = 'ssp126' | 'ssp245' | 'ssp370' | 'ssp585';
export type MapView = 'world' | 'local';

export type MapMode = 'land' | 'heat' | 'dry' | 'wet' | 'extreme' | 'migration' | 'inbound' | 'symptoms' | 'closeup' | 'disasters';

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
  hd30?: number | null;
  hd35: number | null;
  hd40: number | null;
  hi39: number | null;
  tr?: number | null;
  tas?: number | null;
  spei12?: number | null;
  cdd?: number | null;
  pr?: number | null;
  rx5day?: number | null;
  rx1day?: number | null;
  txx?: number | null;
  wsdi?: number | null;
  tx95p?: number | null;
  r95p?: number | null;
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
  p05?: number | null;
  p95?: number | null;
  p99?: number | null;
  regional?: boolean;
  reference?: string;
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
  year: number; days: number; lastDate: string; ytd: boolean; complete?: boolean; max: number;
  days30: number; days33: number; days35: number; days40: number;
  maxApparent?: number | null; minTmin?: number | null; feel35?: number | null; feel39?: number | null;
  tr?: number | null; txMean?: number | null; tas?: number | null; pr?: number | null;
  rx1day?: number | null; rx5day?: number | null; cdd?: number | null; precipDays?: number | null;
  hotRun30?: number | null; hotRun35?: number | null; cwd?: number | null; rainyDays?: number | null;
  heavyRain10?: number | null; heavyRain20?: number | null; heavyRain50?: number | null; sdii?: number | null;
  swingDays5?: number | null; swingDays7?: number | null; meanAbsSwing?: number | null;
}
export interface ObservedRow {
  key: string; label: string; observed: number | null; projectedMedian: number | null; projectedHotTail: number | null; observedOnly?: boolean;
}
export type MetricMap = Record<string, number | null>;
export interface HistoryMetricRow {
  key: string; label: string; unit: string; decimals: number; methodNote?: string | null;
  observed: number | null; observedYear: number | null; observedYtd: boolean;
  forecastSameYear: number | null; forecastSelected: number | null; forecast2050: number | null; forecast2100: number | null;
  forecastSelectedP10: number | null; forecastSelectedP90: number | null;
  forecast2050P10: number | null; forecast2050P90: number | null;
  diffSameYear: number | null; diffSelected: number | null; diff2050: number | null; diff2100: number | null;
  exceedsSameYear: boolean; exceedsSelected: boolean; exceeds2050: boolean;
}
export interface HistoryAnnualYear {
  year: number; ytd: boolean; lastDate: string | null; days: number; complete: boolean; max: number | null;
  observed: MetricMap; forecastSameYear: MetricMap; forecast2050: MetricMap;
  deviationsSameYear: MetricMap; deviations2050: MetricMap;
  exceedsSameYear: string[]; exceeds2050: string[];
}
export interface HistoryDeviation {
  key: string; label: string; unit: string; decimals: number;
  observedAvg: number | null; forecastSameAvg: number | null; diffSame: number | null;
  forecast2050: number | null; diff2050: number | null;
  yearsAboveSame: number[]; yearsAbove2050: number[]; completeYears: number[];
}
export interface HistoryData {
  available: boolean;
  schemaVersion: number;
  startYear: number; endYear: number; selectedYear: number; mode: 'observed' | 'projection';
  observedYear: number | null; observedYtd: boolean; observedLastDate: string | null;
  forecastYear: number; scenario: ScenarioKey; scenarioCode: string;
  forecastSelected: MetricMap; forecast2050: MetricMap; forecast2100: MetricMap;
  rows: HistoryMetricRow[];
  annual: HistoryAnnualYear[];
  averages: {
    period: string | null; years: number; yearsList: number[];
    observed: MetricMap; forecastSameYears: MetricMap;
  };
  deviations: HistoryDeviation[];
  headline: string | null;
  alert: string | null; alertLevel: 'warn' | 'ok';
  why: string[];
  note: string;
}
export interface SwingStat {
  min?: number | null; max?: number | null; swing?: number | null; mean?: number | null; years?: number;
  value?: number | null; base?: number | null; delta?: number | null; ratio?: number | null;
  range?: [number | null, number | null] | null;
}
export interface ClimateSwingsData {
  year: number; scenario: ScenarioKey;
  headline: string; note: string;
  observed: {
    period: string | null; years: number;
    hotDays35: SwingStat | null; hotDays40: SwingStat | null; feel35: SwingStat | null;
    tropicalNights: SwingStat | null; annualRain: SwingStat | null;
    heaviest5DayRain: SwingStat | null; heaviest1DayRain: SwingStat | null; drySpellDays: SwingStat | null;
    hottestDay: number | null;
    latest: {
      year: number; ytd: boolean; lastDate: string | null;
      hotRun35: number | null; hotRun30: number | null; heavyRain20: number | null; heavyRain10: number | null;
      cwd: number | null; swingDays5: number | null; swingDays7: number | null; meanAbsSwing: number | null;
    } | null;
    latestComplete: { year: number; hotRun35: number | null; heavyRain20: number | null; swingDays5: number | null; meanAbsSwing: number | null } | null;
  } | null;
  projected: {
    hottestDay: SwingStat | null; warmSpellDays: SwingStat | null; localExtremeHeatDays: SwingStat | null;
    tropicalNights: SwingStat | null; drySpellDays: SwingStat | null; heaviest5DayRain: SwingStat | null;
    heaviest1DayRain: SwingStat | null; heavyRainDays20mm: SwingStat | null; wetSpellDays: SwingStat | null;
    extremeRainAmount: SwingStat | null;
    hotTail: { hd35P90: number | null; hd40P90: number | null; rx5dayP90: number | null; cddP90: number | null };
  };
}
export interface ObservedData {
  ok: boolean;
  schemaVersion?: number;
  source?: string;
  url?: string;
  fetchedAt?: string;
  startDate?: string | null;
  endDate?: string | null;
  gridNote?: string;
  methodNote?: string | null;
  error?: string;
  note?: string;
  years?: ObservedYear[];
  latest?: ObservedYear;
  compareYear?: number | null;
  compareYtd?: boolean;
  compareLastDate?: string | null;
  recentAvg?: {
    years: number; period: string; days30: number; days33: number; days35: number; days40: number;
    feel35?: number | null; feel39?: number | null; tr?: number | null; tas?: number | null; pr?: number | null;
    rx1day?: number | null; rx5day?: number | null;
    hotRun35?: number | null; heavyRain20?: number | null; swingDays5?: number | null; meanAbsSwing?: number | null;
  } | null;
  rows?: ObservedRow[];
  exceedsKeys?: string[];
  alert?: string | null;
  alertLevel?: 'warn' | 'ok';
  projected?: { year: number; scenarioCode: string; hd30: number | null; hd30P90: number | null; hd35: number | null; hd35P90: number | null; hd40: number | null; hd40P90: number | null };
  history?: HistoryData | null;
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
export type DossierSection = 'overview' | 'progression' | 'futures' | 'reality' | 'systemic' | 'humantoll' | 'matrix' | 'symptoms' | 'hazards' | 'extreme' | 'migration' | 'actions' | 'receipts';
export interface SystemicComponent {
  key: string; title: string; level: string; confidence: string;
  stats: { label: string; value: string; note?: string }[];
  detail: string; source: string;
}
export interface SystemicData {
  score: number; level: string; band: string; warmingC: number; base: number; modifier: number; modifierNotes: string[];
  floor: string | null;
  pathwayLevels?: Record<ScenarioKey, { scenarioCode: string; score: number; level: string }>;
  headline: string;
  components: SystemicComponent[];
  globalMetrics: { label: string; value: string; context: string; source: string }[];
  ukExposure: {
    foodImportsPct: number; suppliersPct: number; shortStraitsPct: number; fertiliserImportsPct: number;
    tradeAtRisk: string; portLosses: string; supplyShockGdp: string; amocArable: string; note: string;
    sheffieldContext: string | null; sources: string[];
  } | null;
  corridor: {
    available: boolean; iso3: string | null; countryName: string | null;
    inbound: { migrants: number; shareOfPopulationPct: number | null; dataYear: number; clampedToHorizon: boolean; topOrigins: { name: string; potential: number }[] } | null;
    world: { stock2024: number; population2024: number; highIncomeStock2024: number; highIncomeSharePct: number } | null;
  } | null;
  highIncome: boolean; isUK: boolean; amocRelevant: boolean;
  note: string;
  sources: { key: string; label: string; url: string }[];
}
export interface HumanTollLocal {
  available: boolean; place: string; region: string; isSheffield: boolean;
  population: number | null; populationNote: string; warmingC: number;
  climateOnly: { ratePer100k: number; annualDeaths: number | null; label: string };
  ageingStress: { ratePer100k: number; annualDeaths: number | null; rangeLow: number | null; rangeHigh: number | null; referenceOnly?: boolean; rangeLabel: string };
  vuln: { pop65Pct?: number; pop75Pct?: number; incomeDeprivationPct?: number; acHouseholdsPct: number; uhiC?: string; note: string };
  observed: { englandHeatDeaths: { year: number; value: number; note: string }[]; note: string };
  studies: { label: string; value: string; note: string }[];
  netMortality?: { label: string; value: string; detail: string; source: string; url: string };
  caveats: string;
  sources: { key: string; label: string; url: string }[];
}
export type HumanTollBand = 'Low' | 'Moderate' | 'High' | 'Very high' | 'Extreme';
export interface HumanTollProjection {
  key: ScenarioKey; scenarioCode: string; central: number; low: number; high: number; adaptedLow: number; adaptedHigh: number; band: HumanTollBand;
}
export interface HumanTollData {
  level: HumanTollBand; band: HumanTollBand; bandScale: string; warmingC: number; scenario: ScenarioKey;
  selected: HumanTollProjection;
  projections: Record<ScenarioKey, HumanTollProjection>;
  headline: string;
  global: {
    currentHeatDeaths: { central: number; low: number; high: number; who: number; period: string; source: string };
    adaptationNote: string;
    peopleAtRisk: { label: string; value: string; context: string; type: string; source: string }[];
    regionalNote: string | null;
  };
  local: HumanTollLocal | null;
  note: string;
  sources: { key: string; label: string; url: string }[];
}
export interface CookedData {
  level: string; band: string; tier: Tier; localScore: number; localTier: Tier; localLevel: string;
  systemicScore: number; systemicLevel: string;
  humanTollLevel: string; humanTollBand: string; humanTollCentral: number;
  rule: 'worst-dimension' | 'observed-partial-local';
  headline: string; verdictShort: string; formulaNote: string;
}
export interface ImpactAreaMetric { label: string; value: string; note?: string }
export interface ImpactAreaSource { key?: string; label: string; url: string }
export interface ImpactArea {
  key: string; title: string; question: string;
  score: number; level: string; confidence: string; basis: string; countrySpecific: boolean;
  metrics: ImpactAreaMetric[];
  estimate: { label: string; value: string; context: string };
  detail: string;
  sources: ImpactAreaSource[];
}
export interface AxisMatrixCell { score: number | null; level: string; proxied?: boolean }
export interface AxisMatrixRow { key: string; title: string; cells: Record<string, AxisMatrixCell> }
export interface AxisMatrixData {
  country: {
    iso3: string | null; name: string; region: string | null; income: string; incomeKey: string | null;
    capital: string | null; population: number | null; dataCoverage: number; proxy: boolean; indicatorsYearRange: string | null;
  };
  columns: { key: string; label: string }[];
  rows: AxisMatrixRow[];
  areas: ImpactArea[];
  coverage: { countryAxes: number; proxyAxes: number; totalAxes: number };
  source: { label: string; url: string };
  generatedAt: string | null;
  year?: number; scenarioCode?: string;
  note: string;
}
export interface SymptomSource { key?: string; label: string; url: string }
export interface SymptomDef {
  key: string; title: string; short: string; icon: string; color: string;
  thresholdText: string; thresholdShort: string; description: string;
  source: string; horizon?: number;
  sources: SymptomSource[];
}
export interface SymptomYearSeries {
  cells: number[]; newCells: number[]; areaMkm2: number[]; newAreaMkm2: number[]; countries: number[];
  population?: number[]; newPopulation?: number[];
}
export interface SymptomEvent {
  id: string; symptomKey: string; lat: number; lon: number; country: string; iso3: string | null;
  firstYear: number; already: boolean; severity: number; baseline: number | null;
  cellLat?: number; cellLon?: number; snappedToPlace?: boolean; snappedKm?: number | null;
  populationCrossing?: number | null; population2100?: number | null;
  series: (number | null)[];
}
export interface SymptomsData {
  scenario: ScenarioKey; scenarioCode: string; scenarioName: string;
  meta: {
    generatedAt: string; grid: { nlat: number; nlon: number; lat_min: number; lon_min: number; res: number };
    years: { start: number; end: number; count: number }; landCells: number;
    cellResolutionNote: string; crossingNote: string; caveat: string;
    sources: Record<string, { label: string; url: string }>;
  };
  symptoms: SymptomDef[];
  byYear: Record<string, SymptomYearSeries>;
  events: SymptomEvent[];
}
export interface LocalCloseupStat { label: string; value: string; note?: string }
export interface LocalCloseupSource {
  key: string; title: string; present: boolean; active: boolean; severity: number; level: string;
  summary: string; marker: { lat: number; lon: number; distanceKm?: number } | null; markerLabel?: string | null;
  stats: LocalCloseupStat[]; detail: string; caveat: string;
  sources: { label: string; url: string }[];
}
export interface HistoricalDisasterEvent {
  id: string; type: 'wildfire' | 'flood' | 'drought' | 'cyclone' | 'heat' | string;
  title: string; country: string; iso3?: string | null; lat: number; lon: number;
  startDate?: string | null; endDate?: string | null; year?: number | null;
  alertLevel?: string | null; severityText?: string | null; areaHa?: number | null; areaAcres?: number | null;
  source: string; sourceId?: string | null; sourceUrl?: string | null; curated?: boolean; summary?: string;
  distanceKm?: number;
}
export interface HistoricalDisastersData {
  meta: {
    generatedAt: string; period: { start: string; end: string }; eventCount: number;
    byType: Record<string, number>; byYear: Record<string, number>; bySource: Record<string, number>;
    sources: { name: string; url: string; access: string }[]; caveats: string[];
  };
  events: HistoricalDisasterEvent[];
  total?: number;
}
export interface LocalCloseupData {
  version: number; center: { lat: number; lon: number }; place: string; year: number; scenario: ScenarioKey;
  bbox: [number, number, number, number]; sources: LocalCloseupSource[];
  markers: { key: string; lat: number; lon: number; label: string; severity: number; level: string; distanceKm?: number }[];
  geometry: {
    rivers: { name: string | null; coords: number[][] }[];
    coastlines: { name: string | null; coords: number[][] }[];
    connections: { key: string; coords: number[][] }[];
    bbox: [number, number, number, number];
  };
  historicalNearby: HistoricalDisasterEvent[];
  historicalNearbyWildfires: HistoricalDisasterEvent[];
  note: string;
  attribution: { name: string; url: string; licence: string }[];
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
    warmingC?: number;
    dataMode?: 'observed' | 'observed-unavailable' | 'projection';
    periodType?: 'observed' | 'projected';
    historyStartYear?: number;
    historyEndYear?: number;
    projectionStartYear?: number;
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
      year?: number;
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
    rise2150?: SlrSnapshot | null;
    highEnd2100?: { p95: number | null; p99: number | null } | null;
    highEnd2150?: { median: number; p95: number | null; p99: number | null } | null;
    lowConfidenceNote: string;
  };
  swings?: ClimateSwingsData | null;
  localSeries?: {
    years: number[]; scenario: ScenarioKey;
    hd30: (number | null)[]; hd35: (number | null)[]; hd40: (number | null)[]; hd40P90: (number | null)[];
    hi39?: (number | null)[]; tr: (number | null)[]; tas: (number | null)[];
    spei12: (number | null)[]; cdd: (number | null)[]; cddP90: (number | null)[]; pr?: (number | null)[];
    rx5day: (number | null)[]; rx5dayP90: (number | null)[]; txx: (number | null)[];
    wsdi: (number | null)[]; tx95p: (number | null)[]; r95p: (number | null)[];
    waterPct?: (number | null)[]; slrMedian: (number | null)[]; slrP95: (number | null)[];
    heatScore?: (number | null)[]; dryScore?: (number | null)[]; wetScore?: (number | null)[];
    waterScore?: (number | null)[]; coastalScore?: (number | null)[]; overallScore?: (number | null)[];
  } | null;
  hazards: Record<'heat' | 'dry' | 'water' | 'wet' | 'coastal', Hazard>;
  timeline: TimelineData;
  scenarios: ScenarioComparison[];
  gap: Report['summary']['gap'];
  observed: ObservedData;
  history?: HistoryData | null;
  migration: MigrationData;
  extreme: ExtremeData;
  thresholds: ThresholdsData;
  progression: ProgressionData;
  systemic: SystemicData;
  humanToll: HumanTollData;
  cooked: CookedData;
  axisMatrix: AxisMatrixData;
  population?: unknown;
  localRelative?: unknown;
  foodSecurity?: unknown;
  coastalContext?: unknown;
  localCloseup?: LocalCloseupData | null;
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
  yearRange?: { min: number; max: number };
  history?: { start: number; end: number };
  projectionStartYear?: number;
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
  metric?: string;
}
