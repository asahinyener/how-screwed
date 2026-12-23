#!/usr/bin/env python3
"""Yearly heat records 1950-2025 for every land cell (ERA5 0.25 deg, World Bank CCKP), for the idea pages.

Input: data/raw/cckp/era5/{hd30,tr,txx}.nc, from https://wbg-cckp.s3.amazonaws.com/data/era5-x0.25/<var>/era5-x0.25-historical/
       timeseries-<var>-annual-mean_era5-x0.25_era5-x0.25-historical_timeseries_mean_1950-2025.nc (about 315 MB each)
Output: server/data/era5_heat.bin (per cell: 76 bytes each of hd30, tr, txx) and era5_heat_mask.bin (gzip, 1 byte per grid cell).
Coding: day counts are exact to 200, then in steps of 3.5; txx = byte / 4 - 10 deg C.
"""
import gzip, json, os
import netCDF4 as nc
import numpy as np
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = f"{R}/server/data"
land = np.fromfile(f"{D}/land_0p5.bin", np.uint8).reshape(360, 720) > 0  # row 0 is the first row of the 0.5 deg grid
out = lats = mask = None
for k, v in enumerate(("hd30", "tr", "txx")):
    ds = nc.Dataset(f"{R}/data/raw/cckp/era5/{v}.nc"); name = [x for x in ds.variables if ds[x].ndim >= 3][0]; a = ds[name]
    la, lo = ds["lat"][:], ds["lon"][:]
    if lats is None:
        lats = la; print(v, a.shape, a.dimensions, la[:2], la[-1], lo[:2], lo[-1], getattr(a, "units", ""))
        man = json.load(open(f"{D}/cckp_manifest.json"))["grid"]; print(man)
        # any land in the 0.5 deg neighbourhood, so coasts and small islands are kept; no Antarctica
        north = man.get("lat0", man.get("latStart", -90)) if isinstance(man, dict) else -90
        L = land if north < 0 else land[::-1]
        L = L | np.roll(L, 1, 1) | np.roll(L, -1, 1); L[1:] |= L[:-1]; L[:-1] |= L[1:]
        r = np.clip(((la + 90) * 2).astype(int), 0, 359); c = (((lo + 180) % 360) * 2).astype(int) % 720
        mask = L[np.ix_(r, c)] & (la > -57)[:, None]
        n = int(mask.sum()); nt = a.shape[0] if a.ndim == 3 else a.shape[1]; out = np.zeros((n, 3, nt), np.uint8); print("cells", n, "years", nt)
    for t in range(out.shape[2]):
        x = np.ma.filled(a[t] if a.ndim == 3 else a[0, t], np.nan).astype("f4")[mask]
        x = np.where(x <= 200, x, 200 + (x - 200) / 3.5) if v != "txx" else (x + 10) * 4
        out[:, k, t] = np.clip(np.nan_to_num(np.rint(x), nan=0), 0, 255).astype(np.uint8)
out.tofile(f"{D}/era5_heat.bin")
with gzip.open(f"{D}/era5_heat_mask.bin", "wb") as f: f.write(mask.astype(np.uint8).tobytes())
json.dump({"nlat": len(lats), "nlon": mask.shape[1], "lat0": float(lats[0]), "dlat": float(lats[1] - lats[0]), "lon0": float(lo[0]), "dlon": float(lo[1] - lo[0]), "first": 1950, "years": int(out.shape[2]), "source": "ERA5 0.25 deg via World Bank CCKP"}, open(f"{D}/era5_heat.json", "w"))
print("MB", os.path.getsize(f"{D}/era5_heat.bin") / 1e6)
