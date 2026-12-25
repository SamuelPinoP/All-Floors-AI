"""What every model goes through in Blender: a light copy, a picture layout, and baking detail into pictures."""

from __future__ import annotations

import bpy
import numpy as np


def fresh() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False


def add_mesh(name: str, points: np.ndarray, faces: np.ndarray, smooth: bool = True) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set("co", np.asarray(points, np.float32).reshape(-1))
    size = faces.shape[1]
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set("vertex_index", faces.astype(np.int32).reshape(-1))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(0, faces.size, size, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.validate()
    if smooth:
        mesh.shade_smooth()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def only(*items: bpy.types.Object) -> None:
    """Select these; the last one is active."""
    for other in bpy.context.scene.objects:
        other.select_set(False)
    for item in items:
        item.select_set(True)
    bpy.context.view_layer.objects.active = items[-1]


def kept(name: str, key: str, make):
    """What `make()` gave the last time it ran for this key. Sculpting takes minutes, the steps after it seconds."""
    import pickle
    import tempfile
    from pathlib import Path

    file = Path(tempfile.gettempdir()) / "all-floors-art" / f"{name}-{key}.pickle"
    if file.exists():
        return pickle.loads(file.read_bytes())
    result = make()
    file.parent.mkdir(exist_ok=True)
    file.write_bytes(pickle.dumps(result))
    return result


def lighter(item: bpy.types.Object, name: str, triangles: int) -> bpy.types.Object:
    """A copy with about this many triangles. It keeps the picture layout it had."""
    copy = item.copy()
    copy.data = item.data.copy()
    copy.name = copy.data.name = name
    bpy.context.scene.collection.objects.link(copy)
    copy.data.calc_loop_triangles()
    now = len(copy.data.loop_triangles)
    if now > triangles:
        change = copy.modifiers.new("Lighter", "DECIMATE")
        change.ratio = triangles / now
        change.use_collapse_triangulate = True
        only(copy)
        bpy.ops.object.modifier_apply(modifier=change.name)
    copy.data.shade_smooth()
    return copy


def unwrap(item: bpy.types.Object, angle: float = 66, margin: float = 0.006) -> None:
    only(item)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(angle), island_margin=margin, area_weight=0.6)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def unwrap_sides(item: bpy.types.Object, margin: float = 0.006, rounds: int = 5, least: float = 0.03) -> None:
    """Lay a lump out as a few large pieces, one for each side it has. The underside gets less room, because nobody sees it."""
    mesh = item.data
    count = len(mesh.polygons)
    flat = np.empty(count * 3, np.float32)
    mesh.polygons.foreach_get("normal", flat)
    area = np.empty(count, np.float32)
    mesh.polygons.foreach_get("area", area)
    owners: dict[tuple[int, int], list[int]] = {}
    for face in mesh.polygons:
        for key in face.edge_keys:
            owners.setdefault(key, []).append(face.index)
    pairs = np.array([(f[0], f[1]) for f in owners.values() if len(f) == 2])
    smooth = flat.reshape(-1, 3) * area[:, None]
    for _ in range(rounds):
        more = smooth.copy()
        np.add.at(more, pairs[:, 0], smooth[pairs[:, 1]])
        np.add.at(more, pairs[:, 1], smooth[pairs[:, 0]])
        smooth = more
    smooth /= np.linalg.norm(smooth, axis=1, keepdims=True) + 1e-9
    sides = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], np.float32)
    label = (smooth @ sides.T).argmax(1)

    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    for _ in range(12):  # small pieces join the neighbour they share most edges with
        same = label[pairs[:, 0]] == label[pairs[:, 1]]
        a, b = pairs[same].T
        _, piece = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (count, count)), directed=False)
        room = np.bincount(piece, area)
        small = np.flatnonzero(room < least * area.sum())
        if not len(small):
            break
        a, b = pairs[~same].T
        for one in small[np.argsort(room[small])][: max(1, len(small) // 2)]:
            mine = piece == one
            beside = np.r_[label[b[mine[a]]], label[a[mine[b]]]]
            if len(beside):
                label[mine] = np.bincount(beside).argmax()
    cut = {key for key, f in owners.items() if len(f) != 2 or label[f[0]] != label[f[1]]}
    for edge in mesh.edges:
        edge.use_seam = tuple(edge.key) in cut
    only(item)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=margin)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    under = np.repeat(label == 5, [face.loop_total for face in mesh.polygons])
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    if under.any():
        uv[under] = uv[under].mean(0) + (uv[under] - uv[under].mean(0)) * 0.3
    mesh.uv_layers.active.data.foreach_set("uv", uv.reshape(-1))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def pack(item: bpy.types.Object, margin: float = 0.006) -> None:
    """Give all that is laid out flat the same number of pixels to a metre, on one picture."""
    only(item)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def colour_layer(item: bpy.types.Object, name: str, values: np.ndarray) -> None:
    """One linear colour for each point of a mesh."""
    layer = item.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    data = np.ones((len(values), 4), np.float32)
    data[:, : values.shape[1]] = values
    layer.data.foreach_set("color", data.reshape(-1))


def _shows(item: bpy.types.Object, layer: str) -> None:
    material = bpy.data.materials.new(layer)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    out, light, read = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeVertexColor")
    read.layer_name = layer
    links.new(read.outputs["Color"], light.inputs["Color"])
    links.new(light.outputs[0], out.inputs[0])
    item.data.materials.clear()
    item.data.materials.append(material)


def shade(items: list[bpy.types.Object], near: float, samples: int = 64) -> None:
    """How much open sky each point sees, as a layer called "shade". Do this before a light copy exists: it would be in the way."""
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = near
    scene.cycles.samples = samples
    scene.render.bake.use_selected_to_active, scene.render.bake.target = False, "VERTEX_COLORS"
    for item in items:
        layer = item.data.color_attributes.new("shade", "FLOAT_COLOR", "POINT")
        item.data.color_attributes.active_color = layer
        if not item.data.materials:
            item.data.materials.append(bpy.data.materials.new("Plain"))
        only(item)
        bpy.ops.object.bake(type="AO")
    scene.render.bake.target = "IMAGE_TEXTURES"


def bake(high: list[bpy.types.Object], low: bpy.types.Object, side: int, layers: list[str], reach: float) -> dict[str, np.ndarray]:
    """Pictures of `high` laid out on `low`: "normal" and one for each colour layer, as floats from 0 to 1."""
    scene = bpy.context.scene
    material = bpy.data.materials.new("Bake")
    material.use_nodes = True
    slot = material.node_tree.nodes.new("ShaderNodeTexImage")
    material.node_tree.nodes.active = slot
    low.data.materials.clear()
    low.data.materials.append(material)
    settings = scene.render.bake
    settings.use_selected_to_active, settings.use_cage = True, False
    settings.cage_extrusion, settings.max_ray_distance = reach, reach * 2.2
    settings.margin, settings.margin_type = max(8, side // 96), "EXTEND"
    settings.normal_space, settings.normal_g = "TANGENT", "POS_Y"
    out: dict[str, np.ndarray] = {}

    def run(name: str, kind: str, samples: int) -> None:
        image = bpy.data.images.new(name, side, side, float_buffer=True, is_data=True)
        slot.image = image
        scene.cycles.samples = samples
        only(*high, low)
        bpy.ops.object.bake(type=kind)
        pixels = np.empty(side * side * 4, np.float32)
        image.pixels.foreach_get(pixels)
        out[name] = pixels.reshape(side, side, 4)[::-1, :, :3].copy()
        bpy.data.images.remove(image)

    run("normal", "NORMAL", 4)
    for layer in layers:
        for item in high:
            _shows(item, layer)
        run(layer, "EMIT", 4)
    return out


def mend(maps: dict[str, np.ndarray]) -> float:
    """Fill the spots where a ray found nothing with their nearest neighbour. Gives the share of such spots."""
    from scipy.ndimage import distance_transform_edt

    missed = maps["normal"].sum(-1) < 0.05
    if missed.any() and not missed.all():
        nearest = distance_transform_edt(missed, return_distances=False, return_indices=True)
        for name, pixels in maps.items():
            maps[name] = pixels[tuple(nearest)]
        maps["shade"][missed] *= 0.6
    return float(missed.mean())


def without_small(item: bpy.types.Object) -> bpy.types.Object:
    """A copy without the parts that can't be seen from a few steps away: bolts, nails and letters."""
    import bmesh

    copy = item.copy()
    copy.data = item.data.copy()
    bpy.context.scene.collection.objects.link(copy)
    shape = bmesh.new()
    shape.from_mesh(copy.data)
    mark = shape.verts.layers.float.get("small")
    bmesh.ops.delete(shape, geom=[v for v in shape.verts if v[mark] > 0.5], context="VERTS")
    shape.to_mesh(copy.data)
    shape.free()
    return copy


def parts(item: bpy.types.Object, scale: float = 1.0, more: tuple[str, ...] = ()) -> dict[str, np.ndarray]:
    """A mesh as lists for a glTF file: y is up, and corners that share everything are one. `more` names numbers kept at each point."""
    mesh = item.data
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles) * 3
    loops, points = np.empty(count, np.int32), np.empty(count, np.int32)
    mesh.loop_triangles.foreach_get("loops", loops)
    mesh.loop_triangles.foreach_get("vertices", points)
    where = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", where)
    normal = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get("vector", normal)
    position, normal = where.reshape(-1, 3)[points], normal.reshape(-1, 3)[loops]
    uv = np.zeros((count, 2), np.float32)
    if mesh.uv_layers.active:
        every = np.empty(len(mesh.loops) * 2, np.float32)
        mesh.uv_layers.active.data.foreach_get("uv", every)
        uv = every.reshape(-1, 2)[loops]
    extra = np.zeros((count, len(more)), np.float32)
    for i, name in enumerate(more):
        if name in mesh.attributes:
            values = np.empty(len(mesh.vertices), np.float32)
            mesh.attributes[name].data.foreach_get("value", values)
            extra[:, i] = values[points]
    turn = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)  # noqa: E731
    table = np.concatenate([turn(position) * scale, turn(normal), uv[:, :1], 1 - uv[:, 1:], extra], 1)
    _, first, index = np.unique(np.round(table, 5), axis=0, return_index=True, return_inverse=True)
    kept = table[first].astype(np.float32)
    return {"position": kept[:, :3], "normal": kept[:, 3:6], "uv": kept[:, 6:8], "faces": index.reshape(-1, 3),
            **{name: kept[:, 8 + i] for i, name in enumerate(more)}}


def hull(item: bpy.types.Object, name: str, triangles: int = 60) -> bpy.types.Object:
    """A simple closed shape around a model, for things to bump into."""
    import bmesh

    shape = bmesh.new()
    shape.from_mesh(item.data)
    result = bmesh.ops.convex_hull(shape, input=shape.verts)
    bmesh.ops.delete(shape, geom=[g for g in result["geom_interior"] + result["geom_unused"] if isinstance(g, bmesh.types.BMVert)], context="VERTS")
    mesh = bpy.data.meshes.new(name)
    shape.to_mesh(mesh)
    shape.free()
    mesh.materials.clear()
    copy = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(copy)
    light = lighter(copy, name, triangles)
    while light.data.uv_layers:
        light.data.uv_layers.remove(light.data.uv_layers[0])
    return light


def srgb(linear: np.ndarray) -> np.ndarray:
    c = np.clip(linear, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def halved(pixels: np.ndarray) -> np.ndarray:
    return (pixels[::2, ::2] + pixels[1::2, ::2] + pixels[::2, 1::2] + pixels[1::2, 1::2]) / 4


def bytes_(values: np.ndarray) -> np.ndarray:
    return np.clip(values * 255 + 0.5, 0, 255).astype(np.uint8)
