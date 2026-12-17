#!/usr/bin/env python3
"""Bake Groundswell 1/8° population & internal climate-migration projections.

Inputs : data/raw/groundswell/zips/{iso3}.zip  (one GPKG per modelled country)
Outputs:
  server/data/groundswell_cells.bin     fixed-size cell records for point lookups
  server/data/groundswell_manifest.json per-country totals + cell block offsets
  server/data/groundswell_0p5.bin       quantised relative net change grids for the map layer
  server/data/groundswell_grid.json     offsets + metadata for the map layer grids
"""
import json, os, sqlite3, struct, tempfile, time, zipfile
from collections import defaultdict
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIPS = os.path.join(ROOT, "data", "raw", "groundswell", "zips")
OUT = os.path.join(ROOT, "server", "data")
os.makedirs(OUT, exist_ok=True)

YEARS = [("30", 2030), ("40", 2040), ("50", 2050)]
# Groundswell scenarios in fixed order
GS = [
    ("optimistic", "26", "2"),
    ("climate_friendly", "26", "4"),
    ("inclusive", "85", "2"),
    ("pessimistic", "85", "4"),
]
GS_NAMES = [g[0] for g in GS]
OUR = ["ssp126", "ssp245", "ssp370", "ssp585"]

manifest_in = json.load(open(os.path.join(ROOT, "data", "groundswell_manifest.json")))
codes = sorted(manifest_in.keys())

# 0.5° map grid (360 rows south->north, 720 cols west->east; centers -89.75..89.75, -179.75..179.75)
grid_net = np.zeros((4, 3, 360, 720), dtype=np.float64)  # GS scenario, year idx, row, col
grid_nc = np.zeros((4, 3, 360, 720), dtype=np.float64)
grid_cells = np.zeros((360, 720), dtype=np.int32)

cells_out = open(os.path.join(OUT, "groundswell_cells.bin"), "wb")
manifest = {
    "source": "Groundswell spatial population and migration projections (1/8°, SSPs/RCPs, 2010–2050)",
    "years": [2030, 2040, 2050],
    "gs_scenarios": GS_NAMES,
    "our_scenarios": OUR,
    "record_bytes": 4 + 12 * 4 + 6 * 4,
    "record_layout": "uint16 latIdx, uint16 lonIdx, int32[12] net (low/optimistic-or-proxy, climate_friendly, inclusive, pessimistic x 3 years), int32[6] ncPop (SSP2 x3, SSP4 x3)",
    "cell_deg": 0.125,
    "countries": {},
}
offset = 0
t0 = time.time()


def find_schema(cols):
    cols = set(cols)
    if "avg85450" in cols:
        return "avg", ["LpLpH", "GeWGH", "LpLpC", "GeWGC"]
    if "EM85450" in cols:
        return "EM", ["LLLH", "GWVH", "LLLC", "GWVC"]
    return None, None


