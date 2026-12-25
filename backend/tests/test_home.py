"""What the home screen needs: pictures, copies, and a delete that can be undone (#168)."""

from __future__ import annotations

from app.store import Store

JPEG = b"\xff\xd8\xff\xe0" + b"picture" * 10
PROMPT = "A 200 m meadow at noon with 3 cottages, 2 benches and 6 trees."


def _world(client, name: str = "Meadow") -> dict:
    project = client.post("/api/projects", json={"name": name}).json()
    return client.post(f"/api/projects/{project['id']}/blueprint", json={"prompt": PROMPT}).json()


def _listed(client) -> dict[str, dict]:
    return {item["id"]: item for item in client.get("/api/projects").json()["projects"]}


def test_a_deleted_world_can_be_brought_back(client):
    world = _world(client)
    assert client.delete(f"/api/projects/{world['id']}").status_code == 200
    assert world["id"] not in _listed(client)
    assert client.get(f"/api/projects/{world['id']}").status_code == 404
    assert client.delete(f"/api/projects/{world['id']}").status_code == 404

    restored = client.post(f"/api/projects/{world['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["preview"] == world["preview"]
    assert world["id"] in _listed(client)


def test_a_deleted_world_is_gone_after_a_restart(tmp_path):
    store = Store(tmp_path / "projects.db")
    store.init()
    kept, deleted = store.create("Kept"), store.create("Deleted")
    store.delete(deleted["id"])
    assert store.count() == 1

    store.init()
    assert store.restore(deleted["id"]) is None
    assert store.get(kept["id"]) is not None


def test_a_copy_has_everything_and_changes_on_its_own(client):
    world = _world(client)
    client.put(f"/api/projects/{world['id']}/picture", content=JPEG)
    copy = client.post(f"/api/projects/{world['id']}/duplicate")
    assert copy.status_code == 201
    copied = copy.json()
    assert copied["id"] != world["id"]
    assert copied["name"].endswith(" copy")
    assert copied["preview"] == world["preview"]
    assert client.get(f"/api/projects/{copied['id']}/picture").content == JPEG

    client.patch(f"/api/projects/{copied['id']}", json={"name": "Renamed"})
    assert client.get(f"/api/projects/{world['id']}").json()["name"] == world["name"]
    assert client.post("/api/projects/p_missing/duplicate").status_code == 404


def test_a_name_the_person_chose_survives_edits_and_undo(client):
    world = _world(client)
    path = f"/api/projects/{world['id']}"
    client.patch(path, json={"name": "Fox hollow"})
    tree = next(item for item in world["preview"]["objects"] if item["kind"] == "tree")
    edited = client.post(f"{path}/edits", json={"commands": [{"type": "delete_objects", "object_ids": [tree["id"]]}]})
    assert edited.json()["project"]["name"] == "Fox hollow"
    assert client.post(f"{path}/edits/history/0").json()["name"] == "Fox hollow"
    assert client.post(f"{path}/rebuild").json()["name"] == "Fox hollow"


def test_a_picture_is_saved_without_moving_the_world_to_the_top(client):
    world = _world(client)
    url = f"/api/projects/{world['id']}/picture"
    assert client.get(url).status_code == 404
    assert _listed(client)[world["id"]]["picture_at"] is None

    saved = client.put(url, content=JPEG)
    assert saved.status_code == 200
    shown = client.get(url)
    assert shown.headers["content-type"] == "image/jpeg"
    assert shown.content == JPEG
    item = _listed(client)[world["id"]]
    assert item["picture_at"] == saved.json()["picture_at"]
    assert item["updated_at"] == world["updated_at"]


def test_only_a_small_jpeg_is_a_picture(client):
    world = client.post("/api/projects", json={"name": "Empty"}).json()
    url = f"/api/projects/{world['id']}/picture"
    assert client.put(url, content=b"<svg onload=alert(1)>").status_code == 415
    assert client.put(url, content=JPEG + b"x" * 500_000).status_code == 413
    assert client.put("/api/projects/p_missing/picture", content=JPEG).status_code == 404


def test_the_list_counts_objects_without_reading_scenes(client):
    world = _world(client)
    empty = client.post("/api/projects", json={"name": "Empty"}).json()
    listed = _listed(client)
    assert listed[world["id"]]["object_count"] == world["preview"]["stats"]["object_count"]
    assert listed[world["id"]]["engine"] == "heuristic"
    assert listed[world["id"]]["has_preview"] is True
    assert listed[empty["id"]] | {"object_count": 0, "engine": None, "has_preview": False} == listed[empty["id"]]
