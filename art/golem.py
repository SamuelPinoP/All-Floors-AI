"""The stone golem: an enemy built of rocks that hang together around something that glows.

    python art/golem.py [--draft]

Every stone belongs to one joint of a skeleton, so it can walk, strike and fall apart into its stones.
"""

from __future__ import annotations

import hashlib
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from noise import block, cells, fbm, gradient, smooth_max, smoothstep  # noqa: E402
from rocks import granite, keep_largest, tone  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "models" / "props"
NAME = "stone_golem"

#: Joint -> its parent and where it turns, in metres. x is to its left, -y to its front, z is up.
JOINTS = {
    "hips": (None, (0, 0.02, 1.12)),
    "chest": ("hips", (0, 0.02, 1.34)),
    "head": ("chest", (0, -0.20, 2.20)),
    "armL": ("chest", (0.80, 0.02, 2.02)), "foreL": ("armL", (0.98, 0.02, 1.40)), "handL": ("foreL", (1.03, -0.06, 0.74)),
    "armR": ("chest", (-0.80, 0.02, 2.02)), "foreR": ("armR", (-1.00, 0.02, 1.38)), "handR": ("foreR", (-1.08, -0.06, 0.66)),
    "legL": ("hips", (0.30, 0.02, 1.02)), "shinL": ("legL", (0.34, -0.03, 0.58)), "footL": ("shinL", (0.35, 0.04, 0.17)),
    "legR": ("hips", (-0.30, 0.02, 1.02)), "shinR": ("legR", (-0.34, -0.03, 0.58)), "footR": ("shinR", (-0.35, 0.04, 0.17)),
}
#: Joint -> its stones: middle, half its size, how many corners broke off, and how far in they go. A right side without its own is the left one's mirror image.
STONES = {
    "hips": dict(seed=5, size=0.55, blocks=[((0, 0.02, 1.07), (0.40, 0.29, 0.22), 12, 0.36), ((0, 0.10, 1.24), (0.27, 0.22, 0.15), 10, 0.36)]),
    "chest": dict(seed=17, size=0.62, blocks=[
        ((0, 0.00, 1.80), (0.58, 0.41, 0.40), 14, 0.36), ((0, -0.02, 1.44), (0.36, 0.29, 0.24), 12, 0.38),
        ((0.66, 0.06, 2.08), (0.37, 0.38, 0.32), 16, 0.44), ((-0.70, 0.08, 2.14), (0.43, 0.43, 0.38), 17, 0.44), ((0.02, 0.24, 2.14), (0.40, 0.31, 0.29), 14, 0.42),
        ((-0.84, 0.20, 2.52), (0.15, 0.16, 0.34), 16, 0.60), ((-0.56, 0.36, 2.50), (0.12, 0.13, 0.31), 15, 0.60), ((-0.98, 0.00, 2.38), (0.11, 0.12, 0.22), 14, 0.56),
        ((0.76, 0.20, 2.42), (0.13, 0.14, 0.27), 15, 0.60)]),
    "head": dict(seed=29, size=0.34, blocks=[
        ((0, -0.40, 2.20), (0.225, 0.22, 0.23), 13, 0.32), ((0, -0.55, 2.325), (0.235, 0.12, 0.062), 9, 0.30), ((0, -0.53, 2.035), (0.175, 0.15, 0.095), 10, 0.34)]),
    "armL": dict(seed=31, size=0.42, blocks=[((0.90, 0.02, 1.84), (0.23, 0.23, 0.27), 12, 0.38), ((0.96, 0.02, 1.55), (0.17, 0.17, 0.18), 10, 0.36)]),
    "foreL": dict(seed=43, size=0.50, blocks=[((1.00, 0.00, 1.24), (0.24, 0.25, 0.22), 12, 0.36), ((1.02, -0.03, 0.97), (0.27, 0.27, 0.23), 12, 0.36)]),
    "handL": dict(seed=59, size=0.34, blocks=[
        ((1.03, -0.09, 0.58), (0.20, 0.20, 0.17), 11, 0.34), ((1.00, -0.24, 0.47), (0.085, 0.10, 0.12), 7, 0.3), ((1.12, -0.17, 0.45), (0.075, 0.09, 0.12), 7, 0.3),
        ((0.98, -0.05, 0.44), (0.08, 0.09, 0.11), 7, 0.3), ((0.86, -0.19, 0.56), (0.07, 0.10, 0.09), 7, 0.3)]),
    "foreR": dict(seed=61, size=0.58, blocks=[((-1.03, 0.00, 1.22), (0.28, 0.28, 0.24), 12, 0.36), ((-1.07, -0.03, 0.92), (0.34, 0.33, 0.28), 13, 0.36), ((-1.24, 0.06, 1.12), (0.17, 0.20, 0.23), 10, 0.40)]),
    "handR": dict(seed=71, size=0.42, blocks=[
        ((-1.08, -0.10, 0.48), (0.26, 0.26, 0.21), 12, 0.34), ((-1.02, -0.30, 0.38), (0.11, 0.12, 0.14), 8, 0.3), ((-1.21, -0.24, 0.36), (0.10, 0.12, 0.14), 8, 0.3),
        ((-0.98, -0.05, 0.32), (0.10, 0.11, 0.12), 8, 0.3), ((-0.86, -0.22, 0.46), (0.09, 0.12, 0.11), 8, 0.3)]),
    "legL": dict(seed=83, size=0.44, blocks=[((0.32, 0.02, 0.82), (0.23, 0.25, 0.26), 12, 0.36)]),
    "shinL": dict(seed=97, size=0.42, blocks=[((0.35, 0.02, 0.44), (0.21, 0.23, 0.20), 11, 0.36), ((0.35, -0.12, 0.60), (0.13, 0.12, 0.11), 8, 0.34), ((0.35, 0.04, 0.24), (0.17, 0.18, 0.12), 9, 0.34)]),
    "footL": dict(seed=101, size=0.40, blocks=[((0.36, 0.00, 0.10), (0.21, 0.27, 0.11), 10, 0.30), ((0.27, -0.27, 0.07), (0.10, 0.13, 0.075), 7, 0.3), ((0.42, -0.28, 0.07), (0.11, 0.13, 0.08), 7, 0.3)]),
}
#: Where the cracks glow: how much of each stone, from 0 to 1.
GLOWING = {"chest": 0.62, "hips": 0.35, "head": 0.30, "armL": 0.35, "foreL": 0.55, "handL": 0.35, "foreR": 0.68, "handR": 0.55, "legL": 0.30, "shinL": 0.35, "footL": 0.0}
HEART = np.array([0, -0.38, 1.76], np.float32)


