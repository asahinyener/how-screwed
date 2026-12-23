#!/usr/bin/env python3
"""Bake native 0.25° CCKP / NEX-GDDP-CMIP6 heat-day grids into a compressed point-lookup archive.

Why: the core 0.5° archive was made by taking every other point from the 0.25° grid. For cities
near a 0.5° cell boundary (e.g. Konya, 37.877N 32.473E) that can select a much cooler/higher
neighbouring 0.25° cell and severely understate extreme-heat days (days >=35/40°C). This archive
keeps the native 0.25° hd30/hd35/hd40 fields (median, p10, p90) for bilinear point sampling.

Source: World Bank CCKP CMIP6 x0.25 multi-model ensemble (NASA NEX-GDDP-CMIP6; CC0 / CMIP6 terms).
Outputs:
  server/data/heat_0p25.bin          zlib-compressed uint16 slices (scale 0.01, 65535 = missing)
  server/data/heat_0p25_manifest.json grid metadata, slice offsets/lengths
Run: .venv/bin/python scripts/bake_heat_0p25.py
"""
import json
import os
import time
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed

import netCDF4 as nc
import numpy as np
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
MANIFEST_IN = os.path.join(ROOT, "data", "manifest_cckp.json")
OUT_BIN = os.path.join(ROOT, "server", "data", "heat_0p25.bin")
OUT_MAN = os.path.join(ROOT, "server", "data", "heat_0p25_manifest.json")
BASE_URL = "https://wbg-cckp.s3.amazonaws.com/"
VARS = ("hd30", "hd35", "hd40")
PERIOD_KEYS = {"1995-2014": "baseline", "2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
SCENARIOS = ("ssp126", "ssp245", "ssp370", "ssp585")
PCTS = ("median", "p10", "p90")
SCALE = 0.01
MISSING = 65535


def raw_path(item):
    return os.path.join(RAW, item["key"].replace("data/cmip6-x0.25/", ""))


def fetch(item):
    dest = raw_path(item)
    if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
        return "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(BASE_URL + item["key"], stream=True, timeout=120) as r:
                r.raise_for_status()
                tmp = dest + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
                os.replace(tmp, dest)
            return "ok"
        except Exception as e:
            if attempt == 3:
                return f"ERR {e}"
            time.sleep(2 + attempt * 3)


def main():
    manifest_in = json.load(open(MANIFEST_IN))
    items = [x for x in manifest_in if x.get("v") in VARS]
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=12) as ex:
        statuses = [f.result() for f in as_completed([ex.submit(fetch, x) for x in items])]
    bad = [s for s in statuses if str(s).startswith("ERR")]
    if bad:
        raise SystemExit(f"download failed: {bad[:3]}")
    print(f"raw heat grids ready ({len(items)} files, {time.time()-t0:.1f}s)", flush=True)

    manifest = {
        "version": 1,
        "grid": {"nlat": 721, "nlon": 1440, "lat_min": -90.0, "lon_min": -180.0, "res": 0.25},
        "source": "World Bank CCKP CMIP6 x0.25 ensemble-all / NASA NEX-GDDP-CMIP6 (hd30, hd35, hd40); CC0 / CMIP6 terms",
        "encoding": {"dtype": "uint16-le", "scale": SCALE, "missing": MISSING, "compression": "zlib"},
        "vars": {v: {"label": v, "slices": {}} for v in VARS},
    }
    slices = []
    for item in items:
        sc = "baseline" if item["ds"] == "ensemble-all-historical" else item["ds"].replace("ensemble-all-", "")
        if sc not in ("baseline",) + SCENARIOS:
            continue
        period = PERIOD_KEYS[item["period"]]
        pct = item["pct"]
        key = f"baseline|{pct}" if sc == "baseline" else f"{sc}|{period}|{pct}"
        slices.append((item["v"], key, item, sc, period, pct))
    slices.sort(key=lambda x: (VARS.index(x[0]), (["baseline"] + list(SCENARIOS)).index(x[3]), ["2090", "2070", "2050", "2030", "baseline"].index(x[4]), PCTS.index(x[5])))

    offset = 0
    with open(OUT_BIN, "wb") as fout:
        for n, (var, key, item, sc, period, pct) in enumerate(slices, 1):
            ds = nc.Dataset(raw_path(item))
            vname = [k for k in ds.variables if k.startswith(("climatology-", "anomaly-"))][0]
            arr = np.ma.filled(ds.variables[vname][0], np.nan).astype(np.float32)
            ds.close()
            assert arr.shape == (721, 1440), (raw_path(item), arr.shape)
            valid = np.isfinite(arr)
            q = np.full(arr.size, MISSING, dtype=np.uint16)
            q[valid.ravel()] = np.rint(np.clip(arr[valid], 0.0, 365.0) / SCALE).astype(np.uint16)
            comp = zlib.compress(q.astype("<u2").tobytes(), 9)
            manifest["vars"][var]["slices"][key] = {
                "offset": offset, "clen": len(comp), "nbytes": q.size * 2,
                "scale": SCALE, "missing": MISSING, "min": float(np.nanmin(arr)) if valid.any() else None,
                "max": float(np.nanmax(arr)) if valid.any() else None,
            }
            fout.write(comp)
            offset += len(comp)
            if n % 25 == 0 or n == len(slices):
                print(f"stored {n}/{len(slices)} slices — {os.path.getsize(OUT_BIN)/1e6:.1f} MB [{time.time()-t0:.0f}s]", flush=True)

    json.dump(manifest, open(OUT_MAN, "w"), indent=1)
    print(f"wrote {OUT_BIN} ({os.path.getsize(OUT_BIN)/1e6:.1f} MB) + manifest; elapsed {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
