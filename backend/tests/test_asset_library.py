from __future__ import annotations

import math

import pytest

from app.engines.layout import Lanes
from app.services.asset_library import import_obj

TRIANGLE = "v -1 0 -1\nv 1 0 -1\nv 0 2 1\nf 1 2 3\n"


def test_local_obj_import_normalizes_faces_and_rejects_unsupported_materials():
    asset = import_obj("Triangle", "Owned", TRIANGLE)
    assert asset["id"] == import_obj("Another name", "Owned", TRIANGLE)["id"]
    assert asset["size"] == [2, 2, 2]
    assert asset["recipe"]["custom_mesh"]["faces"] == [(0, 1, 2)]
    with pytest.raises(ValueError, match="materials"):
        import_obj("Triangle", "Owned", "mtllib external.mtl\n" + TRIANGLE)
    with pytest.raises(ValueError, match="missing vertex"):
        import_obj("Triangle", "Owned", TRIANGLE + "f 1 2 9")


def test_library_instances_group_and_restore_without_losing_source(client):
    project = client.get("/api/projects").json()["projects"][0]
    root = f"/api/projects/{project['id']}"
    assets = client.get(root + "/assets").json()["assets"]
    assert assets and assets[0]["id"].startswith("gen_")
    response = client.post(root + "/assets/import", json={"name": "Triangle", "license": "Owned", "text": TRIANGLE})
    assert response.status_code == 200
    asset = response.json()
    repeated = client.post(root + "/assets/import", json={
        "name": "Other name", "license": "Other rights", "text": TRIANGLE,
    })
    assert repeated.status_code == 200
    assert repeated.json()["label"] == "Triangle"
    assert repeated.json()["license"] == "Owned"
    assert asset["recipe"]["custom_mesh"]["faces"] == [[0, 1, 2]], "its picture is drawn from this"
    assert client.post(root + "/assets/import", json={
        "name": "Bad", "license": "Owned", "text": "v 0 0 0\nf 1 2 3",
    }).status_code == 422

    def edit(command):
        result = client.post(root + "/edits", json={"commands": [command]})
        assert result.status_code == 200, result.text
        return result.json()

    placed = edit({"type": "add_asset_instance", "asset_id": asset["id"], "position": [0, 0, 0]})
    first = placed["changes"][0]["object_id"]
    copied = edit({"type": "duplicate_object", "object_id": first, "position": [4, 0, 0]})
    second = copied["changes"][0]["object_id"]
    grouped = edit({"type": "group_objects", "object_ids": [first, second], "name": "Triangles"})
    objects = grouped["project"]["preview"]["objects"]
    assert len({obj["group_id"] for obj in objects if obj["id"] in (first, second)}) == 1
    edit({"type": "delete_objects", "object_ids": [first, second]})
    assert any(item["id"] == asset["id"] for item in client.get(root + "/assets").json()["assets"])
    cursor = grouped["project"]["edit_history"]["cursor"]
    restored = client.post(root + f"/edits/history/{cursor}").json()
    assert {first, second} <= {obj["id"] for obj in restored["preview"]["objects"]}
    rebuilt = client.post(root + "/rebuild")
    assert rebuilt.status_code == 200
    assert any(obj.get("group_name") == "Triangles" for obj in rebuilt.json()["preview"]["objects"])


def test_an_object_can_be_copied_into_another_world(client):
    first = client.get("/api/projects").json()["projects"][0]
    second = client.post("/api/projects", json={"name": "Another"}).json()
    built = client.post(f"/api/projects/{second['id']}/blueprint", json={"prompt": "A 200 m meadow with a cottage"})
    assert built.status_code == 200, built.text
    source = client.get(f"/api/projects/{first['id']}").json()["preview"]["objects"][0]
    root = f"/api/projects/{second['id']}"

    def paste(**where):
        return client.post(root + "/edits", json={"commands": [
            {"type": "duplicate_object", "object_id": source["id"], "position": [5, 0, 5], **where}]})

    result = paste(from_project=first["id"])
    assert result.status_code == 200, result.text
    made = next(obj for obj in result.json()["project"]["preview"]["objects"]
                if obj["id"] == result.json()["changes"][0]["object_id"])
    same = {key: value for key, value in source.items() if key not in ("id", "position", "group_id", "group_name")}
    assert {key: made[key] for key in same} == same
    # It is the new world's own from now on.
    rebuilt = client.post(root + "/rebuild").json()["preview"]["objects"]
    assert made["id"] in {obj["id"] for obj in rebuilt}
    gone = paste(from_project="p_gone")
    assert gone.status_code == 422 and "is gone" in gone.json()["detail"]


def test_every_world_can_use_the_starters(client):
    """The Add panel draws its pictures from these recipes, so what lands has to be the same thing."""
    offered = client.get("/api/starters").json()["starters"]
    assert len({item["id"] for item in offered}) == len(offered) > 20
    groups = {"Homes", "Walls", "Bridges", "City", "Trees and plants", "For games", "Creatures", "Cars", "Street",
              "Made of iron"}
    assert groups == {item["group"] for item in offered}
    project = client.get("/api/projects").json()["projects"][0]
    for item in offered:
        placed = client.post(f"/api/projects/{project['id']}/edits", json={"commands": [
            {"type": "add_asset_instance", "asset_id": item["id"], "position": [10, 0, 10]}]})
        assert placed.status_code == 200, placed.text
        new = placed.json()["changes"][0]["object_id"]
        obj = next(obj for obj in placed.json()["project"]["preview"]["objects"] if obj["id"] == new)
        if item["group"] == "Bridges":  # Its ends follow the ground, so its size may differ.
            assert obj["label"] == item["label"] and obj["asset"]["archetype"] == "bridge"
            assert obj["asset"]["params"]["material"] == item["recipe"]["params"]["material"]
            continue
        assert (obj["asset"], obj["size"], obj["label"]) == (item["recipe"], item["size"], item["label"])


def test_a_click_in_the_add_panel_finds_a_place(client):
    """Without a position, a lamp goes to the road and not to the middle of the world."""
    project = client.post("/api/projects", json={"name": "Village"}).json()
    root = f"/api/projects/{project['id']}"
    built = client.post(f"{root}/blueprint", json={"prompt": "A small village with a road and cottages."}).json()
    house = next(obj for obj in built["preview"]["objects"] if obj["kind"] == "building")
    near = [house["position"][0], house["position"][2]]
    placed = client.post(f"{root}/edits", json={"near": near, "commands": [
        {"type": "add_asset_instance", "asset_id": "starter_streetlight", "position": [0, 0, 0]}]})
    assert placed.status_code == 200, placed.text
    result = placed.json()
    added = result["changes"][0]["object_id"]
    lamp = next(obj for obj in result["project"]["preview"]["objects"] if obj["id"] == added)
    x, _, z = lamp["position"]
    assert 0.9 < Lanes(built["preview"]["roads"]).gap(x, z) < 2.5
    assert math.dist((x, z), near) < 160
