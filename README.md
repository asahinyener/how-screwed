# HOW COOKED?

**A place-based climate reality check, with receipts.**  
Pick a place and a year. The app runs a nine-step research workflow for that point and turns public climate projections, recent observed heat, water-risk data, Groundswell climate-migration projections, a cross-border corridor proxy, extreme-weather indicators and published systemic/health evidence into: a 0–100 **direct local physical hazard** index (local only), a separate **global & systemic chain-risk** screening band (food imports, breadbasket stress, trade and ports, tipping points, conflict/fragility, ecosystems), a **human lives impacted** evidence lens (global heatwave-mortality projections, observed burden, exposures and a UK/Sheffield heat-health view), a **country × axis impact matrix** researched by ten axis agents (World Bank country indicators + local projections + published evidence), and a full-picture **How Cooked?** verdict built with a **worst-dimension rule** (never an average), plus a second Extreme Weather Index, threshold-crossing dates with hot-tail model timing, a chaptered 2025–2100 **place progression story**, a **global symptom checklist & threshold timeline** (eight damage thresholds popping up around the world as a timeline plays), hazard-by-hazard mechanisms, an observed-vs-projected reality check, a who-moves-in/who-leaves migration read-out, receipts and actions. The left panel is a compact no-scroll dashboard of clickable tiles; details open in a full-screen dossier with tabs, layer icons open layer-info modals, and the map layers play as a 2025–2100 timeline movie. Share buttons copy a link that opens the place, the selected-year snapshot and the full progression story. Global projection grids are baked from public CMIP6 archives; observed heat and some local data are fetched live and cached.

> Built in December 2026. Fact-checked and extended with systemic chain risk and human-toll layers after four independent research briefs and a council synthesis (`research/COUNCIL_REVIEW.md`). Live public data fetched at runtime, with cached research bundles; global projection grids baked from public CMIP6 archives.

---

## 1. What it does

- **Global interactive risk map + timeline movie** — a dark MapLibre (WebGL2) map of **direct local physical hazard (land only)** for any year 2025–2100 and any of four emissions pathways, with switchable layers: Local hazard (land heat/dry/rain only), Heat, Drying, Rain flood, **Extreme** (the Extreme Weather Index raster), **Migration** (a diverging blue↔pink Groundswell map of projected climate-driven population loss/gain in 112 countries, 2030–2050), **Symptoms** (global damage-threshold popups with a shared checklist strip and 2025–2100 timeline) and **Into rich countries** (the same whole-world raster map format as Migration, filling World Bank high-income destinations by their corridor-weighted inbound ceiling as a share of 2024 population — built from Groundswell origin projections × UN DESA 2024 diaspora shares, explicitly an upper-bound ceiling, not a forecast; 2030–2050; the map resets to a whole-world view when the layer is selected). A **Timeline Movie** player on the map (and a play button beside the year slider) animates the selected layer year-by-year with a scrubber — 2025→2100 for index layers (2 years per tick) or 2030→2050 for Migration and Into rich countries — and **updates the entire report UI live** as it runs: full-picture band, local hazard, systemic and human-toll readouts, scenario comparison, hazard cards, Extreme Weather Index, progression highlight, migration and actions refresh between map ticks. Cached pillars make these updates fast; the research workflow itself still streams live on first lookup. If WebGL2 is unavailable (some in-app browsers), the app automatically switches to a static equirectangular world map with the same risk rasters, clickable pins, click-to-investigate and the same timeline player — no blank map.
- **Random place roulette** — on first load the app automatically spins one of ~2,000 cities across six continents, then runs the full workflow. The **Spin a place** button does it again; map clicks let you investigate any land point; search uses Open-Meteo geocoding.
- **Place progression story — “How this place fares over time”** — right after the verdict, every place gets a chronological chapter list for the selected pathway (2025–2100): a starting point, curated physical-threshold chapters (days >30/35/40°C, humid-heat days, water stress 40%/80%, SPEI-12 −1/−1.5, dry spells, heavier 5-day rain), hazard-level transitions (fallback), **Extreme Weather Index** level transitions with active components/AMOC watch, and a **2050 migration horizon** (Groundswell internal projection + UN DESA corridor ceiling). Each chapter carries its concrete metric, driver text, p90/p10 tail timing where available, and an **Inspect year** button that jumps the report and map to that moment. Chapters after the selected year are dimmed; “NOW” chapters are already true in 2025. A summary paragraph strings the main arc together. Example (Munich, SSP5-8.5): starts 9/100 → extreme weather on the radar now → 2050 migration horizon → 2062 heat becomes a regular problem (>30°C days pass 30/yr) → 2070 drying starts to bite (SPEI-12 −1) → 2075 hot-tail >30°C days pass 60 → 2077 heat becomes dangerous (>35°C days pass 10) → 2084 severe drought → 2087 extreme heat arrives (>40°C day) and hot-tail >35°C days pass 30.
- **Shareable story clip — animated map movie with zooms and captions** — a 6-scene, ~34-second clip opens from the map player's Clip button, the progression's “Watch the clip”, the story modal or a shared `clip=1` link. It renders to a 1280×720 canvas (works with or without WebGL) and glides through: (1) intro zoom from a whole-world view to the selected place; (2) local place-progression scene zoomed to the place, animating 2025→2100 land stress with the current progression chapter/score; (3) extreme weather scene animating the Extreme Weather Index 2025→2100 with AMOC-watch context; (4) Groundswell internal-migration scene (2030→2050) zoomed to the place or a global view; (5) **Into rich countries** scene animating the whole-world inbound raster map 2030→2050 — the same map format as the Migration layer — with the honest ceiling caveat and top ceilings/selected-country caption; (6) outro back at the place with the selected-year snapshot. Modal controls: play/pause, restart, scene chips to seek, share clip link (`clip=1`), and **Download clip (.webm)** which replays the clip while recording the canvas via `MediaRecorder` + `canvas.captureStream()` and saves a WebM file (no audio). Playback auto-starts after preloading 30 assets (base map, land/extreme/migration/inbound raster frames, 2050 corridor summary).
- **Global symptom checklist & timeline (`Symptoms` tile, dossier tab and map layer)** — eight damage thresholds applied to every land cell on the baked 0.5° lattice: **dangerous heat** (≥10 days ≥35°C/yr), **humid killer heat** (≥10 days with heat index ≥39°C/yr), **oven-hot days** (≥5 days ≥40°C/yr), **severe drought** (SPEI-12 ≤ −1.5), **rain-flood whiplash** (heaviest 5-day rain ≥1.3× the 1995–2014 baseline and ≥15 mm heavier), **Extreme Weather Index ≥40/100**, and **Groundswell relative net climate-driven population loss / gain ≥5% by 2050** (internal movement only). `scripts/bake_symptoms.mjs` → `server/data/symptoms_events.json` (~378 KB): 76-year (2025–2100) cumulative/new cells, land area and country counts per symptom, plus up to 20 representative popup events per symptom spaced ≥900 km apart and balanced across four crossing-year bands (160 popups under SSP5-8.5 and SSP3-7.0, 151 under SSP2-4.5, 125 under SSP1-2.6). API: `GET /api/symptoms?scenario=…`. The map layer resets to a whole-world view and shows a bottom-left **How Cooked? symptoms checklist strip** (8 shared tick boxes with per-row land area hit for the selected year, active/popup counts, and a **Timeline & details** button opening the dossier tab). Representative dots pop in as the timeline plays (CSS pop animation); up to 5 newest crossings get labelled bubbles spaced apart; clicking any dot opens a popup card with the metric, threshold, crossing year, description, source links and **Open this place dossier**; the static no-WebGL fallback renders the same dots, bubbles and popups. The dossier **Symptoms** tab holds the stacked 5-year timeline chart of new land area crossing thresholds (click a bar or year chip to jump), the **How Cooked? symptom checklist** (checkbox, already-crossed/crossing-year status, land area/countries/cells hit by the selected year, description, sources), latest popups, next popups and method/limits notes. SSP1-2.6's sparse Groundswell slice is flagged in the map strip, popup and dossier as a partial sample. Full methods and verification: `research/SYMPTOMS.md`.
- **Into rich countries map layer** — same whole-world raster PNG/flat-map pipeline as the Migration layer (`/api/map.png` and `/api/map-flat.png` with `mode=inbound`): World Bank high-income destinations (FY2024 HIC list) are filled by corridor-weighted inbound ceiling as a share of 2024 population (sequential transparent → pink → magenta → purple ramp, 0% / 5% / 20%+ legend), everything else transparent over the normal basemap; the camera resets to the whole-world view when the layer is selected and playback runs 2030→2050. Legend lists largest ceilings (e.g., SSP5-8.5 2050: United States 21.3M ≈6.2% of population, Saudi Arabia 10.2M ≈30.0%, UAE 7.5M ≈67.6%, Canada 6.5M ≈16.3%) with the full ceiling-not-forecast caveat and the Gulf/Hong Kong existing-stock explainer. `/api/crossborder-map` supplies the legend summary and clip captions; the country fills come from a baked 0.5° ISO3 country grid (`country_grid_0p5.bin`, 0.5 MB).
- **Share a place's progression** — the main Share button, the progression's “Share this progression” and the story view all copy a URL with `story=1`. Opening it restores the place, year, scenario and map mode and immediately opens the **Shared Progression** story view: place title, selected-year snapshot (full-picture band, local hazard, systemic risk, human toll + Extreme Weather Index), summary and full chapter timeline. Chapter buttons inside the story jump the underlying report/map to that year and close the modal; “Open full report” closes the story. The inline progression section also has “Open story view”; the close button strips `story=1` from the URL.
- **Year + pathway controls** — year slider 2025–2100, four scenarios: SSP1-2.6 (low), SSP2-4.5 (middle), SSP3-7.0 (high), SSP5-8.5 (very high). Numbers are interpolated between 20-year CMIP6 windows and compared across all four futures to 2100.
- **Live research trail** — Server-Sent Events stream real progress through nine lookups: locate/elevation → CMIP6 projections → observed-heat reality check → WRI Aqueduct water basin → GloFAS river record → Groundswell climate migration + UN DESA corridor proxy → sea level & coastal exposure → extreme weather & tipping points → synthesis.
- **Reality check: observed heat vs. projection** — because a 20-year model median can look oddly mild next to a summer people just lived through, every report fetches the last ~10 years of daily maximum temperature at the point from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis) and counts days ≥30/33/35/40°C, including the current year to date. A dedicated panel compares the latest observed year with the selected projection median and its 90th-percentile hot tail, charts recent years, and flags when a recent year already exceeds a 2060 median (e.g. Munich 2026 to 17 Dec: 28 days ≥30°C, 16 ≥33°C, 5 ≥35°C vs. 2060 SSP5-8.5 median 4 days ≥35°C). It explains why a median is not a ceiling: 20-year averaging, coarse grid smoothing of city heat islands, hidden model spread and the 35°C threshold cut-off. **Days above 30°C** (`hd30`) was added to the CMIP6 archive and heat cards for this reason.
- **Threshold timeline — "When this place crosses the line"** — scans the selected pathway year-by-year 2025–2100 and lists the first year each physical threshold is crossed (days >30/35/40°C, heat-index days, SPEI drought, dry-spell length, rainfall decline, heavier 5-day rain, water stress 40%/80%, sea-level 0.25–1.0 m) with the **drivers** behind each crossing ("because average temperature is +X°C and humidity pushes feels-like heat…", "because rainfall falls X% while evaporation rises…"). Thresholds already met show as NOW; crossings after the selected year are dimmed. Each crossing also shows the **hot-tail / risk-tail model year** (p90 for heat & rainfall extremes, p10 for drought) and adds p90-only crossings (e.g. "Hot-tail only: days above 30°C pass 60 a year") so the median path is never read as a ceiling.
- **Extreme Weather & Tipping Points Index** — a second, separate 0–100 index (65% weighted blend + 35% worst component) for acute extremes and wildcards:
  - **Extreme heat**, **extreme rainfall** and a **wildfire-weather proxy** (heat + SPEI aridity + dry spells + low rainfall; explicitly not an ignition/fuel model);
  - **Tropical cyclones** — CHAZ 0.5° annual exceedance probabilities for Cat 1+ and Cat 3+ storms (1951–2014 vs. SSP2-4.5 2035–2064) with a disclosed warming-level adjustment; US and East-Asian cyclone coasts score high even though CHAZ's median change is modest;
  - **AMOC collapse watch** — active for Europe, the North Atlantic and the US Northeast coast: a low-likelihood, high-impact watch score (not a probability) grounded in IPCC AR6 WGI's assessment that weakening is very likely and abrupt collapse before 2100 is not ruled out (higher-risk recent literature is noted). Rich countries get scored for extreme weather and tipping-point exposure too.
  - **Visible on the map** — the same index is baked at 0.5° for all four pathways and four period anchors as a dedicated **Extreme** map layer (with a timeline movie), and the report's EWI section links straight to it. The map's AMOC region mask is a disclosed regional approximation; place reports use exact country classification. A dedicated action card appears for AMOC watch regions and high extreme-weather scores.
