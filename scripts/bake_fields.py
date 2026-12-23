#!/usr/bin/env python3
"""Bake the browser-side map fields and the climate-analogue table (index v2).

Everything is computed from the native 0.25 deg archives (climate_0p25.bin, not in git, see server/data/CLIMATE_0P25.md; heat_0p25.bin),
plus water_0p25.npz and river_0p25.npz from scripts/bake_water.py and bake_river.py, so no downloads are needed. Scoring mirrors server/scoring.js exactly; scripts/test_fields.mjs checks that.

Outputs (.fld files are gzip)
  public/fields/mask.fld                 land mask, 1 bit per cell, row 0 = north
  public/fields/<mode>-<scenario>.fld    land cells only, uint8 score/2, planes 2005,2030,2050,2070,2090
                                         (plane 0 horizontally delta-coded, later planes minus the previous plane, mod 256)
  public/fields/meta.json
  server/data/analogues.json             1995-2014 climate vectors for large cities

Run: .venv/bin/python scripts/bake_fields.py   (about 20 s)
"""
import gzip, hashlib, json, os, zlib
import numpy as np
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "server", "data")
OUT = os.path.join(ROOT, "public", "fields")
SC = ("ssp126", "ssp245", "ssp370", "ssp585")
ANCHORS = ("2030", "2050", "2070", "2090")
MAN = {k: json.load(open(f"{D}/{k}_manifest.json")) for k in ("climate_0p25", "heat_0p25")}


def read(var, key):
    arch = "heat_0p25" if var in MAN["heat_0p25"]["vars"] else "climate_0p25"
    m = MAN[arch]["vars"][var]["slices"][key + "|median"]
    with open(f"{D}/{arch}.bin", "rb") as f:
        f.seek(m["offset"])
        d = np.frombuffer(zlib.decompress(f.read(m["clen"])), "<u2").reshape(721, 1440).astype(np.int64)
    miss = m.get("missing", 65535)
    if m.get("delta"):
        # A missing cell resets the running value to 65535, so accumulate from the last reset.
        bad = d == miss
        step = np.where(bad, 0, d - 32768)
        step[:, 0] = np.where(bad[:, 0], 0, d[:, 0])
        cum = np.cumsum(step, 1)
        idx = np.where(bad, np.arange(1440), -1)
        last = np.maximum.accumulate(idx, 1)
        at_reset = np.take_along_axis(cum, np.maximum(last, 0), 1)
        q = np.where(last >= 0, cum - at_reset + 65535, cum) % 65536
    else:
        bad, q = d == miss, d
    out = m.get("valueOffset", 0.0) + q * m["scale"]
    out[bad] = np.nan
    return out


def k(x, knots):
    a = np.array(knots, float)
    return np.interp(np.nan_to_num(x, nan=0.0), a[:, 0], a[:, 1])


def heat_abs(v, b):
    a = k(v["hd35"], [[0,0],[1,8],[5,22],[15,42],[30,58],[60,74],[120,88],[200,96],[300,100]])
    c = k(v["hd40"], [[0,0],[1,10],[5,30],[15,55],[30,74],[60,90],[120,100]])
    t = k(v["tr"], [[0,0],[10,10],[30,22],[60,38],[120,58],[200,78],[300,95],[365,100]])
    h = k(v["hi35"], [[0,0],[5,10],[15,22],[30,36],[60,52],[100,66],[150,78],[220,90],[300,100]])
    e = k(v["hi39"], [[0,0],[1,10],[5,28],[15,48],[30,65],[60,82],[100,92],[150,98],[220,100]])
    g = k(np.maximum(0, v["hd35"] - b["hd35"]), [[0,0],[5,15],[15,35],[30,55],[60,78],[120,95],[200,100]])
    return .20*a + .15*c + .25*h + .20*e + .10*t + .10*g


def heat_change(v, b):
    days = k(np.maximum(0, v["tx95p"] - 18.25), [[0,0],[10,14],[20,28],[40,48],[60,62],[90,76],[130,87],[200,96],[300,100]])
    peak = k(np.maximum(0, v["txx"] - b["txx"]), [[0,0],[1,15],[2,32],[3,48],[4,62],[5,75],[6,85],[8,100]])
    spell = k(np.maximum(0, v["wsdi"] - b["wsdi"]), [[0,0],[10,20],[25,38],[50,58],[100,78],[200,95],[300,100]])
    return np.where(np.isnan(v["wsdi"]), .6*days + .4*peak, .5*days + .3*peak + .2*spell)


