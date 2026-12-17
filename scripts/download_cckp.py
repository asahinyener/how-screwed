#!/usr/bin/env python3
"""Download the CCKP CMIP6 grids needed to bake the local climate risk tables."""
import json, os, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp")
BASE = "https://wbg-cckp.s3.amazonaws.com/"
manifest = json.load(open(os.path.join(ROOT, "data", "manifest_cckp.json")))

def fetch(item):
    key = item["key"]
    dest = os.path.join(RAW, key.replace("data/cmip6-x0.25/", ""))
    if os.path.exists(dest) and os.path.getsize(dest) > 10_000:
        return item, "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(4):
        try:
            with requests.get(BASE + key, stream=True, timeout=120) as r:
                r.raise_for_status()
                tmp = dest + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
                os.replace(tmp, dest)
            return item, "ok"
        except Exception as e:
            if attempt == 3:
                return item, f"ERR {e}"
            time.sleep(2 + attempt * 3)

start = time.time()
done = 0
with ThreadPoolExecutor(max_workers=12) as ex:
    futs = [ex.submit(fetch, it) for it in manifest]
    for fut in as_completed(futs):
        it, status = fut.result()
        done += 1
        if status.startswith("ERR") or done % 25 == 0:
            print(f"{done}/{len(manifest)} {status} {it['v']} {it['ds']} {it['pct']} {it['period']} [{time.time()-start:.0f}s]", flush=True)
print(f"DONE {done} files in {time.time()-start:.0f}s", flush=True)
