#!/usr/bin/env python3
"""Normalize downloaded open disaster sources into server/data/historical_disasters.json.

Inputs (data/raw/disasters/, git-ignored; acquired by scripts/download_historical_disasters.py):
  gdacs_YYYY_TYPE.json  (GDACS Orange/Red FL/DR/TC/WF alerts)
  effis_YYYY.json       (EFFIS/JRC MODIS burnt-area polygons >= 1000 ha, Europe/MENA)
  nifc_2020_2024.json   (NIFC fire perimeter history >= 5000 acres, US)
  eonet_irwin_2025_2026.json (NASA EONET IRWIN wildfire events; filtered >= 5000 acres)
Optional curated supplement:
  scripts/historical_disasters_curated.json

Output: server/data/historical_disasters.json (compact event points, source links, caveats).
All sources are public/open; this is a selected/observed disaster context layer, not an exhaustive
disaster loss database. Heatwave events are supplemented by curated official-source records because
GDACS does not issue heatwave alerts.
"""
import json
import math
import os
from datetime import datetime, timezone

from shapely.geometry import shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "disasters")
OUT = os.path.join(ROOT, "server", "data", "historical_disasters.json")
CURATED = os.path.join(ROOT, "scripts", "historical_disasters_curated.json")
COUNTRIES = os.path.join(ROOT, "server", "data", "countries10.geojson")

# Build ISO2/ISO3 -> country name map from Natural Earth (10m simplified)
iso2_name, iso3_name = {}, {}
try:
    cg = json.load(open(COUNTRIES))
    for f in cg.get("features", []):
        p = f.get("properties", {})
        name = p.get("ADMIN") or p.get("NAME")
        if not name:
            continue
        for k in ("ISO_A2", "ISO_A2_EH", "WB_A2"):
            v = str(p.get(k) or "").upper()
            if len(v) == 2 and v[0].isalpha() and v != "-9":
                iso2_name.setdefault(v, name)
        for k in ("ISO_A3", "ISO_A3_EH", "ADM0_A3", "WB_A3"):
            v = str(p.get(k) or "").upper()
            if len(v) == 3 and v.isalpha() and v != "-99":
                iso3_name.setdefault(v, name)
except Exception as e:
    print("country map warning:", e)
# EFFIS uses EU/other codes; patch common mismatches
ISO2_OVERRIDE = {"EL": "GR", "UK": "GB", "XK": "XK", "MK": "MK", "TR": "TR"}
SPECIAL_NAME = {"EL": ("Greece", "GRC"), "MK": ("North Macedonia", "MKD"), "XK": ("Kosovo", "XKX"),
                "TR": ("Türkiye", "TUR"), "UK": ("United Kingdom", "GBR")}


def country_from_iso2(code, fallback=None):
    c = str(code or "").upper().strip()
    if c in SPECIAL_NAME:
        name, iso3 = SPECIAL_NAME[c]
        return name, iso3
    iso2 = ISO2_OVERRIDE.get(c, c)
    name = iso2_name.get(iso2) or fallback or c
    iso3 = None
    # find matching iso3 by name if possible
    for k, v in iso3_name.items():
        if v == name:
            iso3 = k
            break
    return name, iso3


def parse_date(s):
    if not s:
        return None
    s = str(s).strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s[:26].split(".")[0] if "." in s and fmt != "%Y-%m-%d %H:%M:%S.%f" else s, fmt).strftime("%Y-%m-%d")
        except Exception:
            pass
    return s[:10]


def haversine_km(lat1, lon1, lat2, lon2):
    R = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(min(1, math.sqrt(a)))


def valid_point(lat, lon):
    return isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180


events = []

