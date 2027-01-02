"""The script that builds a world's level inside Unreal, run against a stand-in for Unreal's own `unreal` module.

Unreal isn't on the machines that run these tests. The stand-in knows only names that Epic's pages on its Python API
list, so a name that doesn't exist fails here. Whether the level looks right has to be seen in Unreal itself.
"""

from __future__ import annotations

import json
import math
import runpy
import sys
import types
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[2] / "frontend/src/viewport/unreal/build_world.py"


class Vector:
    def __init__(self, x=0.0, y=0.0, z=0.0):
        self.x, self.y, self.z = x, y, z

    def list(self):
        return [round(value, 3) for value in (self.x, self.y, self.z)]


class Rotator:
    def __init__(self, roll=0.0, pitch=0.0, yaw=0.0):
        self.roll, self.pitch, self.yaw = roll, pitch, yaw

    def turned(self, v):
        """Where this turn takes a vector, by the matrix of Unreal's FRotationMatrix."""
        (sp, cp), (sy, cy), (sr, cr) = ((math.sin(math.radians(a)), math.cos(math.radians(a)))
                                        for a in (self.pitch, self.yaw, self.roll))
        rows = ([cp * cy, cp * sy, sp], [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp],
                [-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp])
        return [sum(v[i] * rows[i][k] for i in range(3)) for k in range(3)]


class Thing:
    """Something with settings. It takes only the ones that Unreal has for it."""

    known: tuple[str, ...] = ()

    def __init__(self, *_, **__):
        self.set = {}

    def set_editor_property(self, name, value):
        if name not in self.known:
            raise Exception(f"Failed to find property '{name}'")  # noqa: TRY002
        self.set[name] = value

    def get_editor_property(self, name):
        return self.set.setdefault(name, BodySetup()) if name == "body_setup" else self.set[name]


class BodySetup(Thing):
    known = ("collision_trace_flag",)