def combine_heat(a, c):
    hi, lo = np.maximum(a, c), np.minimum(a, c)
    return hi + .25*lo*(1 - hi/100)


def dry(v, b):
    s = k(np.maximum(0, -v["spei12"]), [[0,0],[.25,8],[.5,20],[.75,35],[1,50],[1.25,65],[1.5,78],[2,92],[2.5,100]])
    c = k(v["cdd"], [[10,0],[20,5],[40,15],[60,27],[90,42],[120,56],[150,68],[200,82],[250,92],[365,100]])
    loss = np.where(b["pr"] > 1, np.maximum(0, (b["pr"] - v["pr"]) / np.maximum(b["pr"], 1) * 100), 0)
    p = k(loss, [[0,0],[5,10],[10,22],[20,45],[30,65],[40,82],[50,95],[60,100]])
    return np.where(np.isnan(v["spei12"]), np.nan, .5*s + .25*c + .25*p)


def wet(v, b):
    s5 = k(v["rx5day"], [[10,0],[25,6],[50,15],[75,24],[100,33],[150,48],[200,62],[300,78],[400,88],[600,97],[800,100]])
    s1 = k(v["rx1day"], [[5,0],[10,5],[25,15],[50,30],[75,42],[100,52],[150,68],[200,80],[300,93],[400,100]])
    r = k(v["rx5day"] / np.maximum(b["rx5day"], 5), [[1,0],[1.05,8],[1.1,18],[1.2,35],[1.35,55],[1.5,70],[1.75,85],[2,94],[2.5,100]])
    heavy = k(np.nan_to_num(v["r95p"] / np.maximum(b["r95p"], 20), nan=1), [[1,0],[1.1,10],[1.25,28],[1.5,50],[2,75],[3,100]])
    return .45*s5 + .25*s1 + .30*np.minimum(np.maximum(r, heavy), s5 + 30)


def water(ratio):
    return 0.7 * (np.where(np.isnan(ratio), np.nan, k(ratio, [[0,0],[.1,8],[.2,20],[.3,32],[.4,45],[.6,68],[.8,84],[1,94],[1.5,100]])))  # WATER_SHARE in server/scoring.js


def water_planes():
    """WRI windows (2030/2050/2080) at our anchors, as in aqueductStressAt(): 2030 held before, 2080 held after."""
    r = np.load(f"{D}/water_0p25.npz")["ratio"].astype(float)
    have = np.isfinite(r[2, 1])
    near = ndimage.distance_transform_edt(~have, return_distances=True, return_indices=True)
    fill = np.where(have | (near[0] > 2), r, r[(slice(None), slice(None)) + tuple(near[1])])   # coastal cells whose centre is just offshore
    a, b, c = fill[:, 0], fill[:, 1], fill[:, 2]
    return {sc: [water(x[i]) for x in (a, a, b, b + (c - b) * 2 / 3, c)] for i, sc in enumerate(SC)}


def fire(v, b):
    # fireDanger() in server/extreme.js
    hot = k(v["hd35"], [[0,0],[5,12],[15,30],[30,50],[60,72],[100,88],[150,100]])
    arid = k(np.maximum(0, -v["spei12"]), [[0,0],[.5,18],[1,42],[1.5,65],[2,82],[2.5,93],[3,100]])
    spell = k(v["cdd"], [[15,0],[30,10],[60,28],[100,50],[150,70],[220,88],[300,100]])
    low = k(v["pr"], [[50,90],[150,75],[300,55],[500,35],[800,16],[1200,5],[1800,0]])
    return (.34*hot + .40*arid + .14*spell + .12*low) * k(b["pr"], [[80,0],[250,1]])


def flood(cat, v, b):
    # floodScore() in server/scoring.js; category 255 = no WRI basin
    base = np.array([5, 15, 28, 42, 60] + [np.nan] * 251)[cat]
    return np.minimum(100, base * np.clip(v["rx5day"] / np.maximum(b["rx5day"], .1), .85, 1.5))


WARM = {"ssp126": (1.3, 1.55, 1.8), "ssp245": (1.3, 1.95, 2.7), "ssp370": (1.3, 2.35, 3.6), "ssp585": (1.3, 2.55, 4.4)}   # server/cooked.js


