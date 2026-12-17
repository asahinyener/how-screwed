# HOW SCREWED?

**A place-based climate reality check, with receipts.**  
Pick a place and a year. The app runs an eight-step research workflow for that point and turns public climate projections, water-risk data, Groundswell climate-migration projections and extreme-weather indicators into a 0–100 stress index, a separate Extreme Weather Index, threshold-crossing dates, a plain-English verdict, hazard-by-hazard mechanisms, a who-moves-in/who-leaves migration read-out, receipts and actions.

> Built in December 2026. Live public data fetched at runtime, with cached research bundles; global projection grids baked from public CMIP6 archives.

---

## 1. What it does

- **Global interactive risk map** — a dark MapLibre (WebGL2) map of land climate stress for any year 2025–2100 and any of four emissions pathways, with switchable layers: Screwed index (land stress), Heat, Drying, Rain flood and **Migration** (a diverging blue↔pink Groundswell map of projected climate-driven population loss/gain in 112 countries, 2030–2050). If WebGL2 is unavailable (some in-app browsers), the app automatically switches to a static equirectangular world map with the same risk rasters, clickable pins and click-to-investigate — no blank map.
- **Random place roulette** — on first load the app automatically spins one of ~2,000 cities across six continents, then runs the full workflow. The **Spin a place** button does it again; map clicks let you investigate any land point; search uses Open-Meteo geocoding.
- **Year + pathway controls** — year slider 2025–2100, four scenarios: SSP1-2.6 (low), SSP2-4.5 (middle), SSP3-7.0 (high), SSP5-8.5 (very high). Numbers are interpolated between 20-year CMIP6 windows and compared across all four futures to 2100.
- **Live research trail** — Server-Sent Events stream real progress through eight lookups: locate/elevation → CMIP6 projections → WRI Aqueduct water basin → GloFAS river record → Groundswell climate migration → sea level & coastal exposure → extreme weather & tipping points → synthesis.
- **Threshold timeline — "When this place crosses the line"** — scans the selected pathway year-by-year 2025–2100 and lists the first year each physical threshold is crossed (days >35/40°C, heat-index days, SPEI drought, dry-spell length, rainfall decline, heavier 5-day rain, water stress 40%/80%, sea-level 0.25–1.0 m) with the **drivers** behind each crossing ("because average temperature is +X°C and humidity pushes feels-like heat…", "because rainfall falls X% while evaporation rises…"). Thresholds already met show as NOW; crossings after the selected year are dimmed.
- **Extreme Weather & Tipping Points Index** — a second, separate 0–100 index (65% weighted blend + 35% worst component) for acute extremes and wildcards:
  - **Extreme heat**, **extreme rainfall** and a **wildfire-weather proxy** (heat + SPEI aridity + dry spells + low rainfall; explicitly not an ignition/fuel model);
  - **Tropical cyclones** — CHAZ 0.5° annual exceedance probabilities for Cat 1+ and Cat 3+ storms (1951–2014 vs. SSP2-4.5 2035–2064) with a disclosed warming-level adjustment; US and East-Asian cyclone coasts score high even though CHAZ's median change is modest;
  - **AMOC collapse watch** — active for Europe, the North Atlantic and the US Northeast coast: a low-likelihood, high-impact watch score (not a probability) grounded in IPCC AR6 WGI's assessment that weakening is very likely and abrupt collapse before 2100 is not ruled out (higher-risk recent literature is noted). Rich countries get scored for extreme weather and tipping-point exposure too.
