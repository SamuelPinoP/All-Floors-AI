"""Places to look from that a world keeps under a name."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.clearing import VIEWS
from app.services.scene_edits import MAX_VIEWS, SceneEditBatch


def view(name: str, x: float = 0) -> dict:
    return {"name": name, "position": [x, 2, 10], "target": [0, 1, 0]}


def keep(client, path: str, *views: dict):
    return client.post(f"{path}/edits", json={"commands": [{"type": "set_views", "views": list(views)}]})


def names(project: dict) -> list[str]:
    return [one["name"] for one in project["preview"].get("views", [])]


def test_views_are_kept_changed_and_undone(client):
    project = client.post("/api/samples/clearing").json()
    path = f"/api/projects/{project['id']}"
    own = project["preview"]["views"]
    assert names(project) == list(VIEWS)

    added = keep(client, path, *own, view("From the hill"))
    assert added.status_code == 200, added.text
    assert names(added.json()["project"]) == [*VIEWS, "From the hill"]
    none = keep(client, path).json()["project"]
    assert "views" not in none["preview"]

    back = client.post(f"{path}/edits/history/1").json()
    assert names(back) == [*VIEWS, "From the hill"]
    first = client.post(f"{path}/edits/history/0").json()
    assert first["preview"]["views"] == own
    assert first["preview"]["paths"] == project["preview"]["paths"]


def test_a_view_has_a_name_of_its_own_and_looks_at_something():
    def batch(*views: dict) -> SceneEditBatch:
        return SceneEditBatch.model_validate({"commands": [{"type": "set_views", "views": list(views)}]})

    assert batch(view("  The tree ")).commands[0].views[0].name == "The tree"
    for wrong in (
        [view("The tree"), view("the tree", 3)],
        [view("   ")],
        [{"name": "Nowhere", "position": [1, 1, 1], "target": [1, 1, 1]}],
        [{"name": "Too far", "position": [1e6, 1, 1], "target": [0, 1, 1]}],
        [view(f"View {i}") for i in range(MAX_VIEWS + 1)],
    ):
        with pytest.raises(ValidationError):
            batch(*wrong)


def test_the_clearing_is_seen_from_over_its_ground():
    from app.clearing import _ground, build_clearing

    preview = build_clearing()["preview"]
    for one in preview["views"]:
        x, y, z = one["position"]
        assert 0.4 < y - _ground(preview["terrain"], x, z) < 6, one["name"]
