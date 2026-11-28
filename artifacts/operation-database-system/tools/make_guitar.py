"""Original nylon-guitar tracks for the Sound studio (no samples, no copyrighted melodies).
Longer (3-5 min), stereo 44.1 kHz, humanised timing, body resonance and a soft room, so they sit quietly behind work for a long time.
Run:  python3 tools/make_guitar.py <out-dir>   (needs numpy, scipy, ffmpeg)"""
import numpy as np, subprocess, os, sys, wave
from scipy.signal import fftconvolve, butter, lfilter, sosfilt, iirpeak
SR = 44100
OUT = sys.argv[1]
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)

def lp(x, c, o=2): b, a = butter(o, c / (SR / 2)); return lfilter(b, a, x)

def pluck(m, dur, vel, rng, bright=0.8):
    """One nylon string: inharmonic partials that die at different speeds (high ones first), a soft finger noise, two slightly detuned strings."""
    n = int(SR * dur); t = np.arange(n) / SR; f = hz(m); y = np.zeros(n)
    for det in (0.0, 0.0007):
        for k in range(1, 14):
            fk = f * k * np.sqrt(1 + 0.00012 * k * k) * (1 + det)
            if fk > 9000: break
            amp = (1.0 / k ** (1.25 + 0.5 * (1 - bright))) * (1 if k % 5 else 0.6)
            y += amp * np.exp(-t * (0.9 + 0.55 * k ** 1.15 / (0.6 + bright))) * np.sin(2 * np.pi * fk * t + rng.uniform(0, 6.28))
    nz = lp(rng.standard_normal(int(SR * 0.018)), 2200) * np.linspace(1, 0, int(SR * 0.018)) ** 2
    y[:len(nz)] += 0.35 * nz
    y *= np.minimum(1, t / 0.004) * np.minimum(1, (dur - t) / 0.12)
    return y * vel * 0.5

def body(x):
    """Guitar-body resonances (air ~100 Hz, top ~210 Hz, warmth ~480 Hz) and a gentle top roll-off."""
    y = x.copy()
    for f0, q, g in ((100, 4, 0.55), (210, 5, 0.4), (480, 3, 0.25)):
        b, a = iirpeak(f0 / (SR / 2), q); y += g * lfilter(b, a, x)
    return lp(y, 7500, 2)

def room(stereo, secs, wet, rng):
    n = int(SR * secs); t = np.arange(n) / SR; out = []
    for ch in range(2):
        ir = lp(rng.standard_normal(n), 5200) * np.exp(-t * 4.2 / secs * 1.4); ir[:int(SR * 0.012)] *= 0.1
        w = fftconvolve(stereo[ch], ir)[:len(stereo[ch])]; w /= np.abs(w).max() + 1e-9
        out.append(stereo[ch] + wet * w * np.abs(stereo[ch]).max())
    return np.array(out)

class Song:
    def __init__(self, secs, seed): self.rng = np.random.default_rng(seed); self.L = np.zeros(int((secs + 8) * SR)); self.R = np.zeros_like(self.L); self.secs = secs
    def note(self, t, m, dur, vel, pan=0.0, bright=0.8):
        s = body(pluck(m, dur, vel, self.rng, bright)); i = max(0, int(t * SR))
        if i >= len(self.L): return
        e = min(len(self.L), i + len(s)); gl, gr = np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)
        self.L[i:e] += s[:e - i] * gl; self.R[i:e] += s[:e - i] * gr

def render(song, name, folder, wet, fade_in=1.2, tail=3.0):
    n = int(SR * (song.secs + tail)); st = room(np.array([song.L[:n], song.R[:n]]), 2.4, wet, song.rng)
    st[:, :int(SR * fade_in)] *= np.linspace(0, 1, int(SR * fade_in)); end = int(SR * 2.5); st[:, -end:] *= np.linspace(1, 0, end) ** 1.5
    st *= 0.89 / (np.abs(st).max() + 1e-9); st = np.tanh(st * 1.15) / np.tanh(1.15) * 0.89
    os.makedirs(f"{OUT}/{folder}", exist_ok=True); raw = f"/tmp/{name}.wav"
    with wave.open(raw, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((st.T * 32767).astype(np.int16).tobytes())
    dst = f"{OUT}/{folder}/{name}.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", "loudnorm=I=-19:TP=-2:LRA=7", "-codec:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", dst], check=True)
    os.remove(raw); return dst

