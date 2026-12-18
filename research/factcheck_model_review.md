# Fact-check & red-team review — HOW SCREWED? / Cooked Index scoring model

**Place / runs reviewed:** Sheffield (53.3811°N, 1.4701°W), 2100 and 2060 under SSP5-8.5; 2025 baseline; 2100 scenario comparison.  
**Prepared:** 18 December 2026 (~08:05 UTC). **Research note only — no app code modified.**  
**Evidence base:** live local API responses, server source, scoring/README files, and primary web sources checked 18 Dec 2026. Companion notes in this folder (`factcheck_health.md`, `factcheck_tipping_systemic.md`) hold fuller health/tipping evidence; this note focuses on the model and its redesign.

> **Working-tree note (concurrent edits).** The baseline numbers below were captured from the API at **07:49–08:00 UTC** and the code audit was done against **HEAD `6eccde4`** (17 Dec). While I was writing, a separate implementation process began changing the app: the visible brand became **“Cooked Index” (How Cooked?)**, front-end files and README changed (~07:59 UTC), and shortly after **08:05 UTC** `server/scoring.js` and `server/synthesize.js` were edited and new `server/cooked.js` / `HumanTollView` / `SystemicView` files appeared. The baseline local score, formula and API output up to 08:00 UTC match this note; **line references are to the pre-edit files and may drift as that implementation lands**. Treat this document as the red-team review of the baseline model plus an independent specification for the redesign; reconcile against the in-flight branch before merge.

---

## 1. Current Sheffield output

Query used:

```bash
curl -fsS 'http://127.0.0.1:8787/api/report?lat=53.3811&lon=-1.4701&name=Sheffield&year=2100&scenario=ssp585'
curl -fsS 'http://127.0.0.1:8787/api/report?lat=53.3811&lon=-1.4701&name=Sheffield&year=2060&scenario=ssp585'
```

### 1.1 Metadata and headline

| Field | 2100 SSP5-8.5 | 2060 SSP5-8.5 |
|---|---|---|
| Place / country | Sheffield, United Kingdom | same |
| Elevation / coast distance | 87 m / 110.5 km (far inland; coastal pillar not scored) | same |
| Nearest place (app) | Sheffield, pop. 1,292,900, 2.5 km away | same |
| Projection window | 2080–2099, centre 2090, not interpolated | blend 2040–2059 + 2060–2079, centre 2070, interpolated |
| **Screwed/Cooked Index** | **19.64 / 100** (model spread 13.08–36.45) → displayed **20** | **13.34 / 100** (10.65–31.31) |
| Tier | **“Feeling the heat”** (`heating-up`; 20–39 band) | **“Lower local hazard — not a pass”** (`mostly-fine`) |
| Map-comparable land-stress index | 19.29 | 11.47 |
| Verdict line | *“Uncomfortable, not unlivable. The trend bends upward in every scenario.”* | *“A lower local hazard score — not a clean bill of health…”* |
| Extreme Weather Index | **32.25 / 100 “Moderate”** | **30.30 / 100 “Moderate”** |
| Observed heat alert | 2026 YTD (to 18 Dec): 9 days ≥30°C — *above the 2100 median projection of 5* | Same observed 9 days vs the 2060 median of 1 |

**2100 formula check:** weighted average of pillars = 15.07; worst pillar = drying 28.12. Overall = 0.65 × 15.07 + 0.35 × 28.12 = 9.80 + 9.84 = **19.64**. The API returns 19.64, and `scoreTier()` rounds to the nearest integer first (`Math.round(19.64) = 20`), so a score mathematically below the 20 threshold is promoted into “Feeling the heat”.

### 1.2 Pillar breakdown, 2100 SSP5-8.5

| Pillar | Score | 10th–90th pct model spread | Level | Blend weight | Points in overall | Share of final score |
|---|---:|---:|---|---:|---:|---:|
| Heat | **0.66** | 0.47–3.09 | Low | 35.3% | 0.2 | ~1% |
| Drying (worst hazard) | **28.12** | 7.28–58.44 | Moderate | 23.5% | 14.1 | **72%** |
| Water stress | **22.40** | not available | Moderate | 20.0% | 2.9 | 15% |
| Rain & rivers | **17.70** | 8.05–25.06 | Low | 21.2% | 2.4 | 12% |
| Coastal exposure | not scored | — | Not applicable | — | — | — |

**What drives those pillar scores (same API response):**

- **Heat:** median **4.90 days/yr ≥30°C** (range 1–20; baseline ≈0.05), **≈0.1 day ≥35°C** (0–2; card rounds to 0), 0 days ≥40°C (0–0), 0 days feeling ≥35°C or ≥39°C, **5 tropical nights ≥20°C** (baseline 0), mean annual temperature **13.1°C** (+3.5°C on the 9.6°C baseline).
- **Drying:** SPEI-12 falls to **−1.06** (baseline −0.12; model range −2.39 to −0.35); longest dry spell **20 days** (baseline 16; range 18–26); annual rainfall **752 mm** vs 754 mm (−0.2%; range 654–827 mm).
- **Water stress:** withdrawals equal **22.0% of renewable supply** around 2100 vs 13.0% baseline (WRI Aqueduct 4.0, HydroBASINS 6 sub-basin 233034, label “Medium–high (20–40%)”). The app uses WRI’s **2080** pessimistic-pathway value for 2100.
- **Rain & rivers:** heaviest 5-day rain **50.95 mm** (+14% on 44.87 mm; range 41–57 mm); heaviest 1-day rain 24 mm (range 19–29 mm); nearest GloFAS river cell (~1 km) recorded **111 m³/s in 2023** across 29 complete years; estimated 10-year flow is **61 m³/s**. Neither GloFAS nor WRI riverine-flood risk is in the score.
- **Coastal / sea level:** not scored at 110.5 km inland, 87 m elevation. Global mean sea-level rise is shown for context: **+0.77 m** by 2100 vs 1995–2014 (0.63–1.01 m likely range).

### 1.3 Extreme Weather Index and migration read-out, 2100