- **Per-place verdict** — a 0–100 Screwed Index with model-spread range, tier, one-breath summary, "gap between futures" card, 2025–2100 trajectory chart, transparent score anatomy, and ranked hazard cards:
  - **Heat** — days >35°C and >40°C, heat-index days ≥35°C and ≥39°C, tropical nights, warming.
  - **Drying** — SPEI-12 drought index, longest dry spell, annual rainfall change.
  - **Water stress** — WRI Aqueduct 4.0 sub-basin withdrawals vs. renewable supply, with future projections.
  - **Rain & rivers** — heaviest 5-day and 1-day rain, amplification, WRI riverine flood risk, GloFAS v4 annual maxima / record peak / indicative 10-year return level.
  - **Coastal exposure** — IPCC AR6 global sea-level rise by 2050/2100, elevation, coast distance, WRI coastal flood risk (for low-lying points near the coast).
- **Climate migration (in-migration & out-migration)** — a dedicated "Will people move in here — or leave?" module powered by the World Bank Groundswell 1/8° spatial population & migration projections:
  - local hotspot verdict at the nearest populated ~14 km cell: **climate in-migration hotspot** (arriving), **out-migration hotspot** (leaving), or low signal, with net climate-attributable people and % vs. a no-climate world for 2030–2050;
  - country-wide internal climate migrants, share of projected population and four-model range;
  - all four pathways side by side for 2050 (click to switch), showing how cuts + inclusive development shrink the flows;
  - a migration-pressure 0–100 indicator, mechanism text, and dedicated action cards ("Plan for arrivals, not walls" / "Make leaving a choice, not a last resort").
  - Countries outside Groundswell's 112-country model (most high-income countries, the Middle East, many small island states) are **not** given an invented local number **and not a pass**: they get an "Unrated — rich-country blind spot" card showing the global 216M/44M Groundswell range plus the facts that high-income countries host ~64% of the world's 281M international migrants (UN DESA, 2020) and that 0 Groundswell scenarios count cross-border climate movement. A dedicated action card pushes loss-and-damage finance, adaptation funding, safe legal pathways and emissions cuts at home. Groundswell measures **internal** climate migration, not cross-border immigration, and ends in 2050.
- **What now?** — dynamic action cards for you, your block and the systemic emissions lever, with concrete links. No fatalism: the gap between rapid cuts and very high emissions is quantified at the same location.
- **Receipts & method** — every report lists sources, lookup failures, the live workflow timing log, a "what this can't see" box, and a full method/limits modal.
- **Shareable URLs** — `?lat=…&lon=…&name=…&year=…&scenario=…&mode=…` restores a report; the Share button copies it.

---

## 2. Run it

Requirements: Node.js 20+ (tested on Node 24) and npm. Optional: Python 3.12 + `uv` only if you want to re-bake data.

```bash
git clone https://github.com/asahinyener/how-screwed.git
cd how-screwed
npm install
npm run fetch-data # downloads the 284 MB baked CMIP6 archive from the v1.0.0 GitHub release (skipped if already present; npm start also checks)
npm run build      # builds the React/Vite frontend into dist/
npm start          # Express server at http://localhost:8787  (serves dist + API)
# open http://localhost:8787
```

In this local workspace everything is already built and the archive is already in `data/baked/cckp_0p5.bin`, so only `npm start` is needed.

For development with hot reload:

```bash
npm run dev        # Express on :8787 + Vite on http://localhost:5173 (proxies /api)
```

Port can be changed with `PORT=… npm start`.

### First load behaviour

- Visiting `/` picks a random city from the baked global pool (Natural Earth populated places with population ≥ 200k + hand-picked smaller climate hotspots across six continents) and immediately streams the research workflow.
- Visiting a shared URL restores that exact place, year, scenario and layer.
- Clicking the ocean shows a friendly "That's ocean, not land" card (with the nearest place if it is close).
- Cached bundles make revisits and year/scenario changes instant. Research bundles are in `server/cache/` (30-day TTL; partial lookups refresh after an hour).

---

## 3. How the Screwed Index works

```
Screwed Index = 0.65 × weighted average of pillars + 0.35 × worst pillar
```

The worst-hazard penalty keeps one extreme threat (e.g. a basin using several times its renewable water) from being diluted by four moderate scores. Each pillar is scored 0–100 with simple piecewise-linear knots defined in `server/scoring.js` and `scripts/scoring.py` (same logic for map baking).