- **Full-picture How Cooked? verdict + systemic risk + human lives impacted (fact-check release)** — the left sidebar and report hero lead with a **worst-dimension band** (`max(direct local physical hazard band, global & systemic chain-risk band)`, never an average), alongside three equal readouts:
  - **Direct local physical hazard (local only)** — the original 0–100 index, arithmetic unchanged, relabelled with neutral bands (Low / Moderate / High / Very high / Extreme) banded on the raw score. Sheffield SSP5-8.5 2100: **19.6/100 Low** (local only), not “Feeling the heat”.
  - **Global & systemic chain risk (shared exposure)** — a 0–100 screening band with published warming curve + place modifiers and a five-component profile (tipping points & Earth-system; food system & imported calories; trade, ports & supply chains; compound hazards, conflict & fragility; ecosystem services & biodiversity). Calibrated late-century floors: SSP1-2.6 **Moderate** (42), SSP2-4.5 **High** (60), SSP3-7.0 **Very high** (81), SSP5-8.5 **Very high** (96 at Sheffield). Includes UK exposure channels (~40% of food imported by value, 44% of imports from five countries, 18% via the Short Straits, ~70% of fertiliser imported, >US$60bn/yr trade at risk, ≥6% GDP shock scenario, GB arable 32%→7% under AMOC collapse), Sheffield food-insecurity context, inbound corridor ceiling context and global displacement/water/food/ecosystem metrics. AMOC remains a capped watch score, not a probability; the score is explicitly shared exposure, not a local collapse probability.
  - **Human lives impacted (evidence lens, no 0–100 toll score)** — global heatwave-related deaths (Chen et al. 2026, heatwave-only, 2090s): 5.29M / 8.81M / 13.69M / 16.13M per year under SSP1-2.6 / SSP2-4.5 / SSP3-7.0 / SSP5-8.5 (95% UI 5.06–13.73M for SSP2; 11.56–21.30M for SSP5; adaptation −38%/−62%), mapped to an ordinal band (Moderate/High/Very high/Extreme). Shows observed ~546k heat deaths/yr (2012–2021), Bressler’s ~83M cumulative direct temperature deaths 2020–2100 at ~4.1°C, Carleton’s +73/100k, exposure counts (water scarcity, deadly heat, climate niche, hunger, food insecurity, coastal flooding), UK/England observed heat-associated deaths (1,311 in 2024; 1,504 in 2025; 5,258 interim May–September 2026), and a Sheffield heat-health lens: Jenkins climate-only scaling ~51 deaths/yr at 4.4°C, HECC 2023 RCP8.5 (~4.3°C) ageing-population reference stress test ~80/yr (39–104), Liu 2017, local vulnerability (17% aged 65+, 27.8% income deprivation, 1.7% household AC in Yorkshire & Humber) and the Climate Impact Lab 2026 net-mortality caveat (−9.4 per 100k South Yorkshire in 2050 under SSP2 — not a pass).
  - **Sheffield 2100 check:** SSP1-2.6 full-picture Moderate (local 10.5 Low, systemic 42 Moderate, human toll 5.3M Moderate) · SSP2-4.5 High (10.2, 60, 8.8M High) · SSP3-7.0 Very high (13.1, 81, 13.7M Very high) · SSP5-8.5 **Very high** (19.6 Low, 96 Very high, 16.1M Extreme) — “Locally mild, globally cooked.” The human-toll band is shown at equal prominence and named in verdict copy but is not folded into the place band (it is a global burden shared everywhere).
  - **Country × axis impact matrix — ten axis agents:** a new **Impacts** tile / **Impact matrix** dossier tab. Every axis has its own deterministic agent — **Heat & health, Food & agriculture, Water, Energy & infrastructure, Trade & supply chains, Conflict & fragility, Migration & displacement, Ecosystems & fisheries, Tipping points & sea level, Adaptation & fiscal capacity** — combining real World Bank country indicators (217-country baked matrix, 25 indicators with data years, ~90% average coverage), local climate projections for the selected place/year/pathway and published evidence. The matrix table compares the selected place's agent scores for the selected year against static region / income-group / world baselines, marks proxy cells with `*`, and each agent card shows its score (0–100 screening), band, confidence, data basis, three country metrics, an impact estimate with definition, plain detail and sources. UK uses Defra/Oxford ECI/Sheffield evidence; other countries get country-specific metrics (e.g. Lagos: ~53M undernourished, 22.2% World Bank 2024; Groundswell ~6.7M internal climate migrants by 2050 range 5.5–8.5M) and never fabricated local death tolls. See `research/AXIS_MATRIX.md` for formulas, data provenance, worked examples and proxy rules.
  - **New dossier tabs/tiles:** Global risk, Human toll, Impact matrix and Symptoms open directly (14 tiles, 7×2); the Actions section adds food-supply-chain and heat-health action cards; Receipts adds systemic, human-toll, axis-agent-matrix and research-council entries.
