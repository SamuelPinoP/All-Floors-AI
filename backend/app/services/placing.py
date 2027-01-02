"""Where the things that chat adds stand.

Neither the local AI nor the built-in planner sees the land. They say what to add, and this
finds a place for it: along the road, on open ground, near what the person is looking at.
"""

from __future__ import annotations

import math
import random
import re
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

from app.engines.layout import Lanes, Point, Rect
from app.services.foliage import ground
from app.services.scene_edits import AddAssetInstance, AddObject, DuplicateObject, MoveObject

# Words that say where something goes. "With" and "in" say what it looks like at least as often.
_SAYS_WHERE = re.compile(
    r"\b(?:by|beside|near|next to|close to|at|on|onto|in front of|behind|between|under|above|over|around|along|across"
    r"|inside|against|left|right|north|south|east|west|here|there|corner|cent(?:er|re)|middle|edge|top)\b", re.I)
_ALONG_A_ROAD = re.compile(
    r"\b(?:along|beside|by|next to|near|on|at)\s+(?:the |a |this |that |main )*(?:side of the )?"
    r"(?:road|street|sidewalk|pavement|path|lane)s?\b", re.I)
_UP_HIGH = re.compile(r"\b(?:roof|rooftop|on top|above|over|floating|flying|in the air|in the sky)\b", re.I)

# How far from the edge of a road these stand, measured to their near side. They face it.
_BESIDE_ROADS = {"streetlight": 1.2, "bench": 1.6, "planter": 1.2, "billboard": 4.0, "neon_sign": 2.0,
                 "vending_machine": 2.0, "building": 6.0}
# How far such a road may be from where the person looks. Beyond it, open ground nearby is better.
_ROAD_REACH_M = {"streetlight": 160.0, "vehicle": 160.0, "building": 70.0}
# How far lamps stand from each other, and how far away it is worth going for that.
_LAMPS_APART_M = ((20.0, 60.0), (12.0, 90.0), (8.0, 160.0))
# The room between things that one message adds.
_APART_M = {"streetlight": 9.0, "building": 5.0, "bench": 2.5, "vehicle": 1.5, "billboard": 8.0,
            "person": 0.5}
# Only people come without a size.
_PERSON = (0.55, 1.72, 0.4)
_STEEPEST = 22.0


def along_a_road(message: str) -> str | None:
    """The words of a message that want something beside a road, or None."""
    found = _ALONG_A_ROAD.search(message)
    return found.group(0) if found else None


@dataclass(frozen=True)
class Spot:
    x: float
    z: float
    yaw: float


@dataclass(frozen=True)
class Asked:
    """A chat message, what was selected when it was sent, the ground in the middle of the view, and the edits
    that have the right place already."""

    message: str
    selected_object_id: str | None = None
    looking_at: Point | None = None
    placed: tuple[Any, ...] = ()
    # The very spot for what is added, and the way it faces: somebody clicked it, or the words name it.
    at: Point | None = None
    turn: float = 0.0


