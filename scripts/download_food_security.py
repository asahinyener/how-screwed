#!/usr/bin/env python3
"""Acquire FAOSTAT Suite of Food Security Indicators (FS) bulk ZIP.

Official keyless bulk download:
  https://bulks-faostat.fao.org/production/Food_Security_Data_E_All_Data_(Normalized).zip
Dataset: FAO Statistical Database (FAOSTAT), Suite of Food Security Indicators; latest update 2026-11-23.
Licence: FAO statistical database terms — CC BY 4.0 plus no-endorsement/no-promotion conditions
(https://www.fao.org/contact-us/terms/en/). FAOSTAT REST API requires auth; bulk download is keyless.

Outputs: data/raw/fao/food_security.zip + data/manifest_food_security.json
"""
import hashlib
import json
import os
import shutil
import time

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "fao")
MANIFEST = os.path.join(ROOT, "data", "manifest_food_security.json")
URL = "https://bulks-faostat.fao.org/production/Food_Security_Data_E_All_Data_(Normalized).zip"
DEST = os.path.join(RAW, "food_security.zip")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


os.makedirs(RAW, exist_ok=True)
if not (os.path.exists(DEST) and os.path.getsize(DEST) > 1_500_000):
    for attempt in range(4):
        try:
            with requests.get(URL, stream=True, timeout=120) as r:
                r.raise_for_status()
                tmp = DEST + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            os.replace(tmp, DEST)
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(3 + attempt * 3)

manifest = {
    "dataset": "FAOSTAT Suite of Food Security Indicators (Food Security and Nutrition domain)",
    "producingInstitution": "Food and Agriculture Organization of the United Nations (FAO), Statistics Division",
    "url": URL,
    "portal": "https://www.fao.org/faostat/en/#data/FS",
    "licence": "FAO statistical database terms — CC BY 4.0 plus no-endorsement/no-promotion conditions; cite FAO",
    "note": "National annual / 3-year-average indicators, not city-level. Cereal import dependency measures reliance on imported cereals, distinct from local production climate hazard.",
    "acquiredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "bytes": os.path.getsize(DEST),
    "sha256": sha256(DEST),
}
json.dump(manifest, open(MANIFEST, "w"), indent=1)
print("food security zip ready", manifest["bytes"], "bytes")
