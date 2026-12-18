# Council review — synthesising the four fact-check briefs into one model decision

**Prepared:** 18 December 2026  
**Purpose:** reconcile the four independent research notes requested for the HOW COOKED? fact-check, decide what actually changes in the app, and record where the reviewers disagreed.  
**Inputs:**

1. `research/factcheck_health.md` — heat, health, mortality and Sheffield-specific evidence
2. `research/factcheck_tipping_systemic.md` — tipping points, systemic/global chain risk, ecosystem and human toll
3. `research/factcheck_food_supply.md` — global food-system collapse risk, water and supply-chain cascades
4. `research/factcheck_model_review.md` — red-team review of the scoring model and Sheffield output

All four reviews are research notes; none modified app code. This synthesis records the modelling decisions taken in `server/cooked.js`, `server/scoring.js`, `server/synthesize.js` and the associated UI.

---

## 1. The finding everyone agrees on

**The old headline was honest about local physics but misleading as a verdict.** Under SSP5-8.5 in 2100, Sheffield scored **19.64/100** on a local-only index (displayed 20, “Feeling the heat”, “Uncomfortable, not unlivable”). That is a legitimate score for *direct local physical hazard* — Sheffield really is less directly exposed than Lagos, Delhi, Karachi or Miami — but it was presented as the whole answer while the things that actually make a 4.4°C world dangerous for Sheffield sat outside the number:

- **Imported food and global food-system stress:** the UK imports roughly **40% of food by value** (production-to-supply 60% in 2025; 16% of fresh fruit and 53% of fresh vegetables home-grown; all rice imported; ~70% of fertiliser imported), with **44% of food/feed/drink imports from five countries** and **18% of import volume through the Short Straits**. Sheffield already reports **22% adult food insecurity** and **2.5% going hungry** (2021), so global price shocks land on household budgets even if shelves stay stocked.
- **Breadbasket synchrony:** the probability that the top four maize exporters simultaneously lose >10% of production rises from ~0% today to **7% at 2°C and 86% at 4°C** (Tigchelaar et al. 2018); **98% of breadbasket cropland** faces rising compound hot–dry exposure under SSP5-8.5 (Tabari & Hosseinzadehtalaei 2026).
- **Supply chains, trade and finance:** Sun et al. (2024) estimate **0.6–4.6% global GDP losses by 2060** from heat stress (≈3.9% under SSP5-8.5, ~38% indirect); Oxford ECI (2025) puts **>US$60bn/yr of UK trade** and **~US$2.5bn/yr of port losses** at risk, with a ≥6% GDP shock in a major natural-capital supply-chain scenario.
- **Tipping points, especially AMOC and coral:** five of sixteen tipping elements are already in their lower threshold ranges at ~1.1°C; coral reefs face **>99% loss at 2°C**; AMOC weakening is very likely, with abrupt collapse before 2100 judged unlikely but not ruled out (AR6 medium confidence) — and if it collapsed, GB arable land could fall from **~32% to ~7%** (Ritchie et al. 2020). AMOC must be shown as a low-likelihood/uncertain, high-impact tail, not a dated forecast or probability.
- **Ecosystem and water stress:** at ~4°C, **~4 billion people** face chronic water scarcity, ocean animal biomass falls **15.5% ± 8.5%** (SSP5-8.5), and biome shifts affect **~35% of land** with ~50% local extinction of tropical marine species (medium confidence).
- **Global human toll is already large and rises steeply with warming:** **~546,000 heat-related deaths/year** observed 2012–2021 (95% CI 362k–688k; WHO/WMO ~489k for 2000–2019); **England recorded 5,258 interim heat-associated deaths May–September 2026**, the highest since UKHSA monitoring began in 2016; Chen et al. (2026) project **5.29M / 8.81M / 13.69M / 16.13M heatwave-related deaths/year in the 2090s** under SSP1-2.6 / SSP2-4.5 / SSP3-7.0 / SSP5-8.5 (heatwave-only definition; 95% UI 11.56–21.30M under SSP5-8.5; stylised adaptation cuts that 38–62%).
- **Local UK heat-health evidence is material even at moderate local hazard:** HECC 2023 RCP8.5 (~4.3°C) projects Yorkshire & Humber heat deaths rising from 1.41 to 13.65 per 100,000/yr by the 2070s (no adaptation, ageing population); Jenkins et al. (2022) find UK climate-only heat deaths rising to ~8,949/yr at 4°C; Liu et al. (2017) projected Sheffield heat mortality roughly tripling by the 2050s without adaptation, with east Sheffield significantly worse. Cooling access is very low (Yorkshire & Humber **1.7%** of households; England 4.3%), and Sheffield’s population is **17% aged 65+** with **27.8% income deprivation**.