- **Extreme Weather Index = 32.25 “Moderate”** (65% weighted blend + 35% worst component). Components: AMOC collapse watch **63.8 “Severe”** (active); wildfire weather 20.69 Moderate; extreme rain 17.7 Low; extreme heat 0.66 Low; tropical cyclones 0.3 Low/inactive.
- AMOC supplies **83.4% of the EWI value** (0.35 × 63.8 + 0.65 × 10.99% × 63.8 = 26.89 of 32.25), yet the index label is “Moderate” and it does **not** enter the 19.64 headline at all.
- **Progression chapters (SSP5-8.5, same for 2060 and 2100 views because progression is scenario-cached):** 2025 start 7.3/100, lower local hazard; 2025 EWI 29 Moderate “already on the radar”; 2050 migration horizon; 2063 water stress “starts to become an issue” (score 20/100); 2084 SPEI-12 crosses −1 (moderate drought; p10 risk-tail year 2034). No heat threshold chapter is crossed by 2100.
- **Migration (2050 horizon, SSP5-8.5):** UK is **not covered** by Groundswell’s 112-country internal-migration model — “Unrated — rich-country blind spot”. The app’s own corridor-weighted inbound ceiling is **5,569,601 people by 2050**, about **8.06% of the 2024 population** (69.1 million), with top origin corridors Kenya (potential 1.50 m), Nigeria (1.29 m), India (1.05 m), Bangladesh (0.46 m). This is explicitly an upper-bound thought experiment, not a forecast.

### 1.4 Observed-heat reality check (Open-Meteo ERA5/best-match, to 18 Dec 2026)

| Year | Days ≥30°C | Days ≥33°C | Days ≥35°C | Days ≥40°C | Max temp |
|---|---:|---:|---:|---:|---:|
| 2022 | 2 | 2 | 1 | 0 | 38.0°C |
| 2023 | 0 | 0 | 0 | 0 | 27.7°C |
| 2024 | 0 | 0 | 0 | 0 | 27.6°C |
| 2025 | 2 | 0 | 0 | 0 | 31.2°C |
| **2026 (to 18 Dec)** | **9** | **2** | **0** | **0** | **34.6°C** |
| 2021–2025 average | 0.8 | 0.4 | 0.2 | 0 | — |

The report correctly flags: **“2026 has already recorded 9 days ≥30°C — above the 2100 SSP5-8.5 median projection of 5. The median is not a ceiling.”** It also notes that 2026 is one year of weather on a 9–25 km reanalysis grid, not a climate projection or a city-centre thermometer. The 90th-percentile hot tail for ≥30°C days is 19.8/yr (≥35°C p90 = 1.7/yr). This warning is important but sits below the hero/progression in the report flow.

### 1.5 Scenario comparison and timeline — non-monotonic

| Scenario (2100) | Heat | Drying | Rain & rivers | Water stress | Overall | Tier |
|---|---:|---:|---:|---:|---:|---|
| SSP1-2.6 | 0.00 | 2.68 | 13.13 | 17.20 | **10.47** | Lower local hazard |
| SSP2-4.5 | 0.04 | 7.64 | 14.52 | 14.52 | **10.15** | Lower local hazard |
| SSP3-7.0 | 0.10 | 19.72 | 12.01 | 11.84 | **13.13** | Lower local hazard |
| SSP5-8.5 | 0.66 | 28.12 | 17.70 | 22.40 | **19.64** | Feeling the heat |

- The “gap between futures” is only **9.2 points** (10.47 → 19.64) on the 2100 local index. SSP2-4.5 scores *lower* than SSP1-2.6; at 2060, SSP3-7.0 (**9.07**) scores *lower* than SSP1-2.6 (**10.35**).
- Selected-path timelines are not monotonic: SSP1-2.6 goes 7.20 (2025) → 10.72 (2050) → 10.09 (2070) → 10.47 (2100); SSP2-4.5 peaks at 10.09 (2050) then falls to 10.00 (2070); SSP3-7.0 rises to 9.11 (2050), falls to **9.02 (2070)**, then jumps to 13.13 (2100). Even SSP5-8.5 is flat after 2090 because the 2090 anchor is clamped to 2100.
- Therefore the verdict **“The trend bends upward in every scenario”** is false as written; it is true only in the weak sense that all four 2100 values exceed their 2025 values.

**2060 SSP5-8.5 summary:** 13.34/100 (10.65–31.31), “Lower local hazard — not a pass”; heat 0.07, drying 16.58 (SPEI-12 −0.68), water 19.17 (19.3% withdrawal ratio), rain & rivers 11.57 (5-day rain 47 mm); EWI 30.30 Moderate; observed 2026 9 days ≥30°C vs the 2060 median of **1.37**. Metadata says interpolated blend of 2040–2059 and 2060–2079 (centre 2070). Note that the API `gap` object is always computed at **2100** even when the requested year is 2060 (so `gap.selectedScore` = 19.64, not 13.34); the UI labels it “2100”, but API consumers can misread it.

---

## 2. Structural blind spots (with code references)

### 2.1 The headline is local physical hazard only; systemic exposure is excluded by design

`computePillarsRaw()` (`server/synthesize.js:117–242`) builds the overall from five local pillars only: heat, drying, rain & rivers, WRI basin water stress, and (where applicable) coastal exposure (`synthesize.js:185–202`). Extreme Weather Index, migration, cross-border corridor, global food trade, mortality, conflict and supply-chain exposure are not inputs. `buildSummary()` maps `verdictShort` solely from the local tier (`synthesize.js:576–582`), and the 2100 gap calls only `computePillars()` on local pillars (`synthesize.js:558–573`). The README/MethodModal disclose this, but the UI still presents the local score as the dominant headline. A rich, temperate, food-importing city can therefore be locally mild and globally exposed without the number moving at all.

### 2.2 Heat scoring ignores ≥30°C days and the warming level; thresholds are set for extreme heat, not UK impacts

`heatScore()` (`server/scoring.js:18–31`) is:

- 20% `sA` based on **days >35°C** (`hd35`), 15% `sB` on days >40°C, 25% `sD` on heat-index days ≥35°C, 20% `sE` on heat-index days ≥39°C, 10% tropical nights, 10% increase in >35°C days vs baseline.
- **`hd30` is not passed into `heatScore()` at all** (`synthesize.js:123–125`), even though the API displays it and the threshold scanner tracks it (`synthesize.js:724`). MethodModal explicitly says days above 30°C are “reported alongside (not in the score)”.
- At Sheffield 2100 this yields **0.66/100** for a place with 4.9 days ≥30°C (p90 19.8), 5 tropical nights, +3.5°C mean warming and 9 observed ≥30°C days already in 2026. The 35°C/40°C thresholds are rare in northern England even under high warming, so the score looks inert.
- The coarse 0.5° grid (~55 km) also smooths Sheffield’s urban heat island and local topography; the app’s own note says reanalysis/model grids run cooler than city-centre thermometers.

