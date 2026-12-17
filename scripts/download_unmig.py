#!/usr/bin/env python3
"""Download UN DESA International Migrant Stock 2024 tables (DataHub long-CSV reshape)
and an ISO country-code crosswalk used by scripts/bake_crossborder.py.

Official source: United Nations Department of Economic and Social Affairs, Population
Division (2024), International Migrant Stock 2024, CC BY 3.0 IGO.
https://www.un.org/development/desa/pd/content/international-migrant-stock
"""
import os
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "unmig")
FILES = {
    "dest-origin.csv": "https://raw.githubusercontent.com/datasets/international-migrant-stock/main/data/destination-origin.csv",
    "by-dest.csv": "https://raw.githubusercontent.com/datasets/international-migrant-stock/main/data/by-destination.csv",
    "iso.csv": "https://raw.githubusercontent.com/lukes/ISO-3166-Countries-with-Regional-Codes/master/all/all.csv",
}
os.makedirs(RAW, exist_ok=True)
for name, url in FILES.items():
    dest = os.path.join(RAW, name)
    if os.path.exists(dest) and os.path.getsize(dest) > 5_000:
        print("cached", name, round(os.path.getsize(dest) / 1024), "KB")
        continue
    print("downloading", name)
    r = requests.get(url, timeout=120)
    r.raise_for_status()
    open(dest, "wb").write(r.content)
    print("saved", name, round(len(r.content) / 1024), "KB")
print("done ->", RAW)