**Unanimous conclusion:** keep the local physical hazard score honest and separate; add systemic/global chain risk and human-lives-impacted layers at equal prominence; make the top-line verdict a **worst-dimension band**, not an average; never let a severe dimension be diluted; label every number with definition, scenario, horizon, range and confidence.

---

## 2. Where the reviewers disagreed (or pulled in different directions)

| Question | What the briefs said | Council decision |
|---|---|---|
| **How to combine local + systemic + human toll?** | Model review and tipping brief: use a **worst-dimension rule** (`max` of bands), never a weighted mean, because an average lets a severe global risk be diluted by a mild local score. Earlier product idea had a 30/35/35 weighted “How Cooked? score”. | **Adopt worst-dimension.** Full-picture band = worse of the **direct local physical hazard band** (raw score, neutral 0–20/40/60/80 bands) and the **global & systemic chain-risk band**. No weighted mean, no hand-added “doom penalty” on the local index. |
| **Should human toll be folded into the top-line band?** | Tipping brief: incorporate a human-lives-impacted readout. Model review §3.5: full-picture band = `max(local, SGCR)`; human-toll metrics sit alongside as context and are **not** averaged in; do not produce a single 0–100 “Human Toll score”. | **Human toll is shown at equal prominence (separate readout, sidebar card, dossier tab) and referenced in the verdict copy, but is not folded into the place band.** Reason: the selected-pathway heat-mortality projection is global and nearly identical everywhere; folding it into the place band would make every location on Earth read “Extreme” under SSP5-8.5, destroying place-specific meaning and misattributing a global burden to Sheffield. Instead the human-toll layer uses an explicit **ordinal global burden band** (Moderate <6M, High 6–11M, Very high 11–15M, Extreme >15M central 2090s heatwave deaths) plus published ranges and local UK scalings. |
| **Single composite scores for systemic risk and human toll?** | Food brief: a five-row exposure profile is more defensible than a single false-precision score; if one number is used, label it “illustrative exposure index” and publish weights. Model review: build SGCR from weighted components with `max(raw, max component)`; publish weights, don’t hide hand-tuning. Tipping brief: floor of Moderate at SSP1-2.6, High at SSP2-4.5, Very high at SSP5-8.5 by 2100, but cap any single mechanism such as AMOC. | **Keep one systemic 0–100 screening score/band**, with a published warming-linked curve plus place modifiers (UK +6; other high-income +2; North Atlantic/Europe AMOC +3 outside the UK), component profile with confidence labels, UK exposure channels and corridor ceiling context. Calibrate the curve so SSP1-2.6 2100 ≥ Moderate, SSP2-4.5 ≥ High, SSP5-8.5 ≥ Very high; AMOC stays a watch score shown inside tipping points and never drives the systemic score alone. Label it a **shared-exposure screening band, not a local probability**. Human toll gets **no 0–100 score** (only the ordinal band + metrics). |
| **Add a days-≥30°C subscore to the local heat pillar?** | Model review and tipping brief both flag the compression: Sheffield heat = **0.66/100** while days ≥30°C rise ~100-fold (0.05 → 4.9 median, p90 19.8) and 2026 already recorded 9. | **Deferred to the next local-index revision, with this release disclosing it.** Changing the heat arithmetic now would alter every verified local score and map pixel mid-redesign and could look like tuning the local index to produce a preferred Sheffield answer. The fix for “Sheffield looks fine” is to stop presenting the local-only score as the whole verdict — done via the systemic and human-toll layers. Method/limits state that days ≥30°C are reported but not yet scored. |
| **How to handle non-monotonic local scores and the water-stress pathway bug?** | Model review: WRI optimistic/BAU/pessimistic mapping is non-monotonic (Sheffield SSP2-4.5 scores below SSP1-2.6), 2100 is clamped to 2080, and “the trend bends upward in every scenario” is false. | Keep WRI values disclosed as 2080/optimistic/BAU/pessimistic rather than silently forcing SSP labels; remove the false universal-upward verdict copy; keep the “gap between futures” card as a 2100 local comparison with explicit year label and copy that separates the local gap from the systemic gap (the systemic band is the bigger policy lever). Do not hide the non-monotonicity in Method/limits. |
| **Net vs heat-only UK mortality** | Health/model reviews: Climate Impact Lab (2026) estimates South Yorkshire net temperature mortality (heat minus cold) **−9.43 per 100,000** in 2050 under SSP2/3°C with income-driven adaptation, while heat-only UK projections exceed 10,000/yr by 2050 (CCC). Both can be true. | Show heat-only projections (Jenkins/HECC/Liu) prominently with ageing/adaptation/scenario labels, and add an explicit **net-mortality caveat**: negative net figures are not a pass; cold-mortality reductions can coexist with rising heat deaths. Never present a negative net number alone. |
| **High-end food/hunger estimates** | AR6 WGII: **8–80M** more at risk of hunger by 2050 (RCP6.0) and up to **183M** additional undernourished in low-income countries under high vulnerability/warming; Hasegawa 2021 adds a 20–36% hunger premium for a 1-in-100-year extreme. Kompas et al. 2024 single CGE stress test: 556M–1.36B severely food-insecure by 2050 under RCP8.5. | Use AR6 range as the assessed core; label the Kompas figures as an **upper-tail single-model stress test**, never as a central forecast. Do not turn “86% chance of simultaneous maize losses at 4°C” into a Sheffield food-shortage probability. |
| **Where should the systemic layer live: per-place index or country/global profile?** | Food brief: country/global indicators should not be downscaled to a 0.5° Sheffield pixel; show a separate profile. Model review: one systemic band for every place, with components shown, plus shared global metrics. | Systemic layer is explicitly **country/global**, not a local pixel value. The 0–100 screening band is shared and place-modified only by national/regional exposure; detail view shows the five components, UK-specific channels, corridor ceiling context and global metrics. |

