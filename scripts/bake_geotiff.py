#!/usr/bin/env python3
"""Export the map fields as GeoTIFFs for QGIS, ArcGIS, R and Python (public/data/*.tif).

EPSG:4326, 0.25 deg, 84.125N..60.125S, uint8 danger score 0-100, nodata 255, five bands: 1995-2014, 2030, 2050, 2070, 2090.
Reads public/fields, so it always equals the map. numpy only. Run: .venv/bin/python scripts/bake_geotiff.py
"""
import gzip, json, os, struct, zlib
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F, OUT = f"{ROOT}/public/fields", f"{ROOT}/public/data"
M = json.load(open(f"{F}/meta.json")); H, W, C = M["nlat"], M["nlon"], M["cells"]
bits = lambda n: np.unpackbits(np.frombuffer(gzip.open(f"{F}/{n}.fld").read(), np.uint8))[:H * W].astype(bool).reshape(H, W)
MASK, LAND = bits("mask"), bits("land")
CREDIT = "How Cooked? (CC BY 4.0). Based on data from the World Bank Climate Change Knowledge Portal, NASA, WRI Aqueduct and IPCC AR6, modified. Contact: cookedhow@gmail.com"
BANDS = ["1995-2014", "2030", "2050", "2070", "2090"]


def write(path, bands, desc, credit):
    rows = 64
    strips = [zlib.compress(b[y:y + rows].tobytes(), 9) for b in bands for y in range(0, H, rows)]
    md = "<GDALMetadata>" + "".join(f'<Item name="DESCRIPTION" sample="{i}" role="description">{n}</Item>' for i, n in enumerate(BANDS)) + "</GDALMetadata>"
    n = len(bands)
    tags = [(256, "I", [W]), (257, "I", [H]), (258, "H", [8] * n), (259, "H", [8]), (262, "H", [1]), (270, "s", desc), (273, "I", None),
            (277, "H", [n]), (278, "I", [rows]), (279, "I", [len(s) for s in strips]), (284, "H", [2]), (338, "H", [0] * (n - 1)), (339, "H", [1] * n), (33432, "s", credit),
            (33550, "d", [.25, .25, 0]), (33922, "d", [0, 0, 0, M["west"], M["north"], 0]),
            (34735, "H", [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326]), (42112, "s", md), (42113, "s", "255")]
    head = 8 + 2 + 12 * len(tags) + 4
    code = {"H": 3, "I": 4, "d": 12, "s": 2}
    enc = lambda t, v: v.encode() + b"\0" if t == "s" else struct.pack("<" + t * len(v), *v)
    size = lambda t, v: len(enc(t, v))
    off = head + sum((size(t, v) + 1 & ~1) for g, t, v in tags if v is not None and size(t, v) > 4) + 4 * len(strips)
    pos, offs = off, []
    for s in strips: offs.append(pos); pos += len(s)
    ifd, extra, at = b"", b"", head
    for g, t, v in tags:
        v = offs if v is None else v
        raw = enc(t, v); cnt = len(raw) if t == "s" else len(v)
        if len(raw) <= 4: ifd += struct.pack("<HHI", g, code[t], cnt) + raw.ljust(4, b"\0")
        else:
            ifd += struct.pack("<HHII", g, code[t], cnt, at); raw += b"\0" * (len(raw) & 1); extra += raw; at += len(raw)
    blob = b"II*\0" + struct.pack("<I", 8) + struct.pack("<H", len(tags)) + ifd + b"\0\0\0\0" + extra
    assert len(blob) == off, (len(blob), off)
    open(path, "wb").write(blob + b"".join(strips))


os.makedirs(OUT, exist_ok=True)
for sc in ("ssp126", "ssp245", "ssp370", "ssp585"):
    for mode in M["modes"]:
        if mode in ("storm", "overall"): continue  # contain CHAZ hurricane data without a confirmed licence, see LICENSE-DATA.md
        raw = np.frombuffer(gzip.open(f"{F}/{mode}-{sc}.fld").read(), np.uint8).reshape(5, C).copy()
        raw[0] = np.cumsum(raw[0], dtype=np.uint8)
        raw = np.cumsum(raw, 0, dtype=np.uint8)
        bands = []
        for p in raw:
            g = np.full((H, W), 255, np.uint8); g[MASK] = p * 2; g[~LAND] = 255; bands.append(g)
        write(f"{OUT}/{mode}-{sc}.tif", bands, f"How Cooked? {mode} danger score 0-100, {sc}. Data version {M['version']}. Bands: {', '.join(BANDS)}. A communication index, not a probability.", CREDIT)
print(len(os.listdir(OUT)), "files", sum(os.path.getsize(f"{OUT}/{f}") for f in os.listdir(OUT)) // 1024, "KB")