### 2.3 The 0–100 knots are absolute global thresholds, not local impact thresholds

Every pillar uses fixed global knots (`server/scoring.js:24–28, 33–51, 74–85`). UK rain is scored on global mm thresholds (e.g. 50 mm in 5 days ≈ 15/100; 51 mm → wet pillar 17.7) and heat on 35/40°C days. That is a reasonable global comparability choice, but it systematically ranks temperate rich cities low and tells the user little about local impacts. It also means a modest absolute number can hide large relative changes (e.g. >30°C days rising from 0.05 to 4.9/yr; p90 19.8). The scale is relative to the tool’s rubric, not to local experience — the tier copy occasionally says this, but the big number does not.

### 2.4 River flooding and GloFAS are discussed but excluded from the score — an internal contradiction

`wetScore()` (`scoring.js:43–52`) uses only CMIP6 5-day and 1-day rainfall extremes and their amplification ratio. GloFAS discharge and WRI riverine flood risk are fetched and displayed, but do not enter the wet pillar or overall (`synthesize.js:434–446`). At Sheffield the mechanism text calls the 111 vs 61 m³/s record “a meaningful river-flood signal” while the wet pillar contributes only **2.4 points** and the dominant flood story is 51 mm of rain. Pluvial/street flooding and drainage are not modelled at all. If a signal is material enough to call “meaningful”, it should either be scored through a validated sub-index or explicitly marked “watch only — excluded from score”.

### 2.5 The 65/35 worst-hazard blend is arbitrary, non-linear and mislabelled as “effective weights”

- `BASE_WEIGHTS` and `WORST_BLEND = 0.35` (`synthesize.js:24–26`); overall = 0.65 × weighted average + 0.35 × worst pillar (`synthesize.js:200–201`).
- At Sheffield, drying receives 23.5% in the blend but, as worst pillar, supplies **72% of the final 19.64**; heat’s 35.3% nominal weight supplies **<1%** of the final. The formula note calls the nominal weights “effective weights”, which is misleading: the true leverage depends on which pillar is worst.
- The 35% worst penalty does **not** prevent dilution when a severe driver sits inside the separate EWI: AMOC 63.8 “Severe” becomes EWI **32.25 “Moderate”** because it gets only 35% worst weight plus ~11% normalized blend weight. The scheme both over-weights the max local pillar and under-weights a severe non-local driver.
- Weights are value choices, not empirical estimates; there is no sensitivity display. A user cannot see that changing the blend or replacing water-stress data changes the ranking.

### 2.6 WRI pathway mapping breaks scenario monotonicity; “trend bends upward in every scenario” is false

`aqueductStressAt()` (`synthesize.js:61–100`) maps SSP1-2.6 → WRI optimistic, SSP2-4.5 → midpoint(optimistic, business-as-usual), SSP3-7.0 → business-as-usual, SSP5-8.5 → pessimistic. It interpolates baseline 2025 → 2030 → 2050 → 2080, then **clamps to 2080 for all years through 2100** (`synthesize.js:70–80`). For Sheffield’s WRI sub-basin the raw 2080 values are:

- optimistic **17.67%**, business-as-usual **13.20%**, pessimistic **22.00%**, baseline **12.79%**.

So the “business-as-usual” pathway produces lower water stress than the “optimistic” pathway in this basin, yielding the non-monotonic overall scores in §1.5. Whether this reflects WRI’s own SSP assumptions or a mapping mismatch, the app currently presents it as a coherent SSP ordering and claims a universal upward trend. 2100 water stress is also really a **2080** WRI estimate (the evidence note does disclose the 2080 horizon, but the card says “around 2100”).

### 2.7 Median, window and interpolation issues; the displayed range is incomplete

- The index uses the 20-year multi-model median at the selected year; 2100 maps to the 2080–2099 window centred on 2090 (`synthesize.js:638–651`); 2060 is a 50/50 blend of 2040–2059 and 2060–2079 but the metadata labels the centre as 2070; linear interpolation is in `server/grid.js:157–176`.
- The headline range (13.08–36.45) is only the CMIP6 p10–p90 spread on heat/dry/wet; it excludes water-stress pathway uncertainty (deterministic), coastal (n/a), systemic exposure and human toll. It is model spread, not a confidence interval or probability.
- 20-year medians smooth out single hot summers, hot nights and hot tails; 2026 YTD already shows 9 days ≥30°C against a 2100 median of 4.9. The report does show p90 and observed checks, but only after the headline. The 2100 flatline after 2090 is an artifact of the final anchor, not a physical plateau.

### 2.8 No adaptation, inequality, exposure, vulnerability or human toll

The physical index excludes income, insurance, housing quality, age, health, governance, discrimination and adaptation (stated in MethodModal §5 and README limitations). Those factors decide how much a hazard actually harms people. There is no population denominator, no age structure, no care-home/hospital exposure, no cooling access, and no mortality/people-at-risk estimate. `nearestPlace.pop = 1,292,900` is a settlement population, not Sheffield district’s population and not a validated exposure denominator. Sheffield-specific evidence (e.g. ageing, 2°C urban heat island, care-home/hospital vulnerability) converts a modest physical hazard into a material health burden; that evidence is not in the model.

### 2.9 Migration is deliberately separate; the rich-country coverage gap becomes a non-score

The app correctly refuses to mix Groundswell’s uneven 112-country, internal-only, 2050-only data into the physical score. But that means the UK’s “Unrated — rich-country blind spot” and the 5.57 m corridor ceiling do not affect the headline at all. The corridor ceiling is also an upper bound, not a forecast. The right fix is a separate, transparent systemic-risk dimension, not forcing migration into local heat/dry scores.

### 2.10 Coastal exposure is excluded for inland cities; distant coastal exposure is not linked to trade or supply chains

`coastalApplicable` requires ≤50 km from the coast and ≤50 m elevation (`synthesize.js:163–165`). Sheffield (110.5 km, 87 m) gets no coastal pillar. That is correct for direct sea-level flooding, but +0.77 m global sea-level rise still matters for UK ports, coastal supply chains and trading partners. The global SLR text says this qualitatively; no number carries it into any score.

### 2.11 Tier labels, rounding and UI hierarchy manufacture the “cozy” impression

