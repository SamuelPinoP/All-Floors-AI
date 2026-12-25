import asyncio
import io
import zipfile

import pytest

from app.engines.play_export import export_godot
from app.services.play_quest import create_quest


def world():
    return {"name": "Test valley", "preview": {
        "terrain": {"resolution": 3, "size_m": 20, "heights": [0, 0, 0, 0, 1, 0, 0, 0, 0]},
        "water": {"visible": True, "level_m": 0.1}, "roads": [], "rivers": [],
        "objects": [{"id": "crate-1", "label": "Supply crate", "kind": "prop", "position": [2, 0, 2],
                     "rotation_y": 0.5, "size": [1, 1, 1], "asset": {"archetype": "crate", "params": {},
                     "materials": {"body": "#907050", "trim": "#705030", "glass": "#8899aa", "glow": "#ffffff"}}}],
    }}


GLB = b"glTF" + bytes(16)


def unpacked(content):
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def test_godot_project_holds_the_studios_world_a_sky_and_a_player():
    project = world()
    project["preview"]["lighting"] = {"sky_top": "#112233", "sky_horizon": '"); evil(',
                                      "time_of_day": "night"}
    files = unpacked(export_godot(project, GLB))
    assert set(files) == {"world.glb", "look.gd", "project.godot", "main.tscn", "world.gd", "player.gd", "README.txt"}
    assert files["world.glb"] == GLB
    assert b"world.glb" in files["main.tscn"] and b"move_and_slide" in files["player.gd"]
    look = files["look.gd"].decode()
    assert 'SKY_TOP := Color("#112233")' in look and "evil" not in look
    assert "SUN_ENERGY := 0.25" in look


def test_player_starts_on_dry_land():
    project = world()
    project["preview"]["terrain"] = {"resolution": 5, "size_m": 40, "heights": [5.0] * 25}
    project["preview"]["water"] = {"visible": True, "kind": "lake", "level_m": 0,
                                   "bodies": [{"center": [0, 0], "radius_m": 12, "level_m": 6}]}
    scene = unpacked(export_godot(project, GLB))["main.tscn"].decode()
    spot = scene.splitlines()[-1].removeprefix("position = Vector3(").rstrip(")")
    x, y, z = map(float, spot.split(","))
    assert y == 8 and (x * x + z * z) ** 0.5 >= 12


def test_only_a_binary_gltf_file_becomes_a_godot_project(client):
    project = client.get("/api/projects").json()["projects"][0]
    root = f"/api/projects/{project['id']}/export/godot"
    made = client.post(root, content=GLB, headers={"Content-Type": "model/gltf-binary"})
    assert made.status_code == 200 and made.headers["content-type"] == "application/zip"
    assert unpacked(made.content)["world.glb"] == GLB
    assert client.post(root, content=b"PK").status_code == 400
    assert client.post("/api/projects/missing/export/godot", content=GLB).status_code == 404
    with pytest.raises(ValueError, match="complete terrain"):
        export_godot({"preview": {}}, GLB)


def test_a_world_past_the_size_limit_is_turned_away(client, monkeypatch):
    monkeypatch.setattr("app.api.MAX_WORLD_BYTES", 10)
    project = client.get("/api/projects").json()["projects"][0]
    assert client.post(f"/api/projects/{project['id']}/export/godot", content=GLB).status_code == 413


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


def test_a_godot_game_starts_beside_a_lake_that_came_with_a_floor():
    """Its circle reaches far over the master's land, and its water doesn't."""
    project = world()
    project["preview"] |= {"objects": [], "terrain": {"resolution": 3, "size_m": 400, "heights": [5.0] * 9}}
    lake = {"kind": "lake", "center": [0, 0], "radius_m": 300, "level_m": 9}
    dry = export_start(project | {"preview": project["preview"] | {"water": {"visible": False}}})
    for area, moved in (([-200, -200, 200, 200], False), ([100, 100, 200, 200], False), ([-3, -3, 3, 3], True)):
        project["preview"]["water"] = {"visible": True, "kind": "lake", "level_m": 9, "bodies": [lake | {"area": area}]}
        x, _, z = export_start(project)
        assert ((x, z) != (dry[0], dry[2])) == moved
        assert area[2] == 200 or not (area[0] <= x <= area[2] and area[1] <= z <= area[3])


def export_start(project):
    scene = unpacked(export_godot(project, GLB))["main.tscn"].decode()
    return [float(value) for value in scene.rsplit("Vector3(", 1)[1].split(")")[0].split(",")]
