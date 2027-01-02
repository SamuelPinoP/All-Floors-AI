"""Where things belong.

A designer doesn't scatter a world. They pick a good site, bring a road to it over easy
ground, set the houses along that road and let the woods grow in groves around it. These
are those choices, made from the finished terrain and a seed. ``blockout`` turns them into
roads, buildings, plants and props.
"""

from __future__ import annotations

import heapq
import math
import random
from dataclasses import dataclass
from functools import partial
from itertools import accumulate, pairwise
from collections.abc import Callable, Iterable, Iterator
from typing import Any

from app.engines.noise import clamp, perlin, smoothstep
from app.engines.terrain import Heightfield

Point = tuple[float, float]

# How high a road's surface lies over the ground, and its deck over a river.
ROAD_LIFT_M = 0.25
DECK_M = 1.2
ROAD_STEP_M = 8.0
# How much a road may climb for each metre, so that somebody can walk it. Ways are looked for with a little to spare,
# because corners are rounded and the ground is fitted to the road afterwards.
STEEPEST = 0.35
CLIMB = 0.29


@dataclass(frozen=True)
class Site:
    """Where a settlement stands: its middle, how far it reaches, and which way it faces."""

    x: float
    z: float
    reach: float
    yaw: float


@dataclass(frozen=True)
class Rect:
    """A turned rectangle on the ground. ``w`` lies along its front, ``d`` runs to its back."""

    x: float
    z: float
    w: float
    d: float
    yaw: float

    def at(self, u: float, v: float) -> Point:
        """The place ``u`` metres along the front and ``v`` metres forward of the middle."""
        cos, sin = math.cos(self.yaw), math.sin(self.yaw)
        return self.x + u * cos + v * sin, self.z - u * sin + v * cos

    def grown(self, sides: float, front: float, back: float) -> Rect:
        x, z = self.at(0.0, (front - back) / 2)
        return Rect(x, z, self.w + 2 * sides, self.d + front + back, self.yaw)

    def corners(self) -> list[Point]:
        return [self.at(u, v) for u in (-self.w / 2, self.w / 2) for v in (-self.d / 2, self.d / 2)]

    def distance(self, x: float, z: float) -> float:
        """Metres from the rectangle's edge, 0 inside it."""
        cos, sin = math.cos(self.yaw), math.sin(self.yaw)
        dx, dz = x - self.x, z - self.z
        return math.hypot(
            max(0.0, abs(cos * dx - sin * dz) - self.w / 2), max(0.0, abs(sin * dx + cos * dz) - self.d / 2)
        )

    def overlaps(self, other: Rect) -> bool:
        mine, theirs = self.corners(), other.corners()
        for yaw in (self.yaw, self.yaw + math.pi / 2, other.yaw, other.yaw + math.pi / 2):
            ax, az = math.cos(yaw), -math.sin(yaw)
            a = [x * ax + z * az for x, z in mine]
            b = [x * ax + z * az for x, z in theirs]
            if max(a) <= min(b) or max(b) <= min(a):
                return False
        return True


def ring(x: float, z: float, radius: float, count: int = 8) -> Iterator[Point]:
    for k in range(count):
        angle = math.tau * k / count
        yield x + math.cos(angle) * radius, z + math.sin(angle) * radius


def choose_site(hf: Heightfield, reach: float, shore: float = 0.5) -> Site:
    """The best place for a settlement: level, dry, near the middle and, by ``shore``, near water."""
    half = hf.size_m / 2
    reach = min(reach, half * 0.6)
    relief = max(1.0, hf.max_height_m - hf.min_height_m)
    best, best_score = (0.0, 0.0), -math.inf
    steps = 28
    for iz in range(steps + 1):
        for ix in range(steps + 1):
            x = (ix / steps - 0.5) * hf.size_m * 0.72
            z = (iz / steps - 0.5) * hf.size_m * 0.72
            spots = [(x, z), *ring(x, z, reach * 0.5), *ring(x, z, reach)]
            heights = [hf.height_at(*spot) for spot in spots]
            dry = sum(hf.is_land(px, pz, 1.0) for px, pz in spots) / len(spots)
            steep = (max(heights) - min(heights)) / reach
            score = 3.0 * dry - 2.4 * min(1.5, steep) - 0.9 * math.hypot(x, z) / half
            score -= 0.7 * (heights[0] - hf.min_height_m) / relief
            if shore and hf.water_visible and dry > 0.7:
                wet = sum(not hf.is_land(px, pz, 0.2, over_rivers=True) for px, pz in ring(x, z, reach + 30))
                score += shore * min(1.0, wet / 3)
            if score > best_score:
                best, best_score = (x, z), score
    x, z = best
    # Streets run along the shore, or across the slope.
    lean = [0.0, 0.0]
    for px, pz in (*ring(x, z, reach, 16), *ring(x, z, reach + 30, 16)):
        weight = 60.0 if not hf.is_land(px, pz, 0.2, over_rivers=True) else 0.0
        weight += hf.height_at(x, z) - hf.height_at(px, pz)
        lean[0] += (px - x) * weight
        lean[1] += (pz - z) * weight
    yaw = math.atan2(lean[0], lean[1]) if math.hypot(*lean) > reach * 20 else 0.0
    return Site(x, z, reach, yaw)


