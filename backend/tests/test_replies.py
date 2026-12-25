"""What the studio answers after a change: one plain sentence, with links to what it names."""

import math

import pytest
from app.services.foliage import ground
from app.services.replies import describe, nothing_changed


def _thing(id_, label, kind="building", size=(10, 12, 8)):
    return {"id": id_, "label": label, "kind": kind, "size": list(size)}


TOWER, HUT = _thing("a", "Tower 1"), _thing("b", "Old hut")
LAMPS = [_thing(f"l{n}", f"Streetlight {n}", "prop") for n in range(1, 4)]


@pytest.mark.parametrize(("changes", "reply"), [
    ([{"type": "add_object", "object_id": "a"}], "Added Tower 1."),
    ([{"type": "add_object", "object_id": "b"}], "Added an old hut."),
    ([{"type": "add_object", "object_id": lamp["id"]} for lamp in LAMPS], "Added 3 streetlights."),
    ([{"type": "move_object", "object_id": "b"}], "Moved Old hut."),
    ([{"type": "update_object", "object_id": "a", "values": {"height": 12}}], "Made Tower 1 12 m tall."),
    ([{"type": "update_object", "object_id": "a", "values": {"color": "#ffffff"}}], "Changed the color of Tower 1."),
    ([{"type": "update_object", "object_id": "a", "values": {"color": "#fff"}},
      {"type": "delete_objects", "object_ids": ["gone"]}], "Changed the color of Tower 1 and removed Old well."),
    ([{"type": "set_lighting", "values": {"time_of_day": "dusk", "weather": "rain"}}],
     "It's dusk now. It's raining now."),
    ([{"type": "set_terrain", "values": {"relief_m": 90}}], "Reshaped the land."),
])
def test_an_answer_is_one_plain_sentence(changes, reply):
    after = [TOWER, HUT, *LAMPS]
    text, links = describe(changes, [*after, _thing("gone", "Old well")], after)
    assert text == reply
    assert all(link["text"] in text for link in links)


def test_the_words_link_to_everything_they_stand_for():
    changes = [{"type": "add_object", "object_id": lamp["id"]} for lamp in LAMPS]
    assert describe(changes, [], LAMPS)[1] == [{"text": "3 streetlights", "object_ids": ["l1", "l2", "l3"]}]


def test_what_is_gone_has_no_link():
    text, links = describe([{"type": "delete_objects", "object_ids": ["a"]}], [TOWER], [])
    assert (text, links) == ("Removed Tower 1.", [])


def test_no_change_says_what_to_try():
    assert describe([], [TOWER], [TOWER]) == ("", [])
    assert "While the local AI is off" in nothing_changed({"attempts": 0})
    assert "one thing at a time" in nothing_changed({"attempts": 2})


def test_the_examples_it_suggests_work_without_the_ai(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    for message, reply in (
        ("Add three streetlights.", "Added 3 streetlights."),
        ("Set lighting to dusk", "It's dusk now."),
        ("add a bench", "Added a bench."),
        ("Add 2 cars", "Added 2 cars."),
    ):
        result = client.post(f"/api/projects/{project_id}/chat/edits", json={"message": message}).json()
        assert result["reply"] == reply
        turn = result["project"]["chat_messages"][-1]
        assert turn["links"] == result["links"]
        assert turn["edited_at"] == result["project"]["edit_history"]["entries"][-1]["at"]
        assert turn["engine"]["ai"] is False


def test_what_it_adds_without_the_ai_stands_on_open_dry_ground(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    preview = client.get(f"/api/projects/{project_id}").json()["preview"]
    for message in ("Add a modern building 10 feet tall with white walls", "Add four benches"):
        result = client.post(f"/api/projects/{project_id}/chat/edits", json={"message": message}).json()
        ids = result["links"][0]["object_ids"]
        for obj in (item for item in result["project"]["preview"]["objects"] if item["id"] in ids):
            x, y, z = obj["position"]
            assert y == pytest.approx(ground(preview["terrain"], x, z)[0], abs=0.02)
            assert y > preview["terrain"]["water_level_m"]
            for other in preview["objects"]:
                away = math.hypot(x - other["position"][0], z - other["position"][2])
                assert away > min(other["size"][0], other["size"][2]) / 2, (message, other["label"])