Effective pillar weights:

| Pillar | Inland point | Coastal point* |
|---|---|---|
| Heat | 35.3% | 30.0% |
| Drying | 23.5% | 20.0% |
| Water stress | 20.0% | 17.0% |
| Rain & rivers | 21.2% | 18.0% |
| Coastal exposure | not scored | 15.0% |

\*Coastal exposure applies to points ≤50 km from the coast at ≤50 m elevation (≤50 km / ≤50 m threshold). Weights are renormalized whenever a pillar is not applicable or its lookup failed.

**Tiers:** 0–19 Mostly fine (for now) · 20–39 Feeling the heat · 40–59 In trouble · 60–79 Deep trouble · 80–100 Existential.

**Map layer vs report:** The global raster shows **land climate stress**: 65% weighted blend + 35% worst hazard of heat (40%), drying (35%) and rain-flood (25%). It cannot include basin water stress or coastal exposure because those are not on the global grid. A place report adds water stress and coastal exposure, so it can score higher than its map pixel. The hero pill "Land-stress index" shows the map-comparable number.

**Climate migration is deliberately not folded into the Screwed Index.** Groundswell covers only 112 low- and middle-income countries, stops at 2050 and models internal movement only; mixing that uneven coverage into a physical-hazard score would make the score less honest. Migration has its own migration-pressure score (0–100, 55% country share + 45% local relative change, or 80% country share when no local cell is available), its own map layer, and its own action cards.

**Uncertainty:** Where the CMIP6 archive provides 10th/90th percentiles (heat, heat index, SPEI, dry-spell, precipitation, 5-day and 1-day rain), hazard scores and the overall index show a model-spread range. It is a model spread, not a confidence interval around a forecast.

---

## 4. What gets researched (the eight-step workflow)

| Step | What happens | Source |
|---|---|---|
| 1. Pinpoint the place | Coordinates → country, nearest populated place, approximate coast distance; 90 m DEM elevation. Coastal city centers cut off by generalized coastlines fall back to the nearest populated place within 15 km. | Natural Earth 1:50m admin-0 + 1:10m populated places; Open-Meteo Elevation API (Copernicus DEM 90 m) |
| 2. Pull local CMIP6 projections | 12 indicators × 4 futures × 4 twenty-year windows + 1995–2014 baseline, median and 10th/90th percentile where available. Sampled from a pre-baked 0.5° lattice derived from the 0.25° archive. | World Bank Climate Change Knowledge Portal (CMIP6 downscaled, NASA NEX-GDDP-CMIP6), S3 archive |
| 3. Check the water basin | Baseline water stress, riverine/coastal flood and drought indicators; future water stress for 2030/2050/2080 under optimistic / business-as-usual / pessimistic pathways. | WRI Aqueduct 4.0 via Esri Living Atlas feature service |
| 4. Read the river record | GloFAS v4 daily river discharge 1984–2025 at the nearest river cell; complete annual maxima; Gumbel fit for an indicative 10-year return level; record peak and year. | Copernicus GloFAS v4 via Open-Meteo Flood API (CC BY 4.0) |
| 5. Check climate migration | Nearest populated 1/8° Groundswell cell: net climate-attributable population change (projected population with climate impacts minus no-climate SSP population) and country total internal climate migrants, 2030–2050. Hotspot if \|net\| ≥ 25 people and \|% of no-climate population\| ≥ 0.5%; if the exact cell has under 1,000 people, the nearest populated cell within ~0.6° is sampled. | World Bank Groundswell spatial population & migration projections (CIESIN/CIDR, SEDAC), 112 countries |
| 6. Check sea level & coast | IPCC AR6 global-mean sea level projections interpolated by year (median, 17–83% likely range; 2100 shown too). Coastal exposure only if ≤50 km from coast and ≤50 m elevation. | IPCC AR6 WGI global projections via NASA Sea Level Change Portal |
| 7. Check extreme weather & tipping points | Extreme Weather Index: heat, wildfire-weather proxy, extreme rainfall, CHAZ tropical-cyclone Cat 1+/Cat 3+ annual exceedance probabilities (historical + SSP2-4.5 2035–2064), and AMOC collapse watch for Europe / North Atlantic / US Northeast coast. Also computes the threshold-crossing timeline for the selected pathway. | CHAZ 0.5° via World Bank CCKP; CMIP6 indicators; IPCC AR6 WGI Ch.9/SPM; recent AMOC literature noted |
| 8. Weigh the evidence | Compute pillars, EWI, threshold crossings, index, model ranges, scenario comparison to 2100, timeline, verdict, mechanisms, migration read-out, actions and receipts. | Local logic in `server/scoring.js`, `server/extreme.js`, `server/synthesize.js` and `server/migration.js` |