- `scoreTier()` (`scoring.js:90–98`) rounds first: 19.64 → 20 → “Feeling the heat”; 19.49 → 19 → “Lower local hazard — not a pass”. The tier flip is a display-rounding artifact, and the top band label (“Feeling the heat”) is colloquial for a 19.6–39.9 physical hazard range.
- The 2100 hero is **20/100, “Feeling the heat”, “Uncomfortable, not unlivable”**, reinforced by a “Land-stress index 19” pill. The counter-signals — EWI “Moderate 32”, migration “unrated”, observed 2026 alert — are visually or hierarchically subordinate (the alert sits after the progression). In the in-flight refactor, the local score still dominates the side dashboard and details sit behind dossier tiles/modals.
- `hazardLevel()` thresholds (20/38/58/78) differ from `scoreTier()` thresholds (20/40/60/80), so water at 22.4 is “Moderate” while the overall at 19.64 is “Feeling the heat”; the two “Moderate/Feeling” vocabularies invite confusion.
- `summary.verdictShort` for `heating-up` is unconditionally optimistic and contains the false “every scenario” claim (`synthesize.js:576–582`).

### 2.12 API/consistency details worth fixing while redesigning

- `gap` is always computed at 2100 (`synthesize.js:558–573`), so 2060 reports expose 2100 `gap` values under keys like `selectedScore`.
- `timeline.low` is the SSP1-2.6 score, not an uncertainty low; `score.low/high` is CMIP6 p10–p90, not a confidence interval. Same word, different meanings.
- API/progression strings still say “Screwed Index” while the visible brand says “Cooked Index”; unify after the in-flight rename.

---

## 3. Proposed redesign

### 3.1 Principles

1. **Do not inflate the local physical score to make Sheffield look worse.** Keep its arithmetic transparent and comparable; relabel it as a sub-score.
2. **Add the missing dimensions beside it, at equal prominence:** a systemic/global-chain exposure index and a human-toll panel.
3. **Never let one number average away a severe dimension.** The full-picture band should be a worst-dimension rule, not a 65/35 or simple mean.
4. **Show definitions, scenario, period, unit and range on every figure.** No probabilities of catastrophe, no fake-precision single “lives lost” score.
5. **Make verdict copy scenario-aware.** Under SSP5-8.5 high emissions, no standalone “uncomfortable, not unlivable” or “Feeling the heat” verdict.

### 3.2 Reframe the local physical index

- Rename **“Local physical hazard (heat, drying, basin water stress, rain & rivers)”**, 0–100. Keep the existing formula visible in the anatomy panel; do not add hidden penalties.
- Replace colloquial tiers with neutral local hazard labels: **Low / Moderate / High / Very high / Extreme** (e.g. 0–<20, 20–<40, 40–<60, 60–<80, 80–100). Compute the band on the **displayed precision** (one decimal, e.g. 19.6) or on raw score; do not round 19.64 up to 20 before banding. Always append “local only — excludes systemic and human-toll risk.”
- Remove the current `heating-up` verdict string. Replace with scenario-specific copy, e.g. under SSP5-8.5:
  > “Sheffield’s direct local hazards are moderate. The full-picture risk is high because the UK is exposed through imported food, global supply chains, corridor migration and North Atlantic tipping risk — none of which is in this local score.”
  Under SSP1-2.6: “Direct local hazard is low. Systemic exposure and global human toll are lower but not zero; this is not a pass.”
- **Heat pillar:** add a transparent `hd30` (days ≥30°C) subscore and/or local-threshold summer-heat component. Illustrative knots: `sHd30 = interp(hd30, [[0,0],[5,10],[10,20],[20,35],[30,50],[60,75],[90,90],[120,100]])`, given 20% of the heat pillar with existing terms scaled to 80%; publish knots and sensitivity. At Sheffield, 4.9 days would lift the heat pillar only modestly — which is honest — but it would no longer render a real 100-fold increase as 0.66/100. Show extreme heat and summer heat separately, and keep the p90 tail prominent.
- **River flooding:** either add a bounded validated river-flood sub-index when GloFAS/WRI river data pass QA, or split the current pillar into “Rainfall extremes” (scored) and “River flood watch” (unscored, clearly flagged). Never call a signal “meaningful” in a scored card while assigning it zero points.
- **Water stress:** use SSP-consistent water projections if available, or display WRI optimistic / business-as-usual / pessimistic as a range rather than forcing them onto SSP labels. Do not extrapolate 2080 to 2100 without labelling; add a monotonicity/face-validity check across scenarios. Remove “trend bends upward in every scenario” until it is true.
- **Observed heat:** move the 2026 YTD warning into the hero/local card: *“2026 to 18 Dec: 9 days ≥30°C vs 2100 median 4.9; one year is weather, reanalysis grid.”*

### 3.3 Add a “Systemic & Global Chain Risk” (SGCR) component

A separate 0–100 index (and/or Low–Extreme band) shown next to the local index for every place, explicitly **shared/global exposure, not a local collapse probability**. It applies to rich importing cities by construction.

**Proposed components and default weights** (value choices to be calibrated and sensitivity-tested; missing components renormalize and are flagged):

| Component | Weight | What it measures / 0–100 inputs | Real anchor data for Sheffield/UK (not the final score) |
|---|---:|---|---|
| **Food import & calorie exposure** | 35% | Imported share of calories/consumption; supplier climate-hazard exposure weighted by import share; supplier/corridor HHI; stock/domestic buffer | UK 2024: production-to-supply 65% all food (77% indigenous) by farmgate value; 57% of consumption from UK production, **25% from EU, 18% from rest of world** (unprocessed value). UKFSR 2024: roughly 40% of food imported in 2023; fresh fruit 16% and fresh vegetables 53% homegrown. Must replace value shares with FAO food-balance **calorie** shares. |
| **Global food-system stress** | 20% | Scenario/year global hunger and food insecurity, acute food insecurity, heat/drought-attributed increase, synchronised breadbasket-failure risk | 2024: **673 m hungry (638–720 m)**, **2.3 bn** moderate/severe food insecure (FAO SOFI 2025); **295.3 m** acute food insecurity in 53 countries, weather extremes primary driver in 18 countries affecting **96.1 m** (GRFC 2025); **+123.7 m** moderate/severe food insecurity in 2023 associated with heat/drought (Lancet Countdown 2025); simultaneous breadbasket failure risk rises with warming (Gaupp et al. 2019; Kornhuber et al. 2023). Shared scalar; not place-specific. |
| **Supply-chain & corridor concentration** | 15% | Import partner/trade HHI, port/chokepoint exposure, critical imported inputs (feed, fertiliser, fuel), trade/GDP exposure | UK imports ~40 m tonnes of food/feed/drink annually with high EU concentration (Defra); use UN Comtrade/FAOSTAT trade matrices and port/chokepoint mapping. Do not hardcode a UK trade-loss estimate without a validated model. |
| **Displacement & state-fragility corridor pressure** | 15% | Corridor-weighted inbound exposure × origin fragility/adaptation-finance stress; global displacement context | Existing app ceiling: **5.57 m** inbound to UK by 2050 SSP5-8.5 (8.06% of 2024 population), explicitly an upper bound; 83.4 m IDPs end-2024, **45.8 m disaster displacements in 2024**, 9.8 m disaster IDPs (IDMC GRID 2025); adaptation finance gap **US$284–339 bn/yr** (UNEP AGR 2025); origin fragility via INFORM/ND-GAIN. |
| **Tipping-point watch** | 15% | Relevant AMOC/regional tipping watch (existing AMOC 63.8 Severe for Europe) + global tipping risk at the pathway warming level; keep ranges and counter-evidence | Existing AMOC watch: 63.8/100 under SSP5-8.5 (qualitative low-likelihood/high-impact, not a probability; IPCC AR6 judges abrupt collapse before 2100 unlikely but not ruled out, medium confidence). Multiple tipping elements become likely within 1.5–2°C, more at ~2.6°C+ (Armstrong McKay et al. 2022). De-duplicate with EWI if both show AMOC. |

