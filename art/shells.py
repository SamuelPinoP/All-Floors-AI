"""Pieces of thin bodywork: made lighter, given rounded edges, turned round an axis or drawn along a line."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from implicit import F, gradient, surface


#: How much of the full detail to make: 1 for the finest copy, less for the lighter ones.
DETAIL = [1.0]


@dataclass
class Part:
    name: str
    look: str
    points: np.ndarray
    faces: np.ndarray
    normals: np.ndarray
    #: The piece of the car that it moves with.
    node: str = "Body"


def area(points, faces) -> float:
    a, b, c = (points[faces[:, i]] for i in range(3))
    return float(np.linalg.norm(np.cross(b - a, c - a), axis=1).sum() / 2)


def borders(faces) -> np.ndarray:
    """Edges that only one face has, running the way that face does."""
    edge = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    key = np.sort(edge, 1)
    _, first, count = np.unique(key, axis=0, return_index=True, return_counts=True)
    return edge[first[count == 1]]


def thin(points, faces, per: float = 850, least: int = 24, triangles: int | None = None):
    """The same shape with fewer triangles: `per` square metre, and enough along its edges to keep them smooth."""
    import bpy
    import studio

    edge = borders(faces)
    around = float(np.linalg.norm(points[edge[:, 0]] - points[edge[:, 1]], axis=1).sum()) if len(edge) else 0.0
    per = per * DETAIL[0]
    want = int(max(24, triangles * DETAIL[0])) if triangles else int(least + per * area(points, faces) + around * per * 0.075)
    if want >= len(faces):
        return points.astype(F), faces
    item = studio.add_mesh("thin", points.astype(float), faces, False)
    change = item.modifiers.new("Lighter", "DECIMATE")
    change.ratio, change.use_collapse_triangulate = want / len(faces), True
    studio.only(item)
    bpy.ops.object.modifier_apply(modifier=change.name)
    mesh = item.data
    mesh.calc_loop_triangles()
    p, f = np.empty(len(mesh.vertices) * 3, F), np.empty(len(mesh.loop_triangles) * 3, np.int32)
    mesh.vertices.foreach_get("co", p)
    mesh.loop_triangles.foreach_get("vertices", f)
    bpy.data.objects.remove(item)
    bpy.data.meshes.remove(mesh)
    return p.reshape(-1, 3), f.reshape(-1, 3)


def _outward(points, faces, normals, keep):
    """Border edges to work on, and at each of their points the way off the panel."""
    edge = borders(faces)
    if keep is not None and len(edge):
        edge = edge[keep((points[edge[:, 0]] + points[edge[:, 1]]) / 2)]
    if not len(edge):
        return edge, np.empty(0, int), np.empty((0, 3), F), np.empty(0, int)
    along = points[edge[:, 1]] - points[edge[:, 0]]
    out = np.cross(along, normals[edge[:, 0]] + normals[edge[:, 1]])
    out /= np.linalg.norm(out, axis=1, keepdims=True) + 1e-12
    used, index = np.unique(edge, return_inverse=True)
    index = index.reshape(-1, 2)
    way = np.zeros((len(used), 3), np.float64)
    np.add.at(way, index[:, 0], out)
    np.add.at(way, index[:, 1], out)
    way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-12
    return index, used, way.astype(F), edge


def _ribbon(rings, normals, index):
    """Faces between rows of points that follow the same border."""
    count = len(rings[0])
    faces = []
    for k in range(len(rings) - 1):
        a, b = index[:, 0] + k * count, index[:, 1] + k * count
        faces += [np.stack([b, a, a + count], 1), np.stack([b, a + count, b + count], 1)]
    return np.concatenate(rings).astype(F), np.concatenate(faces), np.concatenate(normals).astype(F)


def lip(points, faces, normals, radius: float, deep: float, keep=None):
    """The rounded edge of a panel, and the fold that goes in behind it."""
    index, used, way, _ = _outward(points, faces, normals, keep)
    empty = (np.empty((0, 3), F), np.empty((0, 3), np.int64), np.empty((0, 3), F))
    if not len(used):
        return empty, empty
    p, n = points[used], normals[used]
    half = (n + way) / np.sqrt(2)
    strip = _ribbon([p, p + way * radius * 0.70 - n * radius * 0.30, p + way * radius - n * radius], [n, half, way], index)
    wall = _ribbon([p + way * radius - n * radius, p + way * radius - n * deep], [way, way], index)
    return strip, wall


def walls(top, bottom, faces, keep=None):
    """Sides that join a sheet to a copy of it that was pushed in, seen from inside the hollow."""
    edge = borders(faces)
    if keep is not None:
        edge = edge[keep((top[edge[:, 0]] + top[edge[:, 1]]) / 2)]
    a, b = edge[:, 0], edge[:, 1]
    points = np.concatenate([top[a], top[b], bottom[b], bottom[a]]).astype(F)
    n = len(a)
    i = np.arange(n)
    faces = np.concatenate([np.stack([i, i + n, i + 2 * n], 1), np.stack([i, i + 2 * n, i + 3 * n], 1)])
    flat = np.cross(top[b] - top[a], bottom[b] - top[a])
    flat /= np.linalg.norm(flat, axis=1, keepdims=True) + 1e-12
    return points, faces, np.tile(flat, (4, 1)).astype(F)


def away(axis):
    """Two directions across an axis."""
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    side = np.cross((0, 0, 1) if abs(axis[2]) < 0.9 else (1, 0, 0), axis)
    side /= np.linalg.norm(side)
    return axis, side, np.cross(axis, side)


def lathe(profile, centre, axis, sides: int, smooth: float = 0.75):
    """A shape turned round an axis. `profile` is (radius, along) and is seen from the side it is wound for: outwards when `along` grows."""
    axis, u, v = away(axis)
    r, h = np.asarray(profile, float).T
    sides = max(8, int(round(sides * DETAIL[0] ** 0.42)))
    turn = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    ring = np.cos(turn)[:, None] * u + np.sin(turn)[:, None] * v
    run = np.stack([np.diff(r), np.diff(h)], 1)
    flat = np.stack([run[:, 1], -run[:, 0]], 1)
    flat /= np.linalg.norm(flat, axis=1, keepdims=True) + 1e-12
    points, normals, faces = [], [], []
    for k in range(len(r) - 1):
        # A corner sharper than `smooth` stays a corner.
        ends = []
        for other, own in ((k - 1, k), (k + 1, k)):
            m = flat[own]
            if 0 <= other < len(flat) and flat[other] @ flat[own] > smooth:
                m = flat[other] + flat[own]
                m = m / np.linalg.norm(m)
            ends.append(m)
        base = len(points) * sides
        for j, m in ((k, ends[0]), (k + 1, ends[1])):
            points.append(np.asarray(centre) + ring * r[j] + axis * h[j])
            normals.append(ring * m[0] + axis * m[1])
        i = np.arange(sides)
        j = (i + 1) % sides
        if r[k] > 1e-6:
            faces.append(np.stack([i, j, j + sides], 1) + base)
        if r[k + 1] > 1e-6:
            faces.append(np.stack([i, j + sides, i + sides], 1) + base)
        if r[k] <= 1e-6:
            faces[-1] = np.stack([i, j + sides, i + sides], 1) + base
    return np.concatenate(points).astype(F), np.concatenate(faces), np.concatenate(normals).astype(F)


def sweep(path, outline, up, closed: bool = True):
    """An outline (forward, up) drawn along a path. Its own forward points across the path and away from `up` × path."""
    path, up = np.asarray(path, float), np.asarray(up, float)
    if DETAIL[0] < 1 and len(path) > 5:
        path = path[np.unique(np.linspace(0, len(path) - 1, max(4, int(len(path) * DETAIL[0] ** 0.5))).round().astype(int))]
    way = np.gradient(path, axis=0)
    way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-12
    front = np.cross(way, up)
    front /= np.linalg.norm(front, axis=1, keepdims=True) + 1e-12
    top = np.cross(front, way)
    shape = np.asarray(outline, float)
    points, normals, faces = [], [], []
    sides = len(shape) if closed else len(shape) - 1
    for k in range(sides):
        a, b = shape[k], shape[(k + 1) % len(shape)]
        flat = np.array([b[1] - a[1], -(b[0] - a[0])])
        flat /= np.linalg.norm(flat) + 1e-12
        base = sum(len(p) for p in points)
        points += [path + front * a[0] + top * a[1], path + front * b[0] + top * b[1]]
        normals += [front * flat[0] + top * flat[1]] * 2
        i, n = np.arange(len(path) - 1), len(path)
        faces += [np.stack([i, i + 1, i + 1 + n], 1) + base, np.stack([i, i + 1 + n, i + n], 1) + base]
    p, f, m = np.concatenate(points), np.concatenate(faces), np.concatenate(normals)
    a, b, c = (p[f[:, i]] for i in range(3))
    if (np.cross(b - a, c - a) * m[f[:, 0]]).sum() < 0:
        f = f[:, ::-1]
    return p.astype(F), f, m.astype(F)


def solid(f, low, high, cell: float, triangles: int):
    """A whole solid from its function, light, with exact normals."""
    points, faces = surface(f, low, high, cell)
    points, faces = thin(points, faces, triangles=triangles)
    normals, _ = gradient(f, points)
    return points, faces, normals


def moved(part: Part, by) -> Part:
    return Part(part.name, part.look, (part.points + np.asarray(by, F)).astype(F), part.faces, part.normals, part.node)
