"""Blueprint -> preview scene.

Real geometry data, generated from the validated blueprint: heightfield, road
ribbons, river, placed objects, props and vegetation, all deterministic for a
given seed. M3 replaces the massing volumes with detailed procedural asset
recipes (see assets.py); PBR materials are planned, not built yet.
"""

from __future__ import annotations

import base64
import math
import random
import time
from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

from app.engines import layout, people
from app.engines.assets import ASSET_ENGINE, art_of, decorate_assets, prop_trim
from app.engines.noise import clamp, smoothstep
from app.engines.terrain import RIVER_REACH_M, Heightfield, build_terrain
from app.engines import tree_kinds
from app.schemas import EnvironmentBlueprint
from app.services import sound_mix

MAX_OBJECTS = 1500
# A land of more than a kilometre has room for more, most of it woods.
MOST_OBJECTS = 4000


def object_budget(size_m: float) -> int:
    """How many things the studio puts on a land of this size."""
    return MAX_OBJECTS if size_m <= 1000 else min(MOST_OBJECTS, round(MAX_OBJECTS * (size_m / 1000) ** 1.4))

STYLE_PALETTE: dict[str, tuple[list[str], list[str]]] = {
    "futuristic": (["#2b3548", "#323d53", "#243043"], ["#4fd8ff", "#78e6ff", "#3fb9ff"]),
    "cyberpunk": (["#1b2130", "#242a3d", "#151a27"], ["#ff4fd8", "#4ff0ff", "#ffb84f"]),
    "industrial": (["#3a3733", "#453f38", "#2f2d2a"], ["#ffb347", "#e08a3c", "#d9d2c5"]),
    "modular": (["#3b4249", "#464e56", "#333a41"], ["#74e0b0", "#8fe3c0", "#e8e2d4"]),
    "residential": (["#464a52", "#51555d", "#3c4048"], ["#ffd166", "#ffe0a3", "#ff9f68"]),
    "brutalist": (["#5b6068", "#666b73", "#50555c"], ["#c9d6e8", "#aebdd0", "#e6edf5"]),
}

TREES: dict[str, tuple[float, float, str, str]] = {
    "pine": (4.5, 14.0, "#2f5d3a", "#203f2a"),
    "broadleaf": (7.0, 10.0, "#3f6b3b", "#2b4a2c"),
    "palm": (4.0, 11.0, "#4f7a3f", "#3a5c2e"),
    "dead": (4.0, 8.0, "#5a4a3a", "#3c3228"),
    "mixed": (5.5, 11.5, "#3a6138", "#274327"),
    "shrub": (2.2, 1.5, "#7d7a4a", "#65683f"),
    **{name: (*kind.grown, kind.green, kind.dark) for name, kind in tree_kinds.KINDS.items()},
}
# What a named mix is made of. Palms and pines don't share a climate.
WARM_THEMES = ("coastal",)
DRY_MIX = ("shrub", "shrub", "shrub", "dead")

PROP_DIMS: dict[str, tuple[float, float, float]] = {
    "vending_machine": (1.2, 2.0, 0.9),
    "neon_sign": (5.0, 2.4, 0.35),
    "billboard": (8.0, 4.0, 0.4),
    "bench": (2.2, 0.9, 0.7),
    "planter": (1.6, 1.0, 1.6),
    "crate": (1.2, 1.2, 1.2),
    "antenna": (0.6, 7.0, 0.6),
    "dumpster": (2.0, 1.4, 1.2),
    "vehicle": (2.2, 1.7, 4.8),
    "streetlight": (0.45, 8.0, 0.45),
}

# Paint as seen in a real street: mostly white, black and greys, then a few colours.
CAR_PAINTS = (
    "#e8e9e6", "#f2f1ec", "#aeb4b9", "#7e868d", "#3f454b", "#1c1f23", "#24262a",
    "#1d3f73", "#2f6fa8", "#a3272b", "#2f5a45", "#c9a45c",
)

PROP_PRIMITIVE = {
    "streetlight": "streetlight",
    "vehicle": "vehicle",
    "neon_sign": "sign",
    "billboard": "sign",
}


def _rng(seed: int, stage: str) -> random.Random:
    return random.Random(f"{seed}:{stage}")


def _mask_b64(values: list[int]) -> str:
    return base64.b64encode(bytes(values)).decode("ascii")


def _timer() -> Callable[[], int]:
    start = time.perf_counter()
    return lambda: int((time.perf_counter() - start) * 1000)


def _deck_height(hf: Heightfield, x: float, z: float) -> float:
    """Where a road lies: on the ground, or on a bridge over a river."""
    clearance, level = hf.nearest_river(x, z)
    ground = hf.height_at(x, z)
    return max(ground, level + 1.2) if clearance < 1.0 else ground


def _road_runs(
    raw: list[layout.Point],
    hf: Heightfield,
    road_id: str,
    label: str,
    width: float,
    others: list[dict[str, Any]],
    max_runs: int = 4,
) -> list[dict[str, Any]]:
    """The parts of a line that lie on dry land or a bridge, as roads that meet the ``others`` at the same height.
    Scraps are left out."""
    lanes = layout.Lanes(others)
    runs: list[list[layout.Point]] = [[]]
    for x, z in raw:
        if hf.is_land(x, z, 0.4, over_rivers=True):
            runs[-1].append((x, z))
        elif runs[-1]:
            runs.append([])
    whole = max(len(run) for run in runs)
    runs = [run for run in runs if len(run) >= max(2, min(5, whole))]
    if max_runs == 1:
        runs = sorted(runs, key=len, reverse=True)
    return [
        {
            "id": f"{road_id}_{idx + 1}",
            "label": label if idx == 0 else f"{label} {chr(65 + idx)}",
            "width_m": round(width, 1),
            "points": [
                [round(x, 2), round(y, 2), round(z, 2)]
                for (x, z), y in zip(run, layout.level_profile(hf, run, lanes), strict=True)
            ],
        }
        for idx, run in enumerate(runs[:max_runs])
    ]


def _street_plan(bp: EnvironmentBlueprint) -> str:
    """What kind of place the buildings make: "city" blocks, a "village", or "none"."""
    if bp.buildings.count > 0 and bp.buildings.district == "spread":
        return "none"
    if bp.roads.network == "grid" and bp.roads.main_roads > 0:
        return "city"
    return "village" if bp.buildings.count > 0 else "none"


def _find_site(bp: EnvironmentBlueprint, hf: Heightfield) -> layout.Site:
    spec = bp.buildings
    lot = spec.footprint_m * 1.35 + 8
    reach = clamp(lot * math.sqrt(max(1, spec.count)) * 0.62, 24.0, hf.size_m * 0.3)
    shore = 1.5 if spec.district == "waterfront" else 0.5
    return layout.choose_site(hf, reach, shore if spec.count > 0 else 0.0)


@dataclass
class Blocks:
    """A city's streets as a turned grid, and the blocks between them from the centre outwards."""

    frame: layout.Rect
    # From one street to the next: two buildings, their pavements and the street.
    pitch: float
    # What the pavements leave of a block.
    inner: float
    chosen: list[tuple[int, int]]
    spare: list[tuple[int, int]]

    def middle(self, block: tuple[int, int]) -> layout.Point:
        return self.frame.at((block[0] + 0.5) * self.pitch, (block[1] + 0.5) * self.pitch)


