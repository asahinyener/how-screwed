"""Draw every frame and pipe it to ffmpeg. python render.py wide|tall [first last step folder]  (the last four write stills)"""
import gzip, json, math, os, subprocess, sys
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
from functools import lru_cache
from multiprocessing import Pool
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage as nd
from config import *
from fetch import NUMBERS, SIZE, slug
from masks import TOWN, landcover, reach

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = (1920, 1080) if (sys.argv[1:] or ["wide"])[0] == "wide" else (1080, 1920)
TALL = H > W
SERIF = f"{ROOT}/node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff"
INK, BLACK = (246, 241, 231), np.array([7, 9, 11], np.float32)
STOPS = [(0, (38, 96, 98)), (20, (74, 142, 118)), (34, (226, 196, 92)), (48, (242, 145, 58)), (62, (232, 72, 50)), (78, (208, 32, 98)), (100, (176, 62, 220))]  # shared/story.js
danger = lambda v: np.stack([np.interp(v, [s[0] for s in STOPS], [s[1][k] for s in STOPS]) for k in range(3)], -1)
ease = lambda x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, x)))

# ---------- numbers ----------
@lru_cache(None)
def data(name): return json.load(open(NUMBERS))["places"][name]
def value(name, series, year):
    d = data(name); return float(np.interp(year, d["years"], d[series]))

# ---------- photos ----------
@lru_cache(4)
def photo(name):
    a = np.asarray(Image.open(f"{WORK}/photo/{slug(name)}.png"), np.float32) / 255
    k = np.clip(.40 / max(.12, float(np.median(a[500:2000, 500:2000]))), 1, 1.75)  # bring dark photos up to the same light
    a = 1 - (1 - np.clip(a, 0, 1)) ** k if k > 1 else a
    g = a.mean(-1, keepdims=True); a = np.clip(g + (a - g) * (1.12 - .5 * np.clip((g - .55) / .3, 0, 1)), 0, 1) * (1 - .16 * np.clip((g - .55) / .3, 0, 1))  # keep bright desert from burning out
    return Image.fromarray((a * 255).astype(np.uint8))

def view(im, zoom, mode=Image.BICUBIC):
    w, h = W / zoom, H / zoom; x, y = (SIZE - w) / 2, (SIZE - h) / 2
    return np.asarray(im.resize((W, H), mode, box=(x, y, x + w, y + h)), np.float32)

@lru_cache(4)
def mask(name, kind):
    if kind in ("comes", "reach"): return Image.fromarray(np.where(reach(name) == 0, 6, np.minimum(reach(name), 6)).astype(np.float32))
    m = landcover(name, "landcover", ("farmland",)) if kind == "dry" else landcover(name, "landuse", TOWN)
    return Image.fromarray(nd.gaussian_filter(m.astype(np.float32), 1.5 if kind == "dry" else 3))

