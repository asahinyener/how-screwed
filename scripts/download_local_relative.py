#!/usr/bin/env python3
"""Download CCKP local-relative / impact-relevant CMIP6 indicators (median, 0.25°).

Variables (all relative to the local 1995–2014 reference period in CCKP's anomaly files):
  tx95p  days with daily max temperature above the location's 1995–2014 95th percentile
  wsdi   Warm Spell Duration Index (days in warm spells: >=6 days above local p90)
  r95p   precipitation amount above the location's 1995–2014 95th percentile (mm)
  gsl    growing season length (days)
  fd     frost days (days with daily min temperature < 0°C)

CCKP S3 collection: data/cmip6-x0.25/<var>/ensemble-all-<historical|sspXXX>/
  historical: climatology-<var>-annual-mean_..._climatology_median_1995-2014.nc
  future:     anomaly-<var>-annual-mean_..._climatology_median_<period>.nc
Outputs: data/raw/cckp/lr/<var>_<scenario>_<period>.nc + data/manifest_local_relative.json
"""
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "lr")
MANIFEST = os.path.join(ROOT, "data", "manifest_local_relative.json")
BASE = "https://wbg-cckp.s3.amazonaws.com/"
VARS = ["tx95p", "wsdi", "r95p", "gsl", "fd"]
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
BASE_PERIOD = "1995-2014"

items = []
for var in VARS:
    key = (
        f"data/cmip6-x0.25/{var}/ensemble-all-historical/"
        f"climatology-{var}-annual-mean_cmip6-x0.25_ensemble-all-historical_climatology_median_{BASE_PERIOD}.nc"
    )
    items.append({"v": var, "scenario": "baseline", "period": BASE_PERIOD, "pct": "median",
                  "key": key, "rel": f"lr/{var}_historical_{BASE_PERIOD}.nc"})
    for sc in SCENARIOS:
        for period, pkey in PERIODS.items():
            key = (
                f"data/cmip6-x0.25/{var}/ensemble-all-{sc}/"
                f"anomaly-{var}-annual-mean_cmip6-x0.25_ensemble-all-{sc}_climatology_median_{period}.nc"
            )
            items.append({"v": var, "scenario": sc, "period": period, "pct": "median",
                          "key": key, "rel": f"lr/{var}_{sc}_{period}.nc"})


def dest_of(it):
    return os.path.join(RAW, os.path.basename(it["rel"]))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(it):
    dest = dest_of(it)
    if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
        return it, "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(BASE + it["key"], stream=True, timeout=180) as r:
                r.raise_for_status()
                tmp = dest + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            os.replace(tmp, dest)
            return it, "ok"
        except Exception as e:
            if attempt == 3:
                return it, f"ERR {e}"
            time.sleep(2 + attempt * 3)


t0 = time.time()
done = 0
bad = []
with ThreadPoolExecutor(max_workers=5) as ex:
    futs = [ex.submit(fetch, it) for it in items]
    for fut in as_completed(futs):
        it, status = fut.result()
        done += 1
        if status.startswith("ERR"):
            bad.append((it["key"], status))
        if done % 20 == 0 or done == len(items):
            print(f"local-relative download {done}/{len(items)} [{time.time()-t0:.0f}s]", flush=True)
if bad:
    raise SystemExit(f"download failures: {bad[:5]}")

manifest = {
    "dataset": "CCKP CMIP6 local-relative climate extremes and impact indicators (0.25°)",
    "producingInstitution": "World Bank Climate Change Knowledge Portal (CCKP) / NASA NEX-GDDP-CMIP6 multi-model ensemble",
    "sourceUrl": "https://climateknowledgeportal.worldbank.org/",
    "doi": "10.57966/b54h-7s87 (CCKP CMIP6 0.25°); 10.7917/OFSG3345 (NEX-GDDP-CMIP6)",
    "licence": "CC0 / CMIP6 terms via CCKP (see CCKP data citation and CMIP6 terms of use)",
    "grid": {"nlat": 721, "nlon": 1440, "lat_min": -90.0, "lon_min": -180.0, "res": 0.25},
    "baseline": BASE_PERIOD,
    "periods": PERIODS,
    "scenarios": SCENARIOS,
    "variables": {
        "tx95p": {"label": "Days above local 95th-percentile maximum temperature", "units": "days/yr",
                  "baselineNote": "1995–2014 local 95th percentile = 5% of days (constant 18.25 days/yr)", "product": "anomaly"},
        "wsdi": {"label": "Warm Spell Duration Index", "units": "days/yr",
                 "baselineNote": "days in warm spells (≥6 consecutive days with Tmax above local 1995–2014 p90)", "product": "anomaly"},
        "r95p": {"label": "Precipitation above local 95th-percentile wet day", "units": "mm/yr",
                 "baselineNote": "total annual precipitation from days above local 1995–2014 p95", "product": "anomaly"},
        "gsl": {"label": "Growing season length", "units": "days/yr", "baselineNote": "1995–2014 climatology", "product": "anomaly"},
        "fd": {"label": "Frost days (Tmin < 0°C)", "units": "days/yr", "baselineNote": "1995–2014 climatology", "product": "anomaly"},
    },
    "acquiredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "items": [],
}
for it in items:
    p = dest_of(it)
    it2 = dict(it)
    it2["bytes"] = os.path.getsize(p)
    it2["sha256"] = sha256(p)
    manifest["items"].append(it2)
json.dump(manifest, open(MANIFEST, "w"), indent=1)
print(f"local-relative files ready: {len(items)} in {time.time()-t0:.0f}s; total {sum(i['bytes'] for i in manifest['items'])/1e6:.1f} MB")