def stand_in(root: Path, *, to_unreal, files: dict[str, list[str]], broken: tuple[str, ...] = ()):
    """A module like `unreal`. `to_unreal` is how it turns a file's metres into its own centimetres."""
    unreal = types.ModuleType("unreal")
    log = unreal.seen = {"assets": {}, "actors": [], "lods": {}, "foliage": [], "levels": [], "saved": 0, "log": []}

    class StaticMesh(Thing):
        known = ("body_setup",)

        def __init__(self, name, box=None):
            super().__init__()
            self.name, self.box, self.solid = name, box, True

        def get_name(self):
            return self.name

        def get_bounding_box(self):
            return types.SimpleNamespace(min=Vector(*self.box[0]), max=Vector(*self.box[1]))

    class AssetImportTask(Thing):
        known = ("filename", "destination_path", "automated", "replace_existing", "save")

    class Actor(Thing):
        known = ("unbound",)

        def __init__(self, kind, at, turn):
            super().__init__()
            self.kind, self.at, self.turn, self.size, self.label, self.parts = kind, at, turn, Vector(1, 1, 1), "", {}

        def set_actor_label(self, label):
            self.label = label

        def set_folder_path(self, path):
            self.folder = path

        def set_actor_scale3d(self, size):
            self.size = size

        def get_component_by_class(self, kind):
            return self.parts.setdefault(kind, kind())

    def component(*names):
        return type("Component", (Thing,), {"known": ("mobility", *names)})

    class Tools:
        def import_asset_tasks(self, tasks):
            for task in tasks:
                path = Path(task.set["filename"])
                assert path.is_file(), path
                assert task.set["automated"] is True
                if path.stem in broken:
                    continue
                corners = [to_unreal(p) for p in ((11, 2, 3), (12, 4, 6))]
                box = [[min(c) for c in zip(*corners, strict=True)], [max(c) for c in zip(*corners, strict=True)]]
                for name in files.get(path.stem, [path.stem]):
                    log["assets"][f"{task.set['destination_path']}/StaticMeshes/{name}"] = StaticMesh(name, box)

        def create_asset(self, name, folder, kind, factory):
            return log["assets"].setdefault(f"{folder}/{name}", kind())

    class EditorAssetLibrary:
        @staticmethod
        def does_asset_exist(path):
            return path in log["levels"] or path in log["assets"]

        @staticmethod
        def list_assets(folder, recursive=True):
            return [path for path in log["assets"] if path.startswith(folder + "/")]

        @staticmethod
        def load_asset(path):
            return log["assets"][path]

        @staticmethod
        def delete_directory(folder):
            for path in EditorAssetLibrary.list_assets(folder):
                del log["assets"][path]

    class EditorActorSubsystem:
        def spawn_actor_from_object(self, thing, at, turn):
            log["actors"].append(Actor(thing, at, turn))
            return log["actors"][-1]

        spawn_actor_from_class = spawn_actor_from_object

    class LevelEditorSubsystem:
        def new_level(self, path):
            log["levels"].append(path)
            return True

        def save_current_level(self):
            log["saved"] += 1

    class StaticMeshEditorSubsystem:
        def set_lod_from_static_mesh(self, mesh, level, source, source_level, reuse):
            log["lods"].setdefault(mesh.name, []).append(source.name)
            return level

        def set_lod_screen_sizes(self, mesh, sizes):
            assert len(sizes) == len(log["lods"][mesh.name]) + 1
            return True

        def remove_collisions(self, mesh):
            mesh.solid = False
            return True

    class UnrealEditorSubsystem:
        def get_editor_world(self):
            return "world"

    class ScopedSlowTask:
        def __init__(self, steps, words):
            self.left = steps

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def make_dialog(self, can_cancel):
            pass

        def enter_progress_frame(self, steps, words):
            self.left -= steps
            assert self.left >= 0, "more steps than were promised"

        def should_cancel(self):
            return False

    class InstancedFoliageActor:
        @staticmethod
        def add_instances(world, plant, places):
            log["foliage"].append((plant, places))

    kinds = {"SkyAtmosphere", "VolumetricCloud", "PostProcessVolume", "PlayerStart", "DirectionalLight", "SkyLight",
             "ExponentialHeightFog"}
    for name, value in {
        "Vector": Vector, "Rotator": Rotator, "StaticMesh": StaticMesh, "AssetImportTask": AssetImportTask,
        "EditorAssetLibrary": EditorAssetLibrary, "EditorActorSubsystem": EditorActorSubsystem,
        "LevelEditorSubsystem": LevelEditorSubsystem, "StaticMeshEditorSubsystem": StaticMeshEditorSubsystem,
        "UnrealEditorSubsystem": UnrealEditorSubsystem, "ScopedSlowTask": ScopedSlowTask,
        "InstancedFoliageActor": InstancedFoliageActor, "Transform": lambda *parts: parts,
        "Int32Interval": lambda low, high: (low, high), "Color": lambda **parts: parts,
        "FoliageType_InstancedStaticMeshFactory": object,
        "FoliageType_InstancedStaticMesh": type("Plant", (Thing,), {"known": ("mesh", "cull_distance", "cast_shadow")}),
        "DirectionalLightComponent": component("intensity", "atmosphere_sun_light", "light_source_angle",
                                               "light_color"),
        "SkyLightComponent": component("real_time_capture"),
        "ExponentialHeightFogComponent": component("fog_density", "fog_height_falloff", "enable_volumetric_fog"),
        "ComponentMobility": types.SimpleNamespace(MOVABLE="movable"),
        "CollisionTraceFlag": types.SimpleNamespace(CTF_USE_COMPLEX_AS_SIMPLE="complex"),
        "AssetToolsHelpers": types.SimpleNamespace(get_asset_tools=Tools),
        "EditorLoadingAndSavingUtils": types.SimpleNamespace(save_dirty_packages=lambda maps, content: True),
        "SystemLibrary": types.SimpleNamespace(get_engine_version=lambda: "5.x"),
        "Paths": types.SimpleNamespace(project_dir=lambda: str(root), convert_relative_path_to_full=lambda path: path),
        "get_editor_subsystem": lambda kind: kind(), "log": log["log"].append,
        **{kind: type(kind, (), {}) for kind in kinds},
    }.items():
        setattr(unreal, name, value)
    return unreal


WORLD = {
    "name": "Two houses", "haze": 0.002, "clouds": 0.4, "start": [3, 1, 4, 0],
    "sun": {"way": [0.6, 0.8, 0], "night": 0},
    "models": [
        {"name": "SM_House", "folder": "Buildings", "solid": "shapes", "parts": {"SM_House_Door_1": [1, 0, 2]}},
        {"name": "SM_Tree", "folder": "Plants", "solid": "itself", "parts": {}},
        {"name": "SM_Grass_1", "folder": "Plants", "solid": None, "parts": {}},
    ],
    "placements": [
        {"model": "SM_House", "name": "House 1", "position": [10, 2, -5], "rotation": [0, 0.7071068, 0, 0.7071068],
         "scale": [1, 2, 3]},
        {"model": "SM_Tree", "name": "Tree 1", "position": [0, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1]},
    ],
    "meadow": {"SM_Grass_1": [[1, 0, 2, 0.5, 1.1], [2, 0, 2, 1.5, 0.9]]},
}
FILES = {"SM_House": ["SM_House", "SM_House_Far1", "SM_House_Far2", "SM_House_Door_1"]}


