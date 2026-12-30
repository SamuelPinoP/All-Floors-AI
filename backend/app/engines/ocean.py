"""An ocean along one side of a world that is there already, and islands in it (#550).

Both change the land that a preview holds, and nothing else of the world is made again: what stands on dry
ground stays where it is. The same edit makes the same coast, so a saved world can be made again from its start.
"""

from __future__ import annotations

import base64
import math
from itertools import pairwise
from typing import Any, Literal

from app.engines.noise import noise_grid
from app.engines.rivers import height_at

Spot = tuple[float, float]
Side = Literal["north", "east", "south", "west"]
SIDES: tuple[Side, ...] = ("north", "east", "south", "west")
# How much of the world an ocean takes when nobody says.
SHARE = 0.32
# Metres: how deep the bed gets, how high its beaches start, and how high an island's middle lies.
_DEEP, _BEACH, _ISLAND = 26.0, 0.25, 3.4
# Metres over the water that still count as wet for what stands there.
_WET = 0.35


def _ease(low: float, high: float, value: float) -> float:
    t = min(1.0, max(0.0, (value - low) / (high - low)))
    return t * t * (3 - 2 * t)


def from_edge(side: str, size: float, x: float, z: float) -> float:
    """Metres from the side of the world where the ocean is. North is where z is smallest."""
    return size / 2 + {"north": z, "south": -z, "west": x, "east": -x}[side]


def spot_of(side: str, size: float, away: float, along: float) -> Spot:
    """The place ``away`` metres from a side and ``along`` metres from the middle of it."""
    inside = away - size / 2
    places = {"north": (along, inside), "south": (along, -inside), "west": (inside, along), "east": (-inside, along)}
    return places[side]


def has_sea(preview: dict[str, Any]) -> bool:
    water = preview.get("water") or {}
    return bool(water.get("visible")) and str(water.get("kind")).startswith("sea")


def _slope_reach(size: float) -> float:
    """How far inland the ground goes down to the new coast."""
    return min(110.0, max(22.0, size * 0.13))


def best_side(preview: dict[str, Any], own: set[str], near: Spot | None = None) -> Side:
    """The side where an ocean takes the least: low ground, few buildings and no lake."""
    terrain = preview["terrain"]
    size, n, heights = float(terrain["size_m"]), terrain["resolution"], terrain["heights"]
    reach = SHARE * size + _slope_reach(size) * 0.5

    def cost(side: str) -> float:
        lying = [heights[iz * n + ix] for iz in range(0, n, 6) for ix in range(0, n, 6)
                 if from_edge(side, size, (ix / (n - 1) - 0.5) * size, (iz / (n - 1) - 0.5) * size) < reach]
        there = [obj for obj in preview.get("objects") or []
                 if from_edge(side, size, obj["position"][0], obj["position"][2]) < reach]
        taken = sum(1000 if obj["id"] in own else 12 if obj.get("kind") == "building" else 0.05 for obj in there)
        lakes = sum(max(0.0, reach + body["radius_m"] - from_edge(side, size, *body["center"])) * 0.3
                    for body in (preview.get("water") or {}).get("bodies") or [])
        view = from_edge(side, size, *near) / size * 8 if near else 0.0
        return sum(lying) / len(lying) + taken + lakes + view

    return min(SIDES, key=cost)


def plan(preview: dict[str, Any], side: str, share: float | None = None) -> dict[str, Any]:
    """The ocean that an edit keeps: where it lies, how much it takes and how high it stands."""
    terrain = preview["terrain"]
    size, n, heights = float(terrain["size_m"]), terrain["resolution"], terrain["heights"]
    share = min(0.6, max(0.15, share or SHARE))
    if has_sea(preview):
        level = float(terrain["water_level_m"])
    else:
        reach = share * size * 1.25 + _slope_reach(size)
        level = min((heights[iz * n + ix] for iz in range(n) for ix in range(n)
                     if from_edge(side, size, (ix / (n - 1) - 0.5) * size, (iz / (n - 1) - 0.5) * size) > reach),
                    default=min(heights)) - 0.9
    return {"side": side, "share": round(share, 3), "level_m": round(level, 2), "seed": int(terrain.get("seed") or 0)}


