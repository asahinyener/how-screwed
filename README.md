# How Cooked?

**See what climate change does to the place you live, year by year to 2100.**

[Live site](https://92-5-35-66.sslip.io) · [Architecture](docs/ARCHITECTURE.md) · [Data and licences](LICENSE-DATA.md) · [cookedhow@gmail.com](mailto:cookedhow@gmail.com)

![Miami in 2070: heat, sea floods and storms painted on the real town map](docs/place.jpg)

Climate data is public but hard to read. This site turns it into one sentence about your town, a map of what is in danger,
and a short video you can send to a friend. Every number shows its reason and its source.

## What it does

- **Any place on land.** Search or tap the globe, drag the year, and compare four futures from 1.8°C to 4.4°C of warming.
- **Nine dangers.** Heat, rising sea, wildfire, drought, downpours, river floods, hurricanes, water stress, and disasters since 2020.
- **Close-up.** Each danger is painted on what it harms: fire on forests, drought on farmland, the sea on low streets.
- **Share videos.** Made on the visitor's own device, about their own place.
- **13 languages.** The evidence page and the five pages below are English only so far.
- **For specialists.** `/evidence` has the validation, known weak points, GeoTIFF downloads, a JSON API and embed code.

Five newer pages, not on the live site yet:

| Page | Question it answers |
|---|---|
| `/today` | How unusual is today's heat here, and when does it become normal? |
| `/summers` | How do my childhood summers compare with those of a child born now? |
| `/home` | What will this home's area go through before the loan is paid off? |
| `/town` | Does my city have a plan for the heat it will get? |
| `/scorecard` | How well would this method have predicted the past? |

| | |
|---|---|
| ![Paris on 12 August 2003, hotter than any day since 1950](docs/today.jpg) | ![Days above 30°C in Munich, 1950 to 2100](docs/summers.jpg) |

## Run it

You need Node.js 24 and about 1.5 GB of disk space.

```bash
git clone https://github.com/asahinyener/how-screwed.git
cd how-screwed
npm install
npm run fetch-data   # once: 310 MB of climate grids from the GitHub release
npm run build
npm start            # http://localhost:8787
```

While developing, `npm run dev` reloads on every change at http://localhost:5173. No API keys are needed.

## How it is built

| Part | Built with | Job |
|---|---|---|
| `src/` | React 19, TypeScript, MapLibre | The interface. Recolours the globe and makes the videos in the browser |
| `server/` | Node, Express 5 | Reads the climate grids and answers for one place at a time |
| `shared/` | Plain JavaScript | Sentences, translations and sums used by both sides |
| `scripts/` | Python and Node | Turn public datasets into small files, and run the tests |

It is designed for a very small server (1 GB of memory, an eighth of a CPU). Maps are ready-made files, playing the
century costs the server nothing, and results are cached. [ARCHITECTURE.md](docs/ARCHITECTURE.md) has the details and
explains where to make common changes.

## Test it

```bash
npm run typecheck
npm run test:offline   # numbers, map files and translations; no server needed
npm start              # then, in a second terminal:
npm run test:api       # calls live data services
npm run test:browser   # needs Google Chrome: layout, languages, accessibility, videos
```

GitHub runs the first two and the build on every push.

## Where the numbers come from

About 30 CMIP6 climate models (NASA, through the World Bank), ERA5 weather records, IPCC AR6 sea-level projections,
WRI Aqueduct, CHAZ hurricanes, and disaster records from EFFIS, GDACS and NASA.

**The 0–100 score is our own index, not a probability.** It has not been peer reviewed. Known limits: 25 km cells hide
differences within a city, sea walls are ignored, and hurricane surge is probably too low. More on
`/evidence`.

## Help and contact

Corrections, reviews and native-speaker checks of the translations are the most useful help. Open an issue or write to
cookedhow@gmail.com. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to make a change.

## Licence

Code: [MIT](LICENSE). Our danger layers and texts: CC BY 4.0, except the storm and overall layers
([details](LICENSE-DATA.md)). The free Open-Meteo service behind the weather lookups is for non-commercial use only.
