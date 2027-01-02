"""Builds the level of this world the first time the project opens in Unreal, and leaves it alone afterwards.

Made with All Floors AI. Everything it reads is in the folder World next to the .uproject file. It writes what it
did, and what didn't work, to World/what-happened.txt. To build the level again, delete the folder Content/World
and open the project once more.
"""

import json
import math
import os
import traceback

import unreal

ROOT = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), "World")
FOLDER = "/Game/World"
LEVEL = FOLDER + "/World"
# How much of the screen's height each lighter copy needs, from the finest on.
SCREENS = [1.0, 0.3, 0.12, 0.04]

said = []


def say(text):
    said.append(text)
    unreal.log("All Floors AI: " + text)


def put(thing, **values):
    """Sets what this version of Unreal knows, and says what it doesn't."""
    for name, value in values.items():
        try:
            thing.set_editor_property(name, value)
        except Exception as problem:  # noqa: BLE001 - one setting less is no reason to stop
            say(f"Could not set {name}: {problem}")


class Axes:
    """How this version of Unreal turns and scales a glTF file, measured on a box of 1 by 2 by 3 metres.

    The box goes from (1, 2, 3) to (2, 4, 6), and its node stands at (10, 0, 0).
    """

    def __init__(self, low, high):
        sizes = [b - a for a, b in zip(low, high)]
        # Where x, y and z of the file went: the shortest side was x, and the longest was z.
        self.order = sorted(range(3), key=lambda axis: sizes[axis])
        self.scale = sizes[self.order[0]]
        self.sign = [1 if low[axis] + high[axis] > 0 else -1 for axis in self.order]
        # Whether the place of the node is in the corners of the mesh already.
        self.baked = abs(low[self.order[0]] + high[self.order[0]]) / 2 > 5 * self.scale
        a, b, c = self.order
        even = (a, b, c) in ((0, 1, 2), (1, 2, 0), (2, 0, 1))
        self.mirror = (1 if even else -1) * self.sign[0] * self.sign[1] * self.sign[2]

    def way(self, vector):
        out = [0.0, 0.0, 0.0]
        for axis, sign, value in zip(self.order, self.sign, vector):
            out[axis] = sign * value
        return out

    def place(self, vector):
        return unreal.Vector(*(value * self.scale for value in self.way(vector)))

    def size(self, vector):
        out = [1.0, 1.0, 1.0]
        for axis, value in zip(self.order, vector):
            out[axis] = value
        return unreal.Vector(*out)

    def turn(self, quaternion):
        x, y, z = (self.mirror * value for value in self.way(quaternion[:3]))
        return rotator(x, y, z, quaternion[3])


def rotator(x, y, z, w):
    """A quaternion as Unreal's own three angles, in degrees."""
    test, yaw = z * x - w * y, math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
    if abs(test) > 0.4999995:
        pitch = math.copysign(math.pi / 2, test)
        roll = math.copysign(yaw, test) - 2 * math.atan2(x, w)
    else:
        pitch = math.asin(2 * test)
        roll = math.atan2(-2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
    return unreal.Rotator(roll=math.degrees(roll), pitch=math.degrees(pitch), yaw=math.degrees(yaw))


def bring(names):
    """Imports model files, each into a folder of its own, without asking anything."""
    tasks = []
    for name in names:
        task = unreal.AssetImportTask()
        put(task, filename=os.path.join(ROOT, "Models", name + ".glb"), destination_path=f"{FOLDER}/Models/{name}",
            automated=True, replace_existing=True, save=False)
        tasks.append(task)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)


def meshes_of(name):
    """The static meshes that came out of one file, by their name."""
    found = {}
    for path in unreal.EditorAssetLibrary.list_assets(f"{FOLDER}/Models/{name}", recursive=True):
        asset = unreal.EditorAssetLibrary.load_asset(path)
        if isinstance(asset, unreal.StaticMesh):
            found[str(asset.get_name())] = asset
    return found


