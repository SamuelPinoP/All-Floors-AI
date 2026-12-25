"""Building blocks for man-made things: every part has rounded edges, its own grain and its own bit of luck."""

from __future__ import annotations

import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import studio
import surfaces

TURN = 2 * math.pi


def smooth_path(points, steps: int = 6):
    """More points on a soft curve through these."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1 : i + 3]
        for k in range(steps):
            t = k / steps
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return [*out, p[-2]]


class Kit:
    def __init__(self, seed: int = 1):
        studio.fresh()
        self.luck = random.Random(seed)
        self.materials: dict[str, bpy.types.Material] = {}
        self.items: dict[str, list[bpy.types.Object]] = {"main": [], "glass": [], "glow": []}
        self.frame = Matrix()

    def surface(self, name: str, make=None, **settings) -> str:
        """Names a material for the parts that follow."""
        self.materials[name] = (make or getattr(surfaces, name))(name=name, **settings)
        return name

    # -- parts ------------------------------------------------------------------------------------------------
    def part(self, shape: bmesh.types.BMesh, look: str, at=(0, 0, 0), turn=(0, 0, 0), along: str = "x", bevel: float = 0.004,
             steps: int = 2, small: bool = False, paint: bool = False, limit: float = 32, slot: str = "main", sheet: bool = False):
        """Adds a shape. `along` is the way its grain runs; `small` parts are left out of the lighter copies."""
        if not sheet:  # leaves keep the side they were drawn with
            bmesh.ops.remove_doubles(shape, verts=shape.verts, dist=1e-5)
            bmesh.ops.recalc_face_normals(shape, faces=shape.faces)
        if bevel:
            sharp = [e for e in shape.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(limit)]
            bmesh.ops.bevel(shape, geom=sharp, offset=bevel, segments=steps, profile=0.6, affect="EDGES", clamp_overlap=True)
        mesh = bpy.data.meshes.new("part")
        shape.to_mesh(mesh)
        shape.free()
        count = len(mesh.vertices)
        place = np.empty(count * 3, np.float32)
        mesh.vertices.foreach_get("co", place)
        place = place.reshape(-1, 3)
        place = {"x": place, "y": place[:, [1, 2, 0]], "z": place[:, [2, 0, 1]]}[along]
        for name, values in (("grain", place), ("part", np.tile([self.luck.random() for _ in range(3)], (count, 1)))):
            mesh.attributes.new(name, "FLOAT_VECTOR", "POINT").data.foreach_set("vector", np.asarray(values, np.float32).reshape(-1))
        for name, value in (("small", small), ("paint", paint)):
            mesh.attributes.new(name, "FLOAT", "POINT").data.foreach_set("value", np.full(count, float(value), np.float32))
        mesh.materials.append(self.materials[look])
        from mathutils import Euler

        mesh.transform(self.frame @ Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4())
        if (self.frame.to_3x3().determinant()) < 0:
            mesh.flip_normals()
        item = bpy.data.objects.new("part", mesh)
        bpy.context.scene.collection.objects.link(item)
        self.items[slot].append(item)
        return item

    def box(self, size, look, at=(0, 0, 0), turn=(0, 0, 0), taper: float = 1.0, **more):
        """A block standing on `at`, narrower at the top when `taper` is below 1."""
        shape = bmesh.new()
        bmesh.ops.create_cube(shape, size=1)
        for v in shape.verts:
            k = taper if v.co.z > 0 else 1
            v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, (v.co.z + 0.5) * size[2]))
        return self.part(shape, look, at, turn, **more)

    def slab(self, size, look, at=(0, 0, 0), turn=(0, 0, 0), **more):
        """A block centred on `at`."""
        shape = bmesh.new()
        bmesh.ops.create_cube(shape, size=1)
        for v in shape.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        return self.part(shape, look, at, turn, **more)

    def lathe(self, outline, look, at=(0, 0, 0), turn=(0, 0, 0), sides: int = 24, **more):
        """Turns an outline of [radius, height] around the z axis."""
        shape = bmesh.new()
        rings = []
        for radius, height in outline:
            if radius < 1e-5:
                rings.append([shape.verts.new((0, 0, height))])
            else:
                rings.append([shape.verts.new((math.cos(TURN * i / sides) * radius, math.sin(TURN * i / sides) * radius, height)) for i in range(sides)])
        for a, b in zip(rings, rings[1:]):
            for i in range(sides):
                k = (i + 1) % sides
                corners = [a[i % len(a)], a[k % len(a)], b[k % len(b)], b[i % len(b)]]
                corners = list(dict.fromkeys(corners))
                if len(corners) > 2:
                    shape.faces.new(corners)
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            if len(ring) > 1:
                shape.faces.new(ring[::-1] if flip else ring)
        more.setdefault("along", "z")
        return self.part(shape, look, at, turn, **more)

    def rod(self, radius: float, length: float, look, at=(0, 0, 0), turn=(0, 0, 0), sides: int = 16, **more):
        return self.lathe([(radius, 0), (radius, length)], look, at, turn, sides, **more)

    def sweep(self, path, outline, look, at=(0, 0, 0), up=(0, 0, 1), closed: bool = False, scale=None, **more):
        """Pulls a flat outline of [sideways, up] along a path."""
        shape, points = bmesh.new(), [Vector(p) for p in path]
        rings = []
        for i, point in enumerate(points):
            before, after = points[i - 1] if i or closed else points[0], points[(i + 1) % len(points)] if i + 1 < len(points) or closed else points[-1]
            way = (after - before).normalized()
            side = way.cross(Vector(up))
            side = side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))
            top, k = side.cross(way).normalized(), scale(i / max(1, len(points) - 1)) if scale else 1.0
            rings.append([shape.verts.new(point + side * u * k + top * v * k) for u, v in outline])
        for a, b in zip(rings, [*rings[1:], rings[0]] if closed else rings[1:]):
            for i in range(len(outline)):
                k = (i + 1) % len(outline)
                shape.faces.new((a[i], a[k], b[k], b[i]))
        if not closed:
            shape.faces.new(rings[0][::-1])
            shape.faces.new(rings[-1])
        return self.part(shape, look, at, **more)

    def tube(self, path, radius: float, look, at=(0, 0, 0), sides: int = 10, **more):
        more.setdefault("bevel", 0)
        up = more.pop("up", (0.13, 0.21, 0.97))
        return self.sweep(path, [(math.cos(TURN * i / sides) * radius, math.sin(TURN * i / sides) * radius) for i in range(sides)], look, at, up=up, **more)

    def plate(self, outline, thick: float, look, at=(0, 0, 0), turn=(0, 0, 0), **more):
        """A flat shape cut from sheet: its outline is [x, z] and it is `thick` along y."""
        shape = bmesh.new()
        front, back = [shape.verts.new((x, -thick / 2, z)) for x, z in outline], [shape.verts.new((x, thick / 2, z)) for x, z in outline]
        shape.faces.new(front)
        shape.faces.new(back[::-1])
        for i in range(len(outline)):
            k = (i + 1) % len(outline)
            shape.faces.new((front[k], front[i], back[i], back[k]))
        return self.part(shape, look, at, turn, **more)

    def bolt(self, at, turn=(0, 0, 0), size: float = 0.009, look: str = "steel", round_head: bool = True):
        """A bolt head that looks along z before it is turned."""
        head = [(size * 1.5, 0), (size * 1.5, size * 0.25), (size, size * 0.3), (size * 0.92, size * 0.75), (size * 0.5, size * 1.0), (0, size * 1.06)] if round_head else [(size * 1.6, 0), (size * 1.6, size * 0.25), (size, size * 0.26), (size, size * 0.95), (0, size * 0.96)]
        return self.lathe(head, look, at, turn, 8 if round_head else 6, bevel=0, small=True)

    def write(self, words: str, size: float, look, at, turn=(math.pi / 2, 0, 0), deep: float = 0.003, **more):
        """Raised letters, readable from the front."""
        curve = bpy.data.curves.new("words", "FONT")
        curve.body, curve.size, curve.extrude, curve.align_x, curve.align_y = words, size, deep / 2, "CENTER", "CENTER"
        curve.resolution_u = 2
        item = bpy.data.objects.new("words", curve)
        bpy.context.scene.collection.objects.link(item)
        shape = bmesh.new()
        shape.from_mesh(item.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
        bpy.data.objects.remove(item)
        more.setdefault("small", True)
        return self.part(shape, look, at, turn, bevel=0, **more)

    # -- finishing --------------------------------------------------------------------------------------------
    def whole(self, slot: str, name: str) -> bpy.types.Object | None:
        """All parts of a slot as one mesh, flat where it is flat and soft where it is rounded."""
        items = self.items[slot]
        if not items:
            return None
        studio.only(*items)
        bpy.ops.object.join()
        item = bpy.context.view_layer.objects.active
        item.name = item.data.name = name
        item.data.shade_smooth()
        item.data.set_sharp_from_angle(angle=math.radians(48))
        change = item.modifiers.new("Flat sides", "WEIGHTED_NORMAL")
        change.keep_sharp, change.weight = True, 70
        bpy.ops.object.modifier_apply(modifier=change.name)
        self.items[slot] = [item]
        return item


def bake_self(item: bpy.types.Object, side: int, samples: int = 24, ground: bool = True) -> dict[str, np.ndarray]:
    """Bakes a model's own materials into pictures laid out on it."""
    scene = bpy.context.scene
    settings = scene.render.bake
    settings.use_selected_to_active, settings.target = False, "IMAGE_TEXTURES"
    settings.margin, settings.margin_type = max(6, side // 128), "EXTEND"
    settings.normal_space, settings.normal_g = "TANGENT", "POS_Y"
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 0.45
    floor = None
    if ground:
        floor = studio.add_mesh("floor", np.array([[-20, -20, 0], [20, -20, 0], [20, 20, 0], [-20, 20, 0]], float), np.array([[0, 1, 2, 3]]), False)
    out = {}
    slots = []
    for material in item.data.materials:
        slot = material.node_tree.nodes.new("ShaderNodeTexImage")
        slot.label = "bake"
        slots.append((material, slot))

    def run(name: str, kind: str, count: int, channel: str | None, side: int = side) -> None:
        import time

        start = time.time()
        image = bpy.data.images.new(name, side, side, float_buffer=True, is_data=True)
        for material, slot in slots:
            surfaces.show(material, channel)
            slot.image = image
            material.node_tree.nodes.active = slot
        scene.cycles.samples = count
        studio.only(item)
        bpy.ops.object.bake(type=kind)
        pixels = np.empty(side * side * 4, np.float32)
        image.pixels.foreach_get(pixels)
        out[name] = pixels.reshape(side, side, 4)[::-1, :, :3].copy()
        bpy.data.images.remove(image)
        print(f"  baked {name} in {time.time() - start:.0f} s", flush=True)

    run("normal", "NORMAL", samples, None)
    # Soft shade needs many samples but no fine pixels.
    run("shade", "AO", samples * 12, "plain", side // 2)
    out["shade"] = out["shade"].repeat(2, 0).repeat(2, 1)
    run("colour", "EMIT", samples, "colour")
    run("finish", "EMIT", samples, "finish")
    if floor:
        bpy.data.objects.remove(floor)
    return out
