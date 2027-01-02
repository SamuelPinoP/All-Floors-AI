"""Trees and cars from the chat: one stands at once, and others to pick from wait with the message (#458)."""

import json
import math

import pytest

from app.engines.blockout import PROP_DIMS
from app.engines.tree_kinds import KINDS
from app.services.more_designs import OFFER
from app.services.scene_edits import shape_of


def said(client, project_id, message, **more):
    response = client.post(f"/api/projects/{project_id}/chat/stream", json={"message": message, **more})
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def asked(client, world, message):
    """What stands in the world now, and the message with its designs."""
    result = said(client, world, message)
    added = [change["object_id"] for change in result["changes"] if change["type"] == "add_object"]
    turn = result["project"]["chat_messages"][-1]
    return [obj for obj in result["project"]["preview"]["objects"] if obj["id"] in added], turn


def pick(client, world, turn, design):
    response = client.post(f"/api/projects/{world}/designs/{turn['id']}/pick", json={"design": design["id"]})
    assert response.status_code == 200, response.text
    return response.json()["project"]


def more(client, world, turn, **wish):
    response = client.post(f"/api/projects/{world}/designs/{turn['id']}/more", json=wish)
    assert response.status_code == 200, response.text
    return response.json()["project"]["chat_messages"][-1]["designs"]


def test_a_tree_stands_at_once_and_other_kinds_wait_beside_it(client, world):
    [tree], turn = asked(client, world, "add a tree")
    kept, designs = turn["designs"], turn["designs"]["rounds"][0]["designs"]
    assert OFFER in turn["reply"]
    assert kept["placed"] == tree["id"] and kept["picked"] == [designs[0]["id"]]
    assert len(designs) == 4 and len({each["thing"]["species"] for each in designs}) == 4
    assert all(each["differs"] for each in designs)
    # The first is the very tree that stands there, down to its shape.
    assert designs[0]["thing"]["size"] == tree["size"]
    assert designs[0]["command"]["shape"] == shape_of(tree)


def test_a_kind_that_was_named_stays_and_its_ages_differ(client, world):
    [oak], turn = asked(client, world, "plant an oak near the middle")
    assert oak["species"] == "oak"
    others = turn["designs"]["rounds"][0]["designs"][1:]
    assert {each["thing"]["species"] for each in others} == {"oak"}
    assert [each["name"] for each in others] == ["Old oak", "Young oak", "Autumn oak"]
    high = [each["thing"]["size"][1] for each in others]
    assert high[1] < 6 < high[2] < high[0]


def test_an_age_that_was_said_stays(client, world):
    _, turn = asked(client, world, "add an old birch")
    wide, high = KINDS["birch"].old
    for each in turn["designs"]["rounds"][0]["designs"]:
        size = each["thing"]["size"]
        assert math.sqrt(size[0] * size[1] / (wide * high)) == pytest.approx(1, abs=0.08)
    shapes = [each["command"]["shape"] % 3 for each in turn["designs"]["rounds"][0]["designs"]]
    assert len(set(shapes)) == 3


def test_another_tree_takes_its_place_in_one_step_and_looks_like_its_picture(client, world):
    [tree], turn = asked(client, world, "add a tree")
    steps = len(client.get(f"/api/projects/{world}").json()["edit_history"]["entries"])
    design = turn["designs"]["rounds"][0]["designs"][2]
    project = pick(client, world, turn, design)
    ids = {obj["id"]: obj for obj in project["preview"]["objects"]}
    new = ids[project["chat_messages"][-1]["designs"]["placed"]]
    assert tree["id"] not in ids
    assert [new["position"][0], new["position"][2]] == [tree["position"][0], tree["position"][2]]
    assert (new["species"], new["size"]) == (design["thing"]["species"], design["thing"]["size"])
    assert shape_of(new) == design["command"]["shape"] == shape_of(design["thing"])
    assert len(project["edit_history"]["entries"]) == steps + 1