def storm(sc, year):
    # stormScore() in server/extreme.js
    m = json.load(open(f"{D}/chaz_manifest.json"))["slices"]
    i = np.clip(np.floor((-90 + np.arange(721) * .25 + 89.75) / .5 + .5).astype(int), 0, 359)
    j = np.floor((-180 + np.arange(1440) * .25 + 179.75) / .5 + .5).astype(int) % 720
    def g(p):
        s = m[f"tccat1|{p}"]; q = np.fromfile(f"{D}/chaz_0p5.bin", "<i2", 259200, offset=s["offset"]).reshape(360, 720)
        return np.where(q == s["missing"], 0, q * s["scale"])[np.ix_(i, j)]
    hist = g("hist"); odds = hist + (g("fut") - hist) * np.clip((year - 2005) / 45, 0, 1)
    w = round(float(np.interp(year, [2025, 2050, 2100], WARM[sc])), 2)
    s = k(odds * 100, [[.5,15],[1.5,28],[3,42],[6,58],[10,72],[15,82],[25,92],[40,100]]) * (1 + .05 * max(0, w - 1.3))
    return np.where(hist < .01, np.nan, np.clip(s, 0, 100))


def compound(a, b):
    c = combine_heat(np.nan_to_num(a), np.nan_to_num(b))
    return np.where(np.isnan(a) & np.isnan(b), np.nan, c)


def sea(sc, year, shore):
    """AR6 median sea-level rise at the nearest ocean cell, scored, on shoreline cells only."""
    m = json.load(open(f"{D}/regional_slr_manifest.json")); s = m["slices"][f"{sc}|p50|{year}"]
    g = np.fromfile(f"{D}/regional_slr_ar6.bin", "<i2", 181 * 360, offset=s["offset"]).reshape(181, 360).astype(float)
    bad = g == -32768
    g = g[tuple(ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True))] * s["scale"]
    i = np.rint(np.arange(721) * .25).astype(int); j = np.rint(np.arange(1440) * .25).astype(int) % 360
    return np.where(shore, k(np.maximum(0, g[np.ix_(i, j)]) * 100, [[0,0],[10,14],[20,24],[30,34],[40,45],[50,58],[70,76],[90,90],[120,100]]), 0.0)


def overall(*p):
    s = -np.sort(-np.stack([np.nan_to_num(x, nan=-1) for x in p]), 0)  # worst first, missing last
    w = np.array([.55, .30, .15] + [0] * (len(p) - 3))[:, None, None] * (s >= 0)
    return (w * s).sum(0) / w.sum(0)


def write_if_changed(path, data):
    data = gzip.compress(data, 9, mtime=0)                                 # the browser inflates it with DecompressionStream
    if not os.path.exists(path) or open(path, "rb").read() != data:
        open(path, "wb").write(data)


