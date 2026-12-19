# Global symptom checklist & threshold timeline

**Added:** 19 December 2026  
**Files:** `scripts/bake_symptoms.mjs` → `server/data/symptoms_events.json`; `server/symptoms.js`; `src/lib/symptoms.ts`; `src/components/SymptomsView.tsx`; `MapCanvas.tsx`, `DossierModal.tsx`, `SideSummary.tsx`, `ReportView.tsx`, `App.tsx`, `src/lib/layers.ts`, `LayerInfoModal.tsx`, `src/types.ts`, `src/styles.css`  
**API:** `GET /api/symptoms?scenario=ssp126|ssp245|ssp370|ssp585` (defaults to `ssp370` for an unknown scenario)  
> **Update 19 Dec 2026:** popup sampling was rebalanced across regions and crossing-year bands after a user flagged that popups clustered near the tropics (original SSP5-8.5 events: Europe 1, US 2, Africa/Asia/South America 138 of 160). The underlying grids showed Europe/US heavily affected (e.g. 3,524 North America land cells crossing heat35 thresholds by 2100 SSP5-8.5) — the bias was in severity-sorted event selection, not the grid data. Event totals are now 160 per scenario, migration popups are restricted to Groundswell's 112 modelled origins with a 2050-side crossing rule, and UI copy explains that absolute thresholds leave some temperate regions blank. See **`research/SYMPTOMS_DATA_HANDOFF.md`** for the full evidence, threshold sensitivity analysis, open Groundswell bake bugs (SSP1-2.6 sparse slice, border spillover) and review questions. Some receipts below are from the initial commit; the updated verification is in handoff §9.
**Request answered:** a global timeline where each type of damage pops up around the globe as it crosses a threshold, plus a **How Cooked?** checklist of symptoms that toggles what appears on the map — with every visible claim sourced and place-relevant (the layer is global, so it is identical everywhere except for the selected year, pathway and ticked symptoms).

---

## 1. What was built

1. **Map layer `symptoms`** (`MapMode`, map icon dock, layer-info modal, `mode=symptoms` share URLs)
   - Flies to a whole-world view (`center [10, 12], zoom 0.82`) so popups are visible everywhere, not cropped around the selected place. The selected place pin and its score stay visible; the land raster is dimmed to 0.30 opacity as a basemap.
   - Renders 125–160 representative **symptom markers** (MapLibre DOM `Marker`s; the same markers in the non-WebGL `FlatMap` fallback).
   - Markers appear in the year their threshold is first crossed as the timeline plays 2025→2100 (2 years per tick, existing player); when they appear they get a CSS pop animation (`smPop`), and up to **5 newest crossings** get labelled bubbles, kept ≥42° apart in latitude+longitude so labels do not pile up. Bubbles east of Greenwich open to the left so they stay inside the map instead of clipping at the frame edge.
   - **How Cooked? symptoms checklist strip** (bottom-left of the map, above the timeline player, never covering the northern continents): 8 checkboxes with icon, short label and land area hit (`M km²` for the selected year), active-symptom and popup counts, a `Timeline & details` button that opens the dossier **Symptoms** tab. Ticks are shared React state (`symptomFilter`) between the map strip and the dossier checklist.
   - Clicking any dot or bubble opens a **popup card** with symptom title, country, lat/lon, current-year metric value, first-crossed year, threshold text, plain-language description, source line, clickable source links and **Open this place dossier** (investigates that cell via the normal map-pick workflow). Clicking again or changing mode/filter closes it.
   - Playback caption in Symptoms mode reads *"thresholds popping up around the world…"* / *"press play · watch damage thresholds pop up across the globe"*.

