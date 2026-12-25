"""Joining maps: what someone made on a floor becomes part of its master.

``join`` takes the master as it was made and every floor that is in it, and works out the one
world they make together. It never changes what it is given, so the same floors always give the
same world, and a newer version of a floor simply takes the place of the older one.

The land meets along a wandering line (``seam``). Rivers that the line cuts find their way on,
roads that end at it are led to each other, and everything that stands on the ground goes up or
down with it. What the master had where the floor lies makes room.
"""

from __future__ import annotations

import base64
import copy
import heapq
import math
import random
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

from app.engines import blockout, layout, rivers
from app.engines.landforms import refine
from app.engines.noise import clamp, noise_grid, smoothstep, value_noise
from app.engines.seam import WANDER_M, Held, Place, Point, Seam, blend, foothills, lay_seam
from app.engines.terrain import MASK_NAMES, Heightfield, covers

# Points along one side of a joined world, at most, and how far apart they may be before there are more.
MOST_POINTS = 513
COARSE_M = 3.3
# A road or river within this of the floor's edge was cut off there and wants to go on.
CUT_M = 16.0
# Snow thins out over about this much ground from the line.
SNOW_FADE_M = 62.0
# How far from the line woods grow on a floor's foothills.
WOODS_M = 190.0
# How many trees of a floor's own kind they get at most.
MOST_WOODS = 170
# How far from its bank the land beside a river is kept from lying far below the water.
SHOULDER_M = 60.0


@dataclass
class Floor:
    """One floor as it goes into the master: its number, its name, its place and its world."""

    number: int
    name: str
    place: Place
    preview: dict[str, Any]

    @property
    def tag(self) -> str:
        """What the ids of everything from this floor begin with."""
        return f"f{self.number}_"


def field_of(preview: dict[str, Any]) -> Heightfield:
    """The land of a saved world, to ask and to change."""
    terrain, water = preview["terrain"], preview.get("water") or {}
    masks = {name: list(base64.b64decode(raw)) for name, raw in (terrain.get("masks") or {}).items()}
    return Heightfield(
        resolution=terrain["resolution"], size_m=float(terrain["size_m"]), heights=list(terrain["heights"]),
        water_level_m=float(terrain.get("water_level_m") or 0.0), water_visible=bool(water.get("visible")),
        seed=int(terrain.get("seed") or 0), preset=str(terrain.get("preset") or ""),
        min_height_m=min(terrain["heights"]), max_height_m=max(terrain["heights"]),
        water_kind=str(water.get("kind") or "none"), water_bodies=copy.deepcopy(water.get("bodies") or []),
        rivers=copy.deepcopy(preview.get("rivers") or []), masks=masks,
    )


def joined_grid(resolution: int, size_m: float) -> int:
    """How many points a master needs so that its floors keep their detail."""
    while size_m / (resolution - 1) > COARSE_M and resolution * 2 - 1 <= MOST_POINTS:
        resolution = resolution * 2 - 1
    return resolution


def _finer(field_: Heightfield) -> Heightfield:
    """The master's land with enough points for what comes into it."""
    n, target = field_.resolution, joined_grid(field_.resolution, field_.size_m)
    if target == n:
        return field_
    heights = [round(height, 2) for height in refine(field_.heights, n, target)]
    masks = {name: [int(clamp(round(value), 0, 255)) for value in refine(list(map(float, mask)), n, target)]
             for name, mask in field_.masks.items()}
    return Heightfield(
        resolution=target, size_m=field_.size_m, heights=heights, water_level_m=field_.water_level_m,
        water_visible=field_.water_visible, seed=field_.seed, preset=field_.preset, water_kind=field_.water_kind,
        water_bodies=field_.water_bodies, rivers=field_.rivers, masks=masks,
    )


def has_sea(land: Heightfield) -> bool:
    return land.water_visible and land.water_kind.startswith("sea")


# --------------------------------------------------------------- rivers
@dataclass(eq=False)
class Flow:
    """A river on its way through the joined world, from its source down."""

    id: str
    label: str
    points: list[list[float]]
    widths: list[float]
    # The width its bed has beyond the water, from the grid it was made on.
    spare: float
    owner: str = ""
    # Whether the line cut it here, so that its water comes from, or goes to, somewhere else.
    cut_above: bool = False
    cut_below: bool = False
    # The river it ends in, and which points are new and have no level yet.
    into: Flow | None = None
    new: set[int] = field(default_factory=set)
    rest: dict[str, Any] = field(default_factory=dict)


def _runs(points: list[Any], keep: Callable[[Any], bool]) -> list[tuple[int, int]]:
    """The stretches of a line that are kept, as first and last index."""
    runs: list[tuple[int, int]] = []
    start = None
    for i, point in enumerate(points):
        if keep(point):
            start = i if start is None else start
        elif start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, len(points) - 1))
    return [run for run in runs if run[1] - run[0] >= 1]


def _flow(river: dict[str, Any], points: list[list[float]], spare: float, owner: str, tag: str = "") -> Flow:
    widths = [float(w) for w in river.get("widths_m") or [river["width_m"]] * len(points)]
    known = ("id", "label", "points", "widths_m", "width_m", "length_m", "flow_direction", "flow")
    return Flow(tag + river["id"], river.get("label") or "River", points, widths, spare, owner,
                rest={key: value for key, value in river.items() if key not in known})


def _clip(flow: Flow, keep: Callable[[Any], bool]) -> list[Flow]:
    """The parts of a river that stay, each knowing where it was cut."""
    pieces = []
    runs = _runs(flow.points, keep)
    for k, (first, last) in enumerate(runs):
        pieces.append(Flow(
            flow.id if k == 0 else f"{flow.id}_{k + 1}", flow.label, flow.points[first:last + 1],
            flow.widths[first:last + 1], flow.spare, flow.owner, cut_above=flow.cut_above if first == 0 else True,
            cut_below=flow.cut_below if last == len(flow.points) - 1 else True, rest=flow.rest))
    return pieces


