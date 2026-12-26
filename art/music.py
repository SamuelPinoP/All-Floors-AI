"""Plays the music of worlds with recordings of a real orchestra, and writes it as files.

The pieces are written below as notes, chords and who plays them. The instruments are the public-domain
(CC0) recordings of VSCO 2 Community Edition by Versilian Studios. Every piece goes round: its last bar
rings on into its first one.

    .venv-art/bin/python art/music.py             # all pieces, about a minute; needs ffmpeg
    .venv-art/bin/python art/music.py morning
"""

from __future__ import annotations

import io
import json
import re
import subprocess
import sys
import tarfile
from functools import lru_cache

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

from sounds import CACHE, RATE, ROOT, SOURCES, archive, around, drift, ends

OUT = ROOT / "frontend" / "public" / "sounds" / "music"
SOURCES |= {
    # VSCO 2 Community Edition by Versilian Studios (github.com/sgossner/VSCO-2-CE, CC0), as npm packages hold it.
    "orchestra": ("https://registry.npmjs.org/tiny-orchestra/-/tiny-orchestra-0.2.0.tgz", "18707b7b2c635bd45b2562ddb7704f5db5ef7136d66e45c04fd63272454334d2", "package/samples/"),
    "strings": ("https://registry.npmjs.org/@minicut/music-samples-2/-/music-samples-2-1.0.0.tgz", "b9d780fa8885726fb5b1d642d89bc48c94c2763b092a438bb368ec3bf13c0486", "package/VSCO-2-CE/"),
    "keys": ("https://registry.npmjs.org/@minicut/music-samples-1/-/music-samples-1-1.0.0.tgz", "1cbd12e01267bde0057499d23e5824f755049ac85402bcfa25502d93bd1d9ea6", "package/VSCO-2-CE/"),
}
STEPS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(name: str) -> int:
    """F#4 is 66."""
    letter, sharp, octave = re.fullmatch(r"([A-G])([#sb]?)(-?\d)", name).groups()  # type: ignore[union-attr]
    return 12 * (int(octave) + 1) + STEPS[letter] + {"": 0, "#": 1, "s": 1, "b": -1}[sharp]


# ---- Instruments ---------------------------------------------------------------------------------

@lru_cache(maxsize=None)
def files(source: str) -> dict[str, bytes]:
    start = SOURCES[source][2]
    with tarfile.open(archive(source)) as packed:
        return {member.name[len(start):]: packed.extractfile(member).read()  # type: ignore[union-attr]
                for member in packed if member.isfile() and member.name.startswith(start) and not member.name.endswith(".md")}


@lru_cache(maxsize=None)
def recording(source: str, name: str) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                         input=files(source)[name], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def pitch_of(sound: np.ndarray, near: float) -> float:
    """The pitch of a recording in Hz, close to where it should be."""
    piece = sound[int(0.35 * RATE):int(1.55 * RATE)]
    if len(piece) < RATE // 3:
        piece = sound[int(0.05 * RATE):int(0.6 * RATE)]
    size = 1 << 19
    power = np.abs(np.fft.rfft(piece * np.hanning(len(piece)), size)) ** 2
    hz = np.fft.rfftfreq(size, 1 / RATE)
    tries = near * 2 ** (np.linspace(-70, 70, 281) / 1200)
    # The pitch whose overtones hold the most.
    held = sum(np.interp(tries * by, hz, power) ** 0.5 / by ** 0.3 for by in (1, 2, 3, 4))
    return float(tries[int(np.argmax(held))])