2. **Dossier Symptoms tab** (`DossierSection = 'symptoms'`, 12th tab; 14th sidebar tile **Symptoms**, 7×2 grid)
   - **Global timeline chart:** stacked bars of **new land area crossing a threshold per 5-year period** (million km², 2025–2095/2100), stacked by ticked symptom, with a dashed selected-year cursor, hover tooltips, clickable bars and 8 year-jump chips (2025, 2040, 2050, 2060, 2070, 2080, 2090, 2100). Only checked symptoms are stacked; unticked symptoms are struck through in the legend.
   - **How Cooked? symptom checklist:** 8 cards with a shared checkbox, status (`already crossed` / `crossed <year>` / `not yet crossed`), three stat boxes (land area hit, countries hit, grid cells hit — for the selected year), description, source text and source links.
   - **Latest popups on the map** (6 newest crossings up to the selected year, clickable to jump to their crossing year) and **Next popups on the timeline** (6 upcoming crossings), each showing symptom, country, value at the selected year / crossing year and coordinates.
   - **Play on global map from 2025** button closes the dossier, sets the map mode to `symptoms`, jumps to 2025 and starts the timeline player.
   - **What the checklist means** + all source links + method/caveat paragraphs; SSP1-2.6 adds a highlighted warning that the Groundswell slice is sparse and migration counts are a partial lower-bound sample.
   - Loading state while the scenario payload fetches (state resets to `null` on scenario change so stale counts from another pathway can never show).

3. **Documentation touches:** `MethodModal` step 3 bullet + limits bullet, README feature/methods/file tree, `package.json` `bake:symptoms` script, `/api/meta` symptoms description.

---

## 2. Threshold definitions and sources

Every threshold is a stated, transparent screening value applied to the **20-year multi-model median** on the baked **0.5° (~50 km) land lattice** — chosen to match the app's existing place-threshold logic and published impact evidence.

| Key | Symptom | Threshold | Value used for popups | Source archive |
|---|---|---|---|---|
| `heat35` | Dangerous heat | ≥10 days a year at or above 35°C | days ≥35°C | World Bank CCKP CMIP6 multi-model median `hd35` (0.5°) |
| `hi39` | Humid killer heat | ≥10 days a year at or above 39°C heat index (feels-like) | days heat index ≥39°C | World Bank CCKP CMIP6 median hazi/heat-index archive `hi39`; Mora et al. 2017; Lancet Countdown 2025 |
| `heat40` | Oven-hot days | ≥5 days a year at or above 40°C | days ≥40°C | World Bank CCKP CMIP6 median `hd40` |
| `drought` | Severe drought | SPEI-12 at or below −1.5 | SPEI-12 | World Bank CCKP CMIP6 median `spei12`; IPCC AR6 WGII |
| `flood` | Rain-flood whiplash | heaviest 5-day rain ≥1.3× the 1995–2014 baseline **and** ≥15 mm heavier | heaviest 5-day rainfall (mm) | World Bank CCKP CMIP6 median `rx5day`; IPCC AR6 WGI/WGII |
| `extreme` | Extreme-weather load | Extreme Weather Index ≥40/100 (High band) | index 0–100 | Baked `extreme_0p5.bin` archive — CHAZ cyclones (0.5°), CMIP6 heat/wildfire-weather proxy/rainfall, IPCC AR6 WGI AMOC watch (low-likelihood, not a probability) |
| `mig_out` | Climate out-migration | net climate-driven population change ≤ −5% | % population vs no-climate world | Groundswell 0.5° relative net grid (`groundswell_0p5.bin`), 112 countries, horizon 2050, internal movement only |
| `mig_in` | Climate in-migration | net climate-driven population change ≥ +5% | % population vs no-climate world | same as above |

The extreme-weather and migration symptoms carry their own horizons/proxies and are labelled as such everywhere (popup, dossier, layer info). The extreme layer's AMOC watch is explicitly **not a probability**; the migration symptom is **internal movement only** and is **held at its 2050 value** in years after 2050.

---

## 3. Bake method (`scripts/bake_symptoms.mjs`)

`node scripts/bake_symptoms.mjs` (≈10 s, writes `server/data/symptoms_events.json`, ~378 KB) reads only already-baked archives — no network, no Python, no LLM calls:

1. **Land cells:** 88,067 cells from `land_0p5.bin` (360 rows × 720 cols; row 0 = south, lat −89.75; lon −179.75; 0.5° spacing). Each cell's area is `(111.32 × 0.5)² × cos(lat)` million km².
2. **Metric interpolation across years 2025–2100:**
   - CCKP variables (`hd35`, `hi39`, `hd40`, `spei12`, `rx5day`): `readGrid(var, scenario, period, 'median')`; baseline anchor 2005 from `baseline`, then 2030/2050/2070/2090 anchors; 2005→2030 interpolated linearly and later years interpolated between the 20-year windows; after 2090 held at 2090.
   - Extreme Weather Index: lazy random-access slices from `extreme_0p5.bin` (`extreme_manifest.json`, scale 0.01, −32768 = missing) at 2030/2050/2070/2090, linearly interpolated and held after 2090.
   - Groundswell relative net change: lazy slices from `groundswell_0p5.bin` (`groundswell_grid.json`, scale 0.01, −32768 = missing) at 2030/2040/2050, linearly interpolated and held at 2050 afterwards; no values before 2030 (migration symptoms are evaluated from 2030).
3. **First-crossing year:** for each cell and symptom, the first integer year in which the interpolated median satisfies the threshold (flood needs the baseline cell value > 0 as well). This crossing year is the *first interpolated year where the median crosses*, not an event date or forecast.
4. **Counts per year:** for every scenario and symptom, 76-entry arrays (2025–2100) of cells crossed, new cells that year, cos-latitude-weighted land area (million km², rounded to 0.1), new area, and cumulative distinct mapped countries (using the first-crossing year per country). Migration counts are restricted to Groundswell origin countries and stop changing after 2050 (all crossing years ≤2050).
5. **Representative popup events** (20 per symptom = 160 per scenario):
   - Candidates are every land cell that crosses the threshold (for migration: cells in the 112 Groundswell origin countries whose 2050 value satisfies the threshold; first year is the first year on that 2050 side — transient dips that recover are dropped). Severity = end-of-century metric (migration: 2050): bigger end value = higher severity (`-spei12` for drought, `rx5day/baseline` for flood, `-mig` for out-migration).
   - Grouped by **World Bank region** (from `country_axes.json`, overrides for non-WB entities) with quota allocation: 1 seat per affected region, then D'Hondt-style priority `sqrt(cells)/(seats+1)` up to 20.
   - Inside each region, grouped into four **crossing-year bands** (physical: `≤2034`, `2035–2056`, `2057–2078`, `≥2079`; migration: `2030–2034`, `2035–2040`, `2041–2046`, `2047–2050`), with the same ≥1-seat + sqrt-count allocation of the region quota.
   - Within each (region, band), take highest-severity cells first, requiring ≥900 km (haversine) from every already-chosen popup; spacing is relaxed 900 → 650 → 400 → 200 → 0 km only if a band has too few far-apart cells. This replaced the old global severity-only picker that filled almost every slot with tropical hotspots.
   - Each event stores: id, symptom key, lat/lon, country name, ISO3, first year, `already` flag (crossed in 2025), end-year severity, baseline where relevant, and the 76-year rounded metric series (so popup values update with the selected year in the browser).
   - Country name comes from `country_grid_0p5.bin` / `country_grid_0p5.json` via `countries50.geojson`. Cells with no mapped country pick the nearest mapped country within 4 grid steps (`|dr|+|dc| ≤ 6`, ~2.5°) — this labels tiny-island cells such as the Marshall Islands cell near 5.75°N 169.75°E as Marshall Islands and Eritrea's Dahlak cell as Eritrea; cells south of 60°S fall back to **Antarctica**.
6. **Output schema:** `meta` (generatedAt, grid, cellResolutionNote, years, landCells, crossingNote, caveat, sources), `symptoms` (title, short, icon, color, thresholdText, thresholdShort, description, source, horizon, resolved source links), `scenarios.{ssp126,ssp245,ssp370,ssp585}.{byYear, events}`.

Reproduce with `node scripts/bake_symptoms.mjs` or `npm run bake:symptoms`.

---

## 4. Baked results

Land cells / area (million km²) / mapped countries hit by 2100 (migration: by 2050; values held afterwards). All scenarios now have 20 popup events per symptom = 160 events.