- **Per-place local hazard detail** — 0–100 with model-spread range, neutral band, one-breath summary, "gap between futures" card (now labelled as local-only with the systemic pathway gap alongside), 2025–2100 trajectory chart, transparent score anatomy, and ranked hazard cards:
  - **Heat** — days >30°C, >35°C and >40°C (with 10th–90th percentile model ranges), heat-index days ≥35°C and ≥39°C, tropical nights, warming. The headline heat stat uses ≥30°C for temperate places, ≥40°C for oven-hot places and feels-like ≥35°C for humid places.
  - **Drying** — SPEI-12 drought index, longest dry spell, annual rainfall change.
  - **Water stress** — WRI Aqueduct 4.0 sub-basin withdrawals vs. renewable supply, with future projections.
  - **Rain & rivers** — heaviest 5-day and 1-day rain, amplification, WRI riverine flood risk, GloFAS v4 annual maxima / record peak / indicative 10-year return level.
  - **Coastal exposure** — IPCC AR6 global sea-level rise by 2050/2100, elevation, coast distance, WRI coastal flood risk (for low-lying points near the coast).
- **Climate migration (in-migration & out-migration)** — a dedicated "Will people move in here — or leave?" module powered by the World Bank Groundswell 1/8° spatial population & migration projections:
  - local hotspot verdict at the nearest populated ~14 km cell: **climate in-migration hotspot** (arriving), **out-migration hotspot** (leaving), or low signal, with net climate-attributable people and % vs. a no-climate world for 2030–2050;
  - country-wide internal climate migrants, share of projected population and four-model range;
  - all four pathways side by side for 2050 (click to switch), showing how cuts + inclusive development shrink the flows;
  - a migration-pressure 0–100 indicator, mechanism text, and dedicated action cards ("Plan for arrivals, not walls" / "Make leaving a choice, not a last resort").
  - **Cross-border corridor proxy (new)** — Groundswell only counts internal movement. To make cross-border pressure visible without inventing a forecast, the app combines each Groundswell origin country's projected internal climate migrants with **UN DESA International Migrant Stock 2024** bilateral diaspora shares: for a destination, inbound potential = Σ over modelled origins of (origin's projected internal climate migrants × share of that origin's 2024 emigrants already living in the destination); for an origin, the same corridor shares show where outbound pressure would concentrate. The UI calls it an **upper-bound corridor-weighted ceiling, not a forecast** (it assumes every projected internal migrant could move abroad and freezes 2024 diaspora shares), shows 2030/2040/2050 totals under the selected pathway, % of 2024 population, and top origin/destination corridors. Examples (2050, SSP5-8.5): United States inbound ceiling ≈ 21.3M (≈6.2% of 2024 population; top corridors China, India, Kenya, Nigeria), Germany ≈ 1.6M (≈1.9%; Türkiye, China, India), UK ≈ 5.6M (≈8.1%; Kenya, Nigeria, India, Bangladesh), Canada ≈ 6.5M (≈16.2%). Origins also see their corridors: Nigeria's 8.3M internal projection points along US (27.0%), UK (15.5%) and Niger (9.5%) shares.
  - Countries outside Groundswell's 112-country model (most high-income countries, the Middle East, many small island states) are **not** given an invented internal number **and not a pass**: they get an "Unrated — rich-country blind spot" card showing the global 216M/44M Groundswell range, the facts that high-income countries host ~65% of the world's 304M international migrants (UN DESA, 2024) and that 0 Groundswell scenarios count cross-border climate movement, **plus the inbound cross-border corridor ceiling and top origin corridors** — so rich countries get a modelled pressure read-out rather than a pass. A dedicated action card ("Rich countries don't get a pass on migration") pushes loss-and-damage finance, adaptation funding, safe legal pathways and emissions cuts at home, citing the corridor ceiling. Groundswell measures **internal** climate migration, not cross-border immigration, and ends in 2050.
- **What now?** — dynamic action cards for you, your block and the systemic emissions lever, with concrete links. No fatalism: the gap between rapid cuts and very high emissions is quantified at the same location.
- **Receipts & method** — every report lists sources, lookup failures, the live workflow timing log, a "what this can't see" box, and a full method/limits modal.
- **Shareable URLs** — `?lat=…&lon=…&name=…&year=…&scenario=…&mode=…` restores a report (including `mode=symptoms`); adding `&story=1` opens the progression story modal and `&clip=1` auto-opens/plays the story clip. Share copies the story-ready link; the clip modal copies the `clip=1` link.

---

## 2. Run it

Requirements: Node.js 20+ (tested on Node 24) and npm. Optional: Python 3.12 + `uv` only if you want to re-bake data.

```bash
git clone https://github.com/asahinyener/how-screwed.git
cd how-screwed
npm install
npm run fetch-data # downloads the baked CMIP6 archives from the v1.0.0 GitHub release: cckp_0p5.bin (~284 MB) + hd30_0p5.bin (~26 MB), skipped if already present; npm start also checks
npm run build      # builds the React/Vite frontend into dist/
npm start          # Express server at http://localhost:8787  (serves dist + API)
# open http://localhost:8787
```

In this local workspace everything is already built and both archives are already in `data/baked/` (`cckp_0p5.bin` + `hd30_0p5.bin`), so only `npm start` is needed.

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

## 3. How the local index and the How Cooked? verdict work

### 3.1 Direct local physical hazard (local only; arithmetic unchanged)

