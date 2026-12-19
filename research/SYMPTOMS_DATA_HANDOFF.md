# Handoff: global symptom layer — why it looks empty in Europe/US, data assumptions, and open issues for frontier review

**Date:** 19 December 2026  
**Repo:** `/home/asy/how-screwed` (`asahinyener/how-screwed`, branch `main`; shipped feature in `8cb098a`, sampling fix + this handoff in the next commit)  
**Feature:** Global **Symptoms** map layer + **How Cooked?** checklist / threshold timeline (`mode=symptoms`, dossier **Symptoms** tab, 14th sidebar tile).

---

## 0. TL;DR for the reviewer

1. **The user's complaint was partly right:** the first version of the map popups was heavily biased to the tropics (under SSP5-8.5: Africa 58, Asia 34, South America 46, Europe 1, US-box 2 (both Mexico border cells), Canada 1, Oceania 1 of 160 events). **Root cause: popup selection sorted by end-of-century severity**, which almost always picks hot tropical cells; it was **not** a problem with the underlying climate grids. Europe/US had thousands of cells crossing thresholds in the grids. **This selection bias is fixed in this handoff** (region- and year-stratified sampling; new event distribution under SSP5-8.5: Sub-Saharan Africa 31, Latin America & Caribbean 26, East Asia & Pacific 27, Middle East/North Africa/Afghanistan/Pakistan 25, South Asia 10, North America 13, Europe & Central Asia 24, Other 4; 160 events per scenario).
2. **But there is a second, real data/threshold issue that is NOT fixed and needs review:** the eight thresholds are **absolute high-danger levels**, so large temperate/high-latitude areas **never cross any of them on the median path even by 2100**, most notably the **UK, Ireland, Norway, Sweden, Finland, Iceland, Denmark, Lithuania, Latvia, Estonia and Belgium (zero crossing cells across all six physical symptoms under SSP5-8.5)**. Under SSP5-8.5 at 2100, 46% of world land cells cross at least one physical symptom (31% by 2050), but whole countries remain blank. Blank must not be read as "safe" — the place dossier still shows Very high systemic/global risk for London/Munich etc. **This is a threshold-design question** (absolute danger levels vs local-relative / tiered / return-period thresholds; and how to visualise "below threshold" vs "no data").
3. **We found three concrete pre-existing Groundswell migration-grid bugs** in `scripts/bake_groundswell.py` / `server/data/groundswell_0p5.bin` that affect migration symptoms and the migration map layer (details in §5):
   - **SSP1-2.6 slice is missing 90 of 112 countries** because proxy-optimistic accumulation is routed only into grid index 1, not index 0 (~2,850 non-missing cells vs ~29,600).
   - **Cross-border spillover:** 3.3% of Groundswell 1/8° cells (15,419 of 471,698) land in 0.5° cells of non-modelled countries (e.g. Mexico→USA 541 cells, China→Russia 572, Kazakhstan→Russia 1,049); the baked 0.5° grid therefore shows "US" / "Russia" migration hotspots that are not US/Russia data.
   - Migration "first year crossed" was non-monotonic (e.g. Western Sahara −5.2% in 2030 → +0.8% by 2050 flagged as out-migration). We changed symptom baking to require the 2050 value to satisfy the threshold and **restricted migration symptom popups/counts to Groundswell's 112 modelled origin countries**, which removed the USA/Russia spillover events from the symptom layer — **the underlying `groundswell_0p5.bin` map layer and SSP1-2.6 bug are still unfixed** and need a decision/re-bake.

---

## 1. What the feature does (so the reviewer has context)

- **Thresholds applied to every land cell on the baked 0.5° (~50 km) lattice** (88,067 land cells), using the 20-year multi-model median projected years 2025–2100 (interpolated between period anchors 2030/2050/2070/2090; baseline 1995–2014 used as a 2005 anchor; held at 2090 after 2090).

| Key | Symptom | Threshold on the median | Grid variable | Notes |
|---|---|---|---|---|
| `heat35` | Dangerous heat | ≥10 days/yr ≥35°C | `hd35` | CCKP CMIP6 multi-model median (0.5°) |
| `hi39` | Humid killer heat | ≥10 days/yr heat index ≥39°C | `hi39` | NOAA heat index ("feels-like"), CCKP median |
| `heat40` | Oven-hot days | ≥5 days/yr ≥40°C | `hd40` | CCKP median |
| `drought` | Severe drought | SPEI-12 ≤ −1.5 | `spei12` | CCKP median, negative = dry |
| `flood` | Rain-flood whiplash | heaviest 5-day rain ≥1.3× the 1995–2014 baseline **and** ≥15 mm heavier | `rx5day` (mm) | both conditions must hold |
| `extreme` | Extreme-weather load | Extreme Weather Index ≥40/100 | `extreme_0p5.bin` | baked index = 65% weighted blend + 35% worst component: extreme heat, wildfire-weather proxy, extreme rain, CHAZ cyclones, AMOC watch (low-likelihood, not a probability) |
| `mig_out` | Climate out-migration | 2050 net climate-driven population change ≤ −5% vs no-climate world | `groundswell_0p5.bin` | Groundswell, internal movement only, 112 low/middle-income countries, horizon 2050 |
| `mig_in` | Climate in-migration | 2050 net climate-driven population change ≥ +5% vs no-climate world | `groundswell_0p5.bin` | same |