# ---------- GDACS ----------
TYPE_MAP = {"FL": "flood", "DR": "drought", "TC": "cyclone", "WF": "wildfire"}
for fn in sorted(os.listdir(RAW)) if os.path.isdir(RAW) else []:
    if not (fn.startswith("gdacs_") and fn.endswith(".json")):
        continue
    j = json.load(open(os.path.join(RAW, fn)))
    for f in j.get("features", []):
        p = f.get("properties", {})
        g = f.get("geometry") or {}
        coords = g.get("coordinates") if g.get("type") == "Point" else None
        if not coords or len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        if not valid_point(lat, lon):
            continue
        et = p.get("eventtype") or ""
        typ = TYPE_MAP.get(et)
        if not typ:
            continue
        url = (p.get("url") or {}).get("report") or (f"https://www.gdacs.org/report.aspx?eventtype={et}&eventid={p.get('eventid')}&episodeid={p.get('episodeid')}")
        sevd = p.get("severitydata") or {}
        country = p.get("country") or ""
        iso3 = (p.get("iso3") or "").upper() or None
        if not iso3 and country:
            for k, v in iso3_name.items():
                if v.lower() == country.lower():
                    iso3 = k
                    break
        sd = parse_date(p.get("fromdate"))
        ed = parse_date(p.get("todate"))
        sy = int(str(p.get("fromdate") or "0000")[:4]) if str(p.get("fromdate") or "")[:4].isdigit() else None
        if ed and ed < "2020-01-01":
            continue
        if sy is not None and sy < 2020 and ed and ed >= "2020-01-01":
            sy = 2020  # event active into the 2020–2026 window
        ev = {
            "id": f"gdacs-{et}-{p.get('eventid')}-{p.get('episodeid')}",
            "type": typ,
            "title": p.get("name") or f"{typ.title()} in {country}",
            "country": country,
            "iso3": iso3,
            "lat": round(lat, 4), "lon": round(lon, 4),
            "startDate": sd,
            "endDate": ed,
            "year": sy,
            "alertLevel": p.get("alertlevel"),
            "severityText": sevd.get("severitytext"),
            "source": "GDACS (UN/EC)",
            "sourceId": str(p.get("eventid") or ""),
            "sourceUrl": url,
            "curated": False,
            "_priority": 5,
        }
        events.append(ev)

# ---------- EFFIS burned areas (Europe/MENA, >=1000 ha) ----------
for fn in sorted(os.listdir(RAW)) if os.path.isdir(RAW) else []:
    if not (fn.startswith("effis_") and fn.endswith(".json")):
        continue
    year = fn.split("_")[1].split(".")[0]
    j = json.load(open(os.path.join(RAW, fn)))
    for f in j.get("features", []):
        try:
            p = f.get("properties") or {}
            area = float(p.get("AREA_HA") or 0)
            if area < 1000:
                continue
            geom = shape(f["geometry"])
            if geom.is_empty:
                continue
            pt = geom.representative_point()
            lat, lon = float(pt.y), float(pt.x)
            if not valid_point(lat, lon):
                continue
            country, iso3 = country_from_iso2(p.get("COUNTRY"))
            fd = parse_date(p.get("FIREDATE"))
            ld = parse_date(p.get("FINALDATE"))
            prov = p.get("PROVINCE") or ""
            title = f"Wildfire — {prov + ', ' if prov and prov != 'N.A.' else ''}{country}"
            events.append({
                "id": f"effis-{year}-{p.get('id')}",
                "type": "wildfire",
                "title": title,
                "country": country,
                "iso3": iso3,
                "lat": round(lat, 4), "lon": round(lon, 4),
                "startDate": fd, "endDate": ld,
                "year": int(fd[:4]) if fd and fd[:4].isdigit() else int(year),
                "areaHa": round(area),
                "source": "EFFIS/JRC MODIS burnt area (Copernicus EU)",
                "sourceId": str(p.get("id") or ""),
                "sourceUrl": f"https://maps.effis.emergency.copernicus.eu/effis?service=WFS&version=2.0.0&request=GetFeature&typeNames=ms:modis.ba.poly.{year}&featureId={p.get('id')}",
                "curated": False,
                "_priority": 2,
            })
        except Exception:
            continue