def _city_blocks(bp: EnvironmentBlueprint, hf: Heightfield, site: layout.Site) -> Blocks:
    count = bp.buildings.count
    side = max(bp.buildings.footprint_m, bp.buildings.footprint_depth_m or 0.0)
    pitch = clamp(2 * (side * 1.3 + 3) + bp.roads.width_m + 5, 44.0, 150.0)
    blocks = Blocks(layout.Rect(site.x, site.z, pitch, pitch, site.yaw), pitch,
                    pitch - bp.roads.width_m * 1.1 - 5, [], [])
    needed = max(1, math.ceil(count / 4) + (count >= PARK_FROM))
    rng = _rng(bp.terrain.seed, "blocks")
    reach = math.ceil(math.sqrt(needed)) + 4
    ranked = sorted(
        ((i, j) for i in range(-reach, reach) for j in range(-reach, reach)),
        key=lambda block: math.hypot(block[0] + 0.4, block[1] + 0.4) + rng.uniform(0, 0.35),
    )
    half = hf.size_m / 2 * 0.95
    for block in ranked:
        x, z = blocks.middle(block)
        spots = [(x, z), *layout.Rect(x, z, blocks.inner, blocks.inner, site.yaw).corners()]
        heights = [hf.height_at(*spot) for spot in spots]
        buildable = max(abs(x), abs(z)) < half and all(hf.is_land(*spot, 1.2) for spot in spots) and (
            max(heights) - min(heights) < blocks.inner * 0.4)
        (blocks.chosen if buildable and len(blocks.chosen) < needed else blocks.spare).append(block)
    return blocks


