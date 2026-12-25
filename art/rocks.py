"""Rocks: sculpted with numbers on a fine grid, then made light enough for a game.

    python art/rocks.py [name ...] [--draft]
"""

from __future__ import annotations

import hashlib
import inspect
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from noise import block, cells, fbm, gradient, ridged, smooth_max, smooth_min, smoothstep  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "models" / "rocks"


def joints(p, d, way, gap, wide, deep, seed, share=0.5):
    """Cut cracks into a rock along nearly parallel planes, the way it splits."""
    way = np.asarray(way, float)
    way = (way / np.linalg.norm(way)).astype(np.float32)
    ragged = fbm(p, 0.55, 2, seed) * 0.35 + fbm(p, 3.1, 3, seed + 1) * 0.06
    run = (p @ way + ragged) / gap + 0.37
    away = np.abs(run - np.round(run)) * gap
    # A crack opens slowly, is widest somewhere along its way, and closes with its depth.
    there = 0.5 + 0.8 * gradient(p * 0.7 + np.round(run)[:, None] * 5.3, seed + 5) + 0.18 * fbm(p, 2.3, 2, seed + 7)
    there = smoothstep(0.86 - share, 1.45 - share, there)
    cut = wide * 1.25 * there * np.clip(1 + d / (deep * (0.35 + 0.65 * there)), 0, 1.2) - away - 0.12 * wide
    return smooth_max(d, cut, wide * 0.35)


def granite(p, spec, rng):
    q = p + 0.09 * np.stack([gradient(p * 0.9, 11 + i) for i in range(3)], 1)
    d = None
    for centre, half, planes, bite in spec["blocks"]:
        one = block(q, centre, half, planes, rng, bite, 0.035)
        d = one if d is None else smooth_min(d, one, 0.05)
    size = spec["size"]
    # Pieces that broke off along the grain, leaving steps.
    near, next_, number = cells(q * np.array([1.0, 1.0, 1.5], np.float32) * (2.1 / size), spec["seed"] + 3)
    d = d + (number - 0.5) * 0.075 * size * smoothstep(0.02, 0.14, next_ - near)
    near, next_, number = cells((q + 0.05 * p[:, [1, 2, 0]]) * (5.2 / size), spec["seed"] + 4)
    d += (number - 0.5) * 0.026 * size * smoothstep(0.02, 0.2, next_ - near)
    for way, gap, wide in spec.get("joints", []):
        d = joints(q, d, way, gap, wide, 0.16 * size, spec["seed"] + int(gap * 100))
    d += fbm(p, 1.6 / size, 3, spec["seed"] + 6) * 0.05 * size
    d += (0.62 - ridged(p, 4.2 / size, 4, spec["seed"] + 7)) * 0.045 * size
    d += fbm(p, 15 / size, 4, spec["seed"] + 8, 0.6) * 0.022 * size
    return d


def sandstone(p, spec, rng):
    size, seed = spec["size"], spec["seed"]
    q = p + 0.10 * size * np.stack([gradient(p * (0.8 / size), seed + i) for i in range(3)], 1)
    # Hard beds stand out and soft ones wear back, a little tilted.
    height = p[:, 2] + 0.05 * p[:, 0] + 0.03 * size * gradient(p * (0.9 / size), seed + 9)
    thick = height * (7.5 / size)
    bed = np.floor(thick + 0.6 * np.sin(thick * 1.7))
    hard = (np.abs(np.sin(bed * 91.7 + seed)) * 437.5) % 1.0
    into = (thick + 0.6 * np.sin(thick * 1.7)) - bed
    edge = np.minimum(into, 1 - into)
    d = None
    for centre, half, planes, bite in spec["blocks"]:
        one = block(q, centre, half, planes, rng, bite, 0.05)
        d = one if d is None else smooth_min(d, one, 0.06)
    d = d + (0.5 - hard) * 0.12 * size * spec.get("ledge", 1.0) + 0.05 * size * (1 - smoothstep(0.0, 0.13, edge))
    fine = height * (38 / size)
    d += (np.abs(fine - np.round(fine)) - 0.25) * 0.012 * size * (1 - hard)
    for way, gap, wide in spec.get("joints", []):
        d = joints(q, d, way, gap, wide, 0.14 * size, seed + int(gap * 100), 0.45)
    near, next_, number = cells(q * np.array([1.0, 1.0, 1.9], np.float32) * (2.4 / size), seed + 3)
    d += (number - 0.5) * 0.06 * size * smoothstep(0.02, 0.16, next_ - near)
    # Wind and water leave hollows in the softer beds.
    near, _, number = cells(p * np.array([1.0, 1.0, 1.6], np.float32) * (5 / size), seed + 14)
    d += 0.035 * size * smoothstep(0.42, 0.12, near) * (number > 0.72) * (1 - hard)
    d += fbm(p, 2.0 / size, 3, seed + 6) * 0.045 * size
    d += fbm(p, 14 / size, 4, seed + 8, 0.6) * 0.016 * size
    return d