---

## 3. Final model decisions implemented

### 3.1 Direct local physical hazard (unchanged arithmetic, honest labels)

- Local physical index formula is **unchanged** (65% weighted pillar blend + 35% worst pillar; heat, drying, rain & rivers, water stress, coastal exposure where applicable). No systemic or human-toll term is added.
- Renamed **Direct local physical hazard (local only — excludes systemic and human-toll risk)**.
- Neutral bands applied to the **raw score** (no pre-rounding): **Low <20 · Moderate 20–<40 · High 40–<60 · Very high 60–<80 · Extreme 80–100**. Sheffield 19.64 stays **Low** (local only) instead of being rounded up into “Feeling the heat”.
- Colloquial / false copy removed: no “Uncomfortable, not unlivable”, no “trend bends upward in every scenario”, no “Feeling the heat”.
- Days ≥30°C, hot tails and the 2026 observed reality check remain prominent; the hd30 subscore compression is disclosed as a known limitation for the next local-index revision.

### 3.2 Global & systemic chain risk (shared exposure, not a local probability)

- Separate **0–100 screening score and band** (Low <25 · Moderate 25–<45 · High 45–<65 · Very high ≥65), with published warming-linked curve and place modifiers:
  - warming anchors (approx. °C above 1850–1900): 1.2 → 20, 1.5 → 28, 1.8 → 36, 2.0 → 41, 2.5 → 50, 3.0 → 60, 3.5 → 73, 4.0 → 84, 4.4 → 90, 4.6 → 93;
  - modifiers: UK **+6** (imported food, trade/ports/finance, AMOC-sensitive agriculture); other high-income **+2**; non-UK North Atlantic/Europe AMOC footprint **+3**.
  - Check at 2100: **SSP1-2.6 42 Moderate · SSP2-4.5 60.0 High · SSP3-7.0 81.2 Very high · SSP5-8.5 96.0 Very high.** Meets the briefing floors (Moderate / High / Very high) without an invisible penalty.
- Five component sections with qualitative level, confidence and counter-evidence: **Tipping points & Earth-system**, **Food system & imported calories**, **Trade, ports & supply chains**, **Compound hazards, conflict & fragility**, **Ecosystem services & biodiversity**.
- UK-specific exposure channels: **~40% of food imported by value** (60% production-to-supply, 2025), >US$60bn/yr trade at risk, ~US$2.5bn/yr port losses, ≥6% GDP shock scenario, GB arable ~32% → ~7% under AMOC collapse, 44% of imports from five countries, 18% of food import volume via the Short Straits, ~70% fertiliser imported.
- Corridor/migration context: inbound corridor ceiling (e.g. UK **5.57M ≈ 8.1% of 2024 population by 2050, upper bound, not a forecast**), global displacement context (**45.8M disaster displacements in 2024; 83.4M IDPs**), high-income countries hosting **65.5%** of 304M international migrants.
- AMOC remains a **watch score, not a probability**, shown inside tipping points and the Extreme Weather Index; it cannot by itself push the systemic score to its floor.
- Global context metrics included (water scarcity ~4B at ~4°C; deadly heat exposure 48% → 74%; 1–3B outside climate niche; coral/fishery loss; maize synchrony 7% → 86%).

