"""Where a floor meets its master.

Two pieces of land that were made apart differ all along their edge. A cut would show as a
straight wall, so the seam is a line that wanders a little way inside the floor, round
whatever was built there. Along it both sides come to one height. Each side gives up its own
height only near the line, over a longer stretch the more the two differ, and keeps every
ridge and hollow it had.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass, field

from app.engines.noise import clamp, noise_grid, smoothstep, value_noise
from app.engines.terrain import Heightfield

Point = tuple[float, float]
Rect = tuple[float, float, float, float]
# Something that stays on the floor's side of the line: where it is, how far it reaches, and how much it keeps its
# own height, from 0 for what goes up and down with the ground to 1.
Held = tuple[float, float, float, float]

# How far inside the floor the line wanders, at least and at most.
WANDER_M = (6.0, 52.0)
# Metres of slope for each metre between the two sides, and the longest slope on the master's.
STRETCH = 2.7
LONGEST_M = 150.0
NEAREST_M = 26.0
# The land rises towards a high floor from this far away, and by this much at most. A small floor has less of both.
FOOT_M, HIGHEST_FOOT_M = 330.0, 78.0
# Half the strip around the line where one land's ground turns into the other's.
FADE_M = 11.0
# A sea that becomes a lake: how high the ground behind its beach lies over the water, and how steep its bed goes down.
DRY_M = 1.3
BEACH = 0.085
# The same for what covers the ground, and how far that reaches beyond the line or falls short of it.
COVER_FADE_M = 17.0
COVER_WANDER_M = 60.0
OUTSIDE = -1e6


@dataclass(frozen=True)
class Place:
    """Where a floor lies on its master: its middle, its size and how many quarters it is turned."""

    x: float
    z: float
    size_m: float
    turn: int = 0

    @property
    def yaw(self) -> float:
        return self.turn % 4 * math.pi / 2

    @property
    def rect(self) -> Rect:
        half = self.size_m / 2
        return self.x - half, self.z - half, self.x + half, self.z + half

    def out(self, x: float, z: float) -> Point:
        """A place on the floor, as a place on the master."""
        cos, sin = _QUARTERS[self.turn % 4]
        return self.x + x * cos + z * sin, self.z - x * sin + z * cos

    def into(self, x: float, z: float) -> Point:
        """A place on the master, as one on the floor."""
        cos, sin = _QUARTERS[self.turn % 4]
        dx, dz = x - self.x, z - self.z
        return dx * cos - dz * sin, dx * sin + dz * cos

    def overlaps(self, other: Place) -> bool:
        apart = (self.size_m + other.size_m) / 2 - 0.5
        return abs(self.x - other.x) < apart and abs(self.z - other.z) < apart

    def fits(self, size_m: float) -> bool:
        return max(abs(self.x), abs(self.z)) + self.size_m / 2 <= size_m / 2 + 0.5


_QUARTERS = ((1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0))


@dataclass
class Seam:
    """For each point of the master near a floor: how far it is from the line, positive on the floor."""

    place: Place
    n: int
    size_m: float
    # The first column and row of the master's grid that it covers, and how many of each.
    left: int
    top: int
    count: int
    side: list[float] = field(repr=False)
    # How much further or shorter the slope beside the line reaches at each point.
    reach: list[float] = field(repr=False)
    # How much of the ground here is of the floor's kind, 0 to 1. It wanders further than the line does.
    cover: list[float] = field(repr=False)
    # Which edges of the floor lie on the edge of the master, where nothing has to meet: west, north, east, south.
    open: tuple[bool, bool, bool, bool] = (False, False, False, False)

    @property
    def cell(self) -> float:
        return self.size_m / (self.n - 1)

    def cells(self) -> Iterable[tuple[int, int, float, float]]:
        """Every covered point that lies on the master: its place here, on the master's grid, and in metres."""
        half, cell = self.size_m / 2, self.cell
        for iz in range(max(0, -self.top), min(self.count, self.n - self.top)):
            z = (self.top + iz) * cell - half
            row, there = iz * self.count, (self.top + iz) * self.n + self.left
            for ix in range(max(0, -self.left), min(self.count, self.n - self.left)):
                yield row + ix, there + ix, (self.left + ix) * cell - half, z

    def at(self, x: float, z: float) -> float:
        """Metres from the line, positive on the floor's side."""
        u = (x + self.size_m / 2) / self.cell - self.left
        v = (z + self.size_m / 2) / self.cell - self.top
        ix, iz = int(math.floor(u)), int(math.floor(v))
        if not (0 <= ix < self.count - 1 and 0 <= iz < self.count - 1):
            return OUTSIDE
        fx, fz, at = u - ix, v - iz, iz * self.count + ix
        upper = self.side[at] + (self.side[at + 1] - self.side[at]) * fx
        lower = self.side[at + self.count] + (self.side[at + self.count + 1] - self.side[at + self.count]) * fx
        return upper + (lower - upper) * fz

    def near(self, x: float, z: float) -> float:
        """The same, also further from the floor than the covered square reaches."""
        side = self.at(x, z)
        far = smoothstep(85.0, 135.0, -side)
        return side if far <= 0 else side * (1.0 - far) + (self.rounded(x, z, self.place.size_m * 0.23) - 30.0) * far

    def gaps(self, x: float, z: float) -> Point:
        """Metres to the nearer edge from east to west, and from north to south. The master's own edge doesn't count."""
        x0, z0, x1, z1 = self.place.rect
        west, north, east, south = (
            1e6 if shared else gap for gap, shared in zip((x - x0, z - z0, x1 - x, z1 - z), self.open, strict=True))
        return min(west, east), min(north, south)

    def inside(self, x: float, z: float) -> float:
        """Metres from the floor's edge, positive inside it."""
        return min(self.gaps(x, z))

    def rounded(self, x: float, z: float, bow: float) -> float:
        """The same for a square whose corners are curves with a radius of ``bow``."""
        across, down = self.gaps(x, z)
        return bow - math.hypot(bow - across, bow - down) if across < bow and down < bow else min(across, down)


