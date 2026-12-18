# Country × axis impact matrix and ten axis agents

**Added:** 18 December 2026  
**Files:** `scripts/bake_country_axes.mjs` → `server/data/country_axes.json`; `server/axes.js`; `src/components/ImpactMatrixView.tsx`  
**Purpose:** stop estimating a place's wider impact from a single generic warming curve. Each impact axis has its own research agent that starts from real country indicators, adds the selected place's climate projections and published evidence, and returns a transparent screening score, an impact estimate, confidence and data-basis labels — with proxies named whenever country data are missing.

---

## 1. Data bake (country indicators)

`node scripts/bake_country_axes.mjs` fetches World Bank Open Data (API v2, no key) — **217 countries/economies** — and writes `server/data/country_axes.json` (~397 KB):

- **Country metadata:** ISO3, region, World Bank income group, capital, coordinates.
- **25 indicators:** population; share aged 65+ and 0–14; urban share; GDP per capita (PPP and US$); health expenditure % GDP; out-of-pocket health share; food imports % of merchandise imports; agriculture value added % GDP; arable land % and forest area %; cereal yield; prevalence of undernourishment; renewable internal freshwater per capita; electricity access %; trade and imports % GDP; central government debt % GDP; life expectancy; poverty headcount at $2.15/day; Gini; population growth; fertiliser consumption; food production index.
- Each indicator stores its **value and survey year**. Overall country coverage is typically 83–96% (median ~89% across the 25 indicators).
- **Not available in this bake:** World Bank WGI governance estimates (`GE.EST`, `CC.EST`, `PV.EST`) returned no rows through the public API at bake time; conflict and adaptation agents therefore use income, poverty, undernourishment, health spending and debt, and their detail text says so. CO₂ per capita was also unavailable and is not used.

Data licence: World Bank Open Data, CC BY 4.0. Indicator years range mostly 2020–2025, with some older survey years (poverty/Gini), all shown on the cards or receipts.

### Static baseline axis scores (0–100, higher = more exposed / lower capacity)

Baked per country from indicators only (no climate layer):

| Axis | Main inputs (weights) |
|---|---|
| Heat & health | age 65+ (40%), health-system capacity from health spend + out-of-pocket (30%), income vulnerability (30%) |
| Food & agriculture | undernourishment (35%), agriculture share of GDP (25%), food imports (20%), income (20%) |
| Water | renewable freshwater per person (65%), agriculture share (15%), income (20%) |
| Energy & infrastructure | electricity access gap (40%), income (35%), rural share (25%) |
| Trade & supply chains | food imports (30%), imports/GDP (30%), income (25%), undernourishment (15%) |
| Conflict & fragility | income (50% of available), poverty (20%), undernourishment (20%) — governance missing |
| Migration & displacement | income (35%), agriculture share (25%), undernourishment (20%), freshwater (20%) |
| Ecosystems & fisheries | forest cover (30%), tropical latitude (30%), agriculture (20%), freshwater (20%) |
| Tipping points & sea level | capital latitude / North Atlantic / tropical proxy (static) — refined per place by the agent |
| Adaptation & fiscal capacity | income (35%), debt/GDP (20%), health system (15%), governance (missing) |

Aggregates are baked for **world**, **7 World Bank regions** and **4 income groups**. Missing indicators are renormalised within an axis; an axis with insufficient indicators is marked missing and falls back to an income-group, regional or world proxy at report time.

---

## 2. Ten axis agents (place-specific layer)

`buildAxisMatrix()` in `server/axes.js` runs ten deterministic agents for the selected place, year and pathway:

1. **Heat & health agent** — country age structure, health-system capacity and local heat hazard (days ≥30/35/40°C, tropical nights, warming). For UK places it also reports the Jenkins/HECC heat-only death scalings with explicit illustrative/high-warming labels; outside the UK it reports the screening score and country age/health metrics and explicitly does **not** invent a local death forecast.
2. **Food & agriculture agent** — undernourishment, agriculture share, food imports, local crop hazard (drying/rain/heat/water) and global food-system stress at the selected warming. UK version uses Defra's ~40%-of-food-imported-by-value evidence and Sheffield's 22% adult food insecurity (2021) where relevant.
3. **Water agent** — renewable freshwater per person (national) plus WRI Aqueduct local basin withdrawals and SPEI-12 drying.
4. **Energy & infrastructure agent** — electricity access gap, urban share and local heat/rain/coastal hazard.
5. **Trade & supply chains agent** — trade and import openness plus global supply-chain stress at the warming level; UK uses Oxford ECI 2025 and Sun et al. 2024 numbers (UK score floor 62 from UK-specific evidence, disclosed).
6. **Conflict & fragility agent** — country poverty/undernourishment/income fragility plus global expert-elicitation context (13% at ~2°C → 26% at ~4°C, Mach et al. 2019; low confidence; not a country probability).
7. **Migration & displacement agent** — Groundswell country + local internal-migration projections where covered; otherwise the UN DESA corridor-weighted inbound ceiling (explicitly an upper-bound thought experiment, not a forecast) and a data-gap statement.
8. **Ecosystems & fisheries agent** — forest cover, arable land, tropical-coastal flag and local heat/dry/rain/coast hazard; coral/fishery context for tropical coasts.
9. **Tipping points & sea-level agent** — global warming level, active AMOC watch score for the North Atlantic footprint (low-likelihood/high-impact, never a probability), local coastal score and global sea-level rise projection.
10. **Adaptation & fiscal capacity agent** — income, public debt, health spending and other capacity indicators → adaptive capacity band (higher score = lower capacity); flags adaptation finance gap.

Each agent returns: `score` (0–100), `level`, `confidence`, `basis` (country data vs income/region proxy, plus local/global evidence), three metrics with notes and years (country indicators are labelled with the country name, local/place indicators with the place name), an `estimate` object (label, value, definition/context), a plain-language `detail`, and source links. Sources are place-conditional: UK-only studies and UK case studies are cited only for UK places, and Sheffield-only studies/figures only for Sheffield; non-UK agents cite World Bank and global evidence (Chen et al. 2026, IPCC AR6, Sun et al. 2024, Groundswell/UN DESA, Mach et al. 2019, etc.). All ten appear in the report's **Impact matrix** tab, with a count of how many axes use country-specific data or local projections.

---

## 3. Country × comparator matrix (in the app)

The Impact matrix section shows a 10 × 4 heat table:

- **Country column:** the place's ten agent scores for the selected year/pathway (country indicators + local climate layers).
- **Region / income-group / world columns:** static baseline averages from country indicators only.
- `*` marks cells where a missing country indicator caused a proxy to be used.
- Legend states that scores are screening indices (0–100, higher = more exposed or lower adaptive capacity), not probabilities or measured outcomes.

### Worked examples (verified API output)

**Sheffield, UK — 2100, SSP5-8.5 (World Bank income: High income, region: Europe & Central Asia, indicator coverage 96%, 10/10 axes country data):**

| Axis | Score | Band | Key country / local driver |
|---|---:|---|---|
| Heat & health | 29 | Moderate | 19.7% aged 65+ (13.7M people), 11.1% GDP health spend; local ~4.9 days ≥30°C; Sheffield lens ~51 heat-only deaths/yr at 4.4°C (HECC RCP8.5 ageing stress test ~80, range 39–104) |
| Food & agriculture | 37 | Moderate | UK imports ~40% of food by value; 22% Sheffield adults food-insecure (2021); global food-system stress at 4.4°C |
| Water | 30 | Moderate | Local WRI basin withdrawals 22% of renewable supply; drying SPEI-12 −1.06 |
| Energy & infrastructure | 8 | Low | Universal electricity access; low local heat/rain/coast hazard |
| Trade & supply chains | 62 | Very high | Oxford ECI: US$60+bn/yr UK trade at risk, ~US$2.5bn/yr port losses |
| Conflict & fragility | 13.5 | Low | Strong income/fragility baseline; global conflict context only |
| Migration & displacement | 51 | High | Groundswell does not cover UK; inbound corridor ceiling ~5.6M by 2050 (8.1% of 2024 pop) — upper bound, not forecast |
| Ecosystems & fisheries | 15 | Low | 13.5% forest cover; low local ecosystem hazard |
| Tipping points & sea level | 76 | Very high | Active AMOC watch 64/100 (not a probability) + global tipping exposure at 4.4°C |
| Adaptation & fiscal capacity | 37 | Moderate | High income/health capacity but public debt ~132% of GDP limits fiscal room |

