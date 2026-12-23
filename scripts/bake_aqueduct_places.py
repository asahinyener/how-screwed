#!/usr/bin/env python3
"""WRI Aqueduct 4.0 water stress and river-flood ratings for every city in the app's own list, so those need no live lookup.

Input: the .gdb folder inside https://files.wri.org/aqueduct/aqueduct-4-0-water-risk-data.zip (262 MB, CC BY 4.0).
Output: server/data/aqueduct_places.json. Same polygons, fields and values as the live service in server/aqueduct.js.
A city that falls in no basin, or on a border between two, is left out and still asks the live service.

  uv pip install --target <dir> pyogrio shapely
  .venv/bin/python -I scripts/bake_aqueduct_places.py <dir> <path to .gdb> [output.json]
"""
import json, os, re, sys
sys.path.insert(0, sys.argv[1])
import numpy as np, pyogrio, shapely

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[3] if len(sys.argv) > 3 else f"{ROOT}/server/data/aqueduct_places.json"
js = open(f"{ROOT}/server/aqueduct.js").read()
BASE = re.findall(r"'(\w+)'", re.search(r"BASE_FIELDS = \[(.*?)\];", js, re.S)[1])
FUTURE = ["pfaf_id"] + [f"{s}{y}_ws_x_{t}" for s in ("bau", "opt", "pes") for y in (30, 50, 80) for t in "rsl"]
cities = json.load(open(f"{ROOT}/server/data/places.json"))
pts = shapely.points([c["lon"] for c in cities], [c["lat"] for c in cities])
tree = shapely.STRtree(pts)


def look_up(layer, fields):
    """For each city: the index of its basin's row, or -1; plus the rows used."""
    hit, n, rows = np.full(len(pts), -1), np.zeros(len(pts), int), []
    for start in range(0, pyogrio.read_info(sys.argv[2], layer=layer)["features"], 5000):
        meta, _, geom, cols = pyogrio.raw.read(sys.argv[2], layer=layer, columns=fields, skip_features=start, max_features=5000)
        col = dict(zip(meta["fields"], cols))
        gi, pi = tree.query(shapely.from_wkb(geom), predicate="intersects")
        for g in np.unique(gi):
            mine = pi[gi == g]; hit[mine] = len(rows); n[mine] += 1
            rows.append([None if v is None or v != v else round(float(v), 9) if isinstance(v, (float, np.floating)) else int(v) if isinstance(v, np.integer) else str(v) for v in (col[f][g] for f in fields)])
    hit[n != 1] = -1
    return hit, rows


(hb, base), (hf, future) = look_up("baseline_annual", BASE), look_up("future_annual", FUTURE)
places = {f"{c['lat']:.3f},{c['lon']:.3f}": [int(b), int(f)] for c, b, f in zip(cities, hb, hf) if b >= 0 and f >= 0}
json.dump({"source": "WRI Aqueduct 4.0 (CC BY 4.0), https://doi.org/10.46830/writn.23.00061", "baseFields": BASE, "futureFields": FUTURE, "base": base, "future": future, "places": places},
          open(OUT, "w"), separators=(",", ":"), ensure_ascii=False)
print(f"{len(places)} of {len(cities)} cities, {len(base)} + {len(future)} basins, {os.path.getsize(OUT) / 1e6:.1f} MB")