def lay_seam(master: Heightfield, place: Place, held: Iterable[Held], seed: int) -> Seam:
    """The line where the floor will meet the master. It leaves what is ``held`` on the floor's side."""
    n, size, half = master.resolution, master.size_m, master.size_m / 2
    cell = size / (n - 1)
    x0, z0, x1, z1 = place.rect
    reach = LONGEST_M + 2 * cell
    left, top = math.floor((x0 - reach + half) / cell), math.floor((z0 - reach + half) / cell)
    count = math.ceil((place.size_m + 2 * reach) / cell) + 2
    shared = (x0 < -half + cell, z0 < -half + cell, x1 > half - cell, z1 > half - cell)
    span = count * cell
    rolling = noise_grid(count, span / 160, seed + 7)
    seam = Seam(place, n, size, left, top, count, [OUTSIDE] * (count * count),
                [1.0 + clamp(value * 0.75, -0.42, 0.5) for value in rolling], [0.0] * (count * count), shared)
    wander = noise_grid(count, span / 74, seed + 5)
    finer = noise_grid(count, span / 27, seed + 6)
    nearest, farthest = WANDER_M
    share = clamp(place.size_m / 600, 0.25, 1.0)
    inset = [nearest + (farthest - nearest) * share * clamp(0.42 + a * 0.85 + b * 0.25, 0.0, 1.0)
             for a, b in zip(wander, finer, strict=True)]
    # The line goes round the corners in a curve, unless something was built there.
    bow = place.size_m * 0.23
    for x, z, radius, _ in held:
        edge, free = seam.inside(x, z), seam.rounded(x, z, bow)
        if edge < 0 or free - radius > farthest + 6:
            continue
        for at, _, px, pz in _around(seam, x, z, radius + 60):
            inset[at] = min(inset[at], free - radius - 3.0 + 0.65 * max(0.0, math.hypot(px - x, pz - z) - radius))
    patches = noise_grid(count, span / 96, seed + 8)
    for at, _, x, z in seam.cells():
        free = seam.rounded(x, z, bow)
        inset[at] = max(inset[at], free - seam.inside(x, z))
        side = seam.side[at] = free - inset[at]
        # Beside what is held the ground keeps to the line.
        free = share * smoothstep(0.0, 30.0, inset[at])
        shifted = side + free * COVER_WANDER_M * clamp(patches[at] * 1.5 + finer[at] * 0.5, -1.0, 1.0)
        seam.cover[at] = smoothstep(-COVER_FADE_M, COVER_FADE_M, shifted)
    return seam


