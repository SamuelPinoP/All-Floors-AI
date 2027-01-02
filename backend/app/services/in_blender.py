"""What Blender does when the studio opens a model in it (#449). Blender runs this file, the studio never does:

    blender --python in_blender.py -- C:/.../lamp/lamp.glb

The model is brought in and saved as a Blender project beside it. From then on Ctrl+S also writes the model again under
its own name, which is what the studio waits for. Lighter copies and the shape to bump into are made again from what
was changed, unless somebody changed them as well.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

import bpy  # isort: skip  (outside Blender's own window bmesh is there only after it)
import bmesh

# A text inside the project that says how the model came, and to whoever opens it, what to do.
NOTE = "All Floors AI"
HELP = """Change the model as you like, then save with Ctrl+S.
Saving also writes it for All Floors AI, where it shows beside the first one.
It has its real size in metres and stands on the ground at zero.
Lighter copies (_LOD1 and on) and the shape to bump into (UCX_) are hidden. They follow what you change.
"""
HELPER = re.compile(r"_LOD[1-9]\d*$|^(UCX|UBX|USP|UCP)_")
# More corners than this, and a shape to bump into costs a game more than it gives.
MOST_CORNERS = 48


def _evaluated(thing):
    return thing.evaluated_get(bpy.context.evaluated_depsgraph_get())


def _shape(thing) -> str:
    """The shape of a thing as it looks now, with its modifiers, as a short text that changes when the shape does."""
    mesh = _evaluated(thing).data
    places = [0.0] * (len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", places)
    return hashlib.sha1(repr([round(place, 5) for place in places]).encode()).hexdigest()


def _corners(thing) -> int:
    mesh = _evaluated(thing).data
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def _meshes():
    return [thing for thing in bpy.context.scene.objects if thing.type == "MESH"]


def _came() -> dict:
    text = bpy.data.texts.get(NOTE)
    return json.loads(text.as_string().rpartition("\n#")[2]) if text else {}


def _keep(came: dict) -> None:
    text = bpy.data.texts.get(NOTE) or bpy.data.texts.new(NOTE)
    text.from_string(f"{HELP}\n#{json.dumps(came)}")


def _put(thing, like, mesh) -> None:
    """Gives a helper a new shape. It stands where the thing stands that it was made from."""
    thing.data = mesh
    mesh.name = thing.name
    thing.matrix_world = like.matrix_world.copy()


def _lighter(like, share: float):
    """The same shape with fewer triangles."""
    mesh = bpy.data.meshes.new_from_object(_evaluated(like))
    bare = bpy.data.objects.new("lighter", mesh)
    bpy.context.scene.collection.objects.link(bare)
    less = bare.modifiers.new("less", "DECIMATE")
    less.ratio = share
    made = bpy.data.meshes.new_from_object(_evaluated(bare))
    bpy.data.objects.remove(bare)
    return made


def _hull(like):
    """The shape around it without dents, with few corners."""
    points = [vert.co.copy() for vert in _evaluated(like).data.vertices]
    grain, most = 0.0, max(like.dimensions) / max(1e-6, max(abs(part) for part in like.matrix_world.to_scale()))
    while True:
        shape = bmesh.new()
        # Points that share a cell of a grid count as one, and the grid grows until few enough are left.
        cells = {tuple(round(part / grain) for part in point) if grain else tuple(point): point for point in points}
        for point in cells.values():
            shape.verts.new(point)
        around = bmesh.ops.convex_hull(shape, input=shape.verts)
        hull = {part for part in around["geom"] if isinstance(part, bmesh.types.BMFace)}
        bmesh.ops.delete(shape, geom=[face for face in shape.faces if face not in hull], context="FACES")
        bmesh.ops.delete(shape, geom=[vert for vert in shape.verts if not vert.link_faces], context="VERTS")
        if len(shape.verts) <= MOST_CORNERS:
            break
        shape.free()
        grain = grain * 1.4 if grain else most / 40
    mesh = bpy.data.meshes.new("hull")
    shape.to_mesh(mesh)
    shape.free()
    return mesh


def follow() -> list[str]:
    """Makes the helpers of everything that changed again. What somebody changed by hand stays as it is."""
    came, there, made = _came(), {thing.name: thing for thing in _meshes()}, []
    now = {name: _shape(thing) for name, thing in there.items()}
    for name, thing in there.items():
        base = name.removesuffix("_LOD0")
        if HELPER.search(name) or came.get(name, {}).get("shape") in (None, now[name]):
            continue
        for other, helper in there.items():
            first = came.get(other, {})
            if first.get("shape") != now[other] or other == name:
                continue
            if re.fullmatch(rf"{re.escape(base)}_LOD[1-9]\d*", other):
                _put(helper, thing, _lighter(thing, first["corners"] / max(1, came[name]["corners"])))
            elif re.fullmatch(rf"UCX_{re.escape(base)}(_LOD0)?(_\d+)?", other) and \
                    sum(one.startswith(f"UCX_{base}") for one in there) == 1:
                _put(helper, thing, _hull(thing))
            else:
                continue
            came[other] |= {"shape": _shape(helper)}
            made.append(other)
        came[name] |= {"shape": now[name]}
    _keep(came)
    return made


def write(model: Path) -> None:
    """The whole scene as the model's own file. It is there at once and never half."""
    follow()
    aside = model.parent / ".saving"
    aside.mkdir(exist_ok=True)
    moves = any(thing.data.shape_keys for thing in _meshes())
    bpy.ops.export_scene.gltf(
        filepath=str(aside / model.name), export_format="GLB", use_visible=False, export_yup=True, export_extras=True,
        # Modifiers can't be counted in when a shape has other shapes to go to.
        export_apply=not moves, export_animations=bool(bpy.data.actions), export_cameras=False, export_lights=False)
    (aside / model.name).replace(model)
    aside.rmdir()