def _coast(ocean: dict[str, Any], size: float) -> Any:
    """How far the water reaches from its side of the world, for a place along it."""
    waves = noise_grid(64, 5.0, ocean["seed"] + 911)[64 * 20:64 * 21]
    broad = ocean["share"] * size

    def at(along: float) -> float:
        t = min(62.999, max(0.0, (along / size + 0.5) * 63))
        i = int(t)
        return broad * (1 + 0.3 * (waves[i] + (waves[i + 1] - waves[i]) * (t - i)))

    return at


def coast_at(ocean: dict[str, Any], size: float, along: float) -> float:
    return _coast(ocean, size)(along)


def _reshape(preview: dict[str, Any], shape: Any, level: float) -> list[str]:
    """Gives every place a new height and what follows from it. Returns the IDs of what stood there and is gone."""
    terrain = preview["terrain"]
    n, size, old = terrain["resolution"], float(terrain["size_m"]), terrain["heights"]
    cell = size / (n - 1)
    new = [round(shape((ix * cell) - size / 2, iz * cell - size / 2, old[iz * n + ix]), 2)
           for iz in range(n) for ix in range(n)]
    changed = {i for i, (a, b) in enumerate(zip(old, new, strict=True)) if abs(a - b) > 0.005}
    preview["terrain"] = terrain = terrain | {
        "heights": new, "min_height_m": min(new), "max_height_m": max(new), "water_level_m": level}
    _cover(terrain, changed, level)

    def moved(x: float, z: float) -> tuple[float, bool]:
        """How much lower or higher the ground is there now, and whether the sea covers it."""
        now = height_at(new, n, size, x, z)
        return now - height_at(old, n, size, x, z), now < level + _WET

    gone, objects = [], []
    for obj in preview.get("objects") or []:
        x, y, z = obj["position"]
        by, wet = moved(x, z)
        if wet and by < -0.2:
            gone.append(obj["id"])
            continue
        objects.append(obj | {"position": [x, round(y + by, 2), z]} if abs(by) > 0.005 else obj)
    if "objects" in preview:
        preview["objects"][:] = objects
    for name, line in (("roads", True), ("paths", True), ("rivers", False), ("water_features", False)):
        if preview.get(name):
            preview[name] = [kept for each in preview[name] if (kept := _shorter(each, moved, level, line))]
    mark = preview.get("landmark")
    if isinstance(mark, dict) and mark.get("object_id") in gone:
        preview["landmark"] = None
    return gone


def _shorter(line: dict[str, Any], moved: Any, level: float, dry: bool) -> dict[str, Any] | None:
    """A road, path or river on the new ground, up to where the sea begins. None when nothing is left of it."""
    points, keep, best = line["points"], [], []
    for i, (x, y, z) in enumerate(points):
        by, wet = moved(x, z)
        if wet and by < -0.2:
            if not dry and keep:  # A river ends in the sea, and not in front of it.
                keep.append((i, [x, level, z]))
            best, keep = max(best, keep, key=len), []
            continue
        keep.append((i, [x, round(y + by, 2), z]))
    best = max(best, keep, key=len)
    # Water runs down, so a river whose bed rises now is none any more.
    if not dry and line.get("kind") != "surface" and any(
            b[1][1] > a[1][1] + 0.6 and b[1][1] - a[1][1] > points[b[0]][1] - points[a[0]][1] + 0.5
            for a, b in pairwise(best)):
        return None
    if len(best) == len(points):
        return line | {"points": [point for _, point in best]}
    if len(best) < 2:
        return None
    first, last = best[0][0], best[-1][0]
    whole = {key: value[first:last + 1] for key, value in line.items()
             if isinstance(value, list) and len(value) == len(points) and key != "points"}
    return line | whole | {"points": [point for _, point in best]}


def _cover(terrain: dict[str, Any], changed: set[int], level: float) -> None:
    """Sand on the beaches, rock on the cliffs and water in the sea, where the ground is new."""
    n, heights = terrain["resolution"], terrain["heights"]
    cell = terrain["size_m"] / (n - 1)
    masks = {name: bytearray(base64.b64decode(value)) for name, value in terrain["masks"].items()}
    for i in changed:
        row, column = divmod(i, n)
        across = heights[row * n + min(n - 1, column + 1)] - heights[row * n + max(0, column - 1)]
        along = heights[min(n - 1, row + 1) * n + column] - heights[max(0, row - 1) * n + column]
        slope = math.hypot(across, along) / (2 * cell)
        above = heights[i] - level
        wet = above <= 0.05
        rock = 0.0 if wet else _ease(0.42, 1.05, slope)
        new = {"water": 255 if wet else 0, "sand": 0 if wet else (1 - _ease(0.8, 4.5, above)) * 220, "rock": rock * 255,
               "grass": 0 if above < 0.4 else (1 - rock) * _ease(0.4, 2.4, above) * 255}
        for name, value in new.items():
            if name in masks:
                masks[name][i] = round(value)
        if wet and "snow" in masks:
            masks["snow"][i] = 0
    terrain["masks"] = {name: base64.b64encode(bytes(value)).decode("ascii") for name, value in masks.items()}