for idx, code in enumerate(codes):
    zp = os.path.join(ZIPS, f"{code}.zip")
    if not os.path.exists(zp):
        print("MISSING ZIP", code, flush=True)
        continue
    try:
        z = zipfile.ZipFile(zp)
        gp_name = [n for n in z.namelist() if n.endswith(".gpkg")][0]
        tmp_dir = os.path.join(ROOT, "data", "raw", "groundswell", "tmp")
        os.makedirs(tmp_dir, exist_ok=True)
        gp_path = os.path.join(tmp_dir, f"{code}.gpkg")
        with open(gp_path, "wb") as f:
            f.write(z.read(gp_name))
        z.close()
    except Exception as e:
        print("EXTRACT FAIL", code, e, flush=True)
        continue
    con = sqlite3.connect(gp_path)
    cur = con.cursor()
    tables = [r[0] for r in cur.execute("select table_name from gpkg_contents where data_type='features'")]
    if not tables:
        print("NO TABLE", code, flush=True)
        con.close(); os.remove(gp_path); continue
    table = tables[0]
    cols = [r[1] for r in cur.execute(f'pragma table_info("{table}")')]
    ens_prefix, models = find_schema(cols)
    if ens_prefix is None:
        print("UNKNOWN SCHEMA", code, cols[:20], flush=True)
        con.close(); os.remove(gp_path); continue
    rtree = cur.execute("select name from sqlite_master where type='table' and name like 'rtree_%' and name not like '%node%' and name not like '%parent%' and name not like '%rowid%'").fetchall()
    rtree = rtree[0][0] if rtree else f"rtree_{table}_Shape"
    # Non-Africa files come from the 2021 Groundswell release, which has 3 scenarios (no RCP2.6+SSP2 "optimistic").
    # Use the low-emissions "climate-friendly" (RCP2.6+SSP4) scenario as the closest proxy for our low-emissions slot.
    proxy_opt = (ens_prefix == "avg")

    # Build ordered select list
    sel = ["r.minx", "r.maxx", "r.miny", "r.maxy"]
    # For each gs scenario and year: nc, ens, 4 models
    colmap = []
    for gi, (gname, rcp, ssp) in enumerate(GS):
        for yi, (yc, year) in enumerate(YEARS):
            names = {
                "nc": f"NC{ssp}{yc}",
                "ens": f"{ens_prefix}{rcp}{ssp}{yc}",
                "m0": f"{models[0]}{rcp}{ssp}{yc}",
                "m1": f"{models[1]}{rcp}{ssp}{yc}",
                "m2": f"{models[2]}{rcp}{ssp}{yc}",
                "m3": f"{models[3]}{rcp}{ssp}{yc}",
            }
            present = {k: (v if v in cols else None) for k, v in names.items()}
            colmap.append(present)
            for k in ["nc", "ens", "m0", "m1", "m2", "m3"]:
                sel.append(f'a."{present[k]}"' if present[k] else "NULL")

    sql = f'SELECT {", ".join(sel)} FROM "{table}" a JOIN "{rtree}" r ON a.OBJECTID = r.id'
    rows = cur.execute(sql)
    recs = bytearray()
    # totals[gi][yi] -> per model positive sums; pop sums
    pos_sums = [[ [0.0, 0.0, 0.0, 0.0] for _ in range(3)] for _ in range(4)]
    pop_sums = [[0.0 for _ in range(3)] for _ in range(4)]
    count = 0
    lat_min = 999.0; lat_max = -999.0; lon_min = 999.0; lon_max = -999.0
    for row in rows:
        minx, maxx, miny, maxy = row[0], row[1], row[2], row[3]
        if minx is None:
            continue
        lat = (miny + maxy) / 2.0
        lon = (minx + maxx) / 2.0
        lat_i = int(round((lat + 90.0) / 0.125))
        lon_i = int(round((lon + 180.0) / 0.125))
        lat_i = max(0, min(1440, lat_i)); lon_i = max(0, min(2880, lon_i))
        nets = []
        ncs = []
        p = 4
        rb = int((lat + 90.0) / 0.5); cb = int((lon + 180.0) / 0.5)
        rb = max(0, min(359, rb)); cb = max(0, min(719, cb))
        grid_cells[rb, cb] = 1
        for gi in range(4):
            for yi in range(3):
                mp = colmap[gi * 3 + yi]
                vals = row[p:p + 6]; p += 6
                nc, ens, m0, m1, m2, m3 = vals
                if nc is None or ens is None:
                    nets.append(0); ncs.append(0)
                    continue
                egi = 1 if (proxy_opt and gi == 0) else gi
                net = float(ens) - float(nc)
                nets.append(int(round(net)))
                ncs.append(int(round(max(0.0, float(nc)))))
                # pop totals keyed by Groundswell scenario (proxy: optimistic mirrors climate-friendly)
                pop_sums[egi][yi] += max(0.0, float(nc))
                for mi, mv in enumerate((m0, m1, m2, m3)):
                    if mv is not None:
                        diff = float(mv) - float(nc)
                        if diff > 0:
                            pos_sums[egi][yi][mi] += diff
                # map bins: accumulate net and nc populations
                grid_net[egi, yi, rb, cb] += net
                grid_nc[egi, yi, rb, cb] += max(0.0, float(nc))
        # record order: nets: 4 gs x 3 years; ncs: low slot (3), ssp4 (3)
        opt_net = nets[0:3]; cf_net = nets[3:6]; inc_net = nets[6:9]; pes_net = nets[9:12]
        opt_nc = ncs[0:3]; cf_nc = ncs[3:6]; inc_nc = ncs[6:9]; pes_nc = ncs[9:12]
        if proxy_opt:
            opt_net = cf_net  # slot 0 = low-emissions proxy (climate-friendly), NC still stored separately
        ordered_nets = opt_net + cf_net + inc_net + pes_net
        nc_ssp2 = inc_nc if proxy_opt else opt_nc
        nc_ssp4 = cf_nc
        ordered_ncs = [nc_ssp2[0], nc_ssp2[1], nc_ssp2[2], nc_ssp4[0], nc_ssp4[1], nc_ssp4[2]]
        recs += struct.pack("<HH12i6i", lat_i, lon_i, *ordered_nets, *ordered_ncs)
        count += 1
        lat_min = min(lat_min, lat); lat_max = max(lat_max, lat)
        lon_min = min(lon_min, lon); lon_max = max(lon_max, lon)
    con.close()
    try:
        os.remove(gp_path)
    except OSError:
        pass
    cells_out.write(recs)
    if proxy_opt:
        pos_sums[0] = list(pos_sums[1])
        pop_sums[0] = list(pop_sums[1])
    totals = {}
    for gi, gname in enumerate(GS_NAMES):
        totals[gname] = []
        for yi, (_, year) in enumerate(YEARS):
            ps = pos_sums[gi][yi]
            pop = pop_sums[gi][yi]
            mean = sum(ps) / 4.0 if any(ps) else 0.0
            totals[gname].append({
                "migrants": round(mean),
                "min": round(min(ps)),
                "max": round(max(ps)),
                "population": round(pop),
            })
    manifest["countries"][code] = {
        "offset": offset,
        "bytes": len(recs),
        "cells": count,
        "bbox": [round(lon_min, 4), round(lat_min, 4), round(lon_max, 4), round(lat_max, 4)],
        "totals": totals,
        "schema": ens_prefix,
        "optimistic_proxy": proxy_opt,
    }
    offset += len(recs)
    if idx % 10 == 0 or idx == len(codes) - 1:
        print(f"{idx+1}/{len(codes)} {code}: {count} cells, total cells so far, elapsed {time.time()-t0:.0f}s", flush=True)

