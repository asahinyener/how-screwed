# climate_0p25.bin is not in git

`server/data/climate_0p25.bin` (124 MB) is over GitHub's 100 MB file limit, so it is left out and ignored.

**You need it only to** run `scripts/bake_tiles.py` or `scripts/bake_fields.py`, to run `scripts/test_fields.mjs`,
or to get full accuracy from versions older than `climate_tiles_*.bin`. Those versions still start without it,
but fall back to the coarser 0.5° data. The current app reads `climate_tiles_*.bin` and does not need it.

**Recreate it** (several GB of free downloads, then about 4 minutes; Python with netCDF4, numpy and requests):

```bash
python scripts/download_cckp.py            # core variables
python scripts/download_hi.py              # hi35, hi39
python scripts/download_local_relative.py  # tx95p, wsdi, r95p, gsl, fd
python scripts/bake_climate_0p25.py        # writes the .bin and its manifest
```

Source: World Bank CCKP, NASA NEX-GDDP-CMIP6 medians on the native 0.25° grid.
Original file: 124,175,457 bytes, SHA-256 `667f7654249fd2ba1c366ee4662a325f0d9b05c684ed66685f1e58cd1c272136`.