def veins(p, joint):
    """How deep the glowing cracks go at each point, from 0 to 1. They run between the grains of the stone and close up here and there."""
    share = GLOWING[joint]
    bent = p + 0.05 * np.stack([gradient(p * 3.1, 211 + i) for i in range(3)], 1)
    near, next_, _ = cells(bent * 3.3, 223)
    there = smoothstep(0.98 - share, 1.22 - share, 0.5 + 0.75 * fbm(p, 1.5, 2, 227))
    if joint == "chest":  # they all come from the heart
        there = np.maximum(there, smoothstep(0.62, 0.30, np.linalg.norm(p - HEART, axis=1)))
    return smoothstep(0.075, 0.0, next_ - near) * there


def eyes(p):
    """1 inside the two slits it looks through."""
    side = np.abs(p[:, 0])
    into = np.maximum(np.abs(side - 0.092) / 0.062, np.abs(p[:, 2] - 2.215 - 0.22 * (side - 0.092)) / 0.030)
    return smoothstep(1.15, 0.75, into) * (p[:, 1] < -0.44)


def shape(p, joint, spec, rng):
    d = granite(p, spec, rng)
    d = d + 0.036 * veins(p, joint)
    if joint == "head":
        d = d + 0.055 * eyes(p)
    if joint == "chest":
        # A hollow in front with a raw crystal in it.
        away = p - HEART
        d = smooth_max(d, 0.175 - np.linalg.norm(away * np.array([1, 0.9, 1], np.float32), axis=1), 0.02)
        gem = block(p, HEART + np.array([0, 0.085, 0], np.float32), (0.105, 0.10, 0.125), 14, np.random.default_rng(7), 0.42, 0.012)
        d = np.minimum(d, gem)
    return d


