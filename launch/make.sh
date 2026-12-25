#!/bin/sh
# Build the launch film: ./make.sh [wide|tall ...]   Needs the app's server for the numbers (API=...) and ffmpeg.
set -e
cd "$(dirname "$0")"
PY=../.venv/bin/python
eval "$($PY -c 'from config import *; print(f"WORK=\"{WORK}\" OUT=\"{OUT}\"")')"
$PY fetch.py
$PY sound.py
for kind in ${@:-wide tall}; do
  nice -n 10 $PY render.py "$kind"
  ffmpeg -v error -y -i "$WORK/$kind.mp4" -i "$WORK/sound.wav" -map 0:v -map 1:a -c:v copy -af "volume=-1.5dB,alimiter=limit=0.75:attack=2:release=60:level=false" -ar 48000 -c:a aac -b:a 192k -shortest -movflags +faststart "$OUT/how-cooked-$kind.mp4"
  echo "$OUT/how-cooked-$kind.mp4"
done
