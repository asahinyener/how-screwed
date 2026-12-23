# Architecture

```
public datasets ──scripts/bake_*──▶ server/data, data/baked ──▶ server/ ──/api/place──▶ src/ (one place)
                                └─▶ public/fields ─────────────────static files──────▶ src/ (the globe)
```

Heavy work happens once, in the bake scripts. The server only looks things up, and the browser does the drawing.

## One place, step by step

1. `src/App.tsx` asks `/api/place?lat=&lon=`.
2. `server/place.js` collects everything for that point: climate grids (`grid.js`, `climateTiles.js`), recent weather
   (`observed.js`), sea level (`regionalSlr.js`, `lowland.js`), rivers and water (`aqueduct.js`), disasters
   (`historicalDisasters.js`), and scores it with `scoring.js`.
3. The answer holds **every year and all four futures**, so moving the slider needs no more requests.
4. `shared/story.js` turns the numbers into the headline, daily-life facts, reasons and timeline. The panel
   (`src/ui/Panel.tsx`) and the video (`src/lib/clip.ts`) use the same functions, so they always agree.

## Where things are

| Path | What |
|---|---|
| `src/ui/` | Main app: globe, close-up, panel, search, video studio, evidence and licence pages |
| `src/ideas/` | The five pages `/today`, `/summers`, `/home`, `/town`, `/scorecard`, with their server part in `server/ideas.js` |
| `src/lib/` | Map colouring (`fields.ts`), video (`clip.ts`, `stills.ts`, `spread.ts`), language and formatting |
| `src/components/`, `src/styles.css` | The full dossier, an older part loaded only when opened |
| `src/i18n/` | One file per language, keyed by the English sentence |
| `shared/` | `story.js` (sentences and reasons), `ideas.js` (sums for the idea pages), `i18n.js`, `site.js` (contact, licence) |
| `server/index.js` | All routes |
| `server/scoring.js` | The danger score. **Mirrored in `scripts/scoring.py` and `scripts/bake_fields.py`** |
| `server/openMeteo.js` | The one gate to Open-Meteo. It keeps us inside the free limits, so never call the service around it |
| `server/research.js`, `synthesize.js` | The dossier's report. Older and larger than the rest |
| `deploy/` | Docker Compose and Caddy for a small server |

## Common changes

| To change | Edit | Then |
|---|---|---|
| A sentence | `shared/story.js` or the component | Update `src/i18n/*.json`, `npm run test:i18n` |
| A scoring rule | `server/scoring.js` and both Python mirrors | `npm run bake:map`, `npm run bake:geotiff`, `npm run test:offline` |
| Add a language | `LANGS` in `shared/i18n.js`, new file in `src/i18n/` | `npm run test:i18n` |
| Add a page | Component plus one line in `src/main.tsx` | Add a flow in `scripts/test_browser.mjs` |

## Settings

`PORT` (8787), `CACHE_DIR` (`server/cache`), `PUBLIC_URL` (needed for link previews), `RATE_LIMIT_PER_MIN` (600, 0 turns
it off), `TRUST_PROXY` (`false` when not behind a proxy).

## Data files

- `data/baked/*.bin` (310 MB) come from the GitHub release through `npm run fetch-data`.
- `server/data/` is in git. `climate_0p25.bin` is not; only rebuilding data needs it. See
  [CLIMATE_0P25.md](../server/data/CLIMATE_0P25.md).
- Raw downloads go to `data/raw/` and validation output to `validation/`. Neither is in git.

## Rebuild the data

Only needed to change the data. The results are already in the repo or the release.

```bash
uv venv .venv && uv pip install --python .venv/bin/python numpy netCDF4 scipy shapely requests pillow
```

| Data | Scripts, in order |
|---|---|
| Core climate grids | `download_cckp.py`, `download_hi.py`, `bake_grids.py`, `bake_hd30.py`, `bake_heat_0p25.py`, `bake_climate_0p25.py`, `bake_tiles.py` |
| Globe and GeoTIFFs | `npm run bake:map`, `npm run bake:geotiff` |
| Coasts and borders | `bake_geo.py`, `rebake_coast.py`, `bake_country_grid.py`, `bake_local_geo.py` |
| Heat since 1950 | `bake_era5_heat.py`, `bake_watch_cities.mjs`, `bake_scorecard.mjs` |
| Sea | `download_regional_slr.py`, `bake_regional_slr.py`, `bake_coastal_context.py` |
| Rivers and water | `bake_water.py`, `bake_river.py`, `bake_aqueduct_places.py`, `bake_open_meteo.mjs` |
| Hurricanes and extremes | `bake_chaz.py`, `bake_extreme.mjs` |
| Disasters since 2020 | `download_historical_disasters.py`, `bake_historical_disasters.py` |
| People and migration | `download_population.py`, `bake_population.py`, `download_groundswell.py`, `bake_groundswell.py`, `rebake_groundswell_grid.py`, `download_unmig.py`, `bake_crossborder.py` |

Each script's header says what it reads and writes.

## Known rough edges

- `server/synthesize.js` (about 2,400 lines) should be split by dossier chapter.
- The dossier has its own components and stylesheet, separate from the main app's.
- The score lives in JavaScript and Python. Tests catch a mismatch, but one source would be better.
