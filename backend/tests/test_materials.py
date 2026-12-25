import base64
import struct
import zlib

import pytest
from pydantic import ValidationError

from app.services.materials import MaterialSettings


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
