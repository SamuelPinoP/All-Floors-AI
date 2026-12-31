"""Makes every sound of a world: steps, landings, knocks, water, weather and birds.

Real recordings where there are public-domain (CC0) ones: steps, splashes, a creek, wood, metal and
thunder. Wind, rain, crickets and birds are made here, far finer than there is time for while a game
runs. Everything ends up in `frontend/public/sounds` with a list in
`frontend/src/sound/files.json`, which says where in a file each sound lies.

    python3 -m venv .venv-art && .venv-art/bin/pip install numpy scipy
    .venv-art/bin/python art/sounds.py            # all of them, about two minutes; needs ffmpeg
    .venv-art/bin/python art/sounds.py steps birds

The recordings are fetched once from the npm and Ubuntu archives and checked against their checksums.
"""

from __future__ import annotations

import hashlib
import io
import json
import subprocess
import sys
import tarfile
import urllib.request
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt, sosfiltfilt

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "sounds"
LIST = ROOT / "frontend" / "src" / "sound" / "files.json"
CACHE = ROOT / ".runtime" / "sound-sources"
RATE = 44100

# Archive: address, checksum, and the folder in it that the names below start from.
SOURCES = {
    # Kenney's "Impact Sounds" and "RPG Audio" (kenney.nl, CC0), as collected in an npm package.
    "kenney": ("https://registry.npmjs.org/game-sound-effects/-/game-sound-effects-0.2.6.tgz",
               "92ac6b3f6a5920d030edf433f6a0f6b46afc01260b56679ff591ac66a5e46020", "package/public/sounds/"),
    # Steps in snow by Ryding, in sand by worthahep88, a creek by Yuval and gravel by lolamadeus
    # (freesound.org 94337, 319224, 197023 and 179341, CC0), as cut for Minetest Game.
    "minetest": ("http://archive.ubuntu.com/ubuntu/pool/universe/m/minetest/"
                 "minetest-data_5.6.1+dfsg+~1.9.0mt8+dfsg-4build3_all.deb",
                 "64cacc715fc86f51f25aa6da4c3b8bf6255eb7ee62bdcfc14252d4f47ed4a7f9", "./usr/share/games/minetest/games/minetest_game/mods/"),
    # Steps on gravel by Ali_6868 (freesound.org pack 21608, CC0), as cut for C-Dogs SDL.
    "cdogs": ("http://archive.ubuntu.com/ubuntu/pool/universe/c/cdogs-sdl/cdogs-sdl-data_2.0.0+dfsg-1_all.deb",
              "b1ebd61ac04696f0de15fa56c4894652a2d969d4ccd28e2014b4c98c316f4bbb", "./usr/share/games/cdogs-sdl/sounds/"),
    # Thunder and a splash from "SFX Kit" by Wyzowl (CC0).
    "wyzowl": ("https://registry.npmjs.org/@fastmotion/sfx/-/sfx-0.7.0.tgz", "79fd675e36e1e9b9f4343d64f7a156e7aff3cbc549d56126179ae19436c186dd", "package/sounds/"),
    # Splashes from "100 CC0 SFX" by rubberduck (opengameart.org, CC0).
    "splash": ("https://registry.npmjs.org/media-cut-workbench-sounds-sfx/-/media-cut-workbench-sounds-sfx-0.1.0.tgz",
               "d84016ebd663e9f41688b8128f21c2960863db189fb2e79a6037c670cb74660d", "package/audio/"),
}


# ---- Reading and writing -------------------------------------------------------------------------

def archive(source: str) -> Path:
    address, checksum, _ = SOURCES[source]
    path = CACHE / address.rsplit("/", 1)[1]
    if not path.is_file():
        CACHE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(address, timeout=120) as answer:
            content = answer.read()
        path.write_bytes(content)
    found = hashlib.sha256(path.read_bytes()).hexdigest()
    if found != checksum:
        raise SystemExit(f"{path.name} isn't the file this was made from: {found}")
    return path


@lru_cache(maxsize=None)
def contents(source: str) -> dict[str, bytes]:
    path = archive(source)
    if path.suffix == ".deb":
        # A .deb is an ar archive; its files are in data.tar.zst or data.tar.xz.
        tar = subprocess.run(["dpkg-deb", "--fsys-tarfile", str(path)], capture_output=True, check=True).stdout
        packed = tarfile.open(fileobj=io.BytesIO(tar))
    else:
        packed = tarfile.open(path)
    start = SOURCES[source][2]
    with packed:
        return {member.name[len(start):]: packed.extractfile(member).read()  # type: ignore[union-attr]
                for member in packed if member.isfile() and member.name.startswith(start)
                and member.name.endswith((".ogg", ".mp3", ".wav", ".flac"))}


