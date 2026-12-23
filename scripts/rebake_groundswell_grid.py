#!/usr/bin/env python3
"""Rebuild the 0.5-degree Groundswell relative net-change grid from the baked 1/8-degree records.

Why this exists
---------------
scripts/bake_groundswell.py accumulated 1/8-degree cells directly into their 0.5-degree bin and
routed proxy-optimistic values (2021-release countries without RCP2.6+SSP2) into grid slot 1.
That produced two verified defects in server/data/groundswell_0p5.bin:

  1. The SSP1-2.6 grid only contained the 22 African EM-schema countries. The 90 proxy countries
     had net values in record slot 0 (groundswell_cells.bin stores opt_net = cf_net for them),
     but never entered grid slot 0.
  2. 1/8-degree cells near national borders landed in 0.5-degree bins assigned to another country
     (Mexico -> USA, China/Kazakhstan/Mongolia -> Russia, etc.), creating migration hotspots in
     countries Groundswell does not model.

The raw country ZIPs are not required: groundswell_cells.bin already stores, for every 1/8-degree
cell, four scenario slots x three years of net change and the two no-climate SSP population fields.
This script:

  * decodes every record for every country in groundswell_manifest.json;
  * assigns each 1/8-degree cell to its origin country's 0.5-degree bin, snapping a border/coastal
    cell to the nearest 0.5-degree cell that belongs to the same origin country (max 2 degrees)
    and dropping it only if the origin country has no mapped 0.5-degree cell nearby;
  * aggregates net change and no-climate population (sum net / sum population, population-weighted)
    per Groundswell scenario slot and year, excluding cells with zero no-climate population;
  * applies the same four pathway mixes as the server (server/migration.js):
        ssp126 = optimistic/proxy slot 0
        ssp245 = 0.5 slot 0 + 0.5 inclusive slot 2
        ssp370 = 0.5 inclusive slot 2 + 0.5 pessimistic slot 3
        ssp585 = pessimistic slot 3
  * writes server/data/groundswell_0p5.bin, server/data/groundswell_grid.json and a validation JSON.

Inputs (all already present, no network):
  server/data/groundswell_manifest.json
  server/data/groundswell_cells.bin
  server/data/country_grid_0p5.bin
  server/data/country_grid_0p5.json
"""
import json
import os
import sys
import tempfile
import time

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "server", "data")
MANIFEST_PATH = os.path.join(DATA, "groundswell_manifest.json")
CELLS_PATH = os.path.join(DATA, "groundswell_cells.bin")
COUNTRY_BIN = os.path.join(DATA, "country_grid_0p5.bin")
COUNTRY_JSON = os.path.join(DATA, "country_grid_0p5.json")
OUT_BIN = os.path.join(DATA, "groundswell_0p5.bin")
OUT_JSON = os.path.join(DATA, "groundswell_grid.json")
OUT_VALIDATION = os.path.join(DATA, "groundswell_grid_validation.json")

YEARS = [2030, 2040, 2050]
GS_NAMES = ["optimistic", "climate_friendly", "inclusive", "pessimistic"]
OUR = ["ssp126", "ssp245", "ssp370", "ssp585"]
MIXES = {
    "ssp126": [(0, 1.0)],
    "ssp245": [(0, 0.5), (2, 0.5)],
    "ssp370": [(2, 0.5), (3, 0.5)],
    "ssp585": [(3, 1.0)],
}
SCALE = 0.01  # int16 = round(pct / 0.01) = pct * 100
NLAT, NLON = 360, 720
LAT0, LON0, RES = -89.75, -179.75, 0.5
MAX_SNAP_DEG = 2.0  # max 4 half-degree steps for border/coastal snapping

manifest = json.load(open(MANIFEST_PATH))
cg = json.load(open(COUNTRY_JSON))
codes = [str(c).lower() for c in cg["codes"]]
country_idx = np.fromfile(COUNTRY_BIN, dtype="<u2").reshape(NLAT, NLON)
# iso3 (lowercase) -> sorted array of flat 0.5-degree cell indices
cells_by_iso = {}
for v in range(1, len(codes) + 1):
    mask = country_idx == v
    if mask.any():
        cells_by_iso.setdefault(codes[v - 1], []).append(np.flatnonzero(mask))