**Combination rule (with the shared global scalar handled separately so it cannot saturate every place):**

```text
// Place-specific exposure: food import 35, supply chain 15, displacement/fragility 15, tipping watch 15
// Renormalise place weights to sum to 1 (divide by 0.80), then prevent dilution of a severe place driver:
PlaceExposure = max( Σ (w_i / 0.80) · s_i ,  max_i(s_i) )      // i over the four place-specific components
SGCR          = 0.80 · PlaceExposure + 0.20 · GlobalFoodStress
```

- Report every component, its source, its raw units and its confidence label. Show `GlobalFoodStress` as **shared global context** (the same for every place) rather than adding it to each place's worst-component floor; otherwise a severe global scalar would make every place “Extreme.” Let the user toggle “include global stress context” off to see the local-only score, but never hide the systemic band by default.
- **Calibration guardrail (proposal, to be tested):** under SSP5-8.5 by 2100 (~4.4°C), the systemic band should not read Low anywhere, and should not read Moderate for a high-import, high-corridor place like the UK, because global food/water/ecosystem stress is the dominant shared exposure; the place-specific components then distinguish High from Very high/Extreme. At SSP1-2.6 the systemic band should be materially lower. Publish the calibration and do not silently hand-tune it to a target.
- **Do not assign a final Sheffield SGCR number yet.** The inputs above show each component will be non-zero for a rich food importer with an AMOC watch and a 5.57 m corridor ceiling, but the final score must wait for calorie-based import shares, supplier hazard weights, fragility weights and calibration.
- Keep migration framed as **shared exposure and high-income responsibility** (existing inbound-ceiling caveat, adaptation finance, safe legal pathways), never as a forecast of arrivals or a threat narrative.

### 3.4 Add a “Human Lives Impacted / Human Toll” panel

Use several transparent metrics rather than one composite score. The key is to separate **heat-only vs net temperature mortality**, **observed vs projected**, and **local vs global/corridor**.

| Metric | Definition / unit | Evidence / prototype value | Required caveats |
|---|---|---|---|
| **Observed heat-associated deaths (England/UK)** | All-cause excess deaths during defined heat episodes, deaths per year and per 100,000 | 2022: **2,985** (95% CI 2,258–3,712) across 5 heat episodes in England (UKHSA); annual monitoring series exists for 2016–2026 (see companion health note) | Heat-only, not net of cold; observational attribution; episodes definition; regional estimates may not be significant in Yorkshire in low-count years |
| **UK heat-related projection** | Deaths/year, heat-related, with ageing/population; per 100,000 where available | CCC 2025: heat-related deaths already in the thousands; could **exceed 10,000/year in an average year by 2050**, driven by climate and ageing | Projection, not forecast; assumptions about adaptation; heat-only |
| **Local/regional net temperature mortality (prototype)** | Net change in all-temperature mortality, deaths per 100,000 per year (heat minus cold), 2040–2059 average | Climate Impact Lab 2026: **South Yorkshire −9.43 per 100,000** (UK −6.8) under SSP2 with 3°C warming by 2100, accounting income-driven adaptation; negative = fewer cold deaths | Not 2100/SSP5-8.5; not Sheffield-specific (South Yorkshire impact region); CSV gives mean only, no uncertainty range; includes cold benefits; adaptation costs excluded; **never present negative as “safe”** |
| **Global net temperature mortality (context)** | Deaths/year and deaths per 100,000 | CIL 2026 (same 2050/3°C scenario): global **+1.4/100,000** with income growth (+10.7 without income growth); **~391,000/yr** in low+lower-middle-income vs **~39,000/yr** in upper-middle+high-income countries (10× despite roughly equal populations) | Global model; temperature-related only; not a local toll; inequality is the headline |
| **Global heat deaths (observed)** | Deaths/year | Lancet Countdown 2025: **546,000/year** average 2012–2021; 154,000 wildfire-smoke deaths in 2024 | Global; different attribution methods; heat-only; under-recording likely |
| **Hunger / food insecurity** | People (and prevalence) | FAO SOFI 2025: **673 m hungry (638–720 m)**, **2.3 bn** moderate/severe food insecurity in 2024; FSIN 2025: **295.3 m** acute food insecurity in 53 countries in 2024; Lancet 2025: **+123.7 m** more moderate/severe food insecurity in 2023 associated with heat/drought | Global counts; definitions differ (chronic undernourishment vs acute phase 3+ vs experience scale); not local |
| **Water stress** | People lacking safely managed drinking water | WHO/UNICEF JMP 2025: **2.1 bn** (1 in 4) lacked safely managed drinking water in 2024 | Global service-access metric; not a climate-attributable count |
| **Displacement** | Displacements (flow) and IDPs (stock) | IDMC GRID 2025: **45.8 m** disaster displacements in 2024 (nearly 2× 10-year average); **9.8 m** living in disaster displacement at end-2024; 83.4 m total IDPs | Global; disasters not all climate-attributable; stock ≠ flow; cannot sum with corridor ceiling |
| **UK inbound corridor exposure** | Upper-bound people by 2050 and % of 2024 population | App: **5.57 m**, **8.06%** of 2024 population, SSP5-8.5; top origins Kenya, Nigeria, India, Bangladesh | Deliberately generous ceiling, not a border-crossing forecast; internal→international assumption; 2050 horizon |

