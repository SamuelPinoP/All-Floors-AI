"""Fallen logs, stumps and broken branches: grown with numbers on a fine grid, then made light enough for a game.

    python art/wood.py [name ...] [--draft]
"""

from __future__ import annotations

import hashlib
import inspect
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from noise import cells, fbm, gradient, ridged, smooth_max, smooth_min, smoothstep  # noqa: E402
from rocks import keep_largest, surface  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "models" / "wood"
UP, F = np.array([0.0, 0.0, 1.0]), np.float32


def curve(points, pieces=12):
    """A smooth line through the points, as short straight pieces."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, pieces, endpoint=False):
            a, b, c, d = p[i - 1 : i + 3]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.array([*out, p[-2]])


class Limb:
    """A trunk, a root or a branch. `ends` says how its start and its end look: sawn, broken, or grown into something."""

    def __init__(self, path, radii, side, seed, ends=("broken", "broken"), bark=1.0, peeled=0.0, hollow=0.0, flutes=0.0):
        self.line = curve(path)
        step = np.linalg.norm(np.diff(self.line, axis=0), axis=1)
        self.along = np.r_[0, np.cumsum(step)]
        self.length = self.along[-1]
        self.radii = np.interp(self.along / self.length, np.linspace(0, 1, len(radii)), radii)
        self.side = np.asarray(side, float) / np.linalg.norm(side)
        self.seed, self.ends, self.bark, self.peeled, self.hollow, self.flutes = seed, ends, bark, peeled, hollow, flutes

    def place(self, p):
        """How far along the limb each point is, and where it is across it."""
        best, s, across = np.full(len(p), 1e9, F), np.zeros(len(p), F), np.zeros((len(p), 2), F)
        last = len(self.line) - 2
        for i in range(last + 1):
            a, b = self.line[i], self.line[i + 1]
            long = np.linalg.norm(b - a)
            way = (b - a) / long
            u = self.side - way * (self.side @ way)
            u /= np.linalg.norm(u)
            v = np.cross(way, u)
            r = p - a.astype(F)
            t = r @ way.astype(F)
            held = np.clip(t, None if i == 0 else 0, None if i == last else long)
            gone = r - held[:, None] * way.astype(F)
            d = (gone * gone).sum(1)
            near = d < best
            best = np.where(near, d, best)
            s = np.where(near, held + F(self.along[i]), s)
            across = np.where(near[:, None], np.stack([gone @ u.astype(F), gone @ v.astype(F)], 1), across)
        return s, across

    def rough(self, p):
        s, across = self.place(p)
        d = np.linalg.norm(across, axis=1) - np.interp(s, self.along, self.radii).astype(F)
        return np.maximum(d, np.maximum(-s, s - self.length))

    def shape(self, p):
        """Distance to the wood, and what is there: how much bark, how deep a furrow, and how far out from the heart."""
        s, across = self.place(p)
        r = np.linalg.norm(across, axis=1)
        size = np.interp(s, self.along, self.radii).astype(F)
        about = across / (r[:, None] + 1e-6)
        wide = float(np.mean(self.radii))
        # The same place on the trunk whatever the depth, so furrows cut straight in.
        q = np.column_stack([about * max(wide, 0.05), s]).astype(F)
        way = np.arctan2(across[:, 1], across[:, 0])
        size = size * (1 + 0.10 * fbm(q * [1, 1, 0.5], 1.6 / wide * 0.5, 3, self.seed).astype(F))
        if self.flutes:
            # Ridges run up from the roots.
            size = size * (1 + self.flutes * np.maximum(np.cos(way * 5 + self.seed), -0.3) * np.exp(-s / (wide * 1.6)))
        # Bark: long plates between furrows that join and part.
        flow = q + 0.018 * np.stack([gradient(q * [9, 9, 5], self.seed + 20 + i) for i in range(3)], 1).astype(F)
        deep = smoothstep(0.62, 0.95, ridged(flow * [1, 1, 0.20], 17, 2, self.seed + 1))
        near, next_, number = cells((flow * [1, 1, 0.42] * 16).astype(F), self.seed + 2)
        plate = smoothstep(0.30, 0.02, next_ - near)
        furrow = np.clip(deep * 0.8 + plate * 0.55, 0, 1)
        thick = 0.022 * self.bark * min(1.0, wide / 0.12)
        skin = thick * (0.72 - furrow + 0.30 * (number - 0.5)) + 0.006 * self.bark * fbm(flow * [1, 1, 0.5], 60, 3, self.seed + 4)
        gone = smoothstep(0.03, 0.10, fbm(q * [1, 1, 0.38], 2.4, 3, self.seed + 6) - (0.42 - self.peeled)) if self.peeled else np.zeros(len(p), F)
        grain = 0.0035 * fbm(q * [1, 1, 0.05], 70, 2, self.seed + 5) - 0.010 * smoothstep(0.80, 1.0, ridged(q * [1, 1, 0.06], 13, 2, self.seed + 8))
        d = r - size - (skin * (1 - gone) + (grain - thick * 0.9) * gone)
        # The ends: sawn flat, or torn along the grain.
        end = np.full(len(p), -9.0, F)
        fibre = np.column_stack([across, s * 0.04]).astype(F)
        for k, look in enumerate(self.ends):
            if look == "grown":
                continue
            beyond = -s if k == 0 else s - self.length
            if look == "broken":
                tear = 0.62 * fbm(fibre, 3.4 / wide * 0.5, 2, self.seed + 30 + k) + 0.45 * np.abs(gradient(fibre * 26, self.seed + 31 + k)) + 0.22 * np.abs(gradient(fibre * 62, self.seed + 32 + k))
                beyond = (beyond + wide * 1.5 * tear + 0.10 * wide) * 0.55
            else:
                beyond = beyond + 0.05 * wide * gradient(np.column_stack([across * 3, s * 0]).astype(F), self.seed + 33)
                # Cracks open from the heart as it dries.
                split = np.abs(np.sin(way * 1.5 + self.seed + 0.5 * gradient(fibre * 5, self.seed + 34)))
                beyond = beyond + 0.05 * smoothstep(0.09, 0.0, split) * smoothstep(1.0, 0.55, r / size)
            if self.hollow:
                # Rot eats the heart first.
                hole = r - size * (0.60 + 0.22 * fbm(np.column_stack([about * 0.4, s]).astype(F), 3.5, 3, self.seed + 35))
                d = smooth_max(d, -np.maximum(hole, beyond * -1 - self.hollow * (1 + 0.5 * gradient(q * 4, self.seed + 36))) - 0.004, 0.02)
            end = np.maximum(end, beyond)
        cut = smoothstep(-0.012, 0.004, end - np.minimum(d, 0))
        d = smooth_max(d, end, 0.006)
        inside = smoothstep(-0.010, -0.030, r - size)
        return d, np.stack([(1 - gone) * (1 - np.maximum(cut, inside)), furrow * (1 - gone), np.clip(r / size, 0, 1.2), s, np.maximum(cut, inside)], 1).astype(F)


def root(way, reach, size, seed, start=0.10, rise=0.24):
    """A root from the foot of a trunk out into the ground."""
    c, s = np.cos(way), np.sin(way)
    bend = 0.35 * np.sin(seed * 2.3)
    c2, s2 = np.cos(way + bend), np.sin(way + bend)
    path = [(c * start, s * start, rise), (c * reach * 0.42, s * reach * 0.42, rise * 0.42), (c2 * reach * 0.72, s2 * reach * 0.72, 0.03), (c2 * reach, s2 * reach, -0.14)]
    return Limb(path, [size * 1.2, size * 0.95, size * 0.62, size * 0.34], (-s, c, 0), seed, ("grown", "grown"), 0.95)


#: name -> its limbs, its box and the colours of its bark. Metres; z is up, and the ground is at z = 0.
WOOD = {
    "log_a": dict(seed=5, step=0.0085, limbs=lambda: [
        Limb([(-2.1, 0.06, 0.20), (-0.7, -0.05, 0.19), (0.8, 0.02, 0.19), (2.1, 0.12, 0.17)], [0.255, 0.235, 0.215, 0.18], UP, 5, ("broken", "broken"), 1.0, 0.16),
        Limb([(0.75, 0.05, 0.22), (0.92, 0.22, 0.42), (1.05, 0.40, 0.56)], [0.075, 0.055, 0.042], (1, 0, 0), 6, ("grown", "broken"), 0.6),
        Limb([(-0.55, -0.02, 0.25), (-0.44, -0.12, 0.50), (-0.40, -0.16, 0.62)], [0.06, 0.045, 0.036], (1, 0, 0), 7, ("grown", "broken"), 0.6),
        Limb([(1.45, 0.02, 0.18), (1.62, -0.24, 0.24), (1.72, -0.42, 0.25)], [0.055, 0.04, 0.03], UP, 8, ("grown", "broken"), 0.6)]),
    "log_b": dict(seed=9, step=0.0075, limbs=lambda: [
        Limb([(-1.15, 0.0, 0.27), (0.0, 0.03, 0.26), (1.15, -0.03, 0.25)], [0.36, 0.34, 0.33], UP, 9, ("sawn", "broken"), 1.25, 0.10, 0.75),
        Limb([(0.25, 0.10, 0.42), (0.34, 0.24, 0.62), (0.40, 0.31, 0.72)], [0.085, 0.065, 0.055], (1, 0, 0), 10, ("grown", "sawn"), 0.7)]),
    "stump_a": dict(seed=14, step=0.0068, limbs=lambda: [
        Limb([(0, 0, -0.16), (0.01, 0, 0.12), (0.03, 0.01, 0.34), (0.04, 0.02, 0.62)], [0.40, 0.34, 0.285, 0.27], (1, 0, 0), 14, ("grown", "broken"), 1.1, 0.10, 0.22, 0.10),
        *[root(w, r, s, 40 + i) for i, (w, r, s) in enumerate([(0.2, 0.86, 0.105), (1.35, 0.72, 0.09), (2.5, 0.92, 0.115), (3.65, 0.70, 0.085), (4.9, 0.88, 0.10)])]]),
    "stump_b": dict(seed=21, step=0.0068, limbs=lambda: [
        Limb([(0, 0, -0.16), (0, 0, 0.10), (0.0, 0.0, 0.24), (0.0, 0.01, 0.40)], [0.42, 0.355, 0.31, 0.30], (1, 0, 0), 21, ("grown", "sawn"), 1.15, 0.0, 0.0, 0.09),
        *[root(w, r, s, 60 + i) for i, (w, r, s) in enumerate([(0.6, 0.80, 0.10), (1.75, 0.90, 0.11), (2.95, 0.70, 0.09), (4.05, 0.86, 0.105), (5.4, 0.74, 0.09)])]]),
    "branch_a": dict(seed=30, step=0.0052, limbs=lambda: [
        Limb([(-1.05, 0.0, 0.05), (-0.35, 0.10, 0.075), (0.35, 0.02, 0.10), (1.1, 0.16, 0.07)], [0.062, 0.054, 0.042, 0.026], UP, 30, ("broken", "broken"), 0.75, 0.10),
        Limb([(-0.30, 0.10, 0.075), (0.05, 0.36, 0.13), (0.42, 0.56, 0.11), (0.75, 0.62, 0.05)], [0.040, 0.033, 0.026, 0.018], UP, 31, ("grown", "broken"), 0.6),
        Limb([(0.35, 0.02, 0.10), (0.62, -0.20, 0.20), (0.82, -0.36, 0.22)], [0.032, 0.024, 0.017], UP, 32, ("grown", "broken"), 0.6),
        Limb([(0.10, 0.40, 0.13), (0.16, 0.60, 0.22), (0.20, 0.72, 0.26)], [0.022, 0.018, 0.014], (1, 0, 0), 33, ("grown", "broken"), 0.5)]),
}


def grown(limbs, p, spare=None):
    """The limbs as one piece of wood, and what each point is made of."""
    d, made = None, None
    for i, limb in enumerate(limbs):
        away = limb.rough(p)
        near = away < 0.10
        one, what = np.maximum(away, 0.05).astype(F), np.zeros((len(p), 5), F)
        if near.any():
            one[near], what[near] = limb.shape(p[near])
        if d is None:
            d, made = one, what
        else:
            made = np.where((one < d)[:, None], what, made)
            # A new limb swells where it leaves the old one.
            d = smooth_min(d, one, 0.05 if limb.radii[0] > 0.05 else 0.025)
    return d, made


def sculpt(name: str, coarse: float):
    from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter
    from skimage.measure import marching_cubes

    spec = WOOD[name]
    limbs, cell = spec["limbs"](), spec["step"] * coarse
    low = np.min([(limb.line - limb.radii[:, None]).min(0) for limb in limbs], 0) - 0.09
    high = np.max([(limb.line + limb.radii[:, None]).max(0) for limb in limbs], 0) + 0.09
    floor = -0.09
    low[2] = floor - 2 * cell
    grid = np.ceil((high - low) / cell).astype(int) + 1
    axes = [low[i] + np.arange(grid[i]) * cell for i in range(3)]
    points = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3).astype(F)
    rough = np.min([limb.rough(points) for limb in limbs], 0)
    near = np.abs(rough) < 0.10
    # A torn or hollow end is far inside the plain shape, so all of the inside is looked at too.
    near |= rough < 0
    value = np.full(len(points), 0.05, F)
    value[near] = np.concatenate([grown(limbs, part)[0] for part in np.array_split(points[near], max(1, int(near.sum() // 1_000_000)))])
    value = np.maximum(value, floor - points[:, 2])
    solid = value.reshape(grid)
    fine = marching_cubes(solid, 0, spacing=(cell,) * 3)
    reach = 0.020 / cell
    edge = int(reach) + 3
    inside = np.pad(solid <= 0, edge)
    wide = distance_transform_edt(~inside) < reach
    filled = binary_fill_holes(inside | (distance_transform_edt(wide) >= reach))
    closed = marching_cubes(gaussian_filter(filled.astype(F), max(0.8, reach * 0.3)), 0.5, spacing=(cell,) * 3)
    return keep_largest((fine[0] + low).astype(F), fine[1]), keep_largest((closed[0] - edge * cell + low).astype(F), closed[1][:, ::-1])


def tone(points, faces, spec):
    """Colour and roughness at each point, in linear light."""
    normal, fine, broad = surface(points, faces)
    _, made = grown(spec["limbs"](), points)
    bark, furrow, out, along, cut = made.T
    seed, n, up = spec["seed"] + 500, len(points), normal[:, 2]
    colour = lambda *c: np.array(c, F)[None]  # noqa: E731
    mix = lambda a, b, t: a + (b - a) * np.clip(t, 0, 1)[:, None]  # noqa: E731
    patch = 0.5 + 0.9 * fbm(points, 2.2, 4, seed)
    _, _, number = cells(points * 14, seed + 2)
    # Bark: grey ridges, red-brown sides, and nearly black at the bottom of the furrows.
    skin = mix(colour(0.105, 0.072, 0.050), colour(0.200, 0.160, 0.125), patch)
    skin = skin * (0.86 + 0.28 * number)[:, None]
    skin = mix(skin, colour(0.255, 0.232, 0.205), smoothstep(0.02, 0.45, broad) * 0.65 + smoothstep(0.05, 0.4, fine) * 0.25)
    skin = mix(skin, colour(0.028, 0.019, 0.014), smoothstep(0.25, 0.85, furrow) * 0.85)
    for k, (paint, share, big) in enumerate([(colour(0.34, 0.39, 0.29), 0.70, 7.0), (colour(0.40, 0.36, 0.12), 0.93, 11.0)]):
        near, _, chance = cells(points * big + 0.14 * np.stack([gradient(points * 24, seed + 20 + i) for i in range(3)], 1), seed + 30 + k)
        skin = mix(skin, paint, smoothstep(0.42, 0.20, near + 0.12 * gradient(points * 50, seed + 40 + k)) * (chance > share) * (1 - furrow) * 0.65)
    # Bare wood: bleached grey outside, warm and darker towards the heart, with rings where it was cut.
    grain = 0.5 + 0.8 * fbm(points * [1, 1, 1], 30, 2, seed + 5)
    bare = mix(colour(0.33, 0.265, 0.19), colour(0.225, 0.205, 0.18), 0.35 + 0.5 * patch) * (0.8 + 0.4 * grain)[:, None]
    ring = out * 15 + 0.7 * gradient(points * 5, seed + 6)
    ring = np.abs(ring - np.round(ring)) * 2
    heart = mix(colour(0.185, 0.110, 0.062), colour(0.36, 0.265, 0.165), smoothstep(0.15, 0.9, out))
    heart = heart * (0.72 + 0.42 * smoothstep(0.1, 0.75, ring))[:, None] * (0.85 + 0.3 * grain)[:, None]
    heart = mix(heart, colour(0.075, 0.052, 0.036), smoothstep(0.30, 0.0, out) * 0.6 + smoothstep(-0.03, -0.35, broad) * 0.7)
    base = mix(mix(bare, skin, bark), heart, cut)
    # Damp, dark and earthy where it touches the ground.
    base = mix(base, colour(0.058, 0.040, 0.027), smoothstep(0.15, -0.02, points[:, 2] + 0.06 * gradient(points * 6, seed + 60)) * 0.62)
    base = base * (1 - 0.35 * smoothstep(-0.05, -0.5, broad))[:, None]
    base = base * (0.90 + 0.20 * np.random.default_rng(seed).random(n).astype(F))[:, None]
    rough = 0.90 - 0.10 * (1 - bark) * (1 - cut) + 0.05 * furrow - 0.03 * np.clip(up, 0, 1)
    return np.clip(base, 0.008, 0.9), np.clip(rough, 0.3, 1)


def make(name: str, draft: bool = False) -> None:
    import studio
    from glb import Glb

    start, spec = time.time(), WOOD[name]
    coarse = 1.7 if draft else 1.0
    lines = inspect.getsource(Limb) + inspect.getsource(curve) + inspect.getsource(root) + inspect.getsource(grown) + inspect.getsource(sculpt) + inspect.getsource(sys.modules[__name__]).split("WOOD = {")[1].split("\n}\n")[0].split(f'"{name}"')[1].split("\n    \"")[0]
    (points, faces), closed = studio.kept(name, f"{coarse}-{hashlib.sha1(lines.encode()).hexdigest()[:10]}", lambda: sculpt(name, coarse))
    base, rough = tone(points, faces, spec)
    t1 = time.time()
    studio.fresh()
    high = studio.add_mesh("high", points, faces)
    studio.colour_layer(high, "colour", base)
    studio.colour_layer(high, "finish", np.repeat(rough[:, None], 3, 1))
    studio.shade([high], 0.35, 24 if draft else 64)
    big = name.startswith("log")
    low = studio.lighter(studio.add_mesh("closed", *closed), f"SM_{name}_LOD0", 3600 if big else 2800)
    studio.unwrap_sides(low)
    maps = studio.bake([high], low, 512 if draft else 1024, ["colour", "finish", "shade"], 0.05)
    studio.mend(maps)
    levels = [low, studio.lighter(low, f"SM_{name}_LOD1", 950 if big else 750), studio.lighter(low, f"SM_{name}_LOD2", 240 if big else 200)]
    shade = maps["shade"][..., 0]
    colour = studio.bytes_(studio.srgb(maps["colour"] * (0.6 + 0.4 * shade[..., None])))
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
    size = file.save((Path("/tmp/art") if draft else OUT) / f"{name}.glb")
    print(f"{name}: {len(faces)} -> {counts} triangles, {size / 1024:.0f} KB, sculpted {t1 - start:.0f} s, all {time.time() - start:.0f} s", flush=True)


if __name__ == "__main__":
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or list(WOOD)
    for each in names:
        make(each, "--draft" in sys.argv)
