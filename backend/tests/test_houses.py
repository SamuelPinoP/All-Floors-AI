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


def test_a_house_stands_at_once_and_other_designs_wait(client, world):
    result = said(client, world, "bring another house to the world with something interesting inside")
    [house] = built(result)
    params = house["asset"]["params"]
    assert params["floors"] == 1 and params["door"] is True and params["surprise"] in houses.SURPRISES
    assert houses.SURPRISES[params["surprise"]][0] in result["reply"]
    kept = result["project"]["chat_messages"][-1]["designs"]
    [first] = kept["rounds"]
    assert len({design["name"] for design in first["designs"]}) == houses.COUNT
    assert len({design["thing"]["asset"]["params"]["surprise"] for design in first["designs"]}) == houses.COUNT
    # What stands there looks like its picture.
    assert first["designs"][0]["thing"]["asset"]["params"] == params
    assert kept["placed"] == house["id"] and kept["picked"] == [first["designs"][0]["id"]]


def test_a_scary_mansion_is_big_and_dark(client, world):
    result = said(client, world, "Create a creepy and scary big house or mansion so I explore")
    [house] = built(result)
    assert house["asset"]["params"]["mood"] == "spooky"
    assert house["size"][0] > 17 and house["size"][2] > 11
    # Only floors that can be reached.
    assert house["asset"]["params"]["floors"] == 1


def test_another_design_takes_the_place_of_the_house_in_one_step(client, world):
    result = said(client, world, "create a house")
    [house] = built(result)
    turn = result["project"]["chat_messages"][-1]
    other = turn["designs"]["rounds"][0]["designs"][2]
    steps = len(result["project"]["edit_history"]["entries"])
    pick = f"/api/projects/{world}/designs/{turn['id']}/pick"
    picked = client.post(pick, json={"design": other["id"]}).json()["project"]
    objects = {obj["id"]: obj for obj in picked["preview"]["objects"]}
    kept = next(each for each in picked["chat_messages"] if each["id"] == turn["id"])["designs"]
    assert house["id"] not in objects
    new = objects[kept["placed"]]
    assert new["position"][0] == house["position"][0] and new["position"][2] == house["position"][2]
    assert new["asset"]["params"] == other["thing"]["asset"]["params"]
    assert len(picked["edit_history"]["entries"]) == steps + 1
    # Picking once more swaps that one, and the words for it work too.
    again = said(client, world, "the second one")
    assert kept["placed"] not in {obj["id"] for obj in again["project"]["preview"]["objects"]}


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


def test_what_cannot_be_built_is_said_and_the_rest_is_built(client, world):
    result = said(client, world, "Add a house with stairs and a pool near the lake")
    assert len(built(result)) == 1
    assert "stairs" in result["reply"] and "pool" in result["reply"] and "near the lake" in result["reply"]
    tall = said(client, world, "Add a house with two floors")
    assert "upper floors can't be reached" in tall["reply"]


def test_mood_and_what_is_inside_can_be_changed_afterwards(client, world):
    [house] = built(said(client, world, "create a scary house with a telescope inside"))
    edit = {"type": "update_object", "object_id": house["id"], "mood": "plain", "surprise": "none"}
    changed = client.post(f"/api/projects/{world}/edits", json={"commands": [edit]}).json()["project"]
    params = next(obj for obj in changed["preview"]["objects"] if obj["id"] == house["id"])["asset"]["params"]
    assert "mood" not in params and "surprise" not in params
    assert params["seed"] == house["asset"]["params"]["seed"]