# ---------- NIFC fire perimeter history (US, >=5000 acres, 2020-2024) ----------
nifc_path = os.path.join(RAW, "nifc_2020_2024.json")
if os.path.exists(nifc_path):
    j = json.load(open(nifc_path))
    for f in j.get("features", []):
        a = f.get("attributes") or {}
        c = f.get("centroid") or {}
        lon, lat = c.get("x"), c.get("y")
        if not valid_point(lat, lon):
            continue
        acres = float(a.get("GIS_ACRES") or 0)
        if acres < 5000:
            continue
        yr = a.get("FIRE_YEAR")
        name = (a.get("INCIDENT") or "Wildfire").strip()
        events.append({
            "id": f"nifc-{yr}-{a.get('INCIDENT')}-{round(lat, 2)}-{round(lon, 2)}",
            "type": "wildfire",
            "title": f"{name} Wildfire — United States",
            "country": "United States of America",
            "iso3": "USA",
            "lat": round(float(lat), 4), "lon": round(float(lon), 4),
            "startDate": f"{yr}-01-01" if yr else None, "endDate": f"{yr}-12-31" if yr else None,
            "year": int(yr) if str(yr).isdigit() else None,
            "areaAcres": round(acres, 0), "areaHa": round(acres * 0.404686),
            "source": "NIFC WFPI interagency fire perimeter history (US, via ArcGIS Open Data)",
            "sourceId": f"{a.get('INCIDENT')}|{yr}",
            "sourceUrl": "https://services1.arcgis.com/CD5mKowwN6nIaqd8/arcgis/rest/services/project_landscape_planning_tool_fire_perimeter_history/FeatureServer/0",
            "curated": False,
            "_priority": 3,
        })

# ---------- NASA EONET / IRWIN 2025-2026 (US, >=5000 acres, excluding prescribed) ----------
eonet_path = os.path.join(RAW, "eonet_irwin_2025_2026.json")
if os.path.exists(eonet_path):
    j = json.load(open(eonet_path))
    seen = set()
    for e in j.get("events", []):
        title = e.get("title") or "Wildfire"
        if any(x in title.lower() for x in ["prescribed", " rx ", "rx ", " rx,", " rx"]):
            continue
        geoms = e.get("geometry") or []
        if not geoms:
            continue
        best = None
        for g in geoms:
            coords = g.get("coordinates")
            if not (isinstance(coords, list) and len(coords) >= 2):
                continue
            lon, lat = float(coords[0]), float(coords[1])
            if not valid_point(lat, lon):
                continue
            if not (-170 <= lon <= -50 and 15 <= lat <= 75):
                continue
            mag = g.get("magnitudeValue")
            unit = g.get("magnitudeUnit")
            acres = float(mag) if (mag is not None and unit == "acres") else None
            if best is None or (acres is not None and (best[0] is None or acres > best[0])):
                best = (acres, lat, lon, g.get("date"), g)
        if not best:
            continue
        acres, lat, lon, dt, g = best
        if acres is None or acres < 5000:
            continue
        # de-dupe duplicates in EONET
        key = (round(lat, 1), round(lon, 1), str(dt)[:10], title[:24])
        if key in seen:
            continue
        seen.add(key)
        srcs = e.get("sources") or []
        url = None
        for s in srcs:
            if s.get("url"):
                url = s["url"]
                if "irwin" in (s.get("id") or "").lower() or "irwin" in url.lower():
                    break
        if not url:
            url = f"https://eonet.gsfc.nasa.gov/api/v3/events/{e.get('id')}"
        events.append({
            "id": f"eonet-{e.get('id')}",
            "type": "wildfire",
            "title": title,
            "country": "United States of America",
            "iso3": "USA",
            "lat": round(lat, 4), "lon": round(lon, 4),
            "startDate": parse_date(dt), "endDate": parse_date(dt),
            "year": int(str(dt)[:4]) if str(dt)[:4].isdigit() else None,
            "areaAcres": round(acres, 0), "areaHa": round(acres * 0.404686),
            "source": "NASA EONET / IRWIN wildfire incidents",
            "sourceId": str(e.get("id") or ""),
            "sourceUrl": url,
            "curated": False,
            "_priority": 4,
        })

# ---------- Curated official-source supplement (heatwaves + major missing events) ----------
if os.path.exists(CURATED):
    for ev in json.load(open(CURATED)):
        e = dict(ev)
        e.setdefault("source", "Curated official-source record")
        e.setdefault("curated", True)
        e.setdefault("_priority", 1)
        if not e.get("year") and e.get("startDate"):
            e["year"] = int(str(e["startDate"])[:4])
        if valid_point(e.get("lat"), e.get("lon")):
            events.append(e)

# Deduplicate only across different sources (same type, within 50 km, within 45 days)
def date_ord(s):
    try:
        return datetime.strptime(str(s)[:10], "%Y-%m-%d").toordinal()
    except Exception:
        return None