### Groundswell climate-migration details

- **Local net change** uses the ensemble-mean field: `EM − NC` (or `avg − NC` for the 2021-release schema), where NC is the projected population without future climate effects. Positive = climate in-migration (receiving area); negative = climate out-migration.
- **Country totals** follow Groundswell's published method: for each of four crop/water/climate model combinations, sum positive cell-level climate in-migration, then average the four model totals; the range is min–max across those runs. E.g. Nigeria 2050 pessimistic = 8.3M (range 7.2–9.6M, 1.93% of projected population); Bangladesh = 13.3M (range 4.9–21.2M). Country totals and local ensemble-mean cells are different aggregations and need not sum to the same number.
- **Scenario mapping to our slider:** SSP1-2.6 → Optimistic (RCP2.6/SSP2; for 90 countries from the 2021 release that never modelled Optimistic, the low-emissions slot uses Climate-friendly RCP2.6/SSP4 as a proxy); SSP2-4.5 → midpoint of that low slot and Inclusive development (RCP8.5/SSP2); SSP3-7.0 → midpoint of Inclusive development and Pessimistic reference (RCP8.5/SSP4); SSP5-8.5 → Pessimistic reference. Labels in the UI disclose proxies/blends.
- **Years:** Groundswell values are 2030, 2040 and 2050 (linearly interpolated, clamped before 2030 and after 2050). The horizon note tells the user when a 2060+ selection is showing the 2050 projection.
- **Coverage:** 112 low- and middle-income countries. High-income countries, the Middle East and many small island states are absent; uncovered countries get global context and no fabricated local number.

### Scenario mapping for WRI Aqueduct future water stress

WRI Aqueduct 4.0 provides `optimistic` (SSP1/RCP2.6), `business-as-usual` (SSP3/RCP7.0) and `pessimistic` (SSP5/RCP8.5):

- SSP1-2.6 → optimistic
- SSP2-4.5 → midpoint of optimistic and business-as-usual
- SSP3-7.0 → business-as-usual
- SSP5-8.5 → pessimistic

Years 2025–2030 interpolate from the 1979–2019 baseline to 2030; 2030/2050/2080 are the WRI windows; years after 2080 hold the 2080 value.

### Year interpolation

Future CMIP6 values exist for four 20-year windows (2020–2039, 2040–2059, 2060–2079, 2080–2099), anchored at 2005 (baseline 1995–2014), 2030, 2050, 2070 and 2090. The app linearly interpolates between anchors for a selected year, clamps before 2030 to the 2030 window on the map raster, and holds 2080–2099 for 2091–2100. There is no single-year forecast: every number is a scenario-based 20-year average or an interpolation between them.

### Honest failures

If an external lookup fails (Aqueduct 502/503 after retries, Open-Meteo rate limit, etc.), the workflow marks that step `warn`, leaves the pillar out of the blend, renormalizes weights, and discloses the failure in the receipt and workflow trail. It never fills in a guess.