@dataclass
class Place:
    """A world as someone placing a thing sees it: what is wet, steep, taken or a road."""

    preview: dict[str, Any]
    lanes: Lanes = field(init=False)
    taken: list[Rect] = field(init=False)
    lamps: list[Point] = field(init=False)
    wet: list[tuple[Point, Point, float]] = field(init=False)
    added: list[Rect] = field(init=False)

    def __post_init__(self) -> None:
        self.lanes = Lanes(self.preview.get("roads") or [])
        self.taken, self.lamps, self.added = [], [], []
        for obj in self.preview.get("objects") or []:
            self.keep(obj["kind"], _footprint(obj["position"][0], obj["position"][2], obj["size"],
                                              float(obj.get("rotation_y") or 0), obj["kind"]))
        self.wet = [
            ((a[0], a[2]), (b[0], b[2]), float(water.get("width_m") or water.get("width") or 0) / 2)
            for water in [*(self.preview.get("rivers") or []), *(self.preview.get("water_features") or [])]
            for a, b in pairwise(water["points"])
        ]

    def keep(self, kind: str, rect: Rect) -> None:
        self.taken.append(rect)
        if kind == "streetlight":
            self.lamps.append((rect.x, rect.z))

    def dry(self, x: float, z: float) -> bool:
        terrain = self.preview["terrain"]
        height, slope, _ = ground(terrain, x, z)
        return (height > terrain["water_level_m"] + 0.4 and slope < _STEEPEST
                and all(_from_line(x, z, a, b) > half + 0.5 for a, b, half in self.wet))

    def level(self, rect: Rect) -> bool:
        """Whether the ground is as good as flat there, so that things can stand on each other."""
        here = ground(self.preview["terrain"], rect.x, rect.z)[0]
        return all(abs(ground(self.preview["terrain"], x, z)[0] - here) < 0.15 for x, z in rect.corners())

    def free(self, rect: Rect, on_road: bool = False, apart: float = 0.0) -> bool:
        """Whether nothing is in the way, with ``apart`` metres to what the same message added."""
        half = self.preview["terrain"]["size_m"] / 2
        edge = [(rect.x, rect.z), *rect.corners(), *(rect.at(u, v) for u, v in (
            (rect.w / 2, 0), (-rect.w / 2, 0), (0, rect.d / 2), (0, -rect.d / 2)))]
        if any(abs(x) > half or abs(z) > half or not self.dry(x, z) for x, z in edge):
            return False
        if not on_road and any(self.lanes.gap(x, z) < 0.6 for x, z in edge):
            return False
        reach = math.hypot(rect.w, rect.d) / 2

        def touches(others: list[Rect], gap: float) -> bool:
            room = rect.grown(gap, gap, gap)
            return any(math.hypot(rect.x - other.x, rect.z - other.z)
                       < reach + 1.5 * gap + math.hypot(other.w, other.d) / 2 and room.overlaps(other)
                       for other in others)

        return not touches(self.taken, 0.3) and not (apart and touches(self.added, apart))

    def along_roads(self, away: Callable[[float], float], step: float = 4.0) -> Iterator[Spot]:
        """Spots beside every road, ``away(half its width)`` metres from its middle, facing it."""
        for road in self.preview.get("roads") or []:
            for a, b in pairwise(road["points"]):
                dx, dz = b[0] - a[0], b[2] - a[2]
                length = math.hypot(dx, dz)
                if length < 0.01:
                    continue
                nx, nz = -dz / length, dx / length
                count = max(1, round(length / step))
                for i in range(count):
                    t = (i + 0.5) / count
                    for side in (-1, 1):
                        off = away(road["width_m"] / 2) * side
                        yield Spot(a[0] + dx * t + nx * off, a[2] + dz * t + nz * off,
                                   math.atan2(-nx * side, -nz * side))


def _from_line(x: float, z: float, a: Point, b: Point) -> float:
    dx, dz = b[0] - a[0], b[1] - a[1]
    t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / max(1e-9, dx * dx + dz * dz)))
    return math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)


def _footprint(x: float, z: float, size: Sequence[float], yaw: float, kind: str) -> Rect:
    """The ground a thing takes. A bench can stand under a tree, so of a tree that is little more than its trunk."""
    share = 0.35 if kind == "tree" else 1.0
    return Rect(x, z, size[0] * share, size[2] * share, yaw)


def _rings(near: Point, step: float, rng: random.Random, reach: float = 180.0) -> Iterator[Point]:
    """Points all around, the near ones first."""
    yield near
    for ring in range(1, round(reach / step)):
        turn = rng.uniform(0, math.tau)
        for k in range(ring * 6):
            angle = turn + math.tau * k / (ring * 6)
            yield near[0] + math.cos(angle) * ring * step, near[1] + math.sin(angle) * ring * step


def _nearest(spots: Iterable[Spot], near: Point, reach: float) -> list[Spot]:
    found = [(math.dist((spot.x, spot.z), near), spot) for spot in spots]
    return [spot for away, spot in sorted(found, key=lambda item: item[0]) if away <= reach]