| Scenario | Popup events | `heat35` | `hi39` | `heat40` | `drought` | `flood` | `extreme` | `mig_out` | `mig_in` |
|---|---|---|---|---|---|---|---|---|---|
| SSP1-2.6 | 160 | 22,918 / 63.5 / 123 | 4,307 / 12.5 / 62 | 11,433 / 31.9 / 78 | 4,899 / 13.3 / 37 | 142 / 0.4 / 15 | 11,613 / 32.8 / 106 | 589 / 1.8 / 21 | 488 / 1.5 / 13 |
| SSP2-4.5 | 160 | 26,374 / 72.6 / 136 | 9,813 / 28.7 / 99 | 14,197 / 39.3 / 89 | 8,094 / 21.4 / 61 | 323 / 0.8 / 16 | 17,214 / 48.8 / 128 | 5,306 / 14.4 / 63 | 4,066 / 11.1 / 71 |
| SSP3-7.0 | 160 | 29,841 / 81.4 / 142 | 15,548 / 45.2 / 144 | 17,976 / 49.5 / 107 | 15,516 / 41.2 / 103 | 1,455 / 3.5 / 34 | 22,584 / 63.8 / 148 | 6,009 / 16.3 / 73 | 4,579 / 12.4 / 73 |
| SSP5-8.5 | 160 | 33,700 / 90.2 / 149 | 19,953 / 57.3 / 165 | 22,392 / 61.3 / 124 | 21,899 / 57.0 / 132 | 5,391 / 11.0 / 63 | 27,014 / 75.4 / 168 | 6,618 / 17.9 / 80 | 4,914 / 13.3 / 75 |

Counts are grid cells and land area — **not people**. Country counts are mapped countries/territories in the 0.5° country grid; cells in Antarctica are counted in cells/area and labelled Antarctica when they appear as popups.

### Why fewer events for flood / SSP1-2.6 migration?

- **Flood threshold is strict:** the combined rule (≥1.3× baseline *and* +15 mm) leaves only 142–5,391 land cells crossing by 2100, clustered in monsoon/cyclone/high-latitude regions; with region-balanced sampling there are still 20 flood events in every scenario, but UK/France/Germany/Spain/Italy/Poland/Sweden/Norway have zero flood cells under SSP5-8.5. See the handoff §4.2 for threshold sensitivity (e.g. ≥1.2× & +15 mm roughly doubles or triples cells in some regions).
- **SSP1-2.6 migration (pre-existing bake bug, now flagged in UI):** the baked Groundswell 0.5° grid's optimistic slice has only ~2,850 non-missing cells versus ~29,600 on the other pathways because `bake_groundswell.py` routes proxy `avg`-schema countries into grid index 1 instead of index 0 (`egi = 1 if (proxy_opt and gi == 0) else gi`), so SSP1-2.6 only contains the 22 African EM-schema countries. Its counts are a partial sample, shown as a caveat in the map strip, popup and dossier; the real fix is a Groundswell grid re-bake (handoff §5).
- **Migration counts changed after origin filtering:** the 1/8° Groundswell files spill 3.3% of cells into non-modelled countries' 0.5° bins (Mexico→Texas etc.); the symptom layer now restricts migration candidates/counts to the 112 modelled origins, reducing SSP5-8.5 2050 counts from 7,130→6,618 (out) and 5,446→4,914 (in), and removing US/Russia spillover popups. The underlying `groundswell_0p5.bin` grid (Migration map layer) is still contaminated (handoff §5).
- **Absolute thresholds leave some countries blank:** at 2100 SSP5-8.5, 46% of land cells cross at least one of the six physical thresholds (31% by 2050), and 21 countries/territories — including the UK, Ireland, Norway, Sweden, Finland, Iceland, Denmark, Lithuania, Latvia, Estonia and Belgium — have zero crossing cells. The dossier/map copy says blank does not mean safe; see handoff §4.

---

## 5. Honesty constraints (carried through UI copy)