- **First-crossing year:** first integer year in 2025–2100 (2030–2050 for migration) at which the interpolated median satisfies the threshold.
- **Counts:** full-grid counts per year (cells, cos-latitude land area in million km², cumulative mapped countries) — independent of the representative popups.
- **Map popups:** 160 representative events per scenario (20 per symptom) are plotted as dots; a dot becomes visible when the player year reaches its first-crossing year. Popups show country, lat/lon, current-year metric value, first-crossed year, threshold, description and sources.
- **UI:** map layer `mode=symptoms` (whole-world view, bottom-left checklist strip shared with dossier, timeline 2025→2100), dossier **Symptoms** tab (stacked 5-year new-area chart, checklist cards, latest/next popups, method notes). Files: `scripts/bake_symptoms.mjs`, `server/data/symptoms_events.json`, `server/symptoms.js`, `src/components/SymptomsView.tsx`, `src/lib/symptoms.ts`, `src/components/MapCanvas.tsx`, `src/components/DossierModal.tsx`, `src/lib/layers.ts`, `src/components/MethodModal.tsx`.

---

## 2. Evidence: before vs after the popup-sampling fix

### 2.1 Original sampler (commit `8cb098a`, what the user saw)

`pickEvents()` took the top-severity cells in four crossing-year bins (≤2034, 2035–2056, 2057–2078, ≥2079) with ≥900 km spacing and filled up to 5 per bin, then topped up from the global severity ranking. Severity = end-of-century metric value, so tropical cells (e.g. 300+ days ≥35°C in Africa vs 10–50 in Europe) dominated nearly every slot.

Original event distribution (from the shipped `symptoms_events.json`):

| Scenario | Total | Africa | Asia | South America | Europe (box 35–70N, −15–45E) | US box (24–50N, −125..−65E) | Canada | Oceania |
|---|---|---|---|---|---|---|---|---|
| SSP5-8.5 | 160 | 58 | 34 | 46 | **1** (Italy drought 2058) | **2** (both Mexico border cells) | 1 | 1 |
| SSP3-7.0 | 160 | 58 | 37 | 40 | 2 (Tunisia, Turkey) | 0 | 1 | 2 |
| SSP2-4.5 | 151 | — | — | — | — | — | — | — |
| SSP1-2.6 | 125 | 65 | 26 | 10 | 3 | 5 (incl. Mexico) | 0 | 5 |

The live app was showing old JSON in memory until server restart, but the committed data had this bias.

### 2.2 New sampler (applied in this handoff)

In `scripts/bake_symptoms.mjs`:
- Assign each candidate cell to its **World Bank region** from `server/data/country_axes.json` (+ overrides for non-WB entities: Western Sahara/Somaliland → MENA/SSA, Taiwan → East Asia & Pacific, Kosovo/Northern Cyprus/Åland/Guernsey → Europe & Central Asia, Falklands → LAC, Antarctica etc. → Other).
- **Region quota:** at least 1 event per affected region, then remaining slots allocated by a D'Hondt-style priority `sqrt(cells) / (seats + 1)` capped by candidate count (favours coverage without letting the largest region take everything).
- **Crossing-year bands:** inside each region, split by 4 bands — for physical symptoms 2025–2034 / 2035–2056 / 2057–2078 / 2079–2100; for migration 2030–2034 / 2035–2040 / 2041–2046 / 2047–2050 — again ≥1 per populated band and sqrt-count distribution.
- Inside each (region, band), take highest **end-of-century severity**, enforcing spacing to all chosen events with relaxation 900 → 650 → 400 → 200 → 0 km only if the band has too few far-apart cells.
- Migration candidates are restricted to the 112 Groundswell origin countries (`groundswell_manifest.json`), and crossing requires the 2050 value to satisfy the threshold (first year on that side is reported).
- Events now include a `region` field (useful for verification/UI later).
- Result: **160 events per scenario** (20 per symptom, for all four scenarios; previously 125/151/160/160):

| Scenario | Total | Sub-Saharan Africa | LatAm & Caribbean | East Asia & Pacific | Middle East/N.Africa/Afg/Pak | South Asia | North America | Europe & Central Asia | Other |
|---|---|---|---|---|---|---|---|---|---|
| SSP5-8.5 | 160 | 31 | 26 | 27 | 25 | 10 | 13 | 24 | 4 |
| SSP3-7.0 | 160 | 35 | 27 | 26 | 27 | 12 | 11 | 19 | 3 |
| SSP2-4.5 | 160 | 33 | 26 | 28 | 33 | 13 | 7 | 18 | 2 |
| SSP1-2.6 | 160 | 62 | 12 | 20 | 36 | 15 | 6 | 8 | 1 |

