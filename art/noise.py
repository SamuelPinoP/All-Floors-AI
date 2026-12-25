"""Noise and simple solids on many points at once, for sculpting with numbers."""

from __future__ import annotations

import numpy as np

F = np.float32


def _hash(ix: np.ndarray, iy: np.ndarray, iz: np.ndarray, seed: int) -> np.ndarray:
    h = ix.astype(np.uint32) * np.uint32(374761393) + iy.astype(np.uint32) * np.uint32(668265263)
    h += iz.astype(np.uint32) * np.uint32(2147483647) + np.uint32((seed * 1274126177) & 0xFFFFFFFF)
    h = (h ^ (h >> np.uint32(13))) * np.uint32(1103515245)
    h = (h ^ (h >> np.uint32(16))) * np.uint32(2654435769)
    return h ^ (h >> np.uint32(15))


_GRADIENTS = np.array(
    [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
     [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1], [1, 1, 0], [-1, 1, 0], [0, -1, 1], [0, -1, -1]], dtype=F)


def gradient(p: np.ndarray, seed: int) -> np.ndarray:
    """Smooth noise from about -1 to 1. `p` is (n, 3)."""
    cell = np.floor(p)
    f = (p - cell).astype(F)
    i = cell.astype(np.int64)
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = np.zeros(len(p), dtype=F)
    for cx in (0, 1):
        wx = u[:, 0] if cx else 1 - u[:, 0]
        for cy in (0, 1):
            wy = wx * (u[:, 1] if cy else 1 - u[:, 1])
            for cz in (0, 1):
                w = wy * (u[:, 2] if cz else 1 - u[:, 2])
                g = _GRADIENTS[_hash(i[:, 0] + cx, i[:, 1] + cy, i[:, 2] + cz, seed) & 15]
                out += w * (g[:, 0] * (f[:, 0] - cx) + g[:, 1] * (f[:, 1] - cy) + g[:, 2] * (f[:, 2] - cz))
    return out


def fbm(p: np.ndarray, scale: float, octaves: int, seed: int, gain: float = 0.5) -> np.ndarray:
    total, weight, sum_ = 0.0, 1.0, np.zeros(len(p), dtype=F)
    for i in range(octaves):
        sum_ += weight * gradient(p * (scale * 2.03**i) + i * 17.31, seed + i * 101)
        total += weight
        weight *= gain
    return sum_ / total


def ridged(p: np.ndarray, scale: float, octaves: int, seed: int, gain: float = 0.5) -> np.ndarray:
    """Sharp crests, from 0 to 1."""
    total, weight, sum_ = 0.0, 1.0, np.zeros(len(p), dtype=F)
    for i in range(octaves):
        sum_ += weight * (1 - np.abs(gradient(p * (scale * 2.07**i) + i * 9.7, seed + i * 131)) * 1.6)
        total += weight
        weight *= gain
    return np.clip(sum_ / total, 0, 1)


def cells(p: np.ndarray, seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Distance to the nearest and the next point of a jittered grid, and the nearest one's number from 0 to 1."""
    base = np.floor(p)
    f = (p - base).astype(F)
    i = base.astype(np.int64)
    first = np.full(len(p), 9.0, dtype=F)
    second = np.full(len(p), 9.0, dtype=F)
    owner = np.zeros(len(p), dtype=np.uint32)
    for cx in (-1, 0, 1):
        for cy in (-1, 0, 1):
            for cz in (-1, 0, 1):
                h = _hash(i[:, 0] + cx, i[:, 1] + cy, i[:, 2] + cz, seed)
                d = (cx + (h & 1023) / F(1023) - f[:, 0]) ** 2
                d += (cy + ((h >> 10) & 1023) / F(1023) - f[:, 1]) ** 2
                d += (cz + ((h >> 20) & 1023) / F(1023) - f[:, 2]) ** 2
                nearer = d < first
                second = np.where(nearer, first, np.minimum(second, d))
                owner = np.where(nearer, h, owner)
                first = np.where(nearer, d, first)
    return np.sqrt(first), np.sqrt(second), (_hash(owner, owner, owner, 7) & 65535) / F(65535)


def smoothstep(low: float, high: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def smooth_max(a: np.ndarray, b: np.ndarray, k: float) -> np.ndarray:
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smooth_min(a: np.ndarray, b: np.ndarray, k: float) -> np.ndarray:
    return -smooth_max(-a, -b, k)


def block(p: np.ndarray, centre, half, planes: int, rng: np.random.Generator, bite: float, k: float) -> np.ndarray:
    """Distance to a rough block: a box with `planes` corners and edges broken off."""
    q = (p - np.asarray(centre, dtype=F)) / np.asarray(half, dtype=F)
    size = float(min(half))
    d = np.full(len(p), -9.0, dtype=F)
    for axis in range(3):
        for sign in (-1, 1):
            n = np.zeros(3)
            n[axis] = sign
            n += rng.normal(0, 0.13, 3)
            n /= np.linalg.norm(n)
            d = smooth_max(d, q @ n.astype(F) - F(rng.uniform(0.86, 1.0)), k)
    for _ in range(planes):
        n = rng.normal(0, 1, 3)
        n /= np.linalg.norm(n)
        reach = np.abs(n).sum()  # how far the box's own corner is this way
        d = smooth_max(d, q @ n.astype(F) - F(reach * rng.uniform(1 - bite, 0.98)), k)
    return d * size