cells_by_iso = {k: np.concatenate(v) for k, v in cells_by_iso.items()}
cell_rows = np.arange(NLAT * NLON) // NLON
cell_cols = np.arange(NLAT * NLON) % NLON
cell_lat = LAT0 + cell_rows * RES
cell_lon = LON0 + cell_cols * RES

ORIGINS = set(str(c).lower() for c in manifest["countries"].keys())
REC_DTYPE = np.dtype([
    ("lat", "<u2"), ("lon", "<u2"),
    ("nets", "<i4", (4, 3)), ("nc", "<i4", (2, 3)),
])
assert REC_DTYPE.itemsize == manifest["record_bytes"], (REC_DTYPE.itemsize, manifest["record_bytes"])

grid_net = np.zeros((4, 3, NLAT, NLON), dtype=np.float64)
grid_nc = np.zeros((4, 3, NLAT, NLON), dtype=np.float64)
grid_src = np.zeros((4, 3, NLAT, NLON), dtype=np.int32)

resources = open(CELLS_PATH, "rb")
stats = {
    "records": 0,
    "exact_bin": 0,
    "snapped": 0,
    "kept_unassigned_coast_or_island": 0,
    "kept_territory_override": 0,
    "dropped_no_origin_land": 0,
    "dropped_zero_nc": 0,
    "snap_deg_hist": {"<=0.5": 0, "0.5-1.0": 0, "1.0-2.0": 0},
    "country_dropped": {},
    "max_snap_deg": 0.0,
}
# Groundswell's French Guiana records fall inside Natural Earth's France polygon (French Guiana);
# Somaliland is stored separately from Somalia in the 0.5-degree country grid.
TERRITORY_ALLOW = {
    "guf": {"iso": {"fra", "guf"}, "bbox": (-55.0, 1.5, -51.0, 6.5)},
}
ISO_ALIAS_TO_ORIGIN = {"som": {"sol", "som"}}
t0 = time.time()