### 3.3 Human lives impacted (ordinal band + published ranges; no 0–100 toll score)

- **Global heatwave mortality (Chen et al. 2026, heatwave-only, 2090s):**
  - SSP1-2.6 **5.29M/yr** (95% UI 2.67–8.29M) → **Moderate** band; adaptation range ~2.0–3.3M
  - SSP2-4.5 **8.81M/yr** (5.06–13.73M) → **High**; adaptation ~3.3–5.5M
  - SSP3-7.0 **13.69M/yr** (9.90–19.25M) → **Very high**; adaptation ~5.2–8.5M
  - SSP5-8.5 **16.13M/yr** (11.56–21.30M) → **Extreme**; adaptation 38–62% cut → ~6.1–10.0M
  - Ordinal band scale: **Moderate <6M · High 6–11M · Very high 11–15M · Extreme >15M** central 2090s heatwave deaths; explicitly a screening label, not a probability, and not directly comparable to all-heat estimates (current all-heat ~546k/yr vs Chen’s 2000s heatwave baseline 1.02M/yr).
- **Observed & global context:** ~546k heat-related deaths/yr (2012–2021, 95% CI 362k–688k); WHO/WMO ~489k (2000–2019); Bressler 83M cumulative direct temperature deaths 2020–2100 at ~4.1°C (central, direct heat only); Carleton +73/100k with adaptation (+221 no adaptation) and ~3.2% global GDP; exposure counts (~4B water scarcity at 4°C; 48→74% deadly heat; 1–3B outside niche; 8–80M hunger risk by 2050, up to 183M low-income high-vulnerability; +123M moderate/severe food insecurity in 2023; ~480M coastal flooding exposure at 2 m SLR).
- **UK / Sheffield lens (illustrative scalings, not local forecasts):**
  - Climate-only, constant population, Jenkins et al. warming-level relationship scaled by Yorkshire & Humber / UK baseline (1.41/2.52): at 4.4°C, **8.8 per 100,000/yr ≈ 51 deaths/yr** in Sheffield (582,493 population). At 1.8°C ≈ 15/yr; 2.7°C ≈ 27/yr; 3.6°C ≈ 40/yr.
  - HECC 2023 **RCP8.5 (~4.3°C) high-warming stress test**, dynamic population & ageing, no adaptation (Yorkshire & Humber): 2030s 3.25/100k; 2050s 7.33/100k; 2070s **13.65/100k ≈ 80 deaths/yr (range 39–104)**. Explicitly labelled as an RCP8.5 reference stress test, not the selected pathway when warming is lower.
  - Observed England heat-associated deaths: 1,311 (2024), 1,504 (2025), **5,258 interim May–September 2026** (4,410–6,105; highest since 2016; provisional, final due 2027).
  - Sheffield vulnerability: 17.0% aged 65+, 8.2% aged 75+, 27.8% income deprivation, 1.7% household AC in Yorkshire & Humber (England 4.3%), 12% of English homes overheating, east Sheffield worse than west.
  - Studies shown with definitions: Liu 2017 (Sheffield 0.7–1.2/100k 2020s → 2.1–3.9/100k 2050s no adaptation → 0.6–1.6 full adaptation; UKCP09 A1FI), Jenkins 2022 (UK 2,386 / 3,136 / 8,949 deaths/yr at 1.5 / 2 / 4°C; 54–76% from moderate 1–5°C exceedances), HECC 2023 (UK 2050s 10,889/yr; 2070s 21,545/yr, range 14.13–38.44 per 100k).
  - **Net-mortality caveat:** Climate Impact Lab (2026) South Yorkshire net temperature mortality −9.43/100k in 2050 under SSP2/3°C with income-driven adaptation — negative means fewer cold deaths; both heat-only and net can be true, and a negative net is **not** a pass.
  - No local death toll is invented for places outside the UK with no defensible local rate; those show global and regional context (Western Europe ~798k/yr under SSP5-8.5; high-income regions ~1.35M/yr; both heatwave-only, Chen et al. 2026).

### 3.4 How Cooked? full-picture verdict