def finish(name, found, solid):
    """Hangs the lighter copies into the mesh they belong to, and gives it something to collide with."""
    editor = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    for own, mesh in found.items():
        if "_Far" in own or own.startswith("UCX_"):
            continue
        far = []
        while f"{own}_Far{len(far) + 1}" in found:
            far.append(found[f"{own}_Far{len(far) + 1}"])
        levels = 1
        for copy in far:
            if editor.set_lod_from_static_mesh(mesh, levels, copy, 0, True) == levels:
                levels += 1
        if levels > 1:
            editor.set_lod_screen_sizes(mesh, SCREENS[:levels])
        # The land and every door are their own shape. So is a model whose boxes came in as meshes of their own.
        apart = any(other.startswith(f"UCX_{own}") for other in found)
        body = mesh.get_editor_property("body_setup")
        if solid is None:
            editor.remove_collisions(mesh)
        elif body and (solid == "itself" or apart or own != name):
            put(body, collision_trace_flag=unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)


def spawn(kind, place, turn, label, folder):
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    make = actors.spawn_actor_from_class if isinstance(kind, type) else actors.spawn_actor_from_object
    actor = make(kind, place, turn)
    if actor is None:
        raise RuntimeError(f"{label} could not be put into the level.")
    actor.set_actor_label(label)
    actor.set_folder_path(folder)
    return actor


def light(world, axes):
    """Unreal's own sun, sky, clouds and mist, at the hour and in the weather of the world."""
    here, level = unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0)
    x, y, z = axes.way([-value for value in world["sun"]["way"]])
    turn = unreal.Rotator(roll=0, pitch=math.degrees(math.asin(max(-1, min(1, z)))), yaw=math.degrees(math.atan2(y, x)))
    sun = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 5000), turn, "Sun", "Light")
    part = sun.get_component_by_class(unreal.DirectionalLightComponent)
    night = world["sun"]["night"]
    put(part, mobility=unreal.ComponentMobility.MOVABLE)
    put(part, intensity=10 * (1 - night) + 0.3 * night, atmosphere_sun_light=True, light_source_angle=0.5357)
    if night > 0.5:
        put(part, light_color=unreal.Color(r=170, g=196, b=255, a=255))
    spawn(unreal.SkyAtmosphere, here, level, "Sky", "Light")
    glow = spawn(unreal.SkyLight, unreal.Vector(0, 0, 3000), level, "Sky light", "Light")
    part = glow.get_component_by_class(unreal.SkyLightComponent)
    put(part, mobility=unreal.ComponentMobility.MOVABLE)
    put(part, real_time_capture=True)
    mist = spawn(unreal.ExponentialHeightFog, here, level, "Mist", "Light")
    part = mist.get_component_by_class(unreal.ExponentialHeightFogComponent)
    put(part, fog_density=max(0.002, min(0.2, world["haze"] * 20)), fog_height_falloff=0.2, enable_volumetric_fog=True)
    if world["clouds"] > 0.05:
        spawn(unreal.VolumetricCloud, here, level, "Clouds", "Light")
    look = spawn(unreal.PostProcessVolume, here, level, "Look", "Light")
    put(look, unbound=True)


def grass(world, axes, found):
    """Grass and flowers as Unreal's own foliage, where the land is green, thick around where you start."""
    tools, here = unreal.AssetToolsHelpers.get_asset_tools(), unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    for name, rows in world["meadow"].items():
        mesh = found.get(name, {}).get(name)
        if mesh is None or not rows:
            continue
        plant = tools.create_asset("FT_" + name, FOLDER + "/Foliage", unreal.FoliageType_InstancedStaticMesh,
                                   unreal.FoliageType_InstancedStaticMeshFactory())
        put(plant, mesh=mesh, cull_distance=unreal.Int32Interval(6000, 9000), cast_shadow=False)
        places = []
        for x, y, z, turn, size in rows:
            half = turn / 2
            places.append(unreal.Transform(axes.place([x, y, z]), axes.turn([0, math.sin(half), 0, math.cos(half)]),
                                           unreal.Vector(size, size, size)))
        unreal.InstancedFoliageActor.add_instances(here, plant, places)
        say(f"{len(places)} of {name}")