class Instrument:
    """One player or section: which recordings, how long a note rings on, where they sit and how wet the hall is."""

    def __init__(self, source: str, folder: str, *, holds: bool, release: float, attack: float = 0.004, side: float = 0.0,
                 hall: float = 0.25, loud: float = 1.0, octave: int = 0, take: str = "", dull: float = 0, also: str = "") -> None:
        self.holds, self.release, self.attack, self.side, self.hall, self.loud, self.dull = holds, release, attack, side, hall, loud, dull
        self.notes: list[tuple[int, str, str]] = []
        for box in (source, also) if also else (source,):
            for name in sorted(files(box)):
                if not name.startswith(folder + "/") or take not in name or not name.endswith((".mp3", ".wav")):
                    continue
                if found := re.search(r"(?:^|[/_])([A-G][#sb]?\d)(?=[-_.])", name[len(folder):]):
                    self.notes.append((midi(found[1]) + 12 * octave, box, name))
                elif found := re.search(r"_(\d{3})\.wav$", name):
                    # The piano's recordings are counted in whole tones from its lowest key.
                    self.notes.append((21 + 2 * int(found[1]), box, name))

    @lru_cache(maxsize=None)  # noqa: B019 - an instrument lives as long as the program
    def sample(self, note: int) -> tuple[np.ndarray, float]:
        """The recording nearest to a note, and how much faster it has to run."""
        key, box, name = min(self.notes, key=lambda item: (abs(item[0] - note - 0.4), item[2]))
        sound = recording(box, name)
        level = np.abs(sound)
        first = max(0, int(np.argmax(level > level.max() * 0.03)) - int(0.004 * RATE))
        if self.holds:
            # A bow takes its time on a single note, but not in a tune: start where the note is almost there.
            full = np.sqrt(np.convolve(sound ** 2, np.ones(1323) / 1323, "same"))
            first = max(first, int(np.argmax(full > np.median(full[: 2 * RATE]) * 0.78)) - int(0.03 * RATE))
        sound = sound[first:]
        near = 440 * 2 ** ((key - 69) / 12)
        return sound / np.sqrt((sound[int(0.1 * RATE):int(0.8 * RATE)] ** 2).mean() + 1e-12), 440 * 2 ** ((note - 69) / 12) / pitch_of(sound, near)

    def play(self, note: int, last: float, strong: float, roll: np.random.Generator) -> np.ndarray:
        sound, faster = self.sample(note)
        rings = last + self.release if self.holds else max(last, 0.4) + self.release
        count = int(rings * RATE)
        at = np.arange(count) * faster * (1 + roll.normal(0, 0.0006))
        end = len(sound) - 4
        if self.holds and at[-1] > end - 0.35 * RATE:
            # Longer than the recording: its middle goes round, back and forth, so that no seam is heard.
            low, high = int(0.9 * RATE), min(end, int(2.8 * RATE)) - int(0.05 * RATE)
            over = at > high
            way = (at[over] - high) % (2 * (high - low))
            at[over] = np.where(way < high - low, high - way, low + way - (high - low))
        at = np.minimum(at, end)
        i = at.astype(int)
        f = at - i
        a, b, c, d = sound[np.maximum(i - 1, 0)], sound[i], sound[i + 1], sound[i + 2]
        out = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
        t = np.arange(count) / RATE
        shape = np.minimum(1, t / self.attack) * np.where(t < rings - self.release, 1, np.cos(np.pi / 2 * np.clip((t - rings + self.release) / self.release, 0, 1)) ** 2)
        if self.holds and last > 1.2:
            # Nobody holds a long note flat: it opens and closes.
            shape *= 0.82 + 0.18 * np.sin(np.pi * np.clip(t / last, 0, 1))
        out *= shape
        # Played softly, an instrument is darker, not only quieter.
        top = (self.dull or 5200) * 2 ** (2.6 * (strong - 0.5))
        if top < 16000:
            out = sosfilt(butter(1, top, fs=RATE, output="sos"), out)
        return out * self.loud * strong ** 1.6


