"""Makes the game's own two tunes, note by note, with nothing but numpy.

    python3 tools/music/make.py      (needs numpy, and ffmpeg for the MP3s)

Both were written for this game. No recording, sample or melody of anybody else's is
in them, so they can go wherever the game goes. Keep it that way: change the notes
below as you like, but do not copy a song that belongs to somebody.

Each file is a loop, plus its first half second again, so that the seam is never heard.
"""
import pathlib
import subprocess

import numpy as np

RATE = 44100
EXTRA = 0.5
OUT = pathlib.Path(__file__).resolve().parents[2] / "public" / "sounds"
rng = np.random.default_rng(7)

NAMES = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}


def hz(note):
    return 440 * 2 ** ((NAMES[note[:-1]] + 12 * int(note[-1]) - 57) / 12)


class Track:
    """A loop that notes are dropped into. Tails run round to the start."""

    def __init__(self, bpm, bars):
        self.step = 60 / bpm / 4
        self.size = round(bars * 16 * self.step * RATE)
        self.sound = np.zeros((2, self.size))

    def add(self, at, wave, volume=1.0, side=0.0):
        """`at` is in sixteenths. `side` is -1 for left, 1 for right."""
        where = (round(at * self.step * RATE) + np.arange(len(wave))) % self.size
        turn = (side + 1) * np.pi / 4
        for ear, level in enumerate((np.cos(turn), np.sin(turn))):
            np.add.at(self.sound[ear], where, wave * volume * level * 1.414)