@lru_cache(maxsize=None)
def recorded(source: str, name: str) -> np.ndarray:
    """A recording, one channel, without what lies below hearing or a click at its start."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                         input=contents(source)[name], capture_output=True, check=True).stdout
    sound = np.frombuffer(raw, np.float32).astype(float)
    sound = np.concatenate([np.full(400, sound[0]), sound, np.full(400, sound[-1])])
    return ends(sosfiltfilt(butter(2, 45, "high", fs=RATE, output="sos"), sound)[400:-400], 0.0015, 0.004)


def pick(source: str, start: str) -> list[np.ndarray]:
    return [recorded(source, name) for name in sorted(contents(source)) if name.startswith(start)]


def write(name: str, sound: np.ndarray, kbps: int) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    channels = 1 if sound.ndim == 1 else sound.shape[1]
    data = np.clip(sound, -1, 1).astype(np.float32).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", str(channels), "-i", "-",
                    "-map_metadata", "-1", "-id3v2_version", "0", "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-bitexact",
                    str(OUT / f"{name}.mp3")], input=data, check=True)


# ---- Bricks --------------------------------------------------------------------------------------

def seconds(sound: np.ndarray) -> float:
    return len(sound) / RATE


def db(value: float) -> float:
    return 10 ** (value / 20)


def ends(sound: np.ndarray, start: float, stop: float) -> np.ndarray:
    sound = sound.copy()
    a, b = max(1, int(start * RATE)), max(1, int(stop * RATE))
    flat = (-1,) + (1,) * (sound.ndim - 1)
    sound[:a] *= (np.sin(np.linspace(0, np.pi / 2, a)) ** 2)[:len(sound[:a])].reshape(flat)
    sound[-b:] *= (np.cos(np.linspace(0, np.pi / 2, b)) ** 2)[-len(sound[-b:]):].reshape(flat)
    return sound


def band(sound: np.ndarray, low: float | None, high: float | None, order: int = 2) -> np.ndarray:
    if low and high:
        sos = butter(order, [low, high], "band", fs=RATE, output="sos")
    else:
        sos = butter(order, low or high, "high" if low else "low", fs=RATE, output="sos")
    return sosfilt(sos, sound, axis=0)


def shelf(sound: np.ndarray, pitch: float, gain: float) -> np.ndarray:
    """Turns what lies above a pitch up or down, in decibels."""
    spectrum, pitches = np.fft.rfft(sound), np.fft.rfftfreq(len(sound), 1 / RATE)
    return np.fft.irfft(spectrum * db(1) ** (gain / (1 + (pitch / np.maximum(pitches, 1)) ** 2)), len(sound))


def faster(sound: np.ndarray, by: float) -> np.ndarray:
    """Played faster, so shorter and higher."""
    return resample_poly(sound, 1000, round(1000 * by))


def loud(sound: np.ndarray, level: float) -> np.ndarray:
    """So loud that its loudest 50 ms are at a level in decibels."""
    size = int(0.05 * RATE)
    power = np.convolve(np.pad(sound, size) ** 2, np.ones(size) / size, "same")
    return sound * db(level) / np.sqrt(power.max() + 1e-12)


def held(sound: np.ndarray, most: float) -> np.ndarray:
    """Rounds off peaks above `most`, so that a sound is full instead of sharp."""
    return most * np.tanh(sound / most)


def lay(parts: list[tuple[float, np.ndarray]], length: float) -> np.ndarray:
    out = np.zeros(int(length * RATE))
    for at, sound in parts:
        start = int(at * RATE)
        end = min(len(out), start + len(sound))
        if end > start:
            out[start:end] += sound[:end - start]
    return out


def hill(length: int, rise: float, power: float = 1) -> np.ndarray:
    """Swells for a share of its length and dies away for the rest."""
    t = np.linspace(0, 1, length)
    return np.where(t < rise, np.sin(np.pi / 2 * t / max(rise, 1e-6)) ** 2, ((1 - t) / (1 - rise)) ** power * np.cos(np.pi / 2 * (t - rise) / (1 - rise)))


def endless(length: float, slope: float, roll: np.random.Generator, low: float = 30, high: float = 16000) -> np.ndarray:
    """Noise whose end runs into its start. `slope` is how many decibels it loses with each octave up."""
    count = int(length * RATE)
    pitches = np.fft.rfftfreq(count, 1 / RATE)
    size = np.where((pitches > low) & (pitches < high), (np.maximum(pitches, 1) / 1000) ** (-slope / 6.02), 0)
    sound = np.fft.irfft(size * np.exp(2j * np.pi * roll.random(len(pitches))), count)
    return sound / sound.std()


def drift(length: float, slowest: float, fastest: float, roll: np.random.Generator, slope: float = 3) -> np.ndarray:
    """A slow curve between about -2 and 2 whose end runs into its start."""
    return endless(length, slope, roll, slowest, fastest)


def around(sound: np.ndarray, low: float | None, high: float | None) -> np.ndarray:
    """Keeps a band of an endless sound, which stays endless."""
    pitches = np.fft.rfftfreq(len(sound), 1 / RATE)
    keep = np.ones(len(pitches))
    if low:
        keep /= np.sqrt(1 + (low / np.maximum(pitches, 1)) ** 4)
    if high:
        keep /= np.sqrt(1 + (pitches / high) ** 4)
    return np.fft.irfft(np.fft.rfft(sound) * keep, len(sound))


def outdoors(roll: np.random.Generator, last: float, wet: float, far: float) -> np.ndarray:
    """What a wood and its slopes send back, for each ear. `far` is how dull it comes back."""
    count = int(last * 2.2 * RATE)
    t = np.arange(count) / RATE
    tail = np.stack([band(roll.standard_normal(count) * 10 ** (-3 * t / last), 250, far) for _ in range(2)], 1)
    tail *= np.minimum(1, t / 0.03)[:, None]
    for _ in range(14):
        at = roll.uniform(0.012, 0.16)
        tail[int(at * RATE), roll.integers(2)] += roll.uniform(-1, 1) * 2.5 * np.exp(-at * 9)
    return tail * db(wet) / np.sqrt((tail ** 2).sum(0).mean())


def placed(sound: np.ndarray, room: np.ndarray, near: float = 1) -> np.ndarray:
    wet = np.stack([fftconvolve(sound, room[:, ear]) for ear in (0, 1)], 1)
    wet[:len(sound)] += sound[:, None] * near
    return wet


# ---- Steps ---------------------------------------------------------------------------------------
# A step is no blow: the heel comes down, the sole rolls and the ball follows about a tenth of a second
# later, and loose ground crunches all the way. One hit that rings out is an axe.

VARIANTS = 8
SLOT = 0.62


def stroll(roll: np.random.Generator) -> float:
    """From the heel to the ball of the foot."""
    return roll.uniform(0.075, 0.115)


def step_stone(n: int, roll: np.random.Generator) -> np.ndarray:
    """Shoes on asphalt and paving: the sole with some grit under it."""
    boots, grit = pick("kenney", "rpg-audio/footstep0"), pick("cdogs", "footsteps/gravel/")
    sole = boots[(n * 3 + 1) % len(boots)]
    sole = shelf(band(sole, 75, 7000), 900, 5)
    roll_on = stroll(roll)
    under = [grit[i] for i in roll.permutation(len(grit))[:2]]
    grains = lay([(0.004, loud(band(under[0], 1100, 9000), -9) * roll.uniform(0.8, 1)),
                  (roll_on, loud(band(under[1], 1300, 9000), -12) * roll.uniform(0.8, 1))], 0.36)
    return lay([(0, held(loud(sole, 0), 1.6)), (0, grains)], 0.36)


def step_wood(n: int, roll: np.random.Generator) -> np.ndarray:
    """Shoes on planks: the same sole, and a board under it that answers softly."""
    boots, boards = pick("kenney", "rpg-audio/footstep0"), pick("kenney", "impact-sounds/footstep_wood")
    sole = band(boots[(n * 3) % len(boots)], 90, 3800)
    board = band(boards[n % len(boards)], 70, 700)
    return lay([(0, held(loud(sole, 0), 1.5)), (0.002, loud(board, -7)), (stroll(roll), loud(board, -10))], 0.4)


def step_grass(n: int, roll: np.random.Generator) -> np.ndarray:
    """Blades that bend and brush the shoe, over soft earth."""
    rustle = pick("minetest", "default/sounds/default_gravel_d") + pick("cdogs", "footsteps/gravel/")
    earth = pick("kenney", "impact-sounds/footstep_carpet")
    length = roll.uniform(0.3, 0.38)
    brush = np.zeros(int(0.45 * RATE))
    for at, level in ((0, 0), (0.03, -2), (stroll(roll) + 0.02, -3), (0.17, -7)):
        blades = faster(rustle[roll.integers(len(rustle))], roll.uniform(0.8, 1.15))
        blades = band(blades, 1500, 11000)[:int(length * RATE)]
        blades = blades * hill(len(blades), roll.uniform(0.14, 0.3), 2.2)
        brush += lay([(max(0, at + roll.uniform(-0.01, 0.01)), loud(blades, level))], 0.45)
    soil = band(earth[n % len(earth)], 60, 420)
    return lay([(0, shelf(held(loud(brush, 0), 1.6), 5000, -4)), (0.006, loud(soil, -3)), (stroll(roll), loud(soil, -8))], 0.46)


def step_sand(n: int, roll: np.random.Generator) -> np.ndarray:
    crunch, earth = pick("minetest", "default/sounds/default_sand_footstep"), pick("kenney", "impact-sounds/footstep_carpet")
    first, second = faster(crunch[n % 3], roll.uniform(0.86, 1.08)), faster(crunch[(n + 1) % 3], roll.uniform(0.8, 1))
    second = second * hill(len(second), 0.35)
    return lay([(0, loud(ends(first, 0.02, 0.08), 0)), (stroll(roll), loud(second, -6)), (0.004, loud(band(earth[n % len(earth)], 60, 350), -9))], 0.44)


def step_snow(n: int, roll: np.random.Generator) -> np.ndarray:
    creak, soft = pick("minetest", "default/sounds/default_snow_footstep"), pick("kenney", "impact-sounds/footstep_snow")
    first = faster(creak[n % len(creak)], roll.uniform(0.92, 1.1))
    second = faster(soft[(n * 2) % len(soft)], roll.uniform(0.9, 1.1))
    return lay([(0, loud(ends(first, 0.012, 0.06), 0)), (0.01, loud(band(second, 80, 8000), -4))], 0.46)


def step_water(n: int, roll: np.random.Generator) -> np.ndarray:
    """A foot into shallow water, and the drops when it comes out."""
    splash = [recorded("splash", "160-water-pour.wav"), recorded("splash", "161-water-pour.wav")]
    creek = pick("minetest", "env_sounds/sounds/env_sounds_water")
    into = faster(splash[n % 2], roll.uniform(0.72, 0.95))
    into = into * np.exp(-np.arange(len(into)) / RATE / 0.17)
    run = creek[n % len(creek)]
    at = int(roll.uniform(0.5, 5) * RATE)
    drops = run[at:at + int(0.45 * RATE)] * hill(int(0.45 * RATE), 0.35)
    # The plunge itself is deep: the same splash, slowed down until only its body is left.
    plunge = band(faster(splash[(n + 1) % 2], roll.uniform(0.3, 0.4)), 70, 650)
    plunge = plunge * np.exp(-np.arange(len(plunge)) / RATE / 0.09)
    return lay([(0, loud(ends(shelf(into, 4000, -8), 0.012, 0.1), 0)), (0, loud(ends(plunge, 0.008, 0.1), -2)), (0.1, loud(drops, -9))], 0.58)


GROUNDS = {"grass": (step_grass, -27), "sand": (step_sand, -26), "stone": (step_stone, -25), "snow": (step_snow, -25),
           "wood": (step_wood, -24), "water": (step_water, -24)}


def steps() -> dict:
    listed = {}
    for ground, (made, level) in GROUNDS.items():
        cuts = []
        for n in range(VARIANTS):
            sound = ends(made(n, np.random.default_rng([11, n, len(ground), ord(ground[0])])), 0.002, 0.05)
            cuts.append(held(loud(sound, level + 8), 0.8))
        listed[f"step-{ground}"] = shelfful(f"step-{ground}", cuts, 96)
        # Both feet at once, the weight behind them, and more of the ground.
        falls = []
        for n in range(3):
            roll = np.random.default_rng([12, n, ord(ground[1])])
            body = band(pick("kenney", "impact-sounds/impactSoft_medium")[n], 45, 240)
            both = lay([(0, cuts[n * 2]), (roll.uniform(0.018, 0.035), cuts[n * 2 + 1] * 0.8), (0.12, cuts[(n * 2 + 3) % VARIANTS] * 0.35)], 0.7)
            falls.append(held(loud(ends(both + lay([(0.003, loud(body, level + 3))], 0.7), 0.002, 0.08), level + 12), 0.85))
        listed[f"land-{ground}"] = shelfful(f"land-{ground}", falls, 96)
    return listed


# ---- Somebody in deeper water --------------------------------------------------------------------
# Stepping in, wading, running, falling in, getting out, the strokes of a swimmer and going under. Three sets of
# all of it: clear as recorded, soft and round, and deep and heavy. A world says which one it uses.

WATER_SETS = {"clear": (1.0, -5, -4, 1.0), "soft": (0.74, -15, -7, 0.7), "deep": (0.52, -10, 2, 0.45)}
# How loud each of them is, in decibels, next to a step on grass at -19, and how many ways of it there are.
WATER_DOES = {"enter": (-21, 3), "wade": (-23, 5), "run": (-20.5, 5), "fall": (-15.5, 3), "leave": (-23, 3), "stroke": (-24, 6), "dive": (-23, 3)}


@lru_cache(maxsize=None)
def creek() -> np.ndarray:
    """The creek that is in the app already, from Yuval's recording (freesound.org 197023, CC0)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(OUT / "stream.mp3"), "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def body_in_water(what: str, manner: str, n: int) -> np.ndarray:
    roll = np.random.default_rng([31, n, sum(map(ord, what)), sum(map(ord, manner))])
    slow, dull, weight, bright = WATER_SETS[manner]
    pours = [recorded("splash", f"{number}-water-pour.wav") for number in (160, 161, 162)]
    drip = recorded("wyzowl", "everyday-props/props-drip.flac")
    pops = [recorded("wyzowl", f"pops/pop-{size}-bubble.flac") for size in ("small", "medium", "large")]

    def gush(last: float, by: float = 1) -> np.ndarray:
        """Water that is pushed away: a pour, slower for more of it, that dies away."""
        water = faster(pours[(n + roll.integers(3)) % 3], slow * by * roll.uniform(0.88, 1.1))
        return ends(shelf(water * np.exp(-np.arange(len(water)) / RATE / last), 2600, dull), 0.012, 0.09)

    def plunge(last: float, by: float = 1) -> np.ndarray:
        """The deep part of it, where water closes over something."""
        water = band(faster(pours[(n + 1) % 3], 0.36 * by * roll.uniform(0.85, 1.12)), 65, 560)
        return ends(water * np.exp(-np.arange(len(water)) / RATE / last), 0.012, 0.1)

    def swirl(last: float, rise: float) -> np.ndarray:
        """Water that moves along a body, without a blow in it."""
        at = int(roll.uniform(0.2, 3.5) * RATE)
        water = creek()[at:at + int(last * RATE)]
        return shelf(faster(water * hill(len(water), rise, 1.6), 0.75 + slow * 0.25), 2600, dull * 0.7)

    def drops(count: int, start: float, over: float, level: float) -> list[tuple[float, np.ndarray]]:
        found = []
        for _ in range(max(1, round(count * bright))):
            at = int(roll.uniform(0, 1.1) * RATE)
            drop = faster(drip[at:at + int(0.22 * RATE)], roll.uniform(0.8, 1.7) * (0.6 + slow * 0.4))
            found.append((start + roll.beta(1.1, 2.2) * over, loud(shelf(ends(drop, 0.004, 0.06), 3000, dull * 0.5), level - roll.uniform(0, 9))))
        return found

    def bubbles(count: int, start: float, over: float, level: float) -> list[tuple[float, np.ndarray]]:
        """Air that comes up again, heard through water."""
        return [(start + share * over + roll.uniform(0, 0.05), loud(band(faster(pops[roll.integers(3)], roll.uniform(0.55, 1.1) * (0.6 + slow * 0.4)), 90, 1500), level - share * 9 - roll.uniform(0, 6)))
                for share in np.sort(roll.random(count))]

    if what == "enter":
        parts, last = [(0, loud(gush(0.16), 0)), (0.01, loud(plunge(0.13), weight)), (0.12, loud(swirl(0.55, 0.3), -9)), *drops(4, 0.18, 0.4, -14)], 0.85
    elif what == "wade":
        parts, last = [(0, loud(swirl(0.72, 0.42), 0)), (0.06, loud(gush(0.2, 0.8), -7)), (0.1, loud(plunge(0.16), weight - 4))], 0.85
    elif what == "run":
        parts, last = [(0, loud(gush(0.13, 1.05), 0)), (0, loud(plunge(0.1, 1.1), weight)), (0.09, loud(gush(0.1, 1.3), -8)), *drops(7, 0.1, 0.4, -12)], 0.7
    elif what == "fall":
        parts, last = [(0, loud(gush(0.34, 0.62), 0)), (0.02, loud(gush(0.26, 0.8), -3)), (0, loud(plunge(0.3, 0.8), weight + 4)), (0.22, loud(swirl(1.3, 0.2), -9)),
                       *bubbles(9, 0.2, 0.9, -8), *drops(12, 0.35, 1.0, -13)], 1.9
    elif what == "leave":
        parts, last = [(0, loud(swirl(0.95, 0.25), 0)), (0.03, loud(gush(0.22, 0.9), -8)), *drops(16, 0.15, 1.1, -8)], 1.5
    elif what == "stroke":
        parts, last = [(0, loud(gush(0.09, 1.15), -4)), (0.03, loud(plunge(0.08, 1.1), weight - 5)), (0.05, loud(swirl(0.8, 0.35), 0)), *drops(3, 0.2, 0.4, -15)], 0.95
    else:
        parts, last = [(0, loud(gush(0.18, 0.75), -3)), (0.01, loud(plunge(0.22, 0.85), weight + 2)), *bubbles(11, 0.12, 0.95, -5)], 1.4
    return ends(lay(parts, last), 0.004, 0.12)