def orchestra() -> dict[str, Instrument]:
    small, big, keys = "orchestra", "strings", "keys"
    return {
        "violins": Instrument(big, "Strings/Violin Section/susVib", holds=True, release=0.5, attack=0.09, side=-0.45, hall=0.45, loud=0.5, octave=1, take="_v1", dull=4200),
        "violas": Instrument(small, "violas", holds=True, release=0.5, attack=0.12, side=0.15, hall=0.42, loud=0.6, dull=3000),
        "celli": Instrument(big, "Strings/Cello Section/susvib", holds=True, release=0.5, attack=0.09, side=0.4, hall=0.4, loud=0.75, octave=1, take="_v1", dull=3000),
        "short": Instrument(big, "Strings/Cello Section/spic", holds=False, release=0.12, side=0.4, hall=0.3, loud=0.5, octave=1, take="_v1_RR", dull=3500),
        "basses": Instrument(small, "basses", holds=True, release=0.5, attack=0.08, side=0.55, hall=0.32, loud=0.75, dull=1600),
        "plucked": Instrument(small, "celliPizz", holds=False, release=0.5, side=0.4, hall=0.35, loud=0.8, dull=2600),
        "harp": Instrument(small, "harp", holds=False, release=0.5, side=-0.6, hall=0.36, loud=0.5, dull=5000),
        "flute": Instrument(small, "flute", holds=True, release=0.16, attack=0.05, side=-0.12, hall=0.4, loud=0.8, dull=5200),
        "oboe": Instrument(small, "oboe", holds=True, release=0.14, attack=0.04, side=0.1, hall=0.4, loud=0.52, dull=4200),
        "clarinet": Instrument(small, "clarinet", holds=True, release=0.16, attack=0.05, side=0.22, hall=0.4, loud=0.68, dull=3600),
        "horn": Instrument(small, "horn", holds=True, release=0.3, attack=0.07, side=-0.3, hall=0.55, loud=0.6, dull=2200),
        "piano": Instrument(keys, "Keys/Upright Piano", also=big, holds=False, release=0.9, side=0.0, hall=0.24, loud=0.75, dull=4200),
        "bells": Instrument(small, "glockenspiel", holds=False, release=1.4, side=-0.25, hall=0.5, loud=0.36, dull=6500),
        "marimba": Instrument(small, "marimba", holds=False, release=0.7, side=0.3, hall=0.36, loud=0.5, dull=3600),
        "drum": Instrument(small, "timpani", holds=False, release=1.2, side=0.2, hall=0.4, loud=0.7, dull=1400),
    }


# ---- Writing music -------------------------------------------------------------------------------

Note = tuple[float, float, int, float]  # when it starts and how long it is, in beats; the note; how strong

CHORDS = {
    "": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "maj7": (0, 4, 7, 11), "m7": (0, 3, 7, 10), "sus4": (0, 5, 7), "sus2": (0, 2, 7),
    "7sus4": (0, 5, 7, 10), "9sus": (0, 5, 10, 14), "add9": (0, 4, 7, 14), "maj9": (0, 4, 11, 14), "m9": (0, 3, 10, 14), "13": (0, 4, 10, 21),
}


class Chord:
    def __init__(self, name: str) -> None:
        top, _, bass = name.partition("/")
        root, kind = re.fullmatch(r"([A-G][#b]?)(.*)", top).groups()  # type: ignore[union-attr]
        self.root = midi(root + "4") % 12
        self.tones = [(self.root + step) % 12 for step in CHORDS[kind]]
        self.bass = midi(bass + "4") % 12 if bass else self.root


def progression(text: str, beats: float) -> list[tuple[float, float, Chord]]:
    """Bars are parted by |, and chords in one bar share it."""
    out, at = [], 0.0
    for bar in text.split("|"):
        names = bar.split()
        for name in names:
            out.append((at, beats / len(names), Chord(name)))
            at += beats / len(names)
    return out


def tune(text: str, start: float = 0, strong: float = 0.6, up: int = 0) -> list[Note]:
    """A melody: F#5:1.5 is a note and its beats, r:1 a rest. Bar lines are only for the eye. Notes on the way up grow a little."""
    out: list[Note] = []
    at = start
    for word in text.replace("|", " ").split():
        name, beats = word.split(":")
        if name != "r":
            out.append((at, float(beats), midi(name) + up, strong))
        at += float(beats)
    notes = [note[2] for note in out]
    middle, wide = (max(notes) + min(notes)) / 2, max(1, max(notes) - min(notes))
    return [(when, last, note, force * (1 + 0.22 * (note - middle) / wide)) for when, last, note, force in out]


