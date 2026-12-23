#!/usr/bin/env python3
"""Bake the downloaded CCKP CMIP6 grids into a compact random-access int16 archive.

Outputs:
  data/baked/cckp_0p5.bin       int16 grids, row-major (lat south->north, lon west->east)
  server/data/cckp_manifest.json metadata with byte offsets and scales
"""
import json, os, sys, time
import numpy as np
import netCDF4 as nc
from scoring import heat_score, dry_score, wet_score, land_score

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
OUT = os.path.join(ROOT, "data", "baked")
os.makedirs(OUT, exist_ok=True)
os.makedirs(os.path.join(ROOT, "server", "data"), exist_ok=True)

MANIFEST_IN = json.load(open(os.path.join(ROOT, "data", "manifest_cckp.json")))

SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
BASE_PERIOD = "1995-2014"

VARS = {
    "tas": ("Mean temperature", "°C", "Annual mean near-surface air temperature (CMIP6 multi-model median)"),
    "hd35": ("Days above 35°C", "days/yr", "Days per year with daily maximum temperature ≥ 35°C"),
    "hd40": ("Days above 40°C", "days/yr", "Days per year with daily maximum temperature ≥ 40°C"),
    "tr": ("Tropical nights", "nights/yr", "Nights per year with daily minimum temperature ≥ 20°C"),
    "wbt": ("Mean wet-bulb temperature", "°C", "Annual mean wet-bulb temperature (Stull approximation)"),
    "spei12": ("12-month drought index (SPEI-12)", "index", "Standardized Precipitation-Evapotranspiration Index, 12-month. More negative = drier; below −1 is drought"),
    "cdd": ("Longest dry spell", "days/yr", "Longest run of consecutive days with < 1 mm precipitation"),
    "pr": ("Annual precipitation", "mm/yr", "Total annual precipitation"),
    "rx5day": ("Heaviest 5-day rain", "mm", "Maximum 5-day cumulative precipitation in a year"),
    "rx1day": ("Heaviest 1-day rain", "mm", "Maximum 1-day precipitation in a year"),
    "hi35": ("Days with heat index ≥35°C", "days/yr", "Days per year with NOAA heat index ≥ 35°C (feels-like temperature); future = 1995–2014 median baseline + anomaly percentile, clamped to 0–365 days"),
    "hi39": ("Days with heat index ≥39°C", "days/yr", "Days per year with NOAA heat index ≥ 39°C (feels-like temperature); future = 1995–2014 median baseline + anomaly percentile, clamped to 0–365 days"),
}
PCTS_FULL = {"hd35", "hd40", "spei12", "cdd", "pr", "rx5day", "rx1day", "hi35", "hi39"}

# Build download lookup keyed by (var, ds, pct, period)
files = {}
for it in MANIFEST_IN:
    files[(it["v"], it["ds"], it["pct"], it["period"])] = os.path.join(RAW, it["key"].replace("data/cmip6-x0.25/", ""))


def load_var_pct(var, ds, pct, period):
    fn = files[(var, ds, pct, period)]
    ds_nc = nc.Dataset(fn)
    vname = [k for k in ds_nc.variables if k.startswith("climatology-")][0]
    arr = np.ma.filled(ds_nc.variables[vname][0], np.nan).astype(np.float32)
    ds_nc.close()
    assert arr.shape == (721, 1440), (fn, arr.shape)
    # nearest 0.5-degree grid (720 x 360): original indices 1::2 on both axes
    sub = arr[1::2, 1::2]
    assert sub.shape == (360, 720), sub.shape
    return sub


# Storage
fout = open(os.path.join(OUT, "cckp_0p5.bin"), "wb")
manifest = {
    "grid": {"nlat": 360, "nlon": 720, "lat_min": -89.75, "lon_min": -179.75, "res": 0.5},
    "scenarios": SCENARIOS,
    "periods": PERIODS,
    "baseline": BASE_PERIOD,
    "vars": {},
}
offset = 0


def store_slice(meta, arr):
    global offset
    # arr float32 (360,720); missing -> -32768
    valid = np.isfinite(arr)
    if not valid.any():
        offset = (offset + 3) // 4 * 4
        meta["offset"] = offset
        meta["nbytes"] = arr.size * 2
        raw = np.full(arr.size, -32768, dtype="<i2").tobytes()
        fout.write(raw)
        offset += len(raw)
        meta.update({"scale": 1.0, "zero": 0.0, "min": None, "max": None, "missing": "-32768"})
        return
    vmin, vmax = float(np.nanmin(arr)), float(np.nanmax(arr))
    if vmax - vmin < 1e-6:
        vmax = vmin + 1e-6
    scale = (vmax - vmin) / 32000.0
    q = np.full(arr.size, -32768, dtype=np.int32)
    q_valid = np.rint((arr[valid] - vmin) / scale).astype(np.int32)
    q[valid.ravel()] = q_valid
    raw = q.astype("<i2").tobytes()
    offset = (offset + 3) // 4 * 4
    pad = offset - fout.tell()
    if pad:
        fout.write(b"\x00" * pad)
    meta["offset"] = offset
    meta["nbytes"] = len(raw)
    meta.update({"scale": scale, "zero": vmin, "min": vmin, "max": vmax, "missing": "-32768"})
    fout.write(raw)
    offset += len(raw)


def get_slice(var, ds, pct, period):
    return load_var_pct(var, ds, pct, period)