```
Direct local physical hazard = 0.65 × weighted average of local pillars + 0.35 × worst local pillar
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

**Local bands (raw score, no pre-rounding):** 0–19 **Low** direct local hazard · 20–39 **Moderate** · 40–59 **High** · 60–79 **Very high** · 80–100 **Extreme**. Labels are neutral local-hazard bands; the old colloquial tier names and “uncomfortable, not unlivable / trend bends upward in every scenario” copy were removed. A low local band is not a clean bill of health: medians hide hot tails, local extremes and distant systemic shocks, and every report carries a recent-observed-heat reality check.

**Map layer vs report:** The global raster shows **local heat/dry/rain physical hazard only**: 65% weighted blend + 35% worst hazard of heat (40%), drying (35%) and rain-flood (25%). It excludes basin water stress, coast, global systemic risk, ecosystem collapse and human toll (stated in the map header and layer-info modal). A place report adds water stress and coastal exposure, so it can score higher than its map pixel.

### 3.2 Full-picture How Cooked? band (worst-dimension rule)

```
Full-picture band = worse of (direct local physical hazard band, global & systemic chain-risk band)
```

Never an average or weighted sum — a low local band can never mask high systemic risk. Bands: Low / Moderate / High / Very high / Extreme. The human-toll band sits alongside as equal third readout and is named in verdict copy, but is **not** folded into the place band because it is a global burden shared across places; folding it in would make every place on Earth read Extreme under SSP5-8.5 and misattribute a global toll to a single city.

### 3.3 Global & systemic chain risk (shared exposure, 0–100 screening band)

- **Curve:** warming (°C above 1850–1900) → score: 1.2→20, 1.5→28, 1.8→36, 2.0→41, 2.5→50, 3.0→60, 3.5→73, 4.0→84, 4.4→90, 4.6→93. **Place modifiers:** UK +6 (food imports, trade/ports/finance, AMOC-sensitive agriculture), other high-income +2, non-UK North Atlantic/Europe AMOC footprint +3. **Late-century floors:** SSP1-2.6 ≥ Moderate (25), SSP2-4.5 ≥ High (45), SSP5-8.5 ≥ Very high (65). Bands: Low <25 · Moderate 25–<45 · High 45–<65 · Very high ≥65.
- **Sheffield 2100:** SSP1-2.6 42 Moderate · SSP2-4.5 60 High · SSP3-7.0 81.2 Very high · SSP5-8.5 96 Very high. **Munich 2060 SSP5-8.5:** 63.4 High. **Lagos 2060 SSP3-7.0:** 52.0 High. **Delhi 2100 SSP5-8.5:** 90 Very high.
- **Components (qualitative bands + confidence + sources):** tipping points & Earth-system (AMOC watch shown as low-likelihood/uncertain tail, never drives the score alone); food system & imported calories (AR6 8–80M hunger risk by 2050, up to 183M low-income high-vulnerability; Tigchelaar maize synchrony 7% at 2°C → 86% at 4°C; Kompas 556M–1.36B single-model stress test labelled upper-tail; UK import/fertiliser/Short Straits/Sheffield food-insecurity context); trade, ports & supply chains (Sun et al. 0.6–4.6% global GDP by 2060, ~38% indirect; Oxford ECI >US$60bn/yr UK trade at risk, ~US$2.5bn/yr port losses, ≥6% GDP shock scenario); compound hazards, conflict & fragility (Mora ~3 concurrent hazards by 2100; Mach 13%→26% conflict-increase elicitation, low-confidence mechanisms; Xu 1–3B outside climate niche; IDMC 45.8M disaster displacements in 2024; inbound corridor ceiling shown as upper-bound thought experiment, not a forecast); ecosystem services & biodiversity (coral >99% loss at 2°C, ocean animal biomass −15.5%±8.5% SSP5-8.5, ~35% land biome shifts at ~4°C, groundwater decline).
- **AMOC and food/corridor caps:** AMOC remains a watch score inside the Extreme Weather Index and tipping component (63.8/100 Severe for Sheffield SSP5-8.5); it is not a probability and does not dominate the systemic score. The inbound corridor ceiling (UK 5.57M ≈ 8.1% of 2024 population by 2050 under SSP5-8.5) is an upper bound along fixed 2024 diaspora shares, not a forecast. The systemic band is a shared-exposure heuristic, not a local collapse probability.

### 3.4 Human lives impacted (ordinal band + published ranges; no 0–100 toll score)

- **Ordinal global heat-mortality band** from central 2090s heatwave-related deaths (Chen et al. 2026 eBioMedicine, heatwave-only definition, includes population ageing): Moderate <6M · High 6–11M · Very high 11–15M · Extreme >15M per year. Selected pathway: SSP1-2.6 **5.29M Moderate** (95% UI 2.67–8.29M) · SSP2-4.5 **8.81M High** (5.06–13.73M) · SSP3-7.0 **13.69M Very high** (9.90–19.25M) · SSP5-8.5 **16.13M Extreme** (11.56–21.30M). Stylised adaptation of 5%/decade cuts SSP5-8.5 by ~38% (to 10.3M) and 10%/decade by ~62% (to 6.4M). Heatwave-only estimates are not directly comparable to all-heat observed estimates (~546k/yr, 2012–2021, 95% CI 362k–688k; WHO/WMO ~489k for 2000–2019; Chen’s 2000s heatwave baseline is 1.02M/yr).
- **Other published anchors shown with definition tags:** Bressler 2021 ~83M cumulative direct temperature-related deaths 2020–2100 at ~4.1°C (~4.6M in 2100; ~9M on 2.4°C path; direct heat only); Carleton 2022 +73 per 100,000 by 2100 with adaptation (+221 without) and ~3.2% global GDP; ~4B in water scarcity at ~4°C; 48%→74% deadly-heat exposure; 1–3B outside climate niche; 8–80M hunger risk by 2050 (up to 183M); +123M moderate/severe food insecurity in 2023; ~480M coastal flooding exposure at 2 m SLR. Exposure counts are not deaths.
- **UK/Sheffield lens (illustrative scalings, not forecasts):** Jenkins et al. (2022) climate-only, constant-population warming-level relationship scaled by Yorkshire & Humber / UK baseline ratio (1.41/2.52) gives Sheffield 8.8 per 100,000/yr ≈ **51 deaths/yr at 4.4°C** (15/yr at 1.8°C; 27/yr at 2.7°C; 40/yr at 3.6°C). HECC 2023 RCP8.5 (~4.3°C) high-warming reference stress test, dynamic population and ageing, no adaptation: Yorkshire & Humber 1.41 (2010s) → 3.25 (2030s) → 7.33 (2050s) → 13.65 per 100,000 (2070s) ≈ **80 deaths/yr in Sheffield (range 39–104)**; clearly labelled as an RCP8.5 reference, not the selected pathway when warming is lower. Liu et al. (2017) Sheffield: 0.7–1.2/100k 2020s → 2.1–3.9/100k 2050s no adaptation (0.6–1.6 with full adaptation; east Sheffield worse). Observed England heat-associated deaths: 1,311 (2024), 1,504 (2025), **5,258 interim May–September 2026** (4,410–6,105; highest since UKHSA began in 2016; provisional). Local vulnerability: Sheffield 17.0% aged 65+, 8.2% aged 75+, 27.8% income deprivation; Yorkshire & Humber household AC 1.7% (England 4.3%); 12% of English homes reported overheating; Sheffield recorded its longest sustained extreme heat in 2026.
- **Net vs heat-only caveat:** Climate Impact Lab (2026) estimates South Yorkshire net temperature mortality (heat minus cold) at **−9.43 per 100,000/yr in 2050** (UK −6.8) under SSP2 about 3°C by 2100 with income-driven adaptation — fewer cold deaths. A negative net figure is not a pass and does not cancel rising heat-only deaths; both can be true and are shown together.
- **No invented local tolls:** for places outside the UK without a defensible local rate, the lens shows global and regional context instead (Western Europe ~798k/yr and high-income regions ~1.35M/yr Chen heatwave deaths in the 2090s under SSP5-8.5, heatwave-only). Definitions (`Observed` / `Modelled projection` / `Exposure` / `Upper bound`) are labelled next to every metric.

### 3.4b Country × axis impact matrix (ten axis agents)

`scripts/bake_country_axes.mjs` bakes a **country × axis matrix** from World Bank Open Data (217 countries, 25 indicators, with years) into `server/data/country_axes.json` (~397 KB): static baseline scores for 10 axes (0–100, higher = more exposed or lower adaptive capacity) plus region, income-group and world averages. `server/axes.js` then runs **ten axis agents** per report, combining country indicators with local climate projections, migration/corridor data and published evidence. Each agent returns a score, band, confidence, data basis (country data vs income/region proxy), three country metrics with years/notes, an impact estimate with definition/context, plain detail and sources. The **Impacts** tile / **Impact matrix** tab shows the heat table (selected place for the selected year vs static region/income/world baselines) and all ten agent cards. Missing country indicators use income-group/region/world proxies and are labelled (e.g. `*`); there is no country-specific death forecast outside the documented UK/Sheffield heat-health lens. Full methods, formulas and checks: `research/AXIS_MATRIX.md`.

### 3.4c Global symptom checklist & timeline

`node scripts/bake_symptoms.mjs` (also `npm run bake:symptoms`) reads the existing baked archives — CCKP 0.5° CMIP6 medians (`hd35`, `hi39`, `hd40`, `spei12`, `rx5day`), the Extreme Weather Index archive (`extreme_0p5.bin`) and the Groundswell 0.5° relative net population grid (`groundswell_0p5.bin`) — and writes `server/data/symptoms_events.json` (~378 KB). For each of the 88,067 land cells it interpolates the period anchors (baseline 2005 → 2030 → 2050 → 2070 → 2090; Groundswell 2030 → 2040 → 2050 with 2050 held after that) and records the first year 2025–2100 (2030–2050 for migration) in which the median crosses each threshold.

| Symptom (key) | Threshold on median projection | Archive / horizon |
|---|---|---|
| Dangerous heat (`heat35`) | ≥10 days ≥35°C a year | CCKP CMIP6 `hd35` |
| Humid killer heat (`hi39`) | ≥10 days heat index (feels-like) ≥39°C a year | CCKP CMIP6 `hi39` |
| Oven-hot days (`heat40`) | ≥5 days ≥40°C a year | CCKP CMIP6 `hd40` |
| Severe drought (`drought`) | SPEI-12 ≤ −1.5 | CCKP CMIP6 `spei12` |
| Rain-flood whiplash (`flood`) | heaviest 5-day rain ≥1.3× the 1995–2014 baseline **and** ≥15 mm heavier | CCKP CMIP6 `rx5day` |
| Extreme-weather load (`extreme`) | Extreme Weather Index ≥40/100 (High band) | baked Extreme Weather Index archive (`extreme_0p5.bin`) |
| Climate out-migration (`mig_out`) | net climate-driven population change ≤ −5% | Groundswell 0.5° grid, 2050 horizon, internal only |
| Climate in-migration (`mig_in`) | net climate-driven population change ≥ +5% | Groundswell 0.5° grid, 2050 horizon, internal only |

For each symptom the bake stores cumulative and new land cells, area-weighted land area (million km², cos-latitude weights), and mapped countries hit for every year 2025–2100, plus representative popup events: candidates sorted by end-of-century severity within four crossing-year bands (≤2034, 2035–2056, 2057–2078, ≥2079; 2030–2050 bands for migration), up to 5 per band and 20 per symptom, with greedy ≥900 km spatial spacing. Each event keeps lat/lon, country name (nearest mapped country within 1° for tiny-island cells; Antarctica labelled separately), first-crossing year, baseline and the full metric series. API: `GET /api/symptoms?scenario=ssp126|ssp245|ssp370|ssp585` (`server/symptoms.js`).

Baked totals (2100; migration 2050; 20 popup events per symptom unless noted):

| Scenario | Popups | `heat35` | `hi39` | `heat40` | `drought` | `flood` | `extreme` | `mig_out` | `mig_in` |
|---|---|---|---|---|---|---|---|---|---|
| SSP1-2.6 | 125 | 22,918 cells / 63.5M km² / 123 c. | 4,307 / 12.5 / 62 | 11,433 / 31.9 / 78 | 4,899 / 13.3 / 37 | 142 / 0.4 / 15 (9 popups) | 11,613 / 32.8 / 106 | 614 / 1.8 / 23 (10) | 514 / 1.5 / 13 (6) |
| SSP2-4.5 | 151 | 26,374 / 72.6 / 136 | 9,813 / 28.7 / 99 | 14,197 / 39.3 / 89 | 8,094 / 21.4 / 61 | 323 / 0.8 / 16 (11) | 17,214 / 48.8 / 128 | 5,612 / 15.2 / 70 | 4,364 / 11.8 / 76 |
| SSP3-7.0 | 160 | 29,841 / 81.4 / 142 | 15,548 / 45.2 / 144 | 17,976 / 49.5 / 107 | 15,516 / 41.2 / 103 | 1,455 / 3.5 / 34 | 22,584 / 63.8 / 148 | 6,423 / 17.4 / 83 | 5,007 / 13.5 / 79 |
| SSP5-8.5 | 160 | 33,700 / 90.2 / 149 | 19,953 / 57.3 / 165 | 22,392 / 61.3 / 124 | 21,899 / 57.0 / 132 | 5,391 / 11.0 / 63 | 27,014 / 75.4 / 168 | 7,130 / 19.3 / 90 | 5,446 / 14.6 / 81 |

(Counts are cells / million km² / countries; they are land area, **not people**.) **Honesty constraints:** crossing year is the first interpolated year in which the 20-year multi-model median crosses a threshold — not an event date, damage record, probability, or forecast. The 0.5° (~50 km) lattice smooths local extremes and city heat islands. The Extreme Weather Index includes the low-likelihood AMOC watch (not a probability). Groundswell measures internal movement in 112 countries to 2050 only (later years hold the 2050 value), and its baked **SSP1-2.6 slice is sparse** — ~2,850 non-missing cells versus ~29,600 on the other pathways — so SSP1-2.6 migration popups and counts are a partial lower-bound sample, flagged in the map strip, popup and dossier. The map plots only 125–160 representative popups, not all cells hitting thresholds; the dossier's counts always cover the full grid.

**UI wiring:** `MapMode`/`DossierSection` types gain `symptoms`; `LAYER_ICONS`, `LAYER_INFO`, `LayerInfoModal`, `MODE_COPY` and `MapCanvas` add the layer (whole-world fly-to like the inbound layer, low-opacity land basemap, WebGL `Marker` popups and FlatMap fallback, shared `symptomFilter`, pop `.new`/`.fresh` classes, `left`-opening bubbles east of Greenwich, popup card, compact checklist strip, playback caption). `App.tsx` fetches `/api/symptoms?scenario=…`, owns `symptomFilter`, and supplies the dossier's **Play on global map from 2025** action. `SymptomsView.tsx` renders the chart, checklist cards, latest/upcoming popups and method notes using helpers in `src/lib/symptoms.ts`; `SideSummary` adds the 14th **Symptoms** tile and `DossierModal` the **Symptoms** tab (12 tabs fit at 1366 without scrolling after relabelling *Impact matrix* → *Impacts* and tightening tab padding). See `research/SYMPTOMS.md` for thresholds, provenance and verification receipts.

### 3.5 Other honesty fixes from the model review

- Local banding now uses the raw score (no pre-rounding), fixing the 19.64→20 tier flip.
- Removed false universal-trend copy; the gap card is explicitly **local physical hazard at 2100** and shows the systemic pathway gap alongside. WRI water-stress pathways can be non-monotonic at a basin (SSP2-4.5 slightly below SSP1-2.6 at Sheffield) and 2100 uses the 2080 WRI value — disclosed in Method/limits rather than hidden.
- Heat pillar ≤30°C compression (days ≥30°C shown but not scored; Sheffield heat pillar 0.66/100) is explicitly disclosed as the first task for local-index v2 with full re-baselining; it was not slipped in mid-redesign to avoid tuning the local index.
- Mapping is labelled local physical hazard only in map header, layer info, clip legend and README.

### 3.6 Research briefs and council review

`research/` contains the four fact-check notes plus the synthesis that decided the changes: `factcheck_health.md` (heat/health/Sheffield, HECC/Jenkins/Liu/UKHSA/Chen), `factcheck_tipping_systemic.md` (tipping points, global systemic risk, mortality, ecosystems), `factcheck_food_supply.md` (crops, breadbasket synchrony, water, fertiliser/CO₂/shipping, UK/Sheffield food exposure) and `factcheck_model_review.md` (red-team of the scoring model), reconciled in **`research/COUNCIL_REVIEW.md`** (agreements, disagreements, final decisions, confidence and residual gaps).

**Climate migration is deliberately not folded into the local physical hazard index.** Groundswell covers only 112 low- and middle-income countries, stops at 2050 and models internal movement only; mixing that uneven coverage into a physical-hazard score would make the score less honest. Migration has its own migration-pressure score (0–100, 55% country share + 45% local relative change, or 80% country share when no local cell is available), its own map layer, and its own action cards.

**Uncertainty, hot tails and observed reality check:** Where the CMIP6 archive provides 10th/90th percentiles (heat incl. days >30°C, heat index, SPEI, dry-spell, precipitation, 5-day and 1-day rain), hazard scores, stats and the overall index show a model-spread range. It is a model spread, not a confidence interval around a forecast. Threshold crossings show the corresponding hot/risk tail year (p90 for heat and rainfall extremes, p10 for drought). The separate **observed reality check** compares the latest ~10 years of daily maximum temperature from Open-Meteo (ERA5 / best-match reanalysis) with the selected median and p90 hot tail and says plainly when a recent year already exceeds a 2060 median. It is a reality check, not a projection: reanalysis smooths city heat islands and one year is weather, not climate.

**Coastal sampling fix:** A 0.5° grid cell can land on water for coastal cities (e.g. Lagos and Manila). Point sampling now checks a land mask and falls back to the nearest land cell within 2 cells (~110 km), disclosing the distance in the workflow log and receipt (Lagos: cell at 6.75°N, 3.25°E, 36.5 km; Manila: 33.1 km). Without this, Lagos would have sampled an ocean-moderated cell showing only 0.9 days >30°C in 1995–2014 instead of ~209 on land. Map rasters still use the land mask.

---

## 4. What gets researched (the nine-step workflow)

| Step | What happens | Source |
|---|---|---|
| 1. Pinpoint the place | Coordinates → country, nearest populated place, approximate coast distance; 90 m DEM elevation. Coastal city centers cut off by generalized coastlines fall back to the nearest populated place within 15 km. | Natural Earth 1:50m admin-0 + 1:10m populated places; Open-Meteo Elevation API (Copernicus DEM 90 m) |
| 2. Pull local CMIP6 projections | 13 indicators × 4 futures × 4 twenty-year windows + 1995–2014 baseline, median and 10th/90th percentile where available (including days >30°C). Sampled from a pre-baked 0.5° lattice derived from the 0.25° archive; coastal ocean cells fall back to the nearest land cell within ~110 km. | World Bank Climate Change Knowledge Portal (CMIP6 downscaled, NASA NEX-GDDP-CMIP6), S3 archive |
| 3. Reality-check recent observed heat | Last ~10 years of daily maximum temperature at the point, including current year to date; counts days ≥30/33/35/40°C, recent averages, hottest day, and compares with the selected projection median and p90 hot tail. | Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, ~9–25 km grid) |
| 4. Check the water basin | Baseline water stress, riverine/coastal flood and drought indicators; future water stress for 2030/2050/2080 under optimistic / business-as-usual / pessimistic pathways. | WRI Aqueduct 4.0 via Esri Living Atlas feature service |
| 5. Read the river record | GloFAS v4 daily river discharge 1984–2025 at the nearest river cell; complete annual maxima; Gumbel fit for an indicative 10-year return level; record peak and year. | Copernicus GloFAS v4 via Open-Meteo Flood API (CC BY 4.0) |
| 6. Check climate migration & cross-border corridors | Nearest populated 1/8° Groundswell cell: net climate-attributable population change (projected population with climate impacts minus no-climate SSP population) and country total internal climate migrants, 2030–2050. Hotspot if \|net\| ≥ 25 people and \|% of no-climate population\| ≥ 0.5%; if the exact cell has under 1,000 people, the nearest populated cell within ~0.6° is sampled. Cross-border corridor proxy combines Groundswell origin totals with UN DESA 2024 bilateral diaspora shares (inbound ceiling for destinations, outbound corridor ceiling for origins) — upper-bound thought experiment, not a forecast. | World Bank Groundswell (CIESIN/CIDR, SEDAC), 112 countries; UN DESA International Migrant Stock 2024 |
| 7. Check sea level & coast | IPCC AR6 global-mean sea level projections interpolated by year (median, 17–83% likely range; 2100 shown too). Coastal exposure only if ≤50 km from coast and ≤50 m elevation. | IPCC AR6 WGI global projections via NASA Sea Level Change Portal |
| 8. Check extreme weather & tipping points | Extreme Weather Index: heat, wildfire-weather proxy, extreme rainfall, CHAZ tropical-cyclone Cat 1+/Cat 3+ annual exceedance probabilities (historical + SSP2-4.5 2035–2064), and AMOC collapse watch for Europe / North Atlantic / US Northeast coast. Also computes the threshold-crossing timeline with p90/p10 tail years and powers the global Extreme map layer/timeline movie. | CHAZ 0.5° via World Bank CCKP; CMIP6 indicators; IPCC AR6 WGI Ch.9/SPM; recent AMOC literature noted |
| 9. Weigh the evidence | Compute local pillars, systemic chain-risk screening band + component profile, human-toll lens + ordinal band, full-picture worst-dimension band, EWI, threshold crossings, model ranges, scenario comparison to 2100, timeline, verdict, mechanisms, observed reality check, migration + cross-border read-out, ten axis agents on the country × axis matrix, actions and receipts. | Local logic in `server/scoring.js`, `server/cooked.js`, `server/axes.js`, `server/extreme.js`, `server/synthesize.js`, `server/migration.js`, `server/crossborder.js`, `server/observed.js` |

### Groundswell climate-migration details

- **Local net change** uses the ensemble-mean field: `EM − NC` (or `avg − NC` for the 2021-release schema), where NC is the projected population without future climate effects. Positive = climate in-migration (receiving area); negative = climate out-migration.
- **Country totals** follow Groundswell's published method: for each of four crop/water/climate model combinations, sum positive cell-level climate in-migration, then average the four model totals; the range is min–max across those runs. E.g. Nigeria 2050 pessimistic = 8.3M (range 7.2–9.6M, 1.93% of projected population); Bangladesh = 13.3M (range 4.9–21.2M). Country totals and local ensemble-mean cells are different aggregations and need not sum to the same number.
- **Scenario mapping to our slider:** SSP1-2.6 → Optimistic (RCP2.6/SSP2; for 90 countries from the 2021 release that never modelled Optimistic, the low-emissions slot uses Climate-friendly RCP2.6/SSP4 as a proxy); SSP2-4.5 → midpoint of that low slot and Inclusive development (RCP8.5/SSP2); SSP3-7.0 → midpoint of Inclusive development and Pessimistic reference (RCP8.5/SSP4); SSP5-8.5 → Pessimistic reference. Labels in the UI disclose proxies/blends.
- **Years:** Groundswell values are 2030, 2040 and 2050 (linearly interpolated, clamped before 2030 and after 2050). The horizon note tells the user when a 2060+ selection is showing the 2050 projection.
- **Coverage:** 112 low- and middle-income countries. High-income countries, the Middle East and many small island states are absent; uncovered countries get global context, no fabricated internal number, and the inbound UN DESA corridor proxy.

### Cross-border corridor proxy details

- **Inputs:** Groundswell country totals (internal climate migrants, 2030/2040/2050, four scenario slots) and the UN DESA International Migrant Stock 2024 bilateral destination-origin matrix (mid-2024 stock, 207 destinations / 112 modelled origins retained in `server/data/crossborder_manifest.json`). UN DESA data are a DataHub long-CSV reshape of the official UN DESA Population Division 2024 tables (CC BY 3.0 IGO).
- **Formula:** `potential(origin → destination) = Groundswell origin projected internal climate migrants × (2024 migrants from origin in destination ÷ total 2024 emigrants from origin)`. Inbound destination potential sums across all modelled origins; outbound origin corridors list the top destinations.
- **Why it is a ceiling, not a forecast:** it assumes every projected internal climate migrant could move abroad and that 2024 diaspora shares stay fixed; it ignores policy, cost, transit, return and future corridor formation. It is useful for showing where existing ties concentrate pressure, including rich countries that Groundswell leaves unrated. It does not replace an international migration model.
- **World context (UN DESA 2024):** 304.0M international migrants; high-income countries host 199.1M (65.5%). World Bank country income classification (FY2024, 86 high-income economies) flags high-income destinations; the map/clip flows target those destinations while destination dots show all countries. Gulf states and Hong Kong have very high ceilings because existing migrant stocks already make up a large share of their population — still an exposure heuristic, not a prediction.
- **Map/clip data endpoint:** `GET /api/crossborder-map?scenario=…&year=2030–2050` returns destination ceilings + top high-income flow corridors; `GET /api/meta` and the receipts disclose the method. Flow lines are schematic corridor links between country label points, not actual travel routes.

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
│  │                      /api/research/stream (SSE), /api/map.png, /api/crossborder-map, static frontend
│  ├─ research.js         Cached research bundle + nine-step streaming workflow
│  ├─ synthesize.js       Scores, hot-tail threshold timeline, place progression chapters, observed reality check, narratives, mechanisms, EWI, migration/cross-border, actions, receipts
│  ├─ migration.js        Groundswell per-cell & per-country migration lookup, scenario mapping, migration-pressure score
│  ├─ crossborder.js      UN DESA 2024 × Groundswell corridor-weighted bounds + destination/flow map data
│  ├─ observed.js         Open-Meteo Historical Weather API recent observed-heat reality check
│  ├─ extreme.js          Extreme Weather Index: CHAZ cyclones, wildfire-weather proxy, AMOC watch; shared grid builder for map baking
│  ├─ scoring.js          Piecewise local score functions, neutral bands, formulas
│  ├─ cooked.js           Systemic chain-risk screening band, human-toll lens, full-picture worst-dimension verdict
│  ├─ axes.js             Country × axis matrix + ten axis agents (country indicators + local projections + evidence)
│  ├─ symptoms.js         Global symptom timeline payload from baked symptoms_events.json
│  ├─ grid.js             Multi-archive random-access reader for baked int16 CMIP6 grids + nearest-land coastal sampling
│  ├─ mapRaster.js        720×720 Web-Mercator + 720×360 flat PNG renderer (incl. extreme index, diverging migration, whole-world inbound raster)
│  ├─ geo.js              Country/place lookup, coast grid, elevation, geocoding, random pool
│  ├─ aqueduct.js         WRI Aqueduct 4.0 point queries with retries
│  ├─ river.js            GloFAS v4 via Open-Meteo Flood API; annual maxima + Gumbel fit
│  ├─ data/               cckp_manifest.json, coast_0p05.bin, land_0p5.bin, countries50.geojson, places.json,
│  │                      groundswell_cells.bin (36 MB, 471k cells), groundswell_manifest.json,
│  │                      groundswell_0p5.bin, groundswell_grid.json, chaz_0p5.bin, chaz_manifest.json,
│  │                      extreme_0p5.bin, extreme_manifest.json, crossborder_manifest.json,
│  │                      country_axes.json (World Bank country × axis matrix), symptoms_events.json (8-threshold symptom timeline + popups),
│  │                      country_grid_0p5.bin, country_grid_0p5.json
│  └─ cache/              JSON research bundles (runtime cache)
├─ src/                   React + TypeScript + Vite frontend
│  ├─ App.tsx             State machine: boot random/URL (including story=1), SSE research, debounced refresh, visited pins, sharing
│  ├─ components/         Header, ControlDeck, Workflow, MapCanvas, SideSummary, DossierModal, LayerInfoModal, ReportView,
│  │                      SystemicView, HumanTollView, HazardCard, MigrationView, TimelineChart, ThresholdTimeline, SymptomsView,
│  │                      ExtremeView, RealityCheck, ProgressionView, StoryModal, ClipModal, MethodModal
│  ├─ lib/layers.ts       Map layer metadata, icons and caveats for the icon dock / layer-info modal
│  ├─ lib/clipRenderer.ts Canvas story-clip engine: preloading, cameras/zooms, raster crossfades, whole-world inbound scene, captions
│  ├─ lib/format.ts       Formatting, tier/hazard colors
│  ├─ styles.css          Full visual system + responsive layout
│  └─ types.ts
├─ scripts/
│  ├─ download_cckp.py    Downloads the CCKP CMIP6 grid subset (374 + 102 + 34 NetCDF files)
│  ├─ bake_grids.py       Downsample 0.25° → 0.5°, compute hazard scores, write int16 random-access archive
│  ├─ bake_hd30.py        Download & bake days >30°C into the separate hd30_0p5.bin archive (release asset)
│  ├─ bake_extreme.mjs    Bake the Extreme Weather Index 0.5° map archive (4 scenarios × 4 period anchors)
│  ├─ bake_country_axes.mjs  Fetch World Bank indicators → server/data/country_axes.json (217 countries × 10 axis baselines)
│  ├─ bake_symptoms.mjs  Bake 8-threshold global symptom timeline + representative popups → server/data/symptoms_events.json
│  ├─ bake_country_grid.py  Rasterize 0.5° ISO3 country-id grid from Natural Earth for the inbound raster layer
│  ├─ download_unmig.py / bake_crossborder.py  UN DESA 2024 migration matrix → crossborder_manifest.json
│  ├─ scoring.py          Mirror of scoring logic for baking
│  ├─ bake_geo.py         Rasterize land/coast distance grid, compact Natural Earth places, copy countries
│  └─ prewarm_demo.mjs    Paces and prewarms 16 demo cities into the cache
├─ data/
│  ├─ baked/cckp_0p5.bin  284 MB int16 grids (release asset; random access)
│  ├─ baked/hd30_0p5.bin  26 MB days >30°C grids (release asset; separate archive)
│  ├─ reference/ar6_global_slr.json
│  ├─ manifest_cckp.json, manifest_hi.json, groundswell_manifest.json (download manifests)
│  └─ raw/                Download staging (can be deleted after baking)
├─ dist/                  Production frontend build
├─ research/              Fact-check briefs, COUNCIL_REVIEW.md, AXIS_MATRIX.md, SYMPTOMS.md (methods, provenance, receipts)
└─ README.md
```

