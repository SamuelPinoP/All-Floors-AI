"""Procedural terrain engine (Milestone 2).

Builds a deterministic heightfield from the validated blueprint:
gradient-noise fBm and ridged multifractal, hydraulic and thermal erosion,
priority-flood hydrology with D8 flow, rivers, lakes, slope/curvature analysis,
biome masks and vertex normals.

The placement code keeps the same queries: ``height_at``, ``slope`` and
``is_land``. All outputs are reproducible from the blueprint seed.
"""

from __future__ import annotations

import heapq
import math
import time
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any, Callable

from app.engines import hydrology, rivers
from app.engines.erosion import hydraulic_erosion, thermal_erosion
from app.engines.noise import clamp, fbm_perlin, perlin, ridged, smoothstep
from app.schemas import TerrainSpec, WaterSpec

DEFAULT_RESOLUTION = 129
# The farthest a river is looked for around a spot, in metres. It covers the widest footprint.
RIVER_REACH_M = 48.0
# How far a lake stays below the lowest pass out of its basin.
LAKE_FREEBOARD_M = 0.8
MASK_NAMES = ("water", "sand", "grass", "rock", "snow")


@dataclass
class Heightfield:
    resolution: int
    size_m: float
    heights: list[float]
    water_level_m: float
    water_visible: bool
    seed: int
    preset: str = ""
    min_height_m: float = 0.0
    max_height_m: float = 0.0
    water_kind: str = "none"
    water_bodies: list[dict[str, Any]] = field(default_factory=list)
    rivers: list[dict[str, Any]] = field(default_factory=list)
    masks: dict[str, list[int]] = field(default_factory=dict)
    normals: list[tuple[float, float, float]] = field(default_factory=list)
    curvature: list[float] = field(default_factory=list)
    erosion: dict[str, Any] = field(default_factory=dict)
    hydrology: dict[str, Any] = field(default_factory=dict)
    stage_ms: dict[str, int] = field(default_factory=dict)
    _river_buckets: dict[tuple[int, int], list[tuple[float, ...]]] | None = None

    def height_at(self, x: float, z: float) -> float:
        """Bilinear sample in world metres (terrain centred on the origin)."""
        n = self.resolution
        half = self.size_m / 2.0
        u = clamp((x + half) / self.size_m, 0.0, 1.0) * (n - 1)
        v = clamp((z + half) / self.size_m, 0.0, 1.0) * (n - 1)
        x0, z0 = int(math.floor(u)), int(math.floor(v))
        x1, z1 = min(x0 + 1, n - 1), min(z0 + 1, n - 1)
        fx, fz = u - x0, v - z0
        h00 = self.heights[z0 * n + x0]
        h10 = self.heights[z0 * n + x1]
        h01 = self.heights[z1 * n + x0]
        h11 = self.heights[z1 * n + x1]
        top = h00 + (h10 - h00) * fx
        bottom = h01 + (h11 - h01) * fx
        return top + (bottom - top) * fz

    def is_land(self, x: float, z: float, margin_m: float = 1.0, *, over_rivers: bool = False) -> bool:
        """Dry ground at least ``margin_m`` above every sea or lake, and off every river.

        Bridges, and later piers, pass ``over_rivers`` to stand across a river.
        """
        height = self.height_at(x, z)
        clearance, river_level = self.nearest_river(x, z)
        if clearance <= margin_m:
            if not over_rivers:
                return False
            # A bridge stands over the river's water, but not over the sea or a lake at its mouth.
            height = max(height, river_level - 0.1)
            margin_m = 0.0
        if self.water_kind.startswith("sea") and height <= self.water_level_m + margin_m:
            return False
        for body in self.water_bodies:
            reach = math.hypot(x - body["center"][0], z - body["center"][1])
            if reach <= body["radius_m"] and height <= body["level_m"] + margin_m:
                return False
        return True

    def nearest_river(self, x: float, z: float) -> tuple[float, float]:
        """Metres to the edge of the nearest river, negative in it, and its water level there.

        It looks ``RIVER_REACH_M`` far. The level is minus infinity when no river is that near.
        """
        if self._river_buckets is None:
            self._river_buckets = _bucket_rivers(self.rivers)
        nearest, level = RIVER_REACH_M, -math.inf
        square = (int(x // RIVER_REACH_M), int(z // RIVER_REACH_M))
        for ax, ay, az, bx, by, bz, half_width in self._river_buckets.get(square, ()):
            dx, dz = bx - ax, bz - az
            t = clamp(((x - ax) * dx + (z - az) * dz) / max(1e-9, dx * dx + dz * dz), 0.0, 1.0)
            distance = math.hypot(x - ax - t * dx, z - az - t * dz) - half_width
            if distance < nearest:
                nearest, level = distance, ay + (by - ay) * t
        return nearest, level

    def slope(self, x: float, z: float) -> float:
        d = max(1.0, self.size_m / self.resolution)
        dx = abs(self.height_at(x + d, z) - self.height_at(x - d, z)) / (2 * d)
        dz = abs(self.height_at(x, z + d) - self.height_at(x, z - d)) / (2 * d)
        return math.hypot(dx, dz)

    def mask_at(self, name: str, x: float, z: float) -> int:
        """The nearest value, 0 to 255, of a surface mask such as "snow"."""
        n = self.resolution
        u = clamp(x / self.size_m + 0.5, 0.0, 1.0) * (n - 1)
        v = clamp(z / self.size_m + 0.5, 0.0, 1.0) * (n - 1)
        return self.masks[name][round(v) * n + round(u)]

    def normal_at(self, x: float, z: float) -> tuple[float, float, float]:
        n = self.resolution
        half = self.size_m / 2.0
        ix = int(clamp((x + half) / self.size_m, 0.0, 1.0) * (n - 1))
        iz = int(clamp((z + half) / self.size_m, 0.0, 1.0) * (n - 1))
        return self.normals[iz * n + ix]


def _bucket_rivers(described: list[dict[str, Any]]) -> dict[tuple[int, int], list[tuple[float, ...]]]:
    """River segments by the squares of ``RIVER_REACH_M`` whose spots they can be nearest to."""
    buckets: dict[tuple[int, int], list[tuple[float, ...]]] = {}
    for river in described:
        widths = river.get("widths_m") or [river["width_m"]] * len(river["points"])
        for (a, b), width in zip(pairwise(river["points"]), widths[1:], strict=True):
            half_width = width / 2
            reach = RIVER_REACH_M + half_width
            segment = (*a, *b, half_width)
            for i in range(int((min(a[0], b[0]) - reach) // RIVER_REACH_M),
                           int((max(a[0], b[0]) + reach) // RIVER_REACH_M) + 1):
                for j in range(int((min(a[2], b[2]) - reach) // RIVER_REACH_M),
                               int((max(a[2], b[2]) + reach) // RIVER_REACH_M) + 1):
                    buckets.setdefault((i, j), []).append(segment)
    return buckets


def _shape_noise(u: float, v: float, seed: int, roughness: float) -> tuple[float, float]:
    """Warped fBm and ridge values shared by every preset."""
    warp_x = fbm_perlin(u * 2.7 + 3.1, v * 2.7 + 8.2, seed + 311, octaves=2)
    warp_y = fbm_perlin(u * 2.7 + 7.4, v * 2.7 + 1.6, seed + 727, octaves=2)
    strength = 0.04 + 0.18 * roughness
    x = u * 4.6 + warp_x * strength * 1.6
    y = v * 4.6 + warp_y * strength * 1.6
    fbm = fbm_perlin(x, y, seed, octaves=4, gain=0.52)
    ridge = ridged(x * 1.15 + 4.0, y * 1.15 + 9.0, seed + 157, octaves=4)
    return fbm, ridge


def _floor_centre(preset: str, u: float, seed: int) -> float:
    """Where the floor of a valley or canyon runs, as v for each u."""
    if preset == "valley":
        return 0.5 - fbm_perlin(u * 2.2, 3.7, seed + 19, octaves=2) * 0.04
    return 0.5 + 0.10 * math.sin(u * 6.2 + (seed % 29) * 0.11) + 0.035 * fbm_perlin(u * 4.0, 2.3, seed + 73, octaves=2)


def _shape(preset: str, u: float, v: float, seed: int, roughness: float) -> float:
    """Base landform in [0, 1]. Water levels are chosen later from coverage."""
    fbm, ridge = _shape_noise(u, v, seed, roughness)
    p = (u - 0.5) * 2.0
    q = (v - 0.5) * 2.0
    d = math.hypot(p, q)
    base = 0.5 + 0.5 * fbm
    crest = clamp(0.5 + 0.5 * ridge, 0.0, 1.0)
    coast = 0.72 + 0.14 * fbm_perlin(u * 3.4 + 1.7, v * 3.4 + 5.3, seed + 991, octaves=3)

    if preset == "island":
        land = 1.0 - smoothstep(coast - 0.22, coast + 0.06, d)
        value = 0.12 + land * (0.46 + 0.34 * base + 0.10 * crest) - (1.0 - land) * 0.10
    elif preset == "mountainous_island":
        land = 1.0 - smoothstep(coast - 0.20, coast + 0.05, d)
        value = 0.08 + land * (0.24 + 0.50 * crest + 0.22 * base) - (1.0 - land) * 0.08
    elif preset == "coastal":
        shoreline = 0.36 + 0.14 * fbm_perlin(v * 3.0 + 2.1, u * 1.1 + 7.7, seed + 41, octaves=3)
        land = smoothstep(shoreline - 0.05, shoreline + 0.13, u)
        value = 0.06 + land * (0.28 + 0.38 * base + 0.22 * crest)
    elif preset == "mountains":
        value = 0.16 + 0.52 * crest + 0.26 * base
    elif preset == "hills":
        value = 0.32 + 0.34 * base + 0.08 * crest
    elif preset == "valley":
        corridor = 1.0 - smoothstep(0.06, 0.40, abs(v - _floor_centre(preset, u, seed)))
        value = 0.14 + 0.56 * crest * (1.0 - corridor * 0.78) + 0.20 * base
    elif preset == "canyon":
        gorge = 1.0 - smoothstep(0.012, 0.085, abs(v - _floor_centre(preset, u, seed)))
        terrace = round(base * 6.0) / 6.0
        value = 0.58 + 0.24 * terrace + 0.10 * crest - gorge * 0.54
    elif preset == "plateau":
        edge = max(abs(p), abs(q))
        top = 1.0 - smoothstep(0.52, 0.78, edge)
        value = 0.20 + 0.52 * top + 0.12 * base + 0.06 * crest
    elif preset == "lake":
        bowl = 1.0 - smoothstep(0.0, 0.56, d)
        value = 0.50 + 0.22 * base + 0.14 * crest - bowl * 0.42
    elif preset == "flat":
        value = 0.44 + 0.08 * base
    else:
        value = 0.32 + 0.40 * base
    return clamp(value, 0.0, 1.0)


def _lake_site(preset: str, seed: int) -> tuple[float, float]:
    if preset == "coastal":
        return 0.64, 0.5
    if preset in ("island", "mountainous_island"):
        offset_x = 0.06 * perlin(seed * 0.001, 4.2, seed + 3)
        offset_y = 0.06 * perlin(seed * 0.001, 8.7, seed + 11)
        return 0.50 + offset_x, 0.50 + offset_y
    return 0.5, 0.5


def _depress_lake(
    heights: list[float],
    n: int,
    centre: tuple[float, float],
    radius_norm: float,
    depth: float,
) -> None:
    cx, cz = centre
    for y in range(n):
        v = y / (n - 1)
        for x in range(n):
            u = x / (n - 1)
            distance = math.hypot(u - cx, v - cz)
            if distance < radius_norm * 1.7:
                heights[y * n + x] -= depth * math.exp(-((distance / radius_norm) ** 2) * 1.5)


def _basin(
    heights: list[float], n: int, start: int, inside: Callable[[int], bool]
) -> tuple[dict[int, float], float]:
    """The hollow around ``start``: for each cell, the lowest level that floods it, and the spill level.

    It walks outwards over the lowest passes until one leaves the ``inside`` area.
    """
    levels: dict[int, float] = {}
    queue = [(heights[start], start)]
    seen = {start}
    while queue:
        level, index = heapq.heappop(queue)
        if not inside(index):
            return levels, level
        levels[index] = level
        for neighbor in hydrology.neighbors(index, n):
            if neighbor not in seen:
                seen.add(neighbor)
                heapq.heappush(queue, (max(level, heights[neighbor]), neighbor))
    return levels, math.inf


def _fit_lake(
    heights: list[float],
    n: int,
    size_m: float,
    centre: tuple[float, float],
    radius_m: float,
    wanted_level: float,
    sea_level: float | None,
) -> dict[str, Any]:
    """Fill the hollow at ``centre`` to at most ``wanted_level`` and return the lake.

    The lake is drawn as a disc, so its surface must meet rising ground all the way
    round. The water stays below the lowest pass out of the hollow, and lower ground
    that the disc would cover without being part of the lake is raised to a bank.
    """
    cell = size_m / (n - 1)
    half = size_m / 2.0
    cx, cz = centre
    xs = [(index % n) * cell - half for index in range(n * n)]
    zs = [(index // n) * cell - half for index in range(n * n)]
    reach = [math.hypot(x - cx, z - cz) / radius_m for x, z in zip(xs, zs, strict=True)]
    sea = {i for i, height in enumerate(heights) if sea_level is not None and height <= sea_level}

    def inside(index: int) -> bool:
        x, y = index % n, index // n
        return (
            0 < x < n - 1
            and 0 < y < n - 1
            and reach[index] * radius_m < size_m * 0.28
            and index not in sea
        )

    def hollow() -> tuple[int, dict[int, float], float]:
        start = min((i for i in range(n * n) if reach[i] <= 0.6), key=lambda i: (heights[i], i))
        levels, spill = _basin(heights, n, start, inside)
        return start, levels, round(min(wanted_level, spill - LAKE_FREEBOARD_M), 2)

    depth = clamp(radius_m * 0.05, 2.0, 12.0)
    start, levels, level = hollow()
    if level < heights[start] + depth:
        # Hardly a hollow, so the lake would be a puddle: dig its bed and close its bank.
        for index, distance in enumerate(reach):
            if distance < 1.0:
                bed = wanted_level - depth * 1.6 * (1.0 - distance * distance)
                heights[index] = round(min(heights[index], bed), 2)
                sea.discard(index)
            elif distance < 1.5:
                bank = wanted_level + LAKE_FREEBOARD_M * (3.0 - 2.0 * distance)
                heights[index] = round(max(heights[index], bank), 2)
        start, levels, level = hollow()

    lake = [index for index, flooded_at in levels.items() if flooded_at <= level]
    cx = (min(xs[i] for i in lake) + max(xs[i] for i in lake)) / 2
    cz = (min(zs[i] for i in lake) + max(zs[i] for i in lake)) / 2
    radius = max(math.hypot(xs[i] - cx, zs[i] - cz) for i in lake) + cell * 1.5

    bank = round(level + LAKE_FREEBOARD_M, 2)
    for index in range(n * n):
        flooded_at = levels.get(index, math.inf)
        # The shore floods at its own height; a hollow behind a pass floods above it.
        if flooded_at <= level or flooded_at <= heights[index] or heights[index] >= bank:
            continue
        if math.hypot(xs[index] - cx, zs[index] - cz) < radius + cell * 1.5:
            heights[index] = bank
    return {
        "kind": "lake",
        "level_m": level,
        "center": [round(cx, 1), round(cz, 1)],
        "radius_m": round(radius, 1),
    }


def _quantile(values: list[float], ratio: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = int(clamp(ratio, 0.0, 1.0) * (len(ordered) - 1))
    return ordered[index]


def surface_maps(
    heights: list[float], n: int, size_m: float
) -> tuple[list[tuple[float, float, float]], list[float], list[float]]:
    """Per-vertex Y-up normals, curvature and raw slope from central differences."""
    cell = size_m / max(1, n - 1)
    normals: list[tuple[float, float, float]] = []
    curvature: list[float] = []
    slopes: list[float] = []
    for y in range(n):
        for x in range(n):
            index = y * n + x
            height = heights[index]
            left = heights[y * n + max(0, x - 1)]
            right = heights[y * n + min(n - 1, x + 1)]
            up = heights[max(0, y - 1) * n + x]
            down = heights[min(n - 1, y + 1) * n + x]
            nx = (left - right) / (2 * cell)
            nz = (up - down) / (2 * cell)
            inv = 1.0 / math.sqrt(nx * nx + 1.0 + nz * nz)
            normals.append((nx * inv, inv, nz * inv))
            curvature.append((left + right + up + down - 4.0 * height) / (cell * cell))
            slopes.append(math.hypot(nx, nz))
    return normals, curvature, slopes


def _analysis(
    heights: list[float],
    n: int,
    size_m: float,
    relief_m: float,
    water_level_m: float,
    sea_level_m: float,
    lake: dict[str, Any] | None,
    has_water: bool,
    preset: str,
    snow_cover: str,
    river_cells: dict[int, float],
) -> tuple[list[tuple[float, float, float]], list[float], dict[str, list[int]], dict[str, float]]:
    raw_normals, raw_curvature, raw_slopes = surface_maps(heights, n, size_m)
    normals: list[tuple[float, float, float]] = []
    curvature: list[float] = []
    masks = {name: [0] * (n * n) for name in MASK_NAMES}
    lake_cx = lake["center"][0] if lake else 0.0
    lake_cz = lake["center"][1] if lake else 0.0
    lake_radius = lake["radius_m"] if lake else 0.0
    lake_level = lake["level_m"] if lake else water_level_m
    half = size_m / 2.0
    # Snow only on high, cold peaks. Warm presets never reach the snowline.
    warm = preset in ("island", "coastal", "lake", "flat", "canyon", "plateau")
    snowline = 500.0 if warm else max(180.0, relief_m * 0.62)
    snow_end = snowline + max(60.0, relief_m * 0.18)
    if snow_cover == "none":
        snowline, snow_end = math.inf, math.inf
    elif snow_cover != "auto":
        # The prompt asked for snow: the top third of the land, or all of it down to the water.
        lowest, highest = min(heights), max(heights)
        share = 0.6 if snow_cover == "peaks" else -0.2
        snowline = lowest + (highest - lowest) * share
        snow_end = snowline + (highest - lowest) * 0.12

    for y in range(n):
        for x in range(n):
            index = y * n + x
            height = heights[index]
            nx, ny, nz = raw_normals[index]
            normals.append((round(nx, 5), round(ny, 5), round(nz, 5)))
            curvature.append(round(raw_curvature[index], 5))

            slope = raw_slopes[index]
            world_x = (x / (n - 1)) * size_m - half
            world_z = (y / (n - 1)) * size_m - half
            in_lake = lake is not None and math.hypot(world_x - lake_cx, world_z - lake_cz) <= lake_radius
            local_water = lake_level if in_lake else sea_level_m
            in_river = index in river_cells
            submerged = in_river or (has_water and height <= local_water + 0.05)
            above = height - local_water
            water = 255 if submerged else 0
            shore = (
                (1.0 - smoothstep(0.8, 5.0, above))
                if has_water and (submerged or above < 6.0)
                else 0.0
            )
            sand = 0.0 if submerged or not has_water else shore * 220.0
            if in_river or (warm and any(i in river_cells for i in (index - 1, index + 1, index - n, index + n))):
                sand = 190.0  # a sandy bed everywhere, and sandy banks in warm places
            snow = (
                smoothstep(snowline, snow_end, height) * (1.0 - smoothstep(1.5, 2.6, slope))
                if height > snowline and not submerged
                else 0.0
            )
            rock = clamp(smoothstep(0.42, 1.05, slope) * (0.0 if submerged else 1.0), 0.0, 1.0)
            grass = clamp((1.0 - rock) * (1.0 - snow) * smoothstep(0.2, 2.2, above), 0.0, 1.0)
            if not submerged and above < 0.4:
                grass = 0.0
            if preset in ("canyon", "plateau"):
                grass *= 0.25
            masks["water"][index] = water
            masks["sand"][index] = int(round(sand))
            masks["grass"][index] = int(round(grass * 255.0))
            masks["rock"][index] = int(round(rock * 255.0))
            masks["snow"][index] = int(round(snow * 255.0))

    count = n * n
    summary = {
        "slope_mean": round(sum(math.hypot(normals[i][0], normals[i][2]) for i in range(count)) / count, 4),
        "curvature_mean": round(sum(curvature) / count, 5) or 0.0,
        "curvature_abs_mean": round(sum(abs(value) for value in curvature) / count, 5),
        "sand_fraction": round(sum(1 for value in masks["sand"] if value > 127) / count, 3),
        "grass_fraction": round(sum(1 for value in masks["grass"] if value > 127) / count, 3),
        "rock_fraction": round(sum(1 for value in masks["rock"] if value > 127) / count, 3),
        "snow_fraction": round(sum(1 for value in masks["snow"] if value > 127) / count, 3),
        "water_fraction": round(sum(1 for value in masks["water"] if value > 127) / count, 3),
    }
    return normals, curvature, masks, summary


def _lay_rivers(
    heights: list[float],
    n: int,
    size_m: float,
    spec: TerrainSpec,
    water: WaterSpec,
    sea_level: float | None,
    lake: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], dict[int, float]]:
    """Shape a bed for each river the scene asks for. Returns the rivers and the cells they cover."""
    wet: dict[int, float] = {}
    if not water.river:
        return [], wet
    courses: list[rivers.Course] = []
    if spec.preset in ("valley", "canyon") and lake is None:
        courses.append(_floor_river(heights, n, size_m, spec))
    natural = rivers.natural_courses(heights, n, size_m, water.river_count, sea_level, lake)
    courses += natural[: max(0, water.river_count - len(courses))] if courses else natural
    sea, pond = rivers.flooded_cells(heights, n, size_m, sea_level, lake)
    described: list[dict[str, Any]] = []
    for course in courses:
        points, widths = rivers.lay_river(heights, n, size_m, course, wet, sea | pond)
        dx, dz = points[-1][0] - points[0][0], points[-1][2] - points[0][2]
        length = math.hypot(dx, dz) or 1.0
        index = len(described) + 1
        described.append({
            "id": f"river_{index}",
            "label": f"River {index}",
            "width_m": max(widths),
            "widths_m": widths,
            "points": points,
            "flow": "downhill",
            "flow_direction": [round(dx / length, 3), round(dz / length, 3)],
            "length_m": round(sum(math.hypot(b[0] - a[0], b[2] - a[2]) for a, b in pairwise(points)), 1),
        })
    for river in described:
        rivers.clear_the_line(heights, n, size_m, river["points"])
    return described, wet


def _floor_river(heights: list[float], n: int, size_m: float, spec: TerrainSpec) -> rivers.Course:
    """The main river of a valley or canyon: along its floor, from the higher end to the lower."""
    steps = max(24, round(size_m / 9))
    swing = 0.045 if spec.preset == "valley" else 0.008
    line = []
    for k in range(steps + 1):
        u = k / steps
        v = _floor_centre(spec.preset, u, spec.seed) + rivers.meander(size_m, u, spec.seed, swing)
        line.append(((u - 0.5) * size_m, (v - 0.5) * size_m))
    quarter = steps // 4
    if sum(rivers.height_at(heights, n, size_m, *p) for p in line[:quarter]) < sum(
        rivers.height_at(heights, n, size_m, *p) for p in line[-quarter:]
    ):
        line.reverse()
    return rivers.Course(line=line, flow=[0.35 + 0.65 * k / steps for k in range(steps + 1)])


def build_terrain(
    spec: TerrainSpec,
    water: WaterSpec,
    resolution: int | None = None,
) -> Heightfield:
    """Run the full terrain pipeline. Deterministic for a given blueprint."""
    started = time.perf_counter()
    stage_ms: dict[str, int] = {}
    n = max(33, min(257, int(resolution or DEFAULT_RESOLUTION)))
    size_m = float(spec.size_m)
    relief_m = float(spec.relief_m)
    seed = int(spec.seed)
    roughness = float(spec.roughness)
    coverage = float(spec.water_coverage)

    tick = time.perf_counter()
    heights = [
        _shape(spec.preset, x / (n - 1), y / (n - 1), seed, roughness)
        for y in range(n)
        for x in range(n)
    ]
    lake_centre = _lake_site(spec.preset, seed)
    lake_radius_norm = clamp(0.10 + coverage * 0.10, 0.08, 0.20)
    lake_depth = 0.14 + coverage * 0.10
    if water.lake:
        _depress_lake(heights, n, lake_centre, lake_radius_norm, lake_depth * 0.8)
    stage_ms["terrain"] = int((time.perf_counter() - tick) * 1000)

    tick = time.perf_counter()
    droplets = min(18000, int(n * n * 0.55))
    hydraulic = hydraulic_erosion(heights, n, seed + 101, droplets)
    thermal = thermal_erosion(hydraulic.heights, n, iterations=2, talus=0.018)
    heights = thermal.heights
    if water.lake:
        _depress_lake(heights, n, lake_centre, lake_radius_norm, lake_depth * 0.45)
    stage_ms["erosion"] = int((time.perf_counter() - tick) * 1000)

    low = min(heights)
    high = max(heights)
    span = max(1e-9, high - low)
    heights_m = [round(((value - low) / span) * relief_m, 2) for value in heights]
    min_height = min(heights_m)
    max_height = max(heights_m)

    sea_level = 0.0
    if water.sea:
        sea_level = _quantile(heights_m, coverage)
        sea_level = clamp(sea_level, min_height + relief_m * 0.015, max_height - relief_m * 0.02)
        sea_level = round(sea_level, 2)

    lake_body: dict[str, Any] | None = None
    if water.lake:
        cx, cz = lake_centre
        centre_x = (cx - 0.5) * size_m
        centre_z = (cz - 0.5) * size_m
        radius_m = lake_radius_norm * size_m
        inner = []
        for y in range(n):
            for x in range(n):
                wx = (x / (n - 1)) * size_m - size_m / 2
                wz = (y / (n - 1)) * size_m - size_m / 2
                if math.hypot(wx - centre_x, wz - centre_z) <= radius_m:
                    inner.append(heights_m[y * n + x])
        lake_level = _quantile(inner, 0.52)
        if water.sea:
            lake_level = max(lake_level, sea_level + relief_m * 0.02)
        lake_level = clamp(lake_level, min_height + relief_m * 0.01, max_height - relief_m * 0.01)
        lake_body = _fit_lake(
            heights_m, n, size_m, (centre_x, centre_z), radius_m, lake_level, sea_level if water.sea else None
        )

    tick = time.perf_counter()
    river_lines, river_cells = _lay_rivers(
        heights_m, n, size_m, spec, water, sea_level if water.sea else None, lake_body
    )
    min_height, max_height = min(heights_m), max(heights_m)
    stage_ms["hydrology"] = int((time.perf_counter() - tick) * 1000)

    water_visible = bool(water.sea or water.lake)
    water_level = sea_level if water.sea else (lake_body["level_m"] if lake_body else 0.0)
    if water.sea and water.lake:
        water_kind = "sea_and_lake"
    elif water.sea:
        water_kind = "sea"
    elif water.lake:
        water_kind = "lake"
    elif water.river:
        water_kind = "river"
    else:
        water_kind = "none"

    tick = time.perf_counter()
    normals, curvature, masks, mask_summary = _analysis(
        heights_m,
        n,
        size_m,
        relief_m,
        water_level,
        sea_level,
        lake_body,
        water_visible,
        spec.preset,
        spec.snow,
        river_cells,
    )
    stage_ms["analysis"] = int((time.perf_counter() - tick) * 1000)

    cell_area = (size_m / max(1, n - 1)) ** 2
    erosion_stats = {
        "hydraulic_droplets": hydraulic.stats["hydraulic_droplets"],
        "hydraulic_steps": hydraulic.stats["hydraulic_steps"],
        "hydraulic_moved_m3": round(float(hydraulic.stats["hydraulic_moved"]) * relief_m * cell_area, 1),
        "thermal_iterations": thermal.stats["thermal_iterations"],
        "thermal_moved_m3": round(float(thermal.stats["thermal_moved"]) * relief_m * cell_area, 1),
        "duration_ms": stage_ms["erosion"],
    }
    hydrology_stats = {
        "method": "priority-flood + D8",
        "river_count": len(river_lines),
        "flow_direction": "downhill",
        "lake_count": 1 if lake_body else 0,
        "mask_summary": mask_summary,
    }
    stage_ms["total"] = int((time.perf_counter() - started) * 1000)
    return Heightfield(
        resolution=n,
        size_m=size_m,
        heights=heights_m,
        water_level_m=round(water_level, 2),
        water_visible=water_visible,
        seed=seed,
        preset=spec.preset,
        min_height_m=round(min_height, 2),
        max_height_m=round(max_height, 2),
        water_kind=water_kind,
        water_bodies=[lake_body] if lake_body else [],
        rivers=river_lines,
        masks=masks,
        normals=normals,
        curvature=curvature,
        erosion=erosion_stats,
        hydrology=hydrology_stats,
        stage_ms=stage_ms,
    )


def build_heightfield(
    spec: TerrainSpec, water: WaterSpec, resolution: int = DEFAULT_RESOLUTION
) -> Heightfield:
    """Backward-compatible wrapper for the M0/M1 name."""
    return build_terrain(spec, water, resolution=resolution)
