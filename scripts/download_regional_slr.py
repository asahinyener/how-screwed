#!/usr/bin/env python3
"""Acquire IPCC AR6 regional sea-level confidence files from Zenodo record 6382554.

The full archive is 9.24 GB; we extract only the four SSP total medium-confidence
NetCDF members via HTTP range requests (no need to download the whole zip):
  ar6-regional-confidence/regional/confidence_output_files/medium_confidence/
    ssp126|ssp245|ssp370|ssp585/total_<ssp>_medium_confidence_values.nc

Dataset: Fox-Kemper et al. (2021) IPCC AR6 WGI Ch.9 / Garner et al. (2023) FACTS;
Zenodo DOI 10.5281/zenodo.6382554; CC BY 4.0. Relative to 1995–2014; includes
background vertical land motion; 1° grid cells + tide gauges; 107 quantiles; 2020–2150.

Outputs: data/raw/cckp/ar6_regional/total_<ssp>_medium_confidence_values.nc
         data/manifest_regional_slr.json (URLs, member names, SHA-256, sizes, licence)
"""
import hashlib
import io
import json
import os
import struct
import time
import zipfile
import zlib

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "cckp", "ar6_regional")
MANIFEST = os.path.join(ROOT, "data", "manifest_regional_slr.json")
ZENODO_URL = "https://zenodo.org/api/records/6382554/files/ar6-regional-confidence.zip/content"
SCENARIOS = ["ssp126", "ssp245", "ssp370", "ssp585"]
PREFIX = "ar6-regional-confidence/regional/confidence_output_files/medium_confidence"


class HTTPRangeFile(io.RawIOBase):
    def __init__(self, url):
        self.s = requests.Session()
        r = self.s.get(url, headers={"Range": "bytes=0-0"}, stream=True, timeout=60, allow_redirects=True)
        r.raise_for_status()
        cr = r.headers.get("content-range")
        self.size = int(cr.split("/")[-1]) if cr and "/" in cr else int(r.headers["content-length"])
        self.url = r.url
        self.pos = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        if whence == 0:
            self.pos = off
        elif whence == 1:
            self.pos += off
        elif whence == 2:
            self.pos = self.size + off
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        if n <= 0 or self.pos >= self.size:
            return b""
        end = min(self.size - 1, self.pos + n - 1)
        r = self.s.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"}, timeout=180)
        r.raise_for_status()
        b = r.content
        self.pos += len(b)
        return b


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_member(rf, z, member_name, outpath):
    i = [x for x in z.infolist() if x.filename == member_name]
    if len(i) != 1:
        raise RuntimeError(f"member not found: {member_name}")
    i = i[0]
    if os.path.exists(outpath) and os.path.getsize(outpath) == i.file_size:
        return "cached"
    rf.seek(i.header_offset)
    lh = rf.read(30)
    sig, ver, flag, method, mt, md, crc, csize, usize, nlen, elen = struct.unpack("<IHHHHHIIIHH", lh)
    assert sig == 0x04034B50, hex(sig)
    data_start = i.header_offset + 30 + nlen + elen
    s = requests.Session()
    # stream compressed bytes in manageable ranges
    raw = bytearray()
    pos = data_start
    end_all = data_start + i.compress_size - 1
    chunk = 8 * 1024 * 1024
    while pos <= end_all:
        end = min(end_all, pos + chunk - 1)
        r = s.get(rf.url, headers={"Range": f"bytes={pos}-{end}"}, timeout=300)
        r.raise_for_status()
        raw.extend(r.content)
        pos = end + 1
    dec = zlib.decompress(bytes(raw), -15) if i.compress_type == 8 else bytes(raw)
    assert len(dec) == i.file_size, (len(dec), i.file_size)
    assert (zlib.crc32(dec) & 0xFFFFFFFF) == i.CRC, "CRC mismatch"
    os.makedirs(os.path.dirname(outpath), exist_ok=True)
    with open(outpath, "wb") as f:
        f.write(dec)
    return "ok"


t0 = time.time()
os.makedirs(RAW, exist_ok=True)
rf = HTTPRangeFile(ZENODO_URL)
z = zipfile.ZipFile(rf)
manifest = {
    "dataset": "IPCC AR6 regional sea-level projections (medium-confidence total, 1° grid + tide gauges)",
    "producingInstitution": "IPCC AR6 WGI Ch.9 / NASA Sea Level Change Team (FACTS); Zenodo record 6382554",
    "sourceUrl": "https://zenodo.org/records/6382554",
    "doi": "10.5281/zenodo.6382554",
    "licence": "CC BY 4.0",
    "reference": "1995–2014",
    "units": "mm (sea_level_change) / metres when divided by 1000",
    "includesBackgroundVLM": True,
    "note": "Gridded 1° locations + tide gauges; 107 quantiles; decadal years 2020–2150. Total medium-confidence includes background vertical land motion; local subsidence, storm surge and defences are not included.",
    "archiveUrl": ZENODO_URL,
    "archiveBytes": rf.size,
    "acquiredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "items": [],
}
for sc in SCENARIOS:
    member = f"{PREFIX}/{sc}/total_{sc}_medium_confidence_values.nc"
    outpath = os.path.join(RAW, f"total_{sc}_medium_confidence_values.nc")
    status = extract_member(rf, z, member, outpath)
    manifest["items"].append({
        "scenario": sc, "member": member, "rel": f"ar6_regional/{os.path.basename(outpath)}",
        "bytes": os.path.getsize(outpath), "sha256": sha256(outpath), "status": status,
    })
    print(f"AR6 regional {sc}: {status} ({os.path.getsize(outpath)/1e6:.1f} MB) [{time.time()-t0:.0f}s]", flush=True)
json.dump(manifest, open(MANIFEST, "w"), indent=1)
print("wrote", MANIFEST)
