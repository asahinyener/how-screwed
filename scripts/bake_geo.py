#!/usr/bin/env python3
"""Bake offline geography helpers: land mask / coast distance grid + compact place list."""
import json, os, math, time, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NE = os.path.join(ROOT, "data", "raw", "ne")
OUT = os.path.join(ROOT, "server", "data")
os.makedirs(OUT, exist_ok=True)
os.makedirs(NE, exist_ok=True)

# Fetch Natural Earth inputs on demand (public domain).
NE_FILES = {
    "land50.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson",
    "places10.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson",
    "countries50.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson",
}
for fn, url in NE_FILES.items():
    dest = os.path.join(NE, fn)
    if not os.path.exists(dest) or os.path.getsize(dest) < 100_000:
        print("downloading", fn, flush=True)
        urllib.request.urlretrieve(url, dest)

RES = 0.05
W, H = int(round(360 / RES)), int(round(180 / RES))  # 7200 x 3600

print("rasterizing land polygons...", flush=True)
t0 = time.time()
land = json.load(open(os.path.join(NE, "land50.geojson")))
img = Image.new("L", (W, H), 0)
draw = ImageDraw.Draw(img)
for feat in land["features"]:
    geom = feat["geometry"]
    polys = []
    if geom["type"] == "Polygon":
        polys = [geom["coordinates"]]
    elif geom["type"] == "MultiPolygon":
        polys = geom["coordinates"]
    for poly in polys:
        for ri, ring in enumerate(poly):
            pts = [((lon + 180.0) / RES, (90.0 - lat) / RES) for lon, lat in ring]
            if len(pts) >= 3:
                draw.polygon(pts, fill=255 if ri == 0 else 0)
# Antarctica ring in Natural Earth is usually closed along -90; fine.
mask = np.array(img, dtype=bool)
print("land fraction", mask.mean(), "elapsed", round(time.time() - t0, 1), flush=True)

print("distance transform...", flush=True)
# EDT gives distance (in pixels) from each land pixel to the nearest ocean pixel.
dt = distance_transform_edt(mask)
lats = 90.0 - (np.arange(H) + 0.5) * RES
km_per_px_lat = 111.32 * RES
scale_lat = km_per_px_lat * np.sqrt(np.cos(np.radians(np.clip(lats, -89.0, 89.0))))
dist_km = dt * scale_lat[:, None]
# encode: 0 = ocean; 1..254 = 0.5 km units; 255 = > 126.5 km (or polar/unknown)
code = np.zeros((H, W), dtype=np.uint8)
land_pos = dist_km > 0
code[land_pos] = np.clip(1 + np.rint(dist_km[land_pos] * 2), 1, 254).astype(np.uint8)
code[land_pos & (dist_km > 126.5)] = 254
# Dedicated far-inland sentinel is not needed; 254+ km = at least 127 km.
with open(os.path.join(OUT, "coast_0p05.bin"), "wb") as f:
    f.write(code.tobytes())
print("coast grid", code.shape, os.path.getsize(os.path.join(OUT, "coast_0p05.bin")), "bytes; elapsed", round(time.time() - t0, 1), flush=True)

# Compact populated places
places = json.load(open(os.path.join(NE, "places10.geojson")))
countries = json.load(open(os.path.join(NE, "countries50.geojson")))

# map adm0_a3 / name -> continent
cont_by_a3 = {}
cont_by_name = {}
for f in countries["features"]:
    p = f["properties"]
    cont = p.get("CONTINENT") or p.get("REGION_UN") or ""
    cont_by_a3[p.get("ADM0_A3")] = cont
    cont_by_a3[p.get("ISO_A3")] = cont
    cont_by_name[p.get("ADMIN")] = cont
    cont_by_name[p.get("NAME")] = cont

rows = []
for f in places["features"]:
    p = f["properties"]
    lon, lat = f["geometry"]["coordinates"][:2]
    name = (p.get("nameascii") or p.get("name") or "").strip()
    if not name:
        continue
    country = (p.get("adm0name") or "").strip()
    cont = cont_by_a3.get(p.get("adm0_a3")) or cont_by_name.get(country) or ""
    rows.append({
        "name": name,
        "country": country,
        "cc": (p.get("iso_a2") or "").lower(),
        "lat": round(float(lat), 4),
        "lon": round(float(lon), 4),
        "pop": int(p.get("pop_max") or 0),
        "continent": cont,
        "capital": bool(p.get("adm0cap")),
        "rank": int(p.get("scalerank") or 9),
    })
# Deduplicate by name+rounded coordinate
seen = set(); uniq = []
for r in rows:
    k = (r["name"].lower(), round(r["lat"], 1), round(r["lon"], 1))
    if k in seen:
        continue
    seen.add(k); uniq.append(r)

json.dump(uniq, open(os.path.join(OUT, "places.json"), "w"), separators=(",", ":"))
# Countries geojson (copy)
import shutil
shutil.copyfile(os.path.join(NE, "countries50.geojson"), os.path.join(OUT, "countries50.geojson"))
print("places", len(uniq), "with >=200k pop:", sum(1 for r in uniq if r["pop"] >= 200000), "elapsed", round(time.time() - t0, 1))
print("continents", {c: sum(1 for r in uniq if r["continent"] == c and r["pop"] >= 200000) for c in sorted(set(r["continent"] for r in uniq))})