def carve(preview: dict[str, Any], ocean: dict[str, Any]) -> list[str]:
    """Lets the sea in along one side. Returns the IDs of what stood there."""
    size, level, side = float(preview["terrain"]["size_m"]), float(ocean["level_m"]), ocean["side"]
    coast, inland = _coast(ocean, size), _slope_reach(size)
    lies = {"north": lambda x, z: x, "south": lambda x, z: x}.get(side, lambda x, z: z)

    # A lake that reaches into the new coast ends in front of it, behind ground that is higher than its water.
    lakes = []
    for body in (preview.get("water") or {}).get("bodies") or []:
        (cx, cz), radius = body["center"], float(body["radius_m"])
        ends = max(coast(lies(cx, cz) + radius * i / 6) for i in range(-6, 7)) + 12
        if from_edge(side, size, cx, cz) - radius < ends + inland:
            lakes.append((cx, cz, radius, float(body["level_m"]), ends))
            cut = {"north": (-size, -size, size, ends - size / 2), "south": (-size, size / 2 - ends, size, size),
                   "west": (-size, -size, ends - size / 2, size), "east": (size / 2 - ends, -size, size, size)}[side]
            body["apart"] = [*(body.get("apart") or ()), [round(value, 1) for value in cut]]

    # A river that came from where the sea is now has no source any more. Where it ran into a lake, a shore closes.
    rivers, kept = [], []
    for river in preview.get("rivers") or []:
        x, _, z = river["points"][0]
        (rivers if coast(lies(x, z)) - from_edge(side, size, x, z) > -6 else kept).append(river)
    if rivers:
        preview["rivers"] = kept
    mouths = [(river["points"][-1][0], river["points"][-1][2], max([river["width_m"], *(river.get("widths_m") or [])]))
              for river in rivers]

    def shape(x: float, z: float, height: float) -> float:
        away = from_edge(side, size, x, z)
        out = coast(lies(x, z)) - away
        if out <= -inland:
            new = height
        else:
            new = sloping(height, out)
        for cx, cz, radius, lake, ends in lakes:
            past = math.hypot(x - cx, z - cz) - radius - 4
            if past <= 0 and ends - 4 < away < ends + 10 or -12 < past < 8 and any(
                    math.hypot(x - mx, z - mz) < wide * 1.4 + 10 for mx, mz, wide in mouths):
                new = max(new, lake + 0.7)
            elif away > ends - 4:  # Past its shore the land goes down slowly, also where a river leaves it.
                new = max(new, min(height, lake + 0.7 - max(0.0, past) * 0.3))
        return new

    def sloping(height: float, out: float) -> float:
        if out <= 0:  # A beach that rises into the land behind it.
            beach = level + _BEACH + min(-out * 0.055, 2.2)
            return beach + (height - beach) * _ease(inland * 0.12, inland, -out)
        bed = level - 0.2 - 2.6 * _ease(0, 26, out) - (_DEEP - 2.8) * _ease(14, max(90.0, size * 0.2), out)
        return min(bed, height) if height < bed else bed

    gone = _reshape(preview, shape, level)
    water = preview.get("water") or {}
    kind = "sea_and_lake" if water.get("visible") and water.get("bodies") else "sea"
    preview["water"] = water | {"visible": True, "level_m": level, "kind": kind,
                                "coverage": max(float(water.get("coverage") or 0), ocean["share"]),
                                "bodies": water.get("bodies") or []}
    return gone


def island_spot(
    preview: dict[str, Any], ocean: dict[str, Any], radius: float, gap: float, along: float = 0.0
) -> Spot:
    """A place in an ocean with ``gap`` metres of water between an island there and the coast."""
    size = float(preview["terrain"]["size_m"])
    edge = size / 2 - radius - 16
    along = min(edge, max(-edge, along))
    away = max(radius + 14, min(coast_at(ocean, size, along + d) for d in (-radius, 0, radius)) - gap - radius)
    x, z = spot_of(ocean["side"], size, away, along)
    return round(x, 2), round(z, 2)