def test_a_red_car_stays_red_and_its_others_are_built_another_way(client, world):
    [car], turn = asked(client, world, "add a red car")
    designs = turn["designs"]["rounds"][0]["designs"]
    kinds = [each["thing"]["asset"]["params"]["car"] for each in designs]
    assert len(set(kinds)) == 4 and car["asset"]["params"]["car"] == kinds[0]
    assert {each["thing"]["color"] for each in designs} == {car["color"]}
    # Every car is made for the same place in a street, and its model keeps its own size in it.
    assert all(each["thing"]["size"] == car["size"] == [*PROP_DIMS["vehicle"]] for each in designs)


def test_a_car_that_was_named_is_that_car_and_offers_no_others(client, world):
    [van], turn = asked(client, world, "add a van")
    assert van["asset"]["params"]["car"] == "van" and van["asset"]["params"]["type"] == "van"
    assert van["label"] == "Van" and "designs" not in turn
    [jeep], _ = asked(client, world, "add a big green SUV")
    assert jeep["asset"]["params"]["car"] == "suv" and jeep["label"] == "SUV"
    assert jeep["size"][2] == pytest.approx(PROP_DIMS["vehicle"][2] * 1.4, abs=0.01)


def test_several_at_once_bring_no_designs(client, world):
    trees, turn = asked(client, world, "add three oaks")
    assert len(trees) == 3 and "designs" not in turn


def test_more_come_close_to_one_or_are_others(client, world):
    _, turn = asked(client, world, "add a tree")
    liked = turn["designs"]["rounds"][0]["designs"][1]
    kept = more(client, world, turn, like=liked["id"])
    assert kept["rounds"][1]["title"].startswith("More like ")
    assert {each["thing"]["species"] for each in kept["rounds"][1]["designs"]} == {liked["thing"]["species"]}
    kept = more(client, world, turn)
    shown = {each["thing"]["species"] for each in kept["rounds"][0]["designs"]}
    new = [each["thing"]["species"] for each in kept["rounds"][2]["designs"]]
    assert kept["rounds"][2]["title"] == "Others" and not set(new[:3]) & shown


def test_a_car_becomes_another_and_keeps_its_paint(client, world):
    [car], _ = asked(client, world, "add a blue sedan")
    result = said(client, world, "turn the car into a van", selected_object_id=car["id"])
    now = next(obj for obj in result["project"]["preview"]["objects"] if obj["id"] == car["id"])
    assert now["asset"]["params"]["car"] == "van" and now["color"] == car["color"]
    assert now["size"] == car["size"]
    # Another size or paint leaves it the car it is.
    result = said(client, world, "make it bigger", selected_object_id=car["id"])
    now = next(obj for obj in result["project"]["preview"]["objects"] if obj["id"] == car["id"])
    assert now["asset"]["params"]["car"] == "van" and now["size"][0] > car["size"][0]


def test_a_tree_gets_another_shape_and_keeps_it(client, world):
    [oak], _ = asked(client, world, "add an oak")
    result = said(client, world, "give it another shape", selected_object_id=oak["id"])
    now = next(obj for obj in result["project"]["preview"]["objects"] if obj["id"] == oak["id"])
    assert shape_of(now) == (shape_of(oak) + 1) % 60 and now["size"] == oak["size"]
    result = said(client, world, "make it a bit taller", selected_object_id=oak["id"])
    later = next(obj for obj in result["project"]["preview"]["objects"] if obj["id"] == oak["id"])
    assert shape_of(later) == shape_of(now) and later["size"][1] > now["size"][1]


def test_only_a_tree_has_a_shape_and_only_a_car_is_a_car(client, world):
    [oak], _ = asked(client, world, "add an oak")
    for object_id, change in ((oak["id"], {"car": "van"}), (oak["id"], {"shape": 60})):
        answer = client.post(f"/api/projects/{world}/edits", json={"commands": [
            {"type": "update_object", "object_id": object_id, **change}]})
        assert answer.status_code in (409, 422), answer.text


def test_a_tree_without_a_picked_shape_has_the_one_the_studio_draws():
    # The same numbers as `hash` in `forest.ts`, which its own test checks for the same ids.
    assert [shape_of({"id": name}) for name in ("edit_0a1b2c3d4e5f", "tree_12", "oak 0")] == [37, 56, 35]
