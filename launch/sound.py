"""The soundtrack, made from nothing but arithmetic: no samples, no borrowed music. Follows the times in config.py."""
import wave
import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt
from config import *

SR = 48000; N = int(END * SR); rng = np.random.default_rng(7); mix = np.zeros((N, 2)); wet = np.zeros((N, 2))
T = lambda d: np.arange(int(d * SR)) / SR
band = lambda x, lo, hi: sosfilt(butter(2, [lo, hi], "bandpass", fs=SR, output="sos"), x)

def put(t, x, gain=1.0, pan=0.0, room=0.3):
    i = int(t * SR); x = x[:max(0, N - i)] * gain; s = np.stack([x * min(1, 1 - pan), x * min(1, 1 + pan)], 1)
    mix[i:i + len(x)] += s; wet[i:i + len(x)] += s * room

def hit(t, size=1.0, root=36.7, tail=2.4):
    """A drop, a thud and a low bell."""
    x = T(tail + 1); f = root * (1 + 2.2 * np.exp(-x * 22)); body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x / (tail * .32))
    put(t, np.tanh(body * 1.8) * np.minimum(1, x * 400), .62 * size, 0, .12)
    put(t, band(rng.normal(size=len(x)), 60, 900) * np.exp(-x * 16), .55 * size, 0, .6)
    put(t, band(rng.normal(size=len(x)), 2000, 9000) * np.exp(-x * 45), .16 * size, 0, .8)
    for k, r in enumerate((4, 5.99, 8.02, 11.9)): put(t, np.sin(2 * np.pi * root * r * x + k) * np.exp(-x * (1.3 + k)), .075 * size / (1 + k * .5), (-1) ** k * .4, .9)

def tick(t, pitch, gain): x = T(.05); put(t, np.sin(2 * np.pi * pitch * x) * np.exp(-x * 130) + band(rng.normal(size=len(x)), 3000, 9000) * np.exp(-x * 300) * .5, gain, rng.uniform(-.4, .4), .25)

def rise(t0, t1, gain, lo=200, hi=4000):
    """Air that swells into a cut and stops dead."""
    x = T(t1 - t0); p = x / x[-1]; n = rng.normal(size=len(x)); a = band(n, lo, lo * 3) * (1 - p) + band(n, hi / 3, hi) * p
    put(t0, a * p ** 3 * np.minimum(1, (x[-1] - x) * 200), gain, 0, .15)

def drone(t0, t1, notes, gain, grow=1.0):
    x = T(t1 - t0); p = x / x[-1]; env = np.minimum(1, x * 3) * np.minimum(1, (x[-1] - x) * 60) * (1 + (grow - 1) * p)
    for k, f in enumerate(notes):
        for det in (-.35, .3): put(t0, sum(np.sin(2 * np.pi * (f + det) * h * x + k * h) / h ** 1.7 for h in range(1, 7)) * env * (1 + .2 * np.sin(x * (1.1 + k * .3))), gain / len(notes), det * 1.5, .35)

for i, s in enumerate(SHOTS):
    end = SHOTS[i + 1]["t"] if i + 1 < len(SHOTS) else QUICK_AT; hit(s["t"], .92 if i else 1.0)
    drone(s["t"], end, [(73.4, 110), (73.4, 116.5), (73.4, 110, 155.6), (77.8, 116.5, 164.8)][i % 4], .11 + .015 * i, 1.5)
    a, b = s["run"]; n = 22  # the years ticking by, quickest in the middle like the picture
    for k in range(n): u = (k + .5) / n; tick(s["t"] + a + (b - a) * (.5 - np.sin(np.arcsin(1 - 2 * u) / 3)), 900 + 500 * u, .15)
    put(s["t"] + b, np.sin(2 * np.pi * 73.4 * T(.6)) * np.exp(-T(.6) * 7), .4); rise(end - .7, end, .32)
t = QUICK_AT
for k, q in enumerate(QUICK): hit(t, .72 + .03 * k, 36.7 * 2 ** (k / 12), .9); t += q["len"]
drone(QUICK_AT, GLOBE_AT, (77.8, 110, 164.8), .15, 1.7); rise(QUICK_AT + 1, GLOBE_AT, .4, 150, 6000)
hit(GLOBE_AT, 1.0); drone(GLOBE_AT, BLACK_AT, (73.4, 110, 155.6, 207.7), .2, 2.0); rise(GLOBE_AT, BLACK_AT, .75, 200, 9000)
for k, (q, _) in enumerate(QUESTION):
    x = T(1.6); f = (146.8, 174.6, 220)[k % 3]; put(q, sum(np.sin(2 * np.pi * f * h * x) * np.exp(-x * (2.2 + h)) / h ** 1.5 for h in range(1, 6)) * np.minimum(1, x * 300), .22, 0, .8)
hit(LOGO_AT, .95, 36.7, 3)
x = T(END - LOGO_AT)
for k, f in enumerate((73.4, 110, 146.8, 220, 293.7)): put(LOGO_AT, sum(np.sin(2 * np.pi * f * h * x + k) / h ** 2 for h in range(1, 5)) * np.minimum(1, x * 40) * np.exp(-x * 1.1), .09, (-1) ** k * .3, .7)

r = T(2.2); room = np.stack([band(rng.normal(size=len(r)), 150, 6000) * np.exp(-r * 3.2) for _ in range(2)], 1); room /= np.sqrt((room ** 2).sum(0))
echo = np.stack([fftconvolve(wet[:, c], room[:, c])[:N] for c in (0, 1)], 1)
i, j = int((BLACK_AT + .02) * SR), int(QUESTION[0][0] * SR); echo[i:j] *= np.exp(-np.arange(j - i) / SR * 14)[:, None]; mix[i:j] *= np.exp(-np.arange(j - i) / SR * 60)[:, None]  # near silence on black
out = mix + echo * .9; out *= np.minimum(1, (N - np.arange(N)) / SR / .8)[:, None]; out[:240] *= np.linspace(0, 1, 240)[:, None]
out = np.tanh(out / np.percentile(np.abs(out), 99.7) * .95) * .84
with wave.open(f"{WORK}/sound.wav", "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype("<i2").tobytes())
