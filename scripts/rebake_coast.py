#!/usr/bin/env python3
"""Rebuild the 0.05° coast-distance grid with geodesic distances and no 126.5 km cap.

Fixes in scripts/bake_geo.py:
  * previous EDT multiplied both axes by one sqrt(cos(lat)) factor, distorting N–S vs E–W
    distances by ±20–70% at mid/high latitudes;
  * previous uint8 encoding of 0.5 km units capped at 254 -> 126.5 km, making Delhi, Madrid,
    Nairobi and the Amazon all report an "exact" 126.5 km;
  * Caspian Sea coastline was treated as sea coast (it is an endorheic lake), which could wrongly
    score Baku-like points for sea-level rise. Exclude Caspian vertices from the ocean coastline.

New encoding (uint8, 7200x3600, row 0 = 90°N, col 0 = 180°W; 0 = ocean/water):
  1..128   : 0.5 km steps 0.5–64 km
  129..229 : 5 km steps 65–565 km
  230..253 : 50 km steps 600–1750 km
  254      : >= 1800 km
Decoded in server/geo.js. Lakes are detected separately from Natural Earth 10m lakes.

Inputs (downloaded on demand into data/raw/ne):
  ne_50m_land.geojson, ne_10m_coastline.geojson, ne_10m_lakes.geojson
Outputs:
  server/data/coast_0p05.bin
  server/data/lakes10.geojson  (for inland-water detection at point queries)
"""
import json
import os
import shutil
import time
import urllib.request

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NE = os.path.join(ROOT, "data", "raw", "ne")
OUT = os.path.join(ROOT, "server", "data")
os.makedirs(NE, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
FILES = {
    "ne_50m_land.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson",
    "ne_10m_coastline.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_coastline.geojson",
    "ne_10m_lakes.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson",
}
for fn, url in FILES.items():
    dest = os.path.join(NE, fn)
    if not os.path.exists(dest) or os.path.getsize(dest) < 100_000:
        print("downloading", fn, flush=True)
        urllib.request.urlretrieve(url, dest)
lakes_out = os.path.join(OUT, "lakes10.geojson")
if not os.path.exists(lakes_out) or os.path.getsize(lakes_out) != os.path.getsize(os.path.join(NE, "ne_10m_lakes.geojson")):
    shutil.copyfile(os.path.join(NE, "ne_10m_lakes.geojson"), lakes_out)

RES = 0.05
W, H = int(round(360 / RES)), int(round(180 / RES))  # 7200 x 3600

t0 = time.time()
print("rasterizing 1:50m land mask...", flush=True)
land = json.load(open(os.path.join(NE, "ne_50m_land.geojson")))
img = Image.new("L", (W, H), 0)
draw = ImageDraw.Draw(img)
for feat in land["features"]:
    geom = feat["geometry"]
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"] if geom["type"] == "MultiPolygon" else []
    for poly in polys:
        for ri, ring in enumerate(poly):
            pts = [((lon + 180.0) / RES, (90.0 - lat) / RES) for lon, lat in ring]
            if len(pts) >= 3:
                draw.polygon(pts, fill=255 if ri == 0 else 0)
land_mask = np.array(img, dtype=bool)
print("land cells", int(land_mask.sum()), f"[{time.time()-t0:.1f}s]", flush=True)

print("building 3D coastline KD-tree (excluding Caspian Sea)...", flush=True)
coast = json.load(open(os.path.join(NE, "ne_10m_coastline.geojson")))
pts = []
for feat in coast["features"]:
    geom = feat["geometry"]
    lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"] if geom["type"] == "MultiLineString" else []
    for line in lines:
        for lon, lat in line:
            # Caspian Sea (lon 46.4–54.9, lat 36.4–47.3) is an endorheic lake, not sea coast.
            if 36.4 <= lat <= 47.3 and 46.4 <= lon <= 54.9:
                continue
            pts.append((lon, lat))
pts = np.asarray(pts, dtype=np.float64)
lon_r = np.radians(pts[:, 0])
lat_r = np.radians(pts[:, 1])
xyz = np.column_stack((np.cos(lat_r) * np.cos(lon_r), np.cos(lat_r) * np.sin(lon_r), np.sin(lat_r)))
tree = cKDTree(xyz)
# Compact 3D coastline vertices (float64) for accurate harbor/ocean discrimination at point queries (server/geo.js).
xyz.astype("<f8").tofile(os.path.join(OUT, "coastline_xyz.bin"))
print("coast vertices", len(pts), f"[{time.time()-t0:.1f}s]", flush=True)

rows, cols = np.nonzero(land_mask)
lats = 90.0 - (rows + 0.5) * RES
lons = -180.0 + (cols + 0.5) * RES
lat_r = np.radians(lats)
lon_r = np.radians(lons)
R_EARTH = 6371.0088
dist_km = np.empty(len(rows), dtype=np.float64)
CHUNK = 500_000
for start in range(0, len(rows), CHUNK):
    end = min(len(rows), start + CHUNK)
    q = np.column_stack((
        np.cos(lat_r[start:end]) * np.cos(lon_r[start:end]),
        np.cos(lat_r[start:end]) * np.sin(lon_r[start:end]),
        np.sin(lat_r[start:end]),
    ))
    d, _ = tree.query(q, workers=-1, eps=0.0)
    dist_km[start:end] = 2 * R_EARTH * np.arcsin(np.clip(d / 2.0, 0, 1))

# Nonlinear encoding: 0 = ocean, 1..128 = 0.5 km steps to 64 km, 129..229 = 5 km steps 65..565,
# 230..253 = 50 km steps 600..1750, 254 = >=1800 km.
def encode(d):
    out = np.empty_like(d, dtype=np.uint8)
    m1 = d < 64.0
    out[m1] = np.clip(np.rint(np.maximum(d[m1], 0.5) * 2.0), 1, 128).astype(np.uint8)
    m2 = (~m1) & (d < 565.0)
    out[m2] = np.clip(129 + np.rint((d[m2] - 65.0) / 5.0), 129, 229).astype(np.uint8)
    m3 = (~m1) & (~m2) & (d < 1775.0)
    out[m3] = np.clip(230 + np.rint((d[m3] - 600.0) / 50.0), 230, 253).astype(np.uint8)
    m4 = (~m1) & (~m2) & (~m3)
    out[m4] = 254
    return out

code = np.zeros((H, W), dtype=np.uint8)
code[rows, cols] = encode(dist_km)
with open(os.path.join(OUT, "coast_0p05.bin"), "wb") as f:
    f.write(code.tobytes())
print("wrote coast_0p05.bin", code.shape, os.path.getsize(os.path.join(OUT, "coast_0p05.bin")), "bytes", flush=True)

def decode(c):
    if c == 0:
        return None
    if c <= 128:
        return c * 0.5
    if c <= 229:
        return 65.0 + (c - 129) * 5.0
    if c <= 253:
        return 600.0 + (c - 230) * 50.0
    return 1800.0

for name, lat, lon in [
    ("London", 51.5074, -0.1278), ("Sheffield", 53.3811, -1.4701), ("Paris", 48.8566, 2.3522),
    ("Berlin", 52.52, 13.405), ("Madrid", 40.4168, -3.7038), ("Istanbul", 41.0082, 28.9784),
    ("Lagos", 6.5244, 3.3792), ("Nairobi", -1.2921, 36.8219), ("Delhi", 28.6139, 77.209),
    ("Dhaka", 23.8103, 90.4125), ("Amazon", -3.4653, -62.2159), ("Cairo", 30.0444, 31.2357),
    ("Baku", 40.4093, 49.8671), ("Chicago", 41.8781, -87.6298), ("Venice", 45.4408, 12.3155),
    ("Miami", 25.7617, -80.1918), ("New York", 40.7128, -74.006), ("Caspian", 38.0, 51.0),
]:
    r = max(0, min(H - 1, int((90 - lat) / RES)))
    c = int(((lon + 180) % 360) / RES) % W
    print(f"  {name:10s} raw={int(code[r,c]):3d} -> {decode(int(code[r,c]))} km")
print("elapsed", round(time.time() - t0, 1), "s")