def find_spot(
    place: Place, kind: str, size: Sequence[float], near: Point, *, by_road: bool = False, exact: bool = False,
    yaw: float = 0.0, level: bool = False, rng: random.Random | None = None,
) -> Spot | None:
    """A free, dry place for a thing. ``exact`` keeps it as close to ``near`` as it can be.

    ``level`` asks for ground that is as good as flat.
    """
    rng = rng or random.Random(0)

    def fits(spot: Spot, on_road: bool = False) -> bool:
        stands = _footprint(spot.x, spot.z, size, yaw or spot.yaw, kind)
        if level and not place.level(stands):
            return False
        return place.free(stands, on_road, 0.0 if exact else _APART_M.get(kind, 0.0))

    if not exact:
        if kind == "streetlight" or by_road or kind in _BESIDE_ROADS:
            room = _BESIDE_ROADS.get(kind, 1.5) + size[2] / 2
            reach = 160.0 if by_road else _ROAD_REACH_M.get(kind, 45.0)
            spots = _nearest(place.along_roads(lambda half: half + room), near, reach)
            for apart, far in _LAMPS_APART_M if kind == "streetlight" else ((0.0, reach),):
                for spot in spots:
                    if math.dist((spot.x, spot.z), near) > far:
                        break
                    if (not apart or all(math.dist((spot.x, spot.z), lamp) >= apart for lamp in place.lamps)) \
                            and fits(spot):
                        return spot
        if kind == "vehicle":
            # On its own side of the road, with the road's direction.
            lane = _nearest(place.along_roads(lambda half: half * 0.46), near, _ROAD_REACH_M["vehicle"])
            for spot in lane:
                parked = Spot(spot.x, spot.z, spot.yaw + math.pi / 2)
                if fits(parked, on_road=True):
                    return parked
    if kind == "tree" and not exact:
        # Not in a row: each some way from the last, wherever there is room for its crown.
        crown = max(size[0], size[2])
        for x, z in _rings(near, crown * 0.8 + 1.0, rng):
            x, z = x + rng.uniform(-0.3, 0.3) * crown, z + rng.uniform(-0.3, 0.3) * crown
            spot = Spot(x, z, rng.uniform(0, math.tau))
            if rng.random() < 0.6 and place.lanes.gap(x, z) > 2.5 and place.free(
                    Rect(x, z, crown * 0.8, crown * 0.8, 0.0)):
                return spot
    for x, z in _rings(near, 1.5 if exact else 2.0, rng):
        facing = yaw
        if not exact and kind != "tree" and math.dist((x, z), near) > 0.5:
            facing = math.atan2(near[0] - x, near[1] - z)
        if fits(Spot(x, z, facing)):
            return Spot(x, z, facing)
    return None


def _middle(preview: dict[str, Any]) -> Point:
    """The building nearest the middle of the world, or the middle itself."""
    homes = [(obj["position"][0], obj["position"][2]) for obj in preview["objects"] if obj["kind"] == "building"]
    return min(homes, key=lambda spot: math.hypot(*spot), default=(0.0, 0.0))


def _is_stack(commands: Sequence[Any]) -> bool:
    """Whether these are copies of one thing that stand on each other."""
    return (all(isinstance(command, AddAssetInstance) for command in commands)
            and len({command.asset_id for command in commands}) == 1
            and any(command.position[1] > 0 for command in commands))


def _settle_stack(
    place: Place, library: dict[str, Any], commands: Sequence[Any], near: Point, rng: random.Random
) -> list[Any]:
    """A stack keeps its shape and gets one place, on ground that is as flat as it can be."""
    size = library.get(commands[0].asset_id, {}).get("size") or (2.0, 2.0, 2.0)
    wide = 2 * max(abs(command.position[0]) for command in commands) + size[0]
    whole = (wide, size[1], size[2])
    spot = (find_spot(place, "stack", whole, near, level=True, rng=rng)
            or find_spot(place, "stack", whole, near, rng=rng) or Spot(*near, 0.0))
    foot = ground(place.preview["terrain"], spot.x, spot.z)[0]
    cos, sin = math.cos(spot.yaw), math.sin(spot.yaw)
    return [command.model_copy(update={
        "position": (round(spot.x + cos * command.position[0], 3), round(foot + command.position[1], 3),
                     round(spot.z - sin * command.position[0], 3)),
        "rotation_y": round(math.remainder(spot.yaw, math.tau), 3),
    }) for command in commands]