- Under SSP5-8.5, EU/NA events include e.g. US heat35@2025 (Texas), France heat35@2025 (French Guiana — labelled France, see §6), US heat35@2036 (Florida), Greece heat35@2059, US hi39@2036/2057, Turkey heat40@2035/2057, Italy drought@2058, US drought@2057/2079, US flood@2072, Canada flood@2083/2085, US extreme@2059/2079. Clicking/visual check at 2070 London now shows popups in Greece, Venezuela, Oman, USA, Malaysia across the globe, and 2100 shows 160 dots spread over all continents (screenshot verified; see §8).
- UI copy updated: strip footnote, dossier description, "What the checklist means", layer-info caveat and Method modal now state sampling is **balanced across affected regions and crossing years, not cell-proportional**, and that blank regions mean no 0.5° median cell crosses **absolute** thresholds — not safe.
- Also changed: fresh bubble labels now prefer one per symptom (so late flood-only years don't show 5 "Rain-flood whiplash" labels).

---

## 3. Evidence: the underlying data DOES show Europe/US affected (so the grids were not the reason for the blank map)

Exact crossing-cell counts by World Bank region at 2025 / 2050 / 2075 / 2100 under **SSP5-8.5** (physical symptoms; `flood` is the strict ≥1.3× & +15 mm rule; migration excluded from this table). Reproduce with `/tmp/opencode/symptom_region_diag.mjs` (output `/tmp/opencode/region_diag.txt`).

| Region (land cells) | Year | heat35 | hi39 | heat40 | drought | flood | extreme |
|---|---|---|---|---|---|---|---|
| Europe & Central Asia (20,418) | 2025 | 1,573 | 0 | 562 | 0 | 0 | 196 |
| | 2050 | 2,354 | 9 | 967 | 700 | 3 | 549 |
| | 2075 | 3,686 | 236 | 1,772 | 3,135 | 289 | 1,469 |
| | 2100 | 5,043 | 637 | 2,344 | 4,647 | 1,845 | 2,243 |
| North America (11,612) | 2025 | 1,734 | 16 | 248 | 0 | 0 | 325 |
| | 2050 | 2,308 | 147 | 713 | 44 | 0 | 495 |
| | 2075 | 3,010 | 887 | 1,634 | 644 | 109 | 1,267 |
| | 2100 | 3,524 | 1,269 | 2,163 | 1,564 | 783 | 1,997 |
| Sub-Saharan Africa (8,088) | 2100 | 7,442 | 5,025 | 5,057 | 3,527 | 1,334 | 6,664 |
| South Asia (1,273) | 2100 | 1,096 | 1,075 | 914 | 6 | 539 | 1,098 |
| East Asia & Pacific (9,520) | 2100 | 6,392 | 4,055 | 3,867 | 3,415 | 347 | 5,501 |
| Latin America & Caribbean (7,195) | 2100 | 5,610 | 4,360 | 3,787 | 4,452 | 49 | 4,838 |
| Middle East/N.Africa/Afg/Pak (4,600) | 2100 | 4,433 | 3,115 | 4,198 | 4,167 | 251 | 4,347 |

Country-level 2100 SSP5-8.5 crossing cells (physical symptoms only):

| Country (land cells) | heat35 | hi39 | heat40 | drought | flood | extreme |
|---|---|---|---|---|---|---|
| USA (4,574) | 2,987 | 1,266 | 2,059 | 1,271 | 547 | 1,966 |
| Canada (7,037) | 537 | 2 | 104 | 293 | 236 | 30 |
| France (288) | 203 | 32 | 36 | 224 | 0 | 53 |
| Germany (191) | 75 | 0 | 0 | 82 | 0 | 0 |
| Spain (230) | 178 | 13 | 129 | 225 | 0 | 156 |
| Italy (141) | 99 | 45 | 28 | 116 | 0 | 70 |
| Poland (171) | 92 | 0 | 0 | 42 | 0 | 0 |
| **UK (156)** | **0** | **0** | **0** | **0** | **0** | **0** |
| Sweden (328) | 0 | 0 | 0 | 0 | 0 | 0 |
| Norway (393) | 0 | 0 | 0 | 0 | 0 | 0 |
| Japan (176) | 49 | 91 | 0 | 0 | 0 | 175 |
| Australia (2,816) | 2,637 | 1,549 | 2,422 | 1,512 | 0 | 2,467 |
| China (3,774) | 2,114 | 1,021 | 969 | 1,293 | 208 | 1,354 |
| India (1,140) | 1,013 | 991 | 874 | 6 | 481 | 1,011 |
| Brazil (2,849) | 2,713 | 2,314 | 2,228 | 1,864 | 2 | 2,495 |
| Nigeria (313) | 310 | 305 | 265 | 5 | 130 | 307 |
| Egypt (364) | 363 | 300 | 352 | 364 | 0 | 364 |

**Key exceptions:** `France` here includes French Guiana cells (overseas territory merged into FRA in the 0.5° country grid), which is why a heat35 event appears at 4.75°N, 54.25°W labelled "France"; `Norway` includes Svalbard? etc.

---

## 4. The threshold / "blank map" problem (OPEN — the main data-assumption question)

### 4.1 How much of the world crosses any physical symptom (SSP5-8.5, 2100)?

- **46.0% of 88,067 land cells cross at least one of the six physical thresholds by 2100** (30.7% by 2050), excluding the two migration symptoms (which only cover 112 countries).
- **21 countries/territories have ZERO crossing cells at 2100 SSP5-8.5** (together 1.6% of world land cells, but heavily populated/high-latitude): **Norway, Sweden, Finland, UK, Iceland, Ireland, Lithuania, Latvia, Estonia, Denmark, Belgium, Falkland Islands, South Georgia, French Southern Lands, Åland, Pitcairn, Cook Islands, Samoa, St Pierre & Miquelon, Guernsey, Faroe Islands.**
- Representative city 2100 SSP5-8.5 median values (nearest 0.5° cell; `crossed any` uses the six physical symptoms):

| City | hd35 days | hi39 days | hd40 days | SPEI-12 | rx5day baseline → 2100 | EWI 2100 | Crossed by 2050? | Crossed by 2100? |
|---|---|---|---|---|---|---|---|---|
| London | 0.4 | 0.0 | 0.0 | −1.28 | 43.0 → 47.1 mm (1.10×, +4.1) | 28.1 | no | **no** |
| Sheffield | 0.1 | 0.0 | 0.0 | −1.06 | 44.9 → 51.0 (1.14×, +6.1) | 32.3 | no | **no** |
| Edinburgh | 0.0 | 0.0 | 0.0 | −0.47 | 50.9 → 56.6 (1.11×, +5.7) | 30.4 | no | **no** |
| Cardiff | 0.0 | 0.0 | 0.0 | −0.80 | 62.2 → 70.2 (1.13×, +8.0) | 27.7 | no | **no** |
| Dublin | 0.0 | 0.0 | 0.0 | −0.63 | 49.8 → 55.3 (1.11×, +5.5) | 30.9 | no | **no** |
| Oslo | 0.7 | 0.0 | 0.0 | +0.15 | 59.5 → 74.1 (1.25×, +14.7) | 31.3 | no | **no** |
| Stockholm | 0.0 | 0.0 | 0.0 | −0.45 | 42.5 → 47.8 (1.12×, +5.2) | 30.7 | no | **no** |
| Helsinki | 0.0 | 0.0 | 0.0 | −0.34 | 44.0 → 51.8 (1.18×, +7.7) | 34.4 | no | **no** |
| Berlin | 9.2 | 0.3 | 0.9 | −1.50 (borderline) | 42.0 → 44.4 (1.06×, +2.4) | 36.0 | no | **no** |
| Paris | 13.1 | 0.3 | 1.3 | −1.74 | 44.0 → 49.0 (1.11×, +5.0) | 33.3 | no | yes (heat35 & drought) |
| Toronto | 2.7 | 2.2 | 0.0 | −0.58 | 61.5 → 74.4 (1.21×, +13.0) | 26.7 | no | **no** |
| Seattle | 5.0 | 0.0 | 0.0 | −0.31 | 108.6 → 128.3 (1.18×, +19.8) | 21.1 | no | **no** |
| New York | 15.2 | 14.6 | 0.0 | +0.01 | 80.8 → 99.1 (1.23×, +18.3) | 47.0 | no | yes |
| Chicago | 39.6 | 14.3 | 2.1 | −0.94 | 71.1 → 83.0 (1.17×, +12.0) | 35.5 | no | yes (heat35/hi39) |
| Madrid | 106.1 | 0.8 | 58.7 | −2.61 | 48.3 → 45.9 (0.95×, −2.4) | 53.1 | yes | yes |
| Rome | 53.8 | 10.1 | 1.2 | −2.05 | 92.1 → 94.0 (1.02×, +1.9) | 44.2 | no | yes (heat35/hi39/drought) |
| Miami | 5.1 | 115.0 | 0.0 | −0.76 | 98.8 → 102.9 (1.04×, +4.1) | 60.4 | yes | yes (hi39, EWI) |
| Los Angeles | 62.7 | 0.1 | 3.4 | −1.05 | 93.1 → 102.0 (1.10×, +8.9) | 43.6 | yes | yes (heat35, EWI) |

These are **median** projections — the app's place reports say (for London 2070/SSP5-8.5) "OVERALL RISK: VERY HIGH — global chain risk is very high (74/100) ... worldwide heatwave deaths 16.1M/yr"; the symptom layer only encodes local absolute physical thresholds and does not include systemic risk, human toll, or local relative anomalies. A user looking at London at 2100 sees **zero UK popups** and could conclude "nothing happens here".

### 4.2 Specific threshold sensitivities to review

- **`flood` (≥1.3× baseline AND ≥15 mm heavier) is the strictest:** globally only 5,391 land cells cross by 2100 SSP5-8.5 (EU/CA 1,845; NA 783; LAC only 49; MENA 251; South Asia 539); **UK/France/Germany/Spain/Italy/Poland/Sweden/Norway have 0 flood cells** (Europe's flood cells are mostly Russia/Greenland/high-lat). 2100 SSP5-8.5 flood-rule sensitivity by region:

| Region | ratio≥1.3 | ≥1.3 & +10 mm | ≥1.3 & +15 mm (used) | ≥1.2 & +15 mm | ≥1.15 & +10 mm | ≥1.5 | ≥+15 mm any | ratio p50/p90/p99 | diff mm p50/p90/p99 |
|---|---|---|---|---|---|---|---|---|---|
| Europe & Central Asia | 4,591 | 3,586 | **1,845** | 2,663 | 6,312 | 1,177 | 2,799 | 1.19 / 1.39 / 1.70 | 7.6 / 16.5 / 26.6 |
| North America | 3,051 | 2,092 | **783** | 1,650 | 5,437 | 113 | 2,153 | 1.21 / 1.38 / 1.50 | 10.1 / 17.2 / 37.7 |
| Sub-Saharan Africa | 2,324 | 1,602 | **1,334** | 2,701 | 4,466 | 955 | 3,182 | 1.21 / 1.54 / 2.38 | 12.6 / 24.9 / 40.6 |
| South Asia | 555 | 551 | **539** | 1,028 | 1,162 | 48 | 1,235 | 1.28 / 1.41 / 1.69 | 37.7 / 76.4 / 115.9 |
| East Asia & Pacific | 977 | 539 | **347** | 2,630 | 4,556 | 18 | 4,149 | 1.19 / 1.30 / 1.44 | 12.4 / 33.1 / 61.4 |
| Latin America & Caribbean | 79 | 60 | **49** | 501 | 1,853 | 24 | 2,026 | 1.11 / 1.20 / 1.31 | 10.2 / 20.7 / 41.2 |

- **Heat thresholds are absolute °C:** London 0.4 days ≥35°C, Berlin 9.2 (just misses 10/yr), Toronto 2.7, Seattle 5.0 — versus Madrid 106 days, Cairo/India 150–300. `hi39` (heat index ≥39°C) is essentially zero in northern Europe. A 35°C day in London is an extreme local heat event (the dossier's own observed-heat reality check tracks ≥30°C/33°C), but it never registers in this layer.
- **`drought` (SPEI-12 ≤ −1.5):** Paris (−1.74) and Berlin (−1.50) cross, UK (London −1.28, Sheffield −1.06) does not by 2100 SSP5-8.5 median. SPEI is standardized to local variability, so this is not purely absolute, but the −1.5 cutoff and median path leave the UK out.
- **`extreme` (EWI ≥40/100):** London 28.1, Sheffield 32.3, Berlin 36.0, New York 47.0, Madrid 53.1 — UK/northern Europe below the High-band cutoff 40. (Need reviewer to confirm the EWI's 0–100 calibration and the 40 cutoff match the layer's intended "High" band and whether the index is comparable across regions.)
- **`mig_*`:** Groundswell models only 112 low/middle-income countries, internal movement only, horizon 2050; high-income countries (UK, Canada, most of Europe, Australia, Japan; also Russia not in manifest) have no internal-migration origin data. Reviews should decide whether that's acceptable (with clear UI copy) or whether rich countries need a different symptom/proxy (e.g. corridor ceilings / systemic risk, which already exist elsewhere in the app).

---

## 5. Groundswell migration-grid issues (OPEN, concrete bugs)

**Files:** `scripts/bake_groundswell.py`, `server/data/groundswell_0p5.bin`, `server/data/groundswell_grid.json`, `server/data/groundswell_cells.bin`, `server/data/groundswell_manifest.json`; consumed by `scripts/bake_symptoms.mjs` and `server/mapRaster.js` (Migration map layer).

1. **SSP1-2.6 sparse slice bug (confirmed in `bake_groundswell.py`):**
   - Manifest has 112 countries: 22 with schema `EM` (all African: bdi, ben, bfa, civ, cpv, gha, gin, gmb, gnb, ken, lbr, mli, …) and 90 with schema `avg` (Afghanistan, Argentina, Bangladesh, Brazil, China, India, Mexico, Kazakhstan, …).
   - For `avg` files `proxy_opt = True`; the 2021 release has no RCP2.6+SSP2 "optimistic", so the code intends the low-emissions slot to use the climate-friendly (RCP2.6+SSP4) scenario. But in accumulation: `egi = 1 if (proxy_opt and gi == 0) else gi` then `grid_net[egi] += net`. So for those 90 countries, scenario slot `gi=0` (optimistic) is added to grid index 1 (climate_friendly) and **nothing is added to grid_net[0] / grid_nc[0]**. `MIXES["ssp126"] = [(0, 1.0)]` reads only index 0 → **SSP1-2.6 0.5° grid contains only the 22 EM/African countries (~2,850 non-missing cells vs ~29,600)**. This affects both the Migration map layer under SSP1-2.6 and migration symptoms (we currently flag it as "sparse — partial lower-bound sample" in the UI, but it's a bake bug).
   - `groundswell_cells.bin` records already store per-cell `ordered_nets` with `opt_net = cf_net` for proxy countries (`net[0..2] = cf_net[0..2]` in the record), so the 0.5° grid could potentially be rebuilt from `groundswell_cells.bin` + manifest without raw zips (check `data/raw/groundswell/zips` presence; likely absent).
2. **Cross-border spillover (confirmed in `groundswell_cells.bin`):** 15,419 of 471,698 1/8° cells (3.3%) land in a 0.5° bin whose `country_grid_0p5` country is not a Groundswell origin or is unmapped. Largest: Indonesia→none 2,464, China→Russia 572, Kazakhstan→Russia 1,049, Mexico→USA 541, Somalia→Somaliland 861, Philippines→none 865, PNG→none 704, Brazil→France (French Guiana) 74, Mongolia→Russia 531. Because `bake_groundswell.py` accumulates cells without checking the 0.5° bin's country, the 0.5° map grid shows migration hotspots in Texas (from Mexican cells, e.g. −18.9% at 26.75°N, −99.25°W), Russia (from Chinese/Kazakh/Mongolian cells), etc. **Symptom layer mitigation:** `bake_symptoms.mjs` now restricts migration candidates to the 112 Groundswell origin ISO3 codes (using `country_grid_0p5`), so USA/Russia spillover events are gone from symptoms; **but `groundswell_0p5.bin` itself (Migration map layer) and `groundswell_cells.bin` point lookup are still contaminated.** Needs proper fix (filter 1/8° cells by country / rebuild grid with origin match or clean border rule) and verification.
3. **Migration crossing semantics (fixed for symptoms, worth reviewing):** the old `first year crossed` logic allowed a cell to cross −5% in 2030 and recover to +0.8% by 2050 (Western Sahara), creating an "out-migration" event with positive 2050 value and counting it forever. New bake requires the 2050 value to satisfy the threshold and sets first year to the first year on the 2050 side. (Question: should migration symptoms use 2050 snapshot only rather than first crossing? Groundswell only has 2030/2040/2050 anchors.)
4. **Counts changed after restriction:** migration cells/countries are now only for Groundswell origins — SSP5-8.5 2050: `mig_out` 6,618 cells / 17.9M km² / 80 countries (was 7,130 / 19.3 / 90); `mig_in` 4,914 / 13.3 / 75 (was 5,446 / 14.6 / 81). SSP1-2.6: `mig_out` 589 / 1.8 / 21, `mig_in` 488 / 1.5 / 13 (still sparse because of bug #1). `mig_out`/`mig_in` counts are cumulative and constant after 2050. All other symptom counts are unchanged by the picker fix.

---

## 6. Other data / label issues found (lower priority, for reviewer awareness)

- **`country_grid_0p5.bin` coverage:** 25,233 of 88,067 land cells have no direct country code (mostly Antarctica/ice/remote land); `countryForCell()` in the bake does nearest mapped country within 4 grid steps (`|dr|+|dc| ≤ 6`, ~2.5°) and labels Antarctica separately. Some events still get `country: "Unmapped land cell"` for remote islands (e.g. 7.25°N, 171.25°E; 26.75°N, 142.25°E; also 18.75°N, −110.75°E in SSP3-7.0 — likely Clipperton/Revillagigedo type cells) — cosmetically poor for a popup; better labels could be "remote Pacific island cell" or nearest EEZ/country name.
- **Overseas territories merged in country grid:** French Guiana cell (4.75°N, −54.25°E) is labelled "France"; a heat35@2025 popup says "France" in South America. France's country code in `country_grid_0p5` aggregates overseas departments; Brazil→France spillover mentioned above. Worth handling for popup labels (nearest populated place / territory label) or noting in method.
- **`Other` region:** after overrides, 1–4 events per scenario remain in `Other` (e.g. SSP5-8.5: hi39 at unmapped 7.25°N 171.25°E, Anguilla drought, Antarctica flood 2086, extreme at unmapped 26.75°N 142.25°E). These get a region seed slot; reviewer may prefer excluding Antarctica/unmapped islands from the quota or assigning them to nearest region/nearest populated place.
- **Antarctica in counts:** all land cells including Antarctica are in the denominators; flood@Antarctica 2086 appears as an event. No harm to counts, but quota design gives Antarctica/Other a slot per symptom if cells exist.
- **Fresh bubble labels:** fixed to prefer one per symptom; currently labels are "newest first crossing per symptom" (max 5, spaced >42° lat+lon). Late-century labels may still cluster on high-latitude flood events if only flood crosses late; acceptable but reviewer can suggest better selection.
- **No uncertainty bands in the symptom layer:** it uses only medians; place dossiers have p10/p90 model tails. Frontier review should decide whether symptom layer needs p90 hot-tail timing or a "median vs hot-tail" distinction to avoid understating risk (especially for blank regions).

---

## 7. Data assumptions checklist for the frontier model

**Grids / interpolation**
- `cckp_manifest.json` grid: 360×720 (0.5°, centers −89.75..89.75 / −179.75..179.75), baseline 1995–2014, periods 2020–2039→2030, 2040–2059→2050, 2060–2079→2070, 2080–2099→2090, 4 SSPs (ssp126, ssp245, ssp370, ssp585), multi-model median only in these files.
- `rawAt()` in `bake_symptoms.mjs`: y≤2030 uses baseline value at 2005 and linearly interpolates to 2030 anchor: **assumes the 1995–2014 baseline can be treated as a year-2005 value and that change is linear 2005–2030**; 2030–2090 linear between window centers; after 2090 held constant. Check against CCKP/CMIP6 conventions.
- `extreme_0p5.bin` int16 scale 0.01, missing −32768; periods 2030/2050/2070/2090; same linear interpolation; values 0–100; threshold ≥40. Check EWI construction (in `bake_extreme.mjs`/`server/extreme.js`: CHAZ SSP2-4.5 2035–2064 adjusted to each scenario, AMOC watch etc.) and whether ≥40 is the right cross-regional danger cutoff.
- `groundswell_0p5.bin`: int16 scale 0.01 (percentage points), missing −32768, values clipped ±40%, valid if `grid_cells > 0 & nc >= 25 people per 0.5° cell`; years 2030/2040/2050; scenario mixes: ssp126=optimistic, ssp245=0.5×optimistic+0.5×inclusive, ssp370=0.5×inclusive+0.5×pessimistic, ssp585=pessimistic. Note SSP1-2.6 uses index 0 (broken for proxy countries as above); ssp126 also uses the climate-friendly proxy only for non-African countries — reviewer should confirm the scenario mapping logic.

**Thresholds**
- Are 10 days ≥35°C, 10 days heat-index ≥39°C, 5 days ≥40°C, SPEI-12 ≤ −1.5, rx5day ≥1.3× & +15 mm, EWI ≥40, Groundswell ±5% the right symptom definitions? They are **absolute, single-tier danger cutoffs** derived from the app's place-threshold logic. The user's reaction ("how is Europe and US not affected at all?") suggests either (a) need local-relative / return-period / anomaly thresholds (e.g. days above local 95th/99th percentile temperature, SPEI relative to local distribution, precipitation exceedance over local baseline percentile, multi-tier watch/danger), or (b) keep absolute danger thresholds but visually distinguish "below threshold" from "no data", always show the local metric/threshold proximity (e.g. London hd35 0.4/10) and surface systemic/human-toll risk alongside, or (c) both. Reviewer should recommend which with evidence.
- Flood rule's +15 mm floor likely excludes small-baseline regions (UK/Scandinavia) even when ratio is high; test alternatives (e.g. percentile-based, return-period, +10 mm, 1.2×, or separate "heavy-rain increase" tier).
- Drought uses SPEI-12 ≤ −1.5 (standardized index); UK/Scandinavia rarely cross; is −1.5 appropriate globally?
- Heat index variable `hi39`: ≥10 days feels-like ≥39°C is ~zero in Europe and high-latitudes; is combining absolute temperature + heat-index thresholds sensible globally?
- Migration ±5% by 2050 excludes high-income countries by design; decide whether to keep that gap explicit or add another rich-country-relevant symptom (e.g. corridor ceiling indicator, food import/systemic link) — the app already shows systemic risk elsewhere.

**Event sampling & counts**
- Counts are unweighted by population; area weights cos(lat); countries = distinct mapped countries where at least one cell crosses, by first-crossing year; Antarctica included; no population weighting; no p90 uncertainty.
- Popup quotas: sqrt-count D'Hondt + ≥1 per affected World Bank region and ≥1 per populated crossing-year band; 20 per symptom; ≥900 km spacing relaxed to 0/650/400/200 km when a small region/bin lacks far-apart cells. Is sqrt weighting the right fairness criterion? Should quotas be proportional to area/people or equalized by region? Should `Other` (Antarctica/unmapped islands) get a seat? Should rich countries with no crossings still get a "watch" marker?
- Migration events: restricted to 112 Groundswell origins; first year from 2050-side path; is event sampling in 4 bands 2030–2034/2035–2040/2041–2046/2047–2050 appropriate?

---

## 8. Current state & how to reproduce

- **Live app:** `http://127.0.0.1:8787` (server restarted after bake; new JSON + UI copy served). Verified at 1366×768 / 1440×1000 with Playwright+SwiftShader: 160 markers, 160 visible at 2100 (126 at 2070), fresh labels include Greece heat / Venezuela humid heat / Oman flood / US extreme at 2070, no console errors; screenshots `/tmp/opencode/sym_after_fix_2070.png`, `/tmp/opencode/sym_after_fix_2100.png`.
- **Bake:** `cd /home/asy/how-screwed && node scripts/bake_symptoms.mjs` (~10 s) → `server/data/symptoms_events.json` (431 KB). `node scripts/bake_symptoms.mjs` prints per-scenario event region distribution.
- **Diagnostics:** `/tmp/opencode/symptom_region_diag.mjs` → `/tmp/opencode/region_diag.txt`; `/tmp/opencode/symptom_blank_diag.mjs` (city/blank-country values). These are temporary scripts; the numbers are embedded in §2–§4 above.
- **Server:** `pkill -f '^node server/index.js'; (PORT=8787 setsid nohup node server/index.js > /tmp/opencode/server.log 2>&1 < /dev/null &)`.
- **Relevant files:** `scripts/bake_symptoms.mjs`, `scripts/bake_groundswell.py`, `server/data/symptoms_events.json`, `server/symptoms.js`, `src/lib/symptoms.ts`, `src/components/SymptomsView.tsx`, `src/components/MapCanvas.tsx`, `src/lib/layers.ts`, `src/components/MethodModal.tsx`, `research/SYMPTOMS.md`, `README.md`.
- **Repo state:** branch `main`; feature commit `8cb098a` (shipped initial version); **this handoff + popup-sampling rebalance + UI copy changes are in the next commit on `main`** (if not yet pushed, commit message: *"Balance symptom popups across regions; document data assumptions and Groundswell issues"*). No source data was regenerated for Groundswell; only `symptoms_events.json` was regenerated.

### Immediate questions to put to the frontier model

1. **Thresholds:** Given the goal ("every type of damage pops up around the globe as it crosses a threshold" + "How Cooked? checklist of symptoms"), are these absolute thresholds fit for purpose, or should the layer use local-relative/return-period/multi-tier thresholds? How should blank high-latitude regions be represented so "no median 0.5° cell crosses an absolute danger cutoff" is not misread as "safe"?
2. **Flood/drought/heat-index rules:** Validate the 1.3× & +15 mm flood rule (and options), SPEI-12 −1.5, hi39 ≥10 days, EWI ≥40; are they defensible and comparable across regions? What concrete rule would light up temperate regions with a real signal rather than a lowered bar?
3. **Interpolation baseline assumption:** Is treating the 1995–2014 baseline as a 2005 anchor and linearly ramping to 2030 defensible for first-crossing years? Any issue with holding 2090 constant to 2100?
4. **Groundswell SSE1-2.6/proxy and spillover bugs:** Confirm the bugs in §5, specify the exact fix/re-bake path (or rebuild from `groundswell_cells.bin`), and decide how rich countries should be treated on the migration symptoms / Migration map layer.
5. **Migration semantics:** Is the 2050-side first-crossing rule right, or should migration use the 2050 snapshot only? Should Groundswell cells outside the 112 origins be dropped from point lookups/map, and how should border/territory cells (France/French Guiana, Mexico→US border pixels, Kazakhstan/Russia) be handled?
6. **Sampling & uncertainty:** Is the sqrt-quota region/bin popup sampling + 900→0 km spacing defensible for a representative map layer? Should the layer include p90/hot-tail timing or uncertainty marks so medians don't understate risk? Should `Other`/Antarctica/unmapped islands receive popup slots?
7. **Rich-country gap:** UK/Canada/most of Europe/Australia/Japan have no Groundswell internal-migration origin and (under absolute physical thresholds) some have zero physical symptom crossings; what should the global symptom radar show for these places so it does not equate "no crossing" with "no danger"?

---

## 9. Verification / receipts for the changes in this handoff

- `node scripts/bake_symptoms.mjs`: ssp126/ssp245/ssp370/ssp585 → 160 events each; region distribution as in §2.2; migration events only in Groundswell origin countries (e.g. SSP5-8.5 out-migration countries: Chile, Tanzania, Libya, China, Kazakhstan, Peru, Bolivia, Turkmenistan, Egypt, Thailand, Mali, Liberia, Bangladesh, East Timor, Uganda, Argentina; no USA/Russia); all migration events have 2050-side severity ≥5 (ssp585 40 events; wrong-sign "Western Sahara"-type events gone).
- `npx tsc --noEmit` clean; `npm run build` succeeds.
- Playwright checks after restart:
  - 1366×768 London 2070 SSP5-8.5 symptoms: `8 of 8 active · 126 map popups`, 126 visible markers, strip labels no truncation, panel `top 535 / bottom 674` vs player `682–753`, controls right no overlap, no console/page errors; labels include Greece heat35@2059, Venezuela hi39@2058, Oman flood@2062, USA extreme@2059, Malaysia extreme@2061. Screenshot shows dots across Europe, Africa, the Americas, Asia and the Middle East (not only tropics).
  - 1440×1000 Munich 2100 SSP5-8.5: `8 of 8 active · 160 map popups`, 160 visible markers; dossier tab still fits (`1044 == 1044`), 8 cards, zero truncation.
  - `GET /api/symptoms?scenario=ssp585` returns 160 events, regions `{Sub-Saharan Africa:31, Latin America & Caribbean:26, East Asia & Pacific:27, Middle East, North Africa, Afghanistan & Pakistan:25, South Asia:10, North America:13, Europe & Central Asia:24, Other:4}`.
- **Not yet re-verified after this handoff's UI copy changes:** full multi-viewport/FlatMap/12-place sweep from the original feature (the previous sweep passed on commit `8cb098a`; copy changes only add notes, no layout logic changes; strip foot is longer but measured 535–674 at 1366×768, still clear of the player at 682).
- Full original receipts (pre-fix) remain in `research/SYMPTOMS.md` §6; note its counts for SSP1-2.6/flood/migration and event totals are superseded by this handoff (160 events per scenario, migration counts reduced after origin restriction).