def _around(seam: Seam, x: float, z: float, reach: float) -> Iterable[tuple[int, int, float, float]]:
    """The points of the seam's grid within a square around a spot."""
    half, cell, count = seam.size_m / 2, seam.cell, seam.count
    first = [max(0, math.ceil((v - reach + half) / cell) - o) for v, o in ((x, seam.left), (z, seam.top))]
    last = [min(count - 1, math.floor((v + reach + half) / cell) - o) for v, o in ((x, seam.left), (z, seam.top))]
    for iz in range(first[1], last[1] + 1):
        for ix in range(first[0], last[0] + 1):
            yield (iz * count + ix, (seam.top + iz) * seam.n + seam.left + ix,
                   (seam.left + ix) * cell - half, (seam.top + iz) * cell - half)


def blend(
    master: Heightfield, floor: Heightfield, seam: Seam, lift: float, floor_held: Iterable[Held],
    master_held: Iterable[Held], dams: Iterable[tuple[float, float, float, float]] = (), lowest: float = -math.inf,
    shore: float | None = None,
) -> None:
    """Put the floor's land on the master, ``lift`` metres higher than it was made, and let the two meet.

    Near what is held on one side, the line lies at that side's height. ``dams`` are the lakes
    beside the line, as middle, reach and level: the land between them and the other side stays
    above their water, and the floor's own land above ``lowest``. ``shore`` is the level of a sea of
    the floor that becomes a lake here: it gets a beach on every side, and dry land behind it.
    """
    place, count, cell = seam.place, seam.count, seam.cell
    points = list(seam.cells())
    # Which side has its way along the line: 1 where the floor does, -1 where the master does.
    pull = [0.0] * (count * count)
    for held, sign in ((floor_held, 1.0), (master_held, -1.0)):
        for x, z, radius, firm in held:
            edge = seam.inside(x, z)
            if not firm or not -LONGEST_M < edge < WANDER_M[1] + radius + 40:
                continue
            for at, _, px, pz in _around(seam, x, z, radius + 38):
                near = firm * (1.0 - smoothstep(radius, radius + 38, math.hypot(px - x, pz - z)))
                pull[at] = max(pull[at], near) if sign > 0 else min(pull[at], -near) if pull[at] <= 0 else pull[at]

    def behind(at: int, there: int, x: float, z: float) -> float:
        """The master's ground. Beside a sea that becomes a lake it is dry, and falls away gently from there."""
        own = master.heights[there]
        if shore is None or seam.side[at] > cell * 2:
            return own
        beyond = -seam.inside(x, z)
        dry = max(own, shore + DRY_M + 0.3 - max(0.0, beyond) * 0.14)
        fades = smoothstep(0.0, 40.0, beyond) * smoothstep(55.0, LONGEST_M - 2 * cell, -seam.side[at])
        return dry + (own - dry) * fades

    made: dict[int, float] = {}
    line: dict[int, tuple[float, float]] = {}
    for at, there, x, z in points:
        side = seam.side[at]
        if side < -FADE_M - 2 * cell:
            continue
        made[at] = height = floor.height_at(*place.into(x, z)) + lift
        if shore is not None:
            # The bed comes up in a long slope to a beach that starts a little inside the line.
            made[at] = height = max(height, shore + DRY_M - max(0.0, side) * BEACH * seam.reach[at])
        if abs(side) < cell * 1.6:
            own = behind(at, there, x, z)
            # A great difference is mostly the floor's to make up, or a plain would get a wall of hills around it.
            share = 0.5 - 0.1 * smoothstep(25.0, 110.0, abs(height - own))
            share += (1.0 - share) * pull[at] if pull[at] > 0 else share * pull[at]
            meet = own + (height - own) * share
            line[at] = meet - height, meet - own
    if not line:  # the floor covers all of its master
        for at, there, _, _ in points:
            if at in made:
                master.heights[there] = round(made[at], 2)
        return

    ours, theirs = _spread(count, line)
    longest = min(LONGEST_M, place.size_m * 0.24)
    dams = [dam for dam in dams if any(True for _ in _around(seam, dam[0], dam[1], dam[2]))]
    for at, there, x, z in points:
        side = seam.side[at]
        if side <= -LONGEST_M:
            continue
        own = behind(at, there, x, z)
        reach = clamp(abs(theirs[at]) * STRETCH * seam.reach[at], NEAREST_M, LONGEST_M)
        low = own + theirs[at] * (1.0 - smoothstep(0.0, reach, -side)) * (1.0 + min(0.0, pull[at]))
        if side <= -FADE_M:
            height = low
        else:
            reach = clamp(abs(ours[at]) * STRETCH * seam.reach[at], NEAREST_M, longest)
            shift = ours[at] * (1.0 - smoothstep(0.0, reach, side)) * (1.0 - max(0.0, pull[at]))
            high = max(made[at] + shift, min(made[at], lowest))
            height = low + (high - low) * smoothstep(-FADE_M, FADE_M, side)
        if abs(side) < cell * 2.6:
            for cx, cz, reach, level in dams:
                if math.hypot(x - cx, z - cz) < reach + 2 * cell:
                    height = max(height, level + 0.9)
        master.heights[there] = round(height, 2)


