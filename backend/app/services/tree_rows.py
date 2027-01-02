"""Trees that stand in order: a row along a road or a river, or an orchard (#384).

What chat adds one by one finds its own place (placing.py). These belong together, so they get their places here.
"""

from __future__ import annotations

import math
from typing import Any

from app.engines.layout import Point, Rect, resample
from app.engines.tree_kinds import KINDS
from app.services.foliage import ground
from app.services.placing import Place, find_spot

# A road or a river nearer than this leads the row. Further away it goes straight across the view.
_LEADS_M = 35.0
ORCHARD = (3, 4)


def _lines(preview: dict[str, Any]) -> list[tuple[list[Point], float]]:
    """Every road and river, as its middle and half its width."""
    return [
        ([(point[0], point[2]) for point in way["points"]], float(way.get("width_m") or way.get("width") or 0) / 2)
        for way in [*(preview.get("roads") or []), *(preview.get("rivers") or [])] if len(way["points"]) > 1
    ]


def _beside(line: list[Point], half: float, at: Point, step: float, room: float) -> list[Point]:
    """Places along a line, all on the side of it that ``at`` is on, the nearest to ``at`` in the middle of them."""
    points = resample(line, step)
    if len(points) < 3:
        return []
    ways = [(points[min(i + 1, len(points) - 1)][0] - points[max(i - 1, 0)][0],
             points[min(i + 1, len(points) - 1)][1] - points[max(i - 1, 0)][1]) for i in range(len(points))]
    near = min(range(len(points)), key=lambda i: math.dist(points[i], at))
    (x, z), (dx, dz) = points[near], ways[near]
    side = 1 if (at[0] - x) * -dz + (at[1] - z) * dx >= 0 else -1
    out = half + room
    return [(x - dz / (math.hypot(dx, dz) or 1) * out * side, z + dx / (math.hypot(dx, dz) or 1) * out * side)
            for (x, z), (dx, dz) in zip(points, ways, strict=True)]


def _in_a_row(place: Place, line: list[Point], at: Point, count: int, crown: float) -> list[Point]:
    """The best stretch of a line for ``count`` trees: with few gaps in it, and near to ``at``."""
    free = [place.free(Rect(*point, crown * 0.45, crown * 0.45, 0.0)) for point in line]
    best: tuple[float, list[Point]] = (-math.inf, [])
    for first in range(len(line)):
        if not free[first]:
            continue
        spots = [line[i] for i in range(first, min(len(line), first + count + max(1, count // 4))) if free[i]][:count]
        away = math.dist(spots[len(spots) // 2], at) / crown
        if (worth := len(spots) * 4 - away) > best[0]:
            best = (worth, spots)
    return best[1]


def row(place: Place, size: tuple[float, float, float], count: int, near: Point, ahead: Point | None,
        by_road: bool = False) -> list[Point]:
    """Where the trees of a row stand. Empty where there is no room for one."""
    crown = max(size[0], size[2])
    step = crown * 1.05 + 0.3
    spot = find_spot(place, "tree", size, near, exact=True)
    at = (spot.x, spot.z) if spot else near
    enough = min(count, max(3, round(count * 0.7)))
    leads = [(min(math.dist(point, at) for point in line), line, half) for line, half in _lines(place.preview)]
    reach = 160.0 if by_road else _LEADS_M
    for _, line, half in sorted((lead for lead in leads if lead[0] < reach), key=lambda lead: lead[0]):
        found = _in_a_row(place, _beside(line, half, at, step, crown * 0.5 + 0.8), at, count, crown)
        if len(found) >= enough:
            return found
    dx, dz = (-ahead[1], ahead[0]) if ahead else (1.0, 0.0)
    best: list[Point] = []
    # Straight across the view, or turned and moved a little where something stands in the way.
    for turn in (0.0, 0.5, -0.5, 1.0, -1.0, math.pi / 2):
        wx, wz = dx * math.cos(turn) - dz * math.sin(turn), dx * math.sin(turn) + dz * math.cos(turn)
        line = [(at[0] + wx * i * step, at[1] + wz * i * step) for i in range(-count, count + 1)]
        found = _in_a_row(place, line, at, count, crown)
        if len(found) == count:
            return found
        best = max(best, found, key=len)
    return best if len(best) >= enough else []


def orchard(place: Place, size: tuple[float, float, float], at: Point, ahead: Point | None) -> list[Point]:
    """Places in straight rows with room to walk between them."""
    step = max(size[0], size[2]) * 1.1 + 0.6
    dx, dz = (-ahead[1], ahead[0]) if ahead else (1.0, 0.0)
    rows, columns = ORCHARD
    best: list[Point] = []
    for far in range(0, 9):
        for k in range(max(1, far * 6)):
            turn = k * math.tau / max(1, far * 6)
            x, z = at[0] + math.cos(turn) * far * step, at[1] + math.sin(turn) * far * step
            spots = [(x + dx * (c - (columns - 1) / 2) * step - dz * (r - (rows - 1) / 2) * step,
                      z + dz * (c - (columns - 1) / 2) * step + dx * (r - (rows - 1) / 2) * step)
                     for r in range(rows) for c in range(columns)]
            free = [spot for spot in spots if place.free(Rect(*spot, size[0] * 0.6, size[2] * 0.6, 0.0))]
            if len(free) == len(spots):
                return free
            if len(free) > len(best):
                best = free
    return best


def stand(place: Place, command: dict[str, Any], at: Point | None, near: Point, exact: bool = True) -> dict[str, Any]:
    """The same edit with its place on the ground: that very spot, or a free one by ``near``, as near as can be if
    it's ``exact``, and with room for its crown otherwise."""
    size = command["size"]
    if at is None:
        spot = find_spot(place, command["kind"], size, near, exact=exact)
        at = (spot.x, spot.z) if spot else near
    share = 0.35 if command["kind"] == "tree" else 1.0
    place.keep(command["kind"], Rect(*at, size[0] * share, size[2] * share, 0.0))
    high = ground(place.preview["terrain"], *at)[0]
    # Every tree is turned its own way, so that the same shape doesn't show twice beside itself.
    turn = round(math.remainder(at[0] * 1.7 + at[1] * 2.3, math.tau), 3)
    turned = {"rotation_y": turn} if command["kind"] == "tree" else {}
    return command | turned | {"position": (round(at[0], 2), round(high, 2), round(at[1], 2))}


# How much larger or smaller than a grown one a tree without ages of its own is.
AGED = {"old": 1.3, "young": 0.5, "grown": 1.0}


def size_of(species: str, age: str) -> tuple[float, float] | None:
    """How wide and high a tree of this kind and age is, or None for the ones that have no ages."""
    return KINDS[species].size(age) if species in KINDS else None  # type: ignore[arg-type]