**Presentation rules for human toll:**

- Always show the **definition tag** next to the number: `observed`, `modelled`, `upper bound`, `global context`; `heat-only` vs `net (heat − cold)`; `flow (displacements in a year)` vs `stock (people displaced at year-end)`; period.
- **Round and range:** rates to ~1 decimal per 100,000; global counts rounded to 2–3 significant figures with ranges; never display 546,054 or 2,985 without range/caveat. Do not add or average metrics with different definitions.
- **Do not produce a single “Human Toll score” out of 100.** If a band is required for the top of the page, use a simple pre-registered risk band based on explicit thresholds (e.g., local observed heat deaths vs baseline; global burden context) and label it ordinal. Prefer keeping human toll as a panel alongside the Full-Picture band.
- **Local arithmetic only if validated:** if computing local deaths from a rate, show `rate/100k × population / 100,000` with the source and year of the population (not the app’s nearestPlace pop). If no defensible local rate exists, say **“not yet quantified locally”** instead of showing 0 or a global proxy.
- **For Sheffield 2100 SSP5-8.5:** show local heat-only and net metrics only from a validated UK/regional model with scenario/horizon labels; show the CIL South Yorkshire 2050/3°C value explicitly as a prototype with its mismatches; show global/corridor counts as context, not as “Sheffield’s toll”. Under SSP5-8.5, global context is already severe (in 2024, hundreds of millions hungry and billions food-insecure, before any 2100 projection), so the human-toll panel prevents any “cozy” reading even though net local temperature mortality may be negative.

### 3.5 UI: a single Full-Picture band + three visible cards

**Recommended structure at the top of the report (above the fold, no modal required):**

1. **Full-Picture Risk band** (large, ordinal, not averaged):
   - `FULL-PICTURE RISK: HIGH` (or whatever the calibrated rule yields), with the driver named: “Driven by systemic/global-chain risk under SSP5-8.5 — not by local heat.”
   - Rule: `FullPictureBand = max(Band(LocalPhysicalHazard), Band(SGCR))`. Human-toll metrics sit alongside as context (do not average them in). This ensures a low local score can never mask a high systemic score.
2. **Three equal cards directly underneath:**
   - **Local physical hazard** — `20/100`, band, range 13–36, mini-pillar bars (heat 0.7 · drying 28 · water 22 · rain/rivers 18), label “excludes systemic and human-toll risk”, plus the observed-heat alert line.
   - **Systemic & global chain risk** — SGCR score/band with five mini-bars and top drivers (food imports, global food stress, supply chain, corridor/fragility, tipping watch); the existing 5.57 m corridor ceiling and AMOC 63.8 Severe sit here, not in a footnote.
   - **Human lives impacted** — local heat-only and net metrics (or “not yet quantified locally”) plus global context counts; link to details.
3. **Scenario-conditioned copy** directly under the band. Example for Sheffield 2100 SSP5-8.5:
   > “Sheffield’s direct local hazards are moderate (20/100; model spread 13–36). The full picture is high because the UK imports roughly 40% of its food, hosts ~11.8 million international migrants and sits along major corridors, faces a 5.6 million corridor ceiling by 2050 (upper bound), and lies in the AMOC watch region. Global human toll is already severe: in 2024, 673 million people were hungry and 2.3 billion moderately or severely food insecure, and the burden rises with warming. This is a stress-test scenario, not a forecast; rapid cuts reduce the systemic and human-toll bands.”
4. **Move the observed-heat check into the Local card** as a one-line alert, with the single-year/reanalysis caveat and a link to the full panel. Keep the progression story immediately below the three cards.
5. **“Gap between futures” card:** plot the local index and SGCR **separately** across SSP1-2.6/2-4.5/3-7.0/5-8.5; do not claim a large local gap when the 2100 local gap is 9.2 points and non-monotonic. The systemic gap is the meaningful policy lever.
6. **Map layers:** keep the existing global land-stress layer, but label it “local physical hazard only — excludes water stress, coast, systemic risk and human toll” so rich temperate pixels do not read as safe. If resources allow, add a country-level “systemic exposure” layer.
7. **Method/labels:** neutral local labels; no “Feeling the heat” or “uncomfortable, not unlivable” under SSP5-8.5; keep “existential” only for the calibrated full-picture band if retained, with a plain explanation. Ensure the brand rename to “Cooked Index” updates server strings/API and the method modal consistently.

---

## 4. Data/metrics to add next

| Gap | Data / source to ingest | Derived metric(s) | Caveats / QA |
|---|---|---|---|
| Food import dependence, calories not values | Defra UKFSR 2024 & Agriculture in the UK 2024; FAOSTAT Food Balance Sheets; UN Comtrade/HMRC trade matrices | Imported share of calories and protein; supplier HHI; supplier climate-hazard-weighted import exposure; stock-to-use/buffer days | Production-to-supply ratios are farmgate-value based; build calorie-based shares; EU is 25% of consumption by value (2024) — get calorie shares |
| Breadbasket / global food stress | FAO SOFI (annual); FSIN Global Report on Food Crises (annual); Gaupp et al. 2019; Kornhuber et al. 2023; FAOSTAT production; maybe FEWS NET / WFP | Global hunger/food-insecurity prevalence; acute food insecurity; heat/drought-attributed increase; breadbasket yield-synchrony exposure by import origin | Global counts ≠ local risk; crop-model uncertainty is large; do not turn synchrony probabilities into a local probability |
| Health / human toll | UKHSA heat-mortality monitoring; ONS; CCC adaptation progress reports; Climate Impact Lab 2026 mortality data; Lancet Countdown annual; JMP WASH; local ONS age structure/IMD, care-home and hospital bed data, English Housing Survey AC/overheating | Local heat-only deaths per 100k (range); net temperature mortality per 100k (range); UK-wide projection; global heat deaths; hunger, water, displacement counts | Define heat-only vs net, observed vs projected, period, age/adaptation assumptions; CIL data here = 2050/3°C/SSP2, mean only; UKHSA regional significance caveats; don’t use nearestPlace pop as denominator |
| Displacement, fragility and adaptation finance | Existing Groundswell + UN DESA corridor data; IDMC GRID; UNHCR; INFORM/ND-GAIN; UNEP Adaptation Gap Report | Inbound corridor ceiling (% pop, upper bound); origin fragility weighted by corridor share; global IDP/displacement context; adaptation-finance gap | Corridor ceiling is deliberately an upper bound, not a forecast; Groundswell internal-only, 2050; do not securitize migration framing |
| Tipping points and global context | Existing AMOC watch/CHAZ/CMIP6; IPCC AR6 WGI Ch.9 & SPM; Armstrong McKay et al. 2022; AR6 regional sea level; coral/fishery assessments | AMOC watch component (already 63.8); global tipping-risk flag by warming level; SLR context for supply-chain/coastal assets; keep counter-evidence visible | Low-likelihood/high-impact; no probabilities for collapse; AMOC science contested (Baker et al. 2025 etc.); don’t double count with EWI |
| Local river/pluvial flood | Existing GloFAS and WRI riverine flood; Environment Agency flood maps (NaFRA2/Flood Map for Planning); Sheffield City Council/local drainage data | River-flood subscore or watch; pluvial/flash-flood flag; property/infrastructure exposure where local data exist | GloFAS ~1 km cell, 29 years, Gumbel estimate not official warning; dam management; pluvial not in global models |
| Urban heat, local observations, adaptation | Met Office/UKCP18 local projections and station data; Sheffield UHI studies; English Housing Survey; local cooling/care-home data | Local-threshold hot days/nights; UHI adjustment; cooling access; care-home/hospital exposure | Coarse CMIP6 grid vs city-centre; observations are reanalysis and single years are weather; UKCP18 vs CMIP6 differences |
| Supply-chain / trade corridors | UN Comtrade; UNCTAD maritime transport data; port/ferry route and critical-imports data; input-output trade models | Trade-partner HHI; port/chokepoint exposure; critical imported inputs (feed, fertiliser, fuel); trade/GDP exposure | Avoid unsupported single-number GDP/trade claims without a cited model; value vs volume vs calories differ |
| Calibration and sensitivity | Model runs with weight variations, monotonicity tests, scenario cross-checks, expert/user testing | Weight sensitivity table; scenario monotonicity flags; local vs systemic gap; definition audit log | Publish knots/weights; test whether conclusions survive ±weight changes; never hand-tune to a predetermined Sheffield answer |

