import base64
import struct
import zlib

import pytest
from pydantic import ValidationError

from app.services.materials import MaterialSettings
from app.world_file import read_world, write_world


def png_url(pixel=(32, 64, 128, 255)):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    image = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
             + chunk(b"IDAT", zlib.compress(b"\0" + bytes(pixel))) + chunk(b"IEND", b""))
    return "data:image/png;base64," + base64.b64encode(image).decode()


def test_only_small_png_pictures_are_accepted():
    assert MaterialSettings(maps={"normal": png_url()}).maps
    with pytest.raises(ValidationError):
        MaterialSettings(maps={"normal": "not a PNG"})


def test_material_edits_survive_history_and_rebuild(client):
    project = client.get("/api/projects").json()["projects"][0]
    root = f"/api/projects/{project['id']}"
    scene = client.get(root).json()
    obj = scene["preview"]["objects"][0]
    material = {"base_color": "#aabbcc", "roughness": 0.3, "metalness": 0.6,
                "maps": {name: png_url() for name in ("base_color", "roughness", "metalness", "normal", "opacity")}}

    def edit(command):
        result = client.post(root + "/edits", json={"commands": [command]})
        assert result.status_code == 200, result.text
        return result.json()["project"]

    edited = edit({"type": "update_object", "object_id": obj["id"], "material": material})
    terrain = edit({"type": "set_terrain_material", "material": material})
    assert terrain["preview"]["terrain_material"]["roughness"] == 0.3
    cursor = edited["edit_history"]["cursor"]
    undone = client.post(root + f"/edits/history/{cursor}").json()
    assert not undone["preview"].get("terrain_material")
    redone = client.post(root + f"/edits/history/{cursor + 1}").json()
    assert redone["preview"]["terrain_material"]["metalness"] == 0.6
    rebuilt = client.post(root + "/rebuild").json()
    assert rebuilt["preview"]["terrain_material"]["base_color"] == "#aabbcc"
    kept = next(item for item in rebuilt["preview"]["objects"] if item["id"] == obj["id"])
    assert kept["material"]["maps"] == material["maps"]


def test_a_building_has_a_roof_of_its_own_to_cover(client):
    project = client.get("/api/projects").json()["projects"][0]
    root = f"/api/projects/{project['id']}"
    objects = client.get(root).json()["preview"]["objects"]
    house = next(item for item in objects if item["kind"] == "building")
    other = next(item for item in objects if item["kind"] not in ("building", "person"))
    roof = {"base_color": "#aa5533", "maps": {"base_color": png_url()}}

    def edit(**change):
        return client.post(root + "/edits", json={"commands": [{"type": "update_object", **change}]})

    def shown(preview):
        return next(item for item in preview["objects"] if item["id"] == house["id"])

    covered = edit(object_id=house["id"], material=roof, material_on="roof")
    assert covered.status_code == 200, covered.text
    found = shown(covered.json()["project"]["preview"])
    assert found["roof_material"]["base_color"] == "#aa5533" and "material" not in found
    # Another floor, a rebuild and a world file keep it.
    taller = edit(object_id=house["id"], floors=3).json()["project"]["preview"]
    assert shown(taller)["roof_material"] == found["roof_material"]
    assert shown(client.post(root + "/rebuild").json()["preview"])["roof_material"] == found["roof_material"]
    saved = write_world(client.get(root).json())
    assert shown(read_world(saved)[0]["preview"])["roof_material"] == found["roof_material"]
    cleared = edit(object_id=house["id"], clear_material=True, material_on="roof")
    assert "roof_material" not in shown(cleared.json()["project"]["preview"])
    refused = edit(object_id=other["id"], material=roof, material_on="roof")
    assert refused.status_code == 422 and "roof" in refused.text
    assert edit(object_id=house["id"], material_on="roof", color="#ffffff").status_code == 422
