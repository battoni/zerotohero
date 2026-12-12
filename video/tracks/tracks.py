"""Fifteen music beds for the promo, all synthesised here — nothing licensed.

One small engine (instruments + drums + a sequencer) and fifteen recipes that
differ in tempo, key, progression, instruments and feel. Each renders to
`NN-slug.wav` (stereo, 44.1 kHz) at the length asked for.

    python3 tracks.py 92          # all fifteen, 92 s each
    python3 tracks.py 92 3 7      # only recipes 3 and 7
"""
import sys, wave, math
import numpy as np
from scipy.signal import lfilter, butter

SR = 44100

# ------------------------------------------------------------ helpers
def midi(n): return 440.0 * 2 ** ((n - 69) / 12)

def lowpass(x, cutoff, order=2):
    b, a = butter(order, min(cutoff, SR / 2 - 100) / (SR / 2))
    return lfilter(b, a, x)

def highpass(x, cutoff):
    b, a = butter(2, min(cutoff, SR / 2 - 100) / (SR / 2), btype='high')
    return lfilter(b, a, x)

def adsr(n, a, d, s, r, hold):
    i = np.arange(n)
    att = np.clip(i / max(a, 1), 0, 1)
    dec = 1 - (1 - s) * np.clip((i - a) / max(d, 1), 0, 1)
    rel = np.clip(1 - (i - hold) / max(r, 1), 0, 1)
    return att * dec * np.where(i < hold, 1, rel)

def sec(s): return int(s * SR)

NOTE = {'C': 60, 'C#': 61, 'Db': 61, 'D': 62, 'Eb': 63, 'E': 64, 'F': 65, 'F#': 66, 'G': 67, 'Ab': 68, 'A': 69, 'Bb': 70, 'B': 71}
def chord(name, octave=4):
    """'Am7' → midi notes. Root octave 4 (C4 = 60)."""
    root = name[:2] if len(name) > 1 and name[1] in '#b' else name[0]
    q = name[len(root):]
    base = NOTE[root] + 12 * (octave - 4)
    if q in ('m', 'm7', 'm9'): tri = [0, 3, 7]
    elif q == 'dim': tri = [0, 3, 6]
    else: tri = [0, 4, 7]
    if q in ('maj7',): tri = tri + [11]
    elif q in ('7',): tri = tri + [10]
    elif q in ('m7',): tri = tri + [10]
    elif q in ('m9',): tri = tri + [10, 14]
    elif q in ('add9',): tri = tri + [14]
    elif q == 'sus2': tri = [0, 2, 7]
    return [base + t for t in tri]

# ------------------------------------------------------------ instruments
def pad(notes, dur, tone=900, detune=0.4, wave_='tri', attack=0.5):
    n = sec(dur * 1.15); t = np.arange(n) / SR
    out = np.zeros(n)
    for m in notes:
        f = midi(m)
        for det in (-detune, detune):
            fd = f * 2 ** (det / 1200)
            ph = (t * fd) % 1
            if wave_ == 'tri': out += 2 * np.abs(2 * ph - 1) - 1
            elif wave_ == 'saw': out += 2 * ph - 1
            else: out += np.sin(2 * np.pi * fd * t)
    out = lowpass(out / (len(notes) * 2), tone)
    return out * adsr(n, sec(attack), sec(0.4), 0.8, sec(0.8), sec(dur))

def strings(notes, dur, tone=1400):
    n = sec(dur * 1.2); t = np.arange(n) / SR
    out = np.zeros(n)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.2 * t)
    for m in notes:
        f = midi(m)
        for det in (-7, 0, 7):
            fd = f * 2 ** (det / 1200) * vib
            out += 2 * ((np.cumsum(fd) / SR) % 1) - 1
    out = lowpass(out / (len(notes) * 3), tone)
    return out * adsr(n, sec(0.9), sec(0.5), 0.85, sec(1.2), sec(dur))

