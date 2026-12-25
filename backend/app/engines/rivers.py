"""Rivers that flow in a bed from their source to their mouth.

A river is a line of points with a water level that never rises downstream and a
width that grows. The ground is shaped to it: the bed lies under the water and the
banks stand above it, so the water is never buried and never floats.
Everything is deterministic for a given heightfield.
"""

from __future__ import annotations

import math
from collections.abc import Collection
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

from app.engines import hydrology
from app.engines.noise import clamp, smoothstep

# How far the water stays below the lower bank, and how high a bank is raised where there's none.
BANK_M = 0.9
# A river that rises on land grows to its width over this much of its way.
SPRING_M = 150.0
# A bank rises this steeply from the water, in metres per metre.
BANK_SLOPE = 0.55


@dataclass
class Course:
    """A river's line from source to mouth, before the ground is shaped to it."""

    line: list[tuple[float, float]]
    flow: list[float]
    """The share, 0 to 1, of the largest river's water at each point."""
    start_level: float | None = None
    """The level it leaves a lake at, when it starts in one."""
    end_level: float | None = None
    """The level of the sea, lake or river it ends in. None at the map's edge."""


def flooded_cells(
    heights: list[float], n: int, size_m: float, sea_level: float | None, lake: dict[str, Any] | None
) -> tuple[set[int], set[int]]:
    """The cells under the sea and the cells under the lake."""
    sea = {i for i, height in enumerate(heights) if sea_level is not None and height <= sea_level}
    pond: set[int] = set()
    if lake is not None:
        cell, half = size_m / (n - 1), size_m / 2
        pond = {
            i
            for i, height in enumerate(heights)
            if height <= lake["level_m"]
            and math.hypot((i % n) * cell - half - lake["center"][0], (i // n) * cell - half - lake["center"][1])
            <= lake["radius_m"]
        }
    return sea, pond


def natural_courses(
    heights: list[float],
    n: int,
    size_m: float,
    count: int,
    sea_level: float | None,
    lake: dict[str, Any] | None,
) -> list[Course]:
    """The ``count`` largest rivers that rain would make on this ground."""
    sea, pond = flooded_cells(heights, n, size_m, sea_level, lake)
    # A river runs through a lake on its way to the sea. With no sea, it ends in the lake.
    sinks = sea or pond
    flow = hydrology.route(heights, n, sinks)
    courses = []
    used: dict[int, float | None] = {}
    for path in hydrology.trace_rivers(flow, n, sinks, count):
        for reach in _split_at_lake(path, pond):
            end = reach[-1]
            end_level = None
            if end in sea:
                end_level = sea_level
            elif end in pond and lake is not None:
                end_level = lake["level_m"]
            elif end in used:
                end_level = heights[end]
            line = _smooth([_world(i, n, size_m) for i in reach])
            courses.append(Course(
                line=_wander(line, min(9.0, size_m * 0.011), reach[0]),
                flow=[flow.accumulation[i] / flow.max_flow for i in reach],
                start_level=lake["level_m"] if lake is not None and reach[0] in pond else None,
                end_level=end_level,
            ))
        used.update(dict.fromkeys(path))
    return courses


def _split_at_lake(path: list[int], pond: set[int]) -> list[list[int]]:
    """A river that runs through a lake is one river into it and one out of it."""
    wet = [k for k, index in enumerate(path) if index in pond]
    if not wet:
        return [path]
    reaches = [path[: wet[0] + 2], path[max(0, wet[-1] - 1) :]]
    return [reach for reach in reaches if len(reach) >= 7]


def _world(index: int, n: int, size_m: float) -> tuple[float, float]:
    return (index % n) / (n - 1) * size_m - size_m / 2, (index // n) / (n - 1) * size_m - size_m / 2


def _smooth(line: list[tuple[float, float]], passes: int = 6) -> list[tuple[float, float]]:
    """Round off the eight compass directions a path on a grid is made of. The ends stay."""
    for _ in range(passes):
        line = [
            line[0],
            *(((a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4)
              for a, b, c in zip(line, line[1:], line[2:], strict=False)),
            line[-1],
        ]
    return line


def _wander(line: list[tuple[float, float]], swing: float, seed: int) -> list[tuple[float, float]]:
    """Swing a course from side to side a little, since no river runs straight for long. The ends stay."""
    out = [line[0]]
    travelled = 0.0
    phase = seed % 628 / 100
    for k in range(1, len(line) - 1):
        before, here, after = line[k - 1], line[k], line[k + 1]
        travelled += math.dist(before, here)
        dx, dz = after[0] - before[0], after[1] - before[1]
        length = math.hypot(dx, dz) or 1.0
        aside = swing * min(1.0, k / 5, (len(line) - 1 - k) / 5) * (
            0.7 * math.sin(travelled / 19 + phase) + 0.45 * math.sin(travelled / 43 + 2 * phase)
        )
        out.append((here[0] - dz / length * aside, here[1] + dx / length * aside))
    return [*out, line[-1]]


def lay_river(
    heights: list[float], n: int, size_m: float, course: Course, wet: dict[int, float], flooded: Collection[int] = ()
) -> tuple[list[list[float]], list[float]]:
    """Shape the ground to a course. Returns its points at water level and its width at each.

    ``flooded`` are the cells of the sea and the lake, which get no bank.

    ``wet`` maps the cells of the rivers laid so far to their water level. A side
    stream joins them at that level and doesn't dam them, and its own cells are added.
    """
    cell = size_m / (n - 1)
    # At least two cells across: a narrower bed would fall between the grid's points.
    widest = clamp(size_m * 0.026, 2.6 * cell, 60.0)
    narrowest = clamp(widest * 0.45, 2.2 * cell, widest)
    top_flow = max(1e-9, *course.flow)
    line = course.line
    widths = [
        round(narrowest + (widest * math.sqrt(top_flow) ** 0.5 - narrowest) * math.sqrt(flow / top_flow), 1)
        if widest * math.sqrt(top_flow) ** 0.5 > narrowest else round(narrowest, 1)
        for flow in course.flow
    ]
    for k in range(1, len(widths)):
        widths[k] = max(widths[k], widths[k - 1])
    grown = _grown(line, n, size_m, wet.keys() | set(flooded))
    widths = [round(max(2.2 * cell, width * share), 1) for width, share in zip(widths, grown, strict=True)]
    levels = _water_levels(heights, n, size_m, course, widths, wet)
    dig(heights, n, size_m, line, levels, widths, wet, flooded)
    points = [[round(x, 2), round(level, 2), round(z, 2)] for (x, z), level in zip(line, levels, strict=True)]
    # The water reaches into the banks, so the ground draws its edge.
    return points, [
        round(width + cell * 0.9 if share >= 1 else max(2.6, (width + cell * 0.9) * share), 1)
        for width, share in zip(widths, grown, strict=True)]


def _grown(line: list[tuple[float, float]], n: int, size_m: float, water: Collection[int]) -> list[float]:
    """How much of its width a river has at each point. One that rises on land starts as a brook."""
    (x, z), half, cell = line[0], size_m / 2, size_m / (n - 1)
    index = int(clamp(round((z + half) / cell), 0, n - 1)) * n + int(clamp(round((x + half) / cell), 0, n - 1))
    if max(abs(x), abs(z)) > half - 3 * cell or index in water:
        return [1.0] * len(line)
    walked = [0.0]
    for a, b in pairwise(line):
        walked.append(walked[-1] + math.dist(a, b))
    reach = min(SPRING_M, walked[-1] * 0.4)
    return [0.16 + 0.84 * smoothstep(0.0, reach, way) for way in walked]


def dig(
    heights: list[float],
    n: int,
    size_m: float,
    line: list[tuple[float, float]],
    levels: list[float],
    widths: list[float],
    wet: dict[int, float],
    flooded: Collection[int] = (),
) -> None:
    """Give a river with these levels and widths its bed and its banks. See ``lay_river``."""
    cell = size_m / (n - 1)
    nearest: dict[int, tuple[float, float, float, float]] = {}
    for k, (a, b) in enumerate(pairwise(line)):
        _claim_cells(nearest, n, size_m, a, b, (levels[k], levels[k + 1]), (widths[k], widths[k + 1]))
    bed: dict[int, float] = {}
    for index, (distance, level, width, held) in nearest.items():
        half = width / 2
        ground = heights[index]
        if distance < half:
            # Shallow enough to wade, because Play has no swimming and a river can split the world.
            depth = clamp(width * 0.04, 0.4, 0.75)
            floor = level - 0.35 - depth * (1 - (distance / half) ** 2)
            bed[index] = min(ground, floor) if index in flooded or index in wet else floor
            wet[index] = level
            continue
        if index in wet or index in flooded:
            continue
        reach = distance - half
        highest = level + BANK_M + reach * BANK_SLOPE + (reach / 14) ** 2
        lowest = held + BANK_M if reach < cell * 3.5 else -math.inf
        bed[index] = max(lowest, min(ground, highest))
    for index, height in bed.items():
        heights[index] = round(height, 2)


def _water_levels(
    heights: list[float], n: int, size_m: float, course: Course, widths: list[float], wet: dict[int, float]
) -> list[float]:
    """The water level at each point: under both banks, and never higher than upstream."""
    cell = size_m / (n - 1)
    line = course.line
    end_level = course.end_level
    if end_level is not None:
        # A side stream meets the river at the river's level, not at its bed.
        x, z = line[-1]
        end_level = wet.get(_cell_at(x, z, n, size_m), end_level)
    levels: list[float] = []
    level = math.inf
    for k, (x, z) in enumerate(line):
        before, after = line[max(0, k - 1)], line[min(len(line) - 1, k + 1)]
        dx, dz = after[0] - before[0], after[1] - before[1]
        length = math.hypot(dx, dz) or 1.0
        aside = widths[k] / 2 + cell * 0.5
        nx, nz = -dz / length * aside, dx / length * aside
        banks = min(
            height_at(heights, n, size_m, x, z),
            height_at(heights, n, size_m, x + nx, z + nz),
            height_at(heights, n, size_m, x - nx, z - nz),
        )
        if k == 0 and course.start_level is not None:
            level = course.start_level
        elif course.start_level is None or k > 1:
            level = min(level, banks - BANK_M)
        if end_level is not None:
            level = max(level, end_level)
        levels.append(level)
    if end_level is not None:
        levels[-1] = end_level
    # Spread a sudden drop into rapids. An average of a falling line still only falls.
    for _ in range(4):
        levels = [
            levels[0],
            *((a + 2 * b + c) / 4 for a, b, c in zip(levels, levels[1:], levels[2:], strict=False)),
            levels[-1],
        ]
    return levels


def _claim_cells(
    nearest: dict[int, tuple[float, float, float, float]],
    n: int,
    size_m: float,
    a: tuple[float, float],
    b: tuple[float, float],
    levels: tuple[float, float],
    widths: tuple[float, float],
) -> None:
    """Give every cell near a stretch of river its distance to it, and its level and width there.

    The last value is the highest water the cell has to hold back, which on a steep
    stretch or in a bend belongs to a spot upstream of the nearest one.
    """
    cell, half = size_m / (n - 1), size_m / 2
    reach = max(widths) / 2 + max(24.0, 4 * cell)
    dx, dz = b[0] - a[0], b[1] - a[1]
    length_sq = max(1e-9, dx * dx + dz * dz)
    left = max(0, math.ceil((min(a[0], b[0]) - reach + half) / cell))
    right = min(n - 1, math.floor((max(a[0], b[0]) + reach + half) / cell))
    top = max(0, math.ceil((min(a[1], b[1]) - reach + half) / cell))
    bottom = min(n - 1, math.floor((max(a[1], b[1]) + reach + half) / cell))
    for iz in range(top, bottom + 1):
        z = iz * cell - half
        for ix in range(left, right + 1):
            x = ix * cell - half
            t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / length_sq, 0.0, 1.0)
            distance = math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)
            if distance > reach:
                continue
            index = iz * n + ix
            width = widths[0] + (widths[1] - widths[0]) * t
            level = levels[0] + (levels[1] - levels[0]) * t
            distance_, level_, width_, held = nearest.get(index, (math.inf, level, width, -math.inf))
            if distance < width / 2 + cell * 3.5:
                held = max(held, level)
            if distance < distance_:
                distance_, level_, width_ = distance, level, width
            nearest[index] = distance_, level_, width_, held


def clear_the_line(heights: list[float], n: int, size_m: float, points: list[list[float]]) -> None:
    """Lower ground that still shows through between the grid's points, once every river has its banks."""
    cell = size_m / (n - 1)
    for a, b in pairwise(points):
        steps = max(1, math.ceil(math.hypot(b[0] - a[0], b[2] - a[2]) / (cell * 0.2)))
        for step in range(steps + 1):
            t = step / steps
            x, level, z = (a[i] + (b[i] - a[i]) * t for i in range(3))
            bed = level - 0.3
            if height_at(heights, n, size_m, x, z) <= bed:
                continue
            u = clamp((x / size_m + 0.5) * (n - 1), 0, n - 1.001)
            v = clamp((z / size_m + 0.5) * (n - 1), 0, n - 1.001)
            for index in (int(v) * n + int(u), int(v) * n + int(u) + 1, (int(v) + 1) * n + int(u),
                          (int(v) + 1) * n + int(u) + 1):
                heights[index] = round(min(heights[index], bed), 2)


def height_at(heights: list[float], n: int, size_m: float, x: float, z: float) -> float:
    u = clamp((x / size_m + 0.5) * (n - 1), 0.0, n - 1.0001)
    v = clamp((z / size_m + 0.5) * (n - 1), 0.0, n - 1.0001)
    x0, z0 = int(u), int(v)
    fx, fz = u - x0, v - z0
    row = z0 * n + x0
    top = heights[row] + (heights[row + 1] - heights[row]) * fx
    bottom = heights[row + n] + (heights[row + n + 1] - heights[row + n]) * fx
    return top + (bottom - top) * fz


def _cell_at(x: float, z: float, n: int, size_m: float) -> int:
    return round((z / size_m + 0.5) * (n - 1)) * n + round((x / size_m + 0.5) * (n - 1))


def meander(length: float, along: float, seed: int, swing: float) -> float:
    """How far a river on a valley floor swings aside at ``along`` of its ``length``."""
    turns = max(1.5, length / 260)
    ends = smoothstep(0.0, 0.08, along) * (1 - smoothstep(0.92, 1.0, along))
    phase = (seed % 97) / 97 * math.tau
    return swing * ends * (0.7 * math.sin(along * turns * math.tau + phase)
                           + 0.3 * math.sin(along * turns * 1.7 * math.tau + phase * 2.3))