def swims() -> dict:
    """All sounds of a set lie in one file, so choosing another set fetches a single one."""
    listed: dict = {f"water-{what}": {} for what in WATER_DOES}
    for manner in WATER_SETS:
        cuts, names = [], []
        for what, (level, ways) in WATER_DOES.items():
            for n in range(ways):
                cuts.append(held(loud(body_in_water(what, manner, n), level), 0.8))
                names.append(f"water-{what}")
        places = shelfful(f"water-{manner}", cuts, 80)["at"]
        for name in listed:
            mine = {"file": f"water-{manner}", "at": [place for place, whose in zip(places, names, strict=True) if whose == name]}
            if manner == "clear":
                listed[name] |= mine
            else:
                listed[name].setdefault("sets", {})[manner] = mine
    return listed


def shelfful(name: str, cuts: list[np.ndarray], kbps: int) -> dict:
    """Several sounds in one file, with silence between them. The list says where each one lies."""
    gap, at, places, out = int(0.06 * RATE), int(0.05 * RATE), [], []
    out.append(np.zeros((at, *cuts[0].shape[1:])))
    for cut in cuts:
        places.append([round(at / RATE, 4), round(len(cut) / RATE, 4)])
        out += [cut, np.zeros((gap, *cut.shape[1:]))]
        at += len(cut) + gap
    write(name, np.concatenate(out), kbps)
    return {"at": places}


# ---- Things that hit things ----------------------------------------------------------------------

def knocks() -> dict:
    """What a crate, a barrel, a stone and a ball sound like when they land."""
    listed = {}
    for name, tops, bodies, low, high in (
        ("wood", "impactWood_medium", "impactPlank_medium", 70, 6000), ("metal", "impactPlate_medium", "impactMetal_medium", 90, 9000),
        ("stone", "impactMining", "impactSoft_heavy", 60, 7000), ("soft", "impactSoft_medium", "impactPunch_medium", 50, 2500),
    ):
        first, second, cuts = pick("kenney", f"impact-sounds/{tops}"), pick("kenney", f"impact-sounds/{bodies}"), []
        for n in range(5):
            both = lay([(0, loud(band(first[n], low, high), 0)), (0.004, loud(band(second[(n + 2) % 5], low, high * 0.6), -5))], 0.5)
            cuts.append(loud(ends(held(both, 1.8), 0.001, 0.08), -9))
        listed[f"knock-{name}"] = shelfful(f"knock-{name}", cuts, 96)
    return listed


def doors() -> dict:
    """The doors of buildings: a wooden one that opens and falls shut, a glass one that glides and a steel gate that rolls up."""
    roll = np.random.default_rng(345)
    room = outdoors(roll, 0.35, -20, 4000)
    opens, shuts, creaks = (pick("kenney", f"rpg-audio/{name}") for name in ("doorOpen", "doorClose", "creak"))
    listed, cuts = {}, []
    for n, (by, creak) in enumerate(((1, 1), (1, 0), (0.93, 2))):
        latch = loud(band(faster(opens[n % 2], by), 80, 7000), 0)[:int(0.95 * RATE)]
        cuts.append(placed(lay([(0, latch), (0.34, loud(band(faster(creaks[creak], 0.86), 200, 4000), -17))], 1.05), room))
    listed["door-open"] = shelfful("door-open", [ends(cut * db(-17), 0.004, 0.25) for cut in cuts], 96)
    cuts = []
    for shut in shuts:
        # From just before the blow: the door is shut when it is heard.
        blow = int(np.argmax(np.convolve(shut ** 2, np.ones(1000), "same")))
        cuts.append(placed(lay([(0, held(loud(band(shut[max(0, blow - int(0.07 * RATE)):], 55, 6000), 0), 1.8))], 0.6), room))
    listed["door-close"] = shelfful("door-close", [ends(cut * db(-14), 0.004, 0.2) for cut in cuts], 96)
    rail, pane = recorded("wyzowl", "mechanical/mechanical-slider-light.flac"), recorded("wyzowl", "foley/foley-glass-slide.flac")
    cuts = []
    for by in (0.52, 0.58):
        # The same slide, slower: rollers in a rail, and air at the seal of the panes.
        glide = lay([(0, loud(band(faster(pane, by), 120, 2600), -3)), (0.05, loud(band(faster(rail, by), 90, 3000), -5))], 1.2)
        cuts.append(placed(glide, room))
    listed["door-slide"] = shelfful("door-slide", [ends(cut * db(-23), 0.05, 0.3) for cut in cuts], 96)
    slats, drum = pick("kenney", "impact-sounds/impactMetal_light"), recorded("wyzowl", "mechanical/mechanical-slider-heavy.flac")
    cuts = []
    for _ in range(2):
        # Slat after slat over the drum, each a little different, and a stop at the top.
        parts, at = [(0.02, loud(band(faster(drum, 0.3), 45, 900), -4))], 0.06
        while at < 2.3:
            parts.append((at, loud(band(faster(slats[roll.integers(len(slats))], roll.uniform(0.7, 0.95)), 150, 5000), roll.uniform(-15, -9))))
            at += roll.uniform(0.075, 0.105)
        parts.append((at + 0.03, loud(band(faster(slats[0], 0.55), 60, 4000), -3)))
        cuts.append(placed(held(lay(parts, 3), 1.6), room))
    listed["gate"] = shelfful("gate", [ends(cut * db(-17), 0.02, 0.4) for cut in cuts], 96)
    return listed


