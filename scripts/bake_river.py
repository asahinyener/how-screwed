#!/usr/bin/env python3
"""Rasterise WRI Aqueduct 4.0 baseline river-flood risk (rfr_cat 0 low .. 4 extremely high, 255 none) to the 0.25 deg grid.

Writes server/data/river_0p25.npz (row 0 = south). Needs shapely, like bake_water.py:
  PYTHONPATH=<dir> .venv/bin/python scripts/bake_river.py
"""
import json, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import shapely

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/aqueduct_water_risk/FeatureServer/1/query"
F = ["rfr_cat"]
OID = json.load(urllib.request.urlopen(URL[:-6] + "?f=json", timeout=60))["objectIdField"]


def page(off):
    q = dict(f="json", where="1=1", outFields=",".join(F), returnGeometry="true", outSR=4326, maxAllowableOffset=0.02,
             geometryPrecision=3, orderByFields=OID, resultOffset=off, resultRecordCount=750)
    for t in range(4):
        try:
            d = json.load(urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=90))
            if "features" in d: return d["features"]
        except Exception as e:
            err = e
    raise RuntimeError(f"page {off} failed")


with ThreadPoolExecutor(6) as ex:
    feats = [f for p in ex.map(page, range(0, 68506, 750)) for f in p]
print(len(feats), "basins")
geoms, vals = [], []
for f in feats:
    row = [np.nan if f["attributes"][k] is None or abs(f["attributes"][k]) >= 1000 else f["attributes"][k] for k in F]
    # One polygon per outer (clockwise) ring. Holes belong to other basins, whose smaller rings win below.
    for r in (f.get("geometry") or {}).get("rings", []):
        if len(r) >= 4 and not shapely.is_ccw(shapely.linearrings(r)):
            geoms.append(shapely.make_valid(shapely.polygons(r))); vals.append(row)
vals = np.array(vals, float)[:, 0]
lon, lat = np.meshgrid(-180 + np.arange(1440) * .25, -90 + np.arange(721) * .25)
pi, gi = shapely.STRtree(geoms).query(shapely.points(lon.ravel(), lat.ravel()), predicate="intersects")
cell = np.full(721 * 1440, -1); o = np.argsort(-shapely.area(np.array(geoms))[gi], kind="stable"); cell[pi[o]] = gi[o]
v = np.where(cell >= 0, vals[cell.clip(0)], np.nan)
cat = np.where((v >= 0) & (v <= 4), v, 255).astype(np.uint8).reshape(721, 1440)
np.savez_compressed(f"{ROOT}/server/data/river_0p25.npz", cat=cat)
print("cells by category", {int(a): int(b) for a, b in zip(*np.unique(cat, return_counts=True))})
