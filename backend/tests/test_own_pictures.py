"""Pictures of surfaces that come back from a paint program: kept as files, and never lost on the way (#450)."""

import base64
import json
import struct
import zlib

import pytest

from app.engines.game_export import GameOptions, game_file
from app.services import own_pictures
from app.services.materials import MaterialSettings


def png(side=2, colour=(200, 90, 40), pad=0):
    def part(kind, content):
        return struct.pack(">I", len(content)) + kind + content + struct.pack(">I", zlib.crc32(kind + content))
    rows = b"".join(b"\0" + bytes(colour) * side for _ in range(side))
    return (b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", side, side, 8, 2, 0, 0, 0))
            + (part(b"tEXt", b"x\0" + b"y" * pad) if pad else b"") + part(b"IDAT", zlib.compress(rows))
            + part(b"IEND", b""))


def jpg(wide=64, high=32):
    return (b"\xff\xd8\xff\xe0\x00\x04ab" + b"\xff\xc0\x00\x0b\x08" + struct.pack(">HH", high, wide)
            + b"\x01\x01\x11\x00" + b"\xff\xd9" + b"\0" * 8)


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def worn(client, world, name):
    """A thing of the world wears the picture."""
    thing = next(obj for obj in client.get(f"/api/projects/{world}").json()["preview"]["objects"]
                 if obj["kind"] == "building")
    settings = {"base_color": "#ffffff", "roughness": 0.9, "maps": {"base_color": name}}
    answer = client.post(f"/api/projects/{world}/edits", json={"commands": [
        {"type": "update_object", "object_id": thing["id"], "material": settings}]})
    assert answer.status_code == 200, answer.text
    return thing["id"]


def test_a_picture_is_kept_once_and_comes_back_as_it_was(client):
    first = client.post("/api/pictures", content=png())
    assert first.status_code == 201 and own_pictures.NAME.match(first.json()["file"])
    assert client.post("/api/pictures", content=png()).json() == first.json()
    back = client.get(f"/api/pictures/{first.json()['file']}")
    assert back.content == png() and back.headers["content-type"] == "image/png"
    assert client.post("/api/pictures", content=jpg()).json()["file"].endswith(".jpg")


@pytest.mark.parametrize(("raw", "says"), [
    (b"GIF89a" + b"\0" * 40, "PNG or JPG"), (png()[:20], "damaged"), (png(4097), "4096 pixels"),
    (jpg(5000, 20), "4096 pixels"), (jpg(0, 20), "damaged"),
])
def test_what_is_no_picture_says_what_to_choose(client, raw, says):
    answer = client.post("/api/pictures", content=raw)
    assert answer.status_code == 415 and says in answer.json()["detail"]


def test_only_names_of_pictures_lead_to_a_file(client):
    for name in ("p" + "0" * 24 + ".png", "..%2Fprompt2world.db", "x.png"):
        assert client.get(f"/api/pictures/{name}").status_code == 404


def test_a_surface_names_a_large_picture_or_holds_a_small_one():
    name = own_pictures.name_of(png())
    assert MaterialSettings(maps={"base_color": name}).maps["base_color"] == name
    with pytest.raises(ValueError, match="PNG"):
        MaterialSettings(maps={"base_color": "picture.png"})


def test_a_world_file_brings_its_pictures_along(client, world):
    name = client.post("/api/pictures", content=png(64, pad=50)).json()["file"]
    thing = worn(client, world, name)
    saved = client.get(f"/api/projects/{world}/world").content
    (client.app.state.settings.pictures_dir / name).unlink()
    opened = client.post("/api/worlds", content=saved)
    assert opened.status_code == 201, opened.text
    project = opened.json().get("project") or opened.json()
    obj = next(obj for obj in project["preview"]["objects"] if obj["id"] == thing)
    assert obj["material"]["maps"] == {"base_color": name}
    assert client.get(f"/api/pictures/{name}").content == png(64, pad=50)


def test_a_game_has_the_pictures_inside_it(client, world):
    folder = client.app.state.settings.pictures_dir
    name = own_pictures.keep(folder, png())
    thing = worn(client, world, name)
    project = client.get(f"/api/projects/{world}").json()
    made = game_file(project, GameOptions(title="A game", own_pictures=folder))
    obj = next(obj for obj in made["preview"]["objects"] if obj["id"] == thing)
    assert obj["material"]["maps"]["base_color"] == "data:image/png;base64," + base64.b64encode(png()).decode()
    # The project itself still only names it, and a picture that got lost doesn't stop a game.
    assert name in json.dumps(project["preview"]["objects"])
    (folder / name).unlink()
    made = game_file(project, GameOptions(title="A game", own_pictures=folder))
    assert next(obj for obj in made["preview"]["objects"] if obj["id"] == thing)["material"]["maps"] == {}


def test_a_surface_goes_out_as_pictures_and_what_changed_comes_back(client, world):
    files = [{"name": f"T_Red_brick_{kind}.png"} for kind in ("BaseColor", "Normal", "Roughness")]
    out = client.post("/api/further", json={"project": world, "of": "surface", "thing": "b1", "part": "walls",
                                            "label": "Red brick", "program": "Krita", "files": files})
    assert out.status_code == 201, out.text
    place = out.json()["id"]
    for i, item in enumerate(files):
        assert client.put(f"/api/further/{place}/{item['name']}", content=png(4, (i, i, i))).status_code == 204
    assert client.put(f"/api/further/{place}/{files[0]['name']}", content=b"RIFF0000WAVE").status_code in (400, 422)
    folder = client.app.state.settings.further_dir / place
    assert "green points up" in (folder / "Read me.txt").read_text(encoding="utf-8")
    (folder / files[0]["name"]).write_bytes(png(8))
    (folder / "T_Red_brick_Normal.jpg").write_bytes(jpg())
    (folder / "Red brick.kra").write_bytes(b"PK\3\4 a project")
    now = client.get(f"/api/further/{place}").json()
    assert {item["name"]: item["state"] for item in now["found"]} == {
        "T_Red_brick_BaseColor.png": "changed", "T_Red_brick_Normal.png": "same", "T_Red_brick_Normal.jpg": "new",
        "T_Red_brick_Roughness.png": "same"}
    assert now["others"] == ["Red brick.kra"] and now["part"] == "walls"
    assert client.get(f"/api/further/{place}/T_Red_brick_BaseColor.png").content == png(8)
