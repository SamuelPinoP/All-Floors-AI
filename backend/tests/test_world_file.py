"""World files (#197): save, open again and compare, for every kind of world there has been."""

import io
import json
import struct
import zipfile
from pathlib import Path

import pytest

from app.world_file import VERSION, WorldFileError, read_world, write_world

SAMPLES = sorted((Path(__file__).resolve().parents[2] / "portfolio" / "sample_projects").glob("*.json"))
KEPT = ("name", "prompt", "blueprint", "plan", "preview", "validation", "engine", "history")
PIXEL = ("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


def unpacked(raw: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def packed(files: dict[str, bytes]) -> bytes:
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return raw.getvalue()


def changed(raw: bytes, change) -> bytes:
    """The same file with another world.json."""
    files = unpacked(raw)
    world = json.loads(files["world.json"])
    change(world)
    return packed(files | {"world.json": json.dumps(world).encode()})


@pytest.fixture()
def small() -> dict:
    """A 3 by 3 world that uses everything a world file can hold."""
    material = {"base_color": "#aa5533", "roughness": 0.7, "metalness": 0.0, "opacity": 1.0, "uv_scale": [2, 2],
                "uv_offset": [0, 0], "uv_rotation": 0, "maps": {"base_color": f"data:image/png;base64,{PIXEL}"}}
    mesh = {"vertices": [[0, 0, 0], [0.5, 0, 0], [0.25, 1, 0.125]], "faces": [[0, 1, 2]]}
    place = {"position": [1.5, 0, -2], "size": [2, 3, 2], "rotation_y": 0.5, "category": "Props",
             "color": "#aab3c2", "accent": "#78879b", "emissive": 0.1}
    return {"name": "Tiny · world", "prompt": "", "preview": {
        "version": 3, "theme": "natural", "terrain_material": material,
        "terrain": {"size_m": 20.0, "resolution": 3, "heights": [0.0, 1.25, 2.5, 0.0, 1.0, 2.0, -0.75, 0.5, 1.0],
                    "water_level_m": 0.0, "relief_m": 4, "preset": "hills", "seed": 5,
                    "masks": {"grass": "AAECAwQFBgcI"}},
        "water": {"visible": False, "level_m": 0, "kind": "none", "coverage": 0}, "rivers": [], "roads": [],
        "objects": [
            place | {"id": "a", "label": "Idol", "kind": "prop", "material": material, "asset": {
                "archetype": "imported_mesh", "params": {}, "materials": {"body": "#aab3c2"}, "custom_mesh": mesh}},
            place | {"id": "b", "label": "Idol copy", "kind": "prop", "material": material, "asset": {
                "archetype": "imported_mesh", "params": {}, "materials": {"body": "#aab3c2"}, "custom_mesh": mesh}},
            place | {"id": "c", "label": "Ana", "kind": "person", "gadget": {"action": "wave"}, "mood": "calm"},
        ],
        "later": {"an idea": "nobody has had yet"}}}


@pytest.mark.parametrize("sample", SAMPLES, ids=lambda path: path.stem)
def test_worlds_of_every_version_come_back_the_same(sample: Path):
    project = json.loads(sample.read_text(encoding="utf-8"))
    raw = write_world(project)
    assert len(raw) < sample.stat().st_size / 4
    again, _ = read_world(raw)
    assert {key: again[key] for key in KEPT} == {key: project[key] for key in KEPT}


def test_a_project_file_of_the_version_before_opens(client):
    sample = next(path for path in SAMPLES if path.stem == "m3-neon-vertigo")
    opened = client.post("/api/worlds", content=sample.read_bytes())
    assert opened.status_code == 201, opened.text
    before = json.loads(sample.read_text(encoding="utf-8"))
    assert opened.json()["preview"] == before["preview"] and opened.json()["id"] != before["id"]


def test_everything_in_a_world_survives(small):
    raw = write_world(small, b"\xff\xd8\xff picture")
    files = unpacked(raw)
    # Two objects share one shape, and three things one surface.
    assert sorted(name.split("/")[0] for name in files) == [
        "land", "land", "picture.jpg", "shapes", "studio.json", "surfaces", "world.json"]
    world = json.loads(files["world.json"])
    assert world["objects"][2]["parts"]["gadget"] == {"action": "wave"}
    assert world["land"]["cover"] == {"grass": "land/grass.u8"} and files["land/grass.u8"] == bytes(range(9))
    assert struct.unpack("<9f", files["land/heights.f32"])[1] == 1.25
    assert files[next(iter(world["shapes"].values()))["file"]].startswith(b"v 0.0 0.0 0.0\n")
    again, picture = read_world(raw)
    assert again["preview"]["objects"] == small["preview"]["objects"]
    assert {key: again["preview"][key] for key in small["preview"]} == small["preview"]
    assert again["name"] == "Tiny · world" and picture == b"\xff\xd8\xff picture"


def test_the_studio_saves_opens_and_edits_a_world(client):
    first = client.get("/api/projects").json()["projects"][0]["id"]
    client.post(f"/api/projects/{first}/edits", json={"commands": [
        {"type": "add_object", "kind": "person", "label": "Ana", "position": [0, 0, 0], "size": [0.55, 1.72, 0.4]}]})
    tree = next(item for item in client.get(f"/api/projects/{first}").json()["preview"]["objects"]
                if item["kind"] == "tree")
    client.post(f"/api/projects/{first}/edits", json={"commands": [
        {"type": "delete_objects", "object_ids": [tree["id"]]}]})
    client.put(f"/api/projects/{first}/picture", content=b"\xff\xd8\xff picture")
    before = client.get(f"/api/projects/{first}").json()
    saved = client.get(f"/api/projects/{first}/world")
    assert 'filename="first-light-valley.allfloors"' in saved.headers["content-disposition"]
    after = client.post("/api/worlds", content=saved.content)
    assert after.status_code == 201, after.text
    after = after.json()
    skip = {"id", "created_at", "updated_at"}
    assert {k: v for k, v in after.items() if k not in skip} == {k: v for k, v in before.items() if k not in skip}
    assert client.get(f"/api/projects/{after['id']}/picture").content == b"\xff\xd8\xff picture"
    undone = client.post(f"/api/projects/{after['id']}/edits/history/0").json()
    assert any(item["id"] == tree["id"] for item in undone["preview"]["objects"])


def test_a_world_from_another_program_opens_and_can_be_edited(client, small):
    files = unpacked(write_world(small))
    del files["studio.json"]
    world = json.loads(files["world.json"])
    # The least a program has to write.
    world = {key: world[key] for key in ("format", "version", "name", "land", "surfaces", "shapes", "objects")}
    world["land"] = {key: world["land"][key] for key in ("size_m", "resolution", "heights")}
    opened = client.post("/api/worlds", content=packed(files | {"world.json": json.dumps(world).encode()}))
    assert opened.status_code == 201, opened.text
    project = opened.json()
    path = f"/api/projects/{project['id']}"
    assert project["engine"]["name"] == "Opened from a file"
    heights = project["preview"]["terrain"]["heights"]
    sky = client.post(f"{path}/edits", json={"commands": [{"type": "apply_atmosphere_preset", "name": "Rainy forest"}]})
    assert sky.json()["project"]["preview"]["atmosphere"]["settings"]["rain"] == 0.8
    moved = client.post(f"{path}/edits", json={"commands": [
        {"type": "move_object", "object_id": "a", "position": [3, 0, 3]}]})
    assert moved.status_code == 200, moved.text
    refused = client.post(f"{path}/edits", json={"commands": [{"type": "set_terrain", "relief_m": 40}]})
    assert refused.status_code == 422 and "came from a file" in refused.json()["detail"]
    undone = client.post(f"{path}/edits/history/0").json()
    assert undone["preview"]["objects"][0]["position"] == [1.5, 0, -2] and "atmosphere" not in undone["preview"]
    assert undone["preview"]["terrain"]["heights"] == heights
    rebuilt = client.post(f"{path}/rebuild").json()
    assert rebuilt["preview"]["terrain"]["heights"] == heights and len(rebuilt["preview"]["objects"]) == 3


@pytest.mark.parametrize(("change", "says"), [
    (lambda world: world.update(version=VERSION + 1), "newer All Floors AI"),
    (lambda world: world.update(format="something"), "isn't a world file"),
    (lambda world: world.update(name=""), "name"),
    (lambda world: world["land"].update(resolution=4), "heights don't fit"),
    (lambda world: world["land"].update(size_m=1e9), "land.size_m"),
    (lambda world: world["land"]["heights"].update(file="../../etc/passwd"), "land.heights.file"),
    (lambda world: world["land"]["heights"].update(file="land/other.f32"), "land/other.f32 is missing"),
    (lambda world: world["objects"][1].update(id="a"), "same id"),
    (lambda world: world["objects"][0].update(position=[0, 0, 1e7]), "objects.0.position"),
    (lambda world: world["objects"][0]["parts"]["look"].update(color="red;}"), "objects.0.parts.look.color"),
    (lambda world: world["objects"][2]["parts"].update(person={"body": "giant"}), "objects.2.parts.person"),
    (lambda world: world["objects"][0]["parts"]["shape"].update(params={"floors": 1e6}), "too large to build"),
    (lambda world: world["surfaces"].clear(), "surface of Idol is missing"),
    (lambda world: world["shapes"].clear(), "shape of Idol is missing"),
    (lambda world: next(iter(world["surfaces"].values())).update(roughness=7), "roughness"),
])
def test_a_damaged_file_is_refused_in_plain_words(small, change, says):
    with pytest.raises(WorldFileError, match=says):
        read_world(changed(write_world(small), change))


def test_what_is_not_a_world_file_is_refused(client, small):
    for raw in (b"", b"hello", b"PK\x03\x04 broken", b"{}", b'{"preview": {}, "blueprint": {}}', b"[" * 50_000,
                packed({"readme.txt": b"hi"}), write_world(small)[:-40]):
        answer = client.post("/api/worlds", content=raw)
        assert answer.status_code == 422, raw[:20]
        assert "file" in answer.json()["detail"]


def test_numbers_that_are_not_numbers_are_refused(small):
    files = unpacked(write_world(small))
    with pytest.raises(WorldFileError, match="aren't numbers"):
        read_world(packed(files | {"land/heights.f32": struct.pack("<9f", *[float("nan")] * 9)}))
    with pytest.raises(WorldFileError, match="world.json can't be read"):
        read_world(packed(files | {"world.json": files["world.json"].replace(b"20.0", b"Infinity")}))


def test_a_file_that_unpacks_to_too_much_is_refused(small, monkeypatch):
    raw = write_world(small)
    monkeypatch.setattr("app.world_file.MAX_UNPACKED_BYTES", 1000)
    with pytest.raises(WorldFileError, match="too large"):
        read_world(raw)
