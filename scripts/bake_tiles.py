#!/usr/bin/env python3
"""Re-tile the native 0.25 deg archives so a place lookup reads one ~15 KB tile instead of 459 global grids.

Each tile holds 9x9 grid nodes (8x8 plus one shared edge, so bilinear sampling never needs a second tile)
for every variable, scenario, period and percentile. Values are the same quantised integers as the source
archives: scripts/test_fields.mjs checks that both paths return identical numbers.

Output: server/data/climate_tiles_{0,1}.bin (each below GitHub's 100 MB limit) + climate_tiles.json
Run after bake_climate_0p25.py / bake_heat_0p25.py: .venv/bin/python scripts/bake_tiles.py
"""
import json, os, sys, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_fields import D, MAN, NORTH_UP_COAST

T = 8


def quantised(arch, m):
    with open(f"{D}/{arch}.bin", "rb") as f:
        f.seek(m["offset"])
        d = np.frombuffer(zlib.decompress(f.read(m["clen"])), "<u2").reshape(721, 1440).astype(np.int64)
    if not m.get("delta"):
        return d.astype(np.uint16)
    bad = d == m.get("missing", 65535)
    step = np.where(bad, 0, d - 32768)
    step[:, 0] = np.where(bad[:, 0], 0, d[:, 0])
    cum = np.cumsum(step, 1)
    last = np.maximum.accumulate(np.where(bad, np.arange(1440), -1), 1)
    q = np.where(last >= 0, cum - np.take_along_axis(cum, np.maximum(last, 0), 1) + 65535, cum) % 65536
    return np.where(bad, 65535, q).astype(np.uint16)


def main():
    jobs, slices = [], {}
    for arch in ("heat_0p25", "climate_0p25"):
        for var, v in MAN[arch]["vars"].items():
            for key, m in v["slices"].items():
                slices[f"{var}|{key}"] = [len(jobs), m["scale"], m.get("valueOffset", 0) or 0]
                jobs.append((arch, m))
    with ThreadPoolExecutor(6) as ex:
        cube = np.stack(list(ex.map(lambda j: quantised(*j), jobs)))       # slices x 721 x 1440
    n = len(jobs)
    coast = NORTH_UP_COAST(np.fromfile(f"{D}/coast_0p05.bin", np.uint8).reshape(3600, 7200)) > 0
    fine = np.zeros((3605, 7205), bool); fine[2:3602, 2:7202] = coast
    land = ndimage.binary_dilation(fine.reshape(721, 5, 1441, 5).any((1, 3))[:, :1440], iterations=3)[::-1]
    cube = np.concatenate([cube, cube[:, :, :1]], 2)                        # wrap the dateline
    cube = np.concatenate([cube, np.repeat(cube[:, -1:], T, 1)], 1)         # pad past the pole
    todo = [(ti, tj) for ti in range(91) for tj in range(180)
            if land[ti*T:ti*T+T+1, np.arange(tj*T, tj*T+T+1) % 1440].any() and ti*T/4 - 90 >= -62]

    def pack(t):
        ti, tj = t
        a = cube[:, ti*T:ti*T+T+1, tj*T:tj*T+T+1].reshape(n, 81)
        d = np.diff(a, axis=1, prepend=np.uint16(0))                        # mod 65536 along the tile
        return zlib.compress(np.ascontiguousarray(d.astype("<u2")).view(np.uint8).reshape(-1, 2).T.tobytes(), 7)

    with ThreadPoolExecutor(8) as ex:
        blobs = list(ex.map(pack, todo, chunksize=64))
    index, files, off = {}, [open(f"{D}/climate_tiles_{i}.bin", "wb") for i in (0, 1)], [0, 0]
    half = sum(map(len, blobs)) / 2
    for (ti, tj), b in zip(todo, blobs):
        i = 0 if off[0] < half else 1
        files[i].write(b); index[ti * 180 + tj] = [i, off[i], len(b)]; off[i] += len(b)
    json.dump({"tile": T, "count": n, "slices": slices, "index": index, "source": MAN["climate_0p25"]["source"]},
              open(f"{D}/climate_tiles.json", "w"), separators=(",", ":"))
    print(len(todo), "tiles", n, "slices", [round(o / 1e6, 1) for o in off], "MB")


if __name__ == "__main__":
    main()
