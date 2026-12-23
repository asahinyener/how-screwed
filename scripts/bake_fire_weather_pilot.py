#!/usr/bin/env python3
"""Bake the NEX-GDDP-FWI MME50 pilot archive at 0.5° for backend comparison only.

Windows available in the pilot: 1995–2014 baseline, SSP2-4.5 2040–2059 (2050), SSP5-8.5 2080–2099 (2090).
Variables (20-year means):
  fwi_p95   annual 95th-percentile daily FWI (primary fire-season severity indicator)
  fwi_n30   days per year with FWI > 30
  fwi_n45   days per year with FWI > 45
  fwi_np95  days per year above the per-cell reference-period 95th percentile (reference ~1951–1980)

Outputs:
  server/data/fire_weather_0p5.bin   int16 slices, 360x720, row 0 = -89.75°, missing -32768
  server/data/fire_weather_manifest.json
"""
import json
import os
import time

import netCDF4 as nc
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "fwi")
MANIFEST_IN = json.load(open(os.path.join(ROOT, "data", "manifest_fire_weather.json")))
OUT = os.path.join(ROOT, "server", "data", "fire_weather_0p5.bin")
MAN_OUT = os.path.join(ROOT, "server", "data", "fire_weather_manifest.json")
VARS = [("fwi_p95", "FWI_P95", "annual 95th-percentile daily Fire Weather Index (20-year mean)"),
        ("fwi_n30", "FWI_N30", "days per year with FWI > 30 (20-year mean)"),
        ("fwi_n45", "FWI_N45", "days per year with FWI > 45 (20-year mean)"),
        ("fwi_np95", "FWI_NP95", "days per year above per-cell reference-period 95th-percentile FWI (reference ~1951–1980)")]
WINDOWS = {
    "baseline": ("historical", 1995, 2014),
    "ssp245|2050": ("ssp245", 2040, 2059),
    "ssp585|2090": ("ssp585", 2080, 2099),
}

items = {(it["scenario"], it["year"]): it for it in MANIFEST_IN["items"]}
NLAT, NLON = 360, 720


def load_native(var, scenario, year):
    it = items[(scenario, year)]
    path = os.path.join(RAW, it["filename"])
    d = nc.Dataset(path)
    a = np.ma.filled(d.variables[var][:], np.nan).astype(np.float64)
    d.close()
    assert a.shape == (600, 1440), a.shape
    return a


def block_to_05(a):
    """NEX 0.25° 600x1440 (60°S–90°N) -> app 0.5° 360x720 (row 0 = -89.75°); rows 0-59 missing."""
    out = np.full((NLAT, NLON), np.nan, dtype=np.float64)
    # 2x2 block averages for app rows 60..359, cols via wrapped longitude mapping
    sub = a.reshape(300, 2, 720, 2)  # NEX rows 0..599 -> 300 pairs; NEX cols 0..1439 -> 720 col pairs? but shift needed
    # Column mapping per app col c: NEX cols (720+2c)%1440, (720+2c+1)%1440.
    # Build by rolling lon by 720 cols (180°) then pairing (0,1),(2,3)...: shifted[:, j] = a[:, (j+720)%1440]
    shifted = np.roll(a, -720, axis=1)  # shifted col j = original col (j+720)%1440
    blocks = shifted.reshape(300, 2, 720, 2)
    means = np.nanmean(blocks, axis=(1, 3))
    # if all four cells NaN, stays NaN
    out[60:360, :] = means
    return out


t0 = time.time()
offset = 0
slices = {}
manifest = {
    "dataset": MANIFEST_IN["dataset"],
    "portal": MANIFEST_IN["portal"],
    "zenodo": MANIFEST_IN["zenodo"],
    "licence": MANIFEST_IN["licence"],
    "status": MANIFEST_IN["status"],
    "knownIssues": MANIFEST_IN["knownIssues"],
    "grid": {"nlat": NLAT, "nlon": NLON, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "coverage": "NEX-GDDP-FWI covers 60°S–90°N; app rows 0–59 (south of ~-60°S) are missing (-32768).",
    "aggregation": "20-year mean of annual MME50 metrics; 2x2 block mean from 0.25° NEX grid (mapped lon +180°)",
    "windows": {k: {"scenario": v[0], "years": [v[1], v[2]]} for k, v in WINDOWS.items()},
    "note": "Experimental fire-weather comparison layer only. Legacy wildfireWeather proxy remains the public EWI component; this archive is not included in the public Cooked/EWI scores or map/symptom layers pending scientific validation (boreal anomaly, provisional status).",
    "slices": {},
}
with open(OUT, "wb") as f:
    for key, (scenario, y0, y1) in WINDOWS.items():
        for vkey, nvar, desc in VARS:
            stack = []
            for y in range(y0, y1 + 1):
                stack.append(block_to_05(load_native(nvar, scenario, y)))
            arr05 = np.nanmean(np.stack(stack, axis=0), axis=0)
            valid = np.isfinite(arr05)
            vmin = float(np.nanmin(arr05[valid]))
            vmax = float(np.nanmax(arr05[valid]))
            if vmax - vmin < 1e-6:
                vmax = vmin + 1e-6
            scale = (vmax - vmin) / 32000.0
            q = np.full(NLAT * NLON, -32768, dtype=np.int32)
            q[valid.ravel()] = np.clip(np.rint((arr05[valid] - vmin) / scale), 0, 32000).astype(np.int32)
            raw = q.astype("<i2").tobytes()
            if offset % 4:
                pad = 4 - (offset % 4)
                f.write(b"\x00" * pad)
                offset += pad
            slices[f"{vkey}|{key}"] = {
                "offset": offset, "nbytes": len(raw), "zero": vmin, "scale": scale,
                "min": vmin, "max": vmax, "missing": -32768, "validCells": int(valid.sum()),
                "window": key, "scenario": scenario, "years": [y0, y1],
            }
            f.write(raw)
            offset += len(raw)
            manifest["slices"][f"{vkey}|{key}"] = slices[f"{vkey}|{key}"]
        print(f"baked FWI window {key} [{time.time()-t0:.1f}s]", flush=True)
manifest["variables"] = {k: {"label": k, "description": d} for k, _, d in VARS}
manifest["variables"]["fwi_p95"]["units"] = "FWI units (unitless index)"
for k in ("fwi_n30", "fwi_n45", "fwi_np95"):
    manifest["variables"][k]["units"] = "days/yr"
json.dump(manifest, open(MAN_OUT, "w"), indent=1)
print("fire weather archive bytes", offset, "slices", len(manifest["slices"]))