- **Rule:** `Full-picture band = worse of (direct local physical hazard band, global & systemic chain-risk band)`. No weighted average; no hidden penalties; local index untouched.
- Human-toll band sits alongside as equal third readout and is named in the verdict copy; it does not alter the place band (global, shared attribution caveat above).
- Sheffield 2100 results:
  - **SSP1-2.6:** local Low (10.5) · systemic Moderate (42) · human toll Moderate (5.3M/yr) → **Full-picture Moderate**
  - **SSP2-4.5:** local Low (10.2) · systemic High (60.0) · human toll High (8.8M/yr) → **Full-picture High**
  - **SSP3-7.0:** local Low (13.1) · systemic Very high (81.2) · human toll Very high (13.7M/yr) → **Full-picture Very high**
  - **SSP5-8.5:** local Low (19.6) · systemic Very high (96) · human toll Extreme (16.1M/yr) → **Full-picture Very high** (“Locally mild, globally cooked” — driven by systemic/global exposure, not local heat)
- Other place checks: Munich 2060 SSP5-8.5 local Low (13.1) · systemic High (63.4) · human toll Extreme → Full-picture High; Lagos 2060 SSP3-7.0 local Very high (63.8) · systemic High (52.0) · human toll Very high → Full-picture Very high; Delhi 2100 SSP5-8.5 local Very high (69.9) · systemic Very high (94) · human toll Extreme → Full-picture Very high.

---

## 4. Confidence, caveats and what not to claim

- **High confidence:** UK food import exposure and supply-chain concentration; current global heat-mortality burden (~0.5M/yr, under-recorded); rising heat-health risk with ageing; coral reef loss at 2°C; AMOC weakening this century; direction of increasing food/water risk with warming.
- **Medium confidence:** exact magnitudes of systemic damage (Sun/Oxford ECI modelling); breadbasket synchrony probabilities; Amazon/monsoon/ice-sheet tipping details; conflict mechanisms (low confidence in Mach et al. 2019 mechanisms); regional heat-mortality projections; adaptation effectiveness.
- **Low likelihood / high impact (not probabilities, not forecasts):** abrupt AMOC collapse before 2100; 2 m sea-level rise coastal exposure; extreme “societal collapse” tail narratives — not assigned probabilities anywhere in the app.
- **Do not claim:** a probability of collapse, famine or extinction; that global deaths are “Sheffield’s toll”; that 86% maize synchrony is a Sheffield food-shortage probability; that 16.1M Chen heatwave deaths are directly comparable to 546k all-heat deaths; that negative net temperature mortality is a pass; that SSP5-8.5 is the only or most likely future; that adaptation will keep pace; that the UK “will run out of food”.
- **Definitional hygiene:** every human-toll metric carries an `Observed`, `Modelled projection`, `Exposure` or `Upper bound` tag; heatwave-only vs all-heat, heat-only vs net, flow vs stock, and horizon/scenario are stated next to values; rates and counts are rounded (counts to 2–3 significant figures) with ranges.

---

## 5. Residual gaps / next data (not blocking this release)

1. **Local heat pillar hd30 subscore** — add transparent days ≥30°C (and humid-heat/local-threshold) components in a future local-index v2 with full re-baseline across all places and map pixels; publish knots and sensitivity.
2. **River flooding** — either validate a GloFAS/WRI riverine-flood subscore or split “Rainfall extremes (scored)” from “River flood watch (unscored)”; remove “meaningful signal” language from a zero-point card.
3. **Water stress** — replace clamped 2080 WRI pathway mapping with SSP-consistent projections when available; show pathway range instead of a single SSP mapping; add monotonicity checks.
4. **Calorie-based food import shares and supplier hazard weights** — Defra ratios are farmgate value; build calories/protein shares and supplier-HHI-weighted climate hazard for a more place-specific systemic profile.
5. **Map systemic exposure layer** — country-level systemic/food exposure layer to sit alongside the local-hazard raster (label the existing land-stress raster “local heat/dry/rain only — excludes water, coast, systemic risk and human toll” — done in layer info).
6. **Country-level human-toll detail** — where Chen et al. 2026 / Lancet Countdown country estimates are available, show them for non-UK places rather than only regional context.
7. **Weight sensitivity** — publish a sensitivity table for systemic knots/modifiers and alternative band thresholds; test user comprehension of the three readouts.
8. **Observed reality check for food and health** — add FAO Food Price Index / UK food inflation / UKHSA annual heat-mortality trend into the reality-check surface.

---

## 6. One-line verdict