rgb = lambda *c: np.array(c, np.float32)
def paint(s, a, zoom, year, enter):
    """What the number says, on the land it says it about. enter: 0..1 while the paint arrives."""
    n, kind = s["place"], s["paint"]; d = data(n); m = view(mask(n, kind), zoom, Image.BILINEAR)
    if kind in ("comes", "reach"):
        lv = (d["rp100"] + (value(n, "sea", year) if kind == "reach" else 0)) * enter
        if lv <= 0: return a
        wet = np.clip((lv - m) / .06 + .5, 0, 1)[..., None]; now = d["rp100"] + value(n, "sea", 2026); two = kind == "reach" and "run" in s
        edge = np.clip(wet[..., 0] - nd.gaussian_filter(wet[..., 0], 5), 0, 1)[..., None]
        new = np.clip((m - now) / .06 + .5, 0, 1)[..., None] if two else 0  # land the rising sea adds is brighter
        col = (rgb(14, 92, 150) if two else rgb(18, 142, 196)) * (1 - new) + rgb(64, 222, 246) * new
        return a * (1 - wet * .74) + col * wet * .74 + edge * rgb(110, 225, 255) * (.35 if two else .9)
    m = np.clip(m, 0, 1)[..., None]; g = a.mean(-1, keepdims=True) / 255
    base = d["around 2000"]; k = np.clip((value(n, s["series"], year) - base) / (value(n, s["series"], YEAR) - base), 0, 1) * enter  # how much was added since about 2000
    if kind == "dry":
        dust = np.concatenate([np.clip(g * 1.05 + .30, 0, 1) * 226, np.clip(g * 1.0 + .22, 0, 1) * 186, np.clip(g * .9 + .14, 0, 1) * 128], -1)
        return a * (1 - m * k * .85) + dust * m * k * .85
    soft = nd.zoom(nd.gaussian_filter(m[::8, ::8, 0], 7), 8, order=1)[:H, :W, None]
    if kind == "night":
        dark = a * rgb(.20, .25, .38) + rgb(4, 7, 16); a = a * (1 - enter) + dark * enter
        lamp = np.clip(g * 1.9 - .55, 0, 1) ** 1.5 * m
        return a + lamp * rgb(255, 150, 70) * (.35 * enter + .75 * k) + soft * k * rgb(150, 34, 10) * .75
    hot = np.concatenate([np.clip(g * 1.5 + .38, 0, 1) * 255, np.clip(g * 1.25 - .06, 0, 1) * 150, np.clip(g * .9 - .12, 0, 1) * 105], -1)
    q = m * k * .8; return a * (1 - q) + hot * q + soft * k * rgb(70, 12, 0)

# ---------- words ----------
@lru_cache(None)
def font(px): return ImageFont.truetype(SERIF, round(px))