def pluck(f, dur=0.9, bright=2600, decay=5.5, harm=(1.0, 0.25)):
    n = sec(dur); t = np.arange(n) / SR
    out = np.zeros(n)
    for k, g in enumerate(harm, start=1):
        out += g * np.sin(2 * np.pi * f * k * t) * np.exp(-t * decay * (0.7 + 0.3 * k))
    return lowpass(out, bright)

def guitar(f, dur=1.4):
    """Nylon-ish: several harmonics that die faster the higher they are."""
    n = sec(dur); t = np.arange(n) / SR
    out = np.zeros(n)
    for k in range(1, 8):
        g = 1 / k ** 1.3
        out += g * np.sin(2 * np.pi * f * k * t + 0.3 * k) * np.exp(-t * (3.2 + 1.6 * k))
    out *= 1 - np.exp(-t * 400)  # a tiny attack so it does not click
    return lowpass(out, 3800)

def piano(f, dur=1.8):
    n = sec(dur); t = np.arange(n) / SR
    out = np.zeros(n)
    for k, g in ((1, 1.0), (2, 0.5), (3, 0.25), (4, 0.12), (5, 0.06)):
        out += g * np.sin(2 * np.pi * f * k * t * (1 + 0.0003 * k * k)) * np.exp(-t * (2.2 + 0.9 * k))
    out *= 1 - np.exp(-t * 900)
    return lowpass(out, 5000)

def kalimba(f, dur=1.0):
    n = sec(dur); t = np.arange(n) / SR
    out = np.sin(2 * np.pi * f * t) * np.exp(-t * 6) + 0.5 * np.sin(2 * np.pi * f * 4.02 * t) * np.exp(-t * 14)
    out *= 1 - np.exp(-t * 1500)
    return out

def rhodes(notes, dur):
    n = sec(dur * 1.1); t = np.arange(n) / SR
    out = np.zeros(n)
    trem = 1 + 0.12 * np.sin(2 * np.pi * 4.5 * t)
    for m in notes:
        f = midi(m)
        out += (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 3)) * np.exp(-t * 1.4)
    out = out / len(notes) * trem * (1 - np.exp(-t * 600))
    return out * adsr(n, 1, 1, 1.0, sec(0.4), sec(dur))

def bass(f, dur, sub=True):
    n = sec(dur); t = np.arange(n) / SR
    out = np.sin(2 * np.pi * f * t)
    if not sub: out += 0.3 * (2 * ((t * f) % 1) - 1)
    out = lowpass(out, 320)
    return out * adsr(n, sec(0.01), sec(0.2), 0.8, sec(0.08), sec(dur * 0.9))

# ------------------------------------------------------------ drums
def kick(soft=False):
    n = sec(0.35); t = np.arange(n) / SR
    k = np.sin(2 * np.pi * (48 + (70 if soft else 95) * np.exp(-t * 28)) * t) * np.exp(-t * (11 if soft else 9))
    return k

def snare(rng, brush=False):
    n = sec(0.22); t = np.arange(n) / SR
    noise = rng.uniform(-1, 1, n) * np.exp(-t * (18 if brush else 32))
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 40) * (0.15 if brush else 0.5)
    out = highpass(noise, 1200 if brush else 700) * (0.6 if brush else 1) + body
    return out

def clap(rng):
    n = sec(0.2); t = np.arange(n) / SR
    out = np.zeros(n)
    for off in (0, 0.012, 0.024):
        i = sec(off); out[i:] += rng.uniform(-1, 1, n - i) * np.exp(-(t[: n - i]) * 45)
    return highpass(out, 900) * 0.6

def hat(rng, open_=False):
    n = sec(0.25 if open_ else 0.06); t = np.arange(n) / SR
    out = rng.uniform(-1, 1, n) * np.exp(-t * (14 if open_ else 90))
    return highpass(out, 6500)

def shaker(rng):
    n = sec(0.09); t = np.arange(n) / SR
    out = rng.uniform(-1, 1, n) * np.exp(-t * 55) * (1 - np.exp(-t * 300))
    return highpass(out, 4500) * 0.7

