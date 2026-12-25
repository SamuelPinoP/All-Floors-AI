"""Models that people bring: what is let in, where it is kept, and that worlds and games take it along."""

from __future__ import annotations

import base64
import io
import json
import re
import struct
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.services.own_models import inspect, keep, models_in
from app.world_file import WorldFileError, read_world, take_models, write_world


def glb(more: dict | None = None, node: dict | None = None, image: dict | None = None) -> bytes:
    """A triangle, one metre wide and two high."""
    points = struct.pack("<9f", -0.5, 0, 0, 0.5, 0, 0, 0, 2, 0)
    file = {
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "SM_Lamp_LOD0", "mesh": 0} | (node or {})],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3",
                       "min": [-0.5, 0, 0], "max": [0.5, 2, 0]}],
        "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(points)}],
        "buffers": [{"byteLength": len(points)}],
    } | ({"images": [image]} if image else {}) | (more or {})
    text = json.dumps(file).encode()
    text += b" " * (-len(text) % 4)
    body = struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(points), b"BIN\0") + points
    return b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body


def test_a_model_is_measured_where_it_stands() -> None:
    assert inspect(glb()) == ([1.0, 2.0, 0.0], 1)
    # Lying on its side and twice as large.
    turned, _ = inspect(glb(node={"rotation": [0, 0, 0.7071068, 0.7071068], "scale": [2, 2, 2]}))
    assert turned == pytest.approx([4, 2, 0], abs=1e-5)


@pytest.mark.parametrize(("raw", "why"), [
    (b"solid cube", "Choose a GLB file"),
    (glb()[:40], "damaged"),
    (glb(more={"extensionsRequired": ["KHR_draco_mesh_compression"]}), "without compression"),
    (glb(more={"extensionsRequired": ["VENDOR_magic"]}), "VENDOR_magic"),
    (glb(image={"uri": "wood.png"}), "one GLB file"),
    (glb(more={"nodes": [{"name": "UCX_Lamp", "mesh": 0}]}), "no model"),
    (glb(more={"accessors": [{"count": 9_000_000, "min": [0, 0, 0], "max": [1, 1, 1]}]}), "triangles"),
    (glb(more={"meshes": [{"primitives": [{"attributes": {"POSITION": 7}}]}]}), "damaged"),
])
def test_what_the_studio_cannot_draw_is_refused_in_plain_words(raw: bytes, why: str) -> None:
    with pytest.raises(ValueError, match=re.escape(why)):
        inspect(raw)


@pytest.fixture
def with_model(client: TestClient) -> tuple[TestClient, dict, str]:
    """A world in which a brought model stands."""
    project = client.post("/api/projects", json={"name": "Lamps"}).json()
    client.post(f"/api/projects/{project['id']}/blueprint", json={"prompt": "A 200 m meadow with a cottage"})
    answer = client.post(f"/api/projects/{project['id']}/assets/model", params={"name": "Lamp", "license": "Mine"},
                         content=glb())
    assert answer.status_code == 200, answer.text
    entry = answer.json()
    client.post(f"/api/projects/{project['id']}/edits", json={"commands": [
        {"type": "add_asset_instance", "asset_id": entry["id"], "position": [0, 0, 0]}]}).raise_for_status()
    return client, client.get(f"/api/projects/{project['id']}").json(), entry["recipe"]["params"]["model"]


def test_a_model_stands_in_the_world_at_its_own_size(with_model) -> None:
    client, project, model = with_model
    lamp = next(item for item in project["preview"]["objects"] if item["label"] == "Lamp")
    assert lamp["asset"]["archetype"] == "own_model"
    assert lamp["size"] == [1.0, 2.0, 0.01]
    assert client.get(f"/api/models/{model}.glb").content == glb()
    assert client.get("/api/models/m000000000000000000000000.glb").status_code == 404
    assert client.get("/api/models/..%2F..%2Fprompt2world.glb").status_code == 404
    assert client.post(f"/api/projects/{project['id']}/assets/model", params={"name": "Lamp", "license": "Mine"},
                       content=b"not a model").status_code == 422


def test_a_model_can_be_as_tall_as_asked(client: TestClient) -> None:
    project = client.post("/api/projects", json={"name": "Lamps"}).json()
    asked = {"name": "Lamp", "license": "Mine", "height_m": 6}
    entry = client.post(f"/api/projects/{project['id']}/assets/model", params=asked, content=glb()).json()
    assert entry["size"] == [3.0, 6.0, 0.01]


def test_a_world_file_takes_its_models_along(with_model, tmp_path: Path) -> None:
    client, project, model = with_model
    raw = client.get(f"/api/projects/{project['id']}/world").content
    assert zipfile.ZipFile(io.BytesIO(raw)).read(f"models/{model}.glb") == glb()
    opened, _ = read_world(raw)
    assert models_in(opened) == {model}
    take_models(raw, opened, tmp_path)
    assert (tmp_path / f"{model}.glb").read_bytes() == glb()


def test_a_world_file_with_another_model_under_that_name_is_refused(with_model, tmp_path: Path) -> None:
    _, project, model = with_model
    (tmp_path / "bad").mkdir()
    (tmp_path / "bad" / f"{model}.glb").write_bytes(glb(node={"scale": [3, 3, 3]}))
    raw = write_world(project, models=tmp_path / "bad")
    opened, _ = read_world(raw)
    with pytest.raises(WorldFileError, match="isn't the one it says"):
        take_models(raw, opened, tmp_path / "kept")


def test_a_game_takes_its_models_along(with_model, tmp_path: Path) -> None:
    from app.engines.game_export import files_script

    models, own = tmp_path / "models", tmp_path / "own"
    (models / "rocks").mkdir(parents=True)
    (models / "rocks" / "a.glb").write_bytes(b"rock")
    name = keep(own, glb())
    script = files_script("SHELF", models, ["rocks/a.glb", f"own/{name}.glb"], (".glb",), own)
    files = json.loads(script.removeprefix("window.SHELF = ").removesuffix(";\n"))
    assert {key: base64.b64decode(value) for key, value in files.items()} == {
        "rocks/a.glb": b"rock", f"own/{name}.glb": glb()}