events.sort(key=lambda e: (e.get("_priority", 9), e.get("type", ""), e.get("year") or 0))
kept = []
for e in events:
    dupe = False
    for k in kept:
        if k["type"] != e["type"] or k["source"] == e["source"]:
            continue
        if haversine_km(e["lat"], e["lon"], k["lat"], k["lon"]) <= 50:
            d1, d2 = date_ord(e.get("startDate")), date_ord(k.get("startDate"))
            if d1 is not None and d2 is not None:
                if abs(d1 - d2) <= 45:
                    dupe = True
                    break
            elif e.get("year") == k.get("year"):
                dupe = True
                break
    if not dupe:
        kept.append(e)

# finalize IDs unique and strip internal priority
seen_ids = {}
out_events = []
for e in kept:
    e.pop("_priority", None)
    eid = e["id"]
    if eid in seen_ids:
        seen_ids[eid] += 1
        eid = f"{eid}-{seen_ids[eid]}"
    else:
        seen_ids[eid] = 1
    e["id"] = eid
    out_events.append(e)
out_events.sort(key=lambda e: (e.get("startDate") or "", e.get("type") or "", e.get("title") or ""), reverse=True)

meta = {
    "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "period": {"start": "2020-01-01", "end": "2026-12-20"},
    "eventCount": len(out_events),
    "byType": {}, "byYear": {}, "bySource": {},
    "sources": [
        {"name": "GDACS (UN/EC)", "url": "https://www.gdacs.org/", "access": "Public API, no key; Orange/Red alerts for floods, droughts, tropical cyclones and wildfires 2020–2026; max 100 records/query (queried per year/type)."},
        {"name": "EFFIS/JRC burnt area (Copernicus EU)", "url": "https://effis.jrc.ec.europa.eu/", "access": "Public OGC WFS, no key; MODIS burnt-area polygons >= 1000 ha, Europe/MENA, 2020–2025."},
        {"name": "NIFC WFPI fire perimeter history (US)", "url": "https://services1.arcgis.com/CD5mKowwN6nIaqd8/arcgis/rest/services/project_landscape_planning_tool_fire_perimeter_history/FeatureServer/0", "access": "Public ArcGIS REST, no key; fires >= 5000 acres, 2020–2024."},
        {"name": "NASA EONET / IRWIN", "url": "https://eonet.gsfc.nasa.gov/", "access": "Public API, no key; IRWIN wildfire incidents >= 5000 acres, 2025–2026; source point/date from incident geometry."},
        {"name": "Curated official-source records", "url": "https://github.com/asahinyener/how-screwed/blob/main/scripts/historical_disasters_curated.json", "access": "Small manual set for heatwaves (not covered by GDACS) and major events missing from open feeds; each record carries its own source URL."}
    ],
    "caveats": [
        "Selected/observed disaster context, not an exhaustive loss or casualty database. Different sources use different thresholds and definitions; counts are not directly comparable across types.",
        "Points are approximate event/incident/centroid locations; a single point does not represent full fire perimeter, flood footprint or heatwave extent.",
        "GDACS alerts are Orange/Red only; EFFIS >= 1000 ha; NIFC/EONET >= 5000 acres; curated heat/wildfire events are explicitly marked curated. 2026 is partial (to 20 Dec 2026) and EFFIS 2026 polygons were unavailable at build time.",
        "Historical event presence is not an attribution statement for any single event. It is used to test whether the forecast screening layers are missing well-observed hazard types/regions.",
        "Sources are open public feeds; EM-DAT, ReliefWeb appname, Copernicus CDS and NASA FIRMS key-gated datasets were not required for this build."
    ],
}
for e in out_events:
    meta["byType"][e["type"]] = meta["byType"].get(e["type"], 0) + 1
    if e.get("year"):
        meta["byYear"][str(e["year"])] = meta["byYear"].get(str(e["year"]), 0) + 1
    src = "Curated" if e.get("curated") else e["source"].split(" (")[0].split(" /")[0]
    meta["bySource"][src] = meta["bySource"].get(src, 0) + 1

out = {"meta": meta, "events": out_events}
with open(OUT, "w") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"wrote {OUT}: {len(out_events)} events, {os.path.getsize(OUT)/1024:.0f} KB")
print("byType", meta["byType"])
print("byYear", meta["byYear"])
print("bySource", meta["bySource"])
