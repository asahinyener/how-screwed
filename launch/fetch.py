"""Download photos, terrain, land cover and our own numbers once, slowly, and keep them in WORK."""
import json, math, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import requests
from PIL import Image
from config import *

SIZE = 2500  # photo side in pixels: room for wide, tall and a slow push-in
SAT = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"  # 2016, CC BY 4.0. Later years are not free to use.
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
NET = requests.Session()
UA = {"User-Agent": "tile-fetch/1.0"}
slug = lambda n: n.lower().replace(" ", "-")

def world(lat, lon, z):
    n = 256 * 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

def get(url, file):
    if not os.path.exists(file):
        os.makedirs(os.path.dirname(file), exist_ok=True)
        for wait in (0, 3, 10, 30):
            time.sleep(wait)
            try: r = NET.get(url, headers=UA, timeout=30)
            except requests.RequestException: continue
            if r.ok: break
        else: raise SystemExit(f"could not fetch {url}")
        open(file + ".part", "wb").write(r.content); os.replace(file + ".part", file); time.sleep(0.05)
    return file

def mosaic(kind, url, name, ext):
    p = PLACES[name]; z = p["z"]; out = f"{WORK}/{kind}/{slug(name)}.png"
    if os.path.exists(out): return
    os.makedirs(os.path.dirname(out), exist_ok=True)
    cx, cy = world(*p["look"], z); x0, y0 = round(cx - SIZE / 2), round(cy - SIZE / 2)
    jobs = [(x, y) for x in range(x0 // 256, (x0 + SIZE - 1) // 256 + 1) for y in range(y0 // 256, (y0 + SIZE - 1) // 256 + 1)]
    im = Image.new("RGB", (SIZE, SIZE))
    with ThreadPoolExecutor(4) as ex:
        for (x, y), f in zip(jobs, ex.map(lambda t: get(url.format(z=z, x=t[0], y=t[1]), f"{WORK}/tiles/{kind}/{z}-{t[0]}-{t[1]}.{ext}"), jobs)):
            im.paste(Image.open(f).convert("RGB"), (x * 256 - x0, y * 256 - y0))
    im.save(out + ".part", "PNG"); os.replace(out + ".part", out); print(kind, name, flush=True)

def vectors(name):
    p = PLACES[name]; z = min(p["z"], 12)
    tj = json.load(open(get("https://tiles.openfreemap.org/planet", f"{WORK}/tiles/planet.json")))["tiles"][0]
    s = 2 ** (p["z"] - z); cx, cy = world(*p["look"], z); h = SIZE / 2 / s
    for x in range(int((cx - h) // 256), int((cx + h) // 256) + 1):
        for y in range(int((cy - h) // 256), int((cy + h) // 256) + 1):
            get(tj.format(z=z, x=x, y=y), f"{WORK}/tiles/vector/{z}-{x}-{y}.pbf")

NUMBERS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "numbers.json")

def settled(name):
    """Ask until recent weather is in and two answers in a row agree: the first visit to a place can give rougher numbers."""
    la, lo = PLACES[name]["at"]; old = None
    for _ in range(15):
        r = requests.get(API, params=dict(lat=la, lon=lo, name=name), timeout=60); r.raise_for_status(); d = r.json(); now = (d["sc"][PATHWAY], d["base"], d["seaFlood"])
        if now == old and not d["missing"]["observed"]: return d
        old = now; time.sleep(4)
    raise SystemExit(f"{name}: numbers did not settle")

def freeze():
    """Write the numbers the film uses, with the field each one comes from. The film reads only this file."""
    out = {"read": time.strftime("%Y-%m-%d"), "pathway": PATHWAY, "places": {}}
    for s in SHOTS + QUICK:
        d = settled(s["place"]); sc, k = d["sc"][PATHWAY], s["series"]; at = lambda x, y: round(float(np.interp(y, d["years"], sc[x])), 2)
        out["places"][s["place"]] = {"field": f"sc.{PATHWAY}.{k}", "shown": {str(y): at(k, y) for y in ([2026, YEAR] if s in SHOTS else [YEAR])}, "around 2000": d["base"].get(k),
            "years": d["years"], k: sc[k], "sea": sc["sea"], "rp100": (d["seaFlood"] or {}).get("rp100")}
        print("numbers", s["place"], out["places"][s["place"]]["shown"], flush=True)
    text = json.dumps(out, indent=1, ensure_ascii=False); open(NUMBERS, "w").write(re.sub(r"\[\s+([^\[\]]*?)\s+\]", lambda m: "[" + re.sub(r"\s+", " ", m[1]) + "]", text) + "\n")

if __name__ == "__main__":
    os.makedirs(f"{WORK}/data", exist_ok=True)
    if "--numbers" in sys.argv or not os.path.exists(NUMBERS): freeze()
    for s in SHOTS + QUICK:
        mosaic("photo", SAT, s["place"], "jpg"); vectors(s["place"])
        if s["paint"] in ("comes", "reach"): mosaic("terrain", DEM, s["place"], "png")
    out = f"{WORK}/photo/world.png"
    if not os.path.exists(out):
        im = Image.new("RGB", (2048, 2048))
        for x in range(8):
            for y in range(8): im.paste(Image.open(get(SAT.format(z=3, x=x, y=y), f"{WORK}/tiles/photo/3-{x}-{y}.jpg")).convert("RGB"), (x * 256, y * 256))
        im.save(out)
