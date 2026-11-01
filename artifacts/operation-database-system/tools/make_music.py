"""Original, royalty-free tracks for the Sound studio library. Everything is synthesised here (no samples, no copyrighted melodies)."""
import numpy as np, subprocess, json, os, sys
from scipy.signal import fftconvolve, butter, lfilter
SR = 32000
OUT = sys.argv[1]
rng = np.random.default_rng(7)
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)

def lp(x, cutoff, order=2):
    b, a = butter(order, cutoff / (SR / 2)); return lfilter(b, a, x)

def guitar(m, dur, vel=0.7, bright=1.0):
    n = int(SR * dur); t = np.arange(n) / SR; f = hz(m); y = np.zeros(n)
    for k in range(1, 9):
        if f * k > SR * 0.45: break
        y += (1.0 / k ** 1.15) * np.exp(-t * (1.6 + 1.1 * k / bright)) * np.sin(2 * np.pi * f * k * (1 + 0.0004 * k * k) * t)
    pick = rng.standard_normal(int(SR * 0.012)); pick = lp(pick, 3500) * np.linspace(1, 0, len(pick)) ** 2
    y[:len(pick)] += 0.25 * pick
    y *= np.minimum(1, t / 0.003) * np.minimum(1, (dur - t) / 0.05)
    return y * vel

def bass(m, dur, vel=0.8):
    n = int(SR * dur); t = np.arange(n) / SR; f = hz(m)
    y = (np.sin(2*np.pi*f*t) + 0.35*np.sin(4*np.pi*f*t)) * np.exp(-t * 3.0)
    return y * np.minimum(1, t / 0.004) * np.minimum(1, (dur - t) / 0.04) * vel

def pad(ms, dur, vel=0.25):
    n = int(SR * dur); t = np.arange(n) / SR; y = np.zeros(n)
    for m in ms:
        for d in (-0.003, 0.003):
            y += np.sin(2*np.pi*hz(m)*(1+d)*t) + 0.3*np.sin(4*np.pi*hz(m)*(1+d)*t)
    env = np.minimum(1, t / (dur * 0.35)) * np.minimum(1, (dur - t) / (dur * 0.35))
    return lp(y, 1400) * env * vel / (len(ms) * 2)

def bell(m, dur=2.0, vel=0.4):
    n = int(SR * dur); t = np.arange(n) / SR; f = hz(m)
    y = np.sin(2*np.pi*f*t) * np.exp(-t*2.2) + 0.4*np.sin(2*np.pi*f*2.76*t) * np.exp(-t*5) + 0.2*np.sin(2*np.pi*f*5.4*t)*np.exp(-t*9)
    return y * np.minimum(1, t / 0.002) * vel

def kick(vel=0.8):
    n = int(SR * 0.22); t = np.arange(n) / SR
    ph = 2*np.pi*np.cumsum(46 + 90*np.exp(-t*28)) / SR
    return np.sin(ph) * np.exp(-t*14) * vel

def hat(vel=0.25, open_=False):
    n = int(SR * (0.16 if open_ else 0.05)); t = np.arange(n) / SR
    x = rng.standard_normal(n); b, a = butter(2, 6500 / (SR/2), 'high'); x = lfilter(b, a, x)
    return x * np.exp(-t * (18 if open_ else 70)) * vel

def clap(vel=0.35):
    n = int(SR * 0.14); t = np.arange(n) / SR
    x = lp(rng.standard_normal(n), 3200); return x * np.exp(-t*30) * vel

def reverb(x, secs=1.8, wet=0.28):
    n = int(SR * secs); t = np.arange(n) / SR
    ir = lp(rng.standard_normal(n), 4500) * np.exp(-t * 3.2 / secs * 1.6)
    ir[0] = 0; w = fftconvolve(x, ir)[:len(x)]; w /= (np.abs(w).max() + 1e-9)
    return x + wet * w * np.abs(x).max()

class Mix:
    def __init__(self, secs): self.y = np.zeros(int(SR * (secs + 4)))
    def add(self, t, s, g=1.0):
        i = int(t * SR); e = min(len(self.y), i + len(s))
        if i < len(self.y): self.y[i:e] += s[:e - i] * g