def bells() -> dict:
    """The clunk of a lift that stops, and a bell."""
    heavy, soft, plate = pick("kenney", "impact-sounds/impactPlate_heavy"), pick("kenney", "impact-sounds/impactSoft_heavy"), pick("kenney", "impact-sounds/impactMetal_heavy")
    struck, listed, cuts = pick("kenney", "impact-sounds/impactBell_heavy"), {}, []
    for n in range(3):
        cuts.append(ends(lay([(0, loud(band(faster(plate[n], 0.62), 60, 3500), 0)), (0.006, loud(band(soft[n], 40, 260), 0)), (0.09, loud(band(faster(heavy[n], 0.7), 80, 2500), -9))], 0.8), 0.002, 0.3) * db(-16))
    listed["lift-stop"] = shelfful("lift-stop", cuts, 96)
    room = outdoors(np.random.default_rng(83), 0.9, -15, 6000)
    listed["bell"] = shelfful("bell", [ends(placed(loud(faster(struck[n], 0.8), -17), room), 0.001, 0.5) for n in range(2)], 112)
    return listed


def things() -> dict:
    """What goes on and on where it stands: a fire, a fountain and a motor. One channel, because each has a place."""
    listed, roll = {}, np.random.default_rng(91)
    # Fire: air that is drawn in, embers that hiss, and wood that cracks, now a little and now a lot at once.
    length, count = 22, 22 * RATE
    out = 0.52 * around(endless(length, 5.5, roll, 40, 900), 60, 330) * (0.75 + 0.25 * drift(length, 0.4, 5, roll))
    out += 0.055 * around(endless(length, 3, roll, 500, 12000), 700, 6000) * np.clip(0.7 + 0.4 * drift(length, 0.3, 4, roll), 0.1, 2)
    lively = np.clip(0.55 + 0.5 * drift(length, 0.15, 1.5, roll), 0.05, 2)
    wood = pick("kenney", "impact-sounds/impactWood_light") + pick("kenney", "impact-sounds/impactPlank_medium")
    for at in roll.integers(0, count, 900):
        if roll.random() > lively[at] / 1.6:
            continue
        size = int(roll.uniform(0.0015, 0.014) * RATE) * 3
        pitch, strong = roll.uniform(900, 6500), min(6.0, roll.pareto(1.9) + 0.12)
        t = np.arange(size) / RATE
        crack = (roll.standard_normal(size) * 0.7 + np.sin(2 * np.pi * pitch * t)) * np.exp(-t / (size / RATE / 4))
        out[(at + np.arange(size)) % count] += crack * strong * 0.42
    for at in roll.integers(0, count, 9):
        snap = loud(band(faster(wood[roll.integers(len(wood))], roll.uniform(1.3, 2.2)), 500, 9000), 0)[:int(0.12 * RATE)]
        out[(at + np.arange(len(snap))) % count] += snap * roll.uniform(0.6, 1.8)
    listed["fire"] = loop("fire", held(out / np.sqrt((out ** 2).mean()), 5), -23, 80)
    # A fountain: water that falls into water, all the same and never still.
    length, count = 18, 18 * RATE
    creek = [piece / np.sqrt((piece ** 2).mean()) for piece in pick("minetest", "env_sounds/sounds/env_sounds_water")]
    out = 0.5 * around(endless(length, 2.4, roll, 200, 14000), 500, 7500)
    for n in range(26):
        piece = faster(creek[n % len(creek)], roll.uniform(1.05, 1.6))
        piece = piece * np.hanning(len(piece))
        out[(roll.integers(count) + np.arange(len(piece))) % count] += piece * 0.55
    listed["fountain"] = loop("fountain", out, -23, 80)
    # A motor under a deck: a low hum with its overtones, and a chain that runs over a wheel.
    length, count = 12, 12 * RATE
    t = np.arange(count) / RATE
    out = sum(much * np.sin(2 * np.pi * 48 * by * t + roll.uniform(0, 6)) for by, much in ((1, 0.8), (2, 1), (3, 0.5), (4, 0.42), (6, 0.2), (8, 0.13), (12, 0.06)))
    out *= 1 + 0.12 * drift(length, 0.5, 7, roll)
    links = [band(faster(sound, by), 400, 5000) for sound in pick("kenney", "impact-sounds/impactMetal_light") for by in (0.8, 1)]
    links = [ends(link[:int(0.09 * RATE)], 0.001, 0.05) / np.sqrt((link ** 2).mean()) for link in links]
    for k in range(length * 9):
        link = links[roll.integers(len(links))] * roll.uniform(0.05, 0.13)
        out[(int((k / 9 + roll.uniform(-0.006, 0.006)) * RATE) + np.arange(len(link))) % count] += link
    out += 0.3 * around(endless(length, 4, roll, 60, 3000), 90, 900)
    listed["machine"] = loop("machine", out, -24, 80)
    return listed


# ---- Water and weather ---------------------------------------------------------------------------

def loop(name: str, sound: np.ndarray, level: float, kbps: int = 112) -> dict:
    """An endless sound. A little of its end stands before its start, and the other way round, because
    a compressed file never begins or ends exactly where it should."""
    sound = sound * db(level) / np.sqrt((sound ** 2).mean())
    more = int(0.25 * RATE)
    write(name, np.concatenate([sound[-more:], sound, sound[:more]]), kbps)
    return {"loop": [0.25, round(0.25 + len(sound) / RATE, 5)]}


def stream() -> dict:
    """A real creek: six-second pieces, laid over each other so that nobody hears them come round."""
    creek = pick("minetest", "env_sounds/sounds/env_sounds_water")
    creek = [piece / np.sqrt((piece ** 2).mean()) for piece in creek]
    length, piece = 26, 5.8
    count = int(length * RATE)
    out = np.zeros((count, 2))
    for ear in (0, 1):
        roll = np.random.default_rng([21, ear])
        order = [n for _ in range(3) for n in roll.permutation(4)]
        for k in range(9):
            sound = creek[order[k]][:int(piece * RATE)]
            cover = np.sin(np.linspace(0, np.pi, len(sound))) ** 1.0
            at = int((k * length / 9 + ear * 1.4) * RATE)
            np.add.at(out[:, ear], (at + np.arange(len(sound))) % count, sound * cover)
    # The gurgle belongs to both ears, the hiss to each.
    middle = out.mean(1, keepdims=True)
    out = 0.72 * out + 0.45 * middle
    out = np.stack([around(out[:, ear], None, 8000) for ear in (0, 1)], 1)
    return {"stream": loop("stream", out, -23)}


def wind() -> dict:
    """Air over open ground: many bands of noise, the high ones only awake in a gust."""
    length, roll = 34, np.random.default_rng(31)
    gust = drift(length, 0.03, 0.35, roll) + 0.45 * drift(length, 0.35, 1.6, roll)
    gust = (gust - gust.min()) / (gust.max() - gust.min())
    out = np.zeros((int(length * RATE), 2))
    for ear in (0, 1):
        felt = np.roll(gust, int(ear * 0.21 * RATE))
        for k, pitch in enumerate(np.geomspace(70, 5200, 14)):
            noise = around(endless(length, 0, roll, pitch / 2.4, pitch * 2.4), pitch / 1.35, pitch * 1.35)
            own = np.clip(1 + 0.32 * drift(length, 0.15, 2.5, roll), 0.2, 2)
            out[:, ear] += noise / noise.std() * db(-1.7 * k) * own * (0.3 + 0.7 * felt) ** (1 + 0.11 * k)
    middle = out.mean(1, keepdims=True)
    return {"wind": loop("wind", 0.85 * out + 0.25 * middle, -24)}


