"""The shapes land is made of: ridges and faces, layered cliffs, coves and rolling hills.

Each preset draws a base form from noise. Then rain cuts it: water gathers from cell
to cell, and the more of it passes a spot the deeper it cuts, which leaves ridgelines,
spurs and side valleys the way real mountains have them. Pure Python, and the same
seed gives the same land.
"""

from __future__ import annotations

import math
from collections.abc import Callable

from app.engines import hydrology
from app.engines.noise import clamp, noise_grid, smoothstep

Grid = list[float]


def _fractal(
    n: int, frequency: float, seed: int, octaves: int, gain: float = 0.5, ridged: bool = False
) -> Grid:
    """Layered noise over the whole map, about -1 to 1, or 0 to 1 with sharp crests when ``ridged``."""
    total = [0.0] * (n * n)
    amplitude, norm = 1.0, 0.0
    for octave in range(octaves):
        layer = noise_grid(n, frequency, seed + octave * 1319)
        if ridged:
            total = [t + amplitude * (1.0 - min(1.0, abs(v) * 2.2)) ** 2 for t, v in zip(total, layer, strict=True)]
        else:
            total = [t + amplitude * v for t, v in zip(total, layer, strict=True)]
        norm += amplitude
        amplitude *= gain
        frequency *= 2.03
    return [t / norm for t in total]


def floor_centre(preset: str, seed: int) -> Callable[[float], float]:
    """Where the floor of a valley or canyon runs: v for each u, both 0 to 1."""
    phase = (seed % 97) / 97 * math.tau
    swing, turns = (0.055, 1.1) if preset == "valley" else (0.13, 1.25)

    def centre(u: float) -> float:
        return 0.5 + swing * (0.75 * math.sin(u * turns * math.tau + phase)
                              + 0.25 * math.sin(u * turns * 2.3 * math.tau + phase * 1.7))

    return centre