def finish(mix, secs, name, folder, fade=1.5, wet=0.28):
    y = reverb(mix.y[:int(SR * (secs + 3))], wet=wet)
    y = y[:int(SR * secs)]
    f = int(SR * fade); y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    y = lp(y, 9500, 1); y = np.tanh(y * 1.4 / (np.abs(y).max() + 1e-9)) * 0.85
    os.makedirs(f"{OUT}/{folder}", exist_ok=True)
    raw = f"/tmp/{name}.wav"
    import wave
    with wave.open(raw, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y * 32767).astype(np.int16).tobytes())
    dst = f"{OUT}/{folder}/{name}.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-codec:a", "libmp3lame", "-b:a", "80k", dst], check=True)
    return dst

# chord = (bass midi, [chord tones low->high])
def C(root, kind):
    sh = {"maj": [0, 7, 12, 16, 19], "min": [0, 7, 12, 15, 19], "maj7": [0, 7, 11, 16, 19], "min7": [0, 7, 10, 15, 19], "add9": [0, 7, 14, 16, 19], "sus": [0, 7, 12, 14, 19]}[kind]
    return (root, [root + 12 + s for s in sh])

def fingerpick(bpm, prog, bars, seed_pat, vel=0.7, swing=0.0, bright=1.0):
    mix = Mix(bars * 4 * 60 / bpm); spb = 60 / bpm
    pats = [[0, 2, 3, 2, 4, 3, 2, 3], [0, 3, 2, 3, 4, 3, 2, 1], [0, 2, 4, 3, 2, 3, 4, 2]]
    for b in range(bars):
        root, tones = prog[b % len(prog)]; pat = pats[(b // 2 + seed_pat) % 3]
        for i, p in enumerate(pat):
            t = b * 4 * spb + i * spb / 2 + (swing * spb / 4 if i % 2 else 0)
            mix.add(t, guitar(tones[p] if p else root + 12 * 0, 2.2 if p else 3.0, vel * (1.0 if i % 4 == 0 else 0.75), bright))
    return mix, spb

def strum(mix, t, tones, vel=0.6, down=True, bright=1.0):
    order = tones if down else tones[::-1]
    for k, m in enumerate(order): mix.add(t + k * 0.014, guitar(m, 1.6, vel * (1 - 0.06 * k), bright))

tracks = []
# ---------- VITA-STYLE: soft, slow, calm acoustic-guitar fingerpicking (original compositions) ----------
def vita(name, title, bpm, prog, bars, pat, bellnotes):
    mix, spb = fingerpick(bpm, prog, bars, pat, 0.75, 0.15, 0.9)
    for b in range(bars):
        root, tones = prog[b % len(prog)]
        mix.add(b * 4 * spb, bass(root, 3.6 * spb), 0.55)
        mix.add(b * 4 * spb, pad(tones[:4], 4 * spb + 1), 0.5)
        if b % 2 == 1 and b >= 4: mix.add(b * 4 * spb + 2.5 * spb, bell(bellnotes[(b // 2) % len(bellnotes)], 2.2), 0.5)
    secs = bars * 4 * spb
    tracks.append(("vita-mahjong", name, title, finish(mix, secs, name, "vita-mahjong", wet=0.34)))
vita("garden-morning", "Garden Morning", 70, [C(48, "maj7"), C(45, "min7"), C(41, "maj7"), C(43, "add9")], 16, 0, [84, 79, 76])
vita("bamboo-breeze", "Bamboo Breeze", 64, [C(43, "add9"), C(40, "min7"), C(48, "maj7"), C(38, "sus")], 16, 1, [86, 79, 83])
vita("tea-time", "Tea Time", 76, [C(41, "maj7"), C(38, "min7"), C(46, "maj7"), C(48, "sus")], 16, 2, [81, 84, 77])

# ---------- DOPAMINE: bright, bouncy, 118-128 BPM, major keys, offbeat energy ----------
def dopamine(name, title, bpm, prog, bars, lead_scale, seed):
    r = np.random.default_rng(seed); spb = 60 / bpm; mix = Mix(bars * 4 * spb)
    for b in range(bars):
        root, tones = prog[b % len(prog)]; t0 = b * 4 * spb
        for beat in range(4):
            mix.add(t0 + beat * spb, kick(0.9), 0.8)
            mix.add(t0 + (beat + 0.5) * spb, hat(0.3), 0.7)
            if beat in (1, 3): mix.add(t0 + beat * spb, clap(0.4), 0.7)
        for i, off in enumerate([0, 0.75, 1.5, 2.5, 3]):
            mix.add(t0 + off * spb, bass(root if i % 2 == 0 else root + 7, 0.6 * spb), 0.65)
        for off, down in [(0, True), (1.5, False), (2, True), (2.5, False), (3.5, False)]:
            strum(mix, t0 + off * spb, tones[:4], 0.5, down, 1.5)
        if b >= 2:
            for k in range(4):
                if r.random() < 0.8:
                    mix.add(t0 + (k + r.choice([0, 0.5, 0.75])) * spb, bell(int(r.choice(lead_scale)), 1.2), 0.45)
    secs = bars * 4 * spb
    tracks.append(("dopamine", name, title, finish(mix, secs, name, "dopamine", fade=0.8, wet=0.18)))
dopamine("sunny-spark", "Sunny Spark", 122, [C(48, "maj"), C(43, "maj"), C(45, "min"), C(41, "maj")], 20, [72, 74, 76, 79, 81, 84], 1)
dopamine("golden-rush", "Golden Rush", 126, [C(43, "maj"), C(48, "maj"), C(40, "min"), C(38, "maj")], 20, [74, 76, 79, 81, 83, 86], 2)
dopamine("level-up", "Level Up", 118, [C(41, "maj"), C(48, "maj"), C(43, "maj"), C(45, "min")], 20, [69, 72, 74, 77, 79, 81], 3)

# ---------- SEROTONIN: warm, slow, 56-66 BPM, wide pads, sparse guitar and soft bells ----------
def serotonin(name, title, bpm, prog, bars, notes, seed):
    r = np.random.default_rng(seed); spb = 60 / bpm; mix = Mix(bars * 4 * spb)
    for b in range(bars):
        root, tones = prog[b % len(prog)]; t0 = b * 4 * spb
        mix.add(t0, pad(tones, 4 * spb + 2.5), 1.0)
        mix.add(t0, bass(root - 12 if root > 40 else root, 3.8 * spb), 0.4)
        for i, p in enumerate([0, 2, 3, 4]):
            mix.add(t0 + i * spb + (0.1 if i else 0), guitar(tones[p], 3.2, 0.5, 0.7), 0.7)
        if b % 2 == 0 and r.random() < 0.9:
            mix.add(t0 + r.choice([1.5, 2.5]) * spb, bell(int(r.choice(notes)), 3.0), 0.4)
    secs = bars * 4 * spb
    tracks.append(("serotonin", name, title, finish(mix, secs, name, "serotonin", fade=2.5, wet=0.42)))
serotonin("warm-sunlight", "Warm Sunlight", 60, [C(48, "maj7"), C(45, "min7"), C(41, "maj7"), C(43, "add9")], 12, [79, 84, 88], 4)
serotonin("calm-lake", "Calm Lake", 56, [C(41, "maj7"), C(40, "min7"), C(38, "min7"), C(48, "add9")], 12, [77, 81, 84], 5)
serotonin("slow-embrace", "Slow Embrace", 64, [C(43, "maj7"), C(48, "maj7"), C(45, "min7"), C(38, "sus")], 12, [79, 83, 86], 6)

folders = {"vita-mahjong": ("Vita Style · Soft Guitar", "Slow acoustic-guitar fingerpicking in the relaxed puzzle-game style. Original compositions."),
           "dopamine": ("Dopamine · Bright & Upbeat", "118-126 BPM, major keys, bouncy bass and light beat for a lift in energy."),
           "serotonin": ("Serotonin · Warm & Calm", "56-64 BPM, warm seventh chords, soft pads and bells for a settled, calm mood.")}
man = {"version": 1, "folders": []}
for key, (label, hint) in folders.items():
    man["folders"].append({"id": key, "label": label, "hint": hint,
        "tracks": [{"title": t, "src": f"music/{key}/{n}.mp3"} for (k, n, t, p) in tracks if k == key]})
json.dump(man, open(f"{OUT}/manifest.json", "w"), indent=2)
for k, n, t, p in tracks: print(k, n, round(os.path.getsize(p) / 1024), "KB")
