"""Hydrology for the procedural terrain engine.

Priority-flood depressions, route water downhill with D8, accumulate flow and
extract river polylines that run downstream. Everything is deterministic for a
given heightfield and seed.
"""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass

NEIGHBORS = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0), (1, 0),
    (-1, 1), (0, 1), (1, 1),
)


@dataclass
class HydrologyResult:
    filled: list[float]
    directions: list[int]
    accumulation: list[float]
    paths: list[list[int]]
    max_flow: float
    threshold: float


def _neighbors(index: int, n: int) -> list[int]:
    x = index % n
    y = index // n
    output: list[int] = []
    for dx, dy in NEIGHBORS:
        nx, ny = x + dx, y + dy
        if 0 <= nx < n and 0 <= ny < n:
            output.append(ny * n + nx)
    return output


def fill_depressions(heights: list[float], n: int, epsilon: float = 1e-5) -> list[float]:
    """Priority-flood: raise closed basins to their spill level."""
    count = n * n
    filled = list(heights)
    visited = [False] * count
    heap: list[tuple[float, int]] = []

    for x in range(n):
        for y in (0, n - 1):
            index = y * n + x
            visited[index] = True
            heapq.heappush(heap, (filled[index], index))
    for y in range(1, n - 1):
        for x in (0, n - 1):
            index = y * n + x
            visited[index] = True
            heapq.heappush(heap, (filled[index], index))

    while heap:
        level, index = heapq.heappop(heap)
        for neighbor in _neighbors(index, n):
            if visited[neighbor]:
                continue
            visited[neighbor] = True
            filled[neighbor] = max(filled[neighbor], level + epsilon)
            heapq.heappush(heap, (filled[neighbor], neighbor))
    return filled


def flow_directions(filled: list[float], n: int) -> list[int]:
    """Steepest-descent direction per cell. -1 drains off the map."""
    directions = [-1] * (n * n)
    for y in range(1, n - 1):
        for x in range(1, n - 1):
            index = y * n + x
            best = -1
            best_height = filled[index]
            for dx, dy in NEIGHBORS:
                neighbor = index + dy * n + dx
                value = filled[neighbor]
                if value < best_height - 1e-12:
                    best_height = value
                    best = neighbor
            directions[index] = best
    return directions


def flow_accumulation(filled: list[float], directions: list[int], n: int) -> list[float]:
    """Route one unit of rain from every cell to its downstream cell."""
    accumulation = [1.0] * (n * n)
    order = sorted(range(n * n), key=filled.__getitem__, reverse=True)
    for index in order:
        downstream = directions[index]
        if downstream >= 0:
            accumulation[downstream] += accumulation[index]
    return accumulation


def _sources(
    river_cells: set[int],
    directions: list[int],
    accumulation: list[float],
) -> list[int]:
    upstream = {cell: 0 for cell in river_cells}
    for cell in river_cells:
        downstream = directions[cell]
        if downstream in river_cells:
            upstream[downstream] = upstream.get(downstream, 0) + 1
    sources = [cell for cell in river_cells if upstream.get(cell, 0) == 0]
    sources.sort(key=lambda cell: accumulation[cell], reverse=True)
    return sources


def extract_rivers(
    filled: list[float],
    directions: list[int],
    accumulation: list[float],
    n: int,
    threshold: float,
    max_rivers: int = 3,
) -> list[list[int]]:
    """Trace distinct rivers from source cells down to the map edge or a sink."""
    river_cells = {index for index, value in enumerate(accumulation) if value >= threshold}
    if not river_cells:
        return []

    visited: set[int] = set()
    paths: list[list[int]] = []
    for source in _sources(river_cells, directions, accumulation):
        if source in visited:
            continue
        path: list[int] = []
        current = source
        while current >= 0 and current in river_cells and current not in visited:
            path.append(current)
            visited.add(current)
            current = directions[current]
        if len(path) >= 8:
            paths.append(path)
        if len(paths) >= max_rivers * 3:
            break

    paths.sort(key=lambda path: sum(accumulation[index] for index in path), reverse=True)
    return paths[:max_rivers]


def analyse(
    heights: list[float],
    n: int,
    *,
    river_threshold_ratio: float = 0.0025,
    max_rivers: int = 3,
    carve_depth: float = 0.012,
) -> HydrologyResult:
    """Fill basins, route flow, extract rivers and carve channels in place."""
    filled = fill_depressions(heights, n)
    directions = flow_directions(filled, n)
    accumulation = flow_accumulation(filled, directions, n)
    max_flow = max(accumulation) if accumulation else 0.0
    threshold = max(8.0, n * n * river_threshold_ratio)
    paths = extract_rivers(filled, directions, accumulation, n, threshold, max_rivers)

    for path in paths:
        for index in path:
            heights[index] = max(0.0, heights[index] - carve_depth)
            x = index % n
            y = index // n
            for dx, dy in NEIGHBORS:
                nx, ny = x + dx, y + dy
                if 0 <= nx < n and 0 <= ny < n:
                    neighbor = ny * n + nx
                    heights[neighbor] = max(0.0, heights[neighbor] - carve_depth * 0.18)

    return HydrologyResult(
        filled=filled,
        directions=directions,
        accumulation=accumulation,
        paths=paths,
        max_flow=max_flow,
        threshold=round(threshold, 2),
    )


def path_points(
    path: list[int],
    heights: list[float],
    n: int,
    size_m: float,
    accumulation: list[float],
) -> list[list[float]]:
    """Convert grid indices to world-space points in downstream order."""
    half = size_m / 2.0
    points: list[list[float]] = []
    for index in path:
        x = (index % n) / (n - 1) * size_m - half
        z = (index // n) / (n - 1) * size_m - half
        points.append([round(x, 2), round(heights[index] + 0.35, 2), round(z, 2)])
    return points


def river_width(accumulation_value: float, max_flow: float, size_m: float) -> float:
    ratio = math.sqrt(max(0.0, accumulation_value) / max(1.0, max_flow))
    return round(min(max(4.0, size_m * 0.012), 4.0 + 14.0 * ratio), 1)