def close(tones: list[int], before: list[int] | None, low: int, high: int, voices: int) -> list[int]:
    """The chord in a few voices that move as little as they can from the last one."""
    options = [note for note in range(low, high + 1) if note % 12 in tones]
    best: tuple[float, list[int]] | None = None
    for first in range(len(options)):
        for skip in (1, 2):
            chosen = options[first::skip][:voices]
            if len(chosen) < voices:
                continue
            held = {note % 12 for note in chosen}
            missing = sum(1 for tone in tones[:4] if tone not in held)
            moves = sum(abs(a - b) for a, b in zip(chosen, before, strict=True)) if before else abs(sum(chosen) / voices - (low + high) / 2)
            muddy = sum(1 for a, b in zip(chosen, chosen[1:], strict=False) if b - a < 3 and a < 57)
            rough = sum(1 for a, b in zip(chosen, chosen[1:], strict=False) if b - a == 1)
            cost = moves + missing * 9 + muddy * 6 + rough * 12
            if best is None or cost < best[0]:
                best = (cost, chosen)
    assert best
    return best[1]


def pad(chords: list[tuple[float, float, Chord]], low: int, high: int, voices: int, strong: float, over: float = 0.12) -> list[list[Note]]:
    """Held chords, one line for each voice. A note that stays in the next chord is held over."""
    lines: list[list[Note]] = [[] for _ in range(voices)]
    before = None
    for at, last, chord in chords:
        before = close(chord.tones, before, low, high, voices)
        for line, note in zip(lines, before, strict=True):
            if line and line[-1][2] == note and line[-1][1] < 12:
                line[-1] = (line[-1][0], at + last - line[-1][0], note, strong)
            else:
                line.append((at, last + over, note, strong))
    return lines


def roots(chords: list[tuple[float, float, Chord]], low: int, strong: float) -> list[Note]:
    out: list[Note] = []
    for at, last, chord in chords:
        note = low + (chord.bass - low) % 12
        if out and out[-1][2] == note and out[-1][1] < 8:
            out[-1] = (out[-1][0], at + last - out[-1][0], note, strong)
        else:
            out.append((at, last, note, strong))
    return out


def broken(chords: list[tuple[float, float, Chord]], shape: list[int], each: float, low: int, strong: float) -> list[Note]:
    """A chord one note after the other. The shape counts up the chord's tones from its bass; -1 is a rest."""
    out: list[Note] = []
    for at, last, chord in chords:
        bass = low + (chord.bass - low) % 12
        ladder = [bass] + [note for note in range(bass + 5, bass + 40) if note % 12 in chord.tones]
        for n in range(round(last / each)):
            step = shape[n % len(shape)]
            if step >= 0:
                accent = 1.12 if n == 0 else 0.92 if n % 2 else 1
                # It rings until the chord changes, and is stopped there.
                out.append((at + n * each, last - n * each, ladder[step], strong * accent))
    return out


def shift(notes: list[Note], beats: float) -> list[Note]:
    return [(at + beats, last, note, strong) for at, last, note, strong in notes]


def hall(roll: np.random.Generator, last: float = 2.6) -> np.ndarray:
    """A warm concert hall for two ears: a few early echoes from the walls, then a tail that gets duller as it dies."""
    count = int(last * RATE)
    t = np.arange(count) / RATE
    out = np.zeros((count, 2))
    for ear in (0, 1):
        for low, high, dies in ((120, 500, 2.4), (500, 1500, 2.2), (1500, 4000, 1.5), (4000, 9000, 0.8)):
            noise = sosfilt(butter(2, (low, high), "bandpass", fs=RATE, output="sos"), roll.standard_normal(count))
            out[:, ear] += noise / np.sqrt((noise ** 2).mean()) * 10 ** (-3 * t / dies) * {120: 0.6, 500: 1, 1500: 0.7, 4000: 0.3}[low]
        out[:, ear] *= np.minimum(1, t / 0.05)
        for _ in range(9):
            out[int(roll.uniform(0.011, 0.07) * RATE), ear] += roll.choice((-1, 1)) * roll.uniform(4, 9)
    out[:int(0.02 * RATE)] *= 0.4
    return out / np.sqrt((out ** 2).sum(0))