@lru_cache(400)
def words(lines, shadow=1.0):
    """lines: (text, size, centre y, colour). Digits get equal width, so a running number stays still."""
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im)
    for text, px, y, col in lines:
        f = font(px)
        while f.getlength(text) > W * .87: px *= .97; f = font(px)
        cell = max(f.getlength(c) for c in "0123456789") if px >= CAP and any(c.isdigit() for c in text) else 0  # small lines do not run
        sup = font(px * .5); adv = [sup.getlength("2") if c == "²" else cell if c.isdigit() else f.getlength(c) for c in text]; x = (W - sum(adv)) / 2
        if not cell: d.text((W / 2, y), text, font=f, fill=col, anchor="mm"); continue
        for c, w in zip(text, adv):
            if c == "²": d.text((x + w / 2, y - px * .17), "2", font=sup, fill=col, anchor="mm"); x += w; continue
            d.text((x + w / 2, y), c, font=f, fill=col, anchor="mm"); x += w
    a = np.asarray(im, np.float32); al = a[..., 3] / 255; sh = 0
    if shadow:
        small = al.reshape(H // 4, 4, W // 4, 4).mean((1, 3)); up = lambda s: nd.zoom(np.minimum(nd.gaussian_filter(small, s) * (1 + s / 6), 1), 4, order=1)
        sh = np.minimum(up(1.5) * .75 + up(5) * .7 + up(18) * 1.1, .8) * shadow
    return a[..., :3], al[..., None], sh[..., None] if shadow else 0

def write(a, lines, alpha=1.0, shadow=1.0):
    rgb, al, sh = words(tuple(lines), shadow); a = a * (1 - sh * alpha); al = al * alpha
    return a * (1 - al) + rgb * al

U = 1080
BIG, SMALL, CAP, NOTE = (U * .19, U * .066, U * .076, U * .054) if not TALL else (U * .2, U * .075, U * .086, U * .062)
TINY = U * (.0225 if not TALL else .029)
MID, LOW = H * .47, H - (U * .15 if not TALL else U * .42)
def caption(place, year): return [(f"{place}, {year}", CAP, LOW, INK), (f"in a {WORLD}", NOTE, LOW + CAP * .88, INK)]
def number(s, year):
    small, big, over = s["text"]; v = value(s["place"], s["series"], year)
    big = "every year" if s["series"] == "floodYears" and v <= 1.5 else big.format(n=round(v))
    return [(big, BIG, MID, INK), (small, SMALL, MID + BIG * (-.72 if over else .72), INK)]

# ---------- globe ----------
@lru_cache(1)
def fields():
    F = f"{ROOT}/public/fields"; M = json.load(open(f"{F}/meta.json")); h, w = M["nlat"], M["nlon"]
    bits = lambda n: np.unpackbits(np.frombuffer(gzip.open(f"{F}/{n}.fld").read(), np.uint8))[:h * w].astype(bool).reshape(h, w)
    raw = np.frombuffer(gzip.open(f"{F}/{GLOBE_LAYER}-{PATHWAY}.fld").read(), np.uint8).reshape(5, M["cells"]).copy()
    raw[0] = np.cumsum(raw[0], dtype=np.uint8); raw = np.cumsum(raw, 0, dtype=np.uint8); mk, land = bits("mask"), bits("land"); g = np.zeros((5, h, w), np.float32)
    for k in range(5): g[k][mk] = raw[k] * 2
    return M, g * land, land.astype(np.float32), np.asarray(Image.open(f"{WORK}/photo/world.png"), np.float32)

def globe(p, year):
    M, g, land, world = fields(); R = min(W, H) * (.60 + .05 * p); lon0 = -100 + 190 * p; lat0 = math.radians(18)
    y, x = np.mgrid[:H, :W].astype(np.float32); x = (x - W / 2) / R; y = (H / 2 - y) / R; r2 = x * x + y * y; on = r2 < 1; z = np.sqrt(np.clip(1 - r2, 0, 1))
    lat = np.arcsin(np.clip(y * math.cos(lat0) + z * math.sin(lat0), -1, 1)); lon = np.arctan2(x, z * math.cos(lat0) - y * math.sin(lat0)) + math.radians(lon0)
    u = (np.degrees(lon) + 180) % 360 / 360; v = np.clip((1 - np.arcsinh(np.tan(np.clip(lat, -1.484, 1.484))) / math.pi) / 2, 0, 1)
    px = np.stack([nd.map_coordinates(world[..., k], [v * 2047, u * 2047], order=1, mode="nearest") for k in range(3)], -1)
    lum = px.mean(-1, keepdims=True); px = px * .55 + lum * .12
    yi = np.interp(year, M["years"], range(5)); i = min(3, int(yi)); f = g[i] + (g[i + 1] - g[i]) * (yi - i)
    at = [(M["north"] - np.degrees(lat)) * 4, ((np.degrees(lon) - M["west"]) % 360) * 4]
    s = nd.map_coordinates(f, at, order=1, mode="nearest"); l = nd.map_coordinates(land, at, order=1, mode="nearest"); s = s / np.maximum(l, .3)
    k = (np.clip((s - 42) / 16, 0, 1) * np.clip(l * 1.5 - .3, 0, 1) * .88)[..., None]
    shade = (.35 + .65 * z)[..., None]; a = (px * (1 - k) + danger(s) * (.62 + lum / 255 * .7) * k) * shade
    rim = np.exp(-np.clip(np.sqrt(r2) - 1, 0, 9) * 26) * (~on) * .35 + on * (1 - z) ** 3 * .35; edge = np.clip((1 - np.sqrt(r2)) * R, 0, 1)[..., None]
    return BLACK * (1 - edge) + a * edge + rim[..., None] * np.array([80, 130, 165], np.float32)

def ask(im, t):
    """The question builds up on one line, so nothing already read moves. In the tall version it takes two."""
    px = BIG * (.8 if not TALL else .95); f = font(px); rows = [QUESTION] if not TALL else [QUESTION[:1], QUESTION[1:]]
    for r, row in enumerate(rows):
        x = (W - f.getlength("".join(w for _, w in row).strip())) / 2
        for t0, w in row:
            if t >= t0 - 1e-6:
                l = Image.new("L", (W, H)); ImageDraw.Draw(l).text((x, H / 2 + (r - (len(rows) - 1) / 2) * px), w, font=f, fill=255, anchor="lm")
                k = np.asarray(l, np.float32)[..., None] / 255 * ease((t - t0 + .03) / .08); im = im * (1 - k) + np.array(INK, np.float32) * k
            x += f.getlength(w)
    return im

# ---------- one frame ----------
def frame(n):
    t = n / FPS
    if t < QUICK_AT:
        i = max(k for k, s in enumerate(SHOTS) if s["t"] <= t + 1e-6); s = SHOTS[i]; end = (SHOTS + [dict(t=QUICK_AT)])[i + 1]["t"]; u = t - s["t"]
        zoom = 1 + .07 * (u / (end - s["t"])); zoom *= 1 + .035 * math.exp(-u * 9)
        a, b = s["run"]; yr = 2026 + (YEAR - 2026) * ease((u - a) / (b - a)); year = round(yr); im = paint(s, view(photo(s["place"]), zoom), zoom, yr, ease((u - s["name"] + .15) / .5))
        if u < s["name"]: im = write(im, [(s["place"] + ".", BIG, MID, INK)])
        else: im = write(im, number(s, yr) + caption(s["place"], year))
        flash = math.exp(-u * 16) * .35
        return im * (1 - flash) + 255 * flash if n else im
    if t < GLOBE_AT:
        u = t - QUICK_AT
        for s in QUICK:
            if u < s["len"] - 1e-6: break
            u -= s["len"]
        z = 1.02 + u * .10; im = paint(s, view(photo(s["place"]), z), z, YEAR, ease(.35 + u / .2)); im = write(im, number(s, YEAR) + caption(s["place"], YEAR)); flash = math.exp(-u * 20) * .22
        return im * (1 - flash) + 255 * flash
    if t < BLACK_AT:
        p = (t - GLOBE_AT) / (BLACK_AT - GLOBE_AT); yr = GLOBE_YEARS[0] + (GLOBE_YEARS[1] - GLOBE_YEARS[0]) * min(1, p / .85)
        return write(globe(p, yr), [(str(round(yr)), BIG * 1.15, MID, INK), (GLOBE_SMALL, SMALL, LOW, INK), (f"in a {WORLD}", NOTE, LOW + CAP * .88, INK)])
    im = np.broadcast_to(BLACK, (H, W, 3)).copy(); fade = lambda t0, d=.12: ease((t - t0 + .034) / d)
    if t < LOGO_AT:
        return ask(im, t)
    im = write(im, [(LOGO, BIG * 1.1, H * .45, INK)], fade(LOGO_AT, .08), 0)
    im = write(im, ([(ADDRESS, SMALL * 1.15, H * .45 + BIG * .85, INK)] if ADDRESS else []) + [(TAGLINE, SMALL * .9, H * .45 + BIG * (1.35 if ADDRESS else .9), (190, 192, 188))], fade(LOGO_AT + .5, .3), 0)
    out = []
    for c in CREDITS:
        row = ""
        for w in c.split():
            if row and font(TINY).getlength(row + " " + w) > W * .86: out.append(row); row = w
            else: row = (row + " " + w).strip()
        out.append(row)
    y0 = H - U * (.05 if not TALL else .3) - len(out) * TINY * 1.32
    return write(im, [(c, TINY, y0 + k * TINY * 1.32, (128, 134, 132)) for k, c in enumerate(out)], fade(LOGO_AT + .5, .3), 0)

grain = np.random.default_rng(1).normal(0, 2.2, (H, W, 1)).astype(np.float32)
def pixels(n): return np.clip(frame(n) + np.roll(grain, (n * 37 % H, n * 91 % W), (0, 1)), 0, 255).astype(np.uint8)
def still(a): Image.fromarray(pixels(a[0])).save(a[1], quality=92)

if __name__ == "__main__":
    kind = (sys.argv[1:] or ["wide"])[0]
    for s in SHOTS + QUICK:
        if s["paint"] in ("comes", "reach"): reach(s["place"])
    with Pool(int(os.environ.get("JOBS", 5))) as pool:
        if len(sys.argv) > 2:
            a, b, st, folder = int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]; os.makedirs(folder, exist_ok=True)
            pool.map(still, [(n, f"{folder}/{n:04d}.jpg") for n in range(a, b, st)], 4); sys.exit()
        os.makedirs(OUT, exist_ok=True); silent = f"{WORK}/{kind}.mp4"
        ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-maxrate", "16M", "-bufsize", "30M", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-threads", "4", silent], stdin=subprocess.PIPE)
        for im in pool.imap(pixels, range(round(END * FPS)), 3): ff.stdin.write(im.tobytes())
        ff.stdin.close(); sys.exit(ff.wait())
