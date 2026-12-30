"""Bridges that stand by themselves (#550): what they are made of, how wide and high they usually are, and their recipe.

`frontend/src/viewport/pieces/bridges.ts` draws them and says where feet go. A test compares both.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from itertools import pairwise
from typing import Any, Literal

from app.engines.rivers import height_at
from app.engines.terrain import covers

BridgeKind = Literal["wood", "stone", "steel", "rope"]

# Name, colour, and the usual width in metres.
KINDS: dict[str, tuple[str, str, float]] = {
    "wood": ("Wooden bridge", "#8a6440", 2.6),
    "stone": ("Stone bridge", "#a39c8e", 4.0),
    "steel": ("Steel bridge", "#7d8a93", 5.0),
    "rope": ("Rope bridge", "#7a5c3c", 1.6),
}
# Metres: from the ground to the deck at its ends, and from the deck to the top of its railing.
DECK, RAIL = 0.14, 1.05
# How high the middle rises over the ends, as a share of the length, and at most. A rope bridge hangs that much.
_RISE = {"wood": (0.02, 0.8), "stone": (0.05, 2.4), "steel": (0.012, 0.9), "rope": (0.02, 0.6)}


def look(asked: dict[str, Any] | None) -> dict[str, Any]:
    """Every choice about a bridge, with the usual one where nobody chose."""
    asked = {key: value for key, value in (asked or {}).items() if value is not None}
    kind = asked.get("material") if asked.get("material") in KINDS else "wood"
    return {"material": kind, "fall": round(min(20.0, max(-20.0, float(asked.get("fall") or 0.0))), 2)}


def usual_size(kind: str, long: float, fall: float = 0.0, wide: float | None = None) -> tuple[float, float, float]:
    """Length, height with its railing, and width."""
    share, most = _RISE[kind]
    return round(long, 2), round(DECK + RAIL + min(most, long * share) + abs(fall), 2), wide or KINDS[kind][2]


# ------------------------------------------------------------------ where a bridge lies
Spot = tuple[float, float]
LONGEST = 180.0
# Metres over still water that a bank has to be, so that a bridge clears it, and from its edge to the bridge's end.
_CLEAR, _ON_LAND = 0.7, 1.4


@dataclass
class Span:
    """A bridge's place: its left end, its right end, and how high the ground is at both."""

    left: Spot
    right: Spot
    low: float
    high: float

    @property
    def long(self) -> float:
        return round(math.dist(self.left, self.right), 2)

    def stands(self) -> dict[str, Any]:
        """The fields of the edit that puts a bridge there."""
        (ax, az), (bx, bz) = self.left, self.right
        return {"position": (round((ax + bx) / 2, 2), round(self.low, 2), round((az + bz) / 2, 2)),
                "rotation_y": round(math.atan2(az - bz, bx - ax), 4)}