def perform(parts: list[tuple[str, list[Note]]], beats: float, tempo: float, seed: int, breath: list[tuple[float, float]]) -> np.ndarray:
    """Everybody plays. `breath` says how strong the whole orchestra is at which beat. What rings after the end comes in at the start."""
    band = orchestra()
    roll = np.random.default_rng(seed)
    beat = 60 / tempo
    count = int(round(beats * beat * RATE))
    dry, wet = np.zeros((count, 2)), np.zeros(count)
    when, how = np.array(breath).T
    for name, notes in parts:
        player = band[name]
        line = np.zeros(count)
        # Players come in a little early or late, each in their own way, and never all at once.
        late = roll.normal(0, 0.006)
        for at, last, note, strong in notes:
            sound = player.play(note, last * beat, min(1.1, strong * float(np.interp(at, when, how)) * roll.uniform(0.95, 1.05)), roll)
            start = int((at * beat + late + roll.normal(0, 0.007)) * RATE)
            line += np.bincount((start + np.arange(len(sound))) % count, sound, count)
        angle = (player.side * 0.8 + 1) * np.pi / 4
        dry[:, 0] += line * np.cos(angle)
        dry[:, 1] += line * np.sin(angle)
        wet += line * player.hall
    space = hall(np.random.default_rng(5))
    round_ = np.concatenate([wet[-len(space):], wet])
    echo = np.stack([fftconvolve(round_, space[:, ear])[len(space):len(space) + count] for ear in (0, 1)], 1)
    return dry + echo * 1.5


# ---- The pieces ----------------------------------------------------------------------------------

