#!/usr/bin/env python3
"""Bake IPCC AR6 regional sea-level projections to a compact 1° int16 archive.

Inputs : data/manifest_regional_slr.json + data/raw/cckp/ar6_regional/total_<ssp>_medium_confidence_values.nc
Outputs:
  server/data/regional_slr_ar6.bin      int16 mm slices, 181x360 (lat -90..90, lon -180..179), -32768 missing
  server/data/regional_slr_manifest.json
"""
import json
import os
import time

import netCDF4 as nc
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "ar6_regional")
MANIFEST_IN = json.load(open(os.path.join(ROOT, "data", "manifest_regional_slr.json")))
OUT = os.path.join(ROOT, "server", "data", "regional_slr_ar6.bin")
MAN_OUT = os.path.join(ROOT, "server", "data", "regional_slr_manifest.json")
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
QUANTILES = [0.05, 0.17, 0.5, 0.83, 0.95, 0.99]
QNAMES = ["p05", "p17", "p50", "p83", "p95", "p99"]
OUT_YEARS = [2020, 2030, 2040, 2050, 2060, 2070, 2080, 2090, 2100, 2110, 2120, 2130, 2140, 2150]
NLAT, NLON = 181, 360

manifest = {
    "dataset": MANIFEST_IN["dataset"],
    "sourceUrl": MANIFEST_IN["sourceUrl"],
    "doi": MANIFEST_IN["doi"],
    "licence": MANIFEST_IN["licence"],
    "reference": MANIFEST_IN["reference"],
    "includesBackgroundVLM": True,
    "note": MANIFEST_IN["note"],
    "grid": {"nlat": NLAT, "nlon": NLON, "lat_min": -90.0, "lon_min": -180.0, "res": 1.0},
    "years": OUT_YEARS,
    "quantiles": dict(zip(QNAMES, QUANTILES)),
    "scale": 0.001,
    "missing": -32768,
    "slices": {},
}
offset = 0
fout = open(OUT, "wb")
t0 = time.time()

for item in MANIFEST_IN["items"]:
    sc = item["scenario"]
    if sc not in SCENARIOS:
        continue
    path = os.path.join(RAW, os.path.basename(item["rel"]))
    d = nc.Dataset(path)
    lat = np.asarray(d.variables["lat"][:], dtype=np.float64)
    lon = np.asarray(d.variables["lon"][:], dtype=np.float64)
    ids = np.asarray(d.variables["locations"][:])
    qs = np.asarray(d.variables["quantiles"][:], dtype=np.float64)
    years = np.asarray(d.variables["years"][:])
    slr = d.variables["sea_level_change"]
    fill = int(getattr(slr, "_FillValue", -32768))
    scale = float(getattr(slr, "scale_factor", 1.0))
    # grid locations have ids >= 1e9; nearest 1° grid cell (lat/lon rounded)
    gmask = ids >= 1_000_000_000
    gidx = np.flatnonzero(gmask)
    r = np.rint(lat[gidx] + 90.0).astype(int)
    c = np.rint(((lon[gidx] + 180.0) % 360.0)).astype(int)
    assert np.all((r >= 0) & (r < NLAT) & (c >= 0) & (c < NLON)), (sc, r.min(), r.max(), c.min(), c.max())
    # check uniqueness of grid cell placement
    flat = r * NLON + c
    assert len(np.unique(flat)) == len(flat), (sc, len(flat), len(np.unique(flat)))
    q_idx = {qn: int(np.argmin(np.abs(qs - qv))) for qn, qv in zip(QNAMES, QUANTILES)}
    y_idx = {y: int(np.where(years == y)[0][0]) for y in OUT_YEARS}
    # read only needed quantiles & years for grid locations; netCDF4 fancy indexing is awkward, read per q/year
    for qn in QNAMES:
        qi = q_idx[qn]
        for y in OUT_YEARS:
            yi = y_idx[y]
            raw = np.asarray(slr[qi, yi, gidx], dtype=np.float64) * scale
            arr = np.full(NLAT * NLON, -32768, dtype=np.int16)
            valid = np.isfinite(raw) & (raw > -32000) & (raw < 32000)
            arr[flat[valid]] = np.rint(raw[valid]).astype(np.int16)
            grid = arr.reshape(NLAT, NLON)
            raw_bytes = grid.astype("<i2").tobytes()
            if offset % 4:
                pad = 4 - (offset % 4)
                fout.write(b"\x00" * pad)
                offset += pad
            key = f"{sc}|{qn}|{y}"
            manifest["slices"][key] = {
                "offset": offset, "bytes": len(raw_bytes), "scale": 0.001,
                "zero": 0.0, "missing": -32768,
                "validCells": int(valid.sum()),
                "oceanMedianM": round(float(np.median(raw[valid])) / 1000.0, 4) if valid.any() else None,
            }
            fout.write(raw_bytes)
            offset += len(raw_bytes)
    d.close()
    print(f"baked AR6 regional {sc} [{time.time()-t0:.1f}s]", flush=True)

fout.close()
json.dump(manifest, open(MAN_OUT, "w"), indent=1)
print("regional SLR archive bytes", offset, "slices", len(manifest["slices"]))
