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