def sculpt(joint, steps):
    from skimage.measure import marching_cubes
    from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter

    spec = STONES[joint]
    low = np.min([np.array(c) - np.array(h) for c, h, *_ in spec["blocks"]], 0) - 0.10 * spec["size"] - 0.02
    high = np.max([np.array(c) + np.array(h) for c, h, *_ in spec["blocks"]], 0) + 0.10 * spec["size"] + 0.02
    cell = float((high - low).max() / steps)
    grid = np.ceil((high - low) / cell).astype(int) + 1
    axes = [low[i] + np.arange(grid[i]) * cell for i in range(3)]
    points = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3).astype(np.float32)
    rough = np.full(len(points), 9.0, np.float32)
    rng = np.random.default_rng(spec["seed"])
    for centre, half, planes, bite in spec["blocks"]:
        rough = np.minimum(rough, block(points, centre, half, planes, rng, bite, 0.05))
    near = np.abs(rough) < 0.24 * spec["size"]
    if joint == "chest":
        near |= np.linalg.norm(points - HEART, axis=1) < 0.24
    value = np.where(rough > 0, 1.0, -1.0).astype(np.float32) * 0.3
    value[near] = np.clip(shape(points[near], joint, spec, np.random.default_rng(spec["seed"])), -0.3, 0.3)
    if joint == "footL":
        value = np.maximum(value, 0.004 - points[:, 2])
    solid = value.reshape(grid)
    fine = marching_cubes(np.pad(solid, 1, constant_values=1.0), 0, spacing=(cell,) * 3)
    # The light model has its cracks filled: they live on in the pictures.
    reach = 0.018 / cell
    edge = int(reach) + 3
    inside = np.pad(solid <= 0, edge)
    wide = distance_transform_edt(~inside) < reach
    filled = binary_fill_holes(inside | (distance_transform_edt(wide) >= reach))
    closed = marching_cubes(gaussian_filter(filled.astype(np.float32), max(1.0, reach * 0.35)), 0.5, spacing=(cell,) * 3)
    return keep_largest((fine[0] - cell + low).astype(np.float32), fine[1]), keep_largest((closed[0] - edge * cell + low).astype(np.float32), closed[1][:, ::-1])


def paint(points, faces, joint):
    """Colour, roughness and glow, in linear light."""
    spec = STONES[joint]
    base, rough = tone(points, faces, {"kind": granite, "size": 0.9, "seed": 11})
    a, b, c = (points[faces[:, i]] for i in range(3))
    flat = np.cross(b - a, c - a)
    normal = np.stack([np.bincount(faces.reshape(-1), np.repeat(flat[:, i], 3), len(points)) for i in range(3)], 1)
    up = normal[:, 2] / (np.linalg.norm(normal, axis=1) + 1e-12)
    mix = lambda one, other, t: one + (np.array(other, np.float32)[None] - one) * np.clip(t, 0, 1)[:, None]  # noqa: E731
    base = base * np.array([0.86, 0.90, 0.95], np.float32)
    # Moss grows on what looks up, thicker higher and in hollows.
    moss = smoothstep(0.35, 0.85, up + 0.55 * fbm(points, 4.2, 4, 307)) * smoothstep(0.9, 1.9, points[:, 2] + 0.4 * gradient(points * 2.0, 311))
    fuzz = 0.7 + 0.6 * fbm(points, 46, 2, 313)
    base = mix(base, (0.085, 0.125, 0.035), moss * 0.85) * (1 + (fuzz - 1) * moss)[:, None]
    rough = rough + (0.97 - rough) * moss
    glow = veins(points, joint) ** 1.6 * smoothstep(-0.2, 0.25, 0.25 + fbm(points, 6.0, 2, 331))
    if joint == "head":
        glow = np.maximum(glow, eyes(points) * 1.0)
    if joint == "chest":
        gem = np.linalg.norm(points - HEART - np.array([0, 0.085, 0], np.float32), axis=1)
        # Each face of the crystal is lit differently, so it doesn't look flat.
        facet = normal / (np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12)
        glow = np.maximum(glow, smoothstep(0.158, 0.135, gem) * (0.50 + 0.46 * np.abs(facet @ np.array([0.62, -0.25, 0.74]))))
    # Heat leaves the edge of a crack dark.
    base = base * (1 - 0.72 * smoothstep(0.02, 0.5, glow))[:, None]
    light = np.array([1.0, 0.36, 0.055], np.float32)[None] * (glow ** 1.25)[:, None] + np.array([0.0, 0.32, 0.22], np.float32)[None] * (smoothstep(0.62, 1.0, glow) ** 2)[:, None]
    return base, rough, np.clip(light, 0, 1)


