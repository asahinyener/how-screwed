# Launch film

A 20-second film built by script: real satellite photos, our own numbers, and a soundtrack made with arithmetic.

```sh
./launch/make.sh         # wide 1920×1080 and tall 1080×1920, about five minutes
./launch/make.sh wide    # only one of them
```

Films go to `~/Videos/how-cooked-launch`, downloads to `~/.cache/how-cooked-launch` (change with `OUT` and `WORK`). Neither belongs in git.

## Change it

Everything is in `config.py`:

- `ADDRESS`: the web address on the last card. Empty means no address is shown.
- `SHOTS`, `QUICK` (each with its place, number and paint), `QUESTION`, `LOGO`, `TAGLINE`: places, words and times. The sound follows the times by itself.
- `PLACES`: which point the numbers are for, and the centre and zoom of the photo. After moving a photo, delete its files in `WORK/photo`, `WORK/terrain` and `WORK/data`.
- `PATHWAY`, `YEAR`, `WORLD`: the future shown. Change them together.

The film reads its numbers from `numbers.json`, not from the live app. After changing a place, a number or the pathway, start the app (`npm start`, or set `API=…/api/place`) and run `cd launch && ../.venv/bin/python fetch.py --numbers`. It asks for each place until recent weather is loaded and two answers in a row agree.

To look at stills without a full render: `cd launch && ../.venv/bin/python render.py wide 0 600 30 /some/folder`.

## What is shown

`numbers.json` lists every number with its API field. All are for the 2.7°C world. The paint sits only on what the number is about:

- **A once-in-a-century flood, every N years** (`floodYears`): how often the sea reaches the height of an old 1-in-100-year flood. Painted: land below that height and connected to the sea.
- **km² in reach of a severe sea flood** (`floodKm`): land below a 1-in-100-year flood plus sea-level rise, within 10 km of the centre. The picture shows more than that circle. In Ho Chi Minh City dark blue is 2026 and bright blue is added by 2070.
- **Days above 35 or 40°C** (`hd35`, `hd40`): built-up areas. The colour gets stronger with the days added since about 2000.
- **Nights that stay above 20°C** (`tr`): the same areas at night. The night look is drawn over a daytime photo.
- **Days in a row without real rain** (`cdd`): the longest dry spell of a year, with less than 1 mm a day. Painted on farmland.
- **Globe**: our heat danger score, drawn where it is above about 50. The last map period is labelled 2090.

Sea walls and dikes are not counted. The photos are from 2016. No hurricane data is used: in hurricane regions the app's flood frequency depends on it, so `floodYears` is only used for places outside them.

## Sound

`sound.py` makes all of it: drops, ticks, air and tones. It uses no samples and no existing music.

## Credits

- Photos: [EOxCloudless](https://cloudless.eox.at) 2016 by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2016, CC BY 4.0. Later years have a non-commercial licence; do not switch to them.
- Climate data: World Bank CCKP, NASA NEX-GDDP-CMIP6, IPCC AR6, Kirezci et al.
- Terrain: Mapzen/AWS Terrain Tiles. Towns, farmland and water: © OpenStreetMap contributors, through OpenFreeMap.
- Type: Instrument Serif, SIL Open Font Licence.

## Text for the post

1. San Francisco's once-in-a-century sea flood could come every year by 2070.
   Phoenix could have 103 days a year above 40°C (104°F).
   What about your place? Type it in and see every year to 2100.

2. I built a map that shows what climate change could do to the place you live, year by year. Free, no account, sources included. How cooked is your place?

3. We talk about 2.7°C as if it were a number. This is what it could look like from above, in ten cities. Then look up your own.
