"""Draw models up close in soft daylight, to judge them before they go in the app.

    python art/look.py picture.jpg model.glb ... [--level=0] [--turn=35]
"""

from __future__ import annotations

import sys
from pathlib import Path

import bpy
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import studio  # noqa: E402


def shoot(path: Path, level: int, turn: float, side: int, samples: int, clay: bool) -> np.ndarray:
    studio.fresh()
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    shown = [o for o in scene.objects if o.type == "MESH" and (o.name.endswith(f"_LOD{level}") or "_LOD" not in o.name) and not o.name.startswith("UCX")]
    for item in scene.objects:
        item.hide_render = item not in shown
    corners = np.array([item.matrix_world @ v.co for item in shown for v in item.data.vertices])
    low, high = corners.min(0), corners.max(0)
    middle, reach = (low + high) / 2, float(np.linalg.norm(high - low))
    if clay:
        plain = bpy.data.materials.new("Clay")
        for item in shown:
            for slot in item.material_slots:
                slot.material = plain
    ground = studio.add_mesh("ground", np.array([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], float) * reach * 30, np.array([[0, 1, 2, 3]]), False)
    look = bpy.data.materials.new("Ground")
    look.use_nodes = True
    look.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.21, 0.20, 0.17, 1)
    look.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(look)
    world = bpy.data.worlds.new("Sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.42, 0.56, 0.80, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.75
    scene.world = world
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.data.color = 4.2, 0.02, (1, 0.93, 0.82)
    sun.rotation_euler = (0.95, 0.1, 0.9)
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.data.lens = 60
    a = np.radians(turn)
    from mathutils import Vector

    away = Vector((np.sin(a), -np.cos(a), 0.42)).normalized()
    camera.location = Vector(middle) + away * reach * 1.55
    camera.rotation_euler = away.to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = side, int(side * 0.78)
    scene.cycles.samples, scene.cycles.use_denoising = samples, True
    scene.view_settings.view_transform = "AgX"
    scene.render.image_settings.file_format = "PNG"
    out = Path("/tmp/art") / f"look-{path.stem}-{level}-{int(turn)}.png"
    out.parent.mkdir(exist_ok=True)
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    return np.array(Image.open(out).convert("RGB"))


if __name__ == "__main__":
    files = [Path(a) for a in sys.argv[2:] if not a.startswith("--")]
    options = dict(a[2:].split("=") if "=" in a else (a[2:], "1") for a in sys.argv[2:] if a.startswith("--"))
    turns = [float(t) for t in options.get("turn", "35").split(",")]
    shots = [shoot(f, int(options.get("level", 0)), t, int(options.get("side", 560)), int(options.get("samples", 24)), "clay" in options) for f in files for t in turns]
    columns = int(options.get("columns", 3))
    while len(shots) % columns:
        shots.append(np.zeros_like(shots[0]))
    Image.fromarray(np.concatenate([np.concatenate(shots[i:i + columns], 1) for i in range(0, len(shots), columns)], 0)).save(sys.argv[1], quality=88)
