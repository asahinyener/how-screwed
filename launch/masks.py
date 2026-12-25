"""What each danger is painted on: low shore from terrain, towns and woods from OpenStreetMap."""
import gzip, glob, math, os, struct
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from config import *
from fetch import SIZE, slug, world

def _varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, i

def _fields(b):
    i = 0
    while i < len(b):
        k, i = _varint(b, i); w = k & 7
        if w == 0: v, i = _varint(b, i)
        elif w == 2: n, i = _varint(b, i); v = b[i:i + n]; i += n
        else: n = 8 if w == 1 else 4; v = b[i:i + n]; i += n
        yield k >> 3, v

def _packed(b):
    out, i = [], 0
    while i < len(b): v, i = _varint(b, i); out.append(v)
    return out

def polygons(data, layer, classes):
    """Rings of the wanted classes in one vector tile, in 0..1 tile units; holes come as separate clockwise rings."""
    if data[:2] == b"\x1f\x8b": data = gzip.decompress(data)
    for f, lay in _fields(data):
        if f != 3: continue
        L = list(_fields(lay))
        if next(v for k, v in L if k == 1).decode() != layer: continue
        keys = [v.decode() for k, v in L if k == 3]; ext = next((v for k, v in L if k == 5), 4096)
        vals = [next((x.decode() for k2, x in _fields(v) if k2 == 1), None) for k, v in L if k == 4]
        for k, feat in L:
            if k != 2: continue
            F = dict(_fields(feat))
            if F.get(3) != 3: continue
            tags = _packed(F.get(2, b"")); props = {keys[a]: vals[b] for a, b in zip(tags[::2], tags[1::2])}
            if props.get("class") not in classes: continue
            g, i, x, y, ring = _packed(F[4]), 0, 0, 0, []
            while i < len(g):
                cmd, n = g[i] & 7, g[i] >> 3; i += 1
                if cmd == 7:
                    a = np.array(ring) / ext; area = np.dot(a[:, 0], np.roll(a[:, 1], -1)) - np.dot(a[:, 1], np.roll(a[:, 0], -1))
                    yield a, area < 0; ring = []; continue
                for _ in range(n):
                    dx, dy = g[i], g[i + 1]; i += 2; x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); ring.append((x, y))

def landcover(name, layer, classes):
    p = PLACES[name]; z = min(p["z"], 12); s = 2 ** (p["z"] - z); cx, cy = world(*p["look"], z)
    x0, y0 = cx - SIZE / 2 / s, cy - SIZE / 2 / s
    im = Image.new("L", (SIZE, SIZE)); d = ImageDraw.Draw(im)
    for tx in range(int(x0 // 256), int((x0 + SIZE / s) // 256) + 1):
        for ty in range(int(y0 // 256), int((y0 + SIZE / s) // 256) + 1):
            for ring, hole in polygons(open(f"{WORK}/tiles/vector/{z}-{tx}-{ty}.pbf", "rb").read(), layer, classes):
                d.polygon([((tx * 256 + a * 256 - x0) * s, (ty * 256 + b * 256 - y0) * s) for a, b in ring], fill=0 if hole else 255)
    return np.asarray(im) > 0

TOWN = ("residential", "suburb", "quarter", "neighbourhood", "commercial", "industrial", "retail")

def reach(name):
    """Metres the sea must rise at each pixel before water, coming from the sea, gets there (99 = never here)."""
    f = f"{WORK}/data/reach-{slug(name)}.npy"
    if os.path.exists(f): return np.load(f)
    t = np.asarray(Image.open(f"{WORK}/terrain/{slug(name)}.png")).astype(np.float32)
    el = nd.gaussian_filter(t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768, 1.2)
    wet = landcover(name, "water", ("ocean", "river", "lake", "canal", "dock", "bay")); el[wet] = np.minimum(el[wet], 0)
    out = np.full(el.shape, 99, np.float32); lab, _ = nd.label(el <= 0); big = np.bincount(lab.ravel()); big[0] = 0
    sea = lab == big.argmax(); out[sea] = 0; seen = sea
    for lv in np.arange(0.05, 3.01, 0.05):
        l, _ = nd.label(el <= lv); keep = np.zeros(l.max() + 1, bool); keep[np.unique(l[sea])] = True; keep[0] = False
        now = keep[l]; out[now & ~seen] = lv; seen = now | seen
    out = nd.median_filter(np.minimum(out, 6), 9); out[wet] = 0; np.save(f, out)  # drop specks smaller than a few streets
    return out
