#!/usr/bin/env python3
"""Bake CCKP local-relative indicators to the 0.5° lattice.

Inputs : data/manifest_local_relative.json + data/raw/cckp/lr/*.nc
Outputs:
  data/baked/local_relative_0p5.bin        int16 quantised slices (360x720, row 0 = south, -32768 missing)
  server/data/local_relative_manifest.json metadata with slice offsets, scales, definitions
  server/data/local_relative_baseline.json small baseline summary per variable? (kept in archive)
"""
import json
import os
import time

import netCDF4 as nc
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "lr")
MANIFEST_IN = json.load(open(os.path.join(ROOT, "data", "manifest_local_relative.json")))
OUT = os.path.join(ROOT, "server", "data", "local_relative_0p5.bin")
MAN_OUT = os.path.join(ROOT, "server", "data", "local_relative_manifest.json")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
VARS = ["tx95p", "wsdi", "r95p", "gsl", "fd"]


def load(item, is_anomaly):
    path = os.path.join(RAW, os.path.basename(item["rel"]))
    d = nc.Dataset(path)
    vnames = [k for k in d.variables if k.startswith(("climatology-", "anomaly-"))]
    arr = np.ma.filled(d.variables[vnames[0]][0], np.nan).astype(np.float32)
    d.close()
    assert arr.shape == (721, 1440), (path, arr.shape)
    sub = arr[1::2, 1::2].astype(np.float32)
    assert sub.shape == (360, 720)
    return sub


items = {(it["v"], it["scenario"], it["period"]): it for it in MANIFEST_IN["items"]}
offset = 0
manifest = {
    "dataset": MANIFEST_IN["dataset"],
    "sourceUrl": MANIFEST_IN["sourceUrl"],
    "doi": MANIFEST_IN["doi"],
    "licence": MANIFEST_IN["licence"],
    "grid": {"nlat": 360, "nlon": 720, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "baseline": "1995-2014",
    "periods": PERIODS,
    "scenarios": SCENARIOS,
    "note": "Local-relative indicators complement absolute danger thresholds. CCKP future files are anomalies relative to local 1995–2014; absolute projection = baseline median + anomaly median, with day-count variables clamped to 0–365 days and precipitation to >=0. 0.5° values are subsampled from the 0.25° ensemble median (consistent with the existing climate archive).",
    "vars": {},
}
fout = open(OUT, "wb")
t0 = time.time()


def store(arr):
    global offset
    out = np.full(360 * 720, -32768, dtype="<i2")
    valid = np.isfinite(arr)
    if valid.any():
        vmin = float(np.nanmin(arr[valid]))
        vmax = float(np.nanmax(arr[valid]))
        if vmax - vmin < 1e-6:
            vmax = vmin + 1e-6
        scale = (vmax - vmin) / 32000.0
        q = np.rint((arr[valid] - vmin) / scale).astype(np.int32)
        q = np.clip(q, 0, 32000).astype(np.int16)
        out[valid.ravel()] = q
        meta_vmin, meta_vmax, meta_scale = vmin, vmax, scale
    else:
        meta_vmin = meta_vmax = meta_scale = None
    if offset % 4:
        pad = 4 - (offset % 4)
        fout.write(b"\x00" * pad)
        offset += pad
    raw = out.tobytes()
    meta = {"offset": offset, "nbytes": len(raw), "zero": meta_vmin, "scale": meta_scale,
            "min": meta_vmin, "max": meta_vmax, "missing": -32768}
    fout.write(raw)
    offset += len(raw)
    return meta


for var in VARS:
    base = load(items[(var, "baseline", "1995-2014")], False)
    if var in ("tx95p", "wsdi", "r95p", "gsl", "fd"):
        base = np.clip(base, 0.0, 365.0 if var != "r95p" else None)
    vm = {"label": MANIFEST_IN["variables"][var]["label"],
          "units": MANIFEST_IN["variables"][var]["units"],
          "baselineNote": MANIFEST_IN["variables"][var]["baselineNote"],
          "slices": {}}
    vm["slices"]["baseline|median"] = store(base)
    print(f"stored lr {var} baseline mean={np.nanmean(base):.1f}", flush=True)
    for sc in SCENARIOS:
        for period, pkey in PERIODS.items():
            anom = load(items[(var, sc, period)], True)
            arr = base + anom
            if var in ("tx95p", "wsdi", "gsl", "fd"):
                arr = np.clip(arr, 0.0, 365.0)
            elif var == "r95p":
                arr = np.clip(arr, 0.0, None)
            vm["slices"][f"{sc}|{pkey}|median"] = store(arr)
    manifest["vars"][var] = vm
    print(f"stored lr {var} [{time.time()-t0:.1f}s]", flush=True)

fout.close()
json.dump(manifest, open(MAN_OUT, "w"), indent=1)
print("local-relative archive bytes", offset, "slices", sum(len(v["slices"]) for v in manifest["vars"].values()))