def main():
    os.makedirs(OUT, exist_ok=True)
    # Land mask from the 0.05 deg coast raster: any land in the cell, then one cell of padding so the
    # basemap's vector water polygons (drawn on top) give a crisp coastline.
    coast = np.fromfile(f"{D}/coast_0p05.bin", np.uint8).reshape(3600, 7200)
    north_up = NORTH_UP_COAST(coast)
    fine = np.zeros((3605, 7205), bool)
    fine[2:3602, 2:7202] = north_up > 0
    core = fine.reshape(721, 5, 1441, 5).any((1, 3))[:, :1440]           # row 0 = north, centred on 0.25 deg nodes
    r0, r1 = int((90 - 84) / .25), int((90 + 60) / .25) + 1               # 84N .. 60S
    pad = ndimage.binary_dilation(core, iterations=2)
    mask = pad[r0:r1]
    write_if_changed(f"{OUT}/mask.fld", np.packbits(mask).tobytes())

    write_if_changed(f"{OUT}/land.fld", np.packbits(core[r0:r1]).tobytes())     # unpadded land, for renderers without vector water
    dis = json.load(open(f"{D}/historical_disasters.json"))["events"]
    write_if_changed(f"{OUT}/events.fld", json.dumps([[round(e["lat"], 2), round(e["lon"], 2), e["type"], e["startDate"], e["title"], e.get("sourceUrl") or ""] for e in dis], ensure_ascii=False, separators=(",", ":")).encode())
    pl = sorted(json.load(open(f"{D}/places.json")), key=lambda p: -(p.get("pop") or 0))
    write_if_changed(f"{OUT}/places.fld", json.dumps([[p["name"], p["country"], round(p["lat"], 3), round(p["lon"], 3)] for p in pl], ensure_ascii=False, separators=(",", ":")).encode())

    names = ["hd35","hd40","tr","hi35","hi39","tx95p","txx","spei12","cdd","pr","rx5day","rx1day","wsdi","r95p"]
    base = {n: read(n, "baseline") for n in names}
    base["tx95p"] = np.full((721, 1440), 18.25)                            # 5% of days by definition
    nearest = ndimage.distance_transform_edt(~core[::-1], return_distances=False, return_indices=True)
    scores = {}
    stats = {}
    lat = np.linspace(-90, 90, 721)
    area = np.cos(np.radians(lat))[:, None] * np.ones((1, 1440)) * core[::-1] * (lat > -60)[:, None]

    wat = water_planes()

    lab, _ = ndimage.label(~core[::-1]); ocean = lab == np.bincount(lab[lab > 0]).argmax()
    shore = core[::-1] & ndimage.binary_dilation(ocean, np.ones((3, 3)), iterations=1)

    river = np.load(f"{D}/river_0p25.npz")["cat"]
    MODES = ("overall", "heat", "dry", "wet", "water", "fire", "sea", "flood", "storm")

    def score(v, wa, st):
        h = combine_heat(heat_abs(v, base), heat_change(v, base)); d = dry(v, base); w = wet(v, base)
        f = fire(v, base); fl = flood(river, v, base)
        return {"overall": overall(h, compound(d, f), compound(w, fl), wa, st), "heat": h, "dry": d, "wet": w, "water": wa, "fire": f, "flood": fl, "storm": st}

    for sc in SC:
        planes = [score(base, wat[sc][0], storm(sc, 2005))] + [score({n: read(n, f"{sc}|{y}") for n in names}, wat[sc][i + 1], storm(sc, int(y))) for i, y in enumerate(ANCHORS)]
        for p, y in zip(planes, (None,) + ANCHORS):
            p["sea"] = sea(sc, y, shore) if y else np.zeros((721, 1440))
        for mode in MODES:
            q = []
            for p in planes:
                a = p[mode][tuple(nearest)]                                 # coast padding takes its nearest land value
                a = np.nan_to_num(a, nan=0.0)[::-1][r0:r1]
                q.append(np.rint(np.clip(a, 0, 100) / 2).astype(np.uint8)[mask])
            enc = [np.diff(q[0], prepend=np.uint8(0))] + [q[i] - q[i-1] for i in range(1, 5)]
            write_if_changed(f"{OUT}/{mode}-{sc}.fld", np.concatenate(enc).astype(np.uint8).tobytes())
        for y, p in zip(("2005",) + ANCHORS, planes):
            o = p["overall"]
            stats[f"{sc}|{y}"] = [round(float((area * ((o >= lo) & (o < hi))).sum() / area.sum() * 100), 1)
                                  for lo, hi in ((0,20),(20,40),(40,60),(60,80),(80,101))]
    ver = hashlib.sha1(b"".join(open(f"{OUT}/{f}", "rb").read() for f in sorted(os.listdir(OUT)) if f.endswith(".fld"))).hexdigest()[:10]
    json.dump({"version": ver, "nlat": int(mask.shape[0]), "nlon": 1440, "north": 84.125, "south": -60.125, "west": -180.125,
               "cells": int(mask.sum()), "years": [2005, 2030, 2050, 2070, 2090], "modes": MODES,
               "landShareByBand": stats}, open(f"{OUT}/meta.json", "w"))
    for key, v in stats.items():
        print(key, v)

    # Climate analogues: 1995-2014 vectors for big cities, bilinear like the server's point sampler.
    V = ("tas", "txx", "hd30", "tr", "fd", "pr", "cdd")
    grids = {n: read(n, "baseline") for n in V}
    def at(g, la, lo):
        i, j = (la + 90) / .25, ((lo + 180) % 360) / .25
        i0, j0 = int(i), int(j); di, dj = i - i0, j - j0
        i1, j1 = min(720, i0 + 1), (j0 + 1) % 1440
        return g[i0, j0]*(1-di)*(1-dj) + g[i1, j0]*di*(1-dj) + g[i0, j1 % 1440]*(1-di)*dj + g[i1, j1]*di*dj
    cities = [p for p in json.load(open(f"{D}/places.json")) if (p.get("pop") or 0) >= 300_000 or p.get("capital")]
    rows = [[p["name"], p["country"], p["cc"], round(p["lat"], 3), round(p["lon"], 3), p.get("pop") or 0]
            + [round(float(at(grids[n], p["lat"], p["lon"])), 1) for n in V] for p in cities]
    json.dump({"vars": V, "period": "1995-2014", "cities": rows}, open(f"{D}/analogues.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(rows), "analogue cities; version", ver, "cells", int(mask.sum()))


def NORTH_UP_COAST(c):
    """The coast raster stores row 0 = north if Greenland-side rows hold land and Antarctica fills the bottom."""
    return c if (c[-100:] > 0).mean() > .9 else c[::-1]


if __name__ == "__main__":
    main()