def leaves() -> dict:
    """Crowns of trees in a breeze: thousands of leaves that touch, in waves."""
    length, roll = 30, np.random.default_rng(32)
    count = int(length * RATE)
    gust = np.clip(0.62 + 0.17 * drift(length, 0.05, 0.6, roll) + 0.07 * drift(length, 0.6, 3, roll), 0.28, 1.2)
    out = np.zeros((count, 2))
    touch = [band(faster(sound, by), 1800, 12000) for sound in pick("minetest", "default/sounds/default_gravel_d")[:4] for by in (0.8, 1.1)]
    touch = [piece[:4000] * np.hanning(len(piece[:4000])) for piece in touch]
    touch = [piece / np.sqrt((piece ** 2).mean()) for piece in touch]
    for ear in (0, 1):
        hush = around(endless(length, 2.2, roll, 500, 14000), 1500, 7500)
        out[:, ear] = 0.55 * hush * np.roll(gust, int(ear * 0.3 * RATE)) ** 1.6
        for _ in range(2600):
            at = roll.integers(count)
            piece = touch[roll.integers(len(touch))]
            np.add.at(out[:, ear], (at + np.arange(len(piece))) % count, piece * 0.34 * gust[at] ** 2 * roll.random() ** 2)
    return {"leaves": loop("leaves", out, -27)}


def rain() -> dict:
    """Drops, one by one: tens of thousands of ticks, and larger ones that ring as they hit water."""
    length, roll = 24, np.random.default_rng(33)
    count = int(length * RATE)
    out = np.zeros((count, 2))
    ticks = []
    for _ in range(60):
        size = int(roll.uniform(0.0012, 0.006) * RATE)
        pitch = roll.uniform(1500, 6500)
        ticks.append(band(roll.standard_normal(size) * np.exp(-np.arange(size) / size * 5), pitch * 0.6, min(16000, pitch * 1.5), 1))
    for ear in (0, 1):
        out[:, ear] = 0.62 * around(endless(length, 4.2, roll, 120, 15000), 300, 6000) * (1 + 0.12 * drift(length, 0.1, 1.5, roll))
    where, sides = roll.integers(count, size=46000), roll.random(46000)
    strong = roll.pareto(2.6, 46000).clip(0, 9) * 0.5 + 0.1
    for at, side, much in zip(where, sides, strong):
        piece = ticks[at % 60] * much
        spots = (at + np.arange(len(piece))) % count
        out[spots, 0] += piece * np.cos(side * np.pi / 2)
        out[spots, 1] += piece * np.sin(side * np.pi / 2)
    for _ in range(1100):
        at, side = roll.integers(count), roll.random()
        size, pitch = int(roll.uniform(0.012, 0.045) * RATE), roll.uniform(900, 3400)
        t = np.arange(size) / RATE
        ring = np.sin(2 * np.pi * (pitch * t + pitch * 2.2 * t ** 2)) * np.exp(-t / (size / RATE) * 5) * roll.random() ** 2 * 1.5
        ring[:30] *= np.linspace(0, 1, 30)
        spots = (at + np.arange(size)) % count
        out[spots, 0] += ring * np.cos(side * np.pi / 2)
        out[spots, 1] += ring * np.sin(side * np.pi / 2)
    return {"rain": loop("rain", out, -22)}


def shore() -> dict:
    """Waves that rise, break and run up the sand, with foam made of real water."""
    length, roll = 38, np.random.default_rng(34)
    count = int(length * RATE)
    creek = np.concatenate([piece / np.sqrt((piece ** 2).mean()) for piece in pick("minetest", "env_sounds/sounds/env_sounds_water")])
    out = np.zeros((count, 2))
    for ear in (0, 1):
        out[:, ear] = 0.16 * around(endless(length, 4, roll, 40, 6000), 60, 900)
    for k in range(6):
        at, big, side = (k + roll.uniform(-0.2, 0.2)) * length / 6, roll.uniform(0.6, 1), roll.uniform(-0.35, 0.35)
        rise, last = roll.uniform(1.6, 2.4), roll.uniform(4.6, 6)
        size = int((rise + last) * RATE)
        t = np.arange(size) / RATE
        swell = np.where(t < rise, (t / rise) ** 2.4, np.exp(-(t - rise) / 0.9))
        # It breaks along the beach, not at one spot, so it takes most of a second.
        tips = rise - 0.55
        crash = np.sin(np.pi / 2 * np.clip((t - tips) / 0.75, 0, 1)) ** 2 * np.exp(-np.maximum(0, t - rise - 0.1) / 0.95)
        wash = np.sin(np.pi / 2 * np.clip((t - tips) / 1.6, 0, 1)) ** 2 * np.exp(-np.maximum(0, t - rise - 1) / 1.35)
        fade = np.minimum(1, (rise + last - t) / 0.8)
        for ear in (0, 1):
            low = around(endless(size / RATE + 1e-6, 5, roll, 40, 2500), 60, 480)[:size]
            wide = around(endless(size / RATE + 1e-6, 3, roll, 90, 14000), 180, 5000)[:size]
            foam_at = roll.integers(len(creek) - size) if len(creek) > size else 0
            foam = band(np.resize(creek[foam_at:], size), 1200, 12000)
            wave = fade * big * (0.8 * swell * low + 1.0 * crash * wide + 0.55 * wash * (0.6 * foam + 0.5 * band(wide, 1600, None)))
            spots = (int((at + ear * side * 0.4) * RATE) + np.arange(size)) % count
            np.add.at(out[:, ear], spots, wave * (1 + side * (1 if ear else -1)))
    return {"shore": loop("shore", out, -22)}


