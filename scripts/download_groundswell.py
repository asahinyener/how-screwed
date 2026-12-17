#!/usr/bin/env python3
"""Download the Groundswell 1/8-degree population & migration GPKG for all 112 modelled countries."""
import json, os, time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "raw", "groundswell", "zips")
os.makedirs(OUT, exist_ok=True)
BASE = "https://wbg-cckp.s3.amazonaws.com/"
manifest = json.load(open(os.path.join(ROOT, "data", "groundswell_manifest.json")))


def fetch(item):
    code, meta = item
    dest = os.path.join(OUT, f"{code}.zip")
    if os.path.exists(dest) and os.path.getsize(dest) > 0.9 * meta["size"]:
        return code, "cached"
    for attempt in range(4):
        try:
            with requests.get(BASE + meta["key"], stream=True, timeout=180) as r:
                r.raise_for_status()
                tmp = dest + ".part"
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
                os.replace(tmp, dest)
            return code, "ok"
        except Exception as e:
            if attempt == 3:
                return code, f"ERR {e}"
            time.sleep(3 + attempt * 4)


t0 = time.time()
done = 0
with ThreadPoolExecutor(max_workers=8) as ex:
    futs = [ex.submit(fetch, it) for it in manifest.items()]
    for fut in as_completed(futs):
        code, st = fut.result()
        done += 1
        if st.startswith("ERR") or done % 10 == 0:
            print(f"{done}/{len(manifest)} {code} {st} [{time.time()-t0:.0f}s]", flush=True)
print(f"DONE {done} in {time.time()-t0:.0f}s", flush=True)