def bring_in(model: Path) -> None:
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model))
    came = {thing.name: {"shape": _shape(thing), "corners": _corners(thing)} for thing in _meshes()}
    _keep(came)
    for thing in bpy.context.scene.objects:
        helper = bool(HELPER.search(thing.name))
        thing.hide_set(helper)
        thing.select_set(thing.type == "MESH" and not helper)
        if thing.type == "MESH" and not helper:
            bpy.context.view_layer.objects.active = thing


def _look() -> None:
    """Shows the whole model with its own surfaces. Without a window there is nothing to do."""
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type != "VIEW_3D":
                continue
            area.spaces.active.shading.type = "MATERIAL"
            region = next((region for region in area.regions if region.type == "WINDOW"), None)
            if region:
                with bpy.context.temp_override(window=window, area=area, region=region):
                    bpy.ops.view3d.view_selected()


def _say(words: str) -> None:
    for window in bpy.context.window_manager.windows:
        window.workspace.status_text_set(words)
    if bpy.context.window_manager.windows:
        bpy.app.timers.register(lambda: _say_nothing(), first_interval=12)


def _say_nothing() -> None:
    for window in bpy.context.window_manager.windows:
        window.workspace.status_text_set(None)


def open_model(model: Path) -> None:
    project = model.with_suffix(".blend")
    if project.is_file():
        bpy.ops.wm.open_mainfile(filepath=str(project))
    else:
        bring_in(model)
        bpy.ops.wm.save_as_mainfile(filepath=str(project))
    _look()

    @bpy.app.handlers.persistent
    def saved(*_) -> None:
        # Somebody may open another project in the same window. That one is none of the studio's business.
        if Path(bpy.data.filepath) != project:
            return
        try:
            write(model)
            _say("All Floors AI has your model. Go back there to see it beside the first one.")
        except (OSError, RuntimeError) as error:
            _say(f"All Floors AI didn't get your model: {error}")

    bpy.app.handlers.save_post.append(saved)


if "--" in sys.argv:
    open_model(Path(sys.argv[sys.argv.index("--") + 1]))