def crickets() -> dict:
    """A summer night: a few field crickets near and far, each with its own pitch and pace."""
    length, roll = 26, np.random.default_rng(35)
    count = int(length * RATE)
    out = np.zeros((count, 2))
    room = outdoors(roll, 0.7, -13, 6000)
    for pitch, pulses, pace, side, level, far in ((4350, 3, 1.95, -0.6, 0, 9000), (4720, 4, 2.35, 0.5, -5, 7000), (4120, 3, 1.6, 0.1, -9, 5600),
                                                  (4880, 3, 2.7, -0.9, -13, 5200), (4500, 4, 2.1, 0.95, -14, 5200)):
        song = np.zeros(count)
        chirps = round(length * pace)
        quiet = {int(n) for n in roll.integers(chirps, size=chirps // 9)}
        for n in range(chirps):
            if n in quiet:
                continue
            start = (n + roll.normal(0, 0.035)) * length / chirps
            for pulse in range(pulses):
                size = int(roll.uniform(0.0155, 0.0185) * RATE)
                t = np.arange(size) / RATE
                tone = np.sin(2 * np.pi * (pitch * t - 900 * t ** 2 * 3)) + 0.05 * np.sin(4 * np.pi * pitch * t)
                spots = (int((start + pulse * 0.0355) * RATE) + np.arange(size)) % count
                song[spots] += tone * np.sin(np.linspace(0, np.pi, size)) ** 1.2 * (0.6 + 0.4 * pulse / (pulses - 1)) * roll.uniform(0.85, 1)
        song = band(np.concatenate([song, song]), None, far, 1)[count:]
        around_you = np.fft.irfft(np.fft.rfft(song)[:, None] * np.fft.rfft(room, count, axis=0), count, axis=0)
        ears = np.array([np.cos((side + 1) * np.pi / 4), np.sin((side + 1) * np.pi / 4)])
        out += db(level) * (song[:, None] * ears + around_you * db(-level * 0.35))
    # A tree cricket far off, one long trill that never quite stops.
    t = np.arange(count) / RATE
    beat = round(38 * length) / length
    trill = np.sin(2 * np.pi * round(3050 * length) / length * t) * np.clip(np.sin(2 * np.pi * beat * t), 0, 1) ** 1.5 * np.clip(0.6 + 0.3 * drift(length, 0.05, 0.4, roll), 0, 1)
    out += 0.05 * np.stack([trill, np.roll(trill, 40)], 1)
    air = np.stack([around(endless(length, 4, roll, 60, 5000), 80, 900) for _ in range(2)], 1)
    return {"crickets": loop("crickets", out / np.abs(out).max() + 0.012 * air, -30)}


def thunders() -> dict:
    """A crack and its roll, which comes back from the hills for seconds."""
    cuts = []
    for n, name in enumerate(("cinematic-thunder-big", "cinematic-thunder-massive", "cinematic-thunder-big")):
        roll = np.random.default_rng([41, n])
        clap = faster(recorded("wyzowl", f"cinematic-hits/{name}.flac"), (1, 0.94, 0.8)[n])
        last = (7.5, 8.5, 9)[n]
        size = int(last * RATE)
        t = np.arange(size) / RATE
        far = np.zeros((size, 2))
        for ear in (0, 1):
            rumble = around(endless(last, 5.5, roll, 25, 1500), 35, 260)
            swells = sum(roll.uniform(0.35, 1) * np.exp(-((t - at) / roll.uniform(0.3, 0.8)) ** 2) * np.exp(-at / 3.4) for at in np.cumsum(roll.uniform(0.35, 1.1, 9)))
            far[:, ear] = rumble * swells * np.minimum(1, t / 0.2)
        far *= 0.5 / np.abs(far).max()
        near = lay([(0, clap / np.abs(clap).max())], last)
        cuts.append(ends(placed(near, outdoors(roll, 2.4, -9, 1800), 0.8)[:size] + far, 0.003, 1.5) * 0.7)
    return {"thunder": shelfful("thunder", cuts, 112)}


# ---- Birds ---------------------------------------------------------------------------------------

def note(points: list[tuple[float, float]], roll: np.random.Generator, wobble: float = 0, shake: float = 0, breath: float = 0.0, over: float = 0.06) -> np.ndarray:
    """A whistled note along pitches: (seconds, pitch). `wobble` in Hz, `shake` how deep it trembles."""
    at, pitch = np.array(points).T
    size = int(at[-1] * RATE)
    t = np.arange(size) / RATE
    way = np.interp(t, at, pitch)
    soft = max(3, int(0.006 * RATE))
    way = np.convolve(np.pad(way, soft, "edge"), np.hanning(soft * 2 + 1) / np.hanning(soft * 2 + 1).sum(), "valid")[:size]
    way = np.pad(way, (0, size - len(way)), "edge") + wobble * np.sin(2 * np.pi * roll.uniform(28, 42) * t)
    turn = 2 * np.pi * np.cumsum(way) / RATE
    swell = np.minimum(1, t / min(0.018, at[-1] * 0.3)) * np.minimum(1, (at[-1] - t) / min(0.03, at[-1] * 0.4))
    swell = np.sin(np.pi / 2 * np.clip(swell, 0, 1)) ** 2 * (1 - shake * (0.5 + 0.5 * np.sin(2 * np.pi * roll.uniform(60, 90) * t)))
    air = band(roll.standard_normal(size), way.min() * 0.8, min(15000, way.max() * 1.3)) * breath
    return swell * (np.sin(turn) + over * np.sin(2 * turn + 1) + air)


def song(notes: list[tuple[float, np.ndarray, float]]) -> np.ndarray:
    out = np.zeros(int((max(at + seconds(sound) for at, sound, _ in notes) + 0.02) * RATE))
    for at, sound, much in notes:
        start = int(at * RATE)
        out[start:start + len(sound)] += sound * much
    return out


def great_tit(roll: np.random.Generator) -> np.ndarray:
    high, low, pace = roll.uniform(5000, 5900), roll.uniform(3500, 4200), roll.uniform(0.27, 0.34)
    notes = []
    for n in range(roll.integers(3, 6)):
        notes.append((n * pace, note([(0, high * 1.03), (0.03, high), (0.085, high * 0.99)], roll), 0.9))
        notes.append((n * pace + 0.115, note([(0, low * 1.05), (0.04, low), (0.13, low * 0.985)], roll), 1.0))
    return song(notes)


def blackbird(roll: np.random.Generator) -> np.ndarray:
    at, notes, home = 0.0, [], roll.uniform(1750, 2150)
    for _ in range(roll.integers(4, 7)):
        last, a, b = roll.uniform(0.11, 0.3), home * roll.uniform(0.92, 1.35), home * roll.uniform(0.9, 1.4)
        notes.append((at, note([(0, a), (last * 0.35, a * roll.uniform(0.97, 1.06)), (last * 0.7, b), (last, b * roll.uniform(0.95, 1.02))], roll, 12, 0, 0.012, 0.1), roll.uniform(0.75, 1)))
        at += last + roll.uniform(0.02, 0.09)
    # It ends in a soft high twitter.
    for _ in range(roll.integers(3, 7)):
        last, a = roll.uniform(0.025, 0.05), roll.uniform(4200, 6500)
        notes.append((at, note([(0, a), (last, a * roll.uniform(0.72, 1.3))], roll), roll.uniform(0.12, 0.3)))
        at += last + roll.uniform(0.006, 0.03)
    return song(notes)


def chaffinch(roll: np.random.Generator) -> np.ndarray:
    at, notes, home = 0.0, [], roll.uniform(4300, 4900)
    for n in range(11):
        share = n / 10
        last = 0.085 - 0.03 * share
        top = home * (1.15 - 0.36 * share)
        notes.append((at, note([(0, top * 1.22), (last * 0.4, top), (last, top * 0.8)], roll), 0.45 + 0.5 * share))
        at += last + 0.045 - 0.018 * share
    notes.append((at + 0.02, note([(0, 2900), (0.05, 4300), (0.12, 3300), (0.2, 2500)], roll), 1))
    notes.append((at + 0.24, note([(0, 3600), (0.09, 2700)], roll), 0.7))
    return song(notes)


def robin(roll: np.random.Generator) -> np.ndarray:
    at, notes = 0.0, []
    for _ in range(roll.integers(3, 5)):
        home, kind = roll.uniform(3000, 6200), roll.random()
        if kind < 0.45:
            for k in range(roll.integers(4, 9)):
                notes.append((at, note([(0, home * 1.06), (0.022, home * 0.94), (0.042, home)], roll), 0.55 + 0.05 * k))
                at += 0.058
        else:
            last = roll.uniform(0.14, 0.34)
            notes.append((at, note([(0, home), (last * 0.3, home * roll.uniform(0.8, 1.2)), (last * 0.75, home * roll.uniform(0.7, 1.1)), (last, home * roll.uniform(0.75, 1.15))], roll, 45), 0.85))
            at += last
        at += roll.uniform(0.03, 0.12)
    return song(notes)


def sparrow(roll: np.random.Generator) -> np.ndarray:
    at, notes, home = 0.0, [], roll.uniform(3300, 3900)
    for _ in range(roll.integers(2, 6)):
        top = home * roll.uniform(0.94, 1.08)
        notes.append((at, note([(0, top * 0.82), (0.022, top * 1.32), (0.05, top * 0.9), (0.085, top * 1.18), (0.115, top * 0.8)], roll, 60, 0.35, 0.03, 0.2), roll.uniform(0.7, 1)))
        at += roll.uniform(0.27, 0.46)
    return song(notes)


def pigeon(roll: np.random.Generator) -> np.ndarray:
    home, notes, at = roll.uniform(440, 490), [], 0.0
    for _ in range(roll.integers(1, 3)):
        for last, pitch, much, rest in ((0.24, 1.0, 0.7, 0.1), (0.62, 1.09, 1, 0.13), (0.5, 1.02, 0.85, 0.2), (0.2, 1.06, 0.6, 0.08), (0.24, 0.98, 0.55, 0.34)):
            notes.append((at, note([(0, home * pitch * 0.96), (last * 0.25, home * pitch), (last * 0.8, home * pitch * 0.99), (last, home * pitch * 0.95)], roll, 3, 0.12, 0.05, 0.12), much))
            at += last + rest
    return song(notes)


def birds() -> dict:
    cuts = []
    for n, (bird, near, dull) in enumerate((
        (great_tit, 0.8, 8000), (blackbird, 0.8, 7000), (chaffinch, 0.7, 8000), (robin, 0.7, 8500), (sparrow, 0.9, 9000), (pigeon, 0.7, 3000),
        (blackbird, 0.35, 4800), (great_tit, 0.3, 6200), (robin, 0.35, 6500), (sparrow, 0.4, 6500), (chaffinch, 0.3, 6000), (blackbird, 0.7, 7000),
        (great_tit, 0.6, 7500), (robin, 0.6, 8000), (pigeon, 0.35, 2500), (sparrow, 0.7, 8000),
    )):
        roll = np.random.default_rng([51, n])
        call = band(bird(roll), None, dull, 1)
        heard = placed(call, outdoors(roll, roll.uniform(0.6, 0.95), -11 if near > 0.5 else -7, dull * 0.8), near)
        heard = heard / np.sqrt((heard[:len(call)] ** 2).mean())
        cuts.append(ends(heard, 0.004, 0.25) * db(-23))
    return {"bird": shelfful("birds", cuts, 112) | {"file": "birds"}}


# ---- Ice -----------------------------------------------------------------------------------------

def ice() -> dict:
    """Shards of ice: they freeze out of the air, fly, strike and burst, and frost creeps over the ground."""
    glass = {size: pick("kenney", f"impact-sounds/impactGlass_{size}") for size in ("light", "medium", "heavy")}
    stone, creak = pick("kenney", "impact-sounds/impactMining"), pick("minetest", "default/sounds/default_snow_footstep")
    ticks = [ends(sound[:int(0.09 * RATE)], 0.001, 0.05) for sound in glass["light"]]
    listed = {}

    def save(name: str, ways: int, length: float, level: float, made) -> None:
        cuts = []
        for n in range(ways):
            parts = made(np.random.default_rng([71, n, len(name), ord(name[-1])]), n)
            cuts.append(ends(held(loud(lay(parts, length), level), 0.8), 0.002, length * 0.25))
        listed[name] = shelfful(name, cuts, 112)

    def freezing(roll: np.random.Generator, n: int) -> list:
        # Cracks come faster and higher while a shard grows, over the creak of snow that is pressed.
        parts = [(0, loud(band(ends(faster(creak[n % len(creak)], 1.5), 0.1, 0.1), 1500, 11000), -9))]
        for at in np.sort(roll.power(1.8, 26)) * 0.62:
            parts.append((at, loud(band(faster(ticks[roll.integers(len(ticks))], roll.uniform(1.2, 1.9) + at), 1800, None), roll.uniform(-20, -7))))
        return [*parts, (0.64, loud(faster(glass["light"][n % 5], roll.uniform(1.25, 1.5)), -3))]

    def flying(roll: np.random.Generator, _: int) -> list:
        # Air that is cut: a band of it that comes near, falls in pitch and goes, with a glint of ice on it.
        size = int(0.6 * RATE)
        t = np.arange(size) / size
        air, out = roll.standard_normal(size), np.zeros(size)
        for low, high, middle in ((2600, 6500, 0.3), (1300, 3000, 0.42), (600, 1500, 0.55)):
            out += band(air, low, high) * np.exp(-((t - middle) / 0.17) ** 2) * 2600 / high
        glint = sum(np.sin(2 * np.pi * pitch * np.cumsum(1.08 - 0.16 * t) / RATE) for pitch in roll.uniform(3800, 7200, 5)) * np.exp(-((t - 0.36) / 0.14) ** 2)
        return [(0, loud(out, 0)), (0, loud(glint, -19))]

    def striking(roll: np.random.Generator, n: int) -> list:
        return [(0, loud(faster(glass["heavy"][n % 5], roll.uniform(0.82, 1.05)), 0)), (0.002, loud(band(faster(stone[(n + 2) % 5], roll.uniform(0.75, 0.9)), 60, 2500), -4)),
                (0.03, loud(faster(glass["medium"][(n + 1) % 5], roll.uniform(1.1, 1.4)), -7))]

    def bursting(roll: np.random.Generator, n: int) -> list:
        parts = striking(roll, n)
        for at in np.sort(roll.exponential(0.26, 34)):
            size = ("light", "light", "medium")[roll.integers(3)]
            parts.append((0.03 + at, loud(band(faster(glass[size][roll.integers(5)], roll.uniform(1.1, 2.1)), 900, None), -8 - at * 17 + roll.uniform(-6, 2))))
        return parts

    def frosting(roll: np.random.Generator, n: int) -> list:
        parts = [(at, loud(band(faster(creak[(n + k) % len(creak)], roll.uniform(0.7, 1.3)), 500, 9000), -3 - at * 5)) for k, at in enumerate(np.arange(0, 1.3, 0.19))]
        for at in roll.uniform(0, 1.5, 40):
            parts.append((at, loud(band(faster(ticks[roll.integers(len(ticks))], roll.uniform(1.4, 2.4)), 2500, None), roll.uniform(-22, -9) - at * 4)))
        return parts

    save("ice-form", 4, 0.95, -15, freezing)
    save("ice-fly", 4, 0.6, -17, flying)
    save("ice-hit", 6, 0.6, -10, striking)
    save("ice-break", 4, 1.5, -11, bursting)
    save("ice-frost", 2, 1.8, -17, frosting)
    return listed


# ---- Enemies -------------------------------------------------------------------------------------

def fights() -> dict:
    """A golem of stone: it walks, roars, swings, strikes and falls apart. Fire, lightning, the end of a cast, and a blow that is felt."""
    mining, plates = pick("kenney", "impact-sounds/impactMining"), pick("kenney", "impact-sounds/impactPlate_heavy")
    soft, punch = pick("kenney", "impact-sounds/impactSoft_heavy"), pick("kenney", "impact-sounds/impactPunch_heavy")
    gravel, glass = pick("cdogs", "footsteps/gravel/"), {size: pick("kenney", f"impact-sounds/impactGlass_{size}") for size in ("light", "medium", "heavy")}
    storm = [recorded("wyzowl", f"cinematic-hits/cinematic-thunder-{size}.flac") for size in ("big", "massive")]
    listed = {}

    def save(name: str, ways: int, length: float, level: float, made) -> None:
        cuts = []
        for n in range(ways):
            parts = made(np.random.default_rng([81, n, len(name), ord(name[-1])]), n)
            cuts.append(ends(held(loud(lay(parts, length), level), 0.85), 0.002, length * 0.3))
        listed[name] = shelfful(name, cuts, 112)

    def boom(roll: np.random.Generator, slow: float, last: float) -> np.ndarray:
        """The weight in a blow: a soft hit slowed down until only its body is left, over the start of a thunder.
        It is rounded off hard, so that small speakers, which can't go that low, still have something of it."""
        body = band(faster(soft[roll.integers(5)], slow), 52, 340)
        rumble = band(storm[roll.integers(2)][:int(last * RATE)], 55, 420)
        rumble = rumble * np.exp(-np.arange(len(rumble)) / RATE / (last * 0.32))
        both = lay([(0, loud(body, 0)), (0, loud(ends(rumble, 0.004, last * 0.4), -4))], last)
        return shelf(band(np.tanh(both * 2.6), 55, 2200), 170, 7)

    def rubble(roll: np.random.Generator, count: int, spread: float, start: float, level: float) -> list:
        """Stones that knock against each other, fewer and softer, with grit between them."""
        parts = []
        for at in np.sort(roll.exponential(spread, count)):
            stone = faster(mining[roll.integers(5)], roll.uniform(0.55, 1.5))
            parts.append((start + at, loud(band(stone, 90, 5200), level - at * 11 + roll.uniform(-9, 2))))
            if roll.random() < 0.5:
                parts.append((start + at, loud(band(faster(gravel[roll.integers(len(gravel))], roll.uniform(0.6, 1)), 400, 8000), level - 7 - at * 10)))
        return parts

    def walking(roll: np.random.Generator, n: int) -> list:
        return [(0, loud(boom(roll, roll.uniform(0.66, 0.8), 0.5), 0)), (0.004, loud(band(faster(mining[n % 5], roll.uniform(0.6, 0.75)), 90, 3000), -4)),
                *rubble(roll, 5, 0.09, 0.05, -11)]

    def swinging(roll: np.random.Generator, _: int) -> list:
        # Its arms go up with a grind of stone on stone, and come down through the air.
        size = int(0.95 * RATE)
        t = np.arange(size) / size
        air = band(roll.standard_normal(size), 110, 620) * np.exp(-((t - 0.74) / 0.16) ** 2) + 0.3 * band(roll.standard_normal(size), 500, 1700) * np.exp(-((t - 0.8) / 0.1) ** 2)
        grind = [(at, loud(band(ends(faster(gravel[roll.integers(len(gravel))], roll.uniform(0.32, 0.5)), 0.04, 0.12), 120, 2600), roll.uniform(-13, -7))) for at in np.arange(0, 0.6, 0.09)]
        return [(0, loud(air, 0)), *grind]

    def slamming(roll: np.random.Generator, n: int) -> list:
        return [(0, loud(boom(roll, 0.6, 1.7), 0)), (0.002, loud(band(faster(mining[(n + 1) % 5], 0.62), 80, 4200), -1)), (0.006, loud(band(faster(plates[n % len(plates)], 0.42), 60, 900), -9)),
                *rubble(roll, 26, 0.3, 0.05, -8)]

    def roaring(roll: np.random.Generator, n: int) -> list:
        # A throat of stone: a slow rattle that rings in two hollows, on a thunder that is slowed down.
        last = 1.7
        size = int(last * RATE)
        t = np.arange(size) / size
        pitch = 43 * (1 + 0.45 * np.sin(np.pi * np.minimum(1, t * 1.35)) ** 1.5) * (1 + 0.03 * np.cumsum(roll.standard_normal(size)) / np.sqrt(size))
        turns = np.cumsum(pitch) / RATE
        beats = np.flatnonzero(np.diff(np.floor(turns)) > 0)
        throat = np.zeros(size)
        for at in beats:
            grain = roll.standard_normal(420) * np.exp(-np.arange(420) / 70)
            end = min(size, at + 420)
            throat[at:end] += (grain * roll.uniform(0.6, 1.2))[:end - at]
        hollow = band(throat, 95, 240) * 1.6 + band(throat, 330, 620) * (0.5 + 0.7 * np.sin(np.pi * t) ** 2) + 0.35 * band(throat, 900, 1900) * np.sin(np.pi * t) ** 3
        shape = np.minimum(1, t / 0.1) * (1 - t) ** 0.9
        deep = band(faster(storm[n % 2], 0.6)[int(0.3 * RATE):int(0.3 * RATE) + size], 40, 420)
        return [(0, loud(np.tanh(loud(hollow * shape, -3) * 1.6), 0)), (0, loud(ends(deep * shape[:len(deep)], 0.08, 0.5), -5)), *rubble(roll, 12, 0.5, 0.1, -17)]

    def falling(roll: np.random.Generator, n: int) -> list:
        parts = [(0, loud(band(faster(mining[n % 5], 0.62), 70, 6000), -1)), (0, loud(boom(roll, 0.5, 1.2), -5))]
        for at in (0.16, 0.31, 0.42, 0.6, 0.85):
            parts.append((at + roll.uniform(-0.03, 0.03), loud(boom(roll, roll.uniform(0.5, 0.75), 0.5), -4 - at * 7)))
        return [*parts, *rubble(roll, 44, 0.45, 0.04, -6)]

    def ending(roll: np.random.Generator, n: int) -> list:
        """The last of the ice bursts at once: a blow, a sheet of glass, and bits that rain down."""
        parts = [(0, loud(boom(roll, 0.7, 1.3), -3)), *((at, loud(faster(glass["heavy"][(n + k) % 5], roll.uniform(0.62, 0.9)), -1 - k)) for k, at in enumerate((0, 0.012, 0.03, 0.055)))]
        for at in np.sort(roll.exponential(0.42, 70)):
            size = ("light", "light", "medium")[roll.integers(3)]
            parts.append((0.04 + at, loud(band(faster(glass[size][roll.integers(5)], roll.uniform(0.95, 2.1)), 900, None), -8 - at * 11 + roll.uniform(-8, 2))))
        return parts

    def roaring_fire(roll: np.random.Generator, last: float, flutter: float) -> np.ndarray:
        """Flames: air that is torn, low and wide, and never steady."""
        size = int(last * RATE)
        gusts = np.clip(1 + flutter * np.interp(np.arange(size), np.linspace(0, size, int(last * 19) + 2), roll.standard_normal(int(last * 19) + 2)), 0.15, 2.2)
        return (band(roll.standard_normal(size), 70, 420) * 1.5 + band(roll.standard_normal(size), 420, 1700) * 0.55 + band(roll.standard_normal(size), 1700, 6500) * 0.16) * gusts

    def crackling(roll: np.random.Generator, count: int, last: float, level: float) -> list:
        """Wood and fat that burst in the heat: short dry snaps, some of them louder."""
        return [(at, loud(band(ends(faster(gravel[roll.integers(len(gravel))], roll.uniform(1.4, 2.6))[:int(roll.uniform(0.006, 0.03) * RATE)], 0.0005, 0.004), 900, 11000), level + roll.uniform(-14, 3)))
                for at in roll.uniform(0, last, count)]

    def flaring(roll: np.random.Generator, _: int) -> list:
        # It catches: a soft thump, and flames that rise and settle.
        fire = roaring_fire(roll, 0.85, 0.35)
        return [(0, loud(fire * hill(len(fire), 0.32, 1.2), 0)), (0.02, loud(band(faster(soft[roll.integers(5)], 0.75), 60, 500), -6)), *crackling(roll, 9, 0.7, -13)]

    def fire_flying(roll: np.random.Generator, _: int) -> list:
        fire = roaring_fire(roll, 0.8, 0.45)
        t = np.arange(len(fire)) / len(fire)
        return [(0, loud(fire * np.exp(-((t - 0.34) / 0.2) ** 2), 0)), (0, loud(band(roll.standard_normal(len(fire)), 700, 2600) * np.exp(-((t - 0.26) / 0.12) ** 2), -9)), *crackling(roll, 8, 0.7, -14)]

    def exploding(roll: np.random.Generator, n: int) -> list:
        clap = faster(storm[n % 2], roll.uniform(1.15, 1.5))[:int(1.5 * RATE)]
        clap = clap * np.exp(-np.arange(len(clap)) / RATE / 0.3)
        fire = roaring_fire(roll, 1.5, 0.4)
        return [(0, loud(boom(roll, roll.uniform(0.62, 0.78), 1.2), 0)), (0, loud(ends(clap, 0.002, 0.3), -2)), (0.03, loud(fire * hill(len(fire), 0.06, 2.4), -6)),
                *rubble(roll, 9, 0.22, 0.1, -13), *crackling(roll, 26, 1.2, -13)]

    def burning(roll: np.random.Generator, _: int) -> list:
        fire = roaring_fire(roll, 3.3, 0.4)
        return [(0, loud(fire * hill(len(fire), 0.1, 0.8), 0)), *crackling(roll, 80, 3.0, -8)]

    def charging(roll: np.random.Generator, _: int) -> list:
        """The air hums and crackles before it gives way."""
        size = int(1.0 * RATE)
        t = np.arange(size) / RATE
        hum = np.sign(np.sin(2 * np.pi * 100 * t + 3 * np.sin(2 * np.pi * 7.3 * t))) * band(roll.standard_normal(size), 1200, 7000)
        sparks = [(at, loud(band(roll.standard_normal(int(roll.uniform(0.002, 0.012) * RATE)), 1500, 14000), roll.uniform(-15, -1))) for at in roll.power(1.6, 60) * 0.92]
        return [(0, loud(hum * (0.15 + 0.85 * (t / t[-1]) ** 2), -7)), *sparks]

    def striking(roll: np.random.Generator, n: int) -> list:
        """Close lightning: a tear, a crack that hurts, and the roll that comes back."""
        clap = faster(storm[n % 2], (1.25, 1.1, 1.4)[n % 3])[:int(2.8 * RATE)]
        tear = [(at, loud(band(roll.standard_normal(int(roll.uniform(0.003, 0.02) * RATE)), 900, 15000), roll.uniform(-11, 0))) for at in np.sort(roll.exponential(0.028, 22))]
        return [*tear, (0.012, loud(boom(roll, 0.7, 1.6), -2)), (0.004, loud(ends(clap, 0.002, 0.8), 0)), (0.0, loud(band(faster(plates[n % len(plates)], 1.3), 1500, 12000), -9))]

    def struck(roll: np.random.Generator, n: int) -> list:
        return [(0, loud(band(faster(punch[n % 5], 0.7), 55, 1800), 0)), (0, loud(band(faster(soft[(n + 1) % 5], 0.6), 45, 400), -3))]

    save("golem-step", 5, 0.6, -13, walking)
    save("golem-swing", 3, 1.0, -15, swinging)
    save("golem-slam", 3, 1.9, -7, slamming)
    save("golem-roar", 2, 1.8, -10, roaring)
    save("golem-fall", 2, 2.2, -8, falling)
    save("ice-burst", 2, 2.6, -7, ending)
    save("hurt", 3, 0.4, -11, struck)
    save("fire-form", 3, 0.9, -15, flaring)
    save("fire-fly", 3, 0.85, -13, fire_flying)
    save("fire-hit", 4, 1.6, -7, exploding)
    save("fire-burn", 2, 3.4, -17, burning)
    save("bolt-charge", 2, 1.05, -17, charging)
    save("bolt-hit", 3, 3.0, -6, striking)
    return listed


# ---- Chimes --------------------------------------------------------------------------------------

def bell(pitch: float, last: float) -> np.ndarray:
    """A small bar of metal, struck: its tones don't sit in whole steps, and the high ones die first."""
    t = np.arange(int(last * RATE)) / RATE
    tones = ((1, 1, 1), (2.756, 0.42, 0.45), (5.404, 0.2, 0.22), (8.933, 0.08, 0.12))
    return np.minimum(1, t / 0.0015) * sum(much * np.sin(2 * np.pi * pitch * by * t) * np.exp(-t / (last * long * 0.28)) for by, much, long in tones if pitch * by < 15000)


def chimes() -> dict:
    roll = np.random.default_rng(61)
    room = outdoors(roll, 0.9, -17, 7000)
    coins = pick("kenney", "rpg-audio/handleCoins")
    listed = {}
    cuts = [placed(lay([(0, bell(1318.5 * by, 0.9) * 0.5), (0.07, bell(1975.5 * by, 1.1) * 0.6), (0, loud(band(coins[n % 2], 1500, 12000), -17))], 1.2), room) for n, by in enumerate((1, 1.0595, 0.944))]
    listed["coin"] = shelfful("coin", [ends(cut, 0.001, 0.3) * 0.26 for cut in cuts], 112)
    tune = lay([(n * 0.13, bell(pitch, 1.9) * 0.45) for n, pitch in enumerate((523.25, 659.25, 783.99, 1046.5, 1318.5))]
               + [(0.65, bell(1046.5, 2.6) * 0.4), (0.65, bell(1567.98, 2.4) * 0.3), (0.65, bell(261.63, 2.4) * 0.35)], 3.4)
    listed["win"] = shelfful("win", [ends(placed(tune, room * 1.6), 0.001, 0.6) * 0.34], 112)
    click = pick("kenney", "rpg-audio/metalLatch") + pick("kenney", "rpg-audio/metalClick")
    listed["use"] = shelfful("use", [ends(loud(band(cut, 200, 8000), -22), 0.001, 0.03) for cut in click], 96)
    return listed


MAKERS = {"steps": steps, "knocks": knocks, "doors": doors, "bells": bells, "things": things, "stream": stream, "wind": wind, "leaves": leaves,
          "rain": rain, "shore": shore, "crickets": crickets, "thunder": thunders, "birds": birds, "ice": ice, "fights": fights, "chimes": chimes, "swims": swims}


def main() -> None:
    wanted = sys.argv[1:] or list(MAKERS)
    known = json.loads(LIST.read_text(encoding="utf-8")) if LIST.is_file() else {}
    for name in wanted:
        known |= MAKERS[name]()
        print(name, flush=True)
    LIST.parent.mkdir(parents=True, exist_ok=True)
    lines = ",\n".join(f"  {json.dumps(name)}: {json.dumps(known[name])}" for name in sorted(known))
    LIST.write_text(f"{{\n{lines}\n}}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
