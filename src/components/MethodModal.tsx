import { useEffect } from 'react';
import { X, ExternalLink, ShieldAlert } from 'lucide-react';
import { TIER_COLORS } from '../lib/format';

export function MethodModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Method and limits" onMouseDown={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close method">
          <X size={20} />
        </button>
        <div className="modal-body">
          <div className="eyebrow">METHOD &amp; LIMITS</div>
          <h2 className="modal-title">
            How the sausage gets made<em>.</em>
          </h2>
          <p className="modal-lede">
            <b>How Screwed?</b> is a place-based climate reality check. Type a city, click the map, or spin for a random one. We run a nine-step research workflow for that point, pull public climate projections, recent observed heat, water-risk, climate-migration, cross-border corridor and extreme-weather data, and turn them into a transparent 0–100 stress index, a second Extreme Weather Index, threshold-crossing dates with hot-tail model timing, a chaptered 2025–2100 progression story, a shareable animated story clip, a written verdict, receipts and actions.
          </p>

          <h3>1. What the index means</h3>
          <p>
            The <b>Screwed Index</b> is a communication heuristic, not a probability of harm and not an economic damage function. It combines five hazard pillars, each scored 0–100 against fixed thresholds:
          </p>
          <div className="formula-box">
            <code>Screwed Index = 0.65 × weighted average of pillars + 0.35 × worst pillar</code>
            <p>
              The worst-hazard penalty stops a single extreme threat — like a basin using 600% of its renewable water — from being diluted by four mild scores. A score of 62 means &ldquo;deep trouble&rdquo; by our rubric, not a 62% chance of catastrophe.
            </p>
          </div>
          <table className="method-table">
            <thead>
              <tr>
                <th>Pillar</th>
                <th>What it measures</th>
                <th>Weight (inland → coastal)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><b>Heat</b></td>
                <td>Days above 35°C and 40°C, days with heat index ≥35°C and ≥39°C, tropical nights (≥20°C), and the increase in &gt;35°C days vs. 1995–2014. Days above 30°C are reported alongside (not in the score) because a 35°C cut-off makes temperate summers look milder than people experience.</td>
                <td>35.3% → 30.0%</td>
              </tr>
              <tr>
                <td><b>Drying</b></td>
                <td>12-month SPEI drought index, longest annual dry spell (&lt;1 mm/day), and percent decline in annual precipitation vs. 1995–2014.</td>
                <td>23.5% → 20.0%</td>
              </tr>
              <tr>
                <td><b>Water stress</b></td>
                <td>WRI Aqueduct 4.0 ratio of total water withdrawals to available renewable surface and groundwater in the HydroBASINS level-6 sub-basin, projected to the selected year.</td>
                <td>20.0% → 17.0%</td>
              </tr>
              <tr>
                <td><b>Rain &amp; rivers</b></td>
                <td>Heaviest 5-day and 1-day rainfall, their amplification vs. 1995–2014, plus WRI riverine flood risk and a GloFAS river-discharge record for context.</td>
                <td>21.2% → 18.0%</td>
              </tr>
              <tr>
                <td><b>Coastal exposure</b></td>
                <td>Only scored for low-lying land within 50 km of the coast: elevation, distance to coast, IPCC AR6 global sea-level rise and WRI coastal flood risk.</td>
                <td>not scored → 15.0%</td>
              </tr>
            </tbody>
          </table>
          <p className="fine">
            Weights are renormalized when a pillar is unavailable (for example, if the Aqueduct lookup fails) or not applicable (coastal exposure at inland points). Percentages are rounded. The global map raster shows a simpler <b>land climate stress</b> index (heat 40% + drying 35% + rain-flood 25%, with the same 65/35 blend) because basin water stress and coastal exposure are not on the global grid. A place report can therefore score higher than its surrounding map pixel.
          </p>
          <p className="fine">
            <b>Climate migration is tracked separately, not inside the Screwed Index.</b> The Bank&apos;s Groundswell model covers 112 low- and middle-income countries, stops at 2050 and models <i>internal</i> movement only. Folding that uneven coverage into a physical-hazard score would make the score less honest, not more. Instead every report shows a separate migration-pressure read-out (local in/out-migration signal + country-wide internal climate migrants), a <b>cross-border corridor proxy</b> for both origins and destinations, and the map has a dedicated Groundswell migration layer.
          </p>
          <p className="fine">
            <b>Cross-border corridor proxy.</b> Groundswell does not count international movement, so for each origin country we take its projected internal climate migrants and route them along <i>existing 2024 diaspora shares</i> from UN DESA&apos;s bilateral migrant-stock matrix. For a destination, summing those origin corridors gives an inbound ceiling; for an origin, the same calculation shows which existing diaspora corridors would carry pressure. It is deliberately an <b>upper bound</b>: it assumes every projected internal climate migrant could move abroad and that diaspora shares stay frozen at 2024 levels. It ignores border policy, cost, return, transit and future corridor formation. It is not a forecast of border crossings — it shows where existing ties concentrate pressure, including in rich countries that Groundswell leaves unrated.
          </p>
          <p className="fine">
            <b>Story clip and “Into rich countries” layer.</b> A 34-second animated clip zooms between a world view, the selected place and the migration scenes, switching between land-stress, extreme-weather, Groundswell internal-migration and inbound-corridor layers while captions explain each change; it plays in the browser, shares via a <code>clip=1</code> link, and can be downloaded as a WebM video recorded from the canvas (no audio). The map&apos;s <b>Into rich countries</b> layer uses the same whole-world raster map format as the Groundswell migration layer, filling World Bank high-income destinations by their corridor-weighted inbound ceiling as a share of 2024 population (zero/transparent elsewhere). The layer and clip use the cross-border corridor proxy above — explicitly an upper-bound ceiling along existing 2024 diaspora shares, NOT a forecast. No peer-reviewed dataset predicts future bilateral climate migration into rich countries at this scale, so the tool shows the transparent corridor-exposure calculation and its assumptions instead of pretending to forecast. Gulf states and Hong Kong show very high shares because existing migrant stocks already make up a large share of their population.
          </p>
          <p className="fine">
            <b>Live timeline updates.</b> While the map timeline movie plays, the report is refreshed live for each year: hero score and tier, scenario comparison, hazard cards, Extreme Weather Index, progression highlight, migration and actions all follow the map. Cached research pillars make these updates fast; the research workflow itself still streams live on first lookup.
          </p>
          <p className="fine">
            <b>Place progression and shareable story.</b> For every report we build a chronological progression for the selected place and pathway from 2025 to 2100: a starting-point chapter, curated physical-threshold chapters (days &gt;30/35/40°C, heat-index days, water stress 40%/80%, SPEI-12 −1/−1.5, dry spells, heavier 5-day rain), severity transitions, Extreme Weather Index transitions (including the AMOC watch where applicable) and the 2050 migration horizon (Groundswell internal migration plus the UN DESA corridor ceiling). “Issue” chapter titles are editorial labels; each chapter shows its underlying metric and driver, plus p90/p10 tail timing where available. Progression is cached per place and pathway so year changes stay fast. Both the Share buttons and the progression&apos;s own share button copy a link with <code>story=1</code>: opening it restores the place and selected-year snapshot and opens the full progression story view; any chapter year can be clicked to jump the report and map to that moment.
          </p>
          <p className="fine">
            <b>The median is not a ceiling.</b> Every projection is a 20-year multi-model median on a coarse grid. Each report now includes an observed <b>reality check</b> for the last ~10 years of daily maximum temperature (Open-Meteo Historical Weather API, reanalysis) against the selected projection median and its 90th-percentile hot tail; threshold crossings also show the p90/p10 model-tail year. Recent observed heat is weather, not climate, and the reanalysis grid is not a city-centre thermometer — but when a single recent year already exceeds a 2060 median, that is a warning sign that the median alone understates what people experience.
          </p>

          <h3>2. The tiers</h3>
          <div className="tier-table">
            {[
              ['mostly-fine', '0–19', 'Lower local hazard — not a pass', 'Lower physical hazard relative to other places in this tool — not a clean bill of health. A low median can hide hot tails, local extremes and distant shocks; it can rise sharply with the year.'],
              ['heating-up', '20–39', 'Feeling the heat', 'Noticeable deterioration. Real but manageable with adaptation if emissions come down.'],
              ['in-trouble', '40–59', 'In trouble', 'Multiple systems feel the strain; serious adaptation and planning are needed.'],
              ['deep-trouble', '60–79', 'Deep trouble', 'Severe combined hazards. Business-as-usual is not a safe plan here.'],
              ['existential', '80–100', 'Existential', 'The combination of hazards threatens habitability as currently organised — or demands transformative adaptation.'],
            ].map(([key, range, label, desc]) => (
              <div className="tier-row" key={key}>
                <span className="tier-dot" style={{ background: TIER_COLORS[key] }} />
                <span className="tier-range">{range}</span>
                <b style={{ color: TIER_COLORS[key] }}>{label}</b>
                <span className="tier-desc">{desc}</span>
              </div>
            ))}
          </div>

          <h3>3. How one location is researched</h3>
          <ol className="method-steps">
            <li><b>Pinpoint the place.</b> Natural Earth boundaries and populated places resolve country, nearest town, approximate coast distance; Open-Meteo's elevation API returns a 90 m DEM elevation. Harbor and lagoon city centers cut off by generalized coastlines fall back to the nearest populated place within 15 km.</li>
            <li><b>Pull local CMIP6 projections.</b> We bake the World Bank Climate Change Knowledge Portal's downscaled CMIP6 multi-model ensemble (NASA NEX-GDDP-CMIP6, 0.25°) for 1995–2014 and four future 20-year windows (2020–2039, 2040–2059, 2060–2079, 2080–2099) under SSP1-2.6, SSP2-4.5, SSP3-7.0 and SSP5-8.5, with median, 10th and 90th percentiles. Indicators include days above 30°C, 35°C and 40°C, heat-index days, tropical nights, SPEI-12, dry spells and rainfall extremes. The server samples the nearest cell on a 0.5° lattice and linearly interpolates between window centers (2005, 2030, 2050, 2070, 2090). Years after 2090 use the 2080–2099 window; there is no 2100-specific annual forecast.</li>
            <li><b>Reality-check recent observed heat.</b> We fetch ~10 years of daily maximum temperature at the point from the Open-Meteo Historical Weather API (ERA5 / best-match reanalysis, ~9–25 km grid) and count days ≥30, 33, 35 and 40°C, including the current year to date. The report compares the latest observed year with the selected projection median and its 90th-percentile hot tail. This is a reality check, not a projection; reanalysis smooths local heat islands and a single year is weather, not climate.</li>
            <li><b>Check the water basin.</b> A point query to WRI Aqueduct 4.0 (Esri Living Atlas feature service) returns baseline water stress (1979–2019), riverine/coastal flood and drought indicators, and projected water stress for 2030, 2050 and 2080. WRI's optimistic, business-as-usual and pessimistic futures map to SSP1-2.6, SSP2-4.5 (midpoint of opt/BAU), SSP3-7.0 and SSP5-8.5.</li>
            <li><b>Read the river record.</b> Open-Meteo's Flood API serves GloFAS v4 daily river discharge for 1984–2025 at the nearest river cell. We fit a Gumbel distribution to complete annual maxima for an indicative 10-year return level. It is context, not an official flood warning, and can miss dammed or managed rivers.</li>
            <li><b>Check climate migration.</b> We baked the World Bank Groundswell 1/8° spatial population &amp; migration projections (CIESIN/CIDR, 2030–2050) for all 112 modelled countries. For the nearest populated 1/8° cell (falling back up to ~0.6° when a harbor/mountain cell has under 1,000 people) we compare projected population with climate impacts to a no-climate SSP population: positive = climate in-migration hotspot, negative = out-migration hotspot. Country totals follow Groundswell&apos;s method (average total in-migration across four crop/water/climate model runs). Our SSP1-2.6 / SSP2-4.5 / SSP3-7.0 / SSP5-8.5 controls are mapped onto Groundswell&apos;s scenario combinations; for the 90 countries from the 2021 release that lacked the optimistic RCP2.6+SSP2 scenario, the low-emissions slot uses the Climate-friendly RCP2.6+SSP4 scenario as a proxy. Groundswell models internal movement only, does not trace origin→destination, and ends at 2050, so later years show the 2050 projection. For cross-border pressure, we combine Groundswell origin-country totals with UN DESA International Migrant Stock 2024 bilateral diaspora shares to compute corridor-weighted inbound and outbound ceilings (see above). Countries outside Groundswell get no invented internal number — instead they get the inbound corridor proxy alongside global context.</li>
            <li><b>Check extreme weather and tipping points.</b> A separate <b>Extreme Weather Index</b> (65% weighted blend + 35% worst component) combines: extreme heat; a wildfire-weather proxy (34% heat + 40% SPEI-12 aridity + 14% dry-spell length + 12% low rainfall — not an ignition, fuel or wind model); extreme rainfall; tropical-cyclone exposure from CHAZ 0.5° annual exceedance probabilities (historical 1951–2014 and SSP2-4.5 2035–2064, the only projection in that archive; a small disclosed warming-level adjustment is applied); and an <b>AMOC collapse watch</b> for Europe, the North Atlantic and the US Northeast coast. AMOC collapse before 2100 is assessed by IPCC AR6 as unlikely but not ruled out (medium confidence); the watch is a low-likelihood, high-impact score, not a probability. Threshold-crossing dates are found by scanning the selected pathway year-by-year from 2025 to 2100 for each tracked physical threshold, with p90/p10 model-tail years shown alongside. The same Extreme Weather Index is baked at 0.5° for the global map layer (AMOC region mask approximated on the map) and can be played as a 2025–2100 timeline movie alongside Heat, Drying, Rain flood, Screwed Index and Migration layers.</li>
            <li><b>Check sea level and coastal exposure.</b> IPCC AR6 WGI global-mean sea-level projections (medium confidence, relative to 1995–2014) via NASA's Sea Level Change Portal are interpolated by year. Coastal exposure uses global sea level, point elevation, approximate coast distance and WRI's coastal flood score; it is deliberately conservative and applies only within 50 km of the coast and at ≤50 m elevation.</li>
            <li><b>Weigh the evidence.</b> Pillars are scored, combined, compared across all four emissions futures to 2100, written into plain English, and linked to sources and actions. The full research trail and any failed lookups are shown in the Receipts section.</li>
          </ol>

          <h3>4. Why global sea level is used for coastal exposure</h3>
          <p>
            Local sea-level projections vary by region because of ocean dynamics, land motion and gravitational effects; some places see more, some less. AR6's regional dataset is not fetched live here, so the coastal card uses the global mean projection plus local elevation and distance, and says so. That makes it a screening flag, not a property-level flood map. Low-likelihood, high-impact ice-sheet outcomes could raise 2100 sea level much further (close to 1.6 m under SSP5-8.5).
          </p>

          <h3>5. What this cannot see</h3>
          <ul className="limits-list">
            <li><b>Local flood protection and topography.</b> Dikes, sea walls, storm drains, subsidence, basement depth and street elevation are invisible at this scale. A coarse elevation can make a safe neighborhood look exposed, or a vulnerable one look safe.</li>
            <li><b>Pluvial (street) flooding and wildfire.</b> Rainfall extremes are projected, but urban flash floods depend on drainage and impervious surfaces. Wildfire weather is a temperature/drought/dry-spell proxy — not an ignition, fuel-load or wind model, and not a wildfire forecast.</li>
            <li><b>Who you are.</b> Income, insurance, health, housing quality, governance and discrimination decide how much a hazard actually hurts. The physical index deliberately excludes them — a high score in a rich city with strong institutions is not the same lived experience as the same score in a poor one.</li>
            <li><b>Single years and surprises.</b> Each future value is a 20-year average under a scenario, not a forecast for one year. Medians can look mild next to a single hot summer; the report therefore shows the 90th-percentile hot tail and recent observed heat, but natural variability, tipping points, pandemics and policy shocks are not predicted here.</li>
            <li><b>Migration data gaps.</b> Groundswell covers 112 low- and middle-income countries only — high-income countries, the Middle East and many small island states are not modelled — and it measures internal climate migration, not cross-border immigration. Its horizon is 2050, it covers slow-onset drivers rather than sudden disasters, and it says nothing about who moves where. A local hotspot is a relative population signal, not a count of people arriving on a particular street. The cross-border corridor proxy is an upper-bound thought experiment using fixed 2024 UN DESA diaspora shares — not a border-crossing forecast.</li>
            <li><b>Grid scale.</b> The global indicators sit on a 0.25° grid (~25 km) sampled at 0.5° (~50 km). Mountains, coastlines and microclimates are smoothed. City-level elevation, coast distance and migration cells are approximate.</li>
          </ul>

          <h3>6. Why the tone is blunt</h3>
          <p>
            Because polite hedging has not exactly produced emergency-speed action. But the fear is only a door-opener: every alarming sentence in your report is tied to a number above, and every report ends with actions that change the outcome. The point is not to convince you that everything is hopeless — it is to show you, with evidence, how much of the future is still a choice. The difference between rapid cuts and very high emissions is enormous, and it is decided in this decade.
          </p>

          <div className="modal-callout">
            <ShieldAlert size={18} />
            <p>
              <b>Not advice.</b> This is an educational screening tool. Do not use it as the sole basis for property, insurance, medical, relocation or evacuation decisions. For local decisions, consult municipal flood maps, emergency management, health authorities and local experts.
            </p>
          </div>

          <h3>Data sources</h3>
          <div className="source-links">
            {[
              ['World Bank Climate Change Knowledge Portal — CMIP6 downscaled projections (NEX-GDDP-CMIP6)', 'https://climateknowledgeportal.worldbank.org/'],
              ['NASA NEX-GDDP-CMIP6 — Thrasher et al. (2022), Scientific Data', 'https://doi.org/10.7917/OFSG3345'],
              ['WRI Aqueduct 4.0 water risk indicators', 'https://www.wri.org/aqueduct'],
              ['IPCC AR6 WGI sea-level projections via NASA Sea Level Change Portal', 'https://sealevel.nasa.gov/ipcc-ar6-sea-level-projection-tool'],
              ['Copernicus GloFAS v4 via Open-Meteo Flood API', 'https://open-meteo.com/en/docs/flood-api'],
              ['Open-Meteo Elevation API (Copernicus DEM 90 m)', 'https://open-meteo.com/en/docs/elevation-api'],
              ['Open-Meteo Historical Weather API — recent observed daily max temperature (ERA5 / best-match reanalysis)', 'https://open-meteo.com/en/docs/historical-weather-api'],
              ['UN DESA International Migrant Stock 2024 — bilateral destination-origin matrix', 'https://www.un.org/development/desa/pd/content/international-migrant-stock'],
              ['IPCC AR6 WGIII — Mitigation of Climate Change', 'https://www.ipcc.ch/report/ar6/wg3/'],
              ['World Bank Groundswell — internal climate migration projections (SEDAC, 1/8°)', 'https://sedac.ciesin.columbia.edu/data/set/climmig-groundswell-pop-mig-proj-1-8-ssps-rcps-2010-2050'],
              ['CHAZ tropical-cyclone hazard (World Bank CCKP, 0.5°)', 'https://climateknowledgeportal.worldbank.org/'],
              ['IPCC AR6 WGI — AMOC assessment and extreme-event projections', 'https://www.ipcc.ch/report/ar6/wg1/'],
              ['Groundswell Part II — Acting on Internal Climate Migration', 'https://openknowledge.worldbank.org/entities/publication/2c9150df-52c3-58ed-9075-d78ea56c3267'],
              ['Natural Earth — boundaries and populated places', 'https://www.naturalearthdata.com/'],
            ].map(([label, url]) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                {label} <ExternalLink size={13} />
              </a>
            ))}
          </div>
          <div className="modal-foot">Data vintage: CCKP CMIP6 archive (2023+) · CHAZ 0.5° · UN DESA International Migrant Stock 2024 · Aqueduct 4.0 (2023) · IPCC AR6 (2021) · Open-Meteo historical archive (fetched at query time). Tool built December 2026.</div>
        </div>
      </div>
    </div>
  );
}