---

## 5. Project layout

```
how-screwed/
├─ server/
│  ├─ index.js            Express API: /api/meta, /api/random, /api/search, /api/report,
│  │                      /api/research/stream (SSE), /api/map.png, static frontend
│  ├─ research.js         Cached research bundle + eight-step streaming workflow
│  ├─ synthesize.js       Scores, threshold timeline, narratives, mechanisms, EWI, migration, actions, receipts
│  ├─ migration.js        Groundswell per-cell & per-country migration lookup, scenario mapping, migration-pressure score
│  ├─ extreme.js          Extreme Weather Index: CHAZ cyclones, wildfire-weather proxy, AMOC watch
│  ├─ scoring.js          Piecewise score functions, tiers, formulas
│  ├─ grid.js             Random-access reader for the baked int16 CMIP6 archive
│  ├─ mapRaster.js        720×720 Web-Mercator PNG renderer for map layers (incl. diverging migration layer)
│  ├─ geo.js              Country/place lookup, coast grid, elevation, geocoding, random pool
│  ├─ aqueduct.js         WRI Aqueduct 4.0 point queries with retries
│  ├─ river.js            GloFAS v4 via Open-Meteo Flood API; annual maxima + Gumbel fit
│  ├─ data/               cckp_manifest.json, coast_0p05.bin, land_0p5.bin, countries50.geojson, places.json,
│  │                      groundswell_cells.bin (36 MB, 471k cells), groundswell_manifest.json,
│  │                      groundswell_0p5.bin, groundswell_grid.json, chaz_0p5.bin, chaz_manifest.json
│  └─ cache/              JSON research bundles (runtime cache)
├─ src/                   React + TypeScript + Vite frontend
│  ├─ App.tsx             State machine: boot random/URL, SSE research, debounced refresh, visited pins, sharing
│  ├─ components/         Header, ControlDeck, Workflow, MapCanvas, ReportView, HazardCard, MigrationView,
│  │                      TimelineChart, MethodModal
│  ├─ lib/format.ts       Formatting, tier/hazard colors
│  ├─ styles.css          Full visual system + responsive layout
│  └─ types.ts
├─ scripts/
│  ├─ download_cckp.py    Downloads the CCKP CMIP6 grid subset (374 + 102 + 34 NetCDF files)
│  ├─ bake_grids.py       Downsample 0.25° → 0.5°, compute hazard scores, write int16 random-access archive
│  ├─ scoring.py          Mirror of scoring logic for baking
│  ├─ bake_geo.py         Rasterize land/coast distance grid, compact Natural Earth places, copy countries
│  └─ prewarm_demo.mjs    Paces and prewarms 16 demo cities into the cache
├─ data/
│  ├─ baked/cckp_0p5.bin  284 MB int16 grids (random access; only slices needed are read)
│  ├─ reference/ar6_global_slr.json
│  ├─ manifest_cckp.json, manifest_hi.json, groundswell_manifest.json (download manifests)
│  └─ raw/                Download staging (can be deleted after baking)
├─ dist/                  Production frontend build
└─ README.md
```

### Rebuilding the baked data (optional)

Raw CCKP downloads are large (~1.7 GB) and are not required at runtime. To rebuild from scratch:

```bash
# Python 3.12 environment
uv venv .venv && uv pip install --python .venv/bin/python numpy netCDF4 scipy shapely requests pillow
.venv/bin/python scripts/download_cckp.py        # manifest_cckp.json: 408 files (10 variables incl. rx1day p10/p90, heat-index baselines)
.venv/bin/python scripts/download_hi.py          # manifest_hi.json: 102 hi35/hi39 anomaly files
.venv/bin/python scripts/bake_geo.py
.venv/bin/python scripts/bake_grids.py
# Groundswell climate-migration data (~835 MB of country GPKG zips)
.venv/bin/python scripts/download_groundswell.py
.venv/bin/python scripts/bake_groundswell.py     # 471,698 cells across 112 countries (~35 s)
# CHAZ tropical-cyclone exceedance probabilities (0.5°, historical + SSP2-4.5)
# download aep-*.nc medians for tccat1..5 & tcts into data/raw/chaz/, then:
.venv/bin/python scripts/bake_chaz.py
```