def river(p, spec, rng):
    """Rolled smooth by water: a squashed ball with a few flat sides left."""
    size, seed = spec["size"], spec["seed"]
    q = p + 0.16 * size * np.stack([gradient(p * (0.8 / size), seed + i) for i in range(3)], 1)
    d = None
    for centre, half, planes, bite in spec["blocks"]:
        half = np.asarray(half, np.float32)
        r = (q - np.asarray(centre, np.float32)) / half
        one = (np.linalg.norm(r, axis=1) - 1) * half.min()
        for _ in range(planes):
            n = rng.normal(0, 1, 3)
            one = smooth_max(one, (r @ (n / np.linalg.norm(n)).astype(np.float32) - rng.uniform(1 - bite, 0.95)) * half.min(), 0.10 * size)
        d = one if d is None else smooth_min(d, one, 0.02)
    d += fbm(p, 1.7 / size, 3, seed + 6) * 0.05 * size
    d += fbm(p, 20 / size, 4, seed + 8, 0.6) * 0.007 * size
    near, _, number = cells(p * (10 / size), seed + 4)
    return d + 0.010 * size * smoothstep(0.30, 0.08, near) * (number > 0.8)


#: name -> how it is sculpted. Sizes are metres; z is up, and the ground is at z = 0.
ROCKS = {
    "granite_boulder_a": dict(kind=granite, seed=11, size=1.0, blocks=[((0, 0, 0.42), (0.86, 0.68, 0.62), 13, 0.42)], joints=[((0.9, 0.2, 0.3), 0.55, 0.018)]),
    "granite_boulder_b": dict(kind=granite, seed=23, size=1.0, blocks=[((0, 0, 0.55), (0.62, 0.70, 0.78), 14, 0.40), ((0.62, 0.25, 0.16), (0.46, 0.42, 0.36), 9, 0.4)], joints=[((0.2, 0.9, 0.25), 0.6, 0.02)]),
    "granite_boulder_c": dict(kind=granite, seed=37, size=1.0, blocks=[((0, 0, 0.28), (1.05, 0.72, 0.42), 12, 0.42)], joints=[((0.1, 0.25, 0.95), 0.34, 0.016)]),
    "granite_slab_a": dict(kind=granite, seed=41, size=1.3, blocks=[((0, 0, 0.16), (1.5, 1.05, 0.36), 10, 0.34), ((-0.3, 0.12, 0.50), (1.0, 0.78, 0.26), 9, 0.36)], joints=[((0.9, 0.35, 0.1), 0.95, 0.022)]),
    "granite_cliff_a": dict(kind=granite, seed=53, size=2.6, blocks=[((0, 0, 1.5), (1.9, 1.1, 2.2), 13, 0.36), ((1.5, 0.35, 0.8), (1.1, 0.95, 1.35), 11, 0.38), ((-1.5, 0.2, 0.55), (1.0, 0.9, 1.0), 10, 0.4)], joints=[((0.95, 0.15, 0.05), 1.05, 0.05), ((0.05, 0.1, 0.98), 1.25, 0.035)]),
    "granite_spire_a": dict(kind=granite, seed=67, size=2.2, blocks=[((0, 0, 1.8), (0.95, 0.85, 2.7), 14, 0.42), ((0.75, 0.2, 0.8), (0.7, 0.7, 1.4), 11, 0.4), ((-0.7, -0.25, 0.45), (0.75, 0.7, 0.85), 10, 0.4)], joints=[((0.92, 0.3, 0.1), 0.8, 0.045), ((0.05, 0.12, 0.98), 1.1, 0.03)]),
    "sandstone_block_a": dict(kind=sandstone, seed=71, size=1.2, blocks=[((0, 0, 0.55), (1.15, 0.85, 0.80), 9, 0.30)], joints=[((0.96, 0.2, 0.05), 0.95, 0.03)]),
    "sandstone_block_b": dict(kind=sandstone, seed=83, size=1.2, blocks=[((0, 0, 0.30), (1.45, 0.95, 0.46), 9, 0.32), ((0.35, 0.1, 0.72), (0.85, 0.66, 0.36), 8, 0.32)], joints=[((0.3, 0.95, 0.05), 0.9, 0.03)]),
    "sandstone_cliff_a": dict(kind=sandstone, seed=97, size=3.0, blocks=[((0, 0, 1.6), (2.5, 1.2, 2.3), 10, 0.28), ((1.9, 0.5, 0.7), (1.3, 1.1, 1.2), 9, 0.32)], joints=[((0.97, 0.12, 0.03), 1.5, 0.06), ((0.2, 0.97, 0.03), 1.7, 0.05)]),
    "sandstone_hoodoo_a": dict(kind=sandstone, seed=109, size=2.2, ledge=1.25, blocks=[((0, 0, 0.5), (1.35, 1.2, 0.9), 14, 0.42), ((0.05, 0.05, 1.7), (0.86, 0.80, 1.3), 13, 0.40), ((0.0, 0.08, 2.9), (0.60, 0.56, 1.0), 12, 0.40), ((0.1, 0.0, 4.0), (0.95, 0.86, 0.50), 14, 0.40)], joints=[((0.96, 0.25, 0.05), 1.3, 0.05)]),
    "river_stone_a": dict(kind=river, seed=127, size=0.8, blocks=[((0, 0, 0.16), (0.74, 0.52, 0.34), 4, 0.28)]),
    "river_stone_b": dict(kind=river, seed=131, size=0.8, blocks=[((0, 0, 0.14), (0.56, 0.47, 0.31), 4, 0.28), ((0.66, 0.24, 0.05), (0.30, 0.25, 0.20), 3, 0.25), ((0.30, -0.52, 0.02), (0.22, 0.19, 0.14), 3, 0.25)]),
}