def settle(preview: dict[str, Any], library: dict[str, Any], commands: Sequence[Any], asked: Asked) -> list[Any]:
    """The same commands, with everything they add standing where it makes sense."""
    if not any(isinstance(command, (AddObject, AddAssetInstance, DuplicateObject, MoveObject)) for command in commands):
        return list(commands)
    place, message = Place(preview), asked.message
    objects = {obj["id"]: obj for obj in preview["objects"]}
    selected = objects.get(asked.selected_object_id or "")

    def level(x: float, z: float) -> float:
        return ground(preview["terrain"], x, z)[0]

    near = (selected["position"][0], selected["position"][2]) if selected else asked.looking_at or _middle(preview)
    by_road, high = bool(_ALONG_A_ROAD.search(message)), bool(_UP_HIGH.search(message))
    says_where = bool(_SAYS_WHERE.search(message)) and not by_road
    rng = random.Random(message)
    settled = []
    if _is_stack(commands):
        return _settle_stack(place, library, commands, near, rng)
    for command in commands:
        if any(command is known for known in asked.placed):
            settled.append(command)
            continue
        moved = objects.get(command.object_id) if isinstance(command, (DuplicateObject, MoveObject)) else None
        if isinstance(command, MoveObject) and moved:
            (x, y, z), (x0, y0, z0) = command.position, moved["position"]
            if y == 0 or abs(y - y0) < 0.05:  # Only its place was asked for, so it stays as high above the ground.
                command = command.model_copy(update={"position": (x, round(level(x, z) + y0 - level(x0, z0), 2), z)})
        if isinstance(command, DuplicateObject) and moved:
            x, _, z = command.position
            spot = find_spot(place, moved["kind"], moved["size"], (x, z), exact=True,
                             yaw=float(moved.get("rotation_y") or 0), rng=rng)
            if spot:
                place.keep(moved["kind"], _footprint(spot.x, spot.z, moved["size"], spot.yaw, moved["kind"]))
                command = command.model_copy(
                    update={"position": (round(spot.x, 2), round(level(spot.x, spot.z), 2), round(spot.z, 2))})
        if not isinstance(command, (AddObject, AddAssetInstance)):
            settled.append(command)
            continue
        if isinstance(command, AddObject):
            kind, size = command.kind, command.size or _PERSON
        else:
            entry = library.get(command.asset_id, {})
            kind, size = entry.get("kind", "prop"), entry.get("size") or (2.0, 2.0, 2.0)
            if kind == "prop":  # A bench is a prop called bench.
                kind = entry.get("recipe", {}).get("archetype", kind)
        x, y, z = command.position
        # The local AI answers with the middle of the world when it doesn't know.
        chosen = says_where and (x, z) != (0, 0)
        if asked.at:
            (x, z), chosen = asked.at, True
        if chosen and high and not asked.at:
            settled.append(command.model_copy(update={"position": (x, max(y, level(x, z)), z)}))
            continue
        turned = float(command.rotation_y or 0) or asked.turn
        spot = find_spot(place, kind, size, (x, z) if chosen else near,
                         by_road=by_road and not asked.at, exact=chosen, yaw=turned, rng=rng)
        if spot is None:
            settled.append(command.model_copy(update={"position": (x, round(level(x, z), 2), z)}))
            continue
        stands = _footprint(spot.x, spot.z, size, turned or spot.yaw, kind)
        place.keep(kind, stands)
        place.added.append(stands)
        settled.append(command.model_copy(update={
            "position": (round(spot.x, 2), round(level(spot.x, spot.z), 2), round(spot.z, 2)),
            "rotation_y": turned or round(math.remainder(spot.yaw, math.tau), 3),
        }))
    return settled
