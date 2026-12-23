#!/usr/bin/env python3
"""Bake compact coastal extreme sea-level and vertical land motion context layers.

Inputs:
  data/raw/cckp/ESLdata.nc — Kirezci et al. (2020/2023) global extreme sea levels, 9,864 coastal
    points, baseline + 2050/2100 under RCP2.6/4.5/8.5, return periods 1/10/100/1000/10000 yr
    (DOI 10.26188/25874179.v1, CC BY 4.0). Values are model total water levels (m relative to
    model MSL; includes surge+tide+wave setup+SLR), NOT local chart datum; points are offshore
    coastal output points (can be tens of km from city centres).
  data/raw/cckp/Global_VLM_data_Oelsmann_2025_data_supplement.nc — Oelsmann et al. (2025) hybrid
    GPS/InSAR/GIA vertical land motion at 12,148 DIVA coastal segments (DOI 10.5281/zenodo.19830370,
    CC BY 4.0). Segment-scale screening only; negative = subsidence; not added to AR6 totals
    (AR6 total already includes background VLM; avoid double counting).
Outputs:
  server/data/coastal_extremes.json
  server/data/coastal_vlm.json
"""
import json
import os

import netCDF4 as nc
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
OUT = os.path.join(ROOT, "server", "data")

# --- Kirezci extreme sea levels ---
d = nc.Dataset(os.path.join(RAW, "ESLdata.nc"))
lat = np.asarray(d.variables["lat"][:], dtype=float)
lon = np.asarray(d.variables["long"][:], dtype=float)
RPS = [1, 10, 100, 1000, 10000]
SLICES = {
    "baseline": "Baseline ESLs",
    "2050_rcp26": "ESLs in 2050 under RCP2.6",
    "2100_rcp26": "ESLs in 2100 under RCP2.6",
    "2050_rcp45": "ESLs in 2050 under RCP4.5",
    "2100_rcp45": "ESLs in 2100 under RCP4.5",
    "2050_rcp85": "ESLs in 2050 under RCP8.5",
    "2100_rcp85": "ESLs in 2100 under RCP8.5",
}
vals = {}
for key, vn in SLICES.items():
    a = np.ma.filled(d.variables[vn][:], np.nan).astype(float)
    assert a.shape == (5, len(lat)), a.shape
    vals[key] = a[np.array([1, 2, 3]), :]  # RP10, RP100, RP1000
d.close()
extremes = {
    "source": "Kirezci et al. (2020, 2023) global extreme sea levels via GTSR/ERA5 (Figshare DOI 10.26188/25874179.v1)",
    "licence": "CC BY 4.0",
    "reference": "model mean sea level; baseline vs 2050/2100 RCP2.6/4.5/8.5",
    "returnPeriods": [10, 100, 1000],
    "units": "m above model MSL",
    "caveat": "Modelled total coastal water level (surge+tide+wave setup+sea-level rise) at 9,864 offshore coastal output points — not a local flood depth, chart datum, or property-level forecast; nearest point can be tens of km from a city; RCP2.6/4.5/8.5 approximate SSP1-2.6/SSP2-4.5/SSP3-7.0-SSP5-8.5 (no SSP3-7.0 scenario in source); no flood protection assumed.",
    "lat": [round(float(x), 4) for x in lat],
    "lon": [round(float(x), 4) for x in lon],
    "values": {k: [[round(float(x), 3) if np.isfinite(x) else None for x in row] for row in v] for k, v in vals.items()},
}
json.dump(extremes, open(os.path.join(OUT, "coastal_extremes.json"), "w"), separators=(",", ":"))

# --- Oelsmann vertical land motion ---
d = nc.Dataset(os.path.join(RAW, "Global_VLM_data_Oelsmann_2025_data_supplement.nc"))
vlat = np.asarray(d.variables["lat"][:], dtype=float)
vlon = np.asarray(d.variables["lon"][:], dtype=float)
vlm = np.ma.filled(d.variables["OE24_GPS_InSAR_GIA"][:], np.nan).astype(float)
vlm_un = np.ma.filled(d.variables["OE24_GPS_InSAR_GIA_un"][:], np.nan).astype(float)
city = np.ma.filled(d.variables["d City subsidence only"][:], np.nan).astype(float)
delta = np.ma.filled(d.variables["c Delta subsidence only"][:], np.nan).astype(float)
names = [str(x) for x in d.variables["name"][:]]
d.close()
out_vlm = {
    "source": "Oelsmann et al. (2025) global hybrid GPS/InSAR/GIA vertical land motion (Zenodo 10.5281/zenodo.19830370)",
    "licence": "CC BY 4.0",
    "units": "mm/yr (negative = subsidence)",
    "caveat": "Segment-scale hybrid vertical land motion (12,148 DIVA coastal segments), not parcel-level truth and known to miss some hyperlocal city subsidence (e.g. Manila segment shows uplift despite local city subsidence). Screened as context only; do not silently add to AR6 regional total, which already includes background vertical land motion.",
    "lat": [round(float(x), 4) for x in vlat],
    "lon": [round(float(x), 4) for x in vlon],
    "vlm": [round(float(x), 2) if np.isfinite(x) else None for x in vlm],
    "uncertainty": [round(float(x), 2) if np.isfinite(x) else None for x in vlm_un],
    "citySubsidence": [round(float(x), 2) if np.isfinite(x) else None for x in city],
    "deltaSubsidence": [round(float(x), 2) if np.isfinite(x) else None for x in delta],
    "names": names,
}
json.dump(out_vlm, open(os.path.join(OUT, "coastal_vlm.json"), "w"), separators=(",", ":"))
print("coastal extremes", len(lat), "points; VLM", len(vlat), "segments")
for name, la, lo in [("London", 51.5074, -0.1278), ("Venice", 45.4408, 12.3155), ("New Orleans", 29.9511, -90.0715), ("Male", 4.1755, 73.5093), ("Lagos", 6.5244, 3.3792), ("Manila", 14.5995, 120.9842)]:
    i = int(np.argmin((lat - la) ** 2 + (lon - lo) ** 2))
    print(name, "ESL baseline RP100", round(float(vals["baseline"][1, i]), 2), "2100 RCP8.5 RP100", round(float(vals["2100_rcp85"][1, i]), 2))
