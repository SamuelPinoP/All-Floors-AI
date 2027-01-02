"""Models that Blender really wrote, for the tests of the way to Blender and back (#449).

    python art/round_trip.py

It makes a small crate, opens it the way the studio has Blender open a model (backend/app/services/in_blender.py),
raises its lid and saves. That gives `crate.glb` and `crate_back.glb`. `crate_lost.glb` is the same crate exported
the way it goes wrong: in centimetres, in one piece and without its pictures.
"""

from __future__ import annotations

import runpy
import shutil
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "src" / "viewport" / "models" / "fixtures"
SIDE = 8


def picture(name: str, colour: tuple[float, float, float], data: bool) -> bpy.types.Image:
    image = bpy.data.images.new(name, SIDE, SIDE)
    image.colorspace_settings.name = "Non-Color" if data else "sRGB"
    dots = np.ones((SIDE, SIDE, 4), np.float32)
    dots[..., :3] = colour
    image.pixels.foreach_set(dots.ravel())
    image.pack()
    return image


def wood() -> bpy.types.Material:
    """Colour, bumps, and roughness and metal in one picture, as the studio's own models have them."""
    material = bpy.data.materials.new("M_Crate")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes["Principled BSDF"]

    def shown(name: str, colour: tuple[float, float, float], data: bool) -> bpy.types.Node:
        node = nodes.new("ShaderNodeTexImage")
        node.image = picture(name, colour, data)
        return node

    links.new(shown("T_Crate_BaseColor", (0.5, 0.3, 0.15), False).outputs[0], shader.inputs["Base Color"])
    bumps = nodes.new("ShaderNodeNormalMap")
    links.new(shown("T_Crate_Normal", (0.5, 0.5, 1.0), True).outputs[0], bumps.inputs["Color"])
    links.new(bumps.outputs[0], shader.inputs["Normal"])
    split = nodes.new("ShaderNodeSeparateColor")
    links.new(shown("T_Crate_ORM", (1.0, 0.8, 0.0), True).outputs[0], split.inputs[0])
    links.new(split.outputs[1], shader.inputs["Roughness"])
    links.new(split.outputs[2], shader.inputs["Metallic"])
    return material


def part(name: str, size: tuple[float, float, float], up: float, look: bpy.types.Material, round_by: float = 0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, up))
    thing = bpy.context.object
    thing.name = thing.data.name = name
    thing.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if round_by:
        edge = thing.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments = round_by, 3
        bpy.ops.object.modifier_apply(modifier="edge")
    thing.data.materials.append(look)
    return thing


def write(path: Path, **more) -> None:
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", **more)


def main() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)
    look = wood()
    part("SM_Crate_LOD0", (1, 0.8, 0.6), 0.3, look, 0.03)
    part("SM_Crate_LOD1", (1, 0.8, 0.6), 0.3, look)
    part("Lid", (1.04, 0.84, 0.08), 0.64, look, 0.02)
    part("UCX_SM_Crate_01", (1, 0.8, 0.6), 0.3, look).data.materials.clear()
    OUT.mkdir(parents=True, exist_ok=True)
    write(OUT / "crate.glb")
    with tempfile.TemporaryDirectory() as folder:
        model = Path(folder) / "crate.glb"
        shutil.copy(OUT / "crate.glb", model)
        sys.argv = ["blender", "--", str(model)]
        runpy.run_path(str(ROOT / "backend" / "app" / "services" / "in_blender.py"))
        bpy.data.objects["Lid"].location.z += 0.5
        for corner in bpy.data.objects["SM_Crate_LOD0"].data.vertices:
            corner.co.x *= 1.5
        bpy.ops.wm.save_mainfile()
        shutil.copy(model, OUT / "crate_back.glb")
    for thing in list(bpy.context.scene.objects):
        thing.hide_set(False)
        thing.select_set(thing.name in ("SM_Crate_LOD0", "Lid"))
        if "LOD1" in thing.name or "UCX" in thing.name:
            bpy.data.objects.remove(thing)
    bpy.context.view_layer.objects.active = bpy.data.objects["SM_Crate_LOD0"]
    bpy.ops.object.join()
    bpy.context.object.name = "Cube"
    bpy.context.object.scale = (100, 100, 100)
    write(OUT / "crate_lost.glb", export_materials="NONE", export_texcoords=False)


if __name__ == "__main__":
    main()
