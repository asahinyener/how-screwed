#!/usr/bin/env python3
"""Bake a transparent cross-border climate-migration pressure proxy.

Inputs:
  - UN DESA International Migrant Stock 2024 bilateral destination-origin matrix
    (via the DataHub reshape, see scripts/download_unmig.py)
  - Groundswell 1/8° country totals (server/data/groundswell_manifest.json)

Method (deliberately simple and disclosed in the UI):
  For each destination country d and each Groundswell-origin country o:
      potential(o -> d) = Groundswell projected internal climate migrants in o
                          × share of o's 2024 emigrants living in d
  Summing over o gives a corridor-weighted inbound potential for d, and listing the
  destinations for each o gives its main diaspora corridors. This is an upper-bound
  thought experiment, NOT a forecast of border crossings.
"""
import csv
import json
import os
from collections import defaultdict

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "unmig")
GS = ["optimistic", "climate_friendly", "inclusive", "pessimistic"]
YEARS = [2030, 2040, 2050]
MATRIX_YEAR = "2024"


def parse_int(x):
    try:
        return int(float(x))
    except (TypeError, ValueError):
        return 0


# --- ISO lookup -----------------------------------------------------------
iso_by_num = {}
iso_by_name = {}
name_by_iso = {}
with open(os.path.join(RAW, "iso.csv"), newline="", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        a3 = (r["alpha-3"] or "").strip().lower()
        if not a3 or a3 == "xkx":
            continue
        num = (r["country-code"] or "").strip().lstrip("0") or "0"
        iso_by_num[num] = a3
        iso_by_name[r["name"].strip().lower()] = a3
        name_by_iso[a3] = r["name"].strip()

# --- Country label points (Natural Earth 1:50m, LABEL_X/LABEL_Y) and World Bank income group ---
geo_pts = {}
try:
    gj = json.load(open(os.path.join(ROOT, "server", "data", "countries50.geojson"), encoding="utf-8"))
    for feat in gj.get("features", []):
        p = feat.get("properties", {})
        code = (p.get("ISO_A3") or p.get("ADM0_A3") or "").strip().lower()
        if len(code) != 3 or code == "-99":
            continue
        lx, ly = p.get("LABEL_X"), p.get("LABEL_Y")
        if lx is None or ly is None:
            geom = feat.get("geometry", {})
            def walk(c):
                if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
                    yield c
                elif isinstance(c, (list, tuple)):
                    for x in c:
                        yield from walk(x)
            pts = list(walk(geom.get("coordinates", [])))
            if pts:
                lx = sum(x[0] for x in pts) / len(pts)
                ly = sum(x[1] for x in pts) / len(pts)
        if lx is not None and ly is not None:
            geo_pts[code] = (round(float(lx), 3), round(float(ly), 3))
except Exception as e:
    print("warning: country label points unavailable:", e)

income_cache = os.path.join(RAW, "wb_income_2024.json")
hic = set()
try:
    if not os.path.exists(income_cache):
        r = requests.get("https://api.worldbank.org/v2/country?format=json&per_page=400&date=2024", timeout=30)
        r.raise_for_status()
        open(income_cache, "wb").write(r.content)
    wb = json.load(open(income_cache, encoding="utf-8"))
    rows = wb[1] if isinstance(wb, list) and len(wb) > 1 else []
    hic = {str(row.get("id", "")).lower() for row in rows if (row.get("incomeLevel") or {}).get("id") == "HIC"}
    print("World Bank high-income economies loaded:", len(hic))
except Exception as e:
    print("warning: World Bank income classification unavailable:", e)

ground = json.load(open(os.path.join(ROOT, "server", "data", "groundswell_manifest.json")))
gs = ground["countries"]  # keys are lowercase ISO3

# --- Bilateral 2024 matrix ------------------------------------------------
bilateral = defaultdict(dict)      # dest -> origin -> migrants
origin_totals = defaultdict(int)   # origin -> migrants in all destinations
dest_names = {}

with open(os.path.join(RAW, "dest-origin.csv"), newline="", encoding="utf-8") as f:
    rd = csv.DictReader(f)
    for r in rd:
        if r["year"] != MATRIX_YEAR:
            continue
        if r["destination_is_aggregate"] == "true" or r["origin_is_aggregate"] == "true":
            continue
        if not r["migrants"]:
            continue
        n = parse_int(r["migrants"])
        if n <= 0:
            continue
        ocode = r["origin_code"].strip().lstrip("0") or "0"
        dcode = r["destination_code"].strip().lstrip("0") or "0"
        if r["origin_code"].strip() == "2003":
            continue
        o = iso_by_num.get(ocode)
        d = iso_by_num.get(dcode)
        # Total emigrants from each Groundswell origin: count all destinations, mapped or not.
        if o in gs:
            origin_totals[o] += n
        if d and o in gs:
            bilateral[d][o] = bilateral[d].get(o, 0) + n
            dest_names[d] = r["destination"]

# --- Destination population & world / income aggregates -------------------
dest_pop = {}
dest_stock = {}
world = {}
with open(os.path.join(RAW, "by-dest.csv"), newline="", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        if r["year"] != MATRIX_YEAR:
            continue
        loc_code = r["location_code"].strip().lstrip("0") or "0"
        if r["is_aggregate"] == "false":
            d = iso_by_num.get(loc_code)
            if d:
                dest_names[d] = r["location"]
                dest_pop[d] = parse_int(r.get("population"))
                dest_stock[d] = parse_int(r.get("migrants"))
        elif r["location"] == "World":
            world["stock2024"] = parse_int(r.get("migrants"))
            world["population2024"] = parse_int(r.get("population"))
        elif r["location"] == "High-income countries":
            world["highIncomeStock2024"] = parse_int(r.get("migrants"))
world["highIncomeSharePct"] = round(
    100.0 * world.get("highIncomeStock2024", 0) / max(world.get("stock2024", 1), 1), 2
)

# ensure every Groundswell origin has a sane denominator
for o in gs:
    origin_totals[o] = max(origin_totals.get(o, 0), 1)


def shares_for_origin(o):
    """All mapped destination corridor shares for one origin."""
    out = []
    total = origin_totals[o]
    for d, corridor in bilateral.items():
        stock = corridor.get(o, 0)
        if stock > 0:
            out.append((d, stock, stock / total))
    out.sort(key=lambda x: -x[1])
    return out


out_dest = {}
for d, corridor in bilateral.items():
    if sum(corridor.values()) < 500:
        continue
    pressures = {}
    for g in GS:
        arr = []
        for yi in range(3):
            total = 0.0
            for o, stock in corridor.items():
                share = stock / origin_totals[o]
                total += gs[o]["totals"][g][yi]["migrants"] * share
            arr.append(round(total))
        pressures[g] = arr
    top = []
    for o, stock in corridor.items():
        share = stock / origin_totals[o]
        pots = {g: round(gs[o]["totals"][g][2]["migrants"] * share) for g in GS}
        top.append({
            "code": o,
            "name": name_by_iso.get(o, o.upper()),
            "stock2024": stock,
            "corridorSharePct": round(share * 100, 3),
            "potential2050": pots,
        })
    top.sort(key=lambda x: -x["potential2050"]["pessimistic"])
    pt = geo_pts.get(d)
    out_dest[d] = {
        "name": dest_names.get(d, d.upper()),
        "population2024": dest_pop.get(d) or None,
        "stock2024": dest_stock.get(d),
        "lat": pt[1] if pt else None,
        "lon": pt[0] if pt else None,
        "highIncome": d in hic,
        "pressures": pressures,
        "topOrigins": top[:15],
    }

out_origins = {}
for o in gs:
    corridors = []
    for d, stock, share in shares_for_origin(o)[:12]:
        corridors.append({
            "code": d,
            "name": dest_names.get(d, d.upper()),
            "stock2024": stock,
            "sharePct": round(share * 100, 3),
            "destStock2024": dest_stock.get(d),
            "destPopulation2024": dest_pop.get(d),
        })
    pt = geo_pts.get(o)
    out_origins[o] = {
        "name": name_by_iso.get(o, o.upper()),
        "lat": pt[1] if pt else None,
        "lon": pt[0] if pt else None,
        "highIncome": o in hic,
        "corridors": corridors,
    }

manifest = {
    "source": "UN DESA International Migrant Stock 2024 (destination-origin matrix, DataHub reshape) + World Bank Groundswell country totals",
    "matrixYear": 2024,
    "incomeSource": "World Bank country income classification (FY2024; high-income = HIC)",
    "incomeHighIncomeCount": len(hic),
    "world": world,
    "method": (
        "Corridor-weighted potential = sum over Groundswell origin countries of "
        "(projected internal climate migrants under the selected pathway) x "
        "(share of that origin's 2024 emigrants living in the destination, UN DESA). "
        "This is an upper-bound thought experiment, not a forecast of border crossings."
    ),
    "caveats": [
        "Groundswell only models internal climate migration in 112 low- and middle-income countries through 2050.",
        "Existing diaspora shares are held constant; future corridors, policy, return migration and transit are not modelled.",
        "Not every internal climate migrant would cross a border; treating projected internal migrants as potential emigrants makes this a deliberately generous ceiling, not a prediction.",
        "UN DESA estimates are modelled from censuses/registers and use mixed definitions (foreign-born vs foreign citizens).",
    ],
    "destinations": out_dest,
    "origins": out_origins,
}

OUT = os.path.join(ROOT, "server", "data", "crossborder_manifest.json")
json.dump(manifest, open(OUT, "w"), separators=(",", ":"))
print(
    "destinations",
    len(out_dest),
    "| origins",
    len(out_origins),
    "| json KB",
    round(os.path.getsize(OUT) / 1024, 1),
    "| world",
    world,
)
for d in ["usa", "deu", "gbr", "fra", "can", "aus", "jpn", "nga", "ind"]:
    x = out_dest.get(d)
    if not x:
        print(d, "MISSING")
        continue
    pop = x["population2024"] or 1
    print(
        d,
        x["name"],
        "pop",
        x["population2024"],
        "| 2050 pressures (opt, cf, inc, pes) M:",
        [round(x["pressures"][g][2] / 1e6, 1) for g in GS],
        f"| pes share {100 * x['pressures']['pessimistic'][2] / pop:.1f}%",
        "| top",
        [(t["code"], round(t["potential2050"]["pessimistic"] / 1e3)) for t in x["topOrigins"][:4]],
    )
print("sample origin corridors:", {k: [(c["code"], c["sharePct"]) for c in out_origins[k]["corridors"][:4]] for k in ["nga", "ind", "mex", "bgd"]})
