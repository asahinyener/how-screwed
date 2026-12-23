#!/usr/bin/env python3
"""Download open historical climate-disaster sources (2020 -> present).

All sources are public/open (no API key):
  - GDACS public API (UN/EC): Orange/Red flood, drought, tropical cyclone and wildfire alerts, 2020-2026
  - EFFIS/JRC WFS (Copernicus EU): burnt-area polygons >= 1000 ha in Europe/MENA, 2020-2025
  - NIFC WFPI fire perimeter history via public ArcGIS REST (US): fires >= 5000 acres, 2020-2024
  - NASA EONET v3 (public): IRWIN wildfire events >= 5000 acres, 2025-2026 (fills NIFC's published lag)

Raw files are cached under data/raw/disasters/ (git-ignored). Process with:
  .venv/bin/python scripts/bake_historical_disasters.py
or system python with requests/shapely.
"""
import json
import os
import time
import urllib.parse
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "disasters")
os.makedirs(RAW, exist_ok=True)
UA = {"User-Agent": "how-cooked/1.0 (open climate evidence; contact via repository)"}


def save(name, obj):
    p = os.path.join(RAW, name)
    with open(p, "w") as f:
        json.dump(obj, f)
    print(f"wrote {name} ({os.path.getsize(p)/1024:.0f} KB)", flush=True)


def fetch_json(url, params=None, timeout=60, tries=4, pause=2.0):
    last = None
    for i in range(tries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=timeout)
            if r.status_code == 200:
                return r.json()
            last = f"HTTP {r.status_code}"
            if r.status_code == 400:
                break
        except Exception as e:
            last = f"{type(e).__name__}: {e}"
        time.sleep(pause * (i + 1))
    print("  failed", url, params, last, flush=True)
    return None


# ---------- 1. GDACS (global floods, droughts, tropical cyclones, wildfires; Orange/Red) ----------
GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"


def fetch_gdacs():
    for year in range(2020, 2027):
        end = "2026-12-20" if year == 2026 else f"{year}-12-31"
        for et in ["FL", "DR", "TC", "WF"]:
            j = fetch_json(GDACS, {"fromdate": f"{year}-01-01", "todate": end, "eventlist": et,
                                   "alertlevel": "Orange;Red"}, timeout=45, tries=5)
            if j is not None:
                save(f"gdacs_{year}_{et}.json", j)
                n = len(j.get("features", []))
                if n >= 100:
                    print(f"  warning: {year} {et} hit 100-record cap; consider narrower windows", flush=True)


# ---------- 2. EFFIS/JRC burned area polygons (Europe/MENA, >=1000 ha) ----------
EFFIS = "https://maps.effis.emergency.copernicus.eu/effis"


def fetch_effis():
    filt = ("<Filter><PropertyIsGreaterThanOrEqualTo><PropertyName>AREA_HA</PropertyName>"
            "<Literal>1000</Literal></PropertyIsGreaterThanOrEqualTo></Filter>")
    for year in range(2020, 2026):
        params = {"service": "WFS", "version": "2.0.0", "request": "GetFeature",
                  "typeNames": f"ms:modis.ba.poly.{year}", "outputFormat": "geojson", "filter": filt}
        j = fetch_json(EFFIS, params, timeout=180, tries=3, pause=3)
        if j and j.get("features"):
            save(f"effis_{year}.json", j)
            print(f"  effis {year}: {len(j['features'])} fires", flush=True)


# ---------- 3. NIFC WFPI fire perimeters (US, >=5000 acres, 2020-2024) ----------
NIFC = ("https://services1.arcgis.com/CD5mKowwN6nIaqd8/arcgis/rest/services/"
        "project_landscape_planning_tool_fire_perimeter_history/FeatureServer/0/query")


def fetch_nifc():
    params = {
        "where": "FIRE_YEAR>='2020' AND FIRE_YEAR<='2024' AND GIS_ACRES>=5000",
        "outFields": "INCIDENT,FIRE_YEAR,GIS_ACRES,SOURCE",
        "returnGeometry": "false", "returnCentroid": "true", "outSR": "4326",
        "resultRecordCount": 2000, "f": "json",
    }
    j = fetch_json(NIFC, params, timeout=90, tries=3)
    if j and j.get("features"):
        save("nifc_2020_2024.json", j)
        print(f"  nifc fires: {len(j['features'])}", flush=True)


# ---------- 4. NASA EONET IRWIN wildfires 2025-2026 (>=5000 acres raw; filtered in bake) ----------
EONET = "https://eonet.gsfc.nasa.gov/api/v3/events"


def fetch_eonet():
    params = {"start": "2025-01-01", "end": "2026-12-20", "status": "all",
              "category": "wildfires", "source": "IRWIN"}
    j = fetch_json(EONET, params, timeout=180, tries=3)
    if j and j.get("events"):
        save("eonet_irwin_2025_2026.json", j)
        print(f"  eonet raw events: {len(j['events'])}", flush=True)


if __name__ == "__main__":
    fetch_gdacs()
    fetch_effis()
    fetch_nifc()
    fetch_eonet()
    print("raw download complete; run scripts/bake_historical_disasters.py")