**Do not add:** invented local mortality numbers; ad hoc “doom penalties” on the physical score; probabilities for “societal collapse” or “extinction”; pandemic/conflict probabilities not supported by data; a single aggregate that mixes local deaths, global hunger and corridor ceilings.

---

## 5. Citations / URLs

All web sources checked 18 December 2026. App-specific numbers are from the local API/code and cached data bundle described above.

1. **UK Health Security Agency — Heat mortality monitoring report: 2022** (2,985 excess deaths [2,258–3,712] across five heat episodes in England). https://www.gov.uk/government/publications/heat-mortality-monitoring-reports/heat-mortality-monitoring-report-2022 (landing page for annual reports: https://www.gov.uk/government/publications/heat-mortality-monitoring-reports)
2. **Climate Change Committee — Progress in adapting to climate change: 2025 report to Parliament** (heat-related deaths could exceed 10,000/year by 2050; food supply-chain and water adaptation gaps). https://www.theccc.org.uk/publication/progress-in-adapting-to-climate-change-2025/
3. **Climate Impact Lab — Human Health: Measuring the impact of rising temperatures on mortality to target adaptation planning** (March 2026). Report: https://impactlab.org/research/human-health-measuring-the-impact-of-rising-temperatures-on-mortality-to-target-adaptation-planning/ ; PDF: https://impactlab.org/wp-content/uploads/2026/03/CIL_MortalityReport_2026.pdf ; data/README: https://github.com/ClimateImpactLab/data-adaptation-report-mortality (South Yorkshire −9.43, UK −6.8, global +1.4 with income growth / +10.7 without income growth per 100,000; ~391,000 vs ~39,000 deaths/year; 2050, SSP2, 3°C by 2100).
4. **IPCC AR6 Working Group II — Summary for Policymakers (2022)** (3.3–3.6 billion people highly vulnerable; observed mortality from floods/droughts/storms 15× higher in highly vulnerable regions; cascading/compound risks). https://www.ipcc.ch/report/ar6/wg2/chapter/summary-for-policymakers/
5. **Lancet Countdown on Health and Climate Change — 2025 Report** (546,000 heat-related deaths/year in 2012–2021; 154,000 wildfire-smoke deaths in 2024; 123.7 million additional people with moderate/severe food insecurity in 2023; 639 billion potential work hours lost in 2024). https://lancetcountdown.org/2025-report/ ; WHO news summary: https://www.who.int/news/item/29-10-2025-climate-inaction-is-claiming-millions-of-lives-every-year--warns-new-lancet-countdown-report
6. **FAO, IFAD, UNICEF, WFP, WHO — The State of Food Security and Nutrition in the World 2025** (673 million hungry in 2024 [638–720 million range]; 2.3 billion moderately/severely food insecure; 2.6 billion unable to afford a healthy diet). https://data.unicef.org/resources/sofi-2025 ; chapter: https://openknowledge.fao.org/server/api/core/bitstreams/de95e011-1af9-4b28-9a07-d8ce61f8aa6c/content/state-food-security-and-nutrition-2025/ending-hunger-food-security.html
7. **FSIN / Global Network Against Food Crises — 2025 Global Report on Food Crises** (295.3 million people in 53 countries/territories in acute food insecurity in 2024; weather extremes primary driver in 18 countries affecting 96.1 million). https://www.fao.org/newsroom/detail/acute-food-insecurity-and-malnutrition-rise-for-sixth-consecutive-year-in-world-s-most-fragile-regions---new-report/en ; report: https://openknowledge.fao.org/items/e98e2938-1905-497c-85bc-f4cf51872bd1
8. **WHO / UNICEF Joint Monitoring Programme — Progress on household drinking water, sanitation and hygiene 2000–2024** (2.1 billion people, 1 in 4, lacked safely managed drinking water in 2024). https://www.who.int/news/item/26-08-2025-1-in-4-people-globally-still-lack-access-to-safe-drinking-water---who--unicef
9. **Internal Displacement Monitoring Centre — Global Report on Internal Displacement 2025** (83.4 million IDPs at end-2024; 45.8 million disaster displacements in 2024; 9.8 million living in disaster displacement at end-2024). https://www.internal-displacement.org/global-report/grid2025/
10. **UN DESA — International Migrant Stock 2024** (304 million international migrants in 2024; 199.1 million in high-income countries; used in the app’s corridor proxy). https://www.un.org/development/desa/pd/content/international-migrant-stock
11. **Defra — United Kingdom Food Security Report 2024, Theme 2: UK Food Supply Sources** (2023 production-to-supply ratio 62% all food / 75% indigenous; roughly 40% of food imported). https://www.gov.uk/government/statistics/united-kingdom-food-security-report-2024/united-kingdom-food-security-report-2024-theme-2-uk-food-supply-sources
12. **Defra — Agriculture in the United Kingdom 2024, Chapter 14: The Food Chain** (2024 production-to-supply ratio 65% all food / 77% indigenous; 57% of domestic consumption from UK production, 25% EU, 18% rest of world; cereal self-sufficiency 79%). https://www.gov.uk/government/statistics/agriculture-in-the-united-kingdom-2024/chapter-14-the-food-chain
13. **Armstrong McKay et al. (2022), “Exceeding 1.5°C global warming could trigger multiple climate tipping points,” Science 377, eabn7950** (multiple tipping elements likely/possible at 1.5–2°C; more at ~2.6°C). https://www.science.org/doi/10.1126/science.abn7950
14. **Gaupp et al. (2019/2020), “Changing risks of simultaneous global breadbasket failure,” Nature Climate Change 10, 54–57** (increasing risk of simultaneous wheat/maize/soybean breadbasket failure). https://www.nature.com/articles/s41558-019-0600-z
15. **Kornhuber et al. (2023), “Risks of synchronized low yields are underestimated in climate and crop model projections,” Nature Communications 14, 3528** (meandering jet stream and concurrent breadbasket low yields underestimated by models). https://www.nature.com/articles/s41467-023-38906-7
16. **UNEP — Adaptation Gap Report 2025: Running on Empty** (developing-country adaptation finance needs US$310–365 bn/year by 2035; international public adaptation finance US$26 bn in 2023; gap US$284–339 bn/year). https://www.unep.org/resources/adaptation-gap-report-2025-running-empty
17. **IPCC AR6 Working Group I, Chapter 9 (Ocean, Cryosphere and Sea Level Change)** (AMOC very likely to weaken this century; abrupt collapse before 2100 unlikely but not ruled out, medium confidence). https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-9/
18. **World Resources Institute — Aqueduct 4.0** (water stress data; app raw values from Esri Living Atlas feature service / cached bundle). https://www.wri.org/aqueduct

