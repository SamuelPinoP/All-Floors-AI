"""The clearing that ships with the studio: small, laid out by hand, and labelled so."""

from __future__ import annotations

from app.clearing import build_clearing


def test_the_clearing_is_a_small_place_made_by_hand():
    world = build_clearing()
    objects = world["preview"]["objects"]
    assert world["engine"]["ai"] is False and world["engine"]["provider"] == "bundled"
    assert {"Old tree", "Cottage", "Bench"} <= {item["label"] for item in objects}
    # The finished part is about 30 by 30 metres; softer land and trees stand around it.
    near = [item for item in objects if abs(item["position"][0]) < 15 and abs(item["position"][2]) < 15]
    assert {"Old tree", "Cottage", "Bench"} <= {item["label"] for item in near}
    assert [path["kind"] for path in world["preview"]["paths"]] == ["path"]


def test_everybody_opens_the_very_same_place():
    first, second = (build_clearing()["preview"]["objects"] for _ in range(2))
    assert first == second
    assert len({item["id"] for item in first}) == len(first)


def test_the_path_lies_on_the_ground_and_leads_to_the_cottage():
    preview = build_clearing()["preview"]
    path = preview["paths"][0]["points"]
    low, high = min(preview["terrain"]["heights"]), max(preview["terrain"]["heights"])
    assert all(low - 0.01 <= y <= high + 0.01 for _, y, _ in path)
    x, _, z = next(item["position"] for item in preview["objects"] if item["label"] == "Cottage")
    assert ((path[-1][0] - x) ** 2 + (path[-1][2] - z) ** 2) ** 0.5 < 6


def test_opening_the_clearing_gives_a_world_of_your_own(client):
    first, second = client.post("/api/samples/clearing"), client.post("/api/samples/clearing")
    assert first.status_code == 201
    assert first.json()["name"] == "The Clearing"
    # Each opening is a copy, so nobody's changes are lost.
    assert first.json()["id"] != second.json()["id"]
    assert client.get(f"/api/projects/{first.json()['id']}").json()["preview"]["objects"]


def _opened(client) -> tuple[dict, str]:
    world = client.post("/api/samples/clearing").json()
    return world, f"/api/projects/{world['id']}"


def _labels(world: dict) -> list[str]:
    return [item["label"] for item in world["preview"]["objects"]]


RAIN = {"type": "apply_atmosphere_preset", "name": "Rainy forest"}


def test_taking_a_change_of_the_sky_back_leaves_the_clearing_standing(client):
    first, path = _opened(client)
    assert client.post(f"{path}/edits", json={"commands": [RAIN]}).status_code == 200
    back = client.post(f"{path}/edits/history/0").json()
    assert back["preview"]["objects"] == first["preview"]["objects"]
    assert back["preview"]["paths"] == first["preview"]["paths"]
    again = client.post(f"{path}/edits/history/1").json()
    assert _labels(again) == _labels(first) and again["preview"]["atmosphere"]


def test_it_keeps_its_new_hour_when_a_later_change_is_taken_back(client):
    first, path = _opened(client)
    night = client.post(f"{path}/edits", json={"commands": [{"type": "set_lighting", "time_of_day": "night"}]})
    client.post(f"{path}/edits", json={"commands": [RAIN]})
    back = client.post(f"{path}/edits/history/1").json()
    assert back["preview"]["lighting"] == night.json()["project"]["preview"]["lighting"]
    assert back["preview"]["lighting"] != first["preview"]["lighting"]
    assert _labels(back) == _labels(first)


def test_a_copy_from_before_the_studio_kept_its_beginning_can_go_back_too(client):
    first, path = _opened(client)
    store = client.app.state.store
    with store._connect() as con:
        con.execute("UPDATE projects SET base=NULL WHERE id=?", (first["id"],))
    client.post(f"{path}/edits", json={"commands": [RAIN]})
    assert _labels(client.post(f"{path}/edits/history/0").json()) == _labels(first)
    assert _labels(client.post(f"{path}/rebuild").json()) == _labels(first)


def test_land_laid_out_by_hand_is_not_made_again(client):
    first, path = _opened(client)
    answer = client.post(f"{path}/edits", json={"commands": [{"type": "set_terrain", "relief_m": 40}]})
    assert answer.status_code == 422
    assert "laid out by hand" in answer.json()["detail"]
    assert _labels(client.get(path).json()) == _labels(first)
