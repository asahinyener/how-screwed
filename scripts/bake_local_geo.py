#!/usr/bin/env python3
"""Bake lightweight Natural Earth local-close-up geometry (rivers + coastline).

Inputs (public domain, downloaded to data/raw/ne/ if absent):
  ne_10m_rivers_lake_centerlines.geojson
  ne_10m_coastline.geojson

Outputs (committed, simplified ~1 km; used by server/localCloseup.js for local subsets):
  server/data/local_rivers.geojson
  server/data/local_coastline.geojson
"""
import json
import os
import urllib.request
from shapely.geometry import shape, mapping

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "ne")
OUT = os.path.join(ROOT, "server", "data")
os.makedirs(RAW, exist_ok=True)
BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"

FILES = [
    ("ne_10m_rivers_lake_centerlines.geojson", "local_rivers.geojson", 0.01, ["name", "name_en", "scalerank", "featurecla"]),
    ("ne_10m_coastline.geojson", "local_coastline.geojson", 0.01, ["featurecla"]),
]


def ensure(name):
    p = os.path.join(RAW, name)
    if os.path.exists(p) and os.path.getsize(p) > 10000:
        return p
    print("downloading", name, flush=True)
    tmp = p + ".part"
    with urllib.request.urlopen(BASE + name, timeout=120) as r, open(tmp, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, p)
    return p


for src, dst, simplify, keep in FILES:
    path = ensure(src)
    gj = json.load(open(path))
    feats = []
    for f in gj.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        try:
            g = shape(geom).simplify(simplify, preserve_topology=False)
            if g.is_empty:
                continue
            props = {}
            srcp = f.get("properties") or {}
            for k in keep:
                if srcp.get(k) is not None:
                    props[k] = srcp.get(k)
            feats.append({"type": "Feature", "properties": props, "geometry": mapping(g)})
        except Exception:
            continue
    out = {"type": "FeatureCollection", "features": feats,
           "metadata": {"source": "Natural Earth 1:10m (public domain)", "simplifyDeg": simplify,
                        "note": "Simplified for local close-up display and nearest-feature queries; not a navigational dataset."}}
    outp = os.path.join(OUT, dst)
    with open(outp, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {outp}: {len(feats)} features, {os.path.getsize(outp)/1e6:.2f} MB")