def raise_island(preview: dict[str, Any], island: dict[str, Any]) -> list[str]:
    """Raises an island with a level middle out of the sea."""
    (cx, cz), radius, level = island["at"], float(island["radius_m"]), float(preview["terrain"]["water_level_m"])
    ragged = noise_grid(32, 4.0, int(island["seed"]) + 57)[32 * 9:32 * 10]

    def shape(x: float, z: float, height: float) -> float:
        away = math.hypot(x - cx, z - cz)
        if away > radius * 2.4:
            return height
        turn = (math.atan2(z - cz, x - cx) / math.tau + 0.5) * 30
        i = int(turn)
        # Both ends of the noise meet behind the island.
        rough = ragged[i] * (1 - turn / 30) + ragged[31 - i] * (turn / 30)
        out = away - radius * (1 + 0.1 * rough)
        top = level + _ISLAND - (_ISLAND - _BEACH) * _ease(-radius * 0.3, 0, out)
        under = level + _BEACH - out * 0.42 if out > 0 else top
        return max(height, under)

    return _reshape(preview, shape, level)


def wanted(
    preview: dict[str, Any], now: dict[str, Any] | None, own: set[str], *, side: str | None = None,
    share: float | None = None, island_m: float | None = None, gap_m: float | None = None, near: Spot | None = None,
) -> dict[str, Any]:
    """The ocean that a wish comes to. ``preview`` is the world without one, and ``now`` the one it has."""
    size = float(preview["terrain"]["size_m"])
    if has_sea(preview) and not side and not (now and now.get("side")):
        # The world has a sea of its own, so only an island was asked for.
        made = {"side": None, "share": 0.0, "level_m": float(preview["terrain"]["water_level_m"]),
                "seed": int(preview["terrain"].get("seed") or 0)}
    else:
        side = side or (now or {}).get("side") or best_side(preview, own, near)
        made = plan(preview, side, share or (now or {}).get("share"))
    old = (now or {}).get("island")
    radius = island_m if island_m is not None else old["radius_m"] if old else 0.0
    made["island"] = None
    if radius:
        radius = min(max(8.0, radius), size * 0.09)
        gap = min(gap_m or (old or {}).get("gap_m") or 40.0, size * 0.12)
        at = _in_the_sea(preview, near, radius) if made["side"] is None else island_spot(
            preview, made, radius, gap, _along(made["side"], near))
        if at:
            made["island"] = {"at": at, "radius_m": round(radius, 1), "gap_m": round(gap, 1), "seed": made["seed"]}
    return made


def _along(side: str, near: Spot | None) -> float:
    return 0.0 if near is None else near[0] if side in ("north", "south") else near[1]


def _in_the_sea(preview: dict[str, Any], near: Spot | None, radius: float) -> Spot | None:
    """A place in a sea that was there already, near the shore and with room for an island."""
    terrain, level = preview["terrain"], float(preview["terrain"]["water_level_m"])
    n, size, heights = terrain["resolution"], float(terrain["size_m"]), terrain["heights"]
    near, best, least = near or (0.0, 0.0), None, math.inf
    reach = size / 2 - radius - 12
    for ix in range(-14, 15):
        for iz in range(-14, 15):
            x, z = ix * reach / 14, iz * reach / 14
            ring = [(x + math.cos(a) * (radius + 16), z + math.sin(a) * (radius + 16))
                    for a in (i * math.tau / 10 for i in range(10))]
            away = math.dist((x, z), near)
            if away < least and all(
                    max(abs(px), abs(pz)) < size / 2 and height_at(heights, n, size, px, pz) < level - 0.3
                    for px, pz in [(x, z), *ring]):
                best, least = (round(x, 2), round(z, 2)), away
    return best


def apply(preview: dict[str, Any], ocean: dict[str, Any]) -> list[str]:
    """The ocean and its island in a preview, which changes. Returns the IDs of what stood there."""
    gone = carve(preview, ocean) if ocean.get("side") else []
    if ocean.get("island"):
        gone += raise_island(preview, ocean["island"])
    preview["ocean"] = ocean  # The studio shows it, so that it can be changed by hand.
    return gone