**Companion research notes in this folder:**
- `research/factcheck_health.md` — UKHSA annual series (2022–2026 interim), HECC/Jenkins UK heat projections, Sheffield-specific studies, vulnerability/cooling/health metrics.
- `research/factcheck_tipping_systemic.md` — detailed tipping-point, breadbasket, mortality, trade/GDP and conflict evidence.

---

## 6. Risks of overcorrection & how to stay honest

1. **Do not tune the local score to get the “right” answer.** Adding an arbitrary “systemic penalty” to 19.64 would destroy the meaning of a physical index and look like activism. Keep local hazard arithmetic intact and transparent; add separate systemic and human-toll dimensions. A low local hazard score for Sheffield is not itself a bug — presenting it as the whole verdict is.
2. **Net vs heat-only mortality can point in opposite directions.** Climate Impact Lab 2026 estimates **South Yorkshire net temperature mortality falls by 9.43 per 100,000 by 2050** (fewer cold deaths, with income growth/adaptation, 3°C by 2100), while UK heat-related deaths are projected to exceed 10,000/year by 2050 (CCC; heat only, ageing). Both can be true. Never show only the net number (it would make Sheffield look safer) or only heat deaths without adaptation/cold context. Show both, with definitions, horizon, scenario and age/adaptation assumptions.
3. **Do not attribute global deaths to Sheffield.** 391,000 vs 39,000 deaths/year, 673 million hungry, and 45.8 million disaster displacements are global/corridor context, not “Sheffield’s toll”. Label them “global context” and avoid arithmetic like “Sheffield’s share of 391,000 deaths” unless a defensible attribution model exists.
4. **Watch double counting and saturation.** AMOC appears in the EWI and would also sit in SGCR; global food stress, import exposure and corridor migration overlap conceptually. If every rich city gets “Very high systemic risk” for the same global reasons, the index loses place-specific meaning and desensitises users. De-duplicate shared inputs, show components separately, and reserve “Extreme” for calibrated place-specific combinations or explicitly labelled global context.
5. **Respect the limits of every dataset.** WRI data in the app stop at 2080 and their pathway labels are not monotonic with SSPs; CHAZ future is only SSP2-4.5 2035–2064; CIL 2026 is 2050/3°C/SSP2, not 2100/SSP5-8.5; Groundswell is internal-only, 112 countries, 2050; 2026 observed heat is one year on a reanalysis grid. Label vintages/horizons and do not silently reinterpret them as 2100 SSP5-8.5 figures.
6. **Avoid false precision and probability language.** A new 0–100 SGCR is still a heuristic; weights and thresholds are value choices. Publish the knots/weights, show weight sensitivity, use ranges/bands and round human-toll numbers. Never say “x% chance of collapse/famine/AMOC collapse” without a cited probabilistic model; do not present low-likelihood high-impact tipping points as forecasts.
7. **Do not weaponise migration or food dependence.** The 5.57 m corridor figure is an upper-bound ceiling, not a forecast of arrivals; 65% of international migrants already live in high-income countries; framing should emphasise shared exposure, adaptation finance and safe legal pathways, not border threat narratives. UK food imports (~40%) do not equal imminent famine; supply chains can adapt, diversify and draw down stocks — model uncertainty and policy response.
8. **Keep high emissions as a stress test, not the only future.** SSP5-8.5 is a high-end pathway; SSP1-2.6/SSP2-4.5 show how much systemic and human-toll risk is avoidable. Show both, and do not assume either zero adaptation or effortless adaptation: where evidence exists, show no-adaptation and adaptation brackets. Avoid “uninhabitable”, “existential” or “unlivable” as standalone verdicts for a heuristic; use calibrated full-picture bands and explain what they do and do not claim.
9. **Beware the “doom branding” trap during the Cooked Index rename.** A scarier name and darker palette are not a fix if the underlying dashboard still leads with 20/100 “Feeling the heat”. Test user comprehension: can a reader accurately state (a) the local physical hazard, (b) the systemic exposure and (c) one human-toll number, each with its definition? If not, the redesign has failed regardless of label.
10. **Stay within the tool’s role.** This remains an educational screening tool, not property, insurance, medical, relocation or evacuation advice. Keep the “what this can’t see” disclosure next to the headline, keep receipts/lineage, and update as data and methods improve.

---

*Prepared as a research/red-team note only. No application code or data files were modified.*