cells_out.close()

# Save manifest
json.dump(manifest, open(os.path.join(OUT, "groundswell_manifest.json"), "w"), separators=(",", ":"))

# Build 0.5° relative-change grids for our four SSP mappings
slices = {}
out_grid = open(os.path.join(OUT, "groundswell_0p5.bin"), "wb")
goff = 0
scale = 0.01  # stored int16 = round(pct / 0.01) = round(pct * 100)

def mix_grid(weights):
    # weights: list of (gs_index, weight)
    net = np.zeros((3, 360, 720), dtype=np.float64)
    nc = np.zeros((3, 360, 720), dtype=np.float64)
    for gi, w in weights:
        net += grid_net[gi] * w
        nc += grid_nc[gi] * w
    return net, nc

MIXES = {
    "ssp126": [(0, 1.0)],
    "ssp245": [(0, 0.5), (2, 0.5)],
    "ssp370": [(2, 0.5), (3, 0.5)],
    "ssp585": [(3, 1.0)],
}
for sc in OUR:
    net, nc = mix_grid(MIXES[sc])
    for yi, year in enumerate([2030, 2040, 2050]):
        arr = np.full((360, 720), -32768, dtype=np.int16)
        valid = (grid_cells > 0) & (nc[yi] >= 25)
        pct = np.zeros((360, 720), dtype=np.float64)
        pct[valid] = (net[yi][valid] / nc[yi][valid]) * 100.0
        pct = np.clip(pct, -40.0, 40.0)
        q = np.rint(pct / scale).astype(np.int32)
        arr[valid] = np.clip(q[valid], -30000, 30000).astype(np.int16)
        # round offset to 4 bytes
        if goff % 4:
            pad = 4 - (goff % 4); out_grid.write(b"\x00" * pad); goff += pad
        raw = arr.astype("<i2").tobytes()
        slices[f"{sc}|{year}"] = {"offset": goff, "bytes": len(raw), "scale": scale, "min": -40.0, "max": 40.0, "missing": -32768}
        out_grid.write(raw)
        goff += len(raw)
out_grid.close()
json.dump({
    "grid": {"nlat": 360, "nlon": 720, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "note": "Relative net climate-attributable population change (%) per 0.5° cell; Groundswell horizon 2050; 0 = low signal; missing = -32768",
    "slices": slices,
}, open(os.path.join(OUT, "groundswell_grid.json"), "w"), indent=1)

print("DONE total cells:", sum(c["cells"] for c in manifest["countries"].values()), "countries:", len(manifest["countries"]), "cells bytes:", offset, "grid bytes:", goff, "elapsed", round(time.time() - t0, 1), flush=True)
