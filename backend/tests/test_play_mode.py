import asyncio
import io
import json
import struct
import zipfile

import pytest

from app.engines.play_export import export_glb, export_godot
from app.services.play_quest import create_quest


def world():
    return {"name": "Test valley", "preview": {
        "terrain": {"resolution": 3, "size_m": 20, "heights": [0, 0, 0, 0, 1, 0, 0, 0, 0]},
        "water": {"visible": True, "level_m": 0.1}, "roads": [], "rivers": [],
        "objects": [{"id": "crate-1", "label": "Supply crate", "kind": "prop", "position": [2, 0, 2],
                     "rotation_y": 0.5, "size": [1, 1, 1], "asset": {"archetype": "crate", "params": {},
                     "materials": {"body": "#907050", "trim": "#705030", "glass": "#8899aa", "glow": "#ffffff"}}}],
    }}


def test_glb_contains_scene_geometry_and_transforms():
    data = export_glb(world())
    magic, version, length = struct.unpack_from("<4sII", data)
    assert (magic, version, length) == (b"glTF", 2, len(data))
    size, kind = struct.unpack_from("<I4s", data, 12)
    assert kind == b"JSON"
    doc = json.loads(data[20:20 + size])
    assert {node["name"] for node in doc["nodes"]} == {"Terrain", "Supply crate", "Water"}
    crate = next(node for node in doc["nodes"] if node["name"] == "Supply crate")
    assert crate["translation"] == [2, 0, 2] and len(crate["rotation"]) == 4
    assert all(accessor["count"] > 0 for accessor in doc["accessors"])


def test_godot_project_includes_world_and_controller():
    with zipfile.ZipFile(io.BytesIO(export_godot(world()))) as archive:
        assert {"world.glb", "project.godot", "main.tscn", "world.gd", "player.gd"} <= set(archive.namelist())
        assert b"world.glb" in archive.read("main.tscn")
        assert b"move_and_slide" in archive.read("player.gd")


def test_incomplete_world_cannot_be_exported():
    with pytest.raises(ValueError, match="complete terrain"):
        export_glb({"preview": {}})


def test_quest_uses_local_model_and_labels_fallback():
    class Model:
        async def ensure_ready(self):
            pass

        async def complete(self, *args, **kwargs):
            return {"text": '{"title":"Supply run","description":"Visit the crate."}'}

    obj = {"id": "crate-1", "label": "Supply crate", "kind": "prop"}
    generated = asyncio.run(create_quest(obj, Model(), True))
    assert generated["source"] == "local AI" and generated["targetId"] == obj["id"]
    fallback = asyncio.run(create_quest(obj, Model(), False))
    assert fallback["source"] == "fallback" and not fallback["completed"]