def compose(name, folder, bpm, root, prog, bars, scale, seed, wet=0.3, density=0.55, vel=0.62, bright=0.7):
    """Fingerpicked arpeggio (bass on 1, a soft pattern on top) plus a slow, sparse melody from the scale; every note a little late/early and a little louder/softer."""
    spb = 60 / bpm; secs = bars * 4 * spb; s = Song(secs, seed); r = s.rng
    pats = [[0, 2, 3, 2, 4, 3, 2, 3], [0, 3, 2, 3, 4, 3, 2, 1], [0, 2, 4, 3, 2, 4, 3, 2], [0, 2, 3, 4, 3, 2, 3, 1]]
    for b in range(bars):
        deg, kind = prog[b % len(prog)]; base = root + deg
        tones = [base + x for x in ({"maj7": [0, 7, 11, 16, 19], "min7": [0, 7, 10, 15, 19], "add9": [0, 7, 14, 16, 19], "sus": [0, 7, 12, 14, 19], "maj": [0, 7, 12, 16, 19], "min": [0, 7, 12, 15, 19]}[kind])]
        t0 = b * 4 * spb; swell = 0.82 + 0.18 * np.sin(b / bars * np.pi * 2 * 1.5 + seed)
        s.note(t0 + r.normal(0, 0.006), base - 12, 3.4 * spb, vel * 0.95 * swell, -0.15, 0.5)
        pat = pats[(b // 2 + seed) % len(pats)]
        for i, p in enumerate(pat):
            if i % 4 == 0 and p == 0 and i: continue
            tt = t0 + i * spb / 2 + r.normal(0, 0.007) + (0.02 * spb if i % 2 else 0)
            s.note(tt, tones[p] if p else tones[1], 2.6, vel * swell * (1.0 if i % 4 == 0 else 0.7) * r.uniform(0.88, 1.08), -0.25 + 0.5 * (p / 4), bright)
        if b >= 2 and b % 2 == 1 or (b >= 4 and r.random() < density):
            for k in range(r.integers(1, 4)):
                m = root + int(r.choice(scale)) + 12 * int(r.choice([1, 1, 2]))
                s.note(t0 + (k * 1.5 + r.choice([0.5, 1.0, 2.0])) * spb + r.normal(0, 0.01), m, 3.2, vel * 0.8 * swell, 0.2 + 0.2 * r.random(), 0.95)
    return render(s, name, folder, wet)

M, P = [0, 2, 4, 7, 9], [0, 3, 5, 7, 10]   # major pentatonic, minor pentatonic (relative offsets)
if __name__ == "__main__":
    only = sys.argv[2:] 
    jobs = [
      ("garden-morning", "vita-mahjong", dict(bpm=72, root=48, prog=[(0,"maj7"),(-3,"min7"),(-7,"maj7"),(-5,"add9")], bars=44, scale=M, seed=1)),
      ("bamboo-breeze", "vita-mahjong", dict(bpm=66, root=43, prog=[(0,"add9"),(-3,"min7"),(5,"maj7"),(-5,"sus")], bars=46, scale=M, seed=2)),
      ("tea-time", "vita-mahjong", dict(bpm=76, root=41, prog=[(0,"maj7"),(-3,"min7"),(5,"maj7"),(7,"sus")], bars=50, scale=M, seed=3)),
      ("moss-and-rain", "vita-mahjong", dict(bpm=62, root=45, prog=[(0,"min7"),(-4,"maj7"),(-7,"maj"),(-5,"sus")], bars=42, scale=P, seed=4)),
      ("slow-breath", "pressure-relief", dict(bpm=54, root=48, prog=[(0,"maj7"),(-5,"add9"),(-3,"min7"),(-7,"maj7")], bars=36, scale=M, seed=11, wet=0.36, density=0.3, vel=0.55, bright=0.55)),
      ("still-water", "pressure-relief", dict(bpm=50, root=43, prog=[(0,"add9"),(5,"maj7"),(-3,"min7"),(-5,"sus")], bars=34, scale=M, seed=12, wet=0.38, density=0.25, vel=0.52, bright=0.5)),
      ("evening-exhale", "pressure-relief", dict(bpm=56, root=45, prog=[(0,"min7"),(-4,"maj7"),(-2,"maj7"),(-7,"add9")], bars=38, scale=P, seed=13, wet=0.36, density=0.3, vel=0.55, bright=0.55)),
    ]
    for name, folder, kw in jobs:
        if only and name not in only: continue
        print(compose(name, folder, **kw), flush=True)
