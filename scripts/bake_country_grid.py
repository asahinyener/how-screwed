#!/usr/bin/env python3
"""Rasterize a 0.5° ISO3 country-id grid from Natural Earth 1:50m admin-0 polygons.

Used by the 'Into rich countries' raster map layer so it can be rendered with the exact
same PNG/flat-map format as the Groundswell migration layer (no vector country layer needed).

Outputs:
  server/data/country_grid_0p5.bin   uint16 (360x720, row 0 = south, col 0 = -179.75°), index into codes
  server/data/country_grid_0p5.json  { grid: {...}, codes: ["nga", ...] }
"""
import json
import os

import numpy as np
from shapely.geometry import shape
from shapely import contains_xy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "server", "data")
OUT_BIN = os.path.join(DATA, "country_grid_0p5.bin")
OUT_JSON = os.path.join(DATA, "country_grid_0p5.json")

NLAT, NLON = 360, 720
LAT0, LON0, RES = -89.75, -179.75, 0.5
lats = LAT0 + np.arange(NLAT) * RES
lons = LON0 + np.arange(NLON) * RES

gj = json.load(open(os.path.join(DATA, "countries50.geojson"), encoding="utf-8"))
features = []
for f in gj["features"]:
    p = f.get("properties", {})
    code = ""
    for key in ("ISO_A3", "ADM0_A3", "WB_A3", "GU_A3"):
        cand = str(p.get(key) or "").strip().lower()
        if len(cand) == 3 and cand not in ("-99", "ata"):
            code = cand
            break
    if not code:
        continue
    if f.get("geometry") is None:
        continue
    features.append((code, f, p))

codes = sorted(set(c for c, _, _ in features))
code_idx = {c: i + 1 for i, c in enumerate(codes)}  # 0 = none
grid = np.zeros((NLAT, NLON), dtype=np.uint16)

land = np.frombuffer(open(os.path.join(DATA, "land_0p5.bin"), "rb").read(), dtype=np.uint8).reshape(NLAT, NLON)
lon2d, lat2d = np.meshgrid(lons, lats)

for code, feat, props in features:
    try:
        geom = shape(feat["geometry"])
        if geom.is_empty:
            continue
        minx, miny, maxx, maxy = geom.bounds
        # include a tiny buffer for coastal cells whose centers sit just outside simplified polygons
        geom_b = geom.buffer(0.08)
        ri = np.where((lats >= miny - 0.2) & (lats <= maxy + 0.2))[0]
        ci = np.where((lons >= minx - 0.2) & (lons <= maxx + 0.2))[0]
        if not len(ri) or not len(ci):
            continue
        sub_lat = lat2d[np.ix_(ri, ci)]
        sub_lon = lon2d[np.ix_(ri, ci)]
        inside = contains_xy(geom_b, sub_lon, sub_lat)
        rr, cc = np.where(inside)
        for r, c in zip(ri[rr], ci[cc]):
            if grid[r, c] == 0:
                grid[r, c] = code_idx[code]
    except Exception as e:
        print("warning:", code, e)

# Fallback for small countries/islands with no cell: assign nearest free land cell to label point.
assigned = set(int(x) for x in np.unique(grid) if x)
for code, feat, props in features:
    if code_idx[code] in assigned:
        continue
    lx, ly = props.get("LABEL_X"), props.get("LABEL_Y")
    if lx is None or ly is None:
        continue
    c = int(round((float(lx) - LON0) / RES)) % NLON
    r = int(round((float(ly) - LAT0) / RES))
    r = max(0, min(NLAT - 1, r))
    # search small neighbourhood for a free land cell, else accept free cell
    placed = False
    for rad in range(0, 4):
        for dr in range(-rad, rad + 1):
            for dc in range(-rad, rad + 1):
                rr = r + dr
                cc = (c + dc) % NLON
                if 0 <= rr < NLAT and grid[rr, cc] == 0 and land[rr, cc]:
                    grid[rr, cc] = code_idx[code]
                    placed = True
                    break
            if placed:
                break
        if placed:
            break

# Make sure the Grid is aligned with the main 0.5° lattice (row 0 = south).
meta = {
    "grid": {"nlat": NLAT, "nlon": NLON, "lat_min": LAT0, "lon_min": LON0, "res": RES},
    "codes": codes,
    "note": "ISO3 country id per 0.5° cell (uint16 index into codes; 0 = none), from Natural Earth 1:50m admin-0 polygons.",
}
open(OUT_BIN, "wb").write(grid.astype("<u2").tobytes())
json.dump(meta, open(OUT_JSON, "w"), separators=(",", ":"))
print("country grid cells assigned:", int((grid > 0).sum()), "of", grid.size, "| codes", len(codes), "| bytes", os.path.getsize(OUT_BIN))
for probe in ["usa", "can", "deu", "gbr", "fra", "are", "sau", "hkg", "aus", "jpn", "nga", "ind", "sgp", "qat"]:
    if probe in code_idx:
        n = int((grid == code_idx[probe]).sum())
        print(f"  {probe}: {n} cells")
    else:
        print(f"  {probe}: not in features")
