#!/usr/bin/env python3
"""Bake CHAZ tropical-cyclone annual exceedance probabilities (0.5°) to a compact int16 archive."""
import json, os, numpy as np, netCDF4 as nc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "chaz")
OUT = os.path.join(ROOT, "server", "data", "chaz_0p5.bin")
MAN = os.path.join(ROOT, "server", "data", "chaz_manifest.json")
VARS = ["tccat1", "tccat2", "tccat3", "tccat4", "tccat5", "tcts"]
PERIODS = [("hist", "chaz-ensemble-all-historical"), ("fut", "chaz-ensemble-all-ssp245")]
SCALE = 1e-4
slices = {}
off = 0
with open(OUT, "wb") as f:
    for v in VARS:
        for pkey, dsname in PERIODS:
            ds = nc.Dataset(os.path.join(RAW, f"{v}_{dsname}_median.nc"))
            vn = [k for k in ds.variables if k.startswith("aep-")][0]
            arr = np.ma.filled(ds.variables[vn][0], np.nan).astype(np.float64)
            ds.close()
            assert arr.shape == (360, 720), arr.shape
            valid = np.isfinite(arr)
            arr = np.where(valid, np.clip(arr, 0.0, 1.0), np.nan)
            # round to 4-decimal probability units (int16)
            q = np.full(arr.shape, -32768, dtype=np.int16)
            q[valid] = np.clip(np.rint(arr[valid] / SCALE), 0, 30000).astype(np.int16)
            raw = q.astype("<i2").tobytes()
            if off % 4:
                pad = 4 - off % 4; f.write(b"\x00" * pad); off += pad
            slices[f"{v}|{pkey}"] = {"offset": off, "bytes": len(raw), "scale": SCALE, "missing": -32768}
            f.write(raw); off += len(raw)
json.dump({
    "grid": {"nlat": 360, "nlon": 720, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "note": "CHAZ annual exceedance probability (median) of tropical-cyclone categories; hist=1951-2014, fut=SSP2-4.5 2035-2064. Missing cells = below threshold / no cyclones.",
    "slices": slices,
}, open(MAN, "w"), indent=1)
print("chaz grids", len(slices), "bytes", off)