# x, z and y of the file are x, y and z there. The other ways are here because the script measures it.
@pytest.mark.parametrize("to_unreal", [
    lambda p: [p[0] * 100, p[2] * 100, p[1] * 100],
    lambda p: [-p[2] * 100, p[0] * 100, p[1] * 100],
    lambda p: [p[0], p[2], p[1]],
], ids=["as it is", "turned", "in metres"])
def test_it_builds_the_level_once(tmp_path, monkeypatch, to_unreal):
    root = tmp_path / "World"
    (root / "Models").mkdir(parents=True)
    for name in ("SM_Check", *(model["name"] for model in WORLD["models"])):
        (root / "Models" / f"{name}.glb").write_bytes(b"glTF")
    (root / "world.json").write_text(json.dumps(WORLD), encoding="utf-8")
    unreal = stand_in(tmp_path, to_unreal=to_unreal, files=FILES)
    monkeypatch.setitem(sys.modules, "unreal", unreal)
    runpy.run_path(str(SCRIPT))
    seen, notes = unreal.seen, (root / "what-happened.txt").read_text(encoding="utf-8")
    assert "Done." in notes and "could not" not in notes.lower() and "Traceback" not in notes, notes
    assert seen["levels"] == ["/Game/World/World"] and seen["saved"] == 1
    assert not any("SM_Check" in path for path in seen["assets"])

    actors = {actor.label: actor for actor in seen["actors"]}
    house, door, one = actors["House 1"], actors["House 1 Door_1"], to_unreal([1, 0, 0])
    assert house.at.list() == [round(value, 3) for value in to_unreal([10, 2, -5])]
    assert door.at.list() == house.at.list()  # its place in the house is in its corners already
    # Turned a quarter around the way up: what looked along x looks along -z, as in the studio.
    unit = math.hypot(*one)
    for before, after in (([1, 0, 0], [0, 0, -1]), ([0, 1, 0], [0, 1, 0]), ([0, 0, 1], [1, 0, 0])):
        turned = house.turn.turned([value / unit for value in to_unreal(before)])
        assert turned == pytest.approx([value / unit for value in to_unreal(after)], abs=1e-5)
    # Twice as tall and three times as deep, whichever way those are there.
    assert [abs(a) for a in house.size.list()] == [
        sum(abs(to_unreal(axis)[i]) / unit * size for axis, size in (([1, 0, 0], 1), ([0, 1, 0], 2), ([0, 0, 1], 3)))
        for i in range(3)]

    assert seen["assets"]["/Game/World/Models/SM_Tree/StaticMeshes/SM_Tree"].set["body_setup"].set == {
        "collision_trace_flag": "complex"}
    assert seen["lods"] == {"SM_House": ["SM_House_Far1", "SM_House_Far2"]}
    sun = actors["Sun"].turn.turned([1, 0, 0])
    assert sun == pytest.approx([value / unit for value in to_unreal([-0.6, -0.8, 0])], abs=1e-5)
    [(plant, places)] = seen["foliage"]
    assert plant.set["mesh"].name == "SM_Grass_1" and len(places) == 2 and not plant.set["mesh"].solid
    assert {"Sky", "Sky light", "Mist", "Clouds", "Look", "Start"} <= set(actors)

    runpy.run_path(str(SCRIPT))  # opening the project again
    assert seen["levels"] == ["/Game/World/World"] and len(seen["actors"]) == len(actors)


def test_a_model_that_fails_leaves_the_rest_standing(tmp_path, monkeypatch):
    root = tmp_path / "World"
    (root / "Models").mkdir(parents=True)
    for name in ("SM_Check", "SM_House", "SM_Tree", "SM_Grass_1"):
        (root / "Models" / f"{name}.glb").write_bytes(b"glTF")
    (root / "world.json").write_text(json.dumps(WORLD), encoding="utf-8")
    unreal = stand_in(tmp_path, to_unreal=lambda p: [p[0] * 100, p[2] * 100, p[1] * 100], files=FILES,
                      broken=("SM_Tree",))
    monkeypatch.setitem(sys.modules, "unreal", unreal)
    runpy.run_path(str(SCRIPT))
    notes = (root / "what-happened.txt").read_text(encoding="utf-8")
    assert "2 of 3 models imported" in notes and "without SM_Tree" in notes and "Done." in notes
    assert "House 1" in {actor.label for actor in unreal.seen["actors"]}