The project ships the baked outputs and manifests so no Python is needed just to run the app. `bake_geo.py` fetches its Natural Earth inputs automatically; the raw files under `data/raw` are public domain and safe to delete.

---

## 6. External services, quotas and licences

- **World Bank CCKP / NASA NEX-GDDP-CMIP6** — public S3 archive. CCKP citations: World Bank Climate Change Knowledge Portal; NEX-GDDP-CMIP6: Thrasher et al. (2022), *Scientific Data* 9, 262, doi:10.7917/OFSG3345. Data are subject to CMIP6 terms of use; CCKP is a redistribution of CMIP6 model output and downscaled products.
- **World Bank Groundswell climate-migration projections** — spatial population & migration projections at 1/8° (2010–2050) from the Groundswell reports/consortium (World Bank; CUNY Institute for Demographic Research; CIESIN, Columbia University; SEDAC). Citation for the SEDAC dataset: CUNY Institute for Demographic Research (CIDR), Center for International Earth Science Information Network (CIESIN), Columbia University, and The World Bank. 2023. *Groundswell Africa Spatial Population and Migration Projections at One-Eighth Degree According to SSPs and RCPs, 2010–2050*. Palisades, NY: NASA SEDAC. https://doi.org/10.7927/jmc9-q708. Reports: Rigaud et al. (2018) *Groundswell: Preparing for Internal Climate Migration*; Rigaud et al. (2021) *Groundswell Part 2: Acting on Internal Climate Migration* (World Bank). We use the 1/8° country GPKGs redistributed by the World Bank CCKP S3 archive.
- **Tropical cyclones** — CHAZ 0.5° annual exceedance probabilities (historical 1951–2014 and SSP2-4.5 2035–2064) via the World Bank CCKP S3 archive; a 6 MB compact archive (`chaz_0p5.bin`) is baked by `scripts/bake_chaz.py`.
- **AMOC & extremes** — IPCC AR6 WGI Ch.9 / SPM qualitative AMOC assessment (weakening very likely; abrupt collapse before 2100 unlikely but not ruled out, medium confidence) and high-confidence extreme-event statements; Ditlevsen & Ditlevsen (2023, *Nature Communications*) is noted as the higher-risk view. AMOC watch scores are not probabilities.
- **WRI Aqueduct 4.0** — public Esri Living Atlas feature service; cite Kuzma et al. (2023), *Aqueduct 4.0: Updated decision-relevant global water risk indicators*, WRI Technical Note, doi:10.46830/writn.23.00061. CC BY 4.0.
- **IPCC AR6 WGI sea-level projections** — Garner et al. (2021), doi:10.5281/zenodo.5914709, via NASA Sea Level Change Portal's global projection endpoint. Medium-confidence global totals; local projections and low-confidence ice-sheet scenarios are not fetched at runtime (the latter are noted in context text).
- **Open-Meteo** (Elevation, Geocoding, Geocoding search, Flood API) — free tier is for **non-commercial use** with limits (600 weighted calls/min, 5,000/hr, 10,000/day) and requires attribution (CC BY 4.0). The Flood API request for 1984–2025 costs ~110 weighted calls per new location; bundles are cached on disk, `scripts/prewarm_demo.mjs` paces prewarming, and the server skips a river lookup early if the reported Open-Meteo quota is too low (disclosed as a warning rather than stalling on a 429). Commercial deployment requires an Open-Meteo commercial licence. Geocoding results are cached in memory.
- **OpenFreeMap** — free vector/raster basemap tiles built from OpenMapTiles/OpenStreetMap data; attribution shown on the map.
- **Natural Earth** — public-domain boundaries and populated places.
- **GloFAS v4** — Copernicus Emergency Management Service Global Flood Awareness System; accessed via Open-Meteo. Not an official flood warning.