### Rebuilding the baked data (optional)

Raw CCKP downloads are large (~1.7 GB) and are not required at runtime. To rebuild from scratch:

```bash
# Python 3.12 environment
uv venv .venv && uv pip install --python .venv/bin/python numpy netCDF4 scipy shapely requests pillow
.venv/bin/python scripts/download_cckp.py        # manifest_cckp.json: 459 files (11 variables incl. hd30, rx1day p10/p90, heat-index baselines)
.venv/bin/python scripts/download_hi.py          # manifest_hi.json: 102 hi35/hi39 anomaly files
.venv/bin/python scripts/bake_geo.py
.venv/bin/python scripts/bake_grids.py
.venv/bin/python scripts/bake_hd30.py           # separate hd30_0p5.bin archive (also downloadable from the v1.0.0 release)
node scripts/bake_extreme.mjs                    # 8 MB extreme index map archive (~11 s)
node scripts/bake_symptoms.mjs                   # symptoms_events.json from baked CCKP/extreme/Groundswell grids (~10 s)
# Groundswell climate-migration data (~835 MB of country GPKG zips)
.venv/bin/python scripts/download_groundswell.py
.venv/bin/python scripts/bake_groundswell.py     # 471,698 cells across 112 countries (~35 s)
# CHAZ tropical-cyclone exceedance probabilities (0.5°, historical + SSP2-4.5)
# download aep-*.nc medians for tccat1..5 & tcts into data/raw/chaz/, then:
.venv/bin/python scripts/bake_chaz.py
# Cross-border corridor proxy (UN DESA 2024 bilateral matrix)
.venv/bin/python scripts/download_unmig.py      # destination-origin.csv, by-destination.csv, ISO crosswalk (~15 MB)
.venv/bin/python scripts/bake_crossborder.py    # server/data/crossborder_manifest.json (~0.5 MB)
```

