#!/usr/bin/env python3
"""Rasterise WRI Aqueduct 4.0 future water stress (withdrawal / renewable supply) to the 0.25 deg node grid.

Writes server/data/water_0p25.npz: ratio[scenario, year, 721, 1440] (row 0 = south), NaN where WRI has no basin or no data.
Scenario mapping and sentinels match aqueductStressAt() in server/synthesize.js.

Needs shapely:  uv pip install --target <dir> shapely ; PYTHONPATH=<dir> .venv/bin/python scripts/bake_water.py
"""
import json, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import shapely

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/aqueduct_water_risk/FeatureServer/0/query"
F = [f"{s}{y}_ws_x_r" for s in ("opt", "bau", "pes") for y in ("30", "50", "80")]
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


with ThreadPoolExecutor(4) as ex:
    feats = [f for p in ex.map(page, range(0, 16395, 750)) for f in p]
print(len(feats), "basins")
geoms, vals = [], []
for f in feats:
    row = [np.nan if f["attributes"][k] is None or abs(f["attributes"][k]) >= 1000 else f["attributes"][k] for k in F]
    # One polygon per outer (clockwise) ring. Holes belong to other basins, whose smaller rings win below.
    for r in (f.get("geometry") or {}).get("rings", []):
        if len(r) >= 4 and not shapely.is_ccw(shapely.linearrings(r)):
            geoms.append(shapely.make_valid(shapely.polygons(r))); vals.append(row)
vals = np.array(vals, float).reshape(-1, 3, 3)
lon, lat = np.meshgrid(-180 + np.arange(1440) * .25, -90 + np.arange(721) * .25)
pi, gi = shapely.STRtree(geoms).query(shapely.points(lon.ravel(), lat.ravel()), predicate="intersects")
cell = np.full(721 * 1440, -1); o = np.argsort(-shapely.area(np.array(geoms))[gi], kind="stable"); cell[pi[o]] = gi[o]
opt, bau, pes = vals[:, 0], vals[:, 1], vals[:, 2]
import warnings; warnings.simplefilter("ignore")
by = np.stack([opt, np.nanmean(np.stack([opt, bau]), 0), bau, pes])                  # ssp126, 245, 370, 585
out = np.where(cell >= 0, by[:, cell.clip(0)].transpose(0, 2, 1), np.nan).reshape(4, 3, 721, 1440)
np.savez_compressed(f"{ROOT}/server/data/water_0p25.npz", ratio=out.astype(np.float32))
print("cells with a basin", int((cell >= 0).sum()), "with data", int(np.isfinite(out[2, 1]).sum()))