def times(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def shape(n, attack, release):
    """Fades a wave in and out, in seconds."""
    t = np.arange(n) / RATE
    return np.clip(t / attack, 0, 1) * np.clip((n / RATE - t) / release, 0, 1)


def band(wave, low, high):
    """Keeps what lies between two pitches."""
    f = np.fft.rfftfreq(wave.shape[-1], 1 / RATE)
    keep = 1 / np.sqrt(1 + (f / high) ** 6)
    if low:
        keep = keep / np.sqrt(1 + (low / np.maximum(f, 1e-3)) ** 6)
    return np.fft.irfft(np.fft.rfft(wave) * keep, wave.shape[-1])


def saw(phase, pitch, top=9000):
    return sum(np.sin(k * phase) / k for k in range(1, max(2, int(top / pitch))))


def noise(seconds):
    return rng.uniform(-1, 1, round(seconds * RATE))


def echo(sound, delays, tone=5000):
    """Echoes from side to side, each softer than the last."""
    wet = np.zeros_like(sound)
    for i, (seconds, level) in enumerate(delays):
        wet += np.roll(sound if i % 2 else sound[::-1], round(seconds * RATE), axis=1) * level
    return sound + band(wet, 200, tone)


def hall(sound, seconds, level):
    """The ring of a big room."""
    n = sound.shape[1]
    t = np.arange(n) / RATE
    out = []
    for ear in sound:
        ring = rng.normal(size=n) * np.exp(-t * 6.9 / seconds)
        ring /= np.sqrt(np.sum(ring**2))
        out.append(np.fft.irfft(np.fft.rfft(ear) * np.fft.rfft(ring), n))
    return sound + band(np.array(out), 250, 6500) * level


# Instruments --------------------------------------------------------------------


def bansuri(note, seconds, before=None):
    """A bamboo flute that slides into its notes."""
    t = times(seconds)
    pitch = hz(note)
    slide = np.exp(-t / 0.03)
    bend = pitch * (((hz(before) / pitch) if before else 0.94) ** slide)
    bend *= 1 + 0.011 * np.sin(2 * np.pi * 5.4 * t) * np.clip((t - 0.16) / 0.2, 0, 1)
    phase = 2 * np.pi * np.cumsum(bend) / RATE
    tone = np.sin(phase) + 0.34 * np.sin(2 * phase) + 0.16 * np.sin(3 * phase) + 0.05 * np.sin(4 * phase)
    breath = band(noise(seconds), pitch * 0.9, pitch * 3) * (0.1 + 0.5 * np.exp(-t / 0.04))
    return (tone + breath) * shape(len(t), 0.025, 0.07)


def bell(note, seconds=1.6):
    t = times(seconds)
    p = 2 * np.pi * hz(note) * t
    return sum(a * np.sin(p * k) * np.exp(-t * d) for k, a, d in ((1, 1, 3), (2.76, 0.4, 6), (5.4, 0.18, 11), (2, 0.25, 4))) * shape(len(t), 0.002, 0.1)


def choir(notes, seconds):
    """Far-off voices singing "aah"."""
    t = times(seconds)
    total = np.zeros(len(t))
    for note in notes:
        for off in (-0.006, 0.0, 0.007):
            wobble = 1 + off + 0.004 * np.sin(2 * np.pi * rng.uniform(4.6, 5.6) * t + rng.uniform(0, 6))
            total += saw(2 * np.pi * np.cumsum(hz(note) * wobble) / RATE + rng.uniform(0, 6), hz(note), 5000)
    sung = band(total, 600, 1000) + 0.6 * band(total, 1050, 1350) + 0.25 * band(total, 2600, 3200) + 0.2 * band(total, 150, 500)
    return sung * shape(len(t), 0.18, 0.3)


def pluck(note, seconds=0.5, bright=3500):
    t = times(seconds)
    p = 2 * np.pi * hz(note) * t
    top = max(2, int(bright / hz(note)))
    return sum(np.sin(k * p) / k * np.exp(-t * (4 + k * 2.2)) for k in range(1, top + 1)) * shape(len(t), 0.002, 0.05)


def kick(low=48, snap=1.0, seconds=0.32):
    t = times(seconds)
    phase = 2 * np.pi * np.cumsum(low + 150 * np.exp(-t / 0.018)) / RATE
    return np.tanh(1.8 * np.sin(phase) * np.exp(-t / 0.11)) + 0.25 * snap * band(noise(seconds), 1500, 6000) * np.exp(-t / 0.004)


def clap(seconds=0.24):
    t = times(seconds)
    beat = sum(np.where(t >= d, np.exp(-(t - d) / 0.009), 0) for d in (0, 0.011, 0.022)) + 0.8 * np.where(t >= 0.03, np.exp(-(t - 0.03) / 0.06), 0)
    return band(noise(seconds), 900, 5500) * beat


def hat(length=0.03):
    t = times(0.16)
    return band(noise(0.16), 6500, 15000) * np.exp(-t / length)


def drum(pitch, ring, slap, seconds=0.35):
    """One side of a dhol or tabla: `slap` is how much stick there is in it."""
    t = times(seconds)
    phase = 2 * np.pi * np.cumsum(pitch * (1 + 0.35 * np.exp(-t / 0.02))) / RATE
    skin = (np.sin(phase) + 0.4 * np.sin(1.52 * phase) + 0.25 * np.sin(2.1 * phase)) * np.exp(-t / ring)
    return skin + slap * band(noise(seconds), 1200, 7000) * np.exp(-t / 0.012)


def guitar(notes, seconds, drive=7, held=0.05):
    """Two strings through a hot amplifier."""
    t = times(seconds)
    total = sum(saw(2 * np.pi * hz(n) * (1 + d) * t, hz(n), 6000) for n in notes for d in (-0.002, 0.0025))
    burnt = np.tanh(drive * total * np.exp(-t * 0.6) / len(notes) / 2)
    return band(burnt, 110, 4200) * shape(len(t), 0.003, held)


def brass(notes, seconds):
    t = times(seconds)
    total = sum(saw(2 * np.pi * np.cumsum(hz(n) * (1 + d) * (1 - 0.03 * np.exp(-t / 0.03))) / RATE, hz(n), 7000) for n in notes for d in (-0.004, 0.003))
    dull, open_ = band(total, 120, 1300), band(total, 120, 6000)
    blow = np.exp(-t / 0.14)
    return (dull * (1 - blow) + open_ * blow) * shape(len(t), 0.012, 0.08)


# The tunes ----------------------------------------------------------------------


def line(text):
    """Reads "B5:2 -:1 D6:4" as notes and how many sixteenths each lasts."""
    at = 0
    for word in text.split():
        note, long = word.split(":")
        if note != "-":
            yield at, note, int(long)
        at += int(long)


def fly():
    """Pagal Udaan: for jumps. The same band as the drift, taking off.

    A jump lasts six sixteenths, and each one plays the next bar. So every bar opens with everything
    at once and a riff that climbs for six; the rest of it is for ramps, which last longer.
    """
    song = Track(144, 8)
    loud = Track(144, 8)
    climbs = [
        "E4 G#4 B4 E5 G#5 B5", "E4 B4 E5 D5 E5 G#5", "A4 C5 E5 A5 G#5 A5", "B4 D5 F5 G#5 B5 D6",
        "E5 E5 G#5 E5 B5 E6", "G#4 B4 D5 F5 G#5 B5", "F4 A4 C5 F5 A5 C6", "E5 F5 G#5 A5 B5 E6",
    ]
    tails = ["B5 A5 G#5 F5", "E5 F5 G#5 B5", "C6 B5 A5 G#5", "D6 C6 B5 G#5"]
    chords = [("E3", "B3", "E4"), ("E3", "B3", "E4"), ("A3", "E4", "A4"), ("E3", "B3", "E4"),
              ("E3", "B3", "E4"), ("G#3", "D4", "G#4"), ("F3", "C4", "F4"), ("E3", "B3", "E4")]
    horns = [("E4", "G#4", "B4"), ("E4", "G#4", "B4"), ("A4", "C5", "E5"), ("G#4", "B4", "D5"),
             ("E4", "G#4", "B4"), ("G#4", "B4", "D5"), ("F4", "A4", "C5"), ("E4", "G#4", "B4")]
    roots = ["E1", "E1", "A1", "E1", "E1", "G#1", "F1", "E1"]
    for bar in range(8):
        at = bar * 16
        # Take-off.
        t = times(0.9)
        song.add(at, band(noise(0.9), 3000, 13000) * np.exp(-t / 0.2), 0.42, 0.1)
        song.add(at, kick(40, 1.2, 0.45), 0.7)
        for beat, long in ((0, 2.6), (3, 1.6), (6, 3), (10, 1.6), (13, 2)):
            wave = guitar(chords[bar][:2], long * song.step * 0.95)
            song.add(at + beat, wave, 0.27, -0.55)
            song.add(at + beat + 0.06, wave, 0.23, 0.55)
            loud.add(at + beat, brass(horns[bar], long * song.step), 0.2 if beat else 0.26, 0.1)
        for i, note in enumerate(climbs[bar].split()):
            lead = guitar((note,), song.step * (2.4 if i == 5 else 0.95), 5, 0.02)
            loud.add(at + i, lead, 0.24 + i * 0.014, -0.1)
        for i, note in enumerate(tails[bar % 4].split()):
            loud.add(at + 8 + i * 2, guitar((note,), song.step * 1.9, 5, 0.03), 0.22, -0.1)
        for i in range(16):
            if i % 4:
                song.add(at + i, guitar((roots[bar],), song.step * 0.9, 3), 0.27 if i % 2 == 0 else 0.19)
        for beat in (0, 4, 8, 12):
            song.add(at + beat, kick(46), 0.85)
        for beat in (4, 12):
            song.add(at + beat, clap(), 0.7)
        # The dhol rolls upwards with the riff.
        for i in range(6):
            song.add(at + i, drum(200 + i * 45, 0.05, 1.0), 0.3 + i * 0.03, -0.5 + i * 0.2)
        for beat in (0, 3, 6, 8, 11, 14):
            song.add(at + beat, drum(82, 0.12, 0.2), 0.42, -0.25)
        for beat, hit in ((7, 0.2), (9, 0.24), (10, 0.3), (12, 0.2), (13, 0.3), (15, 0.28)):
            song.add(at + beat, drum(340, 0.035, 1.1), hit, 0.35)
        for i in range(16):
            song.add(at + i, hat(0.05 if i % 4 == 2 else 0.018), 0.22 if i % 4 == 2 else 0.1, 0.2)
    return hall(song.sound + echo(loud.sound, [(song.step * 2, 0.2), (song.step * 4, 0.08)]), 0.6, 0.08)


def drift():
    """Garam Tyre: for drifts. Guitars, dhol and brass at full tilt, in the raga-like scale of a snake charmer."""
    song = Track(144, 8)
    loud = Track(144, 8)
    riff = ["E3", None, "E3", "G#3", None, "F3", "E3", None, "B3", None, "A3", "G#3", None, "F3", "E3", "D3"]
    answer = ["E3", None, "E3", "G#3", None, "A3", "B3", None, "C4", None, "B3", "A3", "G#3", None, "F3", None]
    fifth = {"E3": "B3", "G#3": "D#4", "F3": "C4", "B3": "F#4", "A3": "E4", "D3": "A3", "C4": "G4"}
    for bar in range(8):
        at = bar * 16
        notes = answer if bar % 2 else riff
        for i, note in enumerate(notes):
            if not note:
                continue
            long = 2 if i + 1 < 16 and notes[i + 1] is None else 1
            wave = guitar((note, fifth[note]), long * song.step * 0.96)
            song.add(at + i, wave, 0.24, -0.55)
            song.add(at + i + 0.06, wave, 0.2, 0.55)
        root = "F1" if bar in (3, 7) else "E1"
        for i in range(16):
            if i % 4:
                song.add(at + i, guitar((root,), song.step * 0.9, 3), 0.26 if i % 2 == 0 else 0.18)
        for beat in (0, 4, 8, 12):
            song.add(at + beat, kick(46), 0.85)
        for beat in (4, 12):
            song.add(at + beat, clap(), 0.7)
            song.add(at + beat, drum(190, 0.06, 1.0), 0.35)
        # Dhol: a deep left hand under a chattering right.
        for beat in (0, 3, 6, 8, 11, 14):
            song.add(at + beat, drum(82, 0.12, 0.2), 0.42, -0.25)
        for beat, hit in ((2, 0.2), (3, 0.3), (5, 0.22), (6, 0.3), (7, 0.18), (10, 0.3), (11, 0.2), (13, 0.22), (14, 0.32), (15, 0.26)):
            song.add(at + beat, drum(340, 0.035, 1.1), hit, 0.35)
        for i in range(16):
            song.add(at + i, hat(0.05 if i % 4 == 2 else 0.018), 0.22 if i % 4 == 2 else 0.1, 0.2)
        if bar >= 4:
            for i, chord in ((0, ("E4", "G#4", "B4")), (3, ("E4", "G#4", "B4")), (6, ("F4", "A4", "C5")), (12, ("D4", "F4", "A4")) if bar % 2 else (10, ("E4", "G#4", "B4"))):
                loud.add(at + i, brass(chord, 2.4 * song.step), 0.21, 0.1)
        if bar in (3, 7):
            for i in range(8):
                song.add(at + 8 + i, drum(150 + i * 26, 0.08, 0.9), 0.2 + i * 0.04, -0.6 + i * 0.17)
    lead = """
      E5:3 F5:1 G#5:4 F5:2 E5:2 D5:4     E5:6 B4:2 C5:2 D5:2 E5:4
      G#5:3 A5:1 B5:4 A5:2 G#5:2 F5:4    A5:2 G#5:2 F5:2 E5:2 E5:8"""
    for at, note, long in line(lead):
        loud.add(64 + at, guitar((note,), long * song.step * 0.95, 5, 0.03), 0.22, 0)
    return hall(song.sound + echo(loud.sound, [(song.step * 2, 0.35), (song.step * 4, 0.16)]), 0.8, 0.12)


def master(sound, loudness, push):
    """Evens it out and brings it up to a set loudness, without a harsh peak."""
    sound = band(sound, 32, 15000)
    sound = np.tanh(push * sound / np.max(np.abs(sound)))
    sound *= loudness / np.sqrt(np.mean(sound**2))
    top = np.max(np.abs(sound))
    return sound * min(1, 0.89 / top)


def write(name, sound):
    whole = np.concatenate([sound, sound[:, : round(EXTRA * RATE)]], axis=1)
    data = (whole.T * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "2", "-i", "-",
         "-c:a", "libmp3lame", "-b:a", "112k", str(OUT / f"{name}.mp3")],
        input=data, check=True,
    )
    print(name, "loop of", round(sound.shape[1] / RATE, 3), "seconds, loudness", round(float(np.sqrt(np.mean(sound**2))), 3))


if __name__ == "__main__":
    write("song_fly", master(fly(), 0.22, 2.4))
    write("song_turn", master(drift(), 0.22, 2.4))