No API keys are required for the current local demo setup. If this is deployed publicly for commercial use, replace/configure Open-Meteo and basemap usage per their licences and add durable caching/proxying, and respect CCKP/WRI attribution.

---

## 7. Limitations & responsible use

This is a **screening and communication tool**, not a property-level risk assessment, not insurance advice, not medical advice, and not an evacuation tool.

- Global indicators are sampled on a 0.5° lattice (~55 km) derived from 0.25° (~25 km) CMIP6 downscaled data. Mountains, coastlines and microclimates are smoothed.
- Coastal exposure uses **global-mean** sea-level rise plus coarse point elevation, approximate coast distance and WRI's basin coastal-flood score. It does not resolve local sea-level fingerprints, vertical land motion/subsidence, storm surge, tides, sea walls or street elevation.
- Pluvial (street) flooding is not modelled; GloFAS nearest-cell discharge is context only and can miss dammed, regulated or small rivers; the 10-year return level is a rough Gumbel fit, not an official statistic.
- Scores are a transparent heuristic; thresholds and weights are value choices, documented in the app and easy to audit or change. A 62/100 means "deep trouble" on this rubric, not a 62% probability of catastrophe.
- Climate migration is **internal** climate migration (within a country), not cross-border immigration. Groundswell covers only 112 low- and middle-income countries, excludes high-income countries, the Middle East and many small island states, models slow-onset drivers, stops at 2050, and does not trace who moves where. A local hotspot is a net population signal (ensemble-mean `EM − NC`) at a ~14 km cell, not a headcount of migrants arriving on a given street; country totals average four model-run totals and are not required to equal the sum of ensemble-mean cells.
- **Tropical cyclones / AMOC / wildfire weather.** CHAZ provides only historical and SSP2-4.5 (2035–2064) median probabilities at 0.5°; the median change is modest, so the EWI applies a small disclosed warming-level factor while noting IPCC AR6's high-confidence assessment of stronger major cyclones. Wildfire weather is a temperature/drought/dry-spell proxy, not an ignition, fuel or wind model. AMOC collapse is a low-likelihood, high-impact watch score — not a probability — and applies only to Europe / the North Atlantic / the US Northeast coast.
- The physical index excludes income, insurance, health, housing quality, governance, discrimination and adaptation — the things that decide how much a hazard actually hurts. A rich city and a poor city with the same score face very different outcomes.
- Projections are scenarios, not predictions. Internal variability, tipping points and policy shocks are not forecast.
- The tone is blunt on purpose, but every alarming claim in a report is tied to a numbered input and the action cards point to things that measurably change the outcome. The aim is evidence-backed motivation, not manipulation or doom.

---

## 8. What already existed online (research notes)

Before building, we looked for an existing tool that does exactly this. Strong adjacent tools exist, but none combines all of the pieces:

