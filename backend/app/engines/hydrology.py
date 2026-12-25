"""Hydrology for the procedural terrain engine.

Priority-flood depressions, route water downhill with D8, accumulate flow and
trace the largest rivers from source to mouth. Everything is deterministic for a
given heightfield and seed.
"""

from __future__ import annotations

import heapq
from collections.abc import Collection
from dataclasses import dataclass

from app.engines.noise import lattice

NEIGHBORS = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0), (1, 0),
    (-1, 1), (0, 1), (1, 1),
)


@dataclass
class FlowResult:
    directions: list[int]
    accumulation: list[float]
    max_flow: float
    uphill: list[int]
    """Every cell, the outlets first: each comes after the cell it drains to."""


def neighbors(index: int, n: int) -> list[int]:
    x = index % n
    y = index // n
    output: list[int] = []
    for dx, dy in NEIGHBORS:
        nx, ny = x + dx, y + dy
        if 0 <= nx < n and 0 <= ny < n:
            output.append(ny * n + nx)
    return output


def fill_depressions(
    heights: list[float], n: int, epsilon: float = 1e-5, sinks: Collection[int] = ()
) -> list[float]:
    """Priority-flood: raise closed basins to their spill level.

    Water leaves at the map's edge and at ``sinks``. A filled basin slopes to its way
    out by an uneven ``epsilon``, so a river crosses it in bends, not a straight line.
    """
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

    for index in sinks:
        if not visited[index]:
            visited[index] = True
            heapq.heappush(heap, (filled[index], index))

    while heap:
        level, index = heapq.heappop(heap)
        for neighbor in neighbors(index, n):
            if visited[neighbor]:
                continue
            visited[neighbor] = True
            bend = 1.6 + lattice(neighbor % n // 3, neighbor // n // 3, 7)
            filled[neighbor] = max(filled[neighbor], level + epsilon * bend)
            heapq.heappush(heap, (filled[neighbor], neighbor))
    return filled


def flow_directions(filled: list[float], n: int, sinks: Collection[int] = ()) -> list[int]:
    """Steepest-descent direction per cell. -1 drains off the map or into a sink."""
    directions = [-1] * (n * n)
    for y in range(1, n - 1):
        for x in range(1, n - 1):
            index = y * n + x
            if index in sinks:
                continue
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


def flow_accumulation(directions: list[int], uphill: list[int]) -> list[float]:
    """Route one unit of rain from every cell to its downstream cell."""
    accumulation = [1.0] * len(directions)
    for index in reversed(uphill):
        downstream = directions[index]
        if downstream >= 0:
            accumulation[downstream] += accumulation[index]
    return accumulation


def route(heights: list[float], n: int, sinks: Collection[int] = ()) -> FlowResult:
    """Where the rain on every cell runs to, and how much of it passes each cell."""
    filled = fill_depressions(heights, n, sinks=sinks)
    directions = flow_directions(filled, n, sinks)
    uphill = sorted(range(n * n), key=filled.__getitem__)
    accumulation = flow_accumulation(directions, uphill)
    dry = [value for index, value in enumerate(accumulation) if index not in sinks]
    return FlowResult(directions=directions, accumulation=accumulation, max_flow=max(dry, default=1.0),
                      uphill=uphill)


def trace_rivers(flow: FlowResult, n: int, sinks: Collection[int], count: int) -> list[list[int]]:
    """The ``count`` most important rivers, each as cells from source to mouth.

    The first one drains the most ground. Each next one is the largest that's left: a
    river of its own, or a side stream that ends on a river already found.
    """
    if count <= 0:
        return []
    upstream: dict[int, list[int]] = {}
    for index, downstream in enumerate(flow.directions):
        if downstream >= 0:
            upstream.setdefault(downstream, []).append(index)
    smallest = max(6.0, n * n * 0.0012)

    def climb(mouth: int) -> list[int]:
        path = [mouth]
        while True:
            above = [i for i in upstream.get(path[-1], ()) if i not in used]
            best = max(above, key=lambda i: (flow.accumulation[i], -i), default=None)
            if best is None or flow.accumulation[best] < smallest:
                return path
            path.append(best)

    used: set[int] = set()
    mouths = [
        index
        for index, downstream in enumerate(flow.directions)
        if index not in sinks and (downstream < 0 or downstream in sinks) and flow.accumulation[index] >= smallest
    ]
    rivers: list[list[int]] = []
    while len(rivers) < count:
        starts = [index for index in mouths if index not in used]
        starts += [i for river in rivers for cell in river[2:-2] for i in upstream.get(cell, ()) if i not in used]
        paths = [climb(start) for start in sorted(starts, key=lambda i: (-flow.accumulation[i], i))[:12]]
        paths = [path for path in paths if len(path) >= max(8, n // 12)]
        if not paths:
            break
        path = max(paths, key=lambda path: (flow.accumulation[path[0]] * len(path), -path[0]))
        used.update(path)
        downstream = flow.directions[path[0]]
        rivers.append([*reversed(path), *([downstream] if downstream >= 0 else [])])
    return rivers