**Other checks:** London 2100 SSP5-8.5 — water 58 High, food 41 High, trade 62 Very high, tipping 73 Very high (different local heat/dry/water/wastewater context, country indicators shared). Lagos 2060 SSP3-7.0 (Nigeria, Lower middle income, coverage 93%) — heat & health 54 High; food 47 High (~53M undernourished today, 22.2%, World Bank 2024); water 63 Very high; infrastructure 44 High; trade 40 High; conflict 69 Very high; migration 59 High (Groundswell ~6.7M internal climate migrants by 2050, range 5.5–8.5M); ecosystems 45 High; tipping 60 High; adaptation 66 Very high. Delhi 2100 SSP5-8.5 — heat & health 73 Very high, food 56 High, water 54 High, trade 58 High, tipping 78 Very high. Suva 2100 SSP5-8.5 — tipping 81 Extreme, trade 67 Very high, ecosystems 40 (tropical coastal coral exposure). Munich 2060 SSP5-8.5 — adaptation 12 Low vulnerability, heat & health 33 Moderate, trade 43 High, tipping 63 Very high.

**Sanity checks:** country-column values differ from static baseline columns as expected; missing data surfaces as a note/"Country data missing" and proxies are marked `*`; non-UK places contain no Sheffield-specific text in their agents; UK places use Sheffield-only text only when the selected place is Sheffield (or within the Sheffield coordinate box).

---

## 4. Limitations and guardrails

- **Screening indices, not measured outcomes or probabilities.** Formulas are transparent heuristics; they are not calibrated damage functions. Users see every score's inputs, confidence and basis.
- **Static baseline vs selected year.** Region/income/world comparator columns are static indicator baselines; only the country column and agent cards include the selected year/pathway and local climate projections.
- **Proxy disclosure.** Missing country indicators use income-group, region or world averages with `*` or "proxy" labels; low-coverage countries get lower confidence.
- **Food imports.** World Bank's `TM.VAL.FOOD.ZS.UN` is food as % of merchandise imports, not food share of calories consumed; rich importers understate dependence on this indicator. The UK agent uses Defra's ~40%-of-food-by-value evidence instead.
- **Governance gap.** WGI governance indicators were unavailable in the bake; conflict and adaptation scores rely more on income, poverty, health spending and debt, and say so.
- **Threshold handling.** World Bank undernourishment values at its 2.5% minimum reporting threshold are shown as "At or below 2.5%" (not converted into a precise count).
- **No fabricated local death tolls.** Only the documented UK/Sheffield evidence lens (Jenkins et al. 2022, HECC 2023, Liu et al. 2017) produces local heat-only death scalings, labelled illustrative and not forecasts. The human-toll panel carries global heatwave mortality separately.
- **No probabilities of conflict or collapse.** Conflict axis reports global expert-elicitation context and country fragility; tipping axis treats AMOC/collapse as low-likelihood/high-impact watch scores, not probabilities.
- **Re-bake:** `node scripts/bake_country_axes.mjs` (network access to `api.worldbank.org`; retries on timeout; ~30 s). The app runtime uses only the baked JSON — no live World Bank call per request.