def make(draft=False):
    import studio
    from glb import Glb

    start, steps = time.time(), 110 if draft else 210
    lines = Path(__file__).read_text() + Path(__file__).with_name("noise.py").read_text()
    studio.fresh()
    high, low, places = [], [], {}
    from concurrent.futures import ProcessPoolExecutor
    key = hashlib.sha1((lines.split("def paint")[0] + str(steps)).encode()).hexdigest()[:10]
    with ProcessPoolExecutor(4) as pool:
        made = dict(zip(STONES, pool.map(sculpt_kept, [(joint, steps, key) for joint in STONES])))
    print(f"sculpted in {time.time() - start:.0f} s", flush=True)
    area = {}
    for i, joint in enumerate(STONES):
        # Far apart, so that no stone shades or marks another.
        away = np.array([(i % 4) * 4.0, (i // 4) * 4.0, 0], np.float32)
        (points, faces), (soft, around) = made[joint]
        base, rough, light = paint(points, faces, joint)
        item = studio.add_mesh(f"high_{joint}", points + away, faces)
        studio.colour_layer(item, "colour", base)
        studio.colour_layer(item, "finish", np.repeat(rough[:, None], 3, 1))
        studio.colour_layer(item, "glow", light)
        high.append(item)
        places[joint] = away
        a, b, c = (soft[around[:, k]] for k in range(3))
        area[joint] = float(np.linalg.norm(np.cross(b - a, c - a), axis=1).sum() / 2)
        low.append((joint, soft + away, around))
    studio.shade(high, 0.45, 16 if draft else 64)
    whole = sum(area.values())
    for i, (joint, points, faces) in enumerate(low):
        low[i] = studio.lighter(studio.add_mesh(f"closed_{joint}", points, faces), f"low_{joint}", int(max(420, 12600 * area[joint] / whole)))
        # Each stone by itself: one that shares its cuts with others can end up with none, and a closed stone can't be laid flat.
        studio.unwrap_sides(low[i], 0.004, least=0.05)
    import bpy
    studio.only(*low)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    studio.pack(body, 0.004)
    maps = studio.bake(high, body, 1024 if draft else 2048, ["colour", "finish", "shade", "glow"], 0.03)
    print(f"missed {studio.mend(maps):.3f}", flush=True)
    levels = [body, studio.lighter(body, "one", 3600), studio.lighter(body, "two", 1100)]
    shade = maps["shade"][..., 0]
    colour = studio.bytes_(studio.srgb(maps["colour"] * (0.5 + 0.5 * shade[..., None])))
    orm = studio.bytes_(studio.halved(np.stack([shade, maps["finish"][..., 0], np.zeros_like(shade)], -1)))
    light = studio.bytes_(studio.srgb(studio.halved(maps["glow"])))
    file = Glb({"title": "stone golem", "author": "All Floors AI", "license": "CC0-1.0"})
    material = file.material(NAME, colour, studio.bytes_(maps["normal"]), orm, emissive=light, thrift=9)
    top = file.node(f"SM_{NAME}")
    names = list(JOINTS)
    turned = {name: (x, z, -y) for name, (_, (x, y, z)) in JOINTS.items()}
    joints = {}
    for name, (parent, _) in JOINTS.items():
        at = np.array(turned[name]) - (np.array(turned[parent]) if parent else 0)
        joints[name] = file.node(name, joints[parent] if parent else top, translation=[round(float(v), 4) for v in at])
    skin = file.skin(NAME, [joints[name] for name in names], [turned[name] for name in names], joints["hips"])
    counts = []
    for level, item in enumerate(levels):
        lists = studio.parts(item)
        position, normal, uv, faces = lists["position"], lists["normal"], lists["uv"], lists["faces"]
        # Which stone a point belongs to follows from where it was laid out.
        cell = np.round(position[:, 0] / 4.0).astype(int) + 4 * np.round(-position[:, 2] / 4.0).astype(int)
        joint = np.array([list(STONES)[c] for c in cell])
        for name, away in places.items():
            position[joint == name] -= np.array([away[0], 0, -away[1]], np.float32)
        index = np.array([names.index(name) for name in joint])
        # The right side of what has no right side of its own.
        same = np.isin(joint, [name for name in STONES if name.endswith("L") and f"{name[:-1]}R" not in STONES])
        number = np.full(len(position), -1)
        number[same] = np.arange(same.sum()) + len(position)
        flip = np.array([-1, 1, 1], np.float32)
        twin = np.array([names.index(f"{name[:-1]}R") if name.endswith("L") else 0 for name in joint])
        faces = np.concatenate([faces, number[faces[same[faces[:, 0]]]][:, ::-1]])
        position, normal, uv = np.concatenate([position, position[same] * flip]), np.concatenate([normal, normal[same] * flip]), np.concatenate([uv, uv[same]])
        index = np.concatenate([index, twin[same]])
        counts.append(len(faces))
        file.mesh(f"SM_{NAME}_LOD{level}", position, faces, normal, uv, material, top, joints=index, skin=skin)
        if level == 2:
            whole_body = position, faces
    solid = studio.parts(studio.hull(studio.add_mesh("solid", whole_body[0][:, [0, 2, 1]] * np.array([1, -1, 1], np.float32), whole_body[1]), f"UCX_SM_{NAME}_01"))
    file.mesh(f"UCX_SM_{NAME}_01", solid["position"], solid["faces"], parent=top)
    size = file.save((Path("/tmp/art") if draft else OUT) / f"{NAME}.glb")
    print(f"{NAME}: {counts} triangles, {size / 1024:.0f} KB, {time.time() - start:.0f} s", flush=True)


def sculpt_kept(order):
    import studio

    joint, steps, key = order
    return studio.kept(f"golem-{joint}", key, lambda: sculpt(joint, steps))


if __name__ == "__main__":
    make("--draft" in sys.argv)
