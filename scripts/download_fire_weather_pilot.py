#!/usr/bin/env python3
"""Acquire the NASA NEX-GDDP-FWI MME50 pilot windows (baseline + SSP2-4.5 2050 + SSP5-8.5 2090).

Source: NASA Earth Exchange NEX-GDDP-FWI, Canadian Forest Fire Weather Index System projections,
0.25° 60°S–90°N, annual MME50 files (NASA portal, public no-auth; Zenodo record 10433232).
Pilot scope only: 20 yearly files per window × 3 windows = 60 files (~2.6 GB). The full MME50
product for all 4 SSPs × 4 future windows is 340 files (~14.7 GB).

Known caveats (must be carried into manifests/API):
  - dataset is marked provisional / paper under review (no peer-reviewed dataset paper located);
  - portal hash.md5 entries were stale vs file mtimes (65/65 downloaded files mismatched);
  - severe boreal anomaly vs independent ERA5-FWI-SN at Fort McMurray/Yakutsk;
  - no data south of 60°S; unbounded DMC/DC/BUI in hyper-arid cells (we do not bake those);
  - NP95/Nmid reference period ~1951–1980, not the app's 1995–2014 baseline.

Outputs: data/raw/fwi/MME50_<scenario>_fwi_metrics_yearly_<year>.nc
         data/manifest_fire_weather.json (URLs, sizes, SHA-256, caveats)
"""
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "fwi")
MANIFEST = os.path.join(ROOT, "data", "manifest_fire_weather.json")
BASE = "https://data.nas.nasa.gov/gddpimpact/FWI/Yearly/MME/"
WINDOWS = [
    ("historical", list(range(1995, 2015))),
    ("ssp245", list(range(2040, 2060))),
    ("ssp585", list(range(2080, 2100))),
]
items = []
for ds, years in WINDOWS:
    for year in years:
        fn = f"MME50_{ds}_fwi_metrics_yearly_{year}.nc"
        items.append({"scenario": ds, "year": year, "filename": fn, "key": fn, "url": BASE + fn})


def dest_of(it):
    return os.path.join(RAW, it["filename"])


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(it):
    dest = dest_of(it)
    if os.path.exists(dest) and os.path.getsize(dest) > 40_000_000:
        return it, "cached"
    os.makedirs(RAW, exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(it["url"], stream=True, timeout=180) as r:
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
            time.sleep(3 + attempt * 4)


t0 = time.time()
bad = []
with ThreadPoolExecutor(max_workers=4) as ex:
    for fut in as_completed([ex.submit(fetch, it) for it in items]):
        it, status = fut.result()
        if status.startswith("ERR"):
            bad.append((it["filename"], status))
if bad:
    raise SystemExit(f"download failures: {bad[:5]}")

manifest = {
    "dataset": "NASA NEX-GDDP-FWI MME50 pilot (Canadian FWI projections, 0.25°, 60°S–90°N)",
    "producingInstitution": "NASA Earth Exchange (NEX), NASA Ames Research Center; derived from NEX-GDDP-CMIP6",
    "portal": "https://data.nas.nasa.gov/gddpimpact/FWI/",
    "zenodo": "https://doi.org/10.5281/zenodo.10433232 (code / record v1.1; no NetCDF files on Zenodo)",
    "licence": "NASA portal provisional/as-is; Zenodo record metadata CC0 1.0; code MIT; source CMIP6 models CC BY 4.0 — confirm redistribution terms with NASA before shipping",
    "status": "provisional / unreviewed; portal hash.md5 checksums stale in audit (65/65 downloaded yearly MME files mismatched); not used in public EWI/UI pending validation",
    "pilotWindows": {"baseline": [1995, 2014], "2050": ("ssp245", [2040, 2059]), "2090": ("ssp585", [2080, 2099])},
    "knownIssues": [
        "Severe boreal Canada/Siberia anomaly vs independent ERA5-FWI-SN (Fort McMurray 2023 MME50 FWI_P95 6.0 vs ERA5-FWI-SN max 48.9 / 22 days >30)",
        "No grid data south of 60°S",
        "Annual mean FWI is winter-diluted; use FWI_P95/N30/N45, not annual mean",
        "Raw DMC/DC/BUI contain unphysical extremes in hyper-arid cells and are not baked",
        "FWI_NP95/Nmid reference period is ~1951–1980, not 1995–2014",
        "Dataset/provisional paper under review; checksum list stale",
    ],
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
print(f"FWI pilot files ready: {len(items)} in {time.time()-t0:.0f}s; total {sum(i['bytes'] for i in manifest['items'])/1e9:.2f} GB")