class Lanes:
    """The roads, kept so that the nearest one to a spot is found quickly."""

    REACH_M = 24.0

    def __init__(self, roads: list[dict[str, Any]]) -> None:
        self.roads = roads
        self.squares: dict[tuple[int, int], list[tuple[float, ...]]] = {}
        for road in roads:
            for a, b in pairwise(road["points"]):
                reach = road["width_m"] / 2 + self.REACH_M
                piece = (a[0], a[2], b[0] - a[0], b[2] - a[2], road["width_m"] / 2, a[1], b[1])
                for i in range(self._square(min(a[0], b[0]) - reach), self._square(max(a[0], b[0]) + reach) + 1):
                    for j in range(self._square(min(a[2], b[2]) - reach), self._square(max(a[2], b[2]) + reach) + 1):
                        self.squares.setdefault((i, j), []).append(piece)

    def _square(self, value: float) -> int:
        return int(value // self.REACH_M)

    def gap(self, x: float, z: float) -> float:
        """Metres to the edge of the nearest road, negative on it, and at most ``REACH_M``."""
        return self.nearest(x, z)[0]

    def nearest(self, x: float, z: float) -> tuple[float, float]:
        """``gap``, and how high that road lies there. The height is NaN when no road is near."""
        nearest, level = self.REACH_M, math.nan
        for ax, az, dx, dz, half, ay, by in self.squares.get((self._square(x), self._square(z)), ()):
            t = clamp(((x - ax) * dx + (z - az) * dz) / max(1e-9, dx * dx + dz * dz), 0.0, 1.0)
            gap = math.hypot(x - ax - t * dx, z - az - t * dz) - half
            if gap < nearest:
                nearest, level = gap, ay + (by - ay) * t
        return nearest, level


class Routes:
    """The easiest ways over the land: round lakes and hills, and straight across a river."""

    def __init__(self, hf: Heightfield, points: int = 65) -> None:
        self.hf = hf
        self.n = points
        self.cell = hf.size_m / (self.n - 1)
        self.half = hf.size_m / 2
        spots = [(i % self.n * self.cell - self.half, i // self.n * self.cell - self.half) for i in range(self.n**2)]
        self.heights = [hf.height_at(*spot) for spot in spots]
        self.dry = [hf.is_land(x, z, 1.0, over_rivers=True) for x, z in spots]
        self.river = [hf.nearest_river(x, z)[0] < self.cell * 0.4 for x, z in spots]
        self.used: set[int] = set()
        # Places a road would rather go round, and how many times more they cost.
        self.dear: dict[int, float] = {}
        # A road along the very edge of the world would have half of its width outside. It only ends there.
        brink = self.half - max(14.0, hf.size_m * 0.02)
        self.rim = [max(abs(x), abs(z)) > brink for x, z in spots]

    def index(self, x: float, z: float) -> int:
        column = round(clamp((x + self.half) / self.cell, 0, self.n - 1))
        return round(clamp((z + self.half) / self.cell, 0, self.n - 1)) * self.n + column

    def spot(self, index: int) -> Point:
        return index % self.n * self.cell - self.half, index // self.n * self.cell - self.half

    def around(self, x: float, z: float, reach: float) -> Iterator[int]:
        """The places within ``reach`` metres of a spot."""
        first, last = ([round(clamp((v + way * reach + self.half) / self.cell, 0, self.n - 1)) for v in (x, z)]
                       for way in (-1, 1))
        for iz in range(first[1], last[1] + 1):
            for ix in range(first[0], last[0] + 1):
                if math.hypot(ix * self.cell - self.half - x, iz * self.cell - self.half - z) <= reach:
                    yield iz * self.n + ix

    def spread(self, start: int, reuse: float = 1.0) -> tuple[dict[int, float], dict[int, int]]:
        """What it costs to reach every place from ``start``, and the step before each one.

        ``reuse`` is how much more or less a step along a road that is already there costs.
        """
        cost, came = {start: 0.0}, {}
        queue = [(0.0, start)]
        n = self.n
        while queue:
            spent, at = heapq.heappop(queue)
            if spent > cost[at]:
                continue
            x, y = at % n, at // n
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1),
                           (2, 1), (2, -1), (-2, 1), (-2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2)):
                if not (0 <= x + dx < n and 0 <= y + dy < n):
                    continue
                to = at + dy * n + dx
                if not self.dry[to]:
                    continue
                length = math.hypot(dx, dy) * self.cell
                grade = abs(self.heights[to] - self.heights[at]) / length
                step = length * (1.0 + (grade / 0.09) ** 2)
                if self.river[to]:
                    step += self.cell * 5
                if to in self.used:
                    step *= reuse
                if to in self.dear:
                    step *= self.dear[to]
                if self.rim[to]:
                    step *= 4
                if spent + step < cost.get(to, math.inf):
                    cost[to] = spent + step
                    came[to] = at
                    heapq.heappush(queue, (spent + step, to))
        return cost, came

    def nearest_dry(self, x: float, z: float) -> int | None:
        return min(
            (i for i, dry in enumerate(self.dry) if dry),
            key=lambda i: (math.dist(self.spot(i), (x, z)), i), default=None,
        )

    def roads(self, x: float, z: float, count: int) -> list[list[Point]]:
        """Ways from ``x, z`` out to the edge of the land: one right through, then branches."""
        start = self.nearest_dry(x, z)
        if start is None:
            return []
        cost, _ = self.spread(start)
        n, first = self.n, self.spot(start)
        rim = [i for i in cost if i != start and (i % n in (0, n - 1) or i // n in (0, n - 1))]
        if not rim:  # an island: roads end near its shore
            far = max(math.dist(self.spot(i), first) for i in cost) if len(cost) > 1 else 0.0
            rim = [i for i in cost if math.dist(self.spot(i), first) > max(far * 0.62, self.cell * 2)]
        ways_off = {i: math.atan2(self.spot(i)[1] - first[1], self.spot(i)[0] - first[0]) for i in rim}
        ends: list[tuple[int, float]] = []
        while rim and len(ends) < count + 1:
            # The second road end lies across from the first, so that the road runs right through.
            wanted = math.pi * 0.8 if len(ends) < 2 else math.tau / (count + 2)
            taken = [away for _, away in ends]
            merits = {
                i: cost[i] * (1.0 + 2.5 * max(0.0, wanted - min(
                    (abs(math.remainder(ways_off[i] - other, math.tau)) for other in taken), default=math.pi)))
                for i in rim
            }
            end = min(rim, key=lambda i: (merits[i], i))
            away = ways_off[end]
            if ends and min(abs(math.remainder(away - other, math.tau)) for _, other in ends) < 0.45:
                break
            ends.append((end, away))
        ways: list[list[Point]] = []
        climbs, through = None, True
        for number, (end, _) in enumerate(ends):
            # The main road doesn't double back on itself. Branches share it as far as they can.
            _, came = self.spread(start, 6.0 if number < 2 else 0.45)
            path = [end]
            while path[-1] in came:
                path.append(came[path[-1]])
            way = [self.spot(i) for i in reversed(path)]
            if digging(self.hf, self._rounded(way, ROUND)) > DIG_M:
                # Too steep to walk. Somebody who builds a road there goes up across the slope, and turns back on it.
                climbs = climbs or Climbs(self.hf)
                up = climbs.way(way[0], way[-1], *((ways, []) if number < 2 else ([], ways)))
                if number == 1 and close_by(up, ways[0]):
                    up = climbs.way(way[0], way[-1], [], ways)
                # It has wider bends, which is worth some digging.
                if digging(self.hf, self.smooth(up)) < digging(self.hf, self.smooth(way)) + DIG_M * 2:
                    way = up
            if number == 1 and close_by(way, ways[0]):
                # One way up is enough. The second road leaves the first where the easy ground begins.
                through = False
            self.used.update(self.index(*spot) for spot in resample(way, self.cell))
            ways.append(way)
        if len(ways) >= 2 and through:
            ways = [ways[0][::-1] + ways[1][1:], *ways[2:]]
        lines: list[list[Point]] = []
        for number, way in enumerate(way for way in ways if len(way) >= 2):
            # Where two roads go the same way there is one road, and the other begins where it leaves.
            beside = [i for i, spot in enumerate(way) if gap_to(spot, ways[:number])[0] < self.cell * 0.75]
            last = max(beside, default=-1)
            if last >= 0:
                way = [gap_to(way[last], lines)[1], *way[last + 1:]]
            if number == 0 or sum(math.dist(a, b) for a, b in pairwise(way)) > ROAD_STEP_M * 4:
                lines.append(self.smooth(way))
        return lines[:count]

    def smooth(self, way: list[Point]) -> list[Point]:
        """Round the corners of a way, keeping to dry ground, with a point every few metres.

        Rounding makes a way shorter. One that winds up a hill keeps as much of its length as it needs.
        """
        found = self._rounded(way, ROUND)
        for passes in (12, 6, 3):
            if digging(self.hf, found) <= DIG_M:
                break
            found = min(found, self._rounded(way, passes), key=partial(digging, self.hf))
        return found

    def _rounded(self, way: list[Point], passes: int) -> list[Point]:
        line = resample(way, ROAD_STEP_M)
        for _ in range(passes):
            line = self._relaxed(line, 0.0)
        line = resample(line, ROAD_STEP_M)
        # A hairpin is as wide as a road needs to turn round in it.
        for _ in range(3):
            for _ in range(40):
                line = self._relaxed(line, ROAD_STEP_M / BEND_M)
            line = resample(line, ROAD_STEP_M)
        return line

    def _relaxed(self, line: list[Point], most: float) -> list[Point]:
        """The same line with every corner drawn in a little that turns more than ``most``, where the ground is dry."""
        turns = turns_of(line)
        return [line[0]] + [
            bent if turns[i] > most and self.hf.is_land(*bent, 1.0, over_rivers=True) else here
            for i, (before, here, after) in enumerate(zip(line, line[1:], line[2:], strict=False), 1)
            for bent in [((before[0] + 2 * here[0] + after[0]) / 4, (before[1] + 2 * here[1] + after[1]) / 4)]
        ] + [line[-1]]


class Climbs:
    """Ways up what is too steep to go straight up: across the slope, with a bend where it has to turn back."""

    # Every direction that leads from one place to another without passing a third.
    STEPS = [(dx, dy) for dx in range(-4, 5) for dy in range(-4, 5) if math.gcd(dx, dy) == 1]

    def __init__(self, hf: Heightfield) -> None:
        self.grid = Routes(hf, min(129, max(65, round(hf.size_m / 9) | 1)))
        grid, n = self.grid, self.grid.n
        # A road evens out the small humps, so it doesn't have to go round them.
        high = grid.heights
        grid.heights = [
            sum(high[iy * n + ix] for iy in range(max(0, i // n - 1), min(n, i // n + 2))
                for ix in range(max(0, i % n - 1), min(n, i % n + 2)))
            / ((min(n, i // n + 2) - max(0, i // n - 1)) * (min(n, i % n + 2) - max(0, i % n - 1)))
            for i in range(n * n)
        ]
        self.steps = [(dx, dy, math.hypot(dx, dy) * grid.cell, math.atan2(dy, dx)) for dx, dy in self.STEPS]

    def way(self, start: Point, end: Point, others: list[list[Point]], shared: list[list[Point]]) -> list[Point]:
        """The best way from ``start`` to ``end`` that keeps clear of ``others`` and goes along ``shared`` for as long
        as it can. A straight line where there is none."""
        grid, n, heights = self.grid, self.grid.n, self.grid.heights
        first, last = grid.nearest_dry(*start), grid.nearest_dry(*end)
        if first is None or last is None:
            return [start, end]
        taken = {index for other in others for spot in other for index in grid.around(*spot, grid.cell * 1.5)
                 if math.dist(spot, start) > grid.cell * 4}
        goal = grid.spot(last)
        along = {grid.index(*spot) for way in shared for spot in resample(way, grid.cell)}
        # Beside a road that it doesn't take, a way keeps its distance.
        taken |= {index for way in shared for spot in resample(way, grid.cell)
                  for index in grid.around(*spot, grid.cell * 1.5)} - along
        cost, came, heading = {first: 0.0}, dict[int, int](), dict[int, tuple[float, float]]()
        done = set[int]()
        queue = [(math.dist(grid.spot(first), goal), first)]
        while queue:
            at = heapq.heappop(queue)[1]
            if at == last:
                break
            if at in done:
                continue
            done.add(at)
            x, y, high, spent, came_by = at % n, at // n, heights[at], cost[at], heading.get(at)
            for dx, dy, length, way in self.steps:
                if not (0 <= x + dx < n and 0 <= y + dy < n):
                    continue
                to = at + dy * n + dx
                if to in done or not grid.dry[to]:
                    continue
                climb = (heights[to] - high) / length
                steep = abs(climb)
                if steep > 0.6:
                    continue
                step = length * (1.0 + (steep / 0.14) ** 2)
                if steep > CLIMB:
                    step *= 40 * (steep / CLIMB) ** 2
                # How far the ground between lies above or below the road.
                most = max(abs(dx), abs(dy))
                for k in range(1, most):
                    px, py = x + dx * k / most, y + dy * k / most
                    ix, iy = int(px), int(py)
                    a = heights[iy * n + ix]
                    b = heights[min(n - 1, iy + (py > iy)) * n + min(n - 1, ix + (px > ix))]
                    off = abs(a + (b - a) * (px - ix + py - iy) - high - (heights[to] - high) * k / most)
                    if off > 2.0:
                        step += (off - 2.0) ** 2 * 6
                    if not grid.dry[iy * n + ix]:
                        step += 500
                if came_by is not None:
                    turned = abs(math.remainder(way - came_by[0], math.tau))
                    # A bend needs room, and nobody builds one that isn't needed.
                    if turned > min(1.4, (length + came_by[1]) / 2 / BEND_M):
                        continue
                    step += 34.0 * turned * turned
                if grid.river[to]:
                    step += grid.cell * 5
                if grid.rim[to]:
                    step *= 4
                if to in taken:
                    step *= 4
                elif at in along and to in along:
                    step *= 0.1
                if spent + step < cost.get(to, math.inf):
                    cost[to], came[to], heading[to] = spent + step, at, (way, length)
                    heapq.heappush(queue, (spent + step + (0 if along else math.dist(grid.spot(to), goal)), to))
        if last not in came:
            return [start, end]
        path = [last]
        while path[-1] in came:
            path.append(came[path[-1]])
        return [start, *(grid.spot(i) for i in path[-2:0:-1]), end]


def close_by(one: list[Point], other: list[Point], apart: float = 16.0, start: float = 60.0) -> bool:
    """Whether two ways from one place come near each other again after they have left it."""
    far = [[spot for spot in resample(way, ROAD_STEP_M) if math.dist(spot, way[0]) > start] for way in (one, other)]
    return any(math.dist(a, b) < apart for a in far[0] for b in far[1])


def even(hf: Heightfield, line: list[Point], heights: list[float], decks: list[float] | None = None) -> list[float]:
    """The heights along a line, cut into the ground and piled up on it as little as it takes to climb no more than
    somebody can walk. The line never goes under its ``decks``."""
    # Where a road turns back on itself it is nearly flat, or its two arms would meet in a step.
    bends = [max(0.0, turn - 0.35) for turn in turns_of(line)]
    steps = [math.dist(a, b) * CLIMB * max(0.15, 1 - (bends[i] + bends[i + 1]) / 0.8)
             for i, (a, b) in enumerate(pairwise(line))]

    def spread(values: list[float], sign: int) -> list[float]:
        # How low or how high the line may lie, seen from every other place on it.
        out = list(values)
        for order in (range(1, len(out)), range(len(out) - 2, -1, -1)):
            for i in order:
                before = i - order.step
                out[i] = sign * max(sign * out[i], sign * out[before] - steps[min(i, before)])
        return out

    level = [(low + high) / 2 for low, high in zip(spread(heights, 1), spread(heights, -1), strict=True)]
    if decks and max(decks) > -math.inf:
        level = [max(a, b) for a, b in zip(level, spread(decks, 1), strict=True)]
    return level


def ramped(points: list[list[float]]) -> bool:
    """Lift what lies below a stretch of a road that is too steep to walk. True when something had to be lifted."""
    lifted = False
    for order in (pairwise(points), pairwise(points[::-1])):
        for high, low in order:
            least = high[1] - math.dist((high[0], high[2]), (low[0], low[2])) * STEEPEST * 0.97
            if low[1] < least - 0.02:
                low[1], lifted = round(least, 2), True
    return lifted


# How often the corners of a way are rounded, where the ground lets it.
ROUND = 26
# How tight a bend may be, from its middle.
BEND_M = 9.0
# How deep a road may be cut into a hill, or how high piled up, before another way is looked for.
DIG_M = 3.0


def digging(hf: Heightfield, line: list[Point]) -> float:
    """How far the ground has to go up or down at most, for somebody to walk along this line."""
    heights = [hf.height_at(x, z) for x, z in line]
    return max((abs(a - b) for a, b in zip(even(hf, line, heights), heights, strict=True)), default=0.0)


def turns_of(line: list[Point]) -> list[float]:
    """How much a line turns at each of its points, in radians."""
    ways = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in pairwise(line)]
    return [0.0, *(abs(math.remainder(b - a, math.tau)) for a, b in pairwise(ways)), 0.0][:len(line)]


def gap_to(spot: Point, lines: list[list[Point]]) -> tuple[float, Point]:
    """How far the nearest of some lines is from a spot, and where on it that is."""
    best = (math.inf, spot)
    for line in lines:
        for (ax, az), (bx, bz) in pairwise(line):
            dx, dz = bx - ax, bz - az
            t = clamp(((spot[0] - ax) * dx + (spot[1] - az) * dz) / max(1e-9, dx * dx + dz * dz), 0.0, 1.0)
            near = (ax + dx * t, az + dz * t)
            best = min(best, (math.dist(spot, near), near))
    return best


def resample(line: list[Point], step: float) -> list[Point]:
    """The same line with points ``step`` metres apart, ends kept."""
    length = sum(math.dist(a, b) for a, b in pairwise(line))
    count = max(1, round(length / step))
    if length <= 0:
        return line[:1]
    out, walked, target = [line[0]], 0.0, length / count
    for a, b in pairwise(line):
        piece = math.dist(a, b)
        while target <= walked + piece + 1e-9 and len(out) < count:
            t = (target - walked) / piece
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            target += length / count
        walked += piece
    return [*out, line[-1]]


def level_profile(hf: Heightfield, line: list[Point], lanes: Lanes | None = None) -> list[float]:
    """How high the road lies along ``line``: evened out, on a bridge over each river, never steeper than somebody
    can walk, and as high as the ``lanes`` that it crosses."""
    heights = [hf.height_at(x, z) for x, z in line]
    decks = []
    for x, z in line:
        clearance, level = hf.nearest_river(x, z)
        decks.append(level + DECK_M if clearance < 1.0 else -math.inf)
    for _ in range(4):
        heights = [
            max(deck, sum(heights[max(0, i - 1):i + 2]) / len(heights[max(0, i - 1):i + 2]))
            for i, deck in enumerate(decks)
        ]
    level = even(hf, line, heights, decks)
    if lanes:
        near = [lanes.nearest(x, z) for x, z in line]
        meets = {i: high - ROAD_LIFT_M for i, (gap, high) in enumerate(near) if gap < 2.0 and high > decks[i]}
        walked = [0.0, *accumulate(math.dist(a, b) for a, b in pairwise(line))]
        for i, height in enumerate(level):
            away = [(high, abs(walked[i] - walked[j]) * CLIMB) for j, high in meets.items()]
            least = max((high - room for high, room in away), default=height)
            most = min((high + room for high, room in away), default=height)
            level[i] = (least + most) / 2 if least > most else clamp(height, least, most)
    return [height + ROAD_LIFT_M for height in level]


def reshape(hf: Heightfield, wanted: dict[int, tuple[float, float]]) -> list[int]:
    """Move ground towards the height each spot wants, by its share, and return the spots moved.

    River beds, banks and shores stay as the water left them, and nothing goes under water.
    """
    n, half = hf.resolution, hf.size_m / 2
    cell = hf.size_m / (n - 1)
    moved = []
    for index, (share, height) in wanted.items():
        x, z = index % n * cell - half, index // n * cell - half
        if not hf.is_land(x, z, 0.6) or hf.nearest_river(x, z)[0] < cell * 2.2:
            continue
        for body in hf.water_bodies:
            if math.hypot(x - body["center"][0], z - body["center"][1]) < body["radius_m"] + cell * 2:
                height = max(height, body["level_m"] + 1.4)
        if hf.water_kind.startswith("sea"):
            height = max(height, hf.water_level_m + 0.8)
        old = hf.heights[index]
        hf.heights[index] = round(old + (height - old) * min(1.0, share), 2)
        moved.append(index)
    return moved


def ease(hf: Heightfield, x: float, z: float, reach: float, share: float) -> None:
    """Even out the ground of a settlement into one gentle slope, before anything is built on it."""
    n, half = hf.resolution, hf.size_m / 2
    cell = hf.size_m / (n - 1)
    spots = []
    for index, height in enumerate(hf.heights):
        px, pz = index % n * cell - half - x, index // n * cell - half - z
        away = math.hypot(px, pz)
        if away < reach * 1.5:
            spots.append((index, px, pz, away, height))
    core = [(px, pz, height) for index, px, pz, away, height in spots if away < reach and hf.is_land(px + x, pz + z)]
    if len(core) < 6:
        return
    # The plane that lies closest to the ground as it is.
    count = len(core)
    mx, mz, mh = (sum(spot[k] for spot in core) / count for k in range(3))
    xx = sum((px - mx) ** 2 for px, _, _ in core)
    zz = sum((pz - mz) ** 2 for _, pz, _ in core)
    xz = sum((px - mx) * (pz - mz) for px, pz, _ in core)
    xh = sum((px - mx) * (h - mh) for px, _, h in core)
    zh = sum((pz - mz) * (h - mh) for _, pz, h in core)
    det = max(1e-6, xx * zz - xz * xz)
    ax, az = (xh * zz - zh * xz) / det, (zh * xx - xh * xz) / det
    steep = math.hypot(ax, az)
    if steep > 0.09:  # no street or garden climbs more than this
        ax, az = ax * 0.09 / steep, az * 0.09 / steep
    reshape(hf, {
        index: (share * (1.0 - smoothstep(reach * 0.75, reach * 1.5, away)), mh + (px - mx) * ax + (pz - mz) * az)
        for index, px, pz, away, _ in spots
    })


def grade(
    hf: Heightfield,
    strips: Iterable[tuple[list[list[float]], float]],
    pads: Iterable[tuple[Rect, float]],
) -> None:
    """Fit the ground to what is built on it: to each road's surface, and level under each plot.

    River beds, banks and lake shores stay as the water left them.
    """
    n, half = hf.resolution, hf.size_m / 2
    cell = hf.size_m / (n - 1)
    wanted: dict[int, tuple[float, float]] = {}

    def ask(x: float, z: float, radius: float, at: Callable[[float, float], tuple[float, float]]) -> None:
        x0, x1 = (round(clamp((v + half) / cell, 0, n - 1)) for v in (x - radius, x + radius))
        z0, z1 = (round(clamp((v + half) / cell, 0, n - 1)) for v in (z - radius, z + radius))
        for iz in range(z0, z1 + 1):
            for ix in range(x0, x1 + 1):
                share, height = at(ix * cell - half, iz * cell - half)
                if share > wanted.get(iz * n + ix, (0.0, 0.0))[0]:
                    wanted[iz * n + ix] = share, height

    slope_m = max(6.0, cell * 1.8)
    for rect, height in pads:
        ask(rect.x, rect.z, math.hypot(rect.w, rect.d) / 2 + slope_m, lambda x, z, rect=rect, height=height: (
            1.0 - smoothstep(cell * 0.6, slope_m, rect.distance(x, z)), height))
    plots = set(wanted)

    def beside(x: float, z: float, a: list[float], b: list[float], flat: float) -> tuple[float, float]:
        dx, dz = b[0] - a[0], b[2] - a[2]
        t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / max(1e-9, dx * dx + dz * dz), 0.0, 1.0)
        aside = math.hypot(x - a[0] - t * dx, z - a[2] - t * dz)
        # A little more than a plot asks for, so that a road wins where they meet. Where two stretches of a road
        # ask for the same spot the nearer one has it, or a steep road would climb in steps.
        share = 1.01 * (1.0 - smoothstep(flat, flat + slope_m, aside)) - aside * 1e-4
        return share, a[1] + (b[1] - a[1]) * t - ROAD_LIFT_M

    for points, width in strips:
        flat = width / 2 + cell * 0.75
        for a, b in pairwise(points):
            reach = math.dist(a, b) / 2 + flat + slope_m
            ask((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, reach, partial(beside, a=a, b=b, flat=flat))

    for index in reshape(hf, wanted):
        share = wanted[index][0]
        if index in plots and share > 0.4 and hf.masks:
            # Lawns, not beach, round the houses by the water.
            hf.masks["grass"][index] = max(hf.masks["grass"][index], hf.masks["sand"][index])
            hf.masks["sand"][index] = 0


def street_lots(
    line: list[Point], middle: Point, width: float, rng: random.Random
) -> Iterator[tuple[float, float, float, float, float]]:
    """Places along a road, nearest ``middle`` first: a point on it, the way off it, its half width."""
    spots = []
    for (ax, az), (bx, bz) in pairwise(line):
        length = math.hypot(bx - ax, bz - az) or 1.0
        for t in (0.25, 0.75):
            x, z = ax + (bx - ax) * t, az + (bz - az) * t
            for side in (-1, 1):
                nx, nz = -(bz - az) / length * side, (bx - ax) / length * side
                spots.append((math.dist((x, z), middle) + rng.uniform(0, 14), x, z, nx, nz))
    for _, x, z, nx, nz in sorted(spots):
        yield x, z, nx, nz, width / 2


@dataclass(frozen=True)
class Planted:
    x: float
    z: float
    # 0 at a grove's edge or on its own, 1 deep inside a grove.
    depth: float


def groves(
    hf: Heightfield,
    count: int,
    spacing: float,
    seed: int,
    focus: Point,
    allowed: Callable[[float, float], bool],
    liking: Callable[[float, float], float] = lambda x, z: 0.0,
) -> list[Planted]:
    """Places for ``count`` trees in groves with clearings: close inside, thin at the edge.

    The groves fill the likeliest ground first, and ``focus`` is where they matter most.
    """
    rng = random.Random(f"{seed}:groves")
    half = hf.size_m / 2 * 0.97
    steps = max(4, int(2 * half / spacing))
    found: list[tuple[float, float, float]] = []
    offset = seed % 997 * 0.37
    # On a land of more than a kilometre the woods lie all over it, not round one spot.
    pull = 1.1 * min(1.0, 1000 / hf.size_m) ** 2
    for iz in range(steps):
        for ix in range(steps):
            # Every other row is shifted, and every tree a little off its place.
            x = -half + (ix + 0.5 + 0.5 * (iz % 2) + rng.uniform(-0.38, 0.38)) * spacing
            z = -half + (iz + 0.5 + rng.uniform(-0.38, 0.38)) * spacing
            if abs(x) > half or abs(z) > half:
                continue
            grove = perlin(x / 118 + offset, z / 118 - offset, seed + 71)
            grove += 0.35 * perlin(x / 41 - offset, z / 41 + offset, seed + 72)
            clearing = perlin(x / 63 + offset, z / 63 + offset, seed + 73)
            grove -= 1.2 * max(0.0, clearing - 0.24)
            grove -= pull * math.dist((x, z), focus) / hf.size_m
            found.append((grove + liking(x, z), x, z))
    found.sort(reverse=True)
    # The best ground, a little more of it than there are trees, so that the edge can thin out.
    inside: list[tuple[float, float, float]] = []
    target = int(count * 1.28) + 4
    for spot in found:
        if len(inside) >= target:
            break
        if allowed(spot[1], spot[2]):
            inside.append(spot)
    if not inside:
        return []
    edge = inside[-1][0]
    span = max(0.12, (inside[0][0] - edge) * 0.55)
    planted, spare = [], []
    for score, x, z in inside:
        depth = clamp((score - edge) / span, 0.0, 1.0)
        (planted if rng.random() < 0.45 + 0.75 * depth else spare).append(Planted(x, z, depth))
    # Trees that stand on their own carry the woods out into the open.
    lone = [Planted(x, z, 0.0) for score, x, z in found if score < edge - 0.02]
    rng.shuffle(lone)
    lone = [tree for tree in lone[:count] if allowed(tree.x, tree.z)][:max(1, count // 14)]
    planted = lone + planted
    if len(planted) < count:
        planted += spare[:count - len(planted)]
    return planted[:count]


def lookout(hf: Heightfield, clear: Callable[[float, float], bool]) -> Point | None:
    """An open rise near the middle, where one great tree is seen from all around."""
    best, best_score = None, -math.inf
    relief = max(1.0, hf.max_height_m - hf.min_height_m)
    for iz in range(27):
        for ix in range(27):
            x, z = (ix / 26 - 0.5) * hf.size_m * 0.6, (iz / 26 - 0.5) * hf.size_m * 0.6
            if not clear(x, z):
                continue
            here = hf.height_at(x, z)
            around = [hf.height_at(px, pz) for px, pz in ring(x, z, 45)]
            rise = here - sum(around) / len(around)
            score = clamp(rise / 10, -0.6, 0.6) - 1.6 * hf.slope(x, z) - math.hypot(x, z) / hf.size_m
            score += 0.25 * (here - hf.min_height_m) / relief
            # Water beside it makes the view.
            score += 0.12 * sum(not hf.is_land(px, pz, 0.2) for px, pz in (*ring(x, z, 45), *ring(x, z, 75))[::2])
            if score > best_score:
                best, best_score = (x, z), score
    return best
