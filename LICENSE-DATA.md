# Data licence

The code is under the MIT licence (see `LICENSE`). This file covers the data and texts.

**Made by us: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).** This covers our danger scores and layers
(`public/data`, `public/fields`) and our texts. You may use, change and sell them if you give credit:

> How Cooked? (CC BY 4.0), based on data from the World Bank Climate Change Knowledge Portal, NASA, WRI Aqueduct and IPCC AR6. Modified.

**Not covered:**

- **The `storm` and `overall` layers.** They contain CHAZ hurricane data for which we have found no clear licence.
  Do not assume you may reuse them. Ask cookedhow@gmail.com for the current state.
- **Data from others in this repository** (`server/data`, `data/reference` and similar). Each source keeps its own
  licence and credit line. All of them are listed below.
- **Country names in `server/data/crossborder_manifest.json`** come from lukes/ISO-3166 and are CC BY-SA 4.0.
- **Fonts** are under the SIL Open Font License 1.1 (see `server/fonts/LICENSE`).

**Running your own copy:** the free Open-Meteo weather service is for non-commercial use only. A commercial site needs a
paid Open-Meteo plan.

Questions or a missing credit: cookedhow@gmail.com

## Data in the files we ship

Commercial use is allowed and there is no share-alike unless stated.

| Source | Licence | Verified at | Credit to show | Our files |
|---|---|---|---|---|
| CMIP6 0.25° climate projections, World Bank Climate Change Knowledge Portal (CCKP) | CC BY 4.0 | Yes: [World Bank catalogue 0042297](https://datacatalog.worldbank.org/search/dataset/0042297), [licence terms](https://datacatalog.worldbank.org/public-licenses) | "World Bank Climate Change Knowledge Portal, CMIP6 0.25-degree, doi:10.57966/b54h-7s87 (CC BY 4.0), modified" | `public/data` and `public/fields`: `heat`, `dry`, `wet`, `fire`, `flood`, `overall`. `server/data`: `climate_tiles*`, `climate_0p25*`, `heat_0p25*`, `cckp_manifest.json`, `local_relative*`, `analogues.json`, `extreme*`, `symptoms_events.json`. Also `data/baked/*.bin`, `public/data/evidence.json`, `scorecard.json` |
| NASA NEX-GDDP-CMIP6 (origin of the above) | CC0 since September 2022 (earlier CC BY-SA 4.0) | Yes: [AWS registry](https://registry.opendata.aws/nex-gddp-cmip6/) | Not required. Suggested: "NASA NEX-GDDP-CMIP6, Thrasher et al. 2022, doi:10.1038/s41597-022-01393-4" | Same files |
| ERA5 0.25° yearly records 1950–2025, through CCKP | CC BY 4.0 | Yes: [World Bank catalogue 0065626](https://datacatalog.worldbank.org/search/dataset/0065626); ERA5 itself CC BY at [Copernicus](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels) | "World Bank CCKP, ERA5 0.25-degree, doi:10.57966/128g-6s70 (CC BY 4.0). Contains modified Copernicus Climate Change Service information 2026" (second sentence is the usual Copernicus form; wording not verified) | `era5_heat.bin`, `era5_heat.json`, `era5_heat_mask.bin`, `public/data/scorecard.json`, `watch_cities.json` |
| CHAZ hurricanes, through CCKP | **Unknown** | Not verified. [ISIMIP's CHAZ tracks](https://data.isimip.org/10.48364/ISIMIP.808980), a different product, are non-commercial (verified) | "CHAZ, Lee et al. 2018, doi:10.1002/2017MS001186, through World Bank CCKP" | `chaz_0p5.bin`, `chaz_manifest.json`, `extreme*`, `symptoms_events.json`; `storm` and `overall` in `public/data` and `public/fields` |
| WRI Aqueduct 4.0 | CC BY 4.0 | Yes: [service licence text](https://www.arcgis.com/home/item.html?id=c784f4ebddaf43c8b816612fb62e7e5b) | "Aqueduct 4.0, World Resources Institute (CC BY 4.0), doi:10.46830/writn.23.00061, modified" | `aqueduct_places.json`, `water_0p25.npz`, `river_0p25.npz`; `water`, `flood`, `overall` in `public/data` and `public/fields` |
| IPCC AR6 sea-level projections | CC BY 4.0 | Yes: [Zenodo 6382554](https://zenodo.org/records/6382554) | "Garner et al. 2021, IPCC AR6 Sea Level Projections, doi:10.5281/zenodo.6382554 (CC BY 4.0), modified" | `regional_slr_ar6.bin`, `regional_slr_manifest.json`, `data/reference/ar6_global_slr.json` (from Zenodo 5914709, not verified); `sea` layers |
| Extreme sea levels, Kirezci et al. | CC BY 4.0 | Yes: [figshare 25874179](https://doi.org/10.26188/25874179.v1) | "Kirezci et al., doi:10.26188/25874179.v1 (CC BY 4.0), modified" | `coastal_extremes.json`, `public/data/evidence.json` |
| Vertical land motion, Oelsmann et al. | CC BY 4.0 | Yes: [Zenodo 19830370](https://zenodo.org/records/19830370) | "Oelsmann et al., doi:10.5281/zenodo.19830370 (CC BY 4.0), modified" | `coastal_vlm.json` |
| River records, GloFAS v4 (Copernicus) through Open-Meteo | CC BY 4.0 from Open-Meteo; [CEMS-FLOODS licence](https://ewds.climate.copernicus.eu/licences/cems-floods) underneath: free reuse and adaptation with credit | Yes, both ([Open-Meteo](https://open-meteo.com/en/licence)) | "Contains modified Copernicus Emergency Management Service information 2026", plus "Weather data by Open-Meteo.com" linking there | `open_meteo_places.json` |
| Observed weather 2020 on, through Open-Meteo | CC BY 4.0 (the data) | Yes: [Open-Meteo](https://open-meteo.com/en/licence) | "Weather data by Open-Meteo.com" linking to open-meteo.com, near the data | `open_meteo_places.json`, `watch_cities.json`, `public/data/evidence.json` |
| Population: GPWv4 rev. 11 and SSP projections (CIESIN/SEDAC), through CCKP | CC BY 4.0 (GPW); SSP grids: any use with credit, no licence name | Yes, in NASA's catalogue records for [GPW](https://doi.org/10.7927/H4JW8BX5) and [SSP](https://doi.org/10.7927/m30p-j498) | "CIESIN, GPWv4 Revision 11; Jones & O'Neill 2020, doi:10.7927/m30p-j498; through World Bank CCKP" | `population_0p5.bin`, `population_manifest.json`, `symptoms_events.json`, `local_relative_events.json` |
| Groundswell climate migration | CC BY 4.0 | Yes, in NASA's catalogue record for [c5kq-fb78](https://doi.org/10.7927/c5kq-fb78) | "CIDR, CIESIN and World Bank 2023, Groundswell, doi:10.7927/c5kq-fb78 (CC BY 4.0), modified" | `groundswell_*`, `crossborder_manifest.json`, `symptoms_events.json` |
| UN migrant stock 2024 | CC BY 3.0 IGO | Partly: stated by the [DataHub copy we use](https://github.com/datasets/international-migrant-stock) | "United Nations, DESA, Population Division (2024), International Migrant Stock 2024 (CC BY 3.0 IGO)" | `crossborder_manifest.json` |
| Country names and codes, lukes/ISO-3166 | **CC BY-SA 4.0 (share-alike)** | Yes: [licence file](https://github.com/lukes/ISO-3166-Countries-with-Regional-Codes/blob/master/LICENSE.md) | Link to that repository | Country names in `crossborder_manifest.json` |
| World Bank indicators | CC BY 4.0 | Yes: [licence terms](https://datacatalog.worldbank.org/public-licenses). A few indicators have other owners; not checked one by one | "World Bank Open Data (CC BY 4.0)" | `country_axes.json`, `crossborder_manifest.json` |
| FAOSTAT food security | CC BY 4.0. Extra condition: not for promoting a commercial enterprise, no suggested endorsement | Yes: [FAO terms](https://www.fao.org/contact-us/terms/db-terms-of-use/en/) | "FAO. [year]. FAOSTAT: Suite of Food Security Indicators. Accessed [date]. https://www.fao.org/faostat/en/#data/FS. Licence: CC-BY-4.0" | `food_security.json` |
| Fire weather pilot, NASA NEX-GDDP-FWI | CC0 on the Zenodo record | Yes for [Zenodo 10433232](https://zenodo.org/records/10433232); the NASA portal the files came from was not verified | Suggested: "NASA NEX-GDDP-FWI (provisional)" | `fire_weather_0p5.bin`, `fire_weather_manifest.json` |
| Natural Earth | Public domain | Yes: [terms](https://www.naturalearthdata.com/about/terms-of-use/) | None. Optional: "Made with Natural Earth" | `places.json`, `countries*.geojson`, `lakes10.geojson`, `coast*`, `land_0p5.bin`, `country_grid_0p5.*`, `local_coastline.geojson`, `local_rivers.geojson`; `mask`, `land`, `places` in `public/fields`; outlines of every layer |

### Disaster list (`server/data/historical_disasters.json`, `public/fields/events.fld`)

| Source | Licence | Verified | Credit |
|---|---|---|---|
| EFFIS burnt areas (1,155 events) | CC BY 4.0 for EU-owned content | Yes: [EFFIS](https://forest-fire.emergency.copernicus.eu/about-effis/data-license) | "European Union, EFFIS (CC BY 4.0), modified" |
| GDACS (346) | Its terms page gives no licence and points to the European Commission notice, which is CC BY 4.0 for EU-owned content | Partly: [GDACS](https://www.gdacs.org/About/termofuse.aspx), [Commission](https://commission.europa.eu/legal-notice_en) | "GDACS, European Commission and United Nations" |
| NASA EONET (273) | NASA material is generally not under US copyright; no licence named for EONET | Partly: [NASA guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) | "NASA EONET" |
| NIFC fire perimeters (87) | US government data; no licence stated on the service | Not verified | "National Interagency Fire Center (NIFC)" |
| Hand-made records (7) | Facts, written by us, each linked to its source | Not applicable | The link in each record |

`home_facts.json` and `town_plans.json` are also facts in our own words with links; the linked pages keep their own copyright.

## Services called while the site runs

| Service | Data licence | Limits on use | Verified | Credit |
|---|---|---|---|---|
| Open-Meteo weather history, forecast, flood, elevation and place search (`server/openMeteo.js`, `server/ideas.js` and others) | CC BY 4.0. Below it: Copernicus (weather, elevation), GloFAS, national weather services, GeoNames (CC BY 4.0) | **Free service is non-commercial only**: 600 calls a minute, 5,000 an hour, 10,000 a day; abuse can be blocked. Paid plans allow commercial use; weather history needs Professional or higher | Yes: [licence](https://open-meteo.com/en/licence), [terms](https://open-meteo.com/en/terms), [pricing](https://open-meteo.com/en/pricing), [GeoNames](https://www.geonames.org/about.html) | "Weather data by Open-Meteo.com" (link), and "GeoNames" for place search |
| WRI Aqueduct on Esri's public service | CC BY 4.0 | None stated for this public layer; Esri's service terms not verified | Yes (data) | As above |
| OpenFreeMap map tiles | OpenStreetMap data: **ODbL, share-alike** for derived databases; OpenMapTiles design: CC BY 4.0 | Free, commercial use included, no guarantee | Yes: [OpenFreeMap](https://openfreemap.org/), [OpenStreetMap](https://www.openstreetmap.org/copyright), [OpenMapTiles](https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md) | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". Also needed in exported pictures and videos that show the map |
| EOxCloudless 2016 satellite photos (close-up map, share video, launch video), from `tiles.maps.eox.at` | **CC BY 4.0** for the 2016 mosaic only; the 2018 and later ones are non-commercial | Free, rate limited, no guarantee | Yes: [layer list](https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml), [EOX::Maps](https://maps.eox.at/) | "EOxCloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)"; we brighten and recolour them |
| AWS Terrain Tiles (map relief, sea-flood land) | Mixed national sources, mostly open, each wanting its own credit | None stated | Yes: [credit list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) | The full list there (ArcticDEM, Geoscience Australia, Austria, Canada, EU-DEM, ETOPO1, INEGI, LINZ, Kartverket, Environment Agency, USGS). "Terrain: Mapzen/AWS" alone is shorter than what they ask |

## Fonts and software

| Item | Licence | Verified |
|---|---|---|
| Bricolage Grotesque (`server/fonts`, npm), IBM Plex Mono, Instrument Serif (npm) | SIL Open Font License 1.1. Free to bundle and to use in images and videos; keep the licence file with the fonts; fonts cannot be sold alone | From `server/fonts/LICENSE` and the packages |
| Runtime npm packages, 130 including indirect ones | MIT 91, MPL-2.0 14, ISC 13, BSD 6, OFL 3, others permissive (MIT or Apache-2.0, 0BSD, Unlicense) 3 | From `package-lock.json` |

MPL-2.0 covers `@resvg/resvg-js` and `mediabunny`, both used unmodified. It asks only that changes to *those files* be shared,
so it does not affect the licence of our code. Nothing here is GPL or AGPL. Open-Meteo's server is AGPL, but we only call it.