The project ships the baked outputs and manifests so no Python is needed just to run the app. `bake_geo.py` fetches its Natural Earth inputs automatically; the raw files under `data/raw` are public domain and safe to delete.

---

## 6. External services, quotas and licences

- **World Bank CCKP / NASA NEX-GDDP-CMIP6** — public S3 archive. CCKP citations: World Bank Climate Change Knowledge Portal; NEX-GDDP-CMIP6: Thrasher et al. (2022), *Scientific Data* 9, 262, doi:10.7917/OFSG3345. Data are subject to CMIP6 terms of use; CCKP is a redistribution of CMIP6 model output and downscaled products.
- **World Bank Groundswell climate-migration projections** — spatial population & migration projections at 1/8° (2010–2050) from the Groundswell reports/consortium (World Bank; CUNY Institute for Demographic Research; CIESIN, Columbia University; SEDAC). Citation for the SEDAC dataset: CUNY Institute for Demographic Research (CIDR), Center for International Earth Science Information Network (CIESIN), Columbia University, and The World Bank. 2023. *Groundswell Africa Spatial Population and Migration Projections at One-Eighth Degree According to SSPs and RCPs, 2010–2050*. Palisades, NY: NASA SEDAC. https://doi.org/10.7927/jmc9-q708. Reports: Rigaud et al. (2018) *Groundswell: Preparing for Internal Climate Migration*; Rigaud et al. (2021) *Groundswell Part 2: Acting on Internal Climate Migration* (World Bank). We use the 1/8° country GPKGs redistributed by the World Bank CCKP S3 archive.
- **Tropical cyclones** — CHAZ 0.5° annual exceedance probabilities (historical 1951–2014 and SSP2-4.5 2035–2064) via the World Bank CCKP S3 archive; a 6 MB compact archive (`chaz_0p5.bin`) is baked by `scripts/bake_chaz.py`.
- **Observed recent heat** — Open-Meteo Historical Weather API (ERA5 / best-match reanalysis), free tier for non-commercial use; fetched at query time and cached in the research bundle; CC BY 4.0 attribution shown in the report and method modal.
- **World Bank country income classification (FY2024)** — used only to flag high-income destinations in the corridor map/clip (HIC list cached from the World Bank API during bake).
- **UN DESA International Migrant Stock 2024** — United Nations Department of Economic and Social Affairs, Population Division (2024), *International Migrant Stock 2024*, CC BY 3.0 IGO, via the DataHub long-CSV reshape of the official destination-origin matrix. Used only for the disclosed corridor-weighted cross-border bound.
- **AMOC & extremes** — IPCC AR6 WGI Ch.9 / SPM qualitative AMOC assessment (weakening very likely; abrupt collapse before 2100 unlikely but not ruled out, medium confidence) and high-confidence extreme-event statements; Ditlevsen & Ditlevsen (2023, *Nature Communications*) is noted as the higher-risk view. AMOC watch scores are not probabilities.
- **WRI Aqueduct 4.0** — public Esri Living Atlas feature service; cite Kuzma et al. (2023), *Aqueduct 4.0: Updated decision-relevant global water risk indicators*, WRI Technical Note, doi:10.46830/writn.23.00061. CC BY 4.0.
- **IPCC AR6 WGI sea-level projections** — Garner et al. (2021), doi:10.5281/zenodo.5914709, via NASA Sea Level Change Portal's global projection endpoint. Medium-confidence global totals; local projections and low-confidence ice-sheet scenarios are not fetched at runtime (the latter are noted in context text).
- **Open-Meteo** (Elevation, Geocoding, Geocoding search, Flood API, Historical Weather API) — free tier is for **non-commercial use** with limits (600 weighted calls/min, 5,000/hr, 10,000/day) and requires attribution (CC BY 4.0). The Flood API request for 1984–2025 costs ~110 weighted calls per new location; bundles are cached on disk, `scripts/prewarm_demo.mjs` paces prewarming, and the server skips a river lookup early if the reported Open-Meteo quota is too low (disclosed as a warning rather than stalling on a 429). Commercial deployment requires an Open-Meteo commercial licence. Geocoding results are cached in memory.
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
- **Cross-border corridor proxy is an upper-bound thought experiment**, not a forecast of border crossings. It holds 2024 UN DESA diaspora shares fixed and assumes every projected internal climate migrant could move abroad; it excludes policy, cost, return, transit and future corridors. Use it to see where existing ties concentrate pressure, not as a migration prediction. No peer-reviewed model predicts bilateral climate migration into rich countries at this scale; the map/clip show the calculation and its assumptions instead. Flows are schematic links between Natural Earth label points, not routes. High-income Gulf states/Hong Kong show very high ceilings because existing migrant stocks are already a large share of their population.
- **Observed heat check is a reanalysis grid**, not a city-centre thermometer, and a single year is weather, not climate. It is included specifically to expose cases where a 20-year median looks too mild next to lived heat; it also now compares the 90th-percentile hot tail.
- **Hot-tail crossings** (p90 heat/rain, p10 drought) are slices of the same multi-model spread, not alternative forecasts. They show how much higher the risk looks in the hotter/riskier part of the model distribution.
- **Coastal land fallback** moves point sampling up to 2 cells (~110 km) to the nearest land cell when the nearest 0.5° cell is water; the distance is disclosed. This is more representative for coastal cities than an ocean cell, but small islands without a nearby land cell may still use an ocean-moderated cell.
- **Extreme map layer** uses an approximate regional AMOC mask for Europe / US Northeast coast (no coastline distance per cell) and the same screening wildfire-weather proxy as the report; it is not a local warning map.
- **Into rich countries raster layer** colours high-income destination countries only, by corridor-weighted ceiling share of 2024 population; it does not attempt bilateral flow routes or a forecast. Small island/territory destinations may be missing at 0.5° raster resolution, and country fills are whole-country estimates, not subnational projections.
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

