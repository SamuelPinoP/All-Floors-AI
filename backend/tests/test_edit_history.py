def sample_id(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def edit(client, project_id, command):
    response = client.post(f"/api/projects/{project_id}/edits", json={"commands": [command]})
    assert response.status_code == 200, response.text
    return response.json()["project"]


def restore(client, project_id, cursor):
    response = client.post(f"/api/projects/{project_id}/edits/history/{cursor}")
    assert response.status_code == 200, response.text
    return response.json()


def test_undo_redo_survives_rebuild_and_new_edit_replaces_redo(client, monkeypatch):
    project_id = sample_id(client)
    initial = client.get(f"/api/projects/{project_id}").json()["preview"]["objects"]
    added = edit(client, project_id, {
        "type": "add_object", "kind": "building", "label": "History house",
        "position": [0, 0, 0], "size": [8, 10, 8],
    })
    object_id = added["edit_history"]["entries"][0]["changes"][0]["object_id"]
    edit(client, project_id, {"type": "update_object", "object_id": object_id, "height": "20 m"})
    rebuilt = client.post(f"/api/projects/{project_id}/rebuild")
    assert rebuilt.status_code == 200
    assert rebuilt.json()["edit_history"]["cursor"] == 2
    def unexpected_terrain_build(*args):
        raise AssertionError("Object history must not rebuild terrain")
    monkeypatch.setattr("app.services.generation.build_preview", unexpected_terrain_build)
    undone = restore(client, project_id, 1)
    house = next(obj for obj in undone["preview"]["objects"] if obj["id"] == object_id)
    assert house["size"][1] == 10
    original = restore(client, project_id, 0)
    assert all(obj["id"] != object_id for obj in original["preview"]["objects"])
    assert original["preview"]["objects"] == initial
    redone = restore(client, project_id, 2)
    house = next(obj for obj in redone["preview"]["objects"] if obj["id"] == object_id)
    assert house["size"][1] == 20
    restore(client, project_id, 1)
    branched = edit(client, project_id, {"type": "update_object", "object_id": object_id, "color": "#ff0000"})
    assert branched["edit_history"]["cursor"] == 2
    assert len(branched["edit_history"]["entries"]) == 2
    assert client.post(f"/api/projects/{project_id}/edits/history/3").status_code == 422


def test_lighting_batch_can_be_undone_and_redone(client):
    project_id = sample_id(client)
    original = client.get(f"/api/projects/{project_id}").json()["blueprint"]["lighting"]["fog"]
    new_fog = 0.7 if original != 0.7 else 0.2
    changed = edit(client, project_id, {"type": "set_lighting", "fog": new_fog})
    assert changed["blueprint"]["lighting"]["fog"] == new_fog
    assert restore(client, project_id, 0)["blueprint"]["lighting"]["fog"] == original
    assert restore(client, project_id, 1)["blueprint"]["lighting"]["fog"] == new_fog


def test_a_whole_forest_is_removed_in_words_and_brought_back(client):
    project_id = sample_id(client)
    original = client.get(f"/api/projects/{project_id}").json()["preview"]["objects"]
    trees = [obj["id"] for obj in original if obj["kind"] == "tree"]
    assert len(trees) > 100
    response = client.post(f"/api/projects/{project_id}/chat/edits", json={"message": "Remove the trees"})
    assert response.status_code == 200, response.text
    cleared = client.get(f"/api/projects/{project_id}").json()
    assert not any(obj["kind"] == "tree" for obj in cleared["preview"]["objects"])
    assert len(cleared["edit_history"]["entries"]) == 1
    assert client.post(f"/api/projects/{project_id}/rebuild").status_code == 200
    assert restore(client, project_id, 0)["preview"]["objects"] == original


def test_delete_batch_restores_object_order_and_redoes(client):
    project_id = sample_id(client)
    original = client.get(f"/api/projects/{project_id}").json()["preview"]["objects"]
    ids = [original[1]["id"], original[4]["id"]]
    deleted = edit(client, project_id, {"type": "delete_objects", "object_ids": ids})
    assert len(deleted["preview"]["objects"]) == len(original) - 2
    assert restore(client, project_id, 0)["preview"]["objects"] == original
    assert restore(client, project_id, 1)["preview"]["objects"] == deleted["preview"]["objects"]