def _build_roads(
    bp: EnvironmentBlueprint, hf: Heightfield, site: layout.Site, grid: Blocks
) -> list[dict[str, Any]]:
    spec = bp.roads
    if spec.network == "none" or spec.main_roads == 0:
        return []
    roads: list[dict[str, Any]] = []
    if spec.network != "grid":
        wanted = spec.main_roads if spec.network != "minimal" else 1
        name = "Radial" if spec.network == "radial" else "Trail"
        for i, line in enumerate(layout.Routes(hf).roads(site.x, site.z, wanted)):
            roads.extend(_road_runs(line, hf, f"rd_{'r' if name == 'Radial' else 'o'}{i}", f"{name} {i + 1}",
                                    spec.width_m, roads))
        return _with_circles(roads, hf)

    # Streets cross at right angles. The main ones run on to the edge of the land.
    frame, pitch = grid.frame, grid.pitch
    blocks = grid.chosen or [(0, 0)]
    across = 1 if spec.main_roads == 1 else max(1, spec.main_roads // 2)
    along = 0 if spec.main_roads == 1 else max(1, spec.main_roads - across)
    for turned, main in ((False, across), (True, along)):
        side, other = (0, 1) if turned else (1, 0)
        lines = {block[side] + end for block in blocks for end in (0, 1)} if along else set()
        # The main ones are the busiest: those with most blocks along them.
        busy = Counter(block[side] + end for block in blocks for end in (0, 1))
        arteries = sorted(range(-4, 5), key=lambda v, busy=busy: (-busy[v], abs(v), v))[:main]
        for number, line in enumerate(sorted(lines | set(arteries), key=lambda v: (v not in arteries, abs(v), v))):
            beside = [block[other] for block in blocks if block[side] in (line, line - 1)] or [0]
            ends = [min(beside) * pitch, (max(beside) + 1) * pitch]
            artery = line in arteries
            if artery:
                ends = [_street_end(hf, frame, line * pitch, ends[0], turned, -1),
                        _street_end(hf, frame, line * pitch, ends[1], turned, 1)]
            steps = max(2, round((ends[1] - ends[0]) / layout.ROAD_STEP_M))
            raw = []
            for t in range(steps + 1):
                run = ends[0] + (ends[1] - ends[0]) * t / steps
                raw.append(frame.at(line * pitch, run) if turned else frame.at(run, line * pitch))
            key = f"rd_{'v' if turned else 'h'}{number}"
            label = f"{'Boulevard' if turned else 'Arterial'} {number + 1}" if artery else f"Street {len(roads) + 1}"
            width = spec.width_m * (1.1 if turned else 1.0) if artery else max(5.0, spec.width_m * 0.7)
            roads.extend(_road_runs(raw, hf, key, label, width, roads, max_runs=4 if artery else 1))
    return _with_circles(roads, hf)


def _with_circles(roads: list[dict[str, Any]], hf: Heightfield) -> list[dict[str, Any]]:
    """A road that ends inside the world, at the sea or below a hill, ends in a turning circle.

    The circle is a small round road of its own. It lies on the road's last stretch, because what
    stopped the road is right behind its end. Without room for one, the road ends as it did.
    """
    circles: list[dict[str, Any]] = []
    for road in roads:
        others = layout.Lanes([other for other in roads if other is not road] + circles)
        for last in (True, False):
            points = road["points"] if last else road["points"][::-1]
            x, _, z = points[-1]
            if max(abs(x), abs(z)) > hf.size_m / 2 - 20 or others.gap(x, z) < 8:
                continue
            found = _circle_at_end(points, road["width_m"], "trail" in road["label"].lower(), hf, others)
            if found is None:
                continue
            kept, ring, width = found
            road["points"] = kept if last else kept[::-1]
            circles.append({"id": f"{road['id']}_{'end' if last else 'start'}",
                            "label": f"{road['label']} turning circle", "width_m": width, "points": ring})
    return [*roads, *circles]


def _circle_at_end(
    points: list[list[float]], road_width: float, country: bool, hf: Heightfield, others: layout.Lanes
) -> tuple[list[list[float]], list[list[float]], float] | None:
    """What is left of a road that ends in a turning circle, the circle and its width. None without room."""
    width = round(clamp(road_width * 0.7, 3.0, 5.5), 1)
    radius = width / 2 + (4.0 if country else 5.5)
    # The shore and the foot of a hill are uneven, so the road may stop up to six steps earlier.
    for end in range(len(points), max(4, len(points) - 6), -1):
        x, _, z = points[end - 1]
        kept = [point for point in points[:end] if math.hypot(point[0] - x, point[2] - z) > radius * 2 + 0.5]
        if len(kept) < 3 or math.hypot(kept[-1][0] - kept[0][0], kept[-1][2] - kept[0][2]) < 30:
            return None
        way = math.atan2(z - kept[-1][2], x - kept[-1][0])
        cx, cz = x - math.cos(way) * radius, z - math.sin(way) * radius
        # It starts and ends where the road comes in, so nobody sees the seam.
        turns = [way + turn * math.tau / 12 for turn in range(13)]
        ring = [(cx - math.cos(turn) * radius, cz - math.sin(turn) * radius) for turn in turns]
        around = [(cx + (px - cx) * share, cz + (pz - cz) * share) for px, pz in ring for share in (0.0, 1.0, 1.45)]
        heights = [hf.height_at(*spot) for spot in around]
        if (all(hf.is_land(*spot, 0.4) for spot in around) and max(heights) - min(heights) < radius * 0.8
                and min(others.gap(*spot) for spot in ring) > width):
            # As high as its ground, and no steeper to get to than the rest of the road.
            (bx, before, bz) = kept[-1]
            room = math.dist((bx, bz), ring[0]) * layout.CLIMB
            level = round(clamp(sum(heights) / len(heights) + layout.ROAD_LIFT_M, before - room, before + room), 2)
            meet = [round(ring[0][0], 2), level, round(ring[0][1], 2)]
            return [*kept, meet], [[round(px, 2), level, round(pz, 2)] for px, pz in ring], width
    return None


def _street_end(hf: Heightfield, frame: layout.Rect, line: float, start: float, turned: bool, way: int) -> float:
    """How far a main street runs on past the last block: to the edge, the sea or a steep hill."""
    half = hf.size_m / 2
    at, step = start, layout.ROAD_STEP_M
    before = hf.height_at(*(frame.at(line, at) if turned else frame.at(at, line)))
    afloat, street = 0, [frame.at(line, at) if turned else frame.at(at, line)]
    while abs(at) < hf.size_m * 1.5:
        x, z = frame.at(line, at + way * step) if turned else frame.at(at + way * step, line)
        if max(abs(x), abs(z)) > half or not hf.is_land(x, z, 1.0, over_rivers=True):
            break
        height = hf.height_at(x, z)
        afloat = afloat + 1 if hf.nearest_river(x, z)[0] < 2 else 0
        street.append((x, z))
        if abs(height - before) / step > 0.42 or afloat > 6 or layout.digging(hf, street) > layout.DIG_M:
            break  # a hill, or a river it would run along instead of across
        at, before = at + way * step, height
    return at


@dataclass
class Plot:
    """A building's own ground: the building, its garden and how tall it should be, 0 to 1."""

    house: layout.Rect
    ground: layout.Rect
    rank: float | None = None
    garden: bool = False
    # How high its level ground lies, once the ground is fitted.
    level: float | None = None


@dataclass
class Town:
    """What the settlement put on the ground, for the parts of the world that come after it."""

    kind: str
    site: layout.Site
    plots: list[Plot]
    # The green of a village or the park of a city: x, z and how far it reaches.
    green: tuple[float, float, float] | None = None
    # The buildings that stand on the plots, in the same order.
    built: list[dict[str, Any]] = field(default_factory=list)


PARK_FROM = 8
# Lands whose highest peak is what you remember them by.
SUMMITS = ("mountains", "mountainous_island", "valley", "island")


def _fits(hf: Heightfield, plot: Plot, plots: list[Plot], lanes: layout.Lanes, steepest: float) -> bool:
    """Whether a plot is dry, gentle enough, clear of the roads and nobody else's."""
    half = hf.size_m / 2 * 0.97
    ground = plot.ground
    spots = [*ground.corners(), (ground.x, ground.z), *plot.house.corners(),
             ground.at(0, ground.d / 2), ground.at(0, -ground.d / 2),
             ground.at(ground.w / 2, 0), ground.at(-ground.w / 2, 0)]
    if any(max(abs(x), abs(z)) > half or not hf.is_land(x, z, 1.2) for x, z in spots):
        return False
    heights = [hf.height_at(x, z) for x, z in spots]
    if (max(heights) - min(heights)) / math.hypot(ground.w, ground.d) > steepest:
        return False
    across = math.hypot(ground.w, ground.d) / 2
    if hf.nearest_river(ground.x, ground.z)[0] < across + 1.2:
        return False
    # On a lake's bank the ground falls away again to below the water.
    if any(min(heights) < lake["level_m"] and math.dist((ground.x, ground.z), lake["center"])
           < lake["radius_m"] + across for lake in hf.water_bodies):
        return False
    if any(lanes.gap(x, z) < 0.4 for x, z in spots):
        return False
    return not any(ground.overlaps(other.ground) for other in plots)


def _building_size(bp: EnvironmentBlueprint, rng: random.Random) -> tuple[float, float]:
    spec = bp.buildings
    return (spec.footprint_m * rng.uniform(0.75, 1.35),
            (spec.footprint_depth_m or spec.footprint_m) * rng.uniform(0.72, 1.3))


def _village(bp: EnvironmentBlueprint, hf: Heightfield, lanes: layout.Lanes, site: layout.Site) -> Town:
    """Houses round a green and along the road, each with its front to it and a garden behind."""
    spec = bp.buildings
    rng = _rng(bp.terrain.seed, "buildings")
    homely = spec.gardens and spec.max_height_m <= 16 and spec.style in ("residential", "modular", "brutalist")
    sides, front, back = (2.6, 3.2, 8.5) if homely else (2.0, 2.0, 2.0)
    town = Town("village", site, [])
    middle = (site.x, site.z)
    if spec.count >= 4:
        reach = clamp(8.0 + spec.count * 0.5, 9.0, 17.0)
        spots = []
        for road in lanes.roads:
            for a, b in pairwise(road["points"]):
                length = math.hypot(b[0] - a[0], b[2] - a[2]) or 1.0
                for side in (-1, 1):
                    away = (road["width_m"] / 2 + reach + 2) * side / length
                    spots.append((a[0] - (b[2] - a[2]) * away, a[2] + (b[0] - a[0]) * away))
        spots = [spot for spot in spots or [middle] if math.dist(spot, middle) < site.reach + 40] or [middle]

        def merit(spot: layout.Point) -> float:
            rim = [spot, *layout.ring(*spot, reach), *layout.ring(*spot, reach + 14)]
            heights = [hf.height_at(*at) for at in rim]
            wet = sum(not hf.is_land(*at, 1.0) for at in rim)
            crossed = sum((lanes.gap(*at) < 0.5) for at in rim[:9])
            return (max(heights) - min(heights)) / reach + wet + crossed + math.dist(spot, middle) / 60

        gx, gz = min(spots, key=lambda spot: (merit(spot), spot))
        town.green, middle = (gx, gz, reach), (gx, gz)

    def lots() -> Iterator[tuple[float, float, float, float, float]]:
        # First round the green, looking at it, then along the roads.
        reach = town.green[2] if town.green else 6.0
        turn = rng.uniform(0, math.tau)
        rings = 1 if lanes.roads else 12
        for number in range(rings):
            around = 9 + number * 6
            for k in range(around):
                angle = turn + math.tau * k / around
                nx, nz = math.cos(angle), math.sin(angle)
                yield middle[0], middle[1], nx, nz, reach + 1 + number * (spec.footprint_m + 16)
        ways = [
            lot for road in lanes.roads
            for lot in layout.street_lots([(p[0], p[2]) for p in road["points"]], middle, road["width_m"], rng)
        ]
        yield from sorted(ways, key=lambda lot: math.dist(lot[:2], middle) + rng.uniform(0, 10))

    # Steeper ground next to the green is better than level ground far from it.
    for steepest, far in ((0.2, 65.0), (0.32, 80.0), (0.45, math.inf)):
        for x, z, nx, nz, edge in lots():
            if len(town.plots) >= spec.count:
                return town
            w, d = _building_size(bp, rng)
            away = edge + 1.4 + front + d / 2
            if math.dist((x + nx * away, z + nz * away), middle) > far:
                continue
            house = layout.Rect(x + nx * away, z + nz * away, w, d, math.atan2(-nx, -nz) + rng.uniform(-0.05, 0.05))
            plot = Plot(house, house.grown(sides, front, back), garden=homely)
            if town.green and plot.ground.distance(town.green[0], town.green[1]) < town.green[2] - 0.5:
                continue
            if _fits(hf, plot, town.plots, lanes, steepest):
                town.plots.append(plot)
    return town


def _city(
    bp: EnvironmentBlueprint, hf: Heightfield, lanes: layout.Lanes, site: layout.Site, grid: Blocks
) -> Town:
    """Blocks of buildings that face the streets, tallest in the centre, with a park beside it."""
    spec = bp.buildings
    rng = _rng(bp.terrain.seed, "buildings")
    pitch, inner = grid.pitch, grid.inner
    town = Town("city", site, [])
    blocks = list(grid.chosen)
    if spec.count >= PARK_FROM and len(blocks) > 2:
        # The park is next to the centre, so that the towers look out over it.
        town.green = (*grid.middle(blocks.pop(1)), inner / 2)
    centre = grid.middle((blocks or [(0, 0)])[0])
    for block in [*blocks, *grid.spare]:
        for along, side in ((-1, 1), (1, -1), (1, 1), (-1, -1)):
            if len(town.plots) >= spec.count:
                break
            # Its long side to the street, and a step back from the one beside it.
            d, w = sorted(min(size, inner / 2 - 1.8) for size in _building_size(bp, rng))
            u = (block[0] + 0.5) * pitch + along * (inner / 2 - w / 2 - 1.2)
            v = (block[1] + 0.5) * pitch + side * (inner / 2 - d / 2)
            x, z = grid.frame.at(u, v)
            house = layout.Rect(x, z, w, d, site.yaw + (0.0 if side > 0 else math.pi))
            far = math.dist((x, z), centre) / (pitch * 0.6 * max(1.0, math.sqrt(len(blocks))))
            plot = Plot(house, house.grown(0.5, 0.5, 0.5), rank=clamp(1.0 - far, 0.0, 1.0))
            if _fits(hf, plot, town.plots, lanes, 0.45):
                town.plots.append(plot)
    if town.plots:
        max(town.plots, key=lambda plot: plot.rank or 0.0).rank = 1.2
    return town


def _spread_out(
    bp: EnvironmentBlueprint, hf: Heightfield, lanes: layout.Lanes, town: Town
) -> None:
    """Place the buildings that found no lot, or were asked to stand apart, wherever they fit."""
    spec = bp.buildings
    rng = _rng(bp.terrain.seed, "spread")
    half = hf.size_m / 2 * 0.92
    for attempt in range(spec.count * 260 + 400):
        if len(town.plots) >= spec.count:
            return
        # Close to the settlement first, then further and further out, on steeper ground.
        ease = attempt / (spec.count * 260 + 400)
        if spec.district == "spread":
            x, z = rng.uniform(-half, half), rng.uniform(-half, half)
        else:
            reach = town.site.reach * (1.2 + 8 * ease)
            x = clamp(rng.gauss(town.site.x, reach), -half, half)
            z = clamp(rng.gauss(town.site.z, reach), -half, half)
        w, d = _building_size(bp, rng)
        house = layout.Rect(x, z, w, d, rng.uniform(-0.16, 0.16))
        margin = 2.5 if ease < 0.6 else 1.0
        plot = Plot(house, house.grown(margin, margin, margin))
        if town.green and plot.ground.distance(town.green[0], town.green[1]) < town.green[2]:
            continue
        if _fits(hf, plot, town.plots, lanes, 0.3 + 0.65 * ease):
            town.plots.append(plot)


def _settle(bp: EnvironmentBlueprint, hf: Heightfield, lanes: layout.Lanes, site: layout.Site, grid: Blocks) -> Town:
    if bp.buildings.count <= 0:
        return Town("none", site, [])
    plan = _street_plan(bp)
    town = _city(bp, hf, lanes, site, grid) if plan == "city" else (
        _village(bp, hf, lanes, site) if plan == "village" else Town("none", site, []))
    if len(town.plots) < bp.buildings.count:
        _spread_out(bp, hf, lanes, town)
    return town


def _fit_ground(hf: Heightfield, roads: list[dict[str, Any]], lanes: layout.Lanes, town: Town) -> None:
    """Shape the ground to the roads and plots, then lay the roads on what came of it."""
    pads = []
    for plot in town.plots:
        spots = [*plot.house.corners(), (plot.house.x, plot.house.z)]
        level = sum(hf.height_at(x, z) for x, z in spots) / len(spots)
        # Level with the street in front, unless that would dig or pile up too much.
        gap, street = lanes.nearest(*plot.ground.at(0, plot.ground.d / 2))
        if gap < 12:
            level += clamp(street - layout.ROAD_LIFT_M - level, -5.0, 3.0)
        pads.append((plot.ground, level))
    # Plots that touch end up at nearly the same height, so that no building is half buried.
    close = [(a, b) for b in range(len(pads)) for a in range(b)
             if math.dist((pads[a][0].x, pads[a][0].z), (pads[b][0].x, pads[b][0].z)) < 60
             and min(pads[a][0].distance(*spot) for spot in pads[b][0].corners()) < 9]
    levels = [level for _, level in pads]
    for _ in range(60):
        for a, b in close:
            over = levels[a] - levels[b]
            if abs(over) > 1.2:
                shift = (over - math.copysign(1.2, over)) / 2
                levels[a] -= shift
                levels[b] += shift
    pads = [(rect, level) for (rect, _), level in zip(pads, levels, strict=True)]
    for plot, (_, level) in zip(town.plots, pads, strict=True):
        plot.level = level
    if town.green:
        x, z, reach = town.green
        rim = [hf.height_at(*spot) for spot in ((x, z), *layout.ring(x, z, reach * 0.8))]
        pads.append((layout.Rect(x, z, reach * 1.5, reach * 1.5, town.site.yaw), sum(rim) / len(rim)))
    if not pads and not roads:
        return
    for _ in range(3):
        layout.grade(hf, [(road["points"], road["width_m"]) for road in roads], pads)
        for road in roads:
            for point in road["points"]:
                point[1] = round(max(point[1], hf.height_at(point[0], point[2]) + 0.15), 2)
        # Where two roads ask for the same ground, one of them may get a step in it. Pile up the lower side.
        if not any([layout.ramped(road["points"]) for road in roads]):
            break


def _buildings(bp: EnvironmentBlueprint, hf: Heightfield, town: Town) -> list[dict[str, Any]]:
    spec = bp.buildings
    rng = _rng(bp.terrain.seed, "heights")
    bodies, accents = STYLE_PALETTE.get(spec.style, STYLE_PALETTE["futuristic"])
    nouns = {"futuristic": "Tower", "cyberpunk": "Block", "industrial": "Plant",
             "modular": "Module", "residential": "Residence", "brutalist": "Slab"}
    placed: list[dict[str, Any]] = []
    for index, plot in enumerate(town.plots):
        house = plot.house
        # The floor lies on the plot's level ground. Where a river or a road kept the ground from
        # being levelled, it still lies between the lowest and the highest ground under it.
        under = [hf.height_at(x, z) for x, z in (*house.corners(), (house.x, house.z))]
        floor = clamp(plot.level if plot.level is not None else max(under), min(under), max(under))
        span = spec.max_height_m - spec.min_height_m
        if plot.rank is None:
            height = spec.min_height_m + span * (rng.random() ** 1.6)
        else:
            # Towers fall away steeply from the centre, houses by a floor or two.
            fall = 1.7 if spec.max_height_m > 40 else 0.9
            height = spec.min_height_m + span * min(1.0, plot.rank ** fall * rng.uniform(0.72, 1.0))
        steep = hf.slope(house.x, house.z) > 0.6
        w, d = house.w, house.d
        placed.append(
            {
                "id": f"bld_{index + 1:03d}",
                "label": f"{nouns.get(spec.style, 'Building')} {index + 1:02d}",
                "kind": "building",
                "category": "Buildings",
                "position": [round(house.x, 2), round(floor, 2), round(house.z, 2)],
                "size": [round(w, 2), round(height, 2), round(d, 2)],
                "rotation_y": round(math.remainder(house.yaw, math.tau), 3),
                "color": bodies[index % len(bodies)],
                "accent": accents[index % len(accents)],
                **_glow("building", None, bp),
                "steep_site": bool(steep),
                "detail": f"{max(1, round(height / 3.4))} floors · {round(w)}×{round(d)} m footprint"
                + (" · steep site, base extended" if steep else ""),
            }
        )
    return placed


def _gardens(hf: Heightfield, town: Town) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Fences round the gardens, and the footpaths and vegetable beds worn into the ground."""
    fences: list[dict[str, Any]] = []
    paths: list[dict[str, Any]] = []

    def path(points: list[layout.Point], width: float, kind: str) -> None:
        if all(hf.is_land(x, z, 0.6) for x, z in points):
            paths.append({
                "id": f"path_{len(paths) + 1:03d}", "kind": kind, "width_m": width,
                "points": [[round(x, 2), round(hf.height_at(x, z), 2), round(z, 2)] for x, z in points],
            })

    for plot in town.plots:
        if not plot.garden:
            continue
        ground = plot.ground
        w, d = ground.w / 2, ground.d / 2
        gate = 1.0
        for a, b in (((-w, d), (-gate, d)), ((gate, d), (w, d)), ((-w, -d), (-w, d)), ((w, -d), (w, d)),
                     ((-w, -d), (w, -d))):
            ends = [ground.at(*a), ground.at(*b)]
            length = math.dist(*ends)
            x, z = (ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2
            heights = [hf.height_at(*ends[0]), hf.height_at(x, z), hf.height_at(*ends[1])]
            if max(heights) - min(heights) > 1.6 or not all(hf.is_land(*end, 0.6) for end in (*ends, (x, z))):
                continue
            fences.append({
                "id": f"fence_{len(fences) + 1:03d}",
                "label": f"Garden fence {len(fences) + 1:02d}",
                "kind": "prop",
                "prop_kind": "fence",
                "category": "Gardens",
                "position": [round(x, 2), round(min(heights) - 0.1, 2), round(z, 2)],
                "size": [round(length, 2), round(1.15 + max(heights) - min(heights), 2), 0.14],
                "rotation_y": round(math.atan2(ends[0][1] - ends[1][1], ends[1][0] - ends[0][0]), 3),
                "color": "#e6dfd0",
                "accent": "#cfc4ae",
                "emissive": 0.0,
                "detail": "Picket fence",
            })
        path([ground.at(0, d + 2.2), plot.house.at(0, plot.house.d / 2)], 1.5, "path")
        for row in range(3):
            across = -w + 1.9 + row * 1.7
            path([ground.at(across, -d + 1.5), ground.at(across, -d + 6.0)], 0.9, "bed")
    if town.green and town.kind == "village":
        x, z, reach = town.green
        path([*layout.ring(x, z, reach * 0.42, 14), (x + reach * 0.42, z)], 1.6, "path")
        for k in range(3):
            ways = list(layout.ring(x, z, 1.0, 3))[k]
            path([(x + (ways[0] - x) * reach * 0.42, z + (ways[1] - z) * reach * 0.42),
                  (x + (ways[0] - x) * reach, z + (ways[1] - z) * reach)], 1.6, "path")
    return fences, paths


def _road_samples(
    roads: list[dict[str, Any]], lanes: layout.Lanes, apart: float, middle: layout.Point
) -> list[dict[str, Any]]:
    """Places beside the roads, ``apart`` metres from each other, nearest ``middle`` first."""
    samples = []
    for road in roads:
        pts = road["points"]
        step = max(1, round(apart / max(0.5, math.dist(pts[0][::2], pts[1][::2]))))
        for i in range(min(step // 2 + 1, len(pts) - 1), len(pts), step):
            a, b = pts[i - 1], pts[min(i + 1, len(pts) - 1)]
            dx, dz = b[0] - a[0], b[2] - a[2]
            length = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / length, dx / length
            for side in (-1, 1):
                x = pts[i][0] + nx * (road["width_m"] / 2 + 1.4) * side
                z = pts[i][2] + nz * (road["width_m"] / 2 + 1.4) * side
                if lanes.gap(x, z) > 0.9:
                    # Facing the road, so a lamp reaches over it.
                    samples.append({"x": x, "z": z, "angle": math.atan2(-nx * side, -nz * side)})
    return sorted(samples, key=lambda spot: (math.dist((spot["x"], spot["z"]), middle), spot["x"]))


def _props(
    bp: EnvironmentBlueprint,
    hf: Heightfield,
    roads: list[dict[str, Any]],
    lanes: layout.Lanes,
    town: Town,
    budget: int,
) -> list[dict[str, Any]]:
    if not bp.props or budget <= 0:
        return []
    middle = town.green[:2] if town.green else (town.site.x, town.site.z)
    lights = [
        spot for spot in _road_samples(roads, lanes, 26.0, middle)
        if hf.is_land(spot["x"], spot["z"], 0.8)
        and all(plot.house.distance(spot["x"], spot["z"]) > 1 for plot in town.plots)
        and all(math.dist(_doorstep(plot.house), (spot["x"], spot["z"])) > 2 for plot in town.plots)
    ]
    objects: list[dict[str, Any]] = []
    palette = ["#d94f6a", "#4f8fd9", "#d9c14f", "#8f4fd9", "#4fd9b5", "#c7cdd6"]
    rng = _rng(bp.terrain.seed, "props")
    light_index = 0
    standing: list[tuple[float, float, float]] = []

    def free(x: float, z: float, radius: float) -> bool:
        if any(math.hypot(x - sx, z - sz) < radius + reach for sx, sz, reach in standing):
            return False
        standing.append((x, z, radius))
        return True

    def clear_of_homes(x: float, z: float, room: float) -> bool:
        """A sign is as wide as a shop front, so it stands clear of every house."""
        return all(plot.house.distance(x, z) > room for plot in town.plots)

    for spec in bp.props:
        for i in range(spec.count):
            if len(objects) >= budget:
                return objects
            kind = spec.kind
            if kind == "streetlight":
                if not lights:
                    break
                spot = lights[light_index % len(lights)]
                light_index += 1
                dims = PROP_DIMS[kind]
                objects.append(
                    {
                        "id": f"prop_{len(objects) + 1:03d}",
                        "label": f"Streetlight {i + 1:02d}",
                        "kind": "streetlight",
                        "category": "Props",
                        "position": [
                            round(spot["x"], 2),
                            round(hf.height_at(spot["x"], spot["z"]), 2),
                            round(spot["z"], 2),
                        ],
                        "size": [dims[0], dims[1], dims[2]],
                        "rotation_y": round(spot["angle"], 3),
                        "color": "#222a35",
                        **_glow("streetlight", None, bp),
                        "detail": "8 m pole · emissive luminaire",
                    }
                )
                continue
            if kind == "vehicle":
                spot = _parking_spot(hf, roads, middle, town.site.reach, rng, free)
                if spot is None:
                    continue
                x, z, angle = spot
                dims = PROP_DIMS[kind]
                objects.append(
                    {
                        "id": f"prop_{len(objects) + 1:03d}",
                        "label": f"Vehicle {i + 1:02d}",
                        "kind": "vehicle",
                        "category": "Vehicles",
                        "position": [round(x, 2), round(_deck_height(hf, x, z) + 0.15, 2), round(z, 2)],
                        "size": [dims[0], dims[1], dims[2]],
                        "rotation_y": round(angle, 3),
                        "color": rng.choice(CAR_PAINTS),
                        "accent": "#1b2230",
                        **_glow("vehicle", None, bp),
                        "detail": "Blockout vehicle · final model in M3",
                    }
                )
                continue

            dims = PROP_DIMS.get(kind, (1.5, 1.5, 1.5))
            for attempt in range(24):
                x, z, angle, plot = _prop_spot(kind, dims, i, hf, town, rng, beside=attempt < 16)
                if hf.is_land(x, z, 0.8) and lanes.gap(x, z) > 1.0 and (
                    kind == "antenna"
                    or (dims[0] < WIDE or attempt >= 16 or clear_of_homes(x, z, dims[0] / 2 + 0.2))
                    and free(x, z, max(dims[0], dims[2]) / 2)
                ):
                    break
            else:
                continue
            base_y = hf.height_at(x, z)
            if kind == "antenna" and plot is not None:
                base_y = plot["position"][1] + plot["size"][1]
            objects.append(
                {
                    "id": f"prop_{len(objects) + 1:03d}",
                    "label": f"{kind.replace('_', ' ').title()} {i + 1:02d}",
                    "kind": PROP_PRIMITIVE.get(kind, "prop"),
                    "prop_kind": kind,
                    "category": "Props",
                    "position": [round(x, 2), round(base_y, 2), round(z, 2)],
                    "size": [round(dims[0], 2), round(dims[1], 2), round(dims[2], 2)],
                    "rotation_y": round(math.remainder(angle, math.tau), 3),
                    "color": rng.choice(palette) if kind not in ("crate", "dumpster", "bench") else "#4b535e",
                    **_glow("prop", kind, bp),
                    "emissive": 1.0 if kind in ("neon_sign", "billboard") else 0.1,
                    "detail": "Blockout prop · detailed asset in M3",
                }
            )
    return objects


def _parking_spot(
    hf: Heightfield,
    roads: list[dict[str, Any]],
    middle: layout.Point,
    reach: float,
    rng: random.Random,
    free: Callable[[float, float, float], bool],
) -> tuple[float, float, float] | None:
    """A place on a road for a vehicle, on its own side and mostly near the settlement."""
    pieces = [(road["width_m"], a, b) for road in roads for a, b in pairwise(road["points"])]
    if not pieces:
        return None
    pieces.sort(key=lambda piece: math.dist(piece[1][::2], middle))
    near = max(1, sum(math.dist(piece[1][::2], middle) < reach * 1.5 for piece in pieces))
    for attempt in range(40):
        width, a, b = pieces[rng.randrange(near if attempt < 20 else len(pieces))]
        t, side = rng.uniform(0.1, 0.9), rng.choice((-1, 1))
        dx, dz = b[0] - a[0], b[2] - a[2]
        length = math.hypot(dx, dz) or 1.0
        x = a[0] + dx * t - dz / length * side * width * 0.23
        z = a[2] + dz * t + dx / length * side * width * 0.23
        # A road by the shore can dip under water between two of its points.
        if hf.is_land(x, z, 0.2, over_rivers=True) and free(x, z, 2.6):
            return x, z, math.atan2(dx * side, dz * side)
    return None


# Metres from which something hides a door, or a shop window, when it stands in front of a house.
WIDE = 3.0


def _doorstep(house: layout.Rect) -> layout.Point:
    """Where somebody stands who is about to go in."""
    return house.at(0, house.d / 2 + 1.6)


def _prop_spot(
    kind: str, dims: tuple[float, float, float], number: int, hf: Heightfield, town: Town, rng: random.Random,
    beside: bool = True,
) -> tuple[float, float, float, dict[str, Any] | None]:
    """Where a prop makes sense: benches round the green, the rest along the front of buildings.

    `beside` puts something wide next to the building instead of in front of it.
    """
    if kind in ("bench", "planter") and town.green and rng.random() < 0.75:
        x, z, reach = town.green
        angle = town.site.yaw + (number * 0.382 + rng.uniform(-0.03, 0.03)) * math.tau
        away = reach * (0.55 if kind == "bench" else 0.8)
        x, z = x + math.cos(angle) * away, z + math.sin(angle) * away
        return x, z, math.atan2(-math.cos(angle), -math.sin(angle)), None
    if not town.plots:
        half = hf.size_m / 2
        reach = half * 0.85 if rng.random() < 0.4 else half * 0.3
        return (clamp(town.site.x + rng.uniform(-reach, reach), -half * 0.95, half * 0.95),
                clamp(town.site.z + rng.uniform(-reach, reach), -half * 0.95, half * 0.95),
                rng.uniform(0, math.tau), None)
    index = rng.randrange(len(town.plots))
    house = town.plots[index].house
    if kind == "antenna":
        x, z = house.at(rng.uniform(-0.3, 0.3) * house.w, rng.uniform(-0.3, 0.3) * house.d)
        return x, z, house.yaw, town.built[index]
    # Against a wall, off the middle of it, where the door is.
    side = rng.choice((-1, 1))
    along = side * rng.uniform(0.22, 0.46) * house.w
    back = kind in ("dumpster", "crate")
    if dims[0] >= WIDE and beside:
        x, z = house.at(side * (house.w / 2 + dims[0] / 2 + 0.6), house.d / 2 - dims[2] / 2 - rng.uniform(0, 2))
        return x, z, house.yaw, None
    # Whatever its size, the door stays free.
    along = side * max(abs(along), dims[0] / 2 + 1.5)
    x, z = house.at(along, (house.d / 2 + dims[2] / 2 + 0.7) * (-1 if back else 1))
    return x, z, house.yaw + (math.pi if back else 0.0), None


@dataclass
class Woods:
    trees: list[dict[str, Any]]
    landmark: dict[str, Any] | None = None


def _vegetation(
    bp: EnvironmentBlueprint, hf: Heightfield, lanes: layout.Lanes, town: Town, standing: list[dict[str, Any]],
    budget: int,
) -> Woods:
    """One great tree to remember the place by, trees where people plant them, and groves around."""
    spec = bp.vegetation
    count = min(spec.count, budget)
    if count <= 0:
        return Woods([])
    rng = _rng(bp.terrain.seed, "vegetation")
    mix = {
        "mixed": ("palm", "broadleaf") if bp.theme in WARM_THEMES else ("broadleaf", "broadleaf", "pine"),
        "dry": DRY_MIX,
    }.get(spec.species, (spec.species,))
    objects: list[dict[str, Any]] = []
    fixtures = [(obj["position"][0], obj["position"][2], max(obj["size"][0], obj["size"][2]) / 2) for obj in standing
                if obj["category"] == "Props"]
    middle = town.green[:2] if town.green else (town.site.x, town.site.z)

    def grows(x: float, z: float, room: float = 2.5) -> bool:
        if not hf.is_land(x, z, 1.6) or hf.slope(x, z) > 0.85 or lanes.gap(x, z) < room:
            return False
        # Nothing grows above the tree line.
        return bp.terrain.snow == "covered" or hf.mask_at("snow", x, z) <= 127

    # Another dice, so that the trees of a world stand where they would without kinds.
    kinds = _rng(bp.terrain.seed, "tree kinds")

    def plant(
        x: float, z: float, scale: float, species: str | None = None, label: str | None = None, depth: float = 0.5,
    ) -> dict[str, Any]:
        kind = species or rng.choice(mix)
        if kind == "broadleaf" and spec.kinds and not species:
            kind = tree_kinds.grows_here(hf, x, z, depth, kinds)
        base_w, base_h, green, dark = TREES[kind]
        number = len(objects) + 1
        spread = scale * rng.uniform(0.92, 1.1)
        width, height = base_w * spread, base_h * scale
        if kind in tree_kinds.KINDS:
            width, height = tree_kinds.grown_to(kind, scale, depth)
        tree = {
            "id": f"tree_{number:03d}",
            "label": label or f"{kind.title()} {number:03d}",
            "kind": "tree",
            "species": kind,
            "category": "Vegetation",
            "position": [round(x, 2), round(hf.height_at(x, z) - 0.2, 2), round(z, 2)],
            "size": [round(width, 2), round(height, 2), round(width, 2)],
            "rotation_y": round(rng.uniform(0, math.tau), 3),
            "color": green if rng.random() < 0.7 else dark,
            "accent": "#26331f",
            "emissive": 0.0,
            "detail": f"{kind} procedural tree",
        }
        objects.append(tree)
        return tree

    landmark, clearing = None, 0.0
    tallest = max(mix, key=lambda kind: TREES[kind][1])
    great = 2.0 if tallest != "palm" else 1.7
    room = TREES[tallest][0] * great / 2
    if town.kind == "city":
        great_at = None  # its landmark is a tower
    elif town.green:
        great_at = middle
    elif town.plots or hf.preset in SUMMITS:
        great_at = None
    else:
        great_at = layout.lookout(
            hf, lambda x, z: grows(x, z, 8.0) and all(hf.is_land(*at, 1.0) for at in layout.ring(x, z, room))
        )
    if great_at is not None and grows(*great_at, 0.5):
        # Where no kind was asked for, the one that gets old and wide.
        named = "oak" if tallest == "broadleaf" and spec.kinds else tallest
        called = "Great oak" if named == "oak" else f"Great {named if named != 'dead' else 'old'} tree"
        landmark = plant(*great_at, great, named, called, 0.0)
        clearing = 0.0 if town.green else 24.0

    def in_town(x: float, z: float, margin: float) -> bool:
        return any(plot.ground.distance(x, z) < margin for plot in town.plots) or (
            town.green is not None and math.dist((x, z), town.green[:2]) < town.green[2] + 1)

    if town.kind == "city":
        for x, z, scale in _city_trees(hf, lanes, town, rng):
            if len(objects) >= max(count * 0.8, count - 60):
                break
            if grows(x, z, 0.8) and all(plot.house.distance(x, z) > 1.8 for plot in town.plots) and all(
                math.hypot(x - fx, z - fz) > reach + 1.2 for fx, fz, reach in fixtures
            ):
                plant(x, z, scale)
    else:
        small = "broadleaf" if "broadleaf" in mix else mix[0]
        orchard = small == "broadleaf" and spec.kinds
        for plot in town.plots:
            if plot.garden and len(objects) < count // 3:
                x, z = plot.ground.at(plot.ground.w / 2 - 2.2, -plot.ground.d / 2 + 2.6)
                if grows(x, z):
                    size = rng.uniform(0.42, 0.55)
                    # People plant what they can eat.
                    plant(x, z, size + 0.3 if orchard else size, "apple" if orchard else small, None, 0.0)

    # Streets, not woods, fill a city.
    open_from = town.site.reach * 1.1 if town.kind == "city" else 0.0
    widest = max(TREES[kind][0] for kind in mix)
    spacing = widest * (1.9 if spec.species in ("dry", "dead") else 1.2) + 1.0
    tall_wood = spec.species not in ("dry", "dead")
    shore_lovers = "palm" in mix

    def allowed(x: float, z: float) -> bool:
        if landmark is not None and math.dist((x, z), great_at) < clearing:
            return False
        if math.dist((x, z), middle) < open_from or in_town(x, z, 2.5):
            return False
        return grows(x, z) and all(math.hypot(x - fx, z - fz) > reach + 1.5 for fx, fz, reach in fixtures)

    def liking(x: float, z: float) -> float:
        score = -0.25 * hf.slope(x, z)
        gap = hf.nearest_river(x, z)[0]
        if gap < RIVER_REACH_M:
            score += (0.6 if not tall_wood else 0.15) * (1 - gap / RIVER_REACH_M)
        if shore_lovers and hf.water_visible:
            score += 0.8 * (1.0 - smoothstep(2.0, 18.0, hf.height_at(x, z) - hf.water_level_m))
        return score

    for tree in layout.groves(hf, count - len(objects), spacing, bp.terrain.seed, middle, allowed, liking):
        size = 0.62 + 0.62 * tree.depth if tall_wood else 0.85
        plant(tree.x, tree.z, clamp(size * rng.uniform(0.84, 1.16), 0.45, 1.45), depth=tree.depth)
    return Woods(objects, landmark)


def _landmark(hf: Heightfield, buildings: list[dict[str, Any]], town: Town, woods: Woods) -> dict[str, Any]:
    """The one thing the first view shows: a tower, a great tree or the highest summit."""
    thing = woods.landmark
    if town.kind == "city" or (thing is None and buildings):
        thing = max(buildings, key=lambda building: building["size"][1])
    peak = max(range(len(hf.heights)), key=hf.heights.__getitem__)
    summit = hf.preset in SUMMITS and not buildings
    if thing is None or summit:
        cell = hf.size_m / (hf.resolution - 1)
        x, z = peak % hf.resolution * cell - hf.size_m / 2, peak // hf.resolution * cell - hf.size_m / 2
        return {"label": "Summit", "object_id": None, "height_m": round(hf.max_height_m - hf.min_height_m, 1),
                "position": [round(x, 2), round(hf.heights[peak], 2), round(z, 2)], "reach_m": round(hf.size_m / 4, 1)}
    return {"label": thing["label"], "object_id": thing["id"], "height_m": thing["size"][1],
            "position": thing["position"], "reach_m": round(max(town.site.reach if buildings else 95.0, 30.0), 1)}


def _city_trees(
    hf: Heightfield, lanes: layout.Lanes, town: Town, rng: random.Random
) -> Iterator[tuple[float, float, float]]:
    """The park first, in a loose ring with an open lawn, then rows along the streets."""
    if town.green:
        x, z, reach = town.green
        frame = layout.Rect(x, z, reach * 2, reach * 2, town.site.yaw)
        for k in range(20):
            t = k / 20 * 8
            side, along = int(t // 2), (t % 2) - 1
            u, v = [(along, 1), (1, -along), (-along, -1), (-1, along)][side]
            yield *frame.at(u * reach * 0.84, v * reach * 0.84), rng.uniform(0.75, 1.0)
        for _ in range(5):
            yield *frame.at(rng.uniform(-0.5, 0.5) * reach, rng.uniform(-0.5, 0.5) * reach), rng.uniform(0.9, 1.15)
    middle = (town.site.x, town.site.z)
    for spot in _road_samples(lanes.roads, lanes, 13.0, middle):
        yield spot["x"], spot["z"], rng.uniform(0.62, 0.8)


def _glow(kind: str, prop: str | None, bp: EnvironmentBlueprint) -> dict[str, Any]:
    """What the hour and the neon lights change on a thing that the plan put there."""
    neon, hour = bool(bp.lighting.neon), bp.lighting.time_of_day
    if kind == "building":
        return {"emissive": 0.85 if neon else 0.22, "neon": neon}
    if prop is None and kind == "streetlight":
        return {"accent": "#9fe8ff" if hour == "night" else "#ffe2b0",
                "emissive": 1.0 if hour in ("night", "dusk") else 0.15}
    if prop is None and kind == "vehicle":
        return {"emissive": 0.9 if hour == "night" else 0.1}
    return {"accent": "#a8f0ff" if neon else "#ffd9a1"} if prop else {}


def relit(preview: dict[str, Any], before: EnvironmentBlueprint, now: EnvironmentBlueprint) -> dict[str, Any]:
    """The same world in another light. The land and what stands on it don't depend on the hour or the weather, so
    nothing has to be made again."""
    art, objects = art_of(now), []
    for obj in preview["objects"]:
        was, glow = (_glow(obj["kind"], obj.get("prop_kind"), plan) for plan in (before, now))
        if was == glow:
            objects.append(obj)
            continue
        # Only what still is as the plan had it changes. The rest somebody chose.
        changed = {key: value for key, value in glow.items() if key != "accent" and obj.get(key) == was[key]}
        if "accent" in glow:
            (trim, shine), (new_trim, new_shine) = (prop_trim(each["accent"], art) for each in (was, glow))
            asset = obj.get("asset") or {}
            materials = asset.get("materials") or {}
            if obj.get("accent") == trim:
                changed["accent"] = new_trim
            if materials.get("trim") == trim and materials.get("glow") == shine:
                changed["asset"] = asset | {"materials": materials | {"trim": new_trim, "glow": new_shine}}
        objects.append(obj | changed)
    return preview | {"objects": objects, "lighting": _lighting(now)}


def _lighting(bp: EnvironmentBlueprint) -> dict[str, Any]:
    tod = bp.lighting.time_of_day
    presets = {
        "day": {"sky_top": "#5d8fca", "sky_horizon": "#c7dcef", "fog_color": "#b9cfe6",
                "sun": "#fff2d8", "sun_intensity": 2.8, "ambient": "#cfe0f5", "ambient_intensity": 0.85,
                "direction": [0.45, 0.78, 0.35], "exposure": 1.0},
        "dusk": {"sky_top": "#2e2c4f", "sky_horizon": "#e09a6a", "fog_color": "#7a6474",
                 "sun": "#ffd3ad", "sun_intensity": 2.0, "ambient": "#9aa6cf", "ambient_intensity": 1.0,
                 "direction": [0.8, 0.22, 0.25], "exposure": 1.14},
        "night": {"sky_top": "#0a1830", "sky_horizon": "#24405c", "fog_color": "#14283c",
                  "sun": "#9cc0ff", "sun_intensity": 1.8, "ambient": "#4d6a8c", "ambient_intensity": 1.35,
                  "direction": [-0.35, 0.55, -0.4], "exposure": 1.35},
        "dawn": {"sky_top": "#3b466c", "sky_horizon": "#e7a79e", "fog_color": "#b79aa2",
                 "sun": "#ffd0ae", "sun_intensity": 2.4, "ambient": "#9aa6c9", "ambient_intensity": 1.0,
                 "direction": [-0.55, 0.35, 0.4], "exposure": 1.2},
    }
    preset = dict(presets.get(tod, presets["day"]))
    weather = bp.lighting.weather
    if weather != "clear":
        preset["sky_top"] = "#6f7c8c" if tod == "day" else "#2a3446" if tod == "dawn" else "#1a2433"
        preset["sky_horizon"] = "#aab6c4" if tod == "day" else "#c9a9a8" if tod == "dawn" else "#2b3a4d"
        preset["sun_intensity"] *= 0.7
        preset["ambient_intensity"] = max(preset["ambient_intensity"], 0.9)
        preset["fog_color"] = "#9aa3b0" if tod in ("day", "dawn") else "#2b3a4d"
    falling = weather in ("rain", "storm", "snow")
    fog = max(float(bp.lighting.fog), 0.55 if weather == "foggy" else 0.3 if falling else 0.0)
    preset.update(
        {
            "time_of_day": tod,
            "weather": weather,
            "fog_density": round(fog, 3),
            "neon": bool(bp.lighting.neon),
            "rain": weather in ("rain", "storm"),
        }
    )
    return preset


def build_preview(bp: EnvironmentBlueprint, resolution: int | None = None) -> dict[str, Any]:
    total_start = time.perf_counter()
    stage_ms: dict[str, int] = {}

    tick = _timer()
    hf = build_terrain(bp.terrain, bp.water, resolution=resolution)
    stage_ms["terrain"] = hf.stage_ms.get("terrain", tick())
    stage_ms["erosion"] = hf.stage_ms.get("erosion", 0)
    stage_ms["hydrology"] = hf.stage_ms.get("hydrology", 0)
    stage_ms["analysis"] = hf.stage_ms.get("analysis", 0)
    rivers = hf.rivers

    tick = _timer()
    site = _find_site(bp, hf)
    plan = _street_plan(bp)
    if plan != "none":
        city = plan == "city"  # its streets need more room and gentler ground
        layout.ease(hf, site.x, site.z, site.reach * (2.2 if city else 1.0) + 20, 0.95 if city else 0.6)
    grid = _city_blocks(bp, hf, site)
    roads = _build_roads(bp, hf, site, grid)
    lanes = layout.Lanes(roads)
    stage_ms["roads"] = tick()

    tick = _timer()
    town = _settle(bp, hf, lanes, site, grid)
    _fit_ground(hf, roads, lanes, town)
    buildings = town.built = _buildings(bp, hf, town)
    fences, paths = _gardens(hf, town)
    stage_ms["buildings"] = tick()

    budget = object_budget(hf.size_m) - len(buildings) - len(fences) - bp.people.count
    tick = _timer()
    props = _props(bp, hf, roads, lanes, town, budget)
    stage_ms["props"] = tick()

    tick = _timer()
    woods = _vegetation(bp, hf, lanes, town, props, budget - len(props))
    trees = woods.trees
    stage_ms["vegetation"] = tick()

    tick = _timer()
    lighting = _lighting(bp)
    stage_ms["lighting"] = tick()

    things = buildings + trees + props + fences
    tick = _timer()
    middle = town.green[:2] if town.green else (town.site.x, town.site.z)
    homes = [plot.house for plot in town.plots]
    streets = _road_samples(roads, lanes, 9.0, middle)
    objects = things + people.settle(bp, hf, lanes, homes, town.green, streets, town.site, things)
    stage_ms["people"] = tick()

    tick = _timer()
    assets = decorate_assets(bp, things)
    stage_ms["assets"] = tick()

    requested = (
        bp.buildings.count
        + sum(p.count for p in bp.props)
        + bp.vegetation.count
        + bp.people.count
    )
    truncated = max(0, requested - (len(objects) - len(fences)))
    counts = Counter(o["category"] for o in objects)
    preview = {
        "version": 3,
        "generator": "terrain-v2 + assets-v1",
        "theme": bp.theme,
        "source": {"name": bp.name, "seed": bp.terrain.seed, "milestone": "M3 procedural assets"},
        "art": {
            "palette": bp.art_direction.palette,
            "accent": bp.art_direction.accent_color,
            "secondary": bp.art_direction.secondary_color,
        },
        "terrain": {
            "engine": "p2w-terrain-v2",
            "size_m": hf.size_m,
            "resolution": hf.resolution,
            "heights": hf.heights,
            "water_level_m": round(hf.water_level_m, 2),
            "relief_m": bp.terrain.relief_m,
            "preset": bp.terrain.preset,
            "seed": bp.terrain.seed,
            "min_height_m": hf.min_height_m,
            "max_height_m": hf.max_height_m,
            "mask_encoding": "u8-base64",
            "masks": {name: _mask_b64(values) for name, values in hf.masks.items()},
            "erosion": hf.erosion,
            "hydrology": hf.hydrology,
        },
        "water": {
            "visible": hf.water_visible,
            "level_m": round(hf.water_level_m, 2),
            "kind": hf.water_kind,
            "coverage": bp.terrain.water_coverage,
            "bodies": hf.water_bodies,
        },
        "roads": roads,
        "rivers": rivers,
        "paths": paths,
        "landmark": _landmark(hf, buildings, town, woods),
        "objects": objects,
        "lighting": lighting,
        **({} if bp.heard is None else {"sound": sound_mix.quiet_but_for(bp.heard)}),
        "stats": {
            "object_count": len(objects),
            "by_category": dict(counts),
            "requested_objects": requested,
            "truncated_objects": truncated,
            "object_budget": object_budget(hf.size_m),
            "terrain_triangles": (hf.resolution - 1) ** 2 * 2,
            "asset_engine": ASSET_ENGINE,
            "asset_triangles": assets["triangles"],
            "asset_archetypes": assets["archetypes"],
            "asset_unique_meshes": assets["unique_meshes"],
            "asset_categories": assets["categories"],
            "terrain_engine": "p2w-terrain-v2",
            "terrain_resolution": hf.resolution,
            "erosion_ms": hf.erosion.get("duration_ms", 0),
            "river_count": len(rivers),
            "river_length_m": round(sum(r.get("length_m", 0) for r in rivers), 1),
            # A turning circle is the end of a road, and not one more of them.
            "road_count": sum("turning circle" not in road["label"] for road in roads),
            "seed": bp.terrain.seed,
        },
        "assets": assets,
        "stage_ms": {**stage_ms, "assemble": 0},
        "total_ms": 0,
    }
    preview["stage_ms"]["assemble"] = tick()
    preview["total_ms"] = int((time.perf_counter() - total_start) * 1000)
    return preview
