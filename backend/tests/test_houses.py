"""Houses from the chat: what a sentence asks for, the designs that come of it, and swapping one for another."""

import json

import pytest

from app.services import houses

SMALL = {"objects": [{"id": "h1", "label": "House", "kind": "building", "position": [0, 0, 0], "size": [20.0, 6, 9.0]}]}


def asked(message, preview=None):
    return houses.read(message, preview or {})


def said(client, project_id, message):
    response = client.post(f"/api/projects/{project_id}/chat/stream", json={"message": message})
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def built(result):
    ids = {change["object_id"] for change in result["changes"]}
    return [obj for obj in result["project"]["preview"]["objects"] if obj["id"] in ids]


def test_the_two_sentences_a_player_tried_are_understood():
    first = asked("bring another house to the world with something interesting inside")
    assert (first.noun, first.surprise, first.left_out) == ("house", "any", "")
    # "Mention" is how the player wrote it.
    for word in ("mansion", "mention"):
        second = asked(f"Create a creepy and scary big house or {word} so I explore")
        assert (second.noun, second.spooky, second.size, second.left_out) == ("mansion", True, "big", "")


def test_words_about_a_house_are_kept():
    house = asked("Please build me a small wooden cabin with two floors and a flat roof")
    assert (house.noun, house.size, house.walls, house.floors, house.roof) == ("cabin", "small", "timber", 2, "flat")
    assert asked("add a house 12 by 9 m with brick walls").footprint == (12, 9)
    assert asked("add a house that is 9 m tall").height == 9
    assert asked("add three houses").count == 3
    assert asked("add a huge haunted mansion with a treasure chest inside").surprise == "chest"


def test_bigger_is_measured_against_the_house_that_stands_there():
    house = asked("create another house but bigger", SMALL)
    assert house.than == (20.0, 9.0)
    assert house.floors == 1


@pytest.mark.parametrize("message", [
    "make the house bigger", "make house red", "add a dog house", "add a house plant",
    "Add a person next to the house",
    "create a house like the one in the movie", "Add a modern building 10 feet tall with white walls",
    "add four benches",
])
def test_other_sentences_are_left_to_others(message):
    assert asked(message) is None


def last(result):
    return result["project"]["chat_messages"][-1]


def picked(client, world, chat, design, **where):
    response = client.post(f"/api/projects/{world}/designs/{chat['id']}/pick", json={"design": design["id"], **where})
    assert response.status_code == 200, response.text
    return response.json()


def test_designs_come_first_and_nothing_is_built(client, world):
    before = client.get(f"/api/projects/{world}").json()["preview"]["objects"]
    result = said(client, world, "bring another house to the world with something interesting inside")
    turn, kept = last(result), last(result)["designs"]
    assert not result["changes"] and len(result["project"]["preview"]["objects"]) == len(before)
    [first] = kept["rounds"]
    assert len({design["name"] for design in first["designs"]}) == houses.COUNT
    assert len({design["thing"]["asset"]["params"]["surprise"] for design in first["designs"]}) == houses.COUNT
    assert "4 houses to pick from" in turn["reply"] and "click where it should stand" in turn["reply"]
    assert not kept["picked"] and "placed" not in kept and kept["at"] is None


def test_a_pick_stands_where_somebody_clicked_and_looks_like_its_picture(client, world):
    turn = last(said(client, world, "Create a creepy and scary big house or mansion so I explore"))
    design = turn["designs"]["rounds"][0]["designs"][1]
    result = picked(client, world, turn, design, at=[60, -70], turn=1.2)
    [house] = built(result)
    assert (house["position"][0], house["position"][2]) == pytest.approx((60, -70), abs=30)
    assert house["rotation_y"] == pytest.approx(1.2)
    assert house["asset"]["params"] == design["thing"]["asset"]["params"]
    assert house["asset"]["params"]["mood"] == "spooky" and house["size"][0] > 17 and house["size"][2] > 11
    # Only floors that can be reached.
    assert house["asset"]["params"]["floors"] == 1
    kept = last(result)["designs"]
    assert kept["placed"] == house["id"] and kept["picked"] == [design["id"]]


def test_a_pick_goes_where_the_words_say(client, world):
    heights = client.get(f"/api/projects/{world}").json()["preview"]["terrain"]
    turn = last(said(client, world, "create a haunted mansion on the hill"))
    assert turn["designs"]["where"] == "on the hill" and "goes on the hill" in turn["reply"]
    result = picked(client, world, turn, turn["designs"]["rounds"][0]["designs"][0], looking_at=[0, 0])
    [house] = built(result)
    top, low = heights["max_height_m"], heights["min_height_m"]
    assert house["position"][1] > low + (top - low) * 0.6, (house["position"], low, top)
    assert last(result)["reply"].endswith("stands on the hill.")