def foot_m(place: Place) -> float:
    """How far from a floor its foothills reach."""
    return min(FOOT_M, place.size_m * 0.5)


def foothills(
    master: Heightfield, before: list[float], floor: Heightfield, seam: Seam, lift: float, held: Iterable[Held],
) -> float:
    """Let the land rise towards a floor that stands high over it, in hills and hollows, as at a mountain's foot.

    ``before`` is the master's ground without the floor. The hills leave water and what is ``held`` alone.
    Returns how high they are at the most, or 0 when the floor needs none.
    """
    place, cell, half, n = seam.place, seam.cell, master.size_m / 2, master.resolution
    inner, foot = place.size_m * 0.12, foot_m(place)
    around = sorted(before[there] for at, there, _, _ in seam.cells() if abs(seam.side[at]) < cell)
    high = sorted(floor.heights[::7])
    if not around:
        return 0.0
    # More the higher the floor stands over the land, and nothing in a plain.
    over = high[int(len(high) * 0.95)] + lift - around[len(around) // 2]
    swell = clamp((over - 45.0) * 0.5, 0.0, min(HIGHEST_FOOT_M, place.size_m * 0.13))
    if swell < 2.0:
        return 0.0
    x0, z0, x1, z1 = place.rect
    apart = foot + 60.0
    kept = [home for home in held if x0 - apart < home[0] < x1 + apart and z0 - apart < home[1] < z1 + apart]
    waters = [(inside, body) for source, inside in ((master, False), (floor, True)) for body in source.water_bodies]

    def index(value: float, up: bool) -> int:
        return int(clamp(math.ceil((value + half) / cell) if up else math.floor((value + half) / cell), 0, n - 1))

    for iz in range(index(z0 - foot, True), index(z1 + foot, False) + 1):
        for ix in range(index(x0 - foot, True), index(x1 + foot, False) + 1):
            x, z = ix * cell - half, iz * cell - half
            side = seam.near(x, z)
            if not -foot < side < inner:
                continue
            at = iz * n + ix
            near = (1.0 + side / foot) ** 2 if side < 0 else 1.0
            # Spurs run out from the floor's middle, with hollows between them, and lesser hills lie on both.
            way, out = math.atan2(z - place.z, x - place.x) * place.size_m / 150, math.hypot(x - place.x, z - place.z)
            spur = 1.0 - abs(value_noise(way, out / 420, 79 + place.turn)) * 1.5
            lumps = 0.22 + 0.62 * spur + 0.24 * value_noise(x / 88, z / 88, 77) + 0.1 * value_noise(x / 37, z / 37, 78)
            short = before[at] + swell * near * max(0.0, lumps) - master.heights[at]
            if short < -12.0:
                continue
            free = 1.0 - smoothstep(0.0, inner, side)
            for hx, hz, radius, _ in kept:
                free *= smoothstep(radius, radius + 45.0, math.hypot(x - hx, z - hz))
            if free <= 0.0:
                continue
            free *= smoothstep(8.0, 95.0, master.nearest_river(x, z)[0])
            own = place.into(x, z)
            if side > -40.0:
                free *= smoothstep(4.0, 60.0, floor.nearest_river(*own)[0])
            for inside, body in waters:
                px, pz = own if inside else (x, z)
                middle = body["center"]
                free *= smoothstep(10.0, 100.0, math.hypot(px - middle[0], pz - middle[1]) - body["radius_m"])
            # Grows out of the slopes that are there already, without a crease.
            master.heights[at] = round(master.heights[at] + free * (short + math.sqrt(short * short + 36.0)) / 2, 2)
    return swell


def _spread(count: int, known: dict[int, tuple[float, float]]) -> tuple[list[float], list[float]]:
    """Carry two values known along a line smoothly over a whole square, by averaging ever larger squares."""
    layers = [(count, *_empty(count))]
    size, weight, first, second = layers[0]
    for at, (a, b) in known.items():
        weight[at], first[at], second[at] = 1.0, a, b
    while size > 1:
        half = (size + 1) // 2
        fewer, a2, b2 = _empty(half)
        for at, amount in enumerate(weight):
            if amount:
                to = at // size // 2 * half + at % size // 2
                fewer[to] += amount
                a2[to] += first[at]
                b2[to] += second[at]
        layers.append((half, fewer, a2, b2))
        size, weight, first, second = layers[-1]
    ours, theirs = [first[0] / weight[0]], [second[0] / weight[0]]
    for level in range(len(layers) - 2, -1, -1):
        size, weight, first, second = layers[level]
        coarse = layers[level + 1][0]
        ours, theirs = _finer(ours, coarse, size), _finer(theirs, coarse, size)
        trust = (9.0, 5.0, 3.0)[level] if level < 3 else 2.0
        for at, amount in enumerate(weight):
            if amount:
                share = min(1.0, amount / trust)
                ours[at] += (first[at] / amount - ours[at]) * share
                theirs[at] += (second[at] / amount - theirs[at]) * share
    for _ in range(2):
        ours, theirs = _even(ours, count, 3), _even(theirs, count, 3)
    return ours, theirs


def _empty(size: int) -> tuple[list[float], list[float], list[float]]:
    return [0.0] * (size * size), [0.0] * (size * size), [0.0] * (size * size)


def _finer(values: list[float], size: int, target: int) -> list[float]:
    """A square of values with twice the points, straight between them."""
    steps = []
    for i in range(target):
        at = clamp((i + 0.5) / 2 - 0.5, 0.0, size - 1.0)
        low = min(int(at), max(0, size - 2))
        steps.append((low, min(low + 1, size - 1), at - low))
    rows = [[row[a] + (row[b] - row[a]) * t for a, b, t in steps]
            for row in (values[k * size:(k + 1) * size] for k in range(size))]
    return [a + (b - a) * t for low, high, t in steps for a, b in zip(rows[low], rows[high], strict=True)]


def _even(values: list[float], size: int, reach: int) -> list[float]:
    """The mean of each value and its neighbours, along the rows and then along the columns."""
    for _ in range(2):
        turned: list[list[float]] = []
        for k in range(size):
            row = values[k * size:(k + 1) * size]
            wide = [row[0]] * reach + row + [row[-1]] * reach
            turned.append([sum(wide[i:i + 2 * reach + 1]) / (2 * reach + 1) for i in range(size)])
        values = [value for column in zip(*turned, strict=True) for value in column]
    return values
