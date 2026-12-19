import base64
import io
import json
import struct
import zipfile

import pytest
from pydantic import ValidationError

from app.engines.play_export import export_glb
from app.services.materials import MaterialSettings, _encode_png, _png_rgba, packed_texture, projected_uv


def png_url(pixel=(32, 64, 128, 255)):
    image = _encode_png(1, 1, bytearray(pixel))
    return "data:image/png;base64," + base64.b64encode(image).decode()


def test_pbr_maps_pack_channels_and_project_uv():
    maps = {"roughness": png_url((10, 80, 20, 255)), "metalness": png_url((30, 40, 160, 255))}
    packed = packed_texture(maps, ("roughness", "metalness"))
    assert packed is not None
    assert tuple(_png_rgba(packed)[2]) == (255, 80, 160, 255)
    material = MaterialSettings(uv_scale=(2, 3), uv_offset=(0.1, 0.2), uv_rotation=90).model_dump()
    assert projected_uv((0, 2, 0), (0, 0, 1), (2, 4, 2), material) == pytest.approx((-1.4, 1.2))
    with pytest.raises(ValidationError):
        MaterialSettings(maps={"normal": "not a PNG"})


def test_material_edits_survive_history_rebuild_and_export(client):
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
    archive = client.get(root + f"/objects/{obj['id']}/asset")
    with zipfile.ZipFile(io.BytesIO(archive.content)) as files:
        maps = {"base_color.png", "normal.png", "roughness.png", "metalness.png", "opacity.png"}
        assert maps <= set(files.namelist())
        assert b"vt " in files.read("asset.obj") and b"map_Pr" in files.read("asset.mtl")
    glb = export_glb(rebuilt)
    length = struct.unpack_from("<I", glb, 12)[0]
    document = json.loads(glb[20:20 + length])
    assert document["images"] and any("TEXCOORD_0" in primitive["attributes"]
        for mesh in document["meshes"] for primitive in mesh["primitives"])
    assert any("normalTexture" in entry for entry in document["materials"])
    assert any("metallicRoughnessTexture" in entry.get("pbrMetallicRoughness", {})
               for entry in document["materials"])