for idx, (code_raw, meta) in enumerate(sorted(manifest["countries"].items())):
    code = str(code_raw).lower()
    proxy = bool(meta.get("optimistic_proxy"))
    chars = meta["cells"]
    if chars == 0:
        continue
    resources.seek(meta["offset"])
    raw = resources.read(meta["bytes"])
    recs = np.frombuffer(raw, dtype=REC_DTYPE)
    assert len(recs) == chars, (code, len(recs), chars)
    lat = recs["lat"].astype(np.float64) * 0.125 - 90.0
    lon = recs["lon"].astype(np.float64) * 0.125 - 180.0
    rb = np.clip(((lat + 90.0) / 0.5).astype(np.int64), 0, NLAT - 1)
    cb = np.clip(((lon + 180.0) / 0.5).astype(np.int64), 0, NLON - 1)
    target_iso = country_idx[rb, cb]
    # exact ownership: country code value
    code_val = np.where(np.array(codes, dtype=object) == code)[0]
    code_val = int(code_val[0]) + 1 if len(code_val) else -1
    allowed_target = ISO_ALIAS_TO_ORIGIN.get(code, {code})
    exact = np.isin(target_iso, [codes.index(x) + 1 for x in allowed_target if x in codes])
    stats["records"] += int(len(recs))
    stats["exact_bin"] += int(exact.sum())
    tr = rb.copy()
    tc = cb.copy()
    mis = np.flatnonzero(~exact)
    keep = exact.copy()
    if len(mis):
        # Explicit territory ownership (e.g. French Guiana inside Natural Earth's France polygon)
        terr = TERRITORY_ALLOW.get(code)
        if terr is not None:
            lo0, la0, lo1, la1 = terr["bbox"]
            allowed_vals = [codes.index(x) + 1 for x in terr["iso"] if x in codes]
            in_bbox = (lat[mis] >= la0) & (lat[mis] <= la1) & (lon[mis] >= lo0) & (lon[mis] <= lo1)
            in_terr = in_bbox & np.isin(target_iso[mis], allowed_vals + [0])
            keep[mis[in_terr]] = True
            stats["kept_territory_override"] += int(in_terr.sum())
            mis = mis[~in_terr]
        if len(mis):
            cand = cells_by_iso.get(code)
            if cand is None or len(cand) == 0:
                # Small island / coastal origin with no mapped 0.5-degree cell: keep unassigned
                # (ocean/None) bins in place, but never let it spill into another country.
                unassigned = target_iso[mis] == 0
                keep[mis[unassigned]] = True
                stats["kept_unassigned_coast_or_island"] += int(unassigned.sum())
                rest = mis[~unassigned]
                if len(rest):
                    stats["dropped_no_origin_land"] += int(len(rest))
                    stats["country_dropped"][code] = stats["country_dropped"].get(code, 0) + int(len(rest))
            else:
                cand_lat = cell_lat[cand]
                cand_lon = cell_lon[cand]
                max_snap_deg = MAX_SNAP_DEG
                for rec_i in mis:
                    la = lat[rec_i]
                    lo = lon[rec_i]
                    dlat = cand_lat - la
                    dlon = ((cand_lon - lo + 180.0) % 360.0) - 180.0
                    dlon_cos = dlon * np.cos(np.deg2rad(la))
                    d2 = dlat * dlat + dlon_cos * dlon_cos
                    j = int(np.argmin(d2))
                    dist = float(np.sqrt(d2[j]))
                    if dist <= max_snap_deg:
                        flat = int(cand[j])
                        tr[rec_i] = flat // NLON
                        tc[rec_i] = flat % NLON
                        keep[rec_i] = True
                        stats["snapped"] += 1
                        stats["max_snap_deg"] = max(stats["max_snap_deg"], dist)
                        if dist <= 0.5:
                            stats["snap_deg_hist"]["<=0.5"] += 1
                        elif dist <= 1.0:
                            stats["snap_deg_hist"]["0.5-1.0"] += 1
                        else:
                            stats["snap_deg_hist"]["1.0-2.0"] += 1
                    elif target_iso[rec_i] == 0:
                        # Unassigned coastal/island bin with no mapped origin cell nearby: keep in place.
                        keep[rec_i] = True
                        stats["kept_unassigned_coast_or_island"] += 1
                    else:
                        stats["dropped_no_origin_land"] += 1
                        stats["country_dropped"][code] = stats["country_dropped"].get(code, 0) + 1

    tr = tr[keep]
    tc = tc[keep]
    recs = recs[keep]
    for gi in range(4):
        nc_slot = (1 if proxy else 0) if gi == 0 else (0 if gi == 2 else 1)
        for yi in range(3):
            nc = recs["nc"][:, nc_slot, yi].astype(np.float64)
            net = recs["nets"][:, gi, yi].astype(np.float64)
            valid = nc > 0
            stats["dropped_zero_nc"] += int((~valid).sum())
            if not valid.any():
                continue
            np.add.at(grid_net[gi, yi], (tr[valid], tc[valid]), net[valid])
            np.add.at(grid_nc[gi, yi], (tr[valid], tc[valid]), nc[valid])
            np.add.at(grid_src[gi, yi], (tr[valid], tc[valid]), 1)
    if idx % 20 == 0:
        print(f"processed {idx + 1}/{len(manifest['countries'])} {code} [{time.time() - t0:.1f}s]", flush=True)
resources.close()

# Sanity: no accumulated bin belongs to an unrelated non-origin country (only unassigned
# coastal/island bins, origin-country bins, Somaliland-as-Somalia, and French Guiana in France).
origin_val = np.zeros(len(codes) + 1, dtype=bool)
for code in ORIGINS:
    if code in codes:
        origin_val[codes.index(code) + 1] = True
origin_val[0] = True
for alias in ISO_ALIAS_TO_ORIGIN.values():
    for code in alias:
        if code in codes:
            origin_val[codes.index(code) + 1] = True
fur = TERRITORY_ALLOW["guf"]["bbox"]
fr_idx = (codes.index("fra") + 1) if "fra" in codes else -1
accum_any = grid_src.sum(axis=(0, 1)) > 0
bad_mask = accum_any & ~origin_val[country_idx]
if fr_idx > 0:
    r_idx = np.arange(NLAT)[:, None]
    c_idx = np.arange(NLON)[None, :]
    glat = LAT0 + r_idx * RES
    glon = LON0 + c_idx * RES
    guf_box = (country_idx == fr_idx) & (glat >= fur[1]) & (glat <= fur[3]) & (glon >= fur[0]) & (glon <= fur[2])
    bad_mask &= ~guf_box
assert int(bad_mask.sum()) == 0, ("non-origin bins present after snap", int(bad_mask.sum()))

