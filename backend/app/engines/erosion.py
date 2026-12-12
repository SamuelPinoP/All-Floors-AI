"""Erosion passes for the procedural terrain engine.

Hydraulic droplets carry sediment downhill and deposit it in flat areas.
Thermal erosion moves material off slopes steeper than a talus angle. Both
operate on a normalized 0–1 heightfield and report how much material moved.
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass


@dataclass
class ErosionResult:
    heights: list[float]
    stats: dict[str, float | int]


def _sample(heights: list[float], n: int, x: float, y: float) -> tuple[float, float, float]:
    """Bilinear height and gradient in grid units."""
    x = min(max(x, 0.0), n - 1.001)
    y = min(max(y, 0.0), n - 1.001)
    x0 = int(x)
    y0 = int(y)
    fx = x - x0
    fy = y - y0
    i = y0 * n + x0
    h00 = heights[i]
    h10 = heights[i + 1]
    h01 = heights[i + n]
    h11 = heights[i + n + 1]
    height = (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy
    gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy
    gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx
    return height, gx, gy


def _add(heights: list[float], n: int, x: float, y: float, amount: float) -> None:
    """Distribute a height change over the four cells around a point."""
    x = min(max(x, 0.0), n - 1.001)
    y = min(max(y, 0.0), n - 1.001)
    x0 = int(x)
    y0 = int(y)
    fx = x - x0
    fy = y - y0
    i = y0 * n + x0
    heights[i] += amount * (1 - fx) * (1 - fy)
    heights[i + 1] += amount * fx * (1 - fy)
    heights[i + n] += amount * (1 - fx) * fy
    heights[i + n + 1] += amount * fx * fy


def hydraulic_erosion(
    heights: list[float],
    n: int,
    seed: int,
    droplets: int,
    lifetime: int = 28,
) -> ErosionResult:
    """Particle erosion. Returns a new heightfield and measured statistics."""
    started = time.perf_counter()
    result = list(heights)
    rng = random.Random(f"terrain-erosion:{seed}")
    moved = 0.0
    steps = 0

    for _ in range(max(0, droplets)):
        x = rng.uniform(1.0, n - 2.0)
        y = rng.uniform(1.0, n - 2.0)
        dir_x = 0.0
        dir_y = 0.0
        speed = 1.0
        water = 1.0
        sediment = 0.0

        for _ in range(lifetime):
            height, grad_x, grad_y = _sample(result, n, x, y)
            dir_x = dir_x * 0.06 - grad_x * 0.94
            dir_y = dir_y * 0.06 - grad_y * 0.94
            length = math.hypot(dir_x, dir_y)
            if length < 1e-9:
                break
            dir_x /= length
            dir_y /= length
            next_x = x + dir_x
            next_y = y + dir_y
            if not (0.0 <= next_x < n - 1.0 and 0.0 <= next_y < n - 1.0):
                break
            next_height, _, _ = _sample(result, n, next_x, next_y)
            delta = next_height - height
            capacity = max(-delta, 0.0008) * speed * water * 4.0

            if sediment > capacity or delta > 0.0:
                amount = min(delta, sediment) if delta > 0.0 else sediment - capacity
                amount = min(max(amount, 0.0), sediment)
                if amount > 0.0:
                    _add(result, n, x, y, amount)
                    sediment -= amount
                    moved += amount
            else:
                amount = min((capacity - sediment) * 0.3, -delta * 0.5)
                if amount > 0.0:
                    _add(result, n, x, y, -amount)
                    sediment += amount
                    moved += amount

            speed = math.sqrt(max(0.0, speed * speed + delta * 3.0))
            water *= 0.985
            x, y = next_x, next_y
            steps += 1

    clamped = [min(1.0, max(0.0, value)) for value in result]
    return ErosionResult(
        heights=clamped,
        stats={
            "hydraulic_droplets": int(max(0, droplets)),
            "hydraulic_steps": steps,
            "hydraulic_moved": round(moved, 6),
            "hydraulic_ms": int((time.perf_counter() - started) * 1000),
        },
    )


def thermal_erosion(
    heights: list[float],
    n: int,
    iterations: int = 2,
    talus: float = 0.02,
) -> ErosionResult:
    """Move material from slopes steeper than the talus angle."""
    started = time.perf_counter()
    result = list(heights)
    moved = 0.0
    offsets = (
        (-1, -1), (0, -1), (1, -1),
        (-1, 0), (1, 0),
        (-1, 1), (0, 1), (1, 1),
    )

    for _ in range(max(0, iterations)):
        source = list(result)
        for y in range(1, n - 1):
            row = y * n
            for x in range(1, n - 1):
                index = row + x
                current = source[index]
                lowest = index
                lowest_height = current
                for dx, dy in offsets:
                    neighbor = index + dy * n + dx
                    value = source[neighbor]
                    if value < lowest_height:
                        lowest_height = value
                        lowest = neighbor
                difference = current - lowest_height
                if difference > talus:
                    amount = (difference - talus) * 0.5
                    result[index] -= amount
                    result[lowest] += amount
                    moved += amount

    clamped = [min(1.0, max(0.0, value)) for value in result]
    return ErosionResult(
        heights=clamped,
        stats={
            "thermal_iterations": int(max(0, iterations)),
            "thermal_moved": round(moved, 6),
            "thermal_ms": int((time.perf_counter() - started) * 1000),
        },
    )
