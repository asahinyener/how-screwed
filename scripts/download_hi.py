#!/usr/bin/env python3
"""Download the CCKP heat-index (hi35 / hi39) climatology + anomaly grids."""
import json, os, time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
BASE = "https://wbg-cckp.s3.amazonaws.com/"
items = json.load(open(os.path.join(ROOT, "data", "manifest_hi.json")))


def fetch(it):
    dest = os.path.join(RAW, it["rel"])
    if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
        return it["rel"], "cached"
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
            return it["rel"], "ok"
        except Exception as e:
            if attempt == 3:
                return it["rel"], f"ERR {e}"
            time.sleep(2 + attempt * 3)


t0 = time.time()
bad = []
with ThreadPoolExecutor(max_workers=10) as ex:
    for fut in as_completed([ex.submit(fetch, it) for it in items]):
        rel, status = fut.result()
        if status.startswith("ERR"):
            bad.append((rel, status))
print(f"downloaded {len(items) - len(bad)}/{len(items)} heat-index grids in {time.time() - t0:.0f}s; errors={bad[:3]}")