class Waters:
    """The land and all its water, for something that has to cross it."""

    def __init__(self, preview: dict[str, Any]) -> None:
        terrain, water = preview["terrain"], preview.get("water") or {}
        self.heights, self.n, self.size = terrain["heights"], terrain["resolution"], float(terrain["size_m"])
        seen = bool(water.get("visible"))
        self.sea = float(terrain["water_level_m"]) if seen and str(water.get("kind")).startswith("sea") else None
        self.lakes = [body for body in water.get("bodies") or [] if seen]
        hidden = set(preview.get("hidden_water_ids") or [])
        self.lines: list[tuple[list[Spot], float]] = []
        self.pools: list[tuple[Spot, Spot, float]] = []
        for each in [*(river for river in preview.get("rivers") or [] if river["id"] not in hidden),
                     *(preview.get("water_features") or [])]:
            points = [(point[0], point[2]) for point in each["points"]]
            half = max([float(each.get("width_m") or each.get("width") or 0), *(each.get("widths_m") or [])]) / 2
            if each.get("kind") == "surface" and len(points) > 1:
                self.pools.append((points[0], (points[1][0] - points[0][0], points[1][1] - points[0][1]), half))
            elif len(points) > 1:
                self.lines.append((points, half))
        self.houses = [(obj["position"][0], obj["position"][2], math.hypot(obj["size"][0], obj["size"][2]) / 2)
                       for obj in preview.get("objects") or [] if obj.get("kind") == "building"]

    def at(self, x: float, z: float) -> float:
        return height_at(self.heights, self.n, self.size, x, z)

    def inside(self, x: float, z: float) -> bool:
        return max(abs(x), abs(z)) < self.size / 2 - 1

    def over(self, x: float, z: float, clear: float = 0.0) -> bool:
        """Whether water stands there, or ground that is less than ``clear`` metres over it."""
        ground = self.at(x, z)
        if self.sea is not None and ground < self.sea + clear:
            return True
        if any(ground < body["level_m"] + clear and covers(body, x, z) for body in self.lakes):
            return True
        for (cx, cz), (ax, az), half in self.pools:
            long = max(1.0, math.hypot(ax, az))
            u, v = ((x - cx) * ax + (z - cz) * az) / long, ((z - cz) * ax - (x - cx) * az) / long
            if (u / (long + clear)) ** 2 + (v / (half + clear)) ** 2 < 1:
                return True
        return any(_away(x, z, a, b) < half + clear for line, half in self.lines for a, b in pairwise(line))

    def nearest(self, near: Spot, within: float) -> Spot | None:
        """The nearest water that is too deep to wade through: the middle of a river, or a lake or sea near its edge."""
        spots = [_closest(near, a, b) for line, _ in self.lines for a, b in pairwise(line)]
        spots += [middle for middle, _, _ in self.pools]
        for ring in range(1, 40):
            reach = ring * within / 40
            found = [spot for i in range(24) if self.inside(*(spot := (near[0] + math.cos(i * math.tau / 24) * reach,
                                                                      near[1] + math.sin(i * math.tau / 24) * reach)))
                     and self.over(*spot, -0.6)] if self.sea is not None or self.lakes else []
            if found:
                spots.append(found[0])
                break
        spots = [spot for spot in spots if math.dist(spot, near) <= within and self.inside(*spot)]
        return min(spots, key=lambda spot: math.dist(spot, near), default=None)


def _closest(near: Spot, a: Spot, b: Spot) -> Spot:
    dx, dz = b[0] - a[0], b[1] - a[1]
    t = min(1.0, max(0.0, ((near[0] - a[0]) * dx + (near[1] - a[1]) * dz) / max(1e-9, dx * dx + dz * dz)))
    return a[0] + dx * t, a[1] + dz * t


def _away(x: float, z: float, a: Spot, b: Spot) -> float:
    return math.dist((x, z), _closest((x, z), a, b))


def _bank(waters: Waters, start: Spot, way: Spot) -> Spot | None:
    """The first dry place from ``start`` on, that is still dry a step further."""
    away = 0.0
    while away < LONGEST:
        x, z = start[0] + way[0] * away, start[1] + way[1] * away
        if not waters.inside(x, z):
            return None
        if not waters.over(x, z, _CLEAR) and not waters.over(x + way[0] * 2, z + way[1] * 2, _CLEAR):
            end = (x + way[0] * _ON_LAND, z + way[1] * _ON_LAND)
            return end if waters.inside(*end) else (x, z)
        away += 0.5
    return None


def between(waters: Waters, a: Spot, b: Spot) -> Span | None:
    """The way over the water between two places on land, as short as it can be on the line between them."""
    long = math.dist(a, b)
    if long < 1:
        return None
    way = ((b[0] - a[0]) / long, (b[1] - a[1]) / long)
    wet = [step for step in range(int(long) + 1) if waters.over(a[0] + way[0] * step, a[1] + way[1] * step, 0.1)]
    if not wet:
        return None
    middle = (wet[0] + wet[-1]) / 2
    return _across(waters, (a[0] + way[0] * middle, a[1] + way[1] * middle), way)


