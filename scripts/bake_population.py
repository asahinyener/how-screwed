#!/usr/bin/env python3
"""Bake population-count grids to the 0.5° land lattice.

Inputs : data/manifest_population.json + data/raw/cckp/pop/*.nc
Outputs:
  server/data/population_0p5.bin        int32 little-endian slices, 360x720, row 0 = south
  server/data/population_manifest.json  slice offsets + metadata/provenance

Aggregation: CCKP 0.25° population counts are summed over 2x2 native cells per 0.5° cell
(rows 0:720, cols 0:1440; lat 90° row is empty) so total population is conserved; no
subsampling. Missing cells are treated as zero population.
"""
import json
import os
import time

import netCDF4 as nc
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "pop")
MANIFEST_IN = json.load(open(os.path.join(ROOT, "data", "manifest_population.json")))
OUT = os.path.join(ROOT, "server", "data", "population_0p5.bin")
MAN_OUT = os.path.join(ROOT, "server", "data", "population_manifest.json")
NLAT, NLON = 360, 720
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}


def load_pop(item):
    path = os.path.join(RAW, item["rel"].replace("pop/", ""))
    d = nc.Dataset(path)
    vnames = [k for k in d.variables if k.startswith("climatology-")]
    if not vnames:
        vnames = [k for k in d.variables if k not in ("time", "lat", "lon", "crs", "lat_bnds", "lon_bnds", "bnds")]
    arr = np.ma.filled(d.variables[vnames[0]][0], 0.0).astype(np.float64)
    d.close()
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    assert arr.shape == (721, 1440), arr.shape
    # 2x2 block sum -> 360x720; row 720 (north pole) is empty in the CCKP product
    block = arr[0:720, 0:1440].reshape(360, 2, 720, 2).sum(axis=(1, 3))
    assert abs(block.sum() - arr.sum()) / max(arr.sum(), 1.0) < 1e-4, (block.sum(), arr.sum())
    return np.rint(block).astype(np.int32)


by_key = {(it["scenario"], it["period"]): it for it in MANIFEST_IN["items"]}
order = [("baseline", "1995-2014", "baseline")]
for sc in SCENARIOS:
    for period, pkey in PERIODS.items():
        order.append((sc, period, f"{sc}|{pkey}"))

slices = {}
offset = 0
t0 = time.time()
with open(OUT, "wb") as f:
    for sc, period, key in order:
        it = by_key[(sc, period)]
        arr = load_pop(it)
        if offset % 4:
            pad = 4 - (offset % 4)
            f.write(b"\x00" * pad)
            offset += pad
        raw = arr.astype("<i4").tobytes()
        slices[key] = {
            "offset": offset, "bytes": len(raw), "dtype": "int32", "scale": 1,
            "total": int(arr.sum()), "max": int(arr.max()),
        }
        f.write(raw)
        offset += len(raw)
        print(f"stored population {key} total={arr.sum()/1e9:.3f}B max={arr.max():,} [{time.time()-t0:.1f}s]", flush=True)

manifest = {
    "dataset": MANIFEST_IN["dataset"],
    "sourceUrl": MANIFEST_IN["sourceUrl"],
    "doi": MANIFEST_IN["doi"],
    "licence": MANIFEST_IN["licence"],
    "grid": {"nlat": NLAT, "nlon": NLON, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "baseline": "1995-2014",
    "periods": PERIODS,
    "scenarios": SCENARIOS,
    "units": "persons per 0.5° cell",
    "aggregation": "2x2 block sum from CCKP 0.25° GPWv4 Rev11 / SSP-consistent population count",
    "note": "Population exposure context only — people living in a grid cell, not deaths, damages or migration. SSP population pathways match the selected emissions scenario; 2100 uses the 2080–2099 window held after 2090.",
    "slices": slices,
}
json.dump(manifest, open(MAN_OUT, "w"), indent=1)
print("population archive bytes", offset, "slices", len(slices))