def sculpt(name: str, steps: int):
    """The finished rock as a fine mesh, cut off a little way under the ground."""
    from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter
    from skimage.measure import marching_cubes

    spec = ROCKS[name]
    low = np.min([np.array(c) - np.array(h) for c, h, *_ in spec["blocks"]], 0) - 0.16 * spec["size"]
    high = np.max([np.array(c) + np.array(h) for c, h, *_ in spec["blocks"]], 0) + 0.16 * spec["size"]
    floor = -0.10 * spec["size"]
    low[2] = floor - 0.04 * spec["size"]
    cell = float((high - low).max() / steps)
    grid = np.ceil((high - low) / cell).astype(int) + 1
    axes = [low[i] + np.arange(grid[i]) * cell for i in range(3)]
    points = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3).astype(np.float32)
    # A quick look first, so the slow part only runs near the surface.
    rough = np.full(len(points), 9.0, np.float32)
    rng = np.random.default_rng(spec["seed"])
    for centre, half, planes, bite in spec["blocks"]:
        rough = np.minimum(rough, block(points, centre, half, planes, rng, bite, 0.05))
    near = np.abs(rough) < 0.26 * spec["size"]
    value = np.where(rough > 0, 1.0, -1.0).astype(np.float32) * 0.3 * spec["size"]
    found = np.concatenate([spec["kind"](part, spec, np.random.default_rng(spec["seed"]))
                            for part in np.array_split(points[near], max(1, int(near.sum() // 1_500_000)))])
    value[near] = np.clip(found, -0.3 * spec["size"], 0.3 * spec["size"])
    value = np.maximum(value, floor - points[:, 2])
    solid = value.reshape(grid)
    fine = marching_cubes(solid, 0, spacing=(cell,) * 3)
    # The light model is made from a copy with its cracks filled: they live on in the pictures.
    reach = 0.045 * spec["size"] / cell
    edge = int(reach) + 3
    inside = np.pad(solid <= 0, edge)
    wide = distance_transform_edt(~inside) < reach
    filled = binary_fill_holes(inside | (distance_transform_edt(wide) >= reach))
    closed = marching_cubes(gaussian_filter(filled.astype(np.float32), max(1.0, reach * 0.35)), 0.5, spacing=(cell,) * 3)
    return keep_largest((fine[0] + low).astype(np.float32), fine[1]), keep_largest((closed[0] - edge * cell + low).astype(np.float32), closed[1][:, ::-1]), None


def keep_largest(points, faces):
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    n = len(points)
    links = coo_matrix((np.ones(len(faces) * 2), (np.r_[faces[:, 0], faces[:, 1]], np.r_[faces[:, 1], faces[:, 2]])), (n, n))
    _, part = connected_components(links, directed=False)
    main = np.bincount(part).argmax()
    kept = part == main
    number = np.cumsum(kept) - 1
    return points[kept], number[faces[kept[faces[:, 0]]]]


def surface(points, faces):
    """Which way each point faces, and how hollow (below 0) or raised it is, close up and more broadly."""
    from scipy.sparse import coo_matrix, diags

    a, b, c = (points[faces[:, i]] for i in range(3))
    flat = np.cross(b - a, c - a)
    normal = np.stack([np.bincount(faces.reshape(-1), np.repeat(flat[:, i], 3), len(points)) for i in range(3)], 1)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    if normal[:, 2][points[:, 2].argmax()] < 0:
        raise ValueError("the rock is inside out")
    edge = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    join = coo_matrix((np.ones(len(edge) * 2, np.float32), (np.r_[edge[:, 0], edge[:, 1]], np.r_[edge[:, 1], edge[:, 0]])), (len(points),) * 2).tocsr()
    join.data[:] = 1
    join = diags(1 / np.asarray(join.sum(1)).reshape(-1)) @ join
    length = np.linalg.norm(points[edge[:, 0]] - points[edge[:, 1]], axis=1).mean()
    out, soft = [], points.astype(np.float32)
    for rounds in (6, 40):
        soft = points.astype(np.float32)
        for _ in range(rounds):
            soft = join @ soft
        out.append(((points - soft) * normal).sum(1) / (length * np.sqrt(rounds)))
    return normal, out[0], out[1]


def tone(points, faces, spec):
    """Colour and roughness at each point, in linear light."""
    normal, fine, broad = surface(points, faces)
    size, seed = spec["size"], spec["seed"] + 500
    n, up = len(points), normal[:, 2]
    rng = np.random.default_rng(seed)
    hollow = smoothstep(-0.05, -0.55, broad) * 0.7 + smoothstep(-0.05, -0.4, fine) * 0.5
    raised = smoothstep(0.08, 0.5, broad) * 0.6 + smoothstep(0.05, 0.35, fine) * 0.5
    patch = 0.5 + 0.9 * fbm(points, 1.1 / size, 4, seed)
    grain = rng.random(n).astype(np.float32)
    colour = lambda *c: np.array(c, np.float32)[None]  # noqa: E731
    mix = lambda a, b, t: a + (b - a) * np.clip(t, 0, 1)[:, None]  # noqa: E731
    if spec["kind"] is sandstone:
        height = points[:, 2] + 0.05 * points[:, 0] + 0.03 * size * gradient(points * (0.9 / size), spec["seed"] + 9)
        band = np.floor(height * (15 / size) + 0.8 * gradient(points * (1.3 / size), seed + 3))
        pick = (np.abs(np.sin(band * 37.1 + seed)) * 971.3) % 1.0
        base = mix(colour(0.42, 0.20, 0.105), colour(0.60, 0.37, 0.215), pick)
        base = mix(base, colour(0.66, 0.50, 0.35), (pick > 0.83) * 0.8)
        base = mix(base, colour(0.30, 0.125, 0.07), (pick < 0.16) * 0.7)
        # Dark varnish runs down from the ledges.
        streak = smoothstep(0.52, 0.8, 0.5 + fbm(points * np.array([1, 1, 0.09], np.float32), 5.5 / size, 3, seed + 5))
        base = mix(base, colour(0.115, 0.062, 0.045), streak * smoothstep(0.55, 0.15, np.abs(up)) * 0.6)
        base = base * (0.86 + 0.28 * patch)[:, None]
        dust = colour(0.62, 0.42, 0.265)
        base = mix(base, dust, smoothstep(0.55, 0.95, up) * (0.45 + 0.4 * patch))
        rough = 0.90 + 0.06 * hollow - 0.05 * streak
    elif spec["kind"] is river:
        base = mix(colour(0.15, 0.155, 0.165), colour(0.31, 0.30, 0.28), patch)
        for k in range(2):  # a quartz vein or two, straight through
            way = np.random.default_rng(seed + k).normal(0, 1, 3)
            run = points @ (way / np.linalg.norm(way)).astype(np.float32) + 0.05 * size * gradient(points * (1.6 / size), seed + 7 + k) + 0.012 * size * gradient(points * (9 / size), seed + 8 + k)
            base = mix(base, colour(0.50, 0.49, 0.45), smoothstep((0.020 - 0.012 * k) * size, 0.002 * size, np.abs(run - (0.12 - 0.3 * k) * size)) * 0.7)
        speck = rng.random(n)
        base = np.where((speck > 0.95)[:, None], base * 1.5 + 0.02, np.where((speck < 0.06)[:, None], base * 0.55, base))
        rough = 0.62 + 0.2 * patch
    else:
        base = mix(colour(0.205, 0.198, 0.19), colour(0.395, 0.37, 0.335), patch)
        _, _, number = cells(points * (2.6 / size) + 0.3 * normal, seed + 2)
        base = base * (0.88 + 0.24 * number)[:, None]
        rust = smoothstep(0.58, 0.85, 0.5 + 0.9 * fbm(points, 1.9 / size, 4, seed + 4))
        base = mix(base, colour(0.33, 0.215, 0.125), rust * 0.45)
        streak = smoothstep(0.50, 0.85, 0.5 + fbm(points * np.array([1, 1, 0.1], np.float32), 6.0 / size, 3, seed + 5))
        base = mix(base, colour(0.07, 0.072, 0.07), streak * smoothstep(0.7, 0.2, np.abs(up)) * 0.5)
        rough = 0.86 + 0.08 * hollow - 0.05 * raised
        # Crystals: pale, pink and black specks.
        speck = rng.random(n)
        base = np.where((speck > 0.93)[:, None], base * 1.45 + 0.03, base)
        base = np.where((speck < 0.07)[:, None], base * 0.45, base)
        for k, (paint, share) in enumerate([(colour(0.40, 0.43, 0.30), 0.62), (colour(0.42, 0.29, 0.11), 0.90), (colour(0.55, 0.56, 0.50), 0.74)]):
            near, _, number = cells(points * ((4.5 + k * 2.2) / size) + 0.16 * np.stack([gradient(points * (9 / size), seed + 20 + i) for i in range(3)], 1), seed + 30 + k)
            lichen = smoothstep(0.50 - 0.22 * ((number * 7919) % 1), 0.24 - 0.16 * ((number * 7919) % 1), near + 0.10 * gradient(points * (26 / size), seed + 40 + k)) * (number > share) * smoothstep(-0.25, 0.45, up)
            base = mix(base, paint, lichen * 0.72)
            rough = rough + 0.05 * lichen
    base = mix(base, base * colour(0.36, 0.31, 0.26), hollow)
    base = mix(base, base * (1.12 if spec["kind"] is sandstone else 1.28) + 0.01, raised)
    # Soil splashes up from below.
    base = mix(base, colour(0.16, 0.115, 0.075) if spec["kind"] is not sandstone else colour(0.42, 0.25, 0.15),
               smoothstep(0.20 * size, -0.04 * size, points[:, 2] + 0.10 * size * gradient(points * (4 / size), seed + 60)) * 0.6)
    base = base * (0.91 + 0.18 * grain)[:, None]
    return np.clip(base, 0.01, 0.9), np.clip(rough, 0.3, 1)


def make(name: str, draft: bool = False) -> None:
    import studio
    from glb import Glb

    start = time.time()
    steps, spec = 150 if draft else 256, ROCKS[name]
    # A change to any line that shapes a rock makes it anew.
    lines = inspect.getsource(spec["kind"]) + inspect.getsource(sculpt) + inspect.getsource(joints) + Path(__file__).with_name("noise.py").read_text() + repr({k: v for k, v in spec.items() if k != "kind"})
    (points, faces), closed, _ = studio.kept(name, f"{steps}-{hashlib.sha1(lines.encode()).hexdigest()[:10]}", lambda: sculpt(name, steps))
    base, rough = tone(points, faces, spec)
    t1 = time.time()
    studio.fresh()
    high = studio.add_mesh("high", points, faces)
    studio.colour_layer(high, "colour", base)
    studio.colour_layer(high, "finish", np.repeat(rough[:, None], 3, 1))
    big = spec["size"] > 1.6
    studio.shade([high], 0.5 * spec["size"], 24 if draft else 96)
    low = studio.lighter(studio.add_mesh("closed", *closed), f"SM_{name}_LOD0", 4600 if big else 2600)
    studio.unwrap_sides(low)
    side = 512 if draft else 1024
    maps = studio.bake([high], low, side, ["colour", "finish", "shade"], 0.07 * spec["size"])
    studio.mend(maps)
    levels = [low, studio.lighter(low, f"SM_{name}_LOD1", 1200 if big else 700), studio.lighter(low, f"SM_{name}_LOD2", 300 if big else 180)]
    shade = maps["shade"][..., 0]
    colour = studio.bytes_(studio.srgb(maps["colour"] * (0.55 + 0.45 * shade[..., None])))
    # Shade and roughness change slowly, so half the size is enough for them.
    orm = studio.bytes_(studio.halved(np.stack([shade, maps["finish"][..., 0], np.zeros_like(shade)], -1)))
    file = Glb({"title": name.replace("_", " "), "author": "All Floors AI", "license": "CC0-1.0"})
    material = file.material(name, colour, studio.bytes_(maps["normal"]), orm)
    top = file.node(f"SM_{name}")
    counts = []
    for item in levels:
        lists = studio.parts(item)
        counts.append(len(lists["faces"]))
        file.mesh(item.name, lists["position"], lists["faces"], lists["normal"], lists["uv"], material, top)
    solid = studio.parts(studio.hull(levels[1], f"UCX_SM_{name}_01"))
    file.mesh(f"UCX_SM_{name}_01", solid["position"], solid["faces"], parent=top)
    out = OUT if not draft else Path("/tmp/art")
    size = file.save(out / f"{name}.glb")
    print(f"{name}: {len(faces)} -> {counts} triangles, {size / 1024:.0f} KB, sculpted {t1 - start:.0f} s, all {time.time() - start:.0f} s", flush=True)


if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or list(ROCKS)
    for each in names:
        make(each, "--draft" in sys.argv)
