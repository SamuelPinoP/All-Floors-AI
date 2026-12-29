"""Rivers, lakes and waterfalls in the chat: where they run, how large they are, and changing one that is there."""

import json
import math

import pytest

from app.services import water_chat
from app.services.water_features import WaterFeature

N, SIZE = 97, 384.0


def world(height, **more):
    cell = SIZE / (N - 1)
    heights = [height((i % N) * cell - SIZE / 2, (i // N) * cell - SIZE / 2) for i in range(N * N)]
    return {"terrain": {"heights": heights, "resolution": N, "size_m": SIZE, "water_level_m": 0.0},
            "water": {"visible": False, "kind": "none"}, "objects": [], "rivers": [], **more}


def slope(x, z):
    return 40 - x * 0.12 + math.sin(z / 30) * 3


PLAIN = world(lambda x, z: 5.0)


def test_a_river_runs_downhill_from_one_end_to_the_other():
    edit, reply = water_chat.make("Add a river", world(slope), (0.0, 0.0))
    feature = WaterFeature.model_validate(edit["feature"])
    heights = [point[1] for point in feature.points]
    assert feature.kind == "river" and (feature.width, feature.depth) == (8, 1.2)
    assert all(after <= before + 0.1 for before, after in zip(heights, heights[1:], strict=False))
    assert heights[0] - heights[-1] > 10 and "8 m wide and 1.2 m deep" in reply
    assert len(feature.points) <= 32


@pytest.mark.parametrize(("message", "kind", "width", "depth"), [
    ("create a river 20 m wide and 3 m deep", "river", 20, 3),
    ("Please add a small stream", "river", 2, 0.5),
    ("dig a canal 2 m deep and 5 m wide", "river", 5, 2),
    ("add a lake 60 meters wide", "surface", 60, 3),
    ("make me a deep pond", "surface", 12, 2.64),
    ("I want a big river with clear water in the world", "river", 15.2, 1.68),
])
def test_sizes_are_taken_as_they_were_said(message, kind, width, depth):
    edit, _ = water_chat.make(message, PLAIN, (10.0, 5.0))
    feature = WaterFeature.model_validate(edit["feature"])
    assert (feature.kind, feature.width, feature.depth) == (kind, width, depth)


@pytest.mark.parametrize("message", [
    "Create a village with a river", "add a river of lava", "add a bridge over the river", "add a swimming pool",
    "add a boat on the lake", "how deep is the river?", "add a river of ice with dragons", "add a pool table",
])
def test_other_sentences_are_left_to_others(message):
    assert water_chat.make(message, PLAIN, None) is None
    assert water_chat.change(message, PLAIN) is None


def test_water_goes_round_houses():
    house = {"kind": "building", "position": [40, 0, 0], "size": [14, 8, 12]}
    made = world(lambda x, z: 40 - x * 0.12, objects=[house])
    line = water_chat.make("add a river", made, (0.0, 0.0))[0]["feature"]["points"]
    for a, b in zip(line, line[1:], strict=False):
        for t in (0, 0.25, 0.5, 0.75):
            x, z = a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t
            assert math.hypot(x - 40, z) > 7 + 4, "the river runs through the house"
    plain = world(lambda x, z: 5.0, objects=[house])
    x, _, z = water_chat.make("add a pond", plain, (40.0, 0.0))[0]["feature"]["points"][0]
    assert math.hypot(x - 40, z) > 7 + 6


def test_a_waterfall_needs_a_cliff():
    cliff = world(lambda x, z: 22.0 if x < 30 else 8.0)
    feature = water_chat.make("add a waterfall", cliff, (0.0, 0.0))[0]["feature"]
    top, foot = feature["points"]
    assert top[1] > 21 and foot[1] < 9 and top[0] < foot[0]
    edit, reply = water_chat.make("add a waterfall", PLAIN, (0.0, 0.0))
    assert edit is None and "no cliff" in reply


def test_what_was_drawn_last_is_changed():
    river = {**water_chat.make("add a river", PLAIN, (0.0, 0.0))[0]["feature"], "id": "w1"}
    lake = {**water_chat.make("add a lake", PLAIN, (90.0, 0.0))[0]["feature"], "id": "w2"}
    there = {**PLAIN, "water_features": [river, lake]}

    def change(message):
        edit, reply = water_chat.change(message, there)
        return edit.get("feature") and WaterFeature.model_validate(edit["feature"]).model_dump(), reply

    feature, reply = change("make the river wider and 3 m deep")
    assert (feature["id"], feature["width"], feature["depth"]) == ("w1", 12, 3)
    assert reply == "The river is 12 m wide and 3 m deep now."
    assert change("make the river twice as wide")[0]["width"] == 16
    assert change("make the river narrower")[0]["width"] < 6
    assert change("make this river 2 m deeper")[0]["depth"] == 3.2
    wider = change("make the lake 80 m wide")[0]
    assert wider["id"] == "w2" and wider["points"][1][0] - wider["points"][0][0] == pytest.approx(
        2 * (lake["points"][1][0] - lake["points"][0][0]), abs=0.05)
    assert change("make the river green")[0]["color"] == "#2f6b4a"
    assert water_chat.change("remove the lake", there)[0] == {"type": "remove_water", "feature_id": "w2"}
    assert water_chat.change("make the river taste like wine", there) is None


def test_the_widest_of_the_worlds_own_rivers_can_be_changed():
    line = [[i * 4 - 100, 5 - i * 0.02, 0] for i in range(50)]
    rivers = [{"id": "a", "label": "Brook", "points": line, "width_m": 4},
              {"id": "b", "label": "River", "points": line, "width_m": 14}]
    feature = WaterFeature.model_validate(
        water_chat.change("make the river deeper", {**PLAIN, "rivers": rivers})[0]["feature"])
    assert (feature.id, feature.width, feature.depth) == ("b", 14, 1.5)
    # The studio knows it by its points, which are the river's own.
    assert all(list(point) in line for point in feature.points)


def test_it_is_said_done_and_undone_in_a_world(client):
    project = client.get("/api/projects").json()["projects"][0]["id"]

    def say(message):
        body = {"message": message, "looking_at": [0, 0]}
        response = client.post(f"/api/projects/{project}/chat/stream", json=body)
        return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]

    made = say("Add a river 6 m wide")
    [feature] = made["project"]["preview"]["water_features"]
    assert feature["width"] == 6 and made["reply"].startswith("Added a river, 6 m wide")
    [feature] = say("make the river deeper")["project"]["preview"]["water_features"]
    assert feature["depth"] == 1.8
    assert say("remove the river")["project"]["preview"]["water_features"] == []