class Ways:
    """The easiest ways for water over the land, on every second or third of its points."""

    def __init__(self, land: Heightfield, blocked: Iterable[Held]) -> None:
        self.land = land
        self.step = max(1, round(8.5 / (land.size_m / (land.resolution - 1))))
        self.n = (land.resolution - 1) // self.step + 1
        self.cell = land.size_m / (land.resolution - 1) * self.step
        self.half = land.size_m / 2
        self.heights = [land.heights[iz * self.step * land.resolution + ix * self.step]
                        for iz in range(self.n) for ix in range(self.n)]
        # A little harder here and easier there, so that water doesn't run straight over a plain.
        rough = noise_grid(self.n, land.size_m / 130, land.seed + 31)
        self.rough = [1.0 + 1.1 * max(0.0, value + 0.3) for value in rough]
        self.dear: dict[int, float] = {}
        for x, z, radius, _ in blocked:
            for iz in range(max(0, int((z - radius + self.half) / self.cell)),
                            min(self.n - 1, int((z + radius + self.half) / self.cell) + 1) + 1):
                for ix in range(max(0, int((x - radius + self.half) / self.cell)),
                                min(self.n - 1, int((x + radius + self.half) / self.cell) + 1) + 1):
                    if math.hypot(ix * self.cell - self.half - x, iz * self.cell - self.half - z) < radius:
                        self.dear[iz * self.n + ix] = 14.0

    def index(self, x: float, z: float) -> int:
        ix = round(clamp((x + self.half) / self.cell, 0, self.n - 1))
        return round(clamp((z + self.half) / self.cell, 0, self.n - 1)) * self.n + ix

    def spot(self, index: int) -> Point:
        return index % self.n * self.cell - self.half, index // self.n * self.cell - self.half

    def find(
        self, start: Point, level: float, goals: dict[int, float], ends: set[int], own: set[int]
    ) -> tuple[int, list[Point]] | None:
        """The way from ``start``, where the water stands at ``level``, to the best goal. Goals say what they cost.

        Water that has got to one of ``ends`` stays there, and it doesn't turn back beside its ``own`` way.
        """
        first, n = self.index(*start), self.n
        cost, came = {first: 0.0}, {}
        queue = [(0.0, first)]
        best, best_cost = None, math.inf
        while queue:
            spent, at = heapq.heappop(queue)
            if spent >= best_cost:
                break
            if spent > cost[at]:
                continue
            if at in goals and spent + goals[at] < best_cost:
                best, best_cost = at, spent + goals[at]
            if at in ends and at != first:
                continue
            x, y = at % n, at // n
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                if not (0 <= x + dx < n and 0 <= y + dy < n):
                    continue
                to = at + dy * n + dx
                # Digging a gorge costs more the deeper it is. Low ground is where water goes by itself.
                over = self.heights[to] - level
                step = (1.4142 if dx and dy else 1.0) * self.cell * (
                    1.0 + min(60.0, (max(0.0, over) / 3.0) ** 2) + clamp(over, -20.0, 0.0) * 0.012)
                step *= self.rough[to] * self.dear.get(to, 1.0) * (12.0 if to in own else 1.0)
                if spent + step < cost.get(to, math.inf):
                    cost[to], came[to] = spent + step, at
                    heapq.heappush(queue, (spent + step, to))
        if best is None:
            return None
        path = [best]
        while path[-1] in came:
            path.append(came[path[-1]])
        return best, [self.spot(i) for i in reversed(path)]


