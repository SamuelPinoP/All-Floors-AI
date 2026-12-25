"""Surfaces from numbers: solids given as one smooth function, turned into clean triangles with exact normals."""

from __future__ import annotations

import numpy as np

F = np.float32


def line(*points, ends: str = "hold"):
    """A smooth curve through points (x, value) that never overshoots them, held level beyond its ends."""
    from scipy.interpolate import PchipInterpolator

    p = np.asarray(sorted(points), float)
    curve = PchipInterpolator(p[:, 0], p[:, 1], extrapolate=True)
    return lambda x: curve(np.clip(x, p[0, 0], p[-1, 0])).astype(F)


def soft(*points):
    """A curve through points (x, value) without any kink in how it bends, for bodywork that mirrors the sky."""
    from scipy.interpolate import CubicSpline

    p = np.asarray(sorted(points), float)
    curve = CubicSpline(p[:, 0], p[:, 1], bc_type="natural")

    def at(x, nu=0):
        x = np.asarray(x, float)
        held = np.clip(x, p[0, 0], p[-1, 0])
        if nu:
            return curve(held, nu).astype(F)
        # Beyond its ends it goes on straight.
        return (curve(held) + curve(held, 1) * (x - held)).astype(F)

    return at


def smax(a, b, k):
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    return -smax(-a, -b, k)


def step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def gradient(f, p, e=0.0008):
    """The way out of a solid at each point, and how fast its function grows that way."""
    g = np.empty_like(p, F)
    for i in range(3):
        d = np.zeros(3, F)
        d[i] = e
        g[:, i] = (f(p + d) - f(p - d)) / (2 * e)
    size = np.linalg.norm(g, axis=1, keepdims=True)
    return g / np.maximum(size, 1e-6), size[:, 0]


def settle(f, p, rounds=4):
    """Move points onto the surface where f is 0."""
    for _ in range(rounds):
        g, size = gradient(f, p)
        p = p - g * np.clip(f(p) / np.maximum(size, 0.2), -0.02, 0.02)[:, None]
    return p.astype(F)


def surface(f, low, high, cell, rounds=4):
    """Triangles where f is 0 inside a box, as points and faces that look outwards."""
    from skimage.measure import marching_cubes

    low, high = np.asarray(low, float), np.asarray(high, float)
    grid = np.ceil((high - low) / cell).astype(int) + 1
    axes = [low[i] + np.arange(grid[i]) * cell for i in range(3)]
    values = np.empty(grid, F)
    for i, x in enumerate(axes[0]):  # one slice at a time keeps memory small
        y, z = np.meshgrid(axes[1], axes[2], indexing="ij")
        values[i] = f(np.stack([np.full(y.size, x), y.ravel(), z.ravel()], 1).astype(F)).reshape(y.shape)
    points, faces, _, _ = marching_cubes(values, 0, spacing=(cell,) * 3)
    points = settle(f, (points + low).astype(F), rounds) if rounds else (points + low).astype(F)
    a, b, c = (points[faces[:, i]] for i in range(3))
    out, _ = gradient(f, (a + b + c) / 3)
    wrong = (np.cross(b - a, c - a) * out).sum(1) < 0
    if wrong.mean() > 0.5:
        faces = faces[:, ::-1]
    return points, faces


def cut(points, faces, value, *more):
    """Cut a mesh where `value` changes sign. Gives (points, faces, value, more...) for the part below 0 and the part above.

    Both parts share the exact points on the line, so nothing shows between them."""
    value = np.where(np.abs(value) < 1e-5, 1e-5, value).astype(F)
    sign = value[faces] > 0
    count = sign.sum(1)
    whole_low, whole_high = faces[count == 0], faces[count == 3]
    mixed, over = faces[(count == 1) | (count == 2)], sign[(count == 1) | (count == 2)]
    # Turn each cut triangle so its lonely corner comes first.
    lonely = np.where(over.sum(1) == 1, over.argmax(1), (~over).argmax(1))
    turned = np.stack([mixed[np.arange(len(mixed)), (lonely + k) % 3] for k in range(3)], 1)
    alone_high = over.sum(1) == 1
    edges = np.concatenate([turned[:, [0, 1]], turned[:, [0, 2]]])
    ordered = np.sort(edges, 1)
    unique, index = np.unique(ordered, axis=0, return_inverse=True)
    index = index.reshape(-1)
    t = (value[unique[:, 0]] / (value[unique[:, 0]] - value[unique[:, 1]]))[:, None]
    blend = lambda v: v[unique[:, 0]] + (v[unique[:, 1]] - v[unique[:, 0]]) * (t if v.ndim > 1 else t[:, 0])  # noqa: E731
    new = len(points) + index
    ab, ac = new[: len(turned)], new[len(turned):]
    tip = np.stack([turned[:, 0], ab, ac], 1)
    rest = np.concatenate([np.stack([ab, turned[:, 1], turned[:, 2]], 1), np.stack([ab, turned[:, 2], ac], 1)])
    twice = np.concatenate([alone_high, alone_high])
    all_points = np.concatenate([points, blend(points)]).astype(F)
    all_values = np.concatenate([value, np.zeros(len(unique), F)])
    extras = [np.concatenate([m, blend(m)]) for m in more]
    out = []
    for parts in ([whole_low, tip[~alone_high], rest[twice]], [whole_high, tip[alone_high], rest[~twice]]):
        kept = np.concatenate(parts)
        used, renumbered = np.unique(kept, return_inverse=True)
        out.append((all_points[used], renumbered.reshape(-1, 3), all_values[used], *[e[used] for e in extras]))
    return out
