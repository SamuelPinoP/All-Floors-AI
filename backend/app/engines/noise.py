"""Deterministic noise primitives for the terrain engine.

Pure Python on purpose: the M2 terrain pipeline has no NumPy or native
dependency. Gradient noise, value noise, fBm and ridged multifractal share
the same seeded lattice.
"""

from __future__ import annotations

import math

_MASK = 0xFFFFFFFF


def _hash2(ix: int, iy: int, seed: int) -> int:
    h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & _MASK
    h = ((h ^ (h >> 13)) * 1274126177) & _MASK
    return (h ^ (h >> 16)) & _MASK


def lattice(ix: int, iy: int, seed: int) -> float:
    """Pseudo-random value in [-1, 1] for an integer lattice point."""
    return (_hash2(ix, iy, seed) / 0x7FFFFFFF) - 1.0


def _smoothstep(t: float) -> float:
    return t * t * (3.0 - 2.0 * t)


def value_noise(x: float, y: float, seed: int = 0) -> float:
    """Smooth 2D value noise in [-1, 1]."""
    x0 = math.floor(x)
    y0 = math.floor(y)
    fx = _smoothstep(x - x0)
    fy = _smoothstep(y - y0)
    v00 = lattice(x0, y0, seed)
    v10 = lattice(x0 + 1, y0, seed)
    v01 = lattice(x0, y0 + 1, seed)
    v11 = lattice(x0 + 1, y0 + 1, seed)
    top = v00 + (v10 - v00) * fx
    bottom = v01 + (v11 - v01) * fx
    return top + (bottom - top) * fy


def fbm(
    x: float,
    y: float,
    seed: int = 0,
    octaves: int = 5,
    lacunarity: float = 2.0,
    gain: float = 0.5,
) -> float:
    """Fractal Brownian motion in roughly [-1, 1]."""
    total = 0.0
    amplitude = 1.0
    frequency = 1.0
    norm = 0.0
    for i in range(max(1, octaves)):
        total += value_noise(x * frequency, y * frequency, seed + i * 1013) * amplitude
        norm += amplitude
        amplitude *= gain
        frequency *= lacunarity
    return total / norm if norm else 0.0


def ridged(
    x: float,
    y: float,
    seed: int = 0,
    octaves: int = 4,
    lacunarity: float = 2.1,
    gain: float = 0.52,
) -> float:
    """Ridged multifractal in [0, 1]; sharp crests for mountain massifs."""
    total = 0.0
    amplitude = 1.0
    frequency = 1.0
    norm = 0.0
    for i in range(max(1, octaves)):
        n = 1.0 - abs(value_noise(x * frequency, y * frequency, seed + i * 7919))
        total += (n * n) * amplitude
        norm += amplitude
        amplitude *= gain
        frequency *= lacunarity
    return total / norm if norm else 0.0


def _gradient(ix: int, iy: int, seed: int) -> tuple[float, float]:
    """Unit gradient vector for a Perlin lattice point."""
    angle = (_hash2(ix, iy, seed) / 0xFFFFFFFF) * math.tau
    return math.cos(angle), math.sin(angle)


def perlin(x: float, y: float, seed: int = 0) -> float:
    """Gradient (Perlin-style) noise in roughly [-1, 1]."""
    x0 = math.floor(x)
    y0 = math.floor(y)
    fx = x - x0
    fy = y - y0
    u = _smoothstep(fx)
    v = _smoothstep(fy)

    g00 = _gradient(x0, y0, seed)
    g10 = _gradient(x0 + 1, y0, seed)
    g01 = _gradient(x0, y0 + 1, seed)
    g11 = _gradient(x0 + 1, y0 + 1, seed)
    n00 = g00[0] * fx + g00[1] * fy
    n10 = g10[0] * (fx - 1.0) + g10[1] * fy
    n01 = g01[0] * fx + g01[1] * (fy - 1.0)
    n11 = g11[0] * (fx - 1.0) + g11[1] * (fy - 1.0)
    top = n00 + (n10 - n00) * u
    bottom = n01 + (n11 - n01) * u
    return (top + (bottom - top) * v) * math.sqrt(2.0)


def noise_grid(n: int, frequency: float, seed: int) -> list[float]:
    """Gradient noise over an n by n map that is ``frequency`` lattice cells wide.

    The same values as ``perlin`` at each point, several times faster: a row shares its
    gradients, and a column its place between them.
    """
    step = frequency / (n - 1)
    columns = []
    for x in range(n):
        at = x * step
        cell = int(at)
        columns.append((cell, at - cell, at - cell - 1.0, _smoothstep(at - cell)))
    cells = int(frequency) + 3
    root = math.sqrt(2.0)
    out: list[float] = []
    known = -1
    for y in range(n):
        at = y * step
        cell = int(at)
        fy = at - cell
        gy = fy - 1.0
        v = _smoothstep(fy)
        if cell != known:
            top = [_gradient(i, cell, seed) for i in range(cells)]
            bottom = [_gradient(i, cell + 1, seed) for i in range(cells)]
            known = cell
        # What the row adds to each corner, once per lattice cell instead of once per point.
        t = [(gx * root, gz * fy * root) for gx, gz in top]
        b = [(gx * root, gz * gy * root) for gx, gz in bottom]
        for i, fx, fx1, u in columns:
            (ax, ay), (bx, by), (cx, cy), (dx, dy) = t[i], t[i + 1], b[i], b[i + 1]
            left = ax * fx + ay
            upper = left + (bx * fx1 + by - left) * u
            left = cx * fx + cy
            lower = left + (dx * fx1 + dy - left) * u
            out.append(upper + (lower - upper) * v)
    return out


def fbm_perlin(
    x: float,
    y: float,
    seed: int = 0,
    octaves: int = 5,
    lacunarity: float = 2.0,
    gain: float = 0.5,
) -> float:
    """Fractal Brownian motion built on gradient noise, in roughly [-1, 1]."""
    total = 0.0
    amplitude = 1.0
    frequency = 1.0
    norm = 0.0
    for i in range(max(1, octaves)):
        total += perlin(x * frequency, y * frequency, seed + i * 1319) * amplitude
        norm += amplitude
        amplitude *= gain
        frequency *= lacunarity
    return total / norm if norm else 0.0


def clamp(value: float, low: float, high: float) -> float:
    return low if value < low else high if value > high else value


def smoothstep(edge0: float, edge1: float, value: float) -> float:
    if edge0 == edge1:
        return 0.0 if value < edge0 else 1.0
    t = clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)
