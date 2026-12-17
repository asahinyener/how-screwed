#!/usr/bin/env python3
"""Download and bake CCKP CMIP6 0.25° 'hd30' (days above 30°C) grids into a separate compact archive.

Why separate: the main 284 MB cckp_0p5.bin archive is published as a GitHub release asset.
Adding hd30 (days >30°C) makes temperate-city heat legible alongside >35°C days; keeping it in
its own small archive avoids forcing a full re-bake of all other variables. The runtime
server/grid.js reads slice metadata from server/data/cckp_manifest.json and picks the archive
named in each slice's 'archive' field.

Outputs:
  data/baked/hd30_0p5.bin              int16 grids (360x720, row 0 = 89.75°N? no: row 0 = south, same as main archive)
  server/data/cckp_manifest.json       merged vars.hd30
  data/manifest_cckp.json              hd30 entries merged for full-rebuild reproducibility
"""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import netCDF4 as nc
import numpy as np
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
OUT = os.path.join(ROOT, "data", "baked", "hd30_0p5.bin")
MANIFEST_RUNTIME = os.path.join(ROOT, "server", "data", "cckp_manifest.json")
MANIFEST_SOURCE = os.path.join(ROOT, "data", "manifest_cckp.json")
BASE = "https://wbg-cckp.s3.amazonaws.com/"

SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
BASE_PERIOD = "1995-2014"
PCTS = ["median", "p10", "p90"]
VAR = "hd30"


def key_for(ds, pct, period):
    return (
        f"data/cmip6-x0.25/{VAR}/{ds}/climatology-{VAR}-annual-mean_cmip6-x0.25_"
        f"{ds}_climatology_{pct}_{period}.nc"
    )


items = []
for pct in PCTS:
    items.append({"v": VAR, "ds": "ensemble-all-historical", "period": BASE_PERIOD, "pct": pct, "key": key_for("ensemble-all-historical", pct, BASE_PERIOD)})
for sc in SCENARIOS:
    for period in PERIODS:
        for pct in PCTS:
            ds = f"ensemble-all-{sc}"
            items.append({"v": VAR, "ds": ds, "period": period, "pct": pct, "key": key_for(ds, pct, period)})


def local_path(item):
    return os.path.join(RAW, item["key"].replace("data/cmip6-x0.25/", ""))


def fetch(item):
    dest = local_path(item)
    if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
        return item, "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(BASE + item["key"], stream=True, timeout=120) as r:
                r.raise_for_status()
                tmp = dest + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            os.replace(tmp, dest)
            return item, "ok"
        except Exception as e:
            if attempt == 3:
                return item, f"ERR {e}"
            time.sleep(2 + attempt * 3)


t0 = time.time()
with ThreadPoolExecutor(max_workers=8) as ex:
    futs = [ex.submit(fetch, it) for it in items]
    for fut in as_completed(futs):
        it, status = fut.result()
        if status.startswith("ERR"):
            raise SystemExit(f"download failed: {it['key']} {status}")
print(f"downloaded/checked {len(items)} hd30 files [{time.time()-t0:.0f}s]", flush=True)


def load_slice(item):
    ds_nc = nc.Dataset(local_path(item))
    vnames = [k for k in ds_nc.variables if k.startswith("climatology-")]
    if not vnames:
        vnames = [k for k in ds_nc.variables if k not in ("time", "lat", "lon", "crs")]
    arr = np.ma.filled(ds_nc.variables[vnames[0]][0], np.nan).astype(np.float32)
    ds_nc.close()
    assert arr.shape == (721, 1440), (local_path(item), arr.shape)
    sub = arr[1::2, 1::2]
    assert sub.shape == (360, 720), sub.shape
    return sub


os.makedirs(os.path.dirname(OUT), exist_ok=True)
manifest_runtime = json.load(open(MANIFEST_RUNTIME))
vm = {"label": "Days above 30°C", "units": "days/yr", "description": "Days per year with daily maximum temperature ≥ 30°C", "slices": {}}
offset = 0
with open(OUT, "wb") as fout:
    order = []
    for pct in PCTS:
        order.append(("baseline", pct, "baseline|" + pct, items[[i for i, x in enumerate(items) if x["ds"] == "ensemble-all-historical" and x["pct"] == pct][0]]))
    for sc in SCENARIOS:
        for period, pkey in PERIODS.items():
            for pct in PCTS:
                it = items[[i for i, x in enumerate(items) if x["ds"] == f"ensemble-all-{sc}" and x["period"] == period and x["pct"] == pct][0]]
                order.append((sc, pct, f"{sc}|{pkey}|{pct}", it))
    for sc, pct, slice_key, item in order:
        arr = load_slice(item)
        valid = np.isfinite(arr)
        if not valid.any():
            meta = {"offset": offset, "nbytes": arr.size * 2, "scale": 1.0, "zero": 0.0, "min": None, "max": None, "missing": "-32768", "archive": "hd30_0p5.bin"}
            fout.write(np.full(arr.size, -32768, dtype="<i2").tobytes())
            offset += arr.size * 2
        else:
            vmin, vmax = float(np.nanmin(arr)), float(np.nanmax(arr))
            if vmax - vmin < 1e-6:
                vmax = vmin + 1e-6
            scale = (vmax - vmin) / 32000.0
            q = np.full(arr.size, -32768, dtype=np.int32)
            q_valid = np.rint((arr[valid] - vmin) / scale).astype(np.int32)
            q[valid.ravel()] = q_valid
            raw = q.astype("<i2").tobytes()
            offset = (offset + 3) // 4 * 4
            pad = offset - fout.tell()
            if pad:
                fout.write(b"\x00" * pad)
            meta = {"offset": offset, "nbytes": len(raw), "scale": scale, "zero": vmin, "min": vmin, "max": vmax, "missing": "-32768", "archive": "hd30_0p5.bin"}
            fout.write(raw)
            offset += len(raw)
        vm["slices"][slice_key] = meta
        print("stored", slice_key, f"min={meta['min']:.2f} max={meta['max']:.2f} [{time.time()-t0:.0f}s]", flush=True)

manifest_runtime["vars"][VAR] = vm
json.dump(manifest_runtime, open(MANIFEST_RUNTIME, "w"), indent=1)

# Also add hd30 to the full-download manifest for reproducibility on a clean rebuild.
try:
    src = json.load(open(MANIFEST_SOURCE))
    src = [x for x in src if x.get("v") != VAR] + items
    json.dump(src, open(MANIFEST_SOURCE, "w"), indent=1)
except Exception as e:
    print("warning: could not merge into manifest_cckp.json:", e)

print("hd30 archive bytes", os.path.getsize(OUT), "elapsed", round(time.time() - t0, 1))