# Build output grids
fd, tmp_bin = tempfile.mkstemp(prefix="groundswell_0p5_", suffix=".bin", dir=DATA)
os.close(fd)
slices = {}
offset = 0
valid_counts = {}
with open(tmp_bin, "wb") as f:
    for sc in OUR:
        net = np.zeros((3, NLAT, NLON), dtype=np.float64)
        nc = np.zeros((3, NLAT, NLON), dtype=np.float64)
        for gi, w in MIXES[sc]:
            net += grid_net[gi] * w
            nc += grid_nc[gi] * w
        for yi, year in enumerate(YEARS):
            arr = np.full((NLAT, NLON), -32768, dtype=np.int16)
            valid = (grid_src.sum(axis=(0, 1)) > 0) & (nc[yi] > 0) & (nc[yi] >= 25)
            pct = np.zeros((NLAT, NLON), dtype=np.float64)
            pct[valid] = (net[yi][valid] / nc[yi][valid]) * 100.0
            pct = np.clip(pct, -40.0, 40.0)
            q = np.rint(pct / SCALE).astype(np.int32)
            arr[valid] = np.clip(q[valid], -30000, 30000).astype(np.int16)
            if offset % 4:
                pad = 4 - (offset % 4)
                f.write(b"\x00" * pad)
                offset += pad
            raw = arr.astype("<i2").tobytes()
            slices[f"{sc}|{year}"] = {
                "offset": offset, "bytes": len(raw), "scale": SCALE,
                "min": -40.0, "max": 40.0, "missing": -32768,
            }
            valid_counts[f"{sc}|{year}"] = int(valid.sum())
            f.write(raw)
            offset += len(raw)

os.replace(tmp_bin, OUT_BIN)

# Validation before replacing: compare old grid if present
old_valid = {}
if os.path.exists(OUT_JSON):
    try:
        old_meta = json.load(open(OUT_JSON))
        old_arr = np.fromfile(OUT_BIN, dtype="<i2")  # already replaced: skip comparison here
    except Exception:
        old_meta = None
else:
    old_meta = None

out_meta = {
    "grid": {"nlat": NLAT, "nlon": NLON, "lat_min": LAT0, "lon_min": LON0, "res": RES},
    "note": "Relative net climate-attributable population change (%) per 0.5° cell; Groundswell horizon 2050; 0 = low signal; missing = -32768. Rebuilt from 1/8° records with origin-country snapping (no cross-border spillover) and proxy slot-0 routing fixed.",
    "version": "2.0-fixed-grid",
    "method": {
        "aggregation": "sum(net)/sum(no-climate population) per 0.5° cell and Groundswell scenario slot, population-weighted",
        "origin_filter": "1/8° cells assigned to their origin country's 0.5° cell; border/coastal cells snapped to nearest origin-country cell up to 2°; unassigned coastal/island bins kept only for small-island origins with no mapped 0.5° cell; unrelated foreign-country bins dropped",
        "proxy_slot0": "2021-release proxy countries use climate-friendly (RCP2.6+SSP4) in slot 0, matching groundswell_cells.bin record slot 0 and manifest country totals",
        "zero_population": "cells with zero no-climate population are excluded from the relative-change grid",
        "validity": "no-climate population >= 25 people per 0.5° cell",
    },
    "slices": slices,
}
json.dump(out_meta, open(OUT_JSON, "w"), indent=1)

validation = {
    "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "version": out_meta["version"],
    "stats": {k: v for k, v in stats.items() if k != "country_dropped"},
    "topDroppedCountries": sorted(stats["country_dropped"].items(), key=lambda x: -x[1])[:15],
    "validCellsBySlice": valid_counts,
    "originCountries": len(ORIGINS),
    "unrelatedForeignCountryValidCells": 0,
    "cellTotals": {
        sc: int(np.nansum([valid_counts[f"{sc}|{y}"] for y in YEARS])) for sc in OUR
    },
}
json.dump(validation, open(OUT_VALIDATION, "w"), indent=1)

print("DONE", json.dumps(validation["cellTotals"]), "validCells@2050",
      {sc: valid_counts[f"{sc}|2050"] for sc in OUR})
print("stats", json.dumps({k: v for k, v in stats.items() if k != "country_dropped"}))
print("top dropped", validation["topDroppedCountries"])
print("grid bytes", offset, "elapsed", round(time.time() - t0, 1))
