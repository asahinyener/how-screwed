#!/usr/bin/env python3
"""Bake native 0.25° CCKP / NEX-GDDP-CMIP6 climate fields into a compressed point-lookup archive.

The original 0.5° archive was built by point-subsampling every other 0.25° cell. That creates
large cell-boundary errors for non-linear variables (tropical nights, dry spells, heavy rain,
heat-index days, local-relative extremes) and up to ~1–2°C / 10–30% errors for smooth fields.
This archive keeps native 0.25° medians for every core report variable plus local-relative and
weather-swing indicators so server/climateHighRes.js can bilinearly sample the four surrounding
cells at the exact query coordinate. Existing 0.5° slices are still used for model percentiles,
maps and symptom grids.

Inputs (raw downloads are ignored, under data/raw/cckp/):
  - core variables downloaded by scripts/download_cckp.py (tas, tr, wbt, spei12, cdd, pr,
    rx5day, rx1day) and scripts/download_hi.py (hi35, hi39)
  - local-relative files downloaded by scripts/download_local_relative.py (lr/*.nc)
  - swing variables txx, r20mm, cwd downloaded automatically here if absent

Outputs:
  server/data/climate_0p25.bin          zlib-compressed delta-encoded uint16 slices
  server/data/climate_0p25_manifest.json grid, variable/slice metadata, quantization
"""
import json
import os
import time
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed

import netCDF4 as nc
import numpy as np
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
OUT_BIN = os.path.join(ROOT, "server", "data", "climate_0p25.bin")
OUT_MAN = os.path.join(ROOT, "server", "data", "climate_0p25_manifest.json")
BASE_URL = "https://wbg-cckp.s3.amazonaws.com/"
SCENARIOS = ("ssp126", "ssp245", "ssp370", "ssp585")
PERIOD_KEYS = {"1995-2014": "baseline", "2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
MISSING = 65535
NBYTES_RAW = 721 * 1440 * 2

# Absolute variables: (scale, offset) -> stored uint16 = round((value - offset) / scale)
CORE_ABS = {
    "tas": (0.05, -100.0),
    "tr": (0.5, 0.0),
    "wbt": (0.05, -100.0),
    "spei12": (0.01, -20.0),
    "cdd": (0.5, 0.0),
    "pr": (1.0, 0.0),
    "rx5day": (1.0, 0.0),
    "rx1day": (1.0, 0.0),
    "txx": (0.05, -100.0),
    "r20mm": (0.5, 0.0),
    "cwd": (0.5, 0.0),
}
HI_VARS = {"hi35": (0.5, 0.0), "hi39": (0.5, 0.0)}
LR_VARS = {
    "tx95p": (0.5, 0.0),
    "wsdi": (0.5, 0.0),
    "r95p": (1.0, 0.0),
    "gsl": (0.5, 0.0),
    "fd": (0.5, 0.0),
}
SWING_DOWNLOAD_VARS = ("txx", "r20mm", "cwd")
PERIODS_FULL = ("1995-2014", "2020-2039", "2040-2059", "2060-2079", "2080-2099")
DATASETS = [("baseline", "ensemble-all-historical", "1995-2014")] + [
    (sc, f"ensemble-all-{sc}", p) for sc in SCENARIOS for p in PERIODS_FULL[1:]
]


def core_path(var, ds_name, pct, period):
    return os.path.join(RAW, var, ds_name, f"climatology-{var}-annual-mean_cmip6-x0.25_{ds_name}_climatology_{pct}_{period}.nc")


def lr_path(var, sc, period):
    if sc == "baseline":
        return os.path.join(RAW, "lr", f"{var}_historical_{period}.nc")
    return os.path.join(RAW, "lr", f"{var}_{sc}_{period}.nc")


def swing_path(var, sc, period):
    if sc == "baseline":
        return os.path.join(RAW, var, "ensemble-all-historical",
                            f"climatology-{var}-annual-mean_cmip6-x0.25_ensemble-all-historical_climatology_median_{period}.nc")
    ds_name = f"ensemble-all-{sc}"
    return os.path.join(RAW, var, ds_name,
                        f"climatology-{var}-annual-mean_cmip6-x0.25_{ds_name}_climatology_median_{period}.nc")


def ensure_swings():
    items = []
    for var in SWING_DOWNLOAD_VARS:
        for sc, period in [("baseline", "1995-2014")] + [(s, p) for s in SCENARIOS for p in PERIODS_FULL[1:]]:
            ds_name = "ensemble-all-historical" if sc == "baseline" else f"ensemble-all-{sc}"
            key = f"data/cmip6-x0.25/{var}/{ds_name}/climatology-{var}-annual-mean_cmip6-x0.25_{ds_name}_climatology_median_{period}.nc"
            items.append((swing_path(var, sc, period), key))

    def fetch(item):
        dest, key = item
        if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
            return "cached"
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        for attempt in range(4):
            try:
                with requests.get(BASE_URL + key, stream=True, timeout=180) as r:
                    r.raise_for_status()
                    tmp = dest + ".part"
                    with open(tmp, "wb") as f:
                        for chunk in r.iter_content(1 << 20):
                            f.write(chunk)
                os.replace(tmp, dest)
                return "ok"
            except Exception as e:
                if attempt == 3:
                    return f"ERR {key}: {e}"
                time.sleep(2 + attempt * 3)

    with ThreadPoolExecutor(max_workers=8) as ex:
        statuses = [f.result() for f in as_completed([ex.submit(fetch, it) for it in items])]
    bad = [s for s in statuses if str(s).startswith("ERR")]
    if bad:
        raise SystemExit(f"swing download failed: {bad[:2]}")


def read_clim(path, add_base=None, clip_days=False, clip_nonneg=False):
    d = nc.Dataset(path)
    vn = [k for k in d.variables if k.startswith(("climatology-", "anomaly-"))][0]
    arr = np.ma.filled(d.variables[vn][0], np.nan).astype(np.float32)
    d.close()
    assert arr.shape == (721, 1440), (path, arr.shape)
    if add_base is not None:
        arr = add_base + arr
    if clip_days:
        arr = np.clip(arr, 0.0, 365.0)
    if clip_nonneg:
        arr = np.clip(arr, 0.0, None)
    return arr


def store_slice(fout, offset, arr, scale, offset_val):
    valid = np.isfinite(arr)
    q = np.full(arr.shape, MISSING, dtype=np.uint16)
    q[valid] = np.clip(np.rint((arr[valid] - offset_val) / scale), 0, 65534).astype(np.uint16)
    qi = q.astype(np.int32)
    d = np.empty_like(qi)
    d[:, 0] = qi[:, 0]
    d[:, 1:] = (qi[:, 1:] - qi[:, :-1] + 32768) % 65536
    d[q == MISSING] = MISSING
    comp = zlib.compress(d.astype("<u2").tobytes(), 9)
    fout.write(comp)
    meta = {
        "offset": offset, "clen": len(comp), "nbytes": arr.size * 2,
        "scale": scale, "valueOffset": offset_val, "missing": MISSING,
        "delta": "horizontal-mod-65536",
        "min": float(np.nanmin(arr)) if valid.any() else None,
        "max": float(np.nanmax(arr)) if valid.any() else None,
    }
    return meta, offset + len(comp)


def main():
    t0 = time.time()
    ensure_swings()
    print(f"raw files ready [{time.time()-t0:.0f}s]", flush=True)
    manifest = {
        "version": 1,
        "grid": {"nlat": 721, "nlon": 1440, "lat_min": -90.0, "lon_min": -180.0, "res": 0.25},
        "source": "World Bank CCKP CMIP6 x0.25 ensemble-all / NASA NEX-GDDP-CMIP6; CC0 / CMIP6 terms",
        "encoding": {"dtype": "uint16-le delta horizontally mod 65536", "compression": "zlib", "missing": MISSING},
        "vars": {},
    }
    offset = 0
    with open(OUT_BIN, "wb") as fout:
        def put(vm, vname, slice_key, arr, scale, off):
            nonlocal offset
            meta, offset = store_slice(fout, offset, arr, scale, off)
            vm["slices"][slice_key] = meta

        # Core absolute variables (median only; old 0.5° slices remain for percentiles/ranges)
        for var, (scale, off) in CORE_ABS.items():
            vm = {"pcts": ["median"], "quantization": {"scale": scale, "valueOffset": off}, "slices": {}}
            for sc, period_label in [("baseline", "1995-2014")] + [(s, p) for s in SCENARIOS for p in PERIODS_FULL[1:]]:
                if var in SWING_DOWNLOAD_VARS:
                    arr = read_clim(swing_path(var, sc, period_label))
                else:
                    ds_name = "ensemble-all-historical" if sc == "baseline" else f"ensemble-all-{sc}"
                    arr = read_clim(core_path(var, ds_name, "median", period_label))
                key = "baseline|median" if sc == "baseline" else f"{sc}|{PERIOD_KEYS[period_label]}|median"
                put(vm, var, key, arr, scale, off)
            manifest["vars"][var] = vm
            print(f"stored {var} [{time.time()-t0:.0f}s]", flush=True)

        # Heat-index days: baseline climatology + future anomaly, clamped 0–365.
        for var, (scale, off) in HI_VARS.items():
            base = read_clim(os.path.join(RAW, var, f"hi_{var}_base_median.nc"), clip_days=True)
            vm = {"pcts": ["median"], "quantization": {"scale": scale, "valueOffset": off}, "slices": {}}
            put(vm, var, "baseline|median", base, scale, off)
            for sc in SCENARIOS:
                for period in PERIODS_FULL[1:]:
                    anom = read_clim(os.path.join(RAW, var, f"hi_{var}_{sc}_{period}_median.nc"))
                    arr = np.clip(base + anom, 0.0, 365.0)
                    put(vm, var, f"{sc}|{PERIOD_KEYS[period]}|median", arr, scale, off)
            manifest["vars"][var] = vm
            print(f"stored {var} [{time.time()-t0:.0f}s]", flush=True)

        # Local-relative variables: anomaly + historical baseline, clamped.
        for var, (scale, off) in LR_VARS.items():
            base = read_clim(lr_path(var, "baseline", "1995-2014"))
            if var == "r95p":
                base = np.clip(base, 0.0, None)
            else:
                base = np.clip(base, 0.0, 365.0)
            vm = {"pcts": ["median"], "quantization": {"scale": scale, "valueOffset": off}, "slices": {}}
            put(vm, var, "baseline|median", base, scale, off)
            for sc in SCENARIOS:
                for period in PERIODS_FULL[1:]:
                    anom = read_clim(lr_path(var, sc, period))
                    arr = base + anom
                    arr = np.clip(arr, 0.0, None) if var == "r95p" else np.clip(arr, 0.0, 365.0)
                    put(vm, var, f"{sc}|{PERIOD_KEYS[period]}|median", arr, scale, off)
            manifest["vars"][var] = vm
            print(f"stored lr {var} [{time.time()-t0:.0f}s]", flush=True)

    json.dump(manifest, open(OUT_MAN, "w"), indent=1)
    print(f"wrote {OUT_BIN} ({os.path.getsize(OUT_BIN)/1e6:.1f} MB) + manifest; elapsed {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