The council’s answer to “Why does Sheffield look fine under SSP5-8.5?” is: **because the old number measured only local physical hazard.** Keeping that local answer honest (Low, ~20/100, 2026 already breaking hot-day records) while adding a separate global systemic chain-risk layer and a transparent human-lives-impacted lens turns the verdict into **“locally mild, globally cooked”** — with the mechanism, range, definition and counter-evidence attached.


---

## Addendum (18 December 2026) — country × axis matrix & readability pass

Following the council review, two follow-up changes were made:

1. **Country × axis impact matrix and ten axis agents** (`research/AXIS_MATRIX.md`, `server/axes.js`, `server/data/country_axes.json`): the systemic and human-toll layers were extended so that each of ten axes has its own deterministic research agent — Heat & health, Food & agriculture, Water, Energy & infrastructure, Trade & supply chains, Conflict & fragility, Migration & displacement, Ecosystems & fisheries, Tipping points & sea level, Adaptation & fiscal capacity. The agents start from real World Bank country indicators (217 countries, 25 indicators with years, ~90% average coverage), add local climate projections for the selected place/year/pathway and published evidence, and return screening scores, impact estimates with definitions, confidence, data-basis labels and sources. The new **Impact matrix** dossier tab shows a country × comparator heat table and the ten agent cards; missing country indicators are replaced by income-group/regional/world proxies and marked `*`. No country-specific death toll is invented outside the documented UK/Sheffield evidence lens.
2. **Readability and plain-language pass:** typography was enlarged across the sidebar, dossier, modals, charts and matrix; numbers now carry scope labels directly beside them (e.g. “Local hazard · local only”, “Global chain risk · shared”, “Worldwide heat deaths · 2090s → 16.1M/yr Extreme · worldwide total — not Sheffield”), with a separate illustrative local estimate (~51 heat-only deaths/yr at 4.4°C; ~80/yr range 39–104 in the HECC RCP8.5 ageing stress test) and explicit “worldwide total / local estimate / exposure ≠ death” scope chips. All place names and evidence were made dynamic: non-Sheffield and non-UK places no longer see Sheffield-specific copy; non-UK places show a clear “no local death estimate” note rather than a fabricated local toll. The local physical index arithmetic and the council's worst-dimension verdict rule are unchanged.


---

## Addendum 2 (18 December 2026) — place-truth & source audit

Following a full visible-text audit across the main view, all dossier tabs, receipts, method and layer info modals, story and clip views:

- **Zero Sheffield/Yorkshire leakage outside Sheffield:** non-Sheffield pages (London, Lagos, Munich, New York, Delhi, Edinburgh and others) contain no Sheffield- or Yorkshire-specific copy or sources. UK heat-health evidence appears only for UK places; Sheffield-only evidence (Liu et al. 2017, Sheffield food insecurity, South Yorkshire example, Yorkshire & Humber rates) appears only for Sheffield. Non-UK human-toll and systemic source lists now exclude UK-only sources (UKHSA/HECC/Jenkins/Defra/PAC/Oxford ECI/Ritchie) and carry global evidence only.
- **Place-relevant actions & agents:** non-UK high-income cities get imported-food/supply-chain actions and links from global sources (Sun et al. 2024, IPCC AR6 WGII, Lancet Countdown) rather than UK Defra/PAC advice; non-UK heat-health actions cite Chen et al. 2026 / Lancet Countdown / IPCC AR6 WGII and use the place's own Heat & health axis-agent rating instead of England/UKHSA figures. All action cards now carry at least one source link; all axis agents carry source links and data years.
- **Accuracy fixes:** World Bank undernourishment values reported at the 2.5% minimum threshold (e.g. Germany, UK) are shown as "At or below 2.5% — minimum reporting threshold", not as false-precise counts; rate arithmetic fixed to two decimals (no floating-point tails); HECC high-warming ranges are shown only when available (2050s onward); Extreme Weather component weights render correctly (`weightPct`), eliminating "undefined% weight"; scenario warming blurbs cite IPCC AR6; a small number of grammar/context strings were corrected (e.g. "sits outside Groundswell's 112-country model", "nearest HECC period", "high-income economy").
- **Automated checks:** a 96-report sweep (12 places × 4 years × 2 pathways) found zero visible placeholder/undefined/NaN tokens, all actions had ≥1 source link and all agents had sources; DOM scans of London, Lagos, Munich and New York across every dossier tab, story and layer-info modal found zero Sheffield/Yorkshire occurrences (and zero UK-specific evidence terms outside the global Method documentation).