def base_form(preset: str, n: int, seed: int, roughness: float) -> Grid:
    """The land before rain has worked on it, about 0 to 1."""
    axis = [i / (n - 1) for i in range(n)]
    broad = _fractal(n, 2.6, seed, 3)
    fine = _fractal(n, 9.0, seed + 5, 3)
    crest = _fractal(n, 2.9 + roughness, seed + 157, 4, 0.48, ridged=True)
    form: Grid = []

    if preset in ("island", "mountainous_island"):
        coast = _fractal(n, 3.6, seed + 991, 4, 0.55)
        tall = preset == "mountainous_island"
        for y, v in enumerate(axis):
            for x, u in enumerate(axis):
                i = y * n + x
                d = math.hypot(u - 0.5, v - 0.5) * 2.0
                # Headlands and coves: how far inland a spot is, warped by noise.
                inland = 0.70 - d + coast[i] * (0.40 if tall else 0.60)
                inland -= 0.6 * smoothstep(0.80, 0.97, 2 * max(abs(u - 0.5), abs(v - 0.5)))  # sea all round
                land = smoothstep(-0.16, 0.62 if tall else 0.50, inland)
                shelf = 0.20 + 0.5 * clamp(inland + 0.2, -0.3, 0.0)
                if tall:
                    form.append(shelf + land * (0.16 + 0.62 * crest[i] * land + 0.20 * broad[i] + 0.05 * fine[i]))
                else:
                    form.append(shelf + land * (0.34 + 0.24 * broad[i] + 0.16 * crest[i] + 0.05 * fine[i]))
    elif preset == "coastal":
        coast = _fractal(n, 3.0, seed + 41, 4, 0.55)
        for y in range(n):
            for x, u in enumerate(axis):
                i = y * n + x
                inland = u - 0.40 + coast[i] * 0.17
                land = smoothstep(-0.04, 0.42, inland)
                form.append(0.20 + 0.45 * clamp(inland, -0.35, 0.02)
                            + land * (0.26 + 0.24 * broad[i] + 0.22 * crest[i] * land + 0.04 * fine[i]))
    elif preset == "mountains":
        # How fast each spot is pushed up; ``carve_by_rain`` grows the ridges from it.
        mass = _fractal(n, 2.3 + 0.8 * roughness, seed + 63, 3, 0.5)
        rim = [smoothstep(0.0, 0.30, min(u, 1.0 - u)) for u in axis]
        form = [(0.10 + 0.90 * rim[i // n] * rim[i % n]) * max(0.08, 0.46 + 0.62 * m + 0.14 * f)
                for i, (m, f) in enumerate(zip(mass, fine, strict=True))]
    elif preset == "hills":
        rolling = _fractal(n, 5.2, seed + 23, 2, 0.4)
        form = [0.42 + 0.30 * r + 0.24 * b + 0.10 * c * c + 0.03 * f
                for r, b, c, f in zip(rolling, broad, crest, fine, strict=True)]
    elif preset == "valley":
        centre = floor_centre(preset, seed)
        line = [centre(u) for u in axis]
        for y, v in enumerate(axis):
            for x, u in enumerate(axis):
                i = y * n + x
                aside = abs(v - line[x]) + broad[i] * 0.045
                wall = smoothstep(0.055, 0.40, aside)
                form.append(0.10 + 0.030 * (1.0 - u) + 0.10 * smoothstep(0.0, 0.12, aside) * (0.4 + 0.6 * wall)
                            + wall * (0.30 + 0.42 * crest[i] + 0.16 * broad[i]) + 0.02 * fine[i])
    elif preset == "canyon":
        centre = floor_centre(preset, seed)
        line = [centre(u) for u in axis]
        for y, v in enumerate(axis):
            for x, u in enumerate(axis):
                i = y * n + x
                aside = abs(v - line[x]) + broad[i] * 0.055 + fine[i] * 0.012
                rim = smoothstep(0.022, 0.24, aside)
                form.append(0.08 + 0.02 * (1.0 - u) + rim * 0.74 + 0.10 * broad[i] * rim + 0.02 * fine[i])
    elif preset == "plateau":
        for y, v in enumerate(axis):
            for x, u in enumerate(axis):
                i = y * n + x
                edge = math.hypot(u - 0.5, v - 0.5) * 2.0 + broad[i] * 0.34 + fine[i] * 0.10
                top = 1.0 - smoothstep(0.56, 0.90, edge)
                # Lone buttes stand where the tableland once reached.
                butte = 0.42 * smoothstep(0.80, 0.90, crest[i]) * smoothstep(0.86, 1.0, edge)
                form.append(0.16 + max(0.62 * top, butte) + 0.05 * broad[i] + 0.03 * fine[i])
    elif preset == "lake":
        for y, v in enumerate(axis):
            for x, u in enumerate(axis):
                i = y * n + x
                d = math.hypot(u - 0.5, v - 0.5) * 2.0 + broad[i] * 0.10
                rise = smoothstep(0.16, 0.95, d)
                form.append(0.20 + rise * (0.30 + 0.26 * broad[i] + 0.22 * crest[i])
                            + smoothstep(0.1, 0.4, d) * (0.10 * broad[i] + 0.07 * crest[i] + 0.05 * fine[i]))
    else:  # flat
        form = [0.44 + 0.10 * b + 0.02 * f for b, f in zip(broad, fine, strict=True)]
    return form


# How deep rain cuts each kind of land, and how much its slopes are rounded afterwards.
_WEAR = {
    "mountains": (0.55, 0), "mountainous_island": (0.6, 1), "valley": (0.9, 1), "canyon": (0.55, 0),
    "plateau": (0.6, 0), "island": (0.35, 2), "coastal": (0.35, 2), "hills": (0.22, 3), "lake": (0.4, 2),
    "flat": (0.05, 2),
}


def carve_by_rain(heights: Grid, n: int, preset: str) -> tuple[Grid, float]:
    """Cut valleys into the land and return it, 0 to 1, with how much height was worn away.

    Each pass finds where water runs, then lowers every cell towards the one it drains to,
    more where more water passes (the stream-power law, solved from the outlets up).
    A mountain range is pushed up a little before each pass, the way real ones grow, so
    every valley finds its way out and the ridges between them join.
    """
    strength, rounding = _WEAR.get(preset, (0.3, 1))
    worn = 0.0
    growing = preset == "mountains"
    passes = 7 if growing else 3
    push = heights
    if growing:
        heights = [0.10 * height for height in heights]
    for step in range(passes):
        if growing:
            heights = [height + 0.2 * up for height, up in zip(heights, push, strict=True)]
        flow = hydrology.route(heights, n)
        directions, water = flow.directions, flow.accumulation
        cut = strength * (0.040 if growing else (0.050, 0.035, 0.025)[step]) * n / 129
        before = heights
        heights = list(heights)
        for index in flow.uphill:
            below = directions[index]
            if below < 0:
                continue
            step_cut = cut * math.sqrt(water[index]) * (0.7071 if (index - below) % n and abs(index - below) > 1 else 1)
            level = heights[below]
            if heights[index] < level:
                heights[index] = level + 1e-6
            else:
                heights[index] = (heights[index] + step_cut * level) / (1.0 + step_cut)
        worn += sum(max(0.0, a - b) for a, b in zip(before, heights, strict=True))
        for _ in range(rounding):
            heights = _soften(heights, n)
    # Rain leaves over the edge, so the edge itself wasn't cut. Bring it in line.
    for i in range(n):
        heights[i], heights[-n + i] = heights[n + i], heights[-2 * n + i]
    for row in range(0, n * n, n):
        heights[row], heights[row + n - 1] = heights[row + 1], heights[row + n - 2]
    low, high = min(heights), max(heights)
    span = max(1e-9, high - low)
    return [(height - low) / span for height in heights], worn


def _soften(heights: Grid, n: int) -> Grid:
    """Let slopes creep: each cell moves a little towards its neighbours."""
    out = list(heights)
    for y in range(1, n - 1):
        row = y * n
        above, here, below = heights[row - n : row], heights[row : row + n], heights[row + n : row + 2 * n]
        out[row + 1 : row + n - 1] = [
            0.5 * c + 0.125 * (w + e + a + b)
            for w, c, e, a, b in zip(here, here[1:], here[2:], above[1:], below[1:], strict=False)
        ]
    return out


def layer_cliffs(heights: Grid, n: int, seed: int, layers: int, strength: float = 1.0) -> Grid:
    """Turn slopes into rock layers: a cliff, a bench of rubble, the next cliff."""
    wander = noise_grid(n, 2.2, seed + 611)
    low, high = min(heights), max(heights)
    span = max(1e-9, high - low)
    out = []
    for height, shift in zip(heights, wander, strict=True):
        t = (height - low) / span * layers + shift * 0.22
        base = math.floor(t)
        part = t - base
        stepped = base + 0.22 * part + 0.78 * smoothstep(0.52, 0.80, part)
        out.append(low + (t + (stepped - t) * strength - shift * 0.22) / layers * span)
    return out


def refine(heights: Grid, n: int, target: int) -> Grid:
    """The same land on a finer grid, through a smooth curve between the points."""
    if n == target:
        return heights
    scale = (n - 1) / (target - 1)
    weights = []
    for i in range(target):
        at = min(i * scale, n - 1.0001)
        k = int(at)
        t = at - k
        weights.append((
            max(0, k - 1), k, k + 1, min(n - 1, k + 2),
            -0.5 * t + t * t - 0.5 * t**3, 1 - 2.5 * t * t + 1.5 * t**3,
            0.5 * t + 2 * t * t - 1.5 * t**3, -0.5 * t * t + 0.5 * t**3,
        ))
    rows = []
    for y in range(n):
        row = heights[y * n : y * n + n]
        rows.append([row[a] * p + row[b] * q + row[c] * r + row[d] * s for a, b, c, d, p, q, r, s in weights])
    out: Grid = []
    for a, b, c, d, p, q, r, s in weights:
        out += [e * p + f * q + g * r + h * s
                for e, f, g, h in zip(rows[a], rows[b], rows[c], rows[d], strict=True)]
    return out


def add_detail(heights: Grid, n: int, size_m: float, relief_m: float, seed: int, preset: str) -> Grid:
    """Small bumps and rock steps too fine for the coarse grid. Flat ground stays easy to walk."""
    fine = noise_grid(n, size_m / 38, seed + 77)
    finest = noise_grid(n, size_m / 17, seed + 78)
    cell = size_m / (n - 1)
    rocky = 1.0 if preset in ("mountains", "mountainous_island", "valley", "canyon", "plateau") else 0.55
    out = list(heights)
    for y in range(n):
        row = y * n
        up, down = max(0, y - 1) * n, min(n - 1, y + 1) * n
        for x in range(n):
            i = row + x
            slope = (abs(heights[row + min(n - 1, x + 1)] - heights[row + max(0, x - 1)])
                     + abs(heights[down + x] - heights[up + x])) / (2 * cell)
            amount = min(1.0, slope * 1.1) * rocky
            out[i] += (fine[i] * 2.6 + finest[i] * 1.1) * amount + fine[i] * 0.25
    return out


def shelve_the_shore(heights: Grid, sea_level: float, n: int, seed: int, relief_m: float) -> Grid:
    """Beaches in the coves and low cliffs between them: ease the land into the sea."""
    where = noise_grid(n, 4.3, seed + 313)
    reach = clamp(relief_m * 0.12, 3.0, 11.0)
    out = []
    for height, w in zip(heights, where, strict=True):
        above = height - sea_level
        if above <= -reach * 1.5 or above >= reach:
            out.append(height)
            continue
        beach = smoothstep(-0.25, 0.15, w)  # 0 on a cliffy stretch, 1 on a beach
        if above >= 0:
            t = above / reach
            eased = reach * t * (0.22 + 0.78 * t * t)
        else:
            eased = above * 0.55
        out.append(sea_level + above + (eased - above) * (0.25 + 0.75 * beach))
    return out