| Existing tool | What it does well | What it does not do |
|---|---|---|
| [Climate Central Coastal Risk Screening Tool](https://coastal.climatecentral.org/) | High-quality coastal elevation + sea-level + annual flood screening by year and pollution pathway | Coastal flooding only; no heat, drought, water stress, river flood or action workflow |
| [Probable Futures Maps](https://probablefutures.org/maps/) | Excellent global heat, precipitation, dryness, drought and wet-bulb maps at warming levels (0.5–3°C) | Organised by warming level, not emissions-scenario-by-year; thematic maps rather than an integrated per-place verdict with flood + water + coast |
| [Climate Impact Lab Impact Map](https://impactlab.org/map) | Research-grade temperature and mortality/energy cost projections (CMIP6) | Not a place dossier integrating water stress, river/coastal flood and actions |
| [WRI Aqueduct Water Risk Atlas](https://aqueduct.wri.org/water-risk-atlas) | Basin-level current and future water stress / flood / drought indicators | Water only; no heat/rainfall/sea-level narrative or single 0–100 place verdict |
| [World Bank Groundswell](https://openknowledge.worldbank.org/entities/publication/2c9150df-52c3-58ed-9075-d78ea56c3267) / [SEDAC 1/8° data](https://sedac.ciesin.columbia.edu/data/set/climmig-groundswell-pop-mig-proj-1-8-ssps-rcps-2010-2050) | Authoritative scenario projections of internal climate migrants and in/out-migration hotspots, 112 countries, 2030–2050 | A research dataset, not an interactive place-by-year product; internal movement only, ends at 2050, excludes high-income countries |
| [NASA Sea Level Projection Tool](https://sealevel.nasa.gov/ipcc-ar6-sea-level-projection-tool) | Authoritative IPCC AR6 global/regional/local sea-level projections | Sea level only |
| [Climate Atlas](https://climateatlas.info/), [Criora](https://criora.com/), [Climate Twins](https://climatetwins.org/), Köppen map explorers | Climate profiles, live hazards, country indicators or climate analogs | Different questions: country/site profiles, analogs, live events, or single-hazard maps |

**Gap addressed here:** a single workflow that starts from a random or clicked place, researches **all** five physical stress pillars plus climate in/out-migration for that coordinate with year and emissions-pathway controls, shows the evidence trail and model spread, quantifies the gap between futures, and turns it into concrete action — with transparent honest caveats and explicit coverage gaps.

---

## 9. Verification

Tested via Playwright + headless Chrome (desktop 1440×1000, mobile 390×844):

- Initial random-place workflow streams all seven steps (including Groundswell climate migration) and resolves to a report; URL updates; map flies to the selected place and draws overlay + pin.
- Climate-migration module verified for covered countries (Lagos = climate out-migration hotspot; Cairo = in-migration hotspot; Mumbai = low signal), uncovered countries (Phoenix/USA coverage-gap card with global 216M/44M context), 2050 horizon clamping for 2060 selections, pathway switching via the migration comparison buttons, migration action cards, the blue↔pink migration map layer, and legacy cache bundles that predate the migration step.
- Migration numbers cross-checked against published Groundswell values: Nigeria 2050 pessimistic 8.32M (range 7.24–9.59M, 1.93% of projected population) vs. report's 8.3M (7.3–9.4M, 1.93%); Bangladesh 13.34M vs. 13.3M average.
- Threshold timeline verified (e.g., Miami 2060 very-high: sea-level +0.25 m by 2052, humid-heat 39°C+ days pass 10 by 2053, 30 by 2061, 60 by 2073; Lagos: water stress crosses 40% now, 80% by 2026) and updates with year/scenario.
- Extreme Weather Index verified: Miami 55/100 High (tropical cyclone 87, heat 39, rain 25); Phoenix 56/100 High (heat 74, wildfire weather 65); London (very high 2070) 27/100 with AMOC collapse watch 53/100; uncovered rich-country migration card and "Rich countries don’t get a pass" action verified; 8-step workflow with legacy-cache injection verified.
- Shared URL restores location, year, scenario, layer.
- Year slider and scenario buttons trigger debounced recalculation; URL, score, chart, map raster all update.
- Map layer switches request `/api/map.png` with the active scenario/year/mode and update the overlay.
- Search typeahead, Enter selection, map-click resolution ("Near Bafia"), and ocean-click error card.
- Method modal open/close, Share link copy, visited pins, mobile layout.
- No console/page errors on the tested flows (one harmless OpenFreeMap style warning about a missing `circle-11` sprite image).
- WebGL-less fallback verified in the OpenCode in-app browser (no WebGL2): the static world map, risk overlay, pin and click interaction render correctly while the full report continues to work.
