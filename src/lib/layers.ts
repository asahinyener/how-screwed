import type { ComponentType } from 'react';
import { BellRing, CloudRain, Earth, Globe2, Sun, ThermometerSun, Users, Zap } from 'lucide-react';
import type { MapMode } from '../types';

export const LAYER_ICONS: Record<MapMode, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  land: Globe2,
  heat: ThermometerSun,
  dry: Sun,
  wet: CloudRain,
  extreme: Zap,
  migration: Users,
  inbound: Earth,
  symptoms: BellRing,
};

export const LAYER_INFO: Record<MapMode, { tab: string; title: string; what: string; source: string; caveat?: string }> = {
  land: {
    tab: 'Local hazard',
    title: 'Direct local physical hazard (land only)',
    what: 'Local heat, drying and rain-flood stress, blended 65% weighted average + 35% worst hazard. Place reports add water stress and coastal exposure — still local-only.',
    source: 'World Bank CCKP / NASA NEX-GDDP-CMIP6 downscaled 0.25° archive, baked to 0.5°.',
    caveat: 'Local physical hazard only — excludes basin water stress, coast, global systemic chain risk, ecosystem collapse and human toll. A low pixel here does not mean a place is insulated.',
  },
  heat: {
    tab: 'Heat',
    title: 'Heat stress',
    what: 'Days above 35°C and 40°C, humid-heat index days and tropical nights, plus the increase in >35°C days vs. 1995–2014.',
    source: 'CMIP6 multi-model median, 0.5° lattice.',
    caveat: 'Does not resolve urban heat islands or local topography; check the place reality check for observed heat.',
  },
  dry: {
    tab: 'Drying',
    title: 'Drying stress',
    what: '12-month SPEI drought index, longest annual dry spell and rainfall decline.',
    source: 'CMIP6 multi-model median, 0.5° lattice.',
  },
  wet: {
    tab: 'Rain flood',
    title: 'Rain-flood stress',
    what: 'Heaviest 5-day and 1-day rainfall and their increase relative to 1995–2014.',
    source: 'CMIP6 multi-model median, 0.5° lattice.',
    caveat: 'Pluvial street flooding and river management are not visible at this scale.',
  },
  extreme: {
    tab: 'Extreme',
    title: 'Extreme weather index',
    what: 'A second index: extreme heat, wildfire-weather proxy, extreme rainfall, CHAZ tropical cyclones and an AMOC collapse watch for Europe & the US Northeast coast.',
    source: 'CHAZ 0.5° via CCKP, CMIP6 indicators, IPCC AR6 WGI AMOC assessment.',
    caveat: 'Wildfire weather is a heat/drought/dry-spell proxy, not an ignition or fuel model. AMOC is a low-likelihood, high-impact watch score — not a probability.',
  },
  migration: {
    tab: 'Migration',
    title: 'Climate migration (internal)',
    what: 'Projected net climate-driven population change at 0.5°: blue = leaving sooner / arriving less, pink = in-migration relative to a no-climate world. 112 low- and middle-income countries, 2030–2050.',
    source: 'World Bank Groundswell 1/8° spatial population & migration projections (SEDAC), binned to 0.5°.',
    caveat: 'Internal movement inside countries only; rich countries are mostly not covered — see Into rich countries.',
  },
  symptoms: {
    tab: 'Symptoms',
    title: 'Global symptom pop-ups',
    what: 'Damage-threshold checklist plotted on the 0.5° world grid: dangerous heat (≥10 days ≥35°C/yr), humid killer heat (≥10 days feels ≥39°C/yr), oven-hot days (≥5 days ≥40°C/yr), severe drought (SPEI-12 ≤ −1.5), rain-flood whiplash (5-day rain ≥1.3× baseline & +15 mm), Extreme Weather Index ≥40/100, and Groundswell climate out-/in-migration hotspots (net −/+5% by 2050). Dots show hotspots; bubbles pop up when a threshold is first crossed as the timeline plays.',
    source: 'World Bank CCKP CMIP6 multi-model medians (0.5°), Extreme Weather Index archive (CHAZ + CMIP6 + IPCC AR6 AMOC watch), World Bank Groundswell 0.5° internal-migration grid.',
    caveat: 'Screening thresholds on ~50 km cells; crossing year is the first interpolated year where the median crosses, not an event date or forecast. Thresholds are absolute high-danger levels, so some temperate regions (e.g. the UK and Nordics on median SSP5-8.5) never cross any of the eight — blank does NOT mean safe; check the place dossier for systemic and human-toll risk. Grid-cell and land-area counts are not people counts. Groundswell is internal movement inside 112 countries only, covers 2050 and its SSP1-2.6 slice is sparse. Counts cover every land cell; map popups are a representative sample balanced across affected regions and crossing years (not cell-proportional). Checklist toggles filter what appears on the map.',
  },
  inbound: {
    tab: 'Into rich countries',
    title: 'Migration into rich countries',
    what: 'Whole-world corridor-weighted ceiling for high-income destinations as a share of 2024 population: each origin country’s projected internal climate migrants × existing 2024 UN DESA diaspora share in the destination.',
    source: 'World Bank Groundswell country totals + UN DESA International Migrant Stock 2024 + World Bank FY2024 income classification.',
    caveat: 'Upper-bound ceiling, NOT a forecast. Assumes every projected internal migrant could move abroad and fixed 2024 diaspora shares; ignores policy, cost, return and future corridors. Gulf states & Hong Kong show high shares because existing migrant stocks are already a large share of population.',
  },
};
