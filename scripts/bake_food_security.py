#!/usr/bin/env python3
"""Bake a compact country food-security table from the FAOSTAT FS bulk CSV.

Inputs : data/raw/fao/food_security.zip, server/data/countries10.geojson (ISO3 mapping)
Outputs: server/data/food_security.json
"""
import csv
import io
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP = os.path.join(ROOT, "data", "raw", "fao", "food_security.zip")
OUT = os.path.join(ROOT, "server", "data", "food_security.json")
COUNTRIES = os.path.join(ROOT, "server", "data", "countries10.geojson")

# M49 numeric code -> ISO3 lowercase (from Natural Earth 10m admin-0 properties)
m49_to_iso = {}
gj = json.load(open(COUNTRIES))
for f in gj["features"]:
    p = f["properties"]
    n3 = p.get("ISO_N3")
    iso = (p.get("ISO_A3") or "").upper()
    if iso in ("", "-99"):
        iso = (p.get("ISO_A3_EH") or "").upper()
    if iso in ("", "-99"):
        iso = (p.get("ADM0_A3") or "").upper()
    if n3 and n3.isdigit() and len(iso) == 3:
        m49_to_iso[int(n3)] = iso.lower()

ITEMS = {
    "21035": ("cerealImportDependencyPct", "Cereal import dependency ratio (%)"),
    "210091": ("fiesModerateSeverePct", "Prevalence of moderate or severe food insecurity, total population (%, 3-year avg)"),
    "210090": ("fiesModerateSevereAnnualPct", "Prevalence of moderate or severe food insecurity, total population (%, annual)"),
    "210041": ("pouPct", "Prevalence of undernourishment (%, 3-year avg)"),
    "210040": ("pouAnnualPct", "Prevalence of undernourishment (%, annual)"),
    "21010": ("dietaryEnergySupplyAdequacyPct", "Average dietary energy supply adequacy (%, 3-year avg)"),
    "210081": ("foodInsecurePeopleMillion", "Number of moderately or severely food insecure people (million, 3-year avg)"),
}
best = {}
with zipfile.ZipFile(ZIP) as z:
    name = [n for n in z.namelist() if n.endswith("All_Data_(Normalized).csv")][0]
    with z.open(name) as fh:
        r = csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig"))
        for row in r:
            item = str(row.get("Item Code", "")).strip()
            if item not in ITEMS:
                continue
            if str(row.get("Element", "")).strip() != "Value":
                continue
            m49 = str(row.get("Area Code (M49)", "")).strip().lstrip("'")
            if not m49.isdigit():
                continue
            iso = m49_to_iso.get(int(m49))
            if not iso:
                continue
            raw_val = str(row.get("Value", "")).strip()
            if not raw_val:
                continue
            censored_below = None
            if raw_val.startswith("<"):
                try:
                    censored_below = float(raw_val[1:])
                    v = censored_below
                except Exception:
                    continue
            else:
                try:
                    v = float(raw_val.replace(",", ""))
                except Exception:
                    continue
            if v < 0 or v > 100000:
                continue
            ycode = str(row.get("Year Code", "0"))
            try:
                ynum = int(ycode)
            except Exception:
                ynum = 0
            key = (iso, item)
            cur = best.get(key)
            if cur is None or ynum > cur[0]:
                best[key] = (ynum, v, row.get("Year", ""), row.get("Flag", ""), row.get("Area", ""), censored_below, raw_val)

countries = {}
for (iso, item), (ynum, v, period, flag, area, censored_below, raw_val) in best.items():
    field, _ = ITEMS[item]
    rec = countries.setdefault(iso, {"iso3": iso.upper(), "name": area})
    rec[field] = round(v, 2)
    rec[field + "Period"] = period
    if censored_below is not None:
        rec[field + "CensoredBelow"] = True
        rec[field + "Raw"] = raw_val
    if flag:
        rec[field + "Flag"] = flag
# Prefer 3-year-average FIES/PoU when present, else annual fallback
for iso, rec in countries.items():
    if "fiesModerateSeverePct" not in rec and "fiesModerateSevereAnnualPct" in rec:
        rec["fiesModerateSeverePct"] = rec["fiesModerateSevereAnnualPct"]
        rec["fiesModerateSeverePctPeriod"] = rec.get("fiesModerateSevereAnnualPctPeriod")
    if "pouPct" not in rec and "pouAnnualPct" in rec:
        rec["pouPct"] = rec["pouAnnualPct"]
        rec["pouPctPeriod"] = rec.get("pouAnnualPctPeriod")

out = {
    "meta": {
        "dataset": "FAOSTAT Suite of Food Security Indicators (FS)",
        "producingInstitution": "Food and Agriculture Organization of the United Nations (FAO)",
        "url": "https://www.fao.org/faostat/en/#data/FS",
        "licence": "FAO statistical database terms — CC BY 4.0 plus no-endorsement/no-promotion conditions",
        "note": "Latest available national values from the FAOSTAT FS bulk download. National indicators are not city-level and do not model future climate directly; cereal import dependency measures reliance on imported cereals and is distinct from local crop-climate hazard. 3-year averages are labelled with their period; annual values used only as a fallback.",
        "fields": {v[0]: v[1] for v in ITEMS.values()},
    },
    "countries": dict(sorted(countries.items())),
}
json.dump(out, open(OUT, "w"), indent=1, ensure_ascii=False)
print(f"baked food security for {len(countries)} countries -> {OUT}")
for iso in ["gbr", "usa", "fra", "deu", "nga", "ken", "ind", "ukr", "bgd", "esp", "tur", "bra"]:
    r = countries.get(iso)
    if r:
        print(iso, {k: r.get(k) for k in ["cerealImportDependencyPct", "cerealImportDependencyPctPeriod", "fiesModerateSeverePct", "fiesModerateSeverePctPeriod", "pouPct", "pouPctPeriod"]})