def rim():
    n = sec(0.08); t = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1700 * t) * np.exp(-t * 90)) * 0.7

def timpani(f=55):
    n = sec(1.4); t = np.arange(n) / SR
    return np.sin(2 * np.pi * f * (1 + 0.3 * np.exp(-t * 6)) * t) * np.exp(-t * 3.2)

# ------------------------------------------------------------ mixer
class Mix:
    def __init__(self, length):
        self.N = sec(length); self.L = np.zeros(self.N); self.R = np.zeros(self.N)
    def add(self, sig, start, gain=1.0, pan=0.0):
        i0 = int(start * SR)
        if i0 >= self.N or i0 < 0: return
        seg = sig[: self.N - i0]
        self.L[i0:i0 + len(seg)] += seg * gain * (1 - max(pan, 0))
        self.R[i0:i0 + len(seg)] += seg * gain * (1 + min(pan, 0))
    def render(self, fade_in=1.0, fade_out=4.0):
        t = np.arange(self.N) / SR; length = self.N / SR
        env = np.clip(t / fade_in, 0, 1) * np.clip((length - t) / fade_out, 0, 1)
        mix = np.stack([self.L, self.R], 1) * env[:, None]
        mix /= np.max(np.abs(mix)) + 1e-9
        return mix * 0.85

def write(path, mix):
    pcm = (mix * 32767).astype(np.int16)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