def _lead_on(land: Heightfield, flows: list[Flow], blocked: list[Held], seam: Seam, tag: str) -> None:
    """Give every river that was cut a way on: into the next one, a lake, the sea, or off the map."""
    ways = Ways(land, blocked)
    n = ways.n
    still: dict[int, float] = {}
    for index, height in enumerate(ways.heights):
        x, z = ways.spot(index)
        if has_sea(land) and height <= land.water_level_m - 0.3:
            still[index] = land.water_level_m
        for body in land.water_bodies:
            if height <= body["level_m"] - 0.3 and covers(body, x, z):
                still[index] = max(still.get(index, -math.inf), body["level_m"])
    rim = [i for i in range(n * n) if i % n in (0, n - 1) or i // n in (0, n - 1)]

    def feeds(flow: Flow, other: Flow) -> bool:
        """Whether ``flow``'s water ends up in ``other``."""
        while flow.into is not None and flow is not other:
            flow = flow.into
        return flow is other

    for flow in sorted([flow for flow in flows if flow.cut_below], key=lambda flow: -flow.widths[-1]):
        if flow not in flows or not flow.cut_below:
            continue
        x, level, z = flow.points[-1]
        goals: dict[int, float] = {}
        meets: dict[int, tuple[Flow, int]] = {}

        def offer(index: int, extra: float, there: float,
                  level: float = level, goals: dict[int, float] = goals) -> bool:
            # Water can't climb: what lies higher has to be dug down.
            extra += max(0.0, there - level) * 45.0
            if extra < goals.get(index, math.inf):
                goals[index] = extra
                return True
            return False

        ends = set(still)
        for index, there in still.items():
            offer(index, 0.0, there)
        for index in rim:
            offer(index, 160.0, ways.heights[index] - 1.0)
        for other in flows:
            if other is flow or feeds(other, flow):
                continue
            for k, point in enumerate(other.points):
                head = k == 0 and other.cut_above
                index = ways.index(point[0], point[2])
                if offer(index, 0.0 if head else 25.0, point[1]):
                    meets[index] = other, k
                if not head:
                    ends.add(index)
        own: set[int] = set()
        for point in flow.points[:-3]:
            at = ways.index(point[0], point[2])
            own |= {at + dy * n + dx for dy in range(-3, 4) for dx in range(-3, 4)}
        if flow.owner == tag:  # it leaves the floor and doesn't come back
            own |= {i for i in range(n * n) if seam.at(*ways.spot(i)) > 14}
        found = ways.find((x, z), level, goals, ends, own)
        if found is None:
            continue
        end, path = found
        other, k = meets.get(end, (None, 0)) if goals.get(end) is not None else (None, 0)
        here = [(point[0], point[2]) for point in flow.points]
        if other is not None:
            path[-1] = (other.points[k][0], other.points[k][2])
        line = _bend([*here[-4:-1], (x, z), *path[1:]], ways.cell)
        # The new stretch starts where the old one is still itself.
        kept = max(1, len(here) - 3)
        extra_points = [[px, 0.0, pz] for px, pz in line[1:]] if len(here) > 3 else [
            [px, 0.0, pz] for px, pz in line[len(here):]]
        flow.points = flow.points[:kept] + extra_points
        width = flow.widths[-1]
        flow.widths = flow.widths[:kept] + [width] * len(extra_points)
        flow.new = {i for i in flow.new if i < kept} | set(range(kept, len(flow.points)))
        flow.cut_below = False
        if other is not None and k == 0 and other.cut_above:
            # One river from here on.
            start = len(flow.points)
            flow.points += other.points[1:]
            flow.widths += [max(w, 0.0) for w in other.widths[1:]]
            flow.new |= {start + i - 1 for i in other.new if i}
            flow.cut_below, flow.into = other.cut_below, other.into
            if other.owner != flow.owner and len(other.points) > kept:
                flow.id, flow.label = other.id, other.label
            for third in flows:
                if third.into is other:
                    third.into = flow
            flows.remove(other)
            _even_widths(flow, start)
        elif other is not None:
            flow.into = other


def _even_widths(flow: Flow, at: int) -> None:
    """Let a river's width change slowly where two of different widths became one."""
    for _ in range(12):
        for i in range(max(1, at - 14), min(len(flow.widths) - 1, at + 14)):
            flow.widths[i] = (flow.widths[i - 1] + 2 * flow.widths[i] + flow.widths[i + 1]) / 4


def _bend(line: list[Point], step: float) -> list[Point]:
    """A path over a grid as a river's line: rounded, with a point every few metres. The ends stay."""
    line = layout.resample(line, step)
    line = rivers._smooth(line, 9)
    if len(line) > 8:
        line = rivers._wander(line, 11.0, round(abs(line[0][0]) + abs(line[0][1])))
    return line


def _settle_levels(land: Heightfield, flow: Flow, ends_at: float | None) -> None:
    """The water's height along a river: never above its banks, and never higher than upstream."""
    cell = land.size_m / (land.resolution - 1)
    level = math.inf
    levels = []
    points = flow.points
    for k, (x, own, z) in enumerate(points):
        if k in flow.new:
            before, after = points[max(0, k - 1)], points[min(len(points) - 1, k + 1)]
            dx, dz = after[0] - before[0], after[2] - before[2]
            length = math.hypot(dx, dz) or 1.0
            aside = flow.widths[k] / 2 + cell * 0.5
            nx, nz = -dz / length * aside, dx / length * aside
            own = min(land.height_at(x, z), land.height_at(x + nx, z + nz), land.height_at(x - nx, z - nz)
                      ) - rivers.BANK_M
        level = min(level, own)
        if ends_at is not None:
            level = max(level, ends_at)
        levels.append(level)
    if ends_at is not None:
        levels[-1] = ends_at
    if flow.new:
        for _ in range(5):
            between = ((a + 2 * b + c) / 4 for a, b, c in zip(levels, levels[1:], levels[2:], strict=False))
            levels = [levels[0], *between, levels[-1]]
    for point, level in zip(points, levels, strict=True):
        point[1] = level


def _shoulders(land: Heightfield, flows: list[Flow], dry: Iterable[int], homes: list[Held]) -> None:
    """Fill the land beside a river that was left lower than its water, so no river runs on top of a thin wall.

    The points ``dry`` belong to water and stay. The ground falls away gently from the bank, except at a home.
    """
    n, heights, half = land.resolution, land.heights, land.size_m / 2
    cell, skip = land.size_m / (n - 1), set(dry)
    raised: dict[int, float] = {}
    for flow in flows:
        for (x, level, z), width in zip(flow.points, flow.widths, strict=True):
            reach = width / 2 + SHOULDER_M
            rows, columns = (range(max(0, math.ceil((v - reach + half) / cell)),
                                   min(n - 1, int((v + reach + half) / cell)) + 1) for v in (z, x))
            for iz in rows:
                for ix in columns:
                    index = iz * n + ix
                    away = math.hypot(ix * cell - half - x, iz * cell - half - z) - width / 2
                    if away <= 0 or away > SHOULDER_M or index in skip:
                        continue
                    height = level + rivers.BANK_M - max(0.0, away - 6.0) * 0.2 - (away / 24) ** 2
                    if height > heights[index] and height > raised.get(index, -math.inf):
                        raised[index] = height
    for index, height in raised.items():
        x, z = index % n * cell - half, index // n * cell - half
        free = min((smoothstep(radius, radius + 18, math.hypot(x - hx, z - hz)) for hx, hz, radius, _ in homes),
                   default=1.0)
        heights[index] = round(heights[index] + (height - heights[index]) * free, 2)


def _dig_all(land: Heightfield, flows: list[Flow], homes: list[Held]) -> None:
    """Shape the ground to every river of the joined world, the ones that others run into first."""
    n, size, heights = land.resolution, land.size_m, land.heights
    cell = size / (n - 1)
    flooded = {i for i, height in enumerate(heights) if has_sea(land) and height <= land.water_level_m}
    half = size / 2
    for body in land.water_bodies:
        reach = body["radius_m"] + cell
        columns = range(max(0, int((body["center"][0] - reach + half) / cell)),
                        min(n - 1, int((body["center"][0] + reach + half) / cell) + 1) + 1)
        for iz in range(max(0, int((body["center"][1] - reach + half) / cell)),
                        min(n - 1, int((body["center"][1] + reach + half) / cell) + 1) + 1):
            for ix in columns:
                if heights[iz * n + ix] <= body["level_m"] and covers(body, ix * cell - half, iz * cell - half):
                    flooded.add(iz * n + ix)
    wet: dict[int, float] = {}
    done: list[Flow] = []
    waiting = list(flows)
    while waiting:
        ready = [flow for flow in waiting if flow.into is None or flow.into in done] or waiting[:1]
        for flow in ready:
            x, _, z = flow.points[-1]
            ends_at = None
            if flow.into is not None:
                ends_at = min(flow.into.points, key=lambda p, x=x, z=z: (p[0] - x) ** 2 + (p[2] - z) ** 2)[1]
            else:
                levels = [body["level_m"] for body in land.water_bodies
                          if land.height_at(x, z) <= body["level_m"] + 0.3 and covers(body, x, z)]
                if has_sea(land) and land.height_at(x, z) <= land.water_level_m + 0.3:
                    levels.append(land.water_level_m)
                ends_at = max(levels, default=None)
            _settle_levels(land, flow, ends_at)
            if flow.cut_above:
                _spring(flow)
            beds = [max(2.2 * cell, width - flow.spare) for width in flow.widths]
            rivers.dig(heights, n, size, [(p[0], p[2]) for p in flow.points], [p[1] for p in flow.points], beds, wet,
                       flooded)
            done.append(flow)
            waiting.remove(flow)
    _shoulders(land, flows, flooded | wet.keys(), homes)
    for flow in flows:
        flow.points = [[round(value, 2) for value in point] for point in flow.points]
        rivers.clear_the_line(heights, n, size, flow.points)


def _spring(flow: Flow) -> None:
    """A river whose upper part made room for the floor starts small."""
    walked = 0.0
    for k in range(len(flow.points)):
        if k:
            walked += math.hypot(flow.points[k][0] - flow.points[k - 1][0], flow.points[k][2] - flow.points[k - 1][2])
        if walked > rivers.SPRING_M:
            break
        flow.widths[k] = round(max(2.4, flow.widths[k] * (0.2 + 0.8 * smoothstep(0.0, rivers.SPRING_M, walked))), 1)


def _described(flow: Flow) -> dict[str, Any]:
    first, last = flow.points[0], flow.points[-1]
    length = math.hypot(last[0] - first[0], last[2] - first[2]) or 1.0
    widths = [round(width, 1) for width in flow.widths]
    return {
        "id": flow.id, "label": flow.label, "width_m": max(widths), "widths_m": widths, "points": flow.points,
        "flow": "downhill",
        "flow_direction": [round((last[0] - first[0]) / length, 3), round((last[2] - first[2]) / length, 3)],
        "length_m": round(sum(math.hypot(b[0] - a[0], b[2] - a[2]) for a, b in pairwise(flow.points)), 1),
        **flow.rest,
    }


# --------------------------------------------------------------- roads
class Roads:
    """The roads of the joined world, while the ones that were cut are led to each other."""

    def __init__(self, land: Heightfield, seam: Seam, floor: Floor, homes: list[Held]) -> None:
        self.land, self.seam, self.floor = land, seam, floor
        self.ways = layout.Routes(land, 97)
        for x, z, radius, _ in homes:
            self.ways.dear |= {index: 9.0 for index in self.ways.around(x, z, radius)}
        # Which of each road's points are new, and which ends want to go on.
        self.all: list[dict[str, Any]] = []
        # Which points of each road are new, and under which the ground went up or down.
        self.new: dict[int, set[int]] = {}
        self.shifted: dict[int, set[int]] = {}
        self.ends: list[tuple[int, int]] = []

    def add(self, road: dict[str, Any], own: bool, first_cut: bool, last_cut: bool, shifts: list[float]) -> None:
        """One more road. ``shifts`` says how far the ground under each of its points went up or down."""
        self.all.append(road | {"own": own})
        key = len(self.all) - 1
        self.new[key] = set()
        self.shifted[key] = {i for i, shift in enumerate(shifts) if abs(shift) > 0.15}
        self.ends += [(key, end) for end, cut in ((0, first_cut), (-1, last_cut)) if cut]

    def _spot(self, end: tuple[int, int]) -> Point:
        point = self.all[end[0]]["points"][end[1]]
        return point[0], point[2]

    def _heading(self, end: tuple[int, int]) -> Point:
        """The way a road was going where it was cut."""
        points = self.all[end[0]]["points"]
        points = points if end[1] == -1 else points[::-1]
        back = points[max(0, len(points) - 5)]
        dx, dz = points[-1][0] - back[0], points[-1][2] - back[2]
        length = math.hypot(dx, dz) or 1.0
        return dx / length, dz / length

    def _ahead(self, end: tuple[int, int], spot: Point) -> float:
        """1 for a place straight ahead of a cut road, -1 for one behind it."""
        x, z = self._spot(end)
        dx, dz = spot[0] - x, spot[1] - z
        hx, hz = self._heading(end)
        return (dx * hx + dz * hz) / (math.hypot(dx, dz) or 1.0)

    def _spread(self, end: tuple[int, int], start: int) -> tuple[dict[int, float], dict[int, int]]:
        """What every place costs from this end, for a road that goes on and doesn't turn back beside itself."""
        dear = self.ways.dear
        points = self.all[end[0]]["points"]
        points = points[:-2] if end[1] == -1 else points[2:]
        beside = {index for x, _, z in points for index in self.ways.around(x, z, 45.0)}
        beside |= {index for index in self.ways.around(*self._spot(end), 90.0)
                   if index != start and self._ahead(end, self.ways.spot(index)) < -0.2}
        self.ways.dear = dear | {index: 7.0 for index in beside}
        try:
            return self.ways.spread(start)
        finally:
            self.ways.dear = dear

    def lead_on(self) -> None:
        """Join the ends that were cut: the floor's with the master's, then with any road, then off the map."""
        spreads = {}
        for end in self.ends:
            start = self.ways.nearest_dry(*self._spot(end))
            if start is not None:
                spreads[end] = self._spread(end, start)
        reach = max(320.0, self.floor.place.size_m * 1.5)
        pairs = []
        for i, a in enumerate(self.ends):
            for b in self.ends[i + 1:]:
                if a[0] == b[0] or a not in spreads or b not in spreads:
                    continue
                to = self.ways.nearest_dry(*self._spot(b))
                cost = spreads[a][0].get(to, math.inf)
                ours, theirs = self.all[a[0]]["own"], self.all[b[0]]["own"]
                if ours and theirs:
                    continue
                # Two ends of the master's own road meet through the floor only when nothing else is near.
                pairs.append((cost * (1.0 if ours != theirs else 3.0), a, b))
        joined: set[tuple[int, int]] = set()
        for cost, a, b in sorted(pairs, key=lambda pair: (pair[0], pair[1], pair[2])):
            if cost > reach * 2.2 or a in joined or b in joined:
                continue
            path = self._path(spreads[a][1], self._spot(a), self._spot(b))
            if path:
                joined |= {a, b}
                self._extend(a, path, b)
        for end in self.ends:
            if end in joined or end not in spreads:
                continue
            cost, came = spreads[end]
            target = self._nearest_road(end, cost, reach)
            if target is None and self.all[end[0]]["own"]:
                n = self.ways.n
                rim = [i for i in cost if i % n in (0, n - 1) or i // n in (0, n - 1)]
                off = min(rim, key=lambda i: (cost[i] * (1.7 - self._ahead(end, self.ways.spot(i))), i), default=None)
                # Down a cliff no road goes on. It ends where the view begins.
                if off is not None and cost[off] < 3.2 * math.dist(self._spot(end), self.ways.spot(off)):
                    target = self.ways.spot(off)
            path = self._path(came, self._spot(end), target) if target else None
            if path:
                self._extend(end, path, None)

    def _nearest_road(self, end: tuple[int, int], cost: dict[int, float], reach: float) -> Point | None:
        """The point of another road that is easiest to get to."""
        best, found = reach, None
        for key, road in enumerate(self.all):
            if key == end[0]:
                continue
            for point in road["points"][1:-1]:
                spent = cost.get(self.ways.index(point[0], point[2]), math.inf)
                spent *= 1.5 - 0.5 * self._ahead(end, (point[0], point[2]))
                if spent < best:
                    best, found = spent, (point[0], point[2])
        return found

    def _path(self, came: dict[int, int], start: Point, end: Point) -> list[Point] | None:
        to = self.ways.nearest_dry(*end)
        if to is None:
            return None
        path = [to]
        while path[-1] in came:
            path.append(came[path[-1]])
        middle = [self.ways.spot(i) for i in reversed(path)]
        # Grid points beside the two ends would make the road double back.
        while middle and math.dist(middle[0], start) < self.ways.cell * 0.8:
            middle.pop(0)
        while middle and math.dist(middle[-1], end) < self.ways.cell * 0.8:
            middle.pop()
        return [start, *middle, end]

    def _extend(self, end: tuple[int, int], path: list[Point], other: tuple[int, int] | None) -> None:
        """Lay new road from one end along a path. The old roads' own direction bends into it."""
        key, side = end
        road = self.all[key]
        points = road["points"] if side == -1 else road["points"][::-1]
        lead = [(p[0], p[2]) for p in points[-4:-1]]
        tail: list[Point] = []
        if other is not None:
            theirs = self.all[other[0]]["points"]
            theirs = theirs if other[1] == 0 else theirs[::-1]
            tail = [(p[0], p[2]) for p in theirs[1:3]]
        line = self.ways.smooth([*lead, *path, *tail])
        if tail:  # it ends on the other road, a few metres in
            last = min(range(len(line)), key=lambda i: math.dist(line[i], path[-1]))
            line = [*line[:last], path[-1]]
        kept = points[:max(1, len(points) - 4)] if len(points) > 4 else []
        added = [[x, 0.0, z] for x, z in (line if not kept else line[1:])]
        old, points = len(points), kept + added
        # Counted from the end that stays, whichever way the road runs.
        for marks, more in ((self.new, set(range(len(kept), len(points)))), (self.shifted, set())):
            stay = {old - 1 - i if side == 0 else i for i in marks[key]}
            marked = {i for i in stay if i < len(kept)} | more
            marks[key] = {len(points) - 1 - i for i in marked} if side == 0 else marked
        road["points"] = points[::-1] if side == 0 else points

    def _meetings(self, moving: dict[int, set[int]]) -> list[tuple[tuple[int, int], tuple[int, int]]]:
        """Where a road that moves lies on another one at another height: a point of each, which have to meet."""
        found = []
        for one, touched in moving.items():
            for other, road in enumerate(self.all):
                if other == one or not touched:
                    continue
                reach = max(5.0, (self.all[one]["width_m"] + road["width_m"]) / 2)
                for i in touched:
                    x, y, z = self.all[one]["points"][i]
                    away, j = min((math.hypot(p[0] - x, p[2] - z), j) for j, p in enumerate(road["points"]))
                    # Beside a point of a sloping road the road is a little higher or lower than there.
                    beside = [road["points"][k][1] for k in (j - 1, j, j + 1) if 0 <= k < len(road["points"])]
                    apart = max(min(beside) - y, y - max(beside))
                    if away < reach and apart > 0.5 and not (other < one and j in moving[other]):
                        found.append(((one, i), (other, j)))
        # The road that is met gives way too, over a few points on either side.
        for _, (other, j) in found:
            moving[other] |= {k for k in range(j - 4, j + 5) if 0 <= k < len(self.all[other]["points"])}
        return found

    def lay(self) -> list[dict[str, Any]]:
        """Set every road that changed on the ground, and shape the ground to it."""
        changed = []
        heights: dict[int, list[float]] = {}
        moving: dict[int, set[int]] = {}
        for key, road in enumerate(self.all):
            fresh, near = self.new[key], self.shifted[key]
            if fresh:
                level = layout.level_profile(self.land, [(p[0], p[2]) for p in road["points"]])
                for i in fresh:
                    road["points"][i][1] = level[i]
            heights[key] = [p[1] for p in road["points"]]
            moving[key] = {j for i in fresh | near for j in range(i - 3, i + 4) if 0 <= j < len(road["points"])}
        meetings = self._meetings(moving)
        for _ in range(16 if meetings else 3):
            for key, touched in moving.items():
                line = heights[key]
                heights[key] = [sum(line[max(0, i - 1):i + 2]) / len(line[max(0, i - 1):i + 2]) if i in touched else h
                                for i, h in enumerate(line)]
            for (one, i), (other, j) in meetings:
                a, b = i in moving[one], j in moving[other]
                mine, theirs = heights[one][i], heights[other][j]
                level = (mine + theirs) / 2 if a and b else theirs if a else mine
                heights[one][i] = heights[other][j] = level
        for key, road in enumerate(self.all):
            touched = moving[key]
            if not touched:
                continue
            for i, (point, height) in enumerate(zip(road["points"], heights[key], strict=True)):
                clearance, water = self.land.nearest_river(point[0], point[2])
                point[1] = max(height, water + layout.DECK_M) if clearance < 1.0 and i in touched else height
            for first, last in _runs(list(range(len(road["points"]))), lambda i, touched=touched: i in touched):
                changed.append((road["points"][first:last + 1], road["width_m"]))
        if changed:
            layout.grade(self.land, changed, [])
        for road in self.all:
            for point in road["points"]:
                point[:] = [round(point[0], 2), round(max(point[1], self.land.height_at(point[0], point[2]) + 0.15), 2),
                            round(point[2], 2)]
        return [{key: value for key, value in road.items() if key != "own"} for road in self.all]


# --------------------------------------------------------------- what stands on the ground
def _held(preview: dict[str, Any]) -> list[Held]:
    """What keeps the ground it was built on, as a middle and a reach."""
    held: list[Held] = []
    for obj in preview.get("objects") or []:
        if obj["kind"] in ("tree", "person"):
            continue
        reach = math.hypot(obj["size"][0], obj["size"][2]) / 2
        home = obj["kind"] == "building"
        held.append((obj["position"][0], obj["position"][2], reach + (4.0 if home else 1.0), 1.0 if home else 0.0))
    for road in preview.get("roads") or []:
        held += [(p[0], p[2], road["width_m"] / 2 + 3.0, 0.3) for p in road["points"]]
    for path in preview.get("paths") or []:
        held += [(p[0], p[2], path["width_m"] / 2 + 1.0, 0.0) for p in path["points"]]
    for river in preview.get("rivers") or []:
        widths = river.get("widths_m") or [river["width_m"]] * len(river["points"])
        held += [(p[0], p[2], width / 2 + 7.0, 1.0) for p, width in zip(river["points"], widths, strict=False)]
    for body in (preview.get("water") or {}).get("bodies") or []:
        held.append((body["center"][0], body["center"][1], body["radius_m"] + 9.0, 1.0))
    for feature in preview.get("water_features") or []:
        held += [(p[0], p[2], feature["width"] / 2 + 3.0, 0.5) for p in feature["points"]]
    return held


def _moved(held: Iterable[Held], place: Place) -> list[Held]:
    return [(*place.out(x, z), radius, firm) for x, z, radius, firm in held]


def _lift(master: Heightfield, floor: Heightfield, seam: Seam) -> float:
    """How much higher or lower the floor's land goes, so that it fits what lies around it."""
    if has_sea(master) and has_sea(floor):
        return master.water_level_m - floor.water_level_m
    place = seam.place
    half, steps = place.size_m / 2 - WANDER_M[0], 40
    rim = []
    for k in range(steps):
        t = (k / steps * 2 - 1) * half
        for x, z in ((t, -half), (half, t), (-t, half), (-half, -t)):
            px, pz = place.x + x, place.z + z
            if seam.inside(px, pz) < half and max(abs(px), abs(pz)) < master.size_m / 2:
                rim.append((master.height_at(px, pz), floor.height_at(*place.into(px, pz))))
    if not rim:
        return 0.0
    if has_sea(floor):
        # Its sea becomes a lake, so the land around has to be higher than the water.
        grounds = sorted(ground for ground, _ in rim)
        return grounds[len(grounds) // 5] - 1.0 - floor.water_level_m
    gaps = sorted(ground - own for ground, own in rim)
    lift = gaps[len(gaps) // 2]
    for river in floor.rivers:
        x, level, z = river["points"][-1]
        px, pz = place.out(x, z)
        if seam.inside(px, pz) < 45:
            # A river leaves the floor over the master's ground, not deep under it.
            lift = max(lift, master.height_at(px, pz) - level - 2.5)
    if has_sea(master):
        lift = max(lift, master.water_level_m + 1.6 - min(floor.heights))
    return lift


def _bodies(floor: Heightfield, place: Place, lift: float) -> list[dict[str, Any]]:
    """The floor's lakes, and its sea as one more, where they lie on the master."""
    area = [round(value, 1) for value in place.rect]
    bodies = []
    for body in floor.water_bodies:
        x, z = place.out(*body["center"])
        bodies.append({key: value for key, value in body.items() if key != "apart"} | {
            "level_m": round(body["level_m"] + lift, 2), "center": [round(x, 1), round(z, 1)], "area": area})
    return bodies


def _sea_as_lake(floor: Heightfield, place: Place, lift: float) -> dict[str, Any]:
    half = place.size_m * math.sqrt(0.5)
    return {"kind": "lake", "level_m": round(floor.water_level_m + lift, 2),
            "center": [round(place.x, 1), round(place.z, 1)], "radius_m": round(half, 1),
            "area": [round(value, 1) for value in place.rect], "was_sea": True}


def _thawed(x: float, z: float, side: float, snowy_floor: bool) -> float:
    """How much of the floor's snow lies at this spot. It thins out in patches, on whichever side has more of it."""
    patches = value_noise(x / 19, z / 19, 41) * 0.6 + value_noise(x / 7, z / 7, 43) * 0.4 - 0.5
    way = side + patches * 70
    return smoothstep(-4.0, SNOW_FADE_M, way) if snowy_floor else smoothstep(-SNOW_FADE_M, 4.0, way)


def _grounds(land: Heightfield, before: list[float], floor: Heightfield, seam: Seam) -> None:
    """What covers the ground: the floor's own on its side, the master's on the other, faded into each other."""
    place, n = seam.place, floor.resolution
    names = [name for name in MASK_NAMES if name in land.masks]
    theirs = {name: floor.masks.get(name) or [0] * (n * n) for name in names}
    step = floor.size_m / (n - 1)
    cell = seam.cell
    for at, there, x, z in seam.cells():
        share, side = seam.cover[at], seam.side[at]
        if share <= 0 and side < -110:
            continue
        px, pz = place.into(x, z)
        u, v = clamp(px / step + (n - 1) / 2, 0, n - 1.001), clamp(pz / step + (n - 1) / 2, 0, n - 1.001)
        iu, iv = int(u), int(v)
        fu, fv, k = u - iu, v - iv, iv * n + iu
        for name in names:
            mask = theirs[name]
            upper = mask[k] * (1 - fu) + mask[k + 1] * fu
            value = upper * (1 - fv) + (mask[k + n] * (1 - fu) + mask[k + n + 1] * fu) * fv
            own = land.masks[name]
            part = share
            if name == "snow" and value != own[there] and side < 110:
                part = _thawed(x, z, side, value > own[there])
            own[there] = int(own[there] + (value - own[there]) * part + 0.5)
    # Where the land was bent, its steepness and its water say what lies on it.
    m, heights, masks = land.resolution, land.heights, land.masks
    sea = land.water_level_m if has_sea(land) else -math.inf
    for at, there, x, z in seam.cells():
        if abs(seam.side[at]) > 110 or not masks:
            continue
        height = heights[there]
        column, row = there % m, there // m
        dx = heights[there + (column < m - 1)] - heights[there - (column > 0)]
        dz = heights[there + (m if row < m - 1 else 0)] - heights[there - (m if row else 0)]
        slope = math.hypot(dx, dz) / (2 * cell)
        level = max([sea, *(body["level_m"] for body in land.water_bodies if covers(body, x, z))])
        clearance, _ = land.nearest_river(x, z)
        under = height <= level + 0.05 or clearance <= 0
        near = 1.0 - smoothstep(60.0, 110.0, abs(seam.side[at]))
        rock = 0.0 if under else smoothstep(0.42, 1.05, slope) * 255
        if not under and seam.side[at] < 20:
            # Rubble comes down on the hills at a high floor's foot, in patches that thin out.
            patch = value_noise(x / 29, z / 29, 83) * 0.7 + value_noise(x / 11, z / 11, 84) * 0.4
            risen = smoothstep(4.0, 16.0, height - before[there]) * smoothstep(-95.0, -8.0, seam.side[at])
            rock = max(rock, 215 * smoothstep(0.1, 0.45, patch) * risen)
        masks["rock"][there] = int(masks["rock"][there] + (rock - masks["rock"][there]) * near + 0.5)
        masks["water"][there] = 255 if under else 0
        above = height - level
        if not under and above < 5.0:
            # A beach stays by its water, and doesn't cover all the low land behind it.
            shore = (1.0 - smoothstep(0.8, 5.0, above)) * 220 * smoothstep(-24.0, -4.0, seam.side[at])
            masks["sand"][there] = max(int(masks["sand"][there] * (1 - near) + shore * near), 0)
        elif not under and above > 9.0 and near > 0.5 and masks["sand"][there] and not math.isinf(level):
            masks["grass"][there] = max(masks["grass"][there], int(masks["sand"][there] * near * (1 - rock / 255)))
            masks["sand"][there] = int(masks["sand"][there] * (1 - near))


def _onto(obj: dict[str, Any], floor: Floor, ids: set[str]) -> dict[str, Any]:
    """An object of a floor, as an object of the master. Its height still follows the floor's ground."""
    place, tag = floor.place, floor.tag
    moved = copy.deepcopy(obj)
    x, z = place.out(obj["position"][0], obj["position"][2])
    moved["id"] = tag + obj["id"]
    moved["position"] = [round(x, 3), obj["position"][1], round(z, 3)]
    if place.turn % 4:
        moved["rotation_y"] = round(math.remainder(obj.get("rotation_y", 0) + place.yaw, math.tau), 4)
    if obj.get("group_id"):
        moved["group_id"] = tag + obj["group_id"]
    person = moved.get("person")
    if person and person.get("route"):
        person["route"] = [[round(value, 2) for value in place.out(*stop)] for stop in person["route"]]
    for rule in (moved.get("parts") or {}).get("rules") or []:
        for act in rule.get("do") or []:
            if act.get("object") in ids:
                act["object"] = tag + act["object"]
    return moved


def _under(land: Heightfield, obj: dict[str, Any]) -> float:
    """The height of the ground that an object stands on."""
    x, _, z = obj["position"]
    if obj["kind"] != "building":
        return land.height_at(x, z)
    corners = layout.Rect(x, z, obj["size"][0], obj["size"][2], obj.get("rotation_y", 0)).corners()
    return sum(land.height_at(*spot) for spot in (*corners, (x, z))) / 5


# --------------------------------------------------------------- one floor after the other
def join(base: dict[str, Any], floors: list[Floor]) -> dict[str, Any]:
    """The world that a master and the floors in it make together."""
    if not floors:
        return copy.deepcopy(base)
    result = {key: value for key, value in base.items() if key != "terrain"}
    result = copy.deepcopy(result)
    made = field_of(base)
    land = _finer(made)
    if land is made:
        made = field_of(base)
    # The ground that each thing stood on before, so that it can go up and down with it.
    stood = {obj["id"]: _under(made, obj) for obj in result["objects"]}
    for floor in sorted(floors, key=lambda one: one.number):
        _put_in(result, land, floor, stood)
    for obj in result["objects"]:
        now = _under(land, obj)
        obj["position"][1] = round(obj["position"][1] + now - stood[obj["id"]], 3)
    for path in result.get("paths") or []:
        for point in path["points"]:
            point[1] = round(land.height_at(point[0], point[2]), 2)
    _describe(result, base, land, floors)
    return result


def _put_in(result: dict[str, Any], land: Heightfield, floor: Floor, stood: dict[str, float]) -> None:
    place, tag, content = floor.place, floor.tag, floor.preview
    own = field_of(content)
    own_held = _moved(_held(content), place)
    seam = lay_seam(land, place, own_held, floor.number * 97 + land.seed)
    lift = _lift(land, own, seam)
    master_held = [held for held in _held(result) if seam.at(held[0], held[1]) < -held[2] * 0.4]
    fresh = _bodies(own, place, lift)
    if has_sea(own) and not has_sea(land):
        fresh.append(_sea_as_lake(own, place, lift))
    inner = place.size_m / 2 - WANDER_M[1]
    apart = [place.x - inner, place.z - inner, place.x + inner, place.z + inner]
    kept = []
    for body in land.water_bodies:
        reach = math.hypot(max(0.0, abs(body["center"][0] - place.x) - inner),
                           max(0.0, abs(body["center"][1] - place.z) - inner))
        if reach < body["radius_m"]:
            body = body | {"apart": [*(body.get("apart") or ()), [round(value, 1) for value in apart]]}
        # A lake whose middle the floor covers has gone.
        if seam.at(*body["center"]) < 0:
            kept.append(body)
    dams = [(*body["center"], body["radius_m"], body["level_m"]) for body in (*kept, *fresh) if not body.get("was_sea")]
    shore = own.water_level_m + lift if has_sea(own) and not has_sea(land) else None
    before = land.heights[:]
    lowest = land.water_level_m + 1.2 if has_sea(land) and not has_sea(own) else -math.inf
    blend(land, own, seam, lift, own_held, master_held, dams, lowest, shore)
    foothills(land, before, own, seam, lift, (*own_held, *master_held))

    land.water_bodies = kept + fresh
    if fresh and not land.water_visible:
        land.water_visible, land.water_kind = True, "lake"
        land.water_level_m = fresh[0]["level_m"]
    elif fresh and land.water_kind == "sea":
        land.water_kind = "sea_and_lake"

    # What the master had where the floor lies makes room for it.
    def ours(x: float, z: float) -> bool:
        return seam.at(x, z) > 0

    moving = [obj for obj in result["objects"] if ours(obj["position"][0], obj["position"][2])]
    result["objects"] = [obj for obj in result["objects"] if not ours(obj["position"][0], obj["position"][2])]
    result["paths"] = [path for path in result.get("paths") or [] if not any(ours(p[0], p[2]) for p in path["points"])]
    ids = {obj["id"] for obj in content["objects"]}
    for obj in content["objects"]:
        moved = _onto(obj, floor, ids)
        if ours(moved["position"][0], moved["position"][2]):
            stood[moved["id"]] = _under(own, obj)
            result["objects"].append(moved)
    for path in content.get("paths") or []:
        points = [[*place.out(p[0], p[2])] for p in path["points"]]
        points = [[round(x, 2), 0.0, round(z, 2)] for x, z in points]
        result["paths"].append(path | {"id": tag + path["id"], "points": points})
    for feature in content.get("water_features") or []:
        # A river that was changed by hand still goes by its own id.
        points = [(place.out(p[0], p[2]), p[1] + lift) for p in feature["points"]]
        result.setdefault("water_features", []).append(feature | {
            "id": tag + feature["id"], "points": [[round(x, 2), round(y, 2), round(z, 2)] for (x, z), y in points]})
    result.setdefault("hidden_water_ids", []).extend(tag + name for name in content.get("hidden_water_ids") or [])

    homes = _held({"objects": [obj for obj in result["objects"] if obj["kind"] == "building"]})
    _join_rivers(result, land, before, content, own, floor, seam, lift, homes)
    _join_roads(result, land, before, content, floor, seam, lift, homes)
    _grounds(land, before, own, seam)
    _clear_the_way(result, land, seam)
    _woods(result, land, before, seam, floor.number, [obj for obj in moving if obj["kind"] == "tree"], homes, stood)


def _woods(
    result: dict[str, Any], land: Heightfield, before: list[float], seam: Seam, number: int,
    trees: list[dict[str, Any]], homes: list[Held], stood: dict[str, float],
) -> None:
    """Woods on a floor's foothills: the master's trees that made room for it, and more of the floor's own kind."""
    n, size, half = land.resolution, land.size_m, seam.place.size_m / 2 + WOODS_M
    rng = random.Random(f"{seam.place}:woods")

    def risen(x: float, z: float) -> float:
        return land.height_at(x, z) - rivers.height_at(before, n, size, x, z)

    spots = [(seam.place.x + rng.uniform(-half, half), seam.place.z + rng.uniform(-half, half)) for _ in range(4200)]
    spots = [(x, z) for x, z in spots if max(abs(x), abs(z)) < size / 2 - 6 and -WOODS_M < seam.near(x, z) < 12]
    # In groves, and only where the land went up: a floor in a plain gets none.
    spots = [spot for spot in spots if risen(*spot) > 3 and value_noise(spot[0] / 58, spot[1] / 58, 91) > 0.04]
    own = [obj for obj in result["objects"] if obj["kind"] == "tree" and obj["id"].startswith(f"f{number}_")]
    room = min(MOST_WOODS, blockout.object_budget(size) - len(result["objects"]) - len(trees)) if own else 0
    lanes, taken = layout.Lanes(result.get("roads") or []), dict[tuple[int, int], Point]()
    for x, z in spots:
        near = seam.near(x, z) > -80 - 40 * value_noise(x / 40, z / 40, 92)
        if not (trees or room > 0 and near):
            continue
        up, cell = land.height_at(x, z), (math.floor(x / 6), math.floor(z / 6))
        steep = max(abs(land.height_at(x + 4, z) - up), abs(land.height_at(x, z + 4) - up)) / 4
        if steep > 0.75 or not land.is_land(x, z, 1.0) or lanes.gap(x, z) < 3:
            continue
        beside = (taken.get((cell[0] + dx, cell[1] + dz)) for dx in (-1, 0, 1) for dz in (-1, 0, 1))
        if any(spot and math.dist((x, z), spot) < 4.8 for spot in beside) or any(
                math.hypot(x - hx, z - hz) < radius + 4 for hx, hz, radius, _ in homes):
            continue
        if near and room > 0:
            room -= 1
            grown = rng.uniform(0.6, 1.05)
            tree = rng.choice(own)
            tree = tree | {"id": f"f{number}_wood_{room + 1}", "rotation_y": round(rng.uniform(0, math.tau), 3),
                           "size": [round(value * grown, 2) for value in tree["size"]]}
        elif trees:
            tree = trees.pop()
        else:
            continue
        taken[cell] = (x, z)
        stood[tree["id"]] = up
        result["objects"].append(tree | {"position": [round(x, 3), round(up, 3), round(z, 3)]})


def _join_rivers(
    result: dict[str, Any], land: Heightfield, before: list[float], content: dict[str, Any], own: Heightfield,
    floor: Floor, seam: Seam, lift: float, homes: list[Held],
) -> None:
    place, n, size = floor.place, land.resolution, land.size_m
    spare = size / (n - 1) * 0.9
    flows: list[Flow] = []

    def bent(x: float, z: float) -> float:
        """How much the master's own ground went up or down."""
        return rivers.height_at(land.heights, n, size, x, z) - rivers.height_at(before, n, size, x, z)

    for river in result.get("rivers") or []:
        flow = _flow(river, copy.deepcopy(river["points"]), spare, "master")
        for piece in _clip(flow, lambda p: seam.at(p[0], p[2]) < 0):
            for point in piece.points:
                point[1] += bent(point[0], point[2])
            flows.append(piece)
    for river in content.get("rivers") or []:
        points = []
        for x, level, z in river["points"]:
            px, pz = place.out(x, z)
            now = rivers.height_at(land.heights, n, size, px, pz)
            # On the floor's own ground the water keeps its height over it.
            points.append([px, level + clamp(now - own.height_at(x, z), lift - 60, lift + 60), pz])
        flow = _flow(river, points, own.size_m / (own.resolution - 1) * 0.9, floor.tag, floor.tag)
        ends = [seam.inside(points[k][0], points[k][2]) < CUT_M for k in (0, -1)]
        for piece in _clip(flow, lambda p: seam.at(p[0], p[2]) > 0):
            piece.cut_above |= ends[0] and piece.points[0] is points[0]
            piece.cut_below |= ends[1] and piece.points[-1] is points[-1]
            flows.append(piece)
    if not flows:
        return
    _lead_on(land, flows, homes, seam, floor.tag)
    _dig_all(land, flows, homes)
    result["rivers"] = [_described(flow) for flow in flows if len(flow.points) > 1]
    land.rivers = result["rivers"]
    land._river_buckets = None


def _join_roads(
    result: dict[str, Any], land: Heightfield, before: list[float], content: dict[str, Any], floor: Floor, seam: Seam,
    lift: float, homes: list[Held],
) -> None:
    n, size, place = land.resolution, land.size_m, floor.place
    mine, theirs = result.get("roads") or [], content.get("roads") or []
    if not mine and not theirs:
        return
    roads = Roads(land, seam, floor, homes)

    def bent(x: float, z: float) -> float:
        return rivers.height_at(land.heights, n, size, x, z) - rivers.height_at(before, n, size, x, z)

    for road in mine:
        points = copy.deepcopy(road["points"])
        for k, (first, last) in enumerate(_runs(points, lambda p: seam.at(p[0], p[2]) < 1.0)):
            piece = points[first:last + 1]
            shifts = [bent(point[0], point[2]) for point in piece]
            for point, shift in zip(piece, shifts, strict=True):
                point[1] += shift
            roads.add(road | {"id": road["id"] if k == 0 else f"{road['id']}_{k + 1}", "points": piece}, False,
                      first > 0, last < len(points) - 1, shifts)
    own = content["terrain"]
    for road in theirs:
        points, shifts = [], []
        for x, y, z in road["points"]:
            px, pz = place.out(x, z)
            was = rivers.height_at(own["heights"], own["resolution"], own["size_m"], x, z)
            points.append([px, y - was + rivers.height_at(land.heights, n, size, px, pz), pz])
            shifts.append(points[-1][1] - y - lift)
        cut = [seam.inside(points[k][0], points[k][2]) < CUT_M for k in (0, -1)]
        for k, (first, last) in enumerate(_runs(points, lambda p: seam.at(p[0], p[2]) > -1.0)):
            name = floor.tag + road["id"]
            roads.add(road | {"id": name if k == 0 else f"{name}_{k + 1}", "points": points[first:last + 1]}, True,
                      first > 0 or cut[0], last < len(points) - 1 or cut[1], shifts[first:last + 1])
    roads.lead_on()
    result["roads"] = roads.lay()


def _clear_the_way(result: dict[str, Any], land: Heightfield, seam: Seam) -> None:
    """Take away what grows or lies where a road or water is now, near the line."""
    lanes = layout.Lanes(result.get("roads") or [])
    kept = []
    for obj in result["objects"]:
        x, _, z = obj["position"]
        if obj["kind"] != "building" and seam.at(x, z) > -400 and abs(seam.at(x, z)) < 260:
            if obj["kind"] in ("tree", "person") and (lanes.gap(x, z) < 1.0 or not land.is_land(x, z, 0.15)):
                continue
        kept.append(obj)
    result["objects"] = kept


def _describe(result: dict[str, Any], base: dict[str, Any], land: Heightfield, floors: list[Floor]) -> None:
    """Write the joined land down the way every world has it, with its floors."""
    n = land.resolution
    terrain = {key: value for key, value in base["terrain"].items() if key not in ("heights", "masks")}
    summary = {f"{name}_fraction": round(sum(1 for value in mask if value > 127) / (n * n), 3)
               for name, mask in land.masks.items()}
    hydrology = dict(terrain.get("hydrology") or {}) | {
        "river_count": len(result.get("rivers") or []), "lake_count": len(land.water_bodies),
        "mask_summary": dict((terrain.get("hydrology") or {}).get("mask_summary") or {}) | summary}
    result["terrain"] = terrain | {
        "resolution": n, "heights": land.heights, "water_level_m": round(land.water_level_m, 2),
        "min_height_m": round(min(land.heights), 2), "max_height_m": round(max(land.heights), 2),
        "relief_m": max(float(terrain.get("relief_m") or 0), round(max(land.heights) - min(land.heights), 1)),
        "hydrology": hydrology,
    }
    if land.masks:
        result["terrain"]["masks"] = {
            name: base64.b64encode(bytes(mask)).decode("ascii") for name, mask in land.masks.items()
        }
    result["water"] = dict(base.get("water") or {}) | {
        "visible": land.water_visible, "level_m": round(land.water_level_m, 2), "kind": land.water_kind,
        "bodies": land.water_bodies}
    there = {item["number"]: item for item in base.get("floors") or []}
    for floor in floors:
        there[floor.number] = {
            "number": floor.number, "name": floor.name, "x": floor.place.x, "z": floor.place.z,
            "size_m": floor.place.size_m, "turn": floor.place.turn % 4,
            # What its ground looks like: the studio draws every part the way it was made.
            "theme": floor.preview.get("theme") or base.get("theme"),
            "preset": floor.preview["terrain"].get("preset") or "", "seed": floor.preview["terrain"].get("seed") or 0,
            "relief_m": floor.preview["terrain"].get("relief_m") or 0,
            "material": floor.preview.get("terrain_material"),
        }
    result["floors"] = [there[number] for number in sorted(there)]
    present = {obj["id"] for obj in result["objects"]}
    landmark = result.get("landmark")
    if not landmark or (landmark.get("object_id") and landmark["object_id"] not in present):
        result["landmark"] = _landmark(floors, result) or landmark
    rivers_ = result.get("rivers") or []
    stats = result.setdefault("stats", {})
    stats.update({
        "terrain_triangles": (n - 1) ** 2 * 2, "terrain_resolution": n, "river_count": len(rivers_),
        "river_length_m": round(sum(river.get("length_m", 0) for river in rivers_), 1),
        "road_count": len(result.get("roads") or []), "object_count": len(result["objects"]),
        "by_category": dict(Counter(obj["category"] for obj in result["objects"])),
    })


def _landmark(floors: list[Floor], result: dict[str, Any]) -> dict[str, Any] | None:
    """The first thing a floor shows, for a master whose own landmark made room."""
    by_id = {obj["id"]: obj for obj in result["objects"]}
    for floor in floors:
        mark = floor.preview.get("landmark")
        if mark and mark.get("object_id") and (obj := by_id.get(floor.tag + mark["object_id"])):
            return mark | {"object_id": obj["id"], "position": obj["position"]}
    return None