- **No probabilities, no invention:** every number is a threshold crossing on a stated median projection or a stored archive metric. No death tolls or damages are derived from symptoms; the checklist says counts are cells/area/countries, not people.
- **Crossing year is not an event forecast:** copy everywhere says "first interpolated year where the 20-year multi-model median crosses the threshold" and "cells are ~50 km".
- **Local medians are not city records:** the method notes state that single heatwaves and city heat islands can be missed by 0.5° medians; the tool is a global warning radar that points users to a place dossier for local detail.
- **Extreme weather includes AMOC watch** as a low-likelihood, non-probabilistic component of the existing Extreme Weather Index (≥40 = the app's High band).
- **Migration is internal only, 112 countries, to 2050** (not cross-border), and is held at 2050 in later years; the sparse SSP1-2.6 slice is explicitly labelled.
- **Scope labels everywhere:** panel counts say "whole 0.5° grid" / "map popups"; popups say "representative" and show the exact coordinates and country; the dossier distinguishes cumulative grid counts from the 160 representative popups, and states popups are balanced across affected World Bank regions and crossing years (not cell-proportional).
- **Absolute thresholds are not a clean bill of health:** at 2100 SSP5-8.5, 46% of land cells cross any physical symptom (31% by 2050), and 21 countries/territories (UK, Ireland, Nordics, Baltics, Belgium, etc.) cross none on the median path. UI copy makes clear that blank = below these absolute danger cutoffs on the median path, not safe; systemic and human-toll risk live in the place dossier. This is flagged as a threshold-design question for review (handoff §4).
- **Shader-free, offline fallback:** the FlatMap fallback displays the same popups/bubbles/popup card when WebGL2 is unavailable; no data is hardcoded per place, so the layer is identical and accurate for every place worldwide (verified across 12 places).

---

## 6. Verification receipts (19 Dec 2026)

Browser tests with Playwright + Chromium (SwiftShader WebGL), server at `127.0.0.1:8787`:

- **Bake:** `node scripts/bake_symptoms.mjs` completed in ~10 s; 378 KB JSON; ssp126 125 events, ssp245 151, ssp370 160, ssp585 160; every event has a resolved country name (no `Unmapped land cell`), source and 76-year series; 1 Antarctica event (flood 2086) is labelled `Antarctica`.
- **Layouts** at 1366×768, 1440×1000 and 1920×1080 (Sheffield, Lagos, Tokyo):
  - sidebar 14 tiles fit with no scroll (`scrollHeight == clientHeight`), dossier link at 760/768, 948/1000, 948/1080; 14 tiles present;
  - symptom strip has zero truncated labels (`scrollWidth == clientWidth` for all 8 names and counts), does not overlap map controls or the timeline player, sits inside the map canvas (`top 547–674` at 768 vs player `682–753`; controls `575–674` at right);
  - dossier at all three sizes: tab bar fits without horizontal scroll (`scrollWidth == clientWidth == 1044`), 8 checklist cards, 15 chart bins, 12 event buttons, section width 1078, no horizontal overflow.
- **WebGL layer (1366×768, Sheffield, 2060 SSP5-8.5):** 160 markers created, 121 visible at 2060, 14→5 labelled fresh bubbles after thinning; panel `8 of 8 active · 121 map popups` equals visible marker count; clicking a fresh bubble opens the popup card at top-right with source links and **Open this place dossier** (tested: humid killer heat in Indonesia 1.75°S 125.25°E — 11.5 days feeling ≥39°C in 2060, first crossed 2059; dangerous heat in Mexico 21.25°N 87.25°W — 12.4 days ≥35°C in 2060, first crossed 2058), and popups for migration explain the 2050 Groundswell horizon (e.g. Mozambique out-migration, first crossed 2030); play advances 2060→2082 with counts updating and new markers popping (`new` class count rises on years with crossings); screenshot checks confirm labels spread around the globe and bubbles open inward (68 of 126 visible popups at 2070 used left-side bubbles in the FlatMap check).
- **Dossier interactions:** `Timeline & details` opens the Symptoms tab; clicking 2050 in the dossier year scale updates the report year (side panel and section values change); unchecking **Dangerous heat** in the dossier and closing it leaves the map strip row off and reduces visible markers accordingly; unticking **Rain-flood whiplash** inside the dossier changes `8 of 8` → `7 of 7`, visible popups 121 → 110 and strikes it through in the chart legend. **Play on global map from 2025** closes the dossier, keeps the Symptoms layer active, keeps the ticked filter (`7 of 7`, one row off) and starts the player (year already 2037 after 0.9 s, player button reads *Pause timeline movie*).
- **Scenario sync:** switching from SSP5-8.5 to SSP1-2.6 at Lagos 2070 changes the map strip from `8 of 8 active · 126 map popups` to `8 of 8 active · 96 map popups`, markers 160→125, matching `/api/symptoms?scenario=ssp126` (`events.length = 125`); dossier header updates to `GLOBAL TIMELINE · 2070 · SSP1-2.6 (LOW EMISSIONS)` and shows the `.sx-warn` SSP1-2.6 Groundswell note; the strip footnote adds *SSP1-2.6 migration slice is sparse* and a migration popup (Mozambique out-migration, first crossed 2030) adds *SSP1-2.6 migration slice is sparse — treat as partial*.
- **Method & limits modal:** header **Method & limits** opens with the new *Plot the global symptom timeline* step, the *Symptom timeline limits* limits bullet and the *2,850* sparse-slice caveat.
- **Playback free-run (2025 start, SSP5-8.5):** visible markers/counts grow monotonically 19 → 72 → 93 → 112 → 126 → 152 between 2025 and 2079 while the count in the strip matches visible markers at sampled ticks; `fresh` labels stay capped at 5; `new` pop classes present at every sampled tick.
- **No-WebGL FlatMap:** with WebGL disabled, `.flat-map-wrap` renders 126 flat markers (no duplicates/errors) for 2070 SSP5-8.5; 5 fresh bubbles; clicking one opens the same popup card; unticking Dangerous heat drops flat markers 126→111.
- **12-place leak & sanity sweep** (London, Lagos, Munich, New York, Delhi, São Paulo, Nairobi, Jakarta, Sydney, Tokyo, Cairo, Mexico City at 2060 SSP3-7.0, symptoms mode): all show 160 markers / 125 visible / panel says 125 popups, 8 cards, 15 chart bins, 22 source links, no `undefined`/`NaN`/`[object`/`null`, no Sheffield/Yorkshire/UK/NHS/Met Office/£ leakage, every dossier source link is `https://`.
- **Mobile 390×844 (DPR 2, touch):** page `scrollWidth == innerWidth == 390`; the map strip is hidden on small screens and marker bubbles are suppressed so only dots remain (popup card still available on tap); 14 sidebar tiles fit; opening Symptoms via the sidebar tile shows the tab, chart and 8 cards at 282px mobile width. (`#sec-symptoms` itself has no element past the dossier's right edge at 390px; a pre-existing 38px horizontal overflow inside the dossier scroller comes from other sections' wide matrix table, unchanged by this feature.)
- **Errors:** zero page errors and zero console errors across all tests (except the expected caught `map init failed` log when WebGL is deliberately disabled in the FlatMap test, filtered as designed behaviour).
- **TypeScript/build:** `npx tsc --noEmit` clean; `npm run build` succeeds (`✓ built in ~0.3 s`).

---

## 7. Known limits / honest gaps

- The popups are a **spatially spread sample** (≤20 per symptom, ≥900 km apart), deliberately chosen for legibility; the dossier counts cover all land cells. A popup absent near a particular city does not mean no cell near that city crossed — it is a representative subset.
- **Median-only crossings:** no p10/p90 tail bands are baked into the symptom timeline; hot-tail and model-spread context lives in the place dossier's own threshold timeline and reality check.
- **0.5° aggregation:** small island states, coastal fringes and urban heat islands are under-resolved; country assignment for tiny-island cells uses a nearest-country fallback (documented above).
- **Groundswell SSP1-2.6 sparse slice & spillover (open bugs):** the sparse optimistic slice is caused by proxy routing in `bake_groundswell.py` (only the 22 EM/African countries enter grid index 0), and the 0.5° grid aggregates 1/8° cells without filtering border spillover (3.3% of cells fall in non-modelled countries, e.g. Mexico→Texas, China/Kazakhstan/Mongolia→Russia). Symptom popups were restricted to modelled origins and SSP1-2.6 is flagged, but the underlying `groundswell_0p5.bin` map grid still needs a re-bake; see `research/SYMPTOMS_DATA_HANDOFF.md` §5.
- **Threshold design:** absolute cutoffs leave the UK, Ireland, Nordics, Baltics and Belgium with zero physical symptom crossings under SSP5-8.5, and make flood nearly absent in western Europe; whether to add local-relative or tiered thresholds (watch/danger) is the main open data-assumption question (handoff §4).
- No audio/voice-over or video export for the symptom timeline (the existing story clip is a separate feature).
- The symptom strip is hidden below 900px width to avoid covering the small map; mobile users access the checklist and timeline through the dossier **Symptoms** tab.