# ------------------------------------------------------------ recipes
def recipe(idx, length, rng):
    """Returns (slug, title, description, mix)."""
    m = Mix(length)
    def bars_of(bpm):
        beat = 60 / bpm; bar = 4 * beat
        return beat, bar, int(length / bar) + 1

    if idx == 1:
        # the current bed: lo-fi calmo
        bpm = 96; beat, bar, bars = bars_of(bpm)
        prog = ['Fmaj7', 'Am7', 'Dm7', 'Bbmaj7']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(pad(ch, bar), t0, 0.16)
            order = [0, 2, 1, 3, 2, 0, 3, 1]
            for k in range(8):
                m.add(pluck(midi(ch[order[k]] + 12)), t0 + k * beat / 2, 0.2, -0.35 if k % 2 == 0 else 0.35)
            for q in range(4):
                tb = t0 + q * beat
                if q in (0, 2): m.add(kick(), tb, 0.55)
                if q in (1, 3): m.add(rim(), tb, 0.18)
                m.add(hat(rng), tb, 0.10); m.add(hat(rng), tb + beat / 2, 0.06)
        return 'lofi-calmo', 'Lo-fi calmo', 'A trilha atual: teclado macio, dedilhado leve, batida discreta. 96 bpm.', m

    if idx == 2:
        bpm = 84; beat, bar, bars = bars_of(bpm)
        prog = ['Cmaj7', 'Em7', 'Am7', 'Fmaj7']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(rhodes(ch, bar), t0, 0.28)
            m.add(bass(midi(ch[0] - 12), bar * 0.9), t0, 0.35)
            for q in range(4):
                tb = t0 + q * beat
                if q in (0, 2): m.add(kick(soft=True), tb, 0.5)
                if q in (1, 3): m.add(snare(rng, brush=True), tb, 0.22)
                for h in range(2): m.add(hat(rng), tb + h * beat / 2, 0.07)
        return 'rhodes-lento', 'Rhodes lento', 'Piano elétrico com tremolo, baixo redondo, vassourinha. Mais lento, 84 bpm.', m

    if idx == 3:
        bpm = 70; beat, bar, bars = bars_of(bpm)
        prog = ['D', 'Bm', 'G', 'A']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(pad(ch, bar * 1.1, tone=700, wave_='sine', attack=1.2), t0, 0.32)
            m.add(pad([ch[0] - 12], bar * 1.1, tone=300, wave_='sine', attack=1.0), t0, 0.25)
            for k in range(4):
                m.add(pluck(midi(ch[k % len(ch)] + 24), dur=1.6, bright=1800, decay=2.2), t0 + k * beat, 0.12, (-0.5, 0.5)[k % 2])
        return 'ambiente', 'Ambiente', 'Só camadas de teclado e um dedilhado alto, sem bateria. Etéreo, 70 bpm.', m

    if idx == 4:
        bpm = 100; beat, bar, bars = bars_of(bpm)
        prog = ['G', 'D', 'Em', 'C']
        pattern = [0, 2, 1, 2, 0, 2, 1, 2]  # bass, high, mid, high…
        for b in range(bars):
            ch = chord(prog[b % 4], 3); notes = [ch[0], ch[1] + 12, ch[2] + 12]; t0 = b * bar
            for k in range(8):
                m.add(guitar(midi(notes[pattern[k]])), t0 + k * beat / 2, 0.42, -0.15 + 0.3 * (k % 2))
            for q in range(4):
                m.add(shaker(rng), t0 + q * beat + beat / 2, 0.16)
        return 'violao', 'Violão dedilhado', 'Violão de nylon dedilhado e um chocalho. Sem bateria, 100 bpm.', m

    if idx == 5:
        bpm = 76; beat, bar, bars = bars_of(bpm)
        prog = ['C', 'G', 'Am', 'F']
        for b in range(bars):
            ch = chord(prog[b % 4], 4); t0 = b * bar
            m.add(pad(chord(prog[b % 4], 3), bar, tone=600, wave_='sine', attack=0.9), t0, 0.14)
            m.add(piano(midi(ch[0] - 12), 2.2), t0, 0.5)
            for k, (q, off) in enumerate([(0, 0), (0, 0.5), (1, 0), (1, 0.5), (2, 0), (2, 0.5), (3, 0), (3, 0.5)]):
                note = ch[(k * 2) % len(ch)] + (12 if k % 3 == 2 else 0)
                m.add(piano(midi(note), 1.2), t0 + (q + off) * beat, 0.32, 0.2 if k % 2 else -0.2)
        return 'piano-suave', 'Piano suave', 'Piano em arpejo calmo sobre um teclado ao fundo. Sem bateria, 76 bpm.', m

    if idx == 6:
        bpm = 110; beat, bar, bars = bars_of(bpm)
        prog = ['C', 'G', 'Am', 'F']
        for b in range(bars):
            ch = chord(prog[b % 4], 4); t0 = b * bar
            m.add(pad(chord(prog[b % 4], 3), bar, tone=1800, wave_='saw', attack=0.2), t0, 0.12)
            m.add(bass(midi(ch[0] - 24), beat * 0.9, sub=False), t0, 0.4)
            m.add(bass(midi(ch[0] - 24), beat * 0.9, sub=False), t0 + 2 * beat, 0.4)
            for k in range(8):
                m.add(pluck(midi(ch[(k * 2) % 3] + 12), dur=0.5, bright=4200, decay=9, harm=(1, 0.5, 0.2)), t0 + k * beat / 2, 0.22, (-0.4, 0.4)[k % 2])
            for q in range(4):
                tb = t0 + q * beat
                m.add(kick(), tb, 0.6)
                if q in (1, 3): m.add(clap(rng), tb, 0.45)
                m.add(hat(rng), tb + beat / 2, 0.12)
        return 'pop-animado', 'Pop animado', 'Batida em todos os tempos, palmas, sintetizador brilhante. 110 bpm.', m

    if idx == 7:
        bpm = 60; beat, bar, bars = bars_of(bpm)
        prog = ['Am', 'F', 'C', 'G']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(strings(ch, bar, tone=1100), t0, 0.22)
            m.add(pad([ch[0] - 24], bar * 1.2, tone=200, wave_='saw', attack=1.5), t0, 0.22)
            if b % 2 == 0: m.add(timpani(midi(ch[0] - 24)), t0, 0.5)
            m.add(timpani(midi(ch[0] - 24)), t0 + 3.5 * beat, 0.25)
        return 'cinematico', 'Cinemático', 'Cordas que crescem, um grave profundo e tímpano. Solene, 60 bpm.', m

    if idx == 8:
        bpm = 120; beat, bar, bars = bars_of(bpm)
        prog = ['Cmaj7', 'A7', 'Dm7', 'G7']
        hits = [0, 0.75, 1.5, 2.5, 3.25]
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            for h in hits:
                for k, n in enumerate(ch):
                    m.add(guitar(midi(n + 12), 0.9), t0 + h * beat + k * 0.012, 0.16, -0.2 + 0.1 * k)
            m.add(bass(midi(ch[0] - 12), beat * 1.4), t0, 0.35); m.add(bass(midi(ch[2] - 12), beat * 1.4), t0 + 2 * beat, 0.3)
            for q in range(4):
                tb = t0 + q * beat
                m.add(rim(), tb + (beat / 2 if q % 2 else 0), 0.22)
                for h2 in range(2): m.add(shaker(rng), tb + h2 * beat / 2, 0.12)
        return 'bossa', 'Bossa leve', 'Violão em síncope, baixo, aro e chocalho. Brasileiro e leve, 120 bpm.', m

    if idx == 9:
        bpm = 118; beat, bar, bars = bars_of(bpm)
        prog = ['D', 'A', 'Bm', 'G']
        strum = [0, 1, 1.5, 2, 2.5, 3, 3.5]
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            for s in strum:
                for k, n in enumerate(ch + [ch[0] + 12]):
                    m.add(guitar(midi(n), 0.7), t0 + s * beat + k * 0.014, 0.17, -0.25 + 0.12 * k)
            for q in range(4):
                tb = t0 + q * beat
                m.add(kick(), tb, 0.5)
                if q in (1, 3): m.add(clap(rng), tb, 0.3); m.add(shaker(rng), tb + beat / 2, 0.15)
        return 'folk', 'Folk esperançoso', 'Violão batido, bumbo marcado, palmas. Caminhada, 118 bpm.', m

    if idx == 10:
        bpm = 100; beat, bar, bars = bars_of(bpm)
        prog = ['Am', 'F', 'C', 'G']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            p = pad(ch, bar, tone=1300, wave_='saw', attack=0.05)
            # sidechain: dips on each beat
            t = np.arange(len(p)) / SR
            duck = 1 - 0.55 * np.exp(-((t % beat) / (beat * 0.22)))
            m.add(p * duck, t0, 0.2)
            m.add(bass(midi(ch[0] - 24), bar * 0.95), t0, 0.4)
            for q in range(4):
                tb = t0 + q * beat
                m.add(kick(), tb, 0.6)
                if q in (1, 3): m.add(clap(rng), tb, 0.35)
                m.add(hat(rng), tb + beat / 2, 0.1)
        return 'chill-eletronico', 'Eletrônico suave', 'Teclado pulsando com a batida, sub-grave, palmas. 100 bpm.', m

    if idx == 11:
        bpm = 108; beat, bar, bars = bars_of(bpm)
        prog = ['C', 'F', 'G', 'Am']
        seq = [0, 1, 2, 1, 0, 2, 1, 2]
        for b in range(bars):
            ch = chord(prog[b % 4], 4); t0 = b * bar
            for k in range(8):
                m.add(kalimba(midi(ch[seq[k]] + 12)), t0 + k * beat / 2, 0.3, (-0.4, 0.4)[k % 2])
            m.add(pad(chord(prog[b % 4], 3), bar, tone=800, wave_='sine', attack=0.6), t0, 0.1)
            for q in range(4):
                m.add(shaker(rng), t0 + q * beat, 0.14); m.add(shaker(rng), t0 + q * beat + beat / 2, 0.08)
        return 'kalimba', 'Kalimba', 'Kalimba em arpejo, chocalho e um fundo suave. Delicado, 108 bpm.', m

    if idx == 12:
        bpm = 72; beat, bar, bars = bars_of(bpm)
        prog = ['F', 'C', 'Dm', 'Bb']
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(strings(ch, bar, tone=1500), t0, 0.24)
            m.add(strings([ch[0] - 12], bar, tone=700), t0, 0.2)
            m.add(strings([ch[1] + 12], bar / 2, tone=2200), t0 + 2 * beat, 0.1)
        return 'cordas', 'Cordas quentes', 'Um quarteto de cordas, sem percussão. Acolhedor, 72 bpm.', m

    if idx == 13:
        bpm = 124; beat, bar, bars = bars_of(bpm)
        prog = ['C', 'G', 'Am', 'F']
        strum = [0, 0.5, 1, 1.5, 1.75, 2.5, 3, 3.5]
        for b in range(bars):
            ch = chord(prog[b % 4], 4); t0 = b * bar
            for s in strum:
                for k, n in enumerate(ch + [ch[0] + 12]):
                    m.add(guitar(midi(n + 12), 0.45), t0 + s * beat + k * 0.01, 0.13, -0.2 + 0.1 * k)
            for q in range(4):
                tb = t0 + q * beat
                if q in (0, 2): m.add(kick(soft=True), tb, 0.35)
                if q in (1, 3): m.add(clap(rng), tb, 0.4)
                m.add(shaker(rng), tb + beat / 2, 0.12)
        return 'ukulele', 'Ukulele alegre', 'Ukulele batido, palmas e chocalho. Luminoso, 124 bpm.', m

    if idx == 14:
        bpm = 96; beat, bar, bars = bars_of(bpm)
        prog = ['Dm7', 'G7', 'Cmaj7', 'A7']
        sw = beat * 0.66  # swung eighth
        for b in range(bars):
            ch = chord(prog[b % 4], 3); t0 = b * bar
            m.add(rhodes(ch, bar * 0.7), t0 + beat * 0.5, 0.22)
            m.add(rhodes(ch, bar * 0.4), t0 + beat * 2.66, 0.16)
            walk = [ch[0] - 12, ch[1] - 12, ch[2] - 12, ch[0] - 12 + 2]
            for q in range(4): m.add(bass(midi(walk[q]), beat * 0.95, sub=False), t0 + q * beat, 0.4)
            for q in range(4):
                tb = t0 + q * beat
                m.add(hat(rng, open_=True), tb, 0.1); m.add(hat(rng), tb + sw, 0.08)
                if q in (1, 3): m.add(snare(rng, brush=True), tb, 0.2)
        return 'jazz-trio', 'Jazz trio leve', 'Piano elétrico, baixo caminhando, prato com swing. 96 bpm.', m

    if idx == 15:
        bpm = 66; beat, bar, bars = bars_of(bpm)
        prog = ['Em', 'C', 'G', 'D']
        motif = [(0, 2), (1, 1), (2.5, 0), (3, 1)]
        for b in range(bars):
            ch = chord(prog[b % 4], 4); t0 = b * bar
            m.add(pad(chord(prog[b % 4], 2), bar * 1.2, tone=400, wave_='sine', attack=1.4), t0, 0.28)
            for q, k in motif:
                m.add(piano(midi(ch[k] + 12), 2.4), t0 + q * beat, 0.34, (-0.3, 0.3)[k % 2])
        return 'piano-minimo', 'Piano mínimo', 'Poucas notas de piano sobre um grave profundo. Contemplativo, 66 bpm.', m

    raise ValueError(idx)

if __name__ == '__main__':
    length = float(sys.argv[1]) if len(sys.argv) > 1 else 92.0
    only = [int(a) for a in sys.argv[2:]]
    for idx in range(1, 16):
        if only and idx not in only: continue
        rng = np.random.default_rng(idx)
        slug, title, desc, m = recipe(idx, length, rng)
        write(f'{idx:02d}-{slug}.wav', m.render())
        print(f'{idx:02d} {title} — {desc}')