# Heat-index variables: future files are anomalies vs. 1995-2014; absolute = baseline + anomaly.
def load_hi(var, sc, period, pct):
    if sc == "baseline":
        fn = os.path.join(RAW, var, f"hi_{var}_base_{pct}.nc")
    else:
        fn = os.path.join(RAW, var, f"hi_{var}_{sc}_{period}_{pct}.nc")
    ds_nc = nc.Dataset(fn)
    vname = [k for k in ds_nc.variables if k.startswith(("climatology-", "anomaly-"))][0]
    arr = np.ma.filled(ds_nc.variables[vname][0], np.nan).astype(np.float32)
    ds_nc.close()
    sub = arr[1::2, 1::2]
    assert sub.shape == (360, 720)
    return sub

hi_base = {}
for var in ["hi35", "hi39"]:
    for pct in ["median", "p10", "p90"]:
        hi_base[(var, pct)] = load_hi(var, "baseline", BASE_PERIOD, pct)


def clamp_days(arr):
    """Annual day counts must stay within 0–365 days (fixes impossible baseline+pct sums)."""
    return np.clip(arr, 0.0, 365.0).astype(np.float32)


t0 = time.time()
# Raw vars
for var, (label, units, desc) in VARS.items():
    vm = {"label": label, "units": units, "description": desc, "slices": {}}
    pcts = ["median", "p10", "p90"] if var in PCTS_FULL else ["median"]
    for pct in pcts:
        arr = load_hi(var, "baseline", BASE_PERIOD, pct) if var in ("hi35", "hi39") else get_slice(var, "ensemble-all-historical", pct, BASE_PERIOD)
        if var in ("hi35", "hi39"):
            arr = clamp_days(arr)
        meta = {}
        store_slice(meta, arr)
        vm["slices"][f"baseline|{pct}"] = meta
        for sc in SCENARIOS:
            for period, pkey in PERIODS.items():
                if var in ("hi35", "hi39"):
                    # Future CCKP heat-index files are anomalies vs 1995–2014. Use the baseline
                    # median for every future percentile (baseline percentile + anomaly percentile
                    # is not a valid percentile of their sum and can exceed 365 days). Clamp 0–365.
                    arr = clamp_days(hi_base[(var, "median")] + load_hi(var, sc, period, pct))
                else:
                    arr = get_slice(var, f"ensemble-all-{sc}", pct, period)
                meta = {}
                store_slice(meta, arr)
                vm["slices"][f"{sc}|{pkey}|{pct}"] = meta
        print(f"stored {var} {pct} [{time.time()-t0:.0f}s]", flush=True)
    manifest["vars"][var] = vm

# Derived scores (median only): heat, dry, wet, land composite
score_defs = {
    "score_heat": ("Heat stress score", "0–100", "Composite of days >35°C, >40°C, tropical nights and increase in >35°C days"),
    "score_dry": ("Drying stress score", "0–100", "Composite of SPEI-12 drought index, dry-spell length and precipitation decline"),
    "score_wet": ("Rain-flood stress score", "0–100", "Composite of heaviest 5-day rain, heaviest 1-day rain and amplification vs. 1995–2014"),
    "score_land": ("Land climate stress", "0–100", "40% heat + 35% drying + 25% rain-flood. Excludes basin water stress and coastal exposure"),
}
scores_manifest = {k: {"label": v[0], "units": v[1], "description": v[2], "slices": {}} for k, v in score_defs.items()}

# Baselines for anomalies
base = {}
for var in ["hd35", "hd40", "tr", "spei12", "cdd", "pr", "rx5day", "rx1day", "hi35", "hi39"]:
    if var in ("hi35", "hi39"):
        base[var] = hi_base[(var, "median")]
    else:
        base[var] = get_slice(var, "ensemble-all-historical", "median", BASE_PERIOD)

for sc in SCENARIOS:
    for period, pkey in PERIODS.items():
        med = {}
        for v in ["hd35", "hd40", "tr", "spei12", "cdd", "pr", "rx5day", "rx1day"]:
            med[v] = get_slice(v, f"ensemble-all-{sc}", "median", period)
        med["hi35"] = clamp_days(hi_base[("hi35", "median")] + load_hi("hi35", sc, period, "median"))
        med["hi39"] = clamp_days(hi_base[("hi39", "median")] + load_hi("hi39", sc, period, "median"))
        hs = np.zeros((360, 720), dtype=np.float32)
        ds_ = np.zeros((360, 720), dtype=np.float32)
        ws = np.zeros((360, 720), dtype=np.float32)
        for i in range(360):
            for j in range(720):
                hs[i, j] = heat_score(med["hd35"][i, j], med["hd40"][i, j], med["tr"][i, j], med["hi35"][i, j], med["hi39"][i, j], base["hd35"][i, j])
                ds_[i, j] = dry_score(med["spei12"][i, j], med["cdd"][i, j], med["pr"][i, j], base["pr"][i, j])
                ws[i, j] = wet_score(med["rx5day"][i, j], med["rx1day"][i, j], base["rx5day"][i, j])
        ls = np.round(0.40 * hs + 0.35 * ds_ + 0.25 * ws, 2)
        for key, arr in [("score_heat", hs), ("score_dry", ds_), ("score_wet", ws), ("score_land", ls)]:
            meta = {}
            store_slice(meta, arr)
            scores_manifest[key]["slices"][f"{sc}|{pkey}|median"] = meta
        print(f"scores {sc} {pkey} [{time.time()-t0:.0f}s]", flush=True)

manifest["vars"].update(scores_manifest)
fout.close()
json.dump(manifest, open(os.path.join(ROOT, "server", "data", "cckp_manifest.json"), "w"), indent=1)
print("archive bytes", os.path.getsize(os.path.join(OUT, "cckp_0p5.bin")), "elapsed", round(time.time() - t0, 1))