def test_a_place_that_is_not_there_is_said_and_left_to_a_click(client, world):
    turn = last(said(client, world, "create a house by the volcano"))
    assert turn["designs"]["where"] is None and 'I can\'t find "by the volcano" here' in turn["reply"]


def test_a_design_can_be_kept_for_any_world_without_placing_it(client, world):
    result = said(client, world, "create a scary house")
    turn, design = last(result), last(result)["designs"]["rounds"][0]["designs"][3]
    url = f"/api/projects/{world}/designs/{turn['id']}/keep"
    assert client.post(url, json={"design": design["id"]}).status_code == 204
    [entry] = [each for each in client.get("/api/created").json()["created"] if each["label"] == design["name"]]
    now = client.get(f"/api/projects/{world}").json()["preview"]["objects"]
    assert len(now) == len(result["project"]["preview"]["objects"])
    add = {"type": "add_asset_instance", "asset_id": entry["id"], "position": [30, 0, 30]}
    placed = client.post(f"/api/projects/{world}/edits", json={"commands": [add]})
    assert placed.status_code == 200, placed.text
    assert built(placed.json())[0]["asset"]["params"] == design["thing"]["asset"]["params"]
    assert client.post(url, json={"design": "none"}).status_code == 422


def test_another_design_takes_the_place_of_the_house_in_one_step(client, world):
    turn = last(said(client, world, "create a house"))
    [house] = built(first := picked(client, world, turn, turn["designs"]["rounds"][0]["designs"][0]))
    steps = len(first["project"]["edit_history"]["entries"])
    other = turn["designs"]["rounds"][0]["designs"][2]
    after = picked(client, world, turn, other)["project"]
    objects = {obj["id"]: obj for obj in after["preview"]["objects"]}
    kept = next(each for each in after["chat_messages"] if each["id"] == turn["id"])["designs"]
    assert house["id"] not in objects
    new = objects[kept["placed"]]
    assert new["position"][0] == house["position"][0] and new["position"][2] == house["position"][2]
    assert new["asset"]["params"] == other["thing"]["asset"]["params"]
    assert len(after["edit_history"]["entries"]) == steps + 1
    # Picking once more swaps that one, and the words for it work too.
    again = said(client, world, "the second one")
    assert kept["placed"] not in {obj["id"] for obj in again["project"]["preview"]["objects"]}


def test_several_houses_are_built_at_once(client, world):
    result = said(client, world, "add three houses")
    assert len(built(result)) == 3 and "designs" not in last(result) and "Built 3 houses." in result["reply"]


def test_more_designs_come_without_changing_the_world(client, world):
    result = said(client, world, "create a scary house")
    turn, before = result["project"]["chat_messages"][-1], len(result["project"]["preview"]["objects"])
    liked = turn["designs"]["rounds"][0]["designs"][1]
    more = client.post(f"/api/projects/{world}/designs/{turn['id']}/more", json={"like": liked["id"]}).json()["project"]
    rounds = more["chat_messages"][-1]["designs"]["rounds"]
    assert len(rounds) == 2 and rounds[1]["title"].startswith("More like")
    assert {design["plan"] for design in rounds[1]["designs"]} == {liked["plan"]}
    assert len({tuple(design["thing"]["size"]) for design in rounds[1]["designs"]}) == houses.COUNT
    assert len(more["preview"]["objects"]) == before


def test_what_cannot_be_built_is_said_and_the_rest_is_offered(client, world):
    result = said(client, world, "Add a house with stairs and a pool near the lake")
    assert len(last(result)["designs"]["rounds"][0]["designs"]) == houses.COUNT
    for words in ("stairs to a second floor", "pool", "near the lake"):
        assert words in result["reply"]
    tall = said(client, world, "Add a house with two floors")
    assert "stairs to a second floor" in tall["reply"]
    # Stairs need somewhere to go, so a house that is asked for with stairs has a second floor.
    for reply, count in ((result, 2), (tall, 2), (said(client, world, "Add a house with three floors"), 3)):
        design = last(reply)["designs"]["rounds"][0]["designs"][0]["thing"]
        assert design["asset"]["params"]["floors"] == count and design["size"][1] > 3 * count


def test_mood_and_what_is_inside_can_be_changed_afterwards(client, world):
    turn = last(said(client, world, "create a scary house with a telescope inside"))
    [house] = built(picked(client, world, turn, turn["designs"]["rounds"][0]["designs"][0]))
    edit = {"type": "update_object", "object_id": house["id"], "mood": "plain", "surprise": "none"}
    changed = client.post(f"/api/projects/{world}/edits", json={"commands": [edit]}).json()["project"]
    params = next(obj for obj in changed["preview"]["objects"] if obj["id"] == house["id"])["asset"]["params"]
    assert "mood" not in params and "surprise" not in params
    assert params["seed"] == house["asset"]["params"]["seed"]