def build():
    with open(os.path.join(ROOT, "world.json"), encoding="utf-8") as file:
        world = json.load(file)
    models, steps = world["models"], len(world["models"]) + 4
    with unreal.ScopedSlowTask(steps, f"Building {world['name']}") as task:
        task.make_dialog(True)

        task.enter_progress_frame(1, "Measuring how Unreal reads the files")
        unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).new_level(LEVEL)
        bring(["SM_Check"])
        check = next(iter(meshes_of("SM_Check").values()), None)
        if check is None:
            raise RuntimeError("Unreal could not import a glTF file. Is the Interchange plugin on?")
        box = check.get_bounding_box()
        axes = Axes([box.min.x, box.min.y, box.min.z], [box.max.x, box.max.y, box.max.z])
        unreal.EditorAssetLibrary.delete_directory(f"{FOLDER}/Models/SM_Check")

        found = {}
        for model in models:
            if task.should_cancel():
                raise RuntimeError("It was stopped. Delete Content/World and open the project again to start over.")
            name = model["name"]
            task.enter_progress_frame(1, f"Importing {name}")
            try:
                bring([name])
                found[name] = meshes_of(name)
                finish(name, found[name], model["solid"])
            except Exception:  # noqa: BLE001 - one model less is better than no world
                say(f"{name} could not be imported:\n{traceback.format_exc()}")
        say(f"{sum(1 for meshes in found.values() if meshes)} of {len(models)} models imported")

        task.enter_progress_frame(1, "Putting everything in its place")
        by_name, placed, missing = {model["name"]: model for model in models}, 0, set()
        for thing in world["placements"]:
            name = thing["model"]
            meshes, model = found.get(name) or {}, by_name[name]
            at, turn, size = axes.place(thing["position"]), axes.turn(thing["rotation"]), axes.size(thing["scale"])
            whole = None
            for own, mesh in meshes.items():
                if "_Far" in own or own.startswith("UCX_"):
                    continue
                part = spawn(mesh, at, turn, thing["name"] if own == name else f"{thing['name']} {own[len(name) + 1:]}", model["folder"])
                part.set_actor_scale3d(size)
                if not axes.baked and own in model["parts"]:
                    part.add_actor_local_offset(axes.place(model["parts"][own]), False, False)
                whole = part if own == name else whole
                placed += 1
            if whole is None:
                missing.add(name)
        say(f"{placed} things placed" + (f", without {', '.join(sorted(missing))}" if missing else ""))

        task.enter_progress_frame(1, "Light, sky and grass")
        for step in (lambda: light(world, axes), lambda: grass(world, axes, found)):
            try:
                step()
            except Exception:  # noqa: BLE001
                say(f"A part of the light or the grass is missing:\n{traceback.format_exc()}")
        x, y, z, yaw = world["start"]
        half = yaw / 2
        spawn(unreal.PlayerStart, axes.place([x, y + 1, z]), axes.turn([0, math.sin(half), 0, math.cos(half)]), "Start", "")

        task.enter_progress_frame(1, "Saving")
        unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
        unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)


def main():
    if unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        return  # Somebody may have changed it since.
    try:
        build()
        say("Done. Press Play and fly with W A S D.")
    except Exception:  # noqa: BLE001
        say(f"The level could not be finished:\n{traceback.format_exc()}")
    with open(os.path.join(ROOT, "what-happened.txt"), "w", encoding="utf-8") as file:
        file.write(f"Unreal {unreal.SystemLibrary.get_engine_version()}\n" + "\n".join(said) + "\n")


main()
