#!/usr/bin/env python3
"""Download CCKP GPWv4 Rev11 / SSP-consistent population-count grids (0.25°).

Source collection:
  World Bank Climate Change Knowledge Portal (CCKP) S3 — population dataset `pop-x0.25/popcount`
  Historical: GPWv4 Revision 11 (CIESIN, 2018) 1995–2014 climatology.
  Future: Jones & O'Neill (2020) SSP population projections (SEDAC DOI 10.7927/m30p-j498),
          bundled by CCKP at 0.25° for SSP1-2.6, SSP2-4.5, SSP3-7.0 and SSP5-8.5.
  Scenario mapping: ssp126 -> gpw-v4-rev11-ssp126, ssp245 -> ssp245, ssp370 -> ssp370,
                    ssp585 -> ssp585. Historical baseline = gpw-v4-rev11-historical.

Outputs:
  data/raw/cckp/pop/*.nc
  data/manifest_population.json   (URLs, periods, SHA-256 checksums, sizes, licences)
"""
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "pop")
MANIFEST = os.path.join(ROOT, "data", "manifest_population.json")
BASE = "https://wbg-cckp.s3.amazonaws.com/"
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PERIODS = {"2020-2039": "2030", "2040-2059": "2050", "2060-2079": "2070", "2080-2099": "2090"}
BASE_PERIOD = "1995-2014"

items = []
base_key = "data/pop-x0.25/popcount/gpw-v4-rev11-historical/climatology-popcount-annual-mean_pop-x0.25_gpw-v4-rev11-historical_climatology_mean_1995-2014.nc"
items.append({
    "v": "popcount", "scenario": "baseline", "period": BASE_PERIOD, "pct": "mean",
    "key": base_key, "rel": "pop/popcount_historical_1995-2014.nc",
})
for sc in SCENARIOS:
    ds = f"gpw-v4-rev11-{sc}"
    for period, pkey in PERIODS.items():
        key = f"data/pop-x0.25/popcount/{ds}/climatology-popcount-annual-mean_pop-x0.25_{ds}_climatology_mean_{period}.nc"
        items.append({
            "v": "popcount", "scenario": sc, "period": period, "pct": "mean",
            "key": key, "rel": f"pop/popcount_{sc}_{period}.nc",
        })


def local_path(it):
    return os.path.join(RAW, it["rel"].replace("pop/", ""))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(it):
    dest = local_path(it)
    if os.path.exists(dest) and os.path.getsize(dest) > 100_000:
        return it, "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(BASE + it["key"], stream=True, timeout=120) as r:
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
bad = []
with ThreadPoolExecutor(max_workers=4) as ex:
    futs = [ex.submit(fetch, it) for it in items]
    for fut in as_completed(futs):
        it, status = fut.result()
        if status.startswith("ERR"):
            bad.append((it["key"], status))
if bad:
    raise SystemExit(f"download failures: {bad[:5]}")

manifest = {
    "dataset": "CCKP population count (GPWv4 Rev11 historical + SSP-consistent projections)",
    "producingInstitution": "World Bank Climate Change Knowledge Portal (CCKP); CIESIN GPWv4 Rev11; Jones & O'Neill (2020) SSP population projections via NASA SEDAC",
    "sourceUrl": "https://climateknowledgeportal.worldbank.org/",
    "doi": "10.7927/m30p-j498 (Jones & O'Neill 2020 SSP population grids); GPWv4 Rev11 CIESIN",
    "licence": "CCKP / CIESIN GPWv4 and SEDAC SSP population data; see source collection terms (CC BY 4.0 unless otherwise noted)",
    "grid": {"nlat": 721, "nlon": 1440, "lat_min": -90.0, "lon_min": -180.0, "res": 0.25, "note": "native CCKP 0.25° grid; 2x2 block-sum aggregated to 0.5° by scripts/bake_population.py"},
    "baseline": BASE_PERIOD,
    "periods": PERIODS,
    "scenarios": SCENARIOS,
    "units": "persons",
    "missingValueHandling": "masked cells treated as zero population; 2x2 block sum preserves total population",
    "acquiredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "items": [],
}
for it in items:
    p = local_path(it)
    it2 = dict(it)
    it2["bytes"] = os.path.getsize(p)
    it2["sha256"] = sha256(p)
    manifest["items"].append(it2)
os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
json.dump(manifest, open(MANIFEST, "w"), indent=1)
print(f"population files ready: {len(items)} in {time.time() - t0:.0f}s; total {sum(i['bytes'] for i in manifest['items']) / 1e6:.1f} MB")