Tested via Playwright + headless Chrome (desktop 1440×1000, mobile 390×844) and direct API checks:

- Nine-step workflow streams and resolves; legacy cache bundles are backfilled with `hd30`, sampleVersion-2 coastal land sampling, the observed-heat step, the extreme step and the cross-border corridor proxy. Workflow order: locate → climate → observed → water → river → migration → coast → extreme → verdict.
- **Readability + clarity pass verified:** larger type across sidebar/dossier/modals/charts (body text 13–16px, cards readable), plain labels (Local hazard · local only / Global chain risk · shared / Worldwide heat deaths · 2090s → e.g. 16.1M/yr Extreme · global total — not Sheffield), explicit local human-toll banner (Sheffield illustrative ~51/yr heat-only at 4.4°C; ~80/yr range 39–104 ageing RCP8.5 stress test) and explicit scope chips in the Human toll tab (Worldwide total / Local estimate / Exposure ≠ death). All place names and evidence are dynamic: non-Sheffield places contain zero Sheffield-specific copy; non-UK places show a clear “no local death estimate” note instead of invented figures. Verified 1440×1000, 1366×768, 1920×1080 and mobile 390: sidebar fits no-scroll with 13 tiles in 7 cols; section jump lands at top of scroll area; no console errors.
- **Source & place-relevance audit verified:** every action card now has at least one valid source link (heat, water, community, adaptation cards added Lancet Countdown / IPCC AR6 WGII / WRI Aqueduct / UNEP links); every axis agent card has sources and metric years; non-UK pages contain zero occurrences of UK-specific evidence/source terms (`UK`, `UKHSA`, `HECC`, `Jenkins`, `Defra`, `Oxford`, `England`, `Sheffield`, `Yorkshire`) in the main view and all dossier tabs/receipts; London/Liverpool-style UK places no longer show Sheffield/Yorkshire sources or studies; undernourishment values at the World Bank 2.5% floor are shown as “At or below 2.5% (minimum reporting threshold)” instead of a false precise count; HECC range is hidden when unavailable (pre-2050) and rates are fixed to 2 decimals; Extreme Weather component weights render (no undefined%); scenario blurbs cite IPCC AR6; zero undefined/NaN/range-placeholder tokens across 96 place × year × pathway report checks. Fixed the Sheffield leak in London's Heat & health agent sources and in Method/matrix receipts.
- **Country × axis impact matrix verified:** `scripts/bake_country_axes.mjs` baked 217 countries × 25 World Bank indicators + 10 axis baselines (397 KB). Sheffield 2100 SSP5-8.5: 10/10 axes country-specific; heat & health 29 Moderate (13.7M aged 65+, ~51 heat-only deaths/yr local lens), food 37 Moderate, water 30 Moderate, infrastructure 8 Low, trade 62 Very high (Oxford ECI US$60+bn/yr), conflict 13.5 Low, migration 51 High (5.6M corridor ceiling), ecosystems 15 Low, tipping 76 Very high (AMOC watch 64), adaptation 37 Moderate. Lagos 2060 SSP3-7.0: heat 54 High, food 47 High (~53M undernourished, 22.2%), water 63 Very high, conflict 69 Very high, migration 59 High (~6.7M internal migrants by 2050, range 5.5–8.5M). Matrix tab 10 rows × 5 columns, 10 agent cards, proxy labels, receipts entry added; live playback recalculates agents; mobile dossier has no horizontal page overflow (matrix table scrolls inside card).
- **Fact-check / systemic / human-toll release verified:** Sheffield 2100 SSP5-8.5 -> local **19.64 Low** (local only), systemic **96 Very high**, human-toll band **Extreme** (16.13M heatwave deaths/yr central, 95% UI 11.56–21.30M; 5.29M/8.81M/13.69M/16.13M across pathways), full-picture **Very high** ("Locally mild, globally cooked"); SSP1-2.6 full-picture Moderate (local 10.5, systemic 42, 5.29M Moderate), SSP2-4.5 High (10.2, 60, 8.81M High), SSP3-7.0 Very high (13.1, 81.2, 13.69M Very high). Sheffield local lens: Jenkins climate-only 8.8/100k ≈ 51/yr at 4.4°C; HECC RCP8.5 reference 13.65/100k ≈ 80/yr (39–104). No `cooked.score` or `humanToll.score` fields remain; human-toll band uses ordinal thresholds. Dossier tabs (now plain labels: Timeline, Observed, Global risk, Human toll, Impact matrix, Hazards, Extremes, Migration, Actions, Sources), corridor context (UK 5.57M / 8.1% ceiling), UK exposure chips, Sheffield food-insecurity context, net-mortality caveat, 2 new action cards (food-chain, heat-health), and receipts for systemic risk, human lives, axis matrix and research council. Layout verified 1440×1000 and 1366×768: `side-dashboard`, `.panel`, `.panel-scroll` all `scrollHeight == clientHeight`, 13 tiles in 7 columns, dossier tabs scroll, mobile 390 no horizontal overflow, no console errors.
- **Observed reality check verified:** Munich 2026 to 17 Dec observed 28 days ≥30°C, 16 ≥33°C, 5 ≥35°C, hottest 36.3°C (Open-Meteo archive) vs. 2060 SSP5-8.5 median 29.1 days ≥30°C (p90 45.1) and 4.0 days ≥35°C (p90 10.1) — the UI flags “2026 has already recorded 5 days ≥35°C — above the 2060 SSP5-8.5 median projection of 4.” Days above 30°C added to heat cards (e.g. Munich 29.1 vs. base 6.1) and threshold timeline; p90 tail years and p90-only crossings verified (e.g. Munich >30°C days pass 30 in 2062 median vs. 2043 hot tail; >35°C pass 10 in 2077 vs. 2060; p90-only >30°C pass 60 in 2075).
- **Coastal sampling fix verified:** Lagos now samples nearest land cell 36.5 km away (row 193, col 366; 6.75°N, 3.25°E) instead of the ocean-moderated cell; heat score 51.1, 132 days feels-like ≥35°C, 290 days >30°C by 2060 SSP3-7.0, observed 2026 191 days ≥30°C still below the 2060 median path. Manila fallback 33.1 km; Munich/London/Miami unaffected (`fallbackToLand=false`).
- **Extreme Weather Index + map layer verified:** Miami 55/100 High (tropical cyclone 87, heat 39, rain 25); Phoenix 56/100 High (heat 74, wildfire weather 65); London (very high 2080) EWI 27/100 with AMOC collapse watch active; `GET /api/map.png?mode=extreme` and `/api/map-flat.png` return valid PNGs; Extreme tab, legend and “Show the global Extreme Weather layer” link work in the report and on the map.
- **Timeline movie verified:** map player + year-slider play button advance 2 years per 130 ms tick for index layers (2025→2100, stops at 2100) and 1 year per 160 ms tick for Migration (2030→2050); scrubber follows; playback pauses on manual year/scenario change or new research; report recalculates once playback stops; works in WebGL and static fallback maps.
- **Cross-border corridor proxy verified:** UN DESA 2024 matrix baked (207 destination entries, 112 origins, 506 KB manifest; world 304.0M migrants, high-income 199.1M = 65.5%). Examples under 2050 SSP5-8.5: USA 21.3M ceiling (6.2% of 2024 population; top corridors China 4.9M, India 3.2M, Kenya 2.3M, Nigeria 2.2M); Germany 1.6M (1.9%; Türkiye, China, India); UK 5.6M (8.1%; Kenya, Nigeria, India, Bangladesh); Canada 6.5M (16.2%); Nigeria outbound internal 8.3M → US 27.0% share (2.2M ceiling), UK 15.5% (1.3M), Niger 9.5% (0.8M); India outbound 18.7M → UAE 17.5% (3.3M), US 17.1% (3.2M), Saudi Arabia 10.5% (2.0M). Covered and uncovered countries show inbound/outbound panels, method caveats and receipts; action card cites the ceiling.
- **Migration module still verified:** Lagos out-migration hotspot, Cairo in-migration hotspot, Mumbai low signal; Nigeria 2050 pessimistic 8.32M (range 7.24–9.59M, 1.93%) matches published 8.3M; Bangladesh 13.34M matches 13.3M; 2050 horizon clamping; pathway switching; migration map layer; legacy cache bundles.
- **Place progression verified:** Munich SSP5-8.5 returns 10 chapters (start 9/100, extreme weather Moderate now, 2050 migration horizon 1.6M inbound ceiling, 2062 heat >30°C days pass 30/yr, 2070 SPEI −1, 2075 hot-tail >30°C pass 60, 2077 >35°C pass 10, 2084 severe drought, 2087 >40°C day + hot-tail >35°C pass 30). Lagos SSP3-7.0 returns 12 chapters with collapsed NOW issues (heat, water High, coastal serious), 2026 water extreme, 2036 extreme weather registers, 2050 migration horizon, 2051 humid heat dangerous, 2059 severe humid heat / >35°C days pass 10, 2069 extreme weather High, 2079 dangerous heat routine. London SSP5-8.5: NOW water High + extreme weather Moderate → 2048 water extreme → 2050 migration horizon → 2073 drying starts to bite. Reykjavik SSP1-2.6: NOW coastal severe + extreme weather Moderate → no further transitions by 2100 → 2050 horizon. Clicking “inspect 2062” updated the year and dimmed later chapters; modal jump to 2070 closed the modal and refreshed the report.
- **Share progression verified:** inline Share this progression, story-modal share and hero Share all copied URLs ending in `story=1`; opening such a URL auto-opened the Shared Progression modal (place, snapshot, 10 chapters); closing removed `story=1`; mobile 390×844 had no horizontal overflow in progression or story modal. Standalone `/api/report` now returns `progression`; `reportFor` caches progression per bundle/scenario.
- **Into rich countries raster layer verified:** `/api/map.png` / `/api/map-flat.png` with `mode=inbound&scenario=ssp585&year=2050` return valid 16 KB / 15 KB PNGs (30,408 non-transparent pixels) using the same whole-world raster format as Migration; WebGL and static fallback both show the layer after resetting to world view; legend gradient, caveat and top ceilings render; playback runs 2030→2050; mobile no overflow. World Bank HIC list = 86 economies; Germany/USA/UK/Canada/Australia flagged high-income; Gulf/Hong Kong high stock-shares present and explained in caveat.
- **Live UI during timeline playback verified:** playing Munich 2060→2100 updated year, hero score (13→30), tier/EWI pill (28→34), ranked hazard card (Drying Low 19→Moderate→High 38→45), progression “ahead” chapter count (7→0) and URL while the map played; `/api/report` on cached bundles now skips the SSE replay sleep and memoizes pillars (2–11 ms per year vs ~365 ms before).
- **Story clip verified:** preloads 30 assets; plays 34.2 s with six scenes; scene seek shows local progression (2025→2100), extreme weather, internal migration (2030→2050), into-rich-countries (whole-world inbound raster map 2030→2050 in the same format as migration, no vector flows) and outro; `clip=1` shared link auto-opens/plays; screen controls wrap on mobile (390×844, no horizontal overflow). Recording test: “Download clip (.webm)” captured canvas stream for the full replay and downloaded `how-screwed-munich-ssp585.webm` (11.2 MB, valid WebM); no console/page errors.
- Shared URL restores location, year, scenario, layer (including `mode=extreme`/`mode=inbound`); year slider/scenario buttons trigger debounced recalculation; map layers update `/api/map.png`; map-click and ocean-click handling; search typeahead; Method modal, Share, visited pins, mobile layout (no horizontal overflow: 390/390); no console/page errors on tested flows.
- WebGL-less fallback verified in the OpenCode in-app browser (no WebGL2): static world map, risk overlay including Extreme layer, timeline player, pins and click interaction all render while the full report continues to work.