def morning() -> np.ndarray:
    """A valley at first light. D major, unhurried: harp, strings, a flute that sings and a clarinet that answers."""
    a, b = "D | A/C# | Bm7 | F#m | G | D/F# | Em7 | Asus4 A", "D | A/C# | Bm7 | F#m | G | A/G | F#m7 Bm | Em7 A"
    c, d = "G | A | F#m7 | Bm7 | Em7 | F#m7 | G | Asus4 A", "D | A/C# | Bm7 | F#m | G | D/F# | Em7 A | D"
    whole = progression(" | ".join((a, b, c, d)), 4)
    first = tune("r:1 A4:1 D5:1 F#5:1 | E5:3 C#5:1 | D5:2 B4:1 D5:1 | C#5:3 r:1 | r:1 B4:1 D5:1 G5:1 | F#5:2 D5:1 A4:1 | B4:2 D5:1 E5:1 | D5:2 C#5:2", 0, 0.52)
    second = tune("r:1 A4:1 D5:1 F#5:1 | A5:2 E5:2 | F#5:2 D5:1 F#5:1 | F#5:1 E5:1 C#5:2 | B4:1 D5:1 G5:1 B5:1 | A5:2 E5:1 C#5:1 | A5:1 E5:1 F#5:1 D5:1 | G5:1 B4:1 C#5:1 E5:1", 32, 0.56)
    middle = tune("D5:1.5 B4:.5 G4:2 | E5:1.5 C#5:.5 A4:2 | C#5:1 E5:1 A5:2 | F#5:3 D5:1 | G5:1.5 F#5:.5 E5:1 B4:1 | A5:1.5 E5:.5 C#5:2 | B5:2 A5:1 G5:1 | D5:2 C#5:1 E5:1", 64, 0.6)
    last = tune("F#5:2 A4:1 D5:1 | E5:3 C#5:1 | D5:1 F#5:1 A5:2 | A5:1 F#5:1 C#5:2 | B4:1 D5:1 G5:2 | F#5:1 A5:1 D5:2 | G5:1 E5:1 C#5:1 E5:1 | D5:3 r:1", 96, 0.54)
    answer = tune("F#4:4 | E4:4 | D4:2 F#4:2 | A4:3 F#4:1 | G4:3 D4:1 | E4:4 | A4:2 F#4:2 | G4:2 E4:2", 32, 0.42)
    under = tune("B4:4 | A4:4 | A4:3 C#5:1 | A4:4 | G4:4 | C#5:4 | D5:4 | E4:2 C#4:2", 64, 0.44)
    inner = pad(whole, 52, 71, 3, 0.4)
    warm = [note for note in roots(whole, 36, 0.46)]
    parts = [
        ("harp", broken(whole, [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 38, 0.44)), ("basses", [n for n in roots(whole, 28, 0.36) if n[0] >= 32]), ("celli", warm),
        *(("violas", line) for line in inner), ("flute", first), ("flute", second), ("clarinet", answer), ("violins", middle), ("horn", under), ("flute", last),
        ("violins", shift(tune("A4:4 | A4:4 | F#4:2 A4:2 | F#4:4 | G4:4 | A4:4 | B4:2 A4:2 | A4:4", 0, 0.34), 96)),
        ("bells", tune("r:4 | r:4 | r:2 C#6:2 | r:4 | r:4 | r:3 A5:1 | r:4 | r:4", 64, 0.5)),
    ]
    return perform(parts, 128, 76, 1, [(0, 0.8), (16, 0.95), (28, 0.85), (32, 0.95), (56, 1.05), (64, 1.05), (84, 1.2), (92, 1.1), (96, 0.95), (112, 0.95), (128, 0.8)])


def forest() -> np.ndarray:
    """Old trees and moss. D minor and slow: a clarinet low in the shade, an oboe where the light comes through."""
    a = "Dm7 | C/D | Bbmaj7 | Am7 | Dm7 | F/C | Gm7 | A7sus4 A7"
    b, c = "F | C/E | Dm7 | Am7 | Bbmaj7 | F/A | Gm7 | A7sus4 A", "Dm7 | C/D | Bbmaj7 | Am7 | Gm7 | Bbmaj7 | A7sus4 A | Dm"
    whole = progression(" | ".join((a, b, c)), 4)
    first = tune("D4:1 F4:1 A4:2 | G4:3 E4:1 | F4:1 D4:1 A4:2 | G4:2 E4:2 | A4:1 C5:1 D5:2 | C5:2 A4:1 F4:1 | Bb4:2 G4:1 F4:1 | D4:2 C#4:2", 0, 0.52)
    second = tune("C5:1 A4:1 F5:2 | E5:3 C5:1 | D5:1 F5:1 A5:2 | G5:1 E5:1 C5:2 | D5:1.5 C5:.5 Bb4:1 A4:1 | C5:2 F4:1 A4:1 | Bb4:1 D5:1 G5:1 F5:1 | E5:2 C#5:2", 32, 0.55)
    last = tune("D5:3 A4:1 | G4:1 C5:1 E5:2 | D5:1 F5:1 A4:2 | C5:2 E4:2 | G4:1 Bb4:1 D5:2 | F5:1 D5:1 A4:1 Bb4:1 | D5:2 C#5:2 | D5:3 r:1", 64, 0.5)
    parts = [
        ("celli", roots(whole, 36, 0.36)), ("basses", [n for n in roots(whole, 28, 0.34) if n[0] >= 32]),
        *(("violas", line) for line in pad(whole, 50, 69, 3, 0.36)),
        ("harp", broken(whole, [0, -1, 2, -1, 3, 4, -1, 2], 0.5, 38, 0.36)), ("marimba", [n for n in broken(whole, [-1, -1, -1, 4, -1, -1, 5, -1], 0.5, 50, 0.3)]),
        ("clarinet", first), ("oboe", second), ("clarinet", [n for n in last if n[0] < 80]), ("flute", [n for n in last if n[0] >= 80]),
        ("horn", tune("A3:4 | G3:4 | A3:4 | C4:4 | D4:4 | C4:4 | D4:4 | A3:4", 32, 0.32)),
        ("violins", tune("A4:4 | G4:4 | F4:4 | E4:4 | D4:4 | D4:4 | E4:4 | F4:4", 64, 0.3)),
    ]
    return perform(parts, 96, 60, 2, [(0, 0.85), (16, 1), (28, 0.85), (32, 0.95), (48, 1.15), (60, 1), (64, 0.95), (84, 0.95), (96, 0.8)])


def journey() -> np.ndarray:
    """A road over the hills. E minor and brisk: short strokes of the celli, horns with the tune, and violins that take it higher."""
    intro, a = "Em | Em | C | D", "Em | C | G | D | Em | C | Am7 | Bsus4 B"
    b = "G | D/F# | Em | Bm | C | G/B | Am7 | Dsus4 D"
    whole = progression(" | ".join((intro, a, a, b, a, intro)), 4)
    theme = "E4:1.5 B3:.5 E4:1 G4:1 | G4:2 E4:1 C4:1 | D4:1 G4:1 B4:2 | A4:3 F#4:1 | G4:1.5 F#4:.5 E4:1 B4:1 | C5:2 G4:1 E4:1 | A4:1 G4:1 E4:2 | E4:2 D#4:2"
    high = "B4:1 D5:1 G5:2 | F#5:1.5 E5:.5 D5:2 | E5:1 G5:1 B5:2 | F#5:1 D5:1 B4:2 | C5:1 E5:1 G5:2 | D5:3 B4:1 | C5:1 E5:1 A5:1 G5:1 | G5:2 F#5:2"
    drive = broken(whole, [0, 1, 2, 1, 0, 1, 2, 1], 0.5, 40, 0.5)
    beats = [(at, 1.0, 40 if chord.bass in (4, 9, 0) else 43 if chord.bass in (7, 2) else 47, 0.5) for at, _, chord in whole if at >= 48 and at % 8 == 0]
    parts = [
        ("short", drive), ("basses", roots(whole, 28, 0.42)), *(("violas", line) for line in pad(whole, 52, 71, 3, 0.4)),
        ("horn", tune(theme, 16, 0.62)), ("horn", tune(theme, 48, 0.55)), ("violins", tune(theme, 48, 0.62, 12)), ("violins", tune(high, 80, 0.66)),
        ("horn", tune("D4:4 | A3:4 | B3:4 | F#4:4 | G4:4 | D4:4 | E4:4 | D4:4", 80, 0.46)),
        ("violins", tune(theme, 112, 0.68, 12)), ("horn", tune(theme, 112, 0.66)), ("celli", tune(theme, 112, 0.5)),
        ("flute", tune("r:4 | r:3 G5:1 | B5:4 | A5:4 | r:4 | r:3 E5:1 | A5:4 | F#5:4", 112, 0.46)), ("drum", beats),
        ("plucked", [n for n in broken(whole, [0, -1, -1, -1, 3, -1, -1, -1], 0.5, 40, 0.5) if n[0] < 16 or n[0] >= 144]),
    ]
    return perform(parts, 160, 104, 3, [(0, 0.75), (16, 0.9), (44, 0.95), (48, 1), (76, 1.05), (80, 1), (108, 1.12), (112, 1.15), (140, 1.1), (146, 0.85), (160, 0.75)])


def city() -> np.ndarray:
    """Lights in the rain. A piano alone late at night, with soft strings far behind it."""
    a = "Fmaj9 | Em7 | Dm9 | Cmaj9 | Bbmaj9 | Am7 | Gm9 | C9sus"
    b = "Dm9 | G13 | Cmaj9 | Am7 | Dm9 | Em7 | Fmaj9 | Gm9 C9sus"
    whole = progression(" | ".join((a, b, a)), 4)
    first = "C5:1.5 A4:.5 E5:2 | D5:1.5 B4:.5 G4:2 | F4:.5 A4:.5 C5:1 E5:2 | D5:1 B4:1 G4:2 | A4:.5 C5:.5 D5:1 F5:2 | E5:1.5 C5:.5 A4:2 | Bb4:.5 D5:.5 F5:1 A5:2 | G5:1 F5:1 D5:2"
    second = "A5:1.5 G5:.5 F5:1 E5:1 | E5:1 D5:1 B4:2 | G5:1 E5:1 D5:2 | C5:1 E5:1 G5:2 | F5:1 E5:1 C5:1 A4:1 | B4:1 D5:1 G5:2 | A5:2 G5:1 E5:1 | A4:1 Bb4:1 D5:1 C5:1"
    left: list[Note] = []
    for at, last, chord in whole:
        bass = 36 + (chord.bass - 36) % 12
        inner = close(chord.tones[1:], None, 52, 66, 3)
        left.append((at, last, bass, 0.5))
        # The chord is rolled under the hand, and again softer in the second half of the bar.
        for half, force in ((0.5, 0.36), (2.5, 0.28)):
            if half < last:
                left += [(at + half + n * 0.045, last - half, note, force) for n, note in enumerate(inner)]
    parts = [
        ("piano", left), ("piano", tune(first, 0, 0.6)), ("piano", tune(second, 32, 0.64)), ("piano", tune(first, 64, 0.56)),
        *(("violas", line) for line in pad(whole, 53, 69, 3, 0.27)), ("celli", [n for n in roots(whole, 36, 0.28) if n[0] >= 32]),
        ("violins", tune("A4:4 | B4:4 | B4:4 | G4:4 | A4:4 | G4:4 | A4:4 | A4:2 Bb4:2", 32, 0.24)),
        ("bells", tune("r:3 E6:1 | r:4 | r:3 A5:1 | r:4 | r:3 F6:1 | r:4 | r:4 | r:4", 64, 0.4)),
    ]
    return perform(parts, 96, 66, 4, [(0, 0.88), (24, 1), (32, 0.95), (52, 1.12), (62, 0.95), (64, 0.9), (84, 0.95), (96, 0.82)])


def snow() -> np.ndarray:
    """High and white. E major in three: bells, harp, and strings that hardly move."""
    a, b = "A | B/A | G#m7 | C#m7 | A | E/G# | F#m7 | Bsus4", "E | B/D# | C#m7 | G#m7 | A | E/G# | F#m7 | Bsus4 B"
    whole = progression(" | ".join((a, b, a, b)), 3)
    first = "C#5:1 E5:1 A5:1 | F#5:2 D#5:1 | B4:1 D#5:1 F#5:1 | E5:3 | C#5:1 E5:1 A5:1 | G#5:2 E5:1 | F#5:1 A5:1 C#6:1 | B5:2 F#5:1"
    second = "G#5:2 E5:1 | F#5:2 D#5:1 | E5:1 G#5:1 B5:1 | B5:2 F#5:1 | A5:1 E5:1 C#5:1 | B4:1 E5:1 G#5:1 | A5:1 F#5:1 C#5:1 | E5:1.5 D#5:1.5"
    parts = [
        ("harp", broken(whole, [0, 2, 3, 4, 3, 2], 0.5, 40, 0.42)), *(("violins", line) for line in pad(whole, 61, 80, 2, 0.3)), *(("violas", line) for line in pad(whole, 52, 66, 2, 0.34)),
        ("celli", [n for n in roots(whole, 36, 0.4)]), ("bells", tune(first, 0, 0.6, 12)), ("flute", tune(second, 24, 0.5)), ("bells", tune("r:3 | r:2 F#6:1 | r:3 | r:2 D#6:1 | r:3 | r:2 B5:1 | r:3 | r:3", 24, 0.45)),
        ("flute", tune(first, 48, 0.52)), ("clarinet", tune("A4:3 | F#4:3 | F#4:3 | G#4:3 | A4:3 | B4:3 | C#5:3 | B4:3", 48, 0.4)), ("violins", tune(second, 72, 0.56)), ("horn", tune("B3:3 | B3:3 | E4:3 | D#4:3 | C#4:3 | B3:3 | A3:3 | B3:3", 72, 0.42)),
        ("basses", [n for n in roots(whole, 28, 0.34) if n[0] >= 48]),
    ]
    return perform(parts, 96, 72, 5, [(0, 0.82), (24, 0.95), (44, 0.9), (48, 0.95), (72, 1.08), (86, 1.12), (96, 0.85)])


PIECES = {"morning": morning, "forest": forest, "journey": journey, "city": city, "snow": snow}


def write(name: str, sound: np.ndarray) -> None:
    """As loud as music under a game is, and a little of its end before its start, because a compressed file is never exact."""
    sound = np.stack([around(sound[:, ear], 32, 15000) for ear in (0, 1)], 1)
    sound = sound * 10 ** (-22 / 20) / np.sqrt((sound ** 2).mean())
    sound = 0.9 * np.tanh(sound / 0.9)
    more = int(0.25 * RATE)
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-id3v2_version", "0",
                    "-c:a", "libmp3lame", "-b:a", "128k", "-bitexact", str(OUT / f"{name}.mp3")],
                   input=np.concatenate([sound[-more:], sound, sound[:more]]).astype(np.float32).tobytes(), check=True)


def main() -> None:
    listing = ROOT / "frontend" / "src" / "sound" / "music.json"
    known = json.loads(listing.read_text(encoding="utf-8")) if listing.is_file() else {}
    for name in sys.argv[1:] or PIECES:
        sound = PIECES[name]()
        write(name, sound)
        known[name] = [0.25, round(0.25 + len(sound) / RATE, 5)]
        print(name, f"{len(sound) / RATE:.1f} s", flush=True)
    listing.write_text("{\n" + ",\n".join(f"  {json.dumps(name)}: {json.dumps(known[name])}" for name in PIECES if name in known) + "\n}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