def _across(waters: Waters, over: Spot, way: Spot) -> Span | None:
    left, right = _bank(waters, over, (-way[0], -way[1])), _bank(waters, over, way)
    if not left or not right or math.dist(left, right) > LONGEST:
        return None
    return Span(left, right, waters.at(*left), waters.at(*right))


def across(waters: Waters, over: Spot, wide: float = 3.0) -> Span | None:
    """The best way across the water at a place: short, level, with both ends free. None where it has one bank only."""
    best, least = None, math.inf
    for i in range(18):
        turn = i * math.pi / 18
        span = _across(waters, over, (math.cos(turn), math.sin(turn)))
        if span is None or abs(span.high - span.low) > min(20.0, span.long * 0.35):
            continue
        taken = sum(math.hypot(x - hx, z - hz) < reach + wide / 2 + 1
                    for x, z in (span.left, span.right) for hx, hz, reach in waters.houses)
        cost = span.long + abs(span.high - span.low) * 4 + taken * 80
        if cost < least:
            best, least = span, cost
    return best


def on_ground(waters: Waters, at: Spot, turn: float, long: float) -> Span:
    """A bridge that somebody puts down on a place that isn't water: its ends follow the ground."""
    dx, dz = math.cos(turn) * long / 2, -math.sin(turn) * long / 2
    left, right = (at[0] - dx, at[1] - dz), (at[0] + dx, at[1] + dz)
    low, high = waters.at(*left), waters.at(*right)
    return Span(left, right, low, low + max(-20.0, min(20.0, high - low)))


def lay(preview: dict[str, Any], near: Spot, wide: float = 3.0, within: float = 60.0) -> Span | None:
    """Where a bridge goes across the water around a place, or None when no water there has two banks."""
    waters = Waters(preview)
    over = waters.nearest(near, within)
    if over is None:
        return None
    best = across(waters, over, wide)
    if best and best.long < 30:
        return best
    # The water is wide there, or its banks are steep. A little further on there may be a better place.
    spots = [spot for line, _ in waters.lines for a, b in pairwise(line)
             for spot in ((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in (0.0, 0.33, 0.67))]
    spots += [(over[0] + math.cos(i * math.tau / 12) * reach, over[1] + math.sin(i * math.tau / 12) * reach)
              for reach in (within * 0.25, within * 0.5, within) for i in range(12)]
    spots = sorted((spot for spot in spots if waters.inside(*spot) and math.dist(spot, over) <= max(60.0, within)
                    and waters.over(*spot)), key=lambda spot: math.dist(spot, over))
    found = [(best.long, best)] if best else []
    found += [(span.long + abs(span.high - span.low) * 2 + math.dist(spot, over) * 0.4, span)
              for spot in spots[:30] if (span := across(waters, spot, wide))]
    return min(found, key=lambda each: each[0])[1] if found else None


def from_island(preview: dict[str, Any], island: dict[str, Any], wide: float = 3.0) -> Span | None:
    """The shortest way from the nearest coast to an island. Its right end is the one on the island."""
    waters, (cx, cz) = Waters(preview), island["at"]
    best, least = None, math.inf
    for i in range(48):
        way = (math.cos(i * math.tau / 48), math.sin(i * math.tau / 48))
        shore = next((step for step in range(int(island["radius_m"] * 1.6))
                      if waters.over(cx + way[0] * step, cz + way[1] * step)), None)
        if shore is None:
            continue
        span = _across(waters, (cx + way[0] * (shore + 1), cz + way[1] * (shore + 1)), (-way[0], -way[1]))
        if span is None:
            continue
        taken = sum(math.hypot(span.left[0] - hx, span.left[1] - hz) < reach + wide / 2 + 2
                    for hx, hz, reach in waters.houses)
        cost = span.long + abs(span.high - span.low) * 4 + taken * 80
        if cost < least:
            best, least = span, cost
    return best
