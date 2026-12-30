"""Walls: what a sentence asks for, the designs that come of it, and changing one that stands there."""

import json
import re
from pathlib import Path
from typing import get_args

import pytest

from app.engines import walls
from app.services import wall_chat

WALL = {"id": "edit_w", "prop_kind": "wall", "size": [4, 2.5, 0.45]}


def asked(message):
    return wall_chat.read(message, {})


def changed(message, selected=None):
    return wall_chat.change(message, {"objects": [WALL]}, selected)


def said(client, project_id, message, selected=None):
    body = {"message": message, "selected_object_id": selected}
    response = client.post(f"/api/projects/{project_id}/chat/stream", json=body)
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def standing(project):
    return [obj for obj in project["preview"]["objects"] if obj.get("prop_kind") == "wall"]


def edited(client, world, *commands):
    return client.post(f"/api/projects/{world}/edits", json={"commands": list(commands)})


def test_sizes_go_the_way_they_were_said():
    for message, sizes in {
        "create a wall 10 m long and 3 m high": (10, 3, None),
        "add a 12 m long, 4 m high and 80 cm thick stone wall with a gate": (12, 4, 0.8),
        "build a wall 6 by 2 m": (6, 2, None),
        "add a wall 10 feet tall": (None, 3.048, None),
        "add a wall with a height of 3 m": (None, 3, None),
        # Nobody wants a wall that is 30 cm long.
        "add a wall 30 cm wide": (None, None, 0.3),
    }.items():
        made = asked(message)
        assert (made.long, made.high, made.thick) == sizes, message
        assert made.left_out == "", message


def test_words_about_a_wall_are_kept():
    assert (asked("build a stone wall").material, asked("build a wall out of bricks").material) == ("stone", "brick")
    assert asked("Build a brick wall with a door").opening == "door"
    assert asked("add a castle wall").castle
    assert asked("add two wooden walls").count == 2
    assert asked("add a wall by the lake").where == "by the lake"
    assert asked("build a wall around the house").where == "around the house"
    assert asked("add a wall with dragons").left_out == "dragons"


@pytest.mark.parametrize("message", [
    "make a wall of crates", "make the wall taller", "add a wall clock", "add a wall like the one in the movie",
    "make the walls of the house brick", "add a house with brick walls", "raise dark glass like a wall",
])
def test_other_sentences_are_left_to_others(message):
    assert asked(message) is None


@pytest.mark.parametrize(("message", "size"), [
    ("make the wall taller", (4, 3.5, 0.45)), ("make the wall 5 m high", (4, 5, 0.45)),
    ("make the wall 2 m longer", (6, 2.5, 0.45)), ("make the wall 8 m long and 3 m high", (8, 3, 0.45)),
    ("make the wall much thicker", (4, 2.5, 0.9)), ("make the wall twice as high", (4, 5, 0.45)),
    ("make the wall 60 cm wide", (4, 2.5, 0.6)), ("make the wall thinner", (4, 2.5, 0.32)),
])
def test_one_side_changes_and_the_others_stay(message, size):
    edit, _ = changed(message)
    assert edit["size"] == size and "wall" not in edit


def test_a_wall_gets_a_door_and_loses_it():
    edit, reply = changed("put a gate in the wall")
    assert edit["wall"] == {"opening": "gate"} and edit["size"][0] > 4 and "had to grow" in reply
    assert changed("remove the gate from the wall")[0]["wall"] == {"opening": "none"}
    assert changed("make it brick", "edit_w")[0]["wall"] == {"material": "brick"}
    assert changed("make it brick") is None and changed("make the wall sing") is None


def test_designs_of_a_wall_come_first_and_one_is_put_in_the_world(client, world):
    result = said(client, world, "build a stone wall 6 m long")
    assert not standing(result["project"])
    turn = result["project"]["chat_messages"][-1]
    [shown] = turn["designs"]["rounds"]
    assert "6 m long, 2.5 m high and 45 cm thick" in turn["reply"]
    assert turn["designs"]["kind"] == "wall" and len({design["name"] for design in shown["designs"]}) == 4
    assert all(design["thing"]["size"][0] == 6 for design in shown["designs"])
    url = f"/api/projects/{world}/designs/{turn['id']}/pick"
    first = client.post(url, json={"design": shown["designs"][0]["id"], "at": [20, 20]}).json()
    [wall] = standing(first["project"])
    assert wall["size"] == [6, 2.5, 0.45] and wall["asset"]["archetype"] == "wall"
    other = shown["designs"][3]
    after = client.post(url, json={"design": other["id"]}).json()
    [swapped] = standing(after["project"])
    assert swapped["label"] == other["name"] and swapped["position"] == wall["position"]
    taller = said(client, world, "make the wall 4 m high")["project"]
    assert standing(taller)[0]["size"][1] == 4
    # What it is made of stays when only a side is pulled.
    assert standing(taller)[0]["asset"]["params"]["material"] == other["command"]["wall"]["material"]


def test_choices_by_hand_are_kept_when_a_side_is_pulled(client, world):
    add = {"type": "add_object", "kind": "wall", "label": "Wall", "position": [0, 0, 0], "size": [4, 2.5, 0.4]}
    wall = standing(edited(client, world, add).json()["project"])[0]
    assert wall["asset"]["params"]["material"] == "stone" and wall["color"] == walls.KINDS["stone"][1]

    def change(**fields):
        command = {"type": "update_object", "object_id": wall["id"], **fields}
        return standing(edited(client, world, command).json()["project"])[0]

    brick = change(wall={"material": "brick", "opening": "window", "at": 0.25})
    assert brick["color"] == walls.KINDS["brick"][1] and brick["asset"]["params"]["top"] == "cap"
    pulled = change(size=[9, 2.5, 0.4])
    look = {key: pulled["asset"]["params"][key] for key in ("material", "top", "opening", "at")}
    assert look == {"material": "brick", "top": "cap", "opening": "window", "at": 0.25}
    assert pulled["color"] == brick["color"] and pulled["asset"]["materials"]["body"] == brick["color"]


def test_only_a_wall_takes_these_choices(client, world):
    bench = {"type": "add_object", "kind": "bench", "label": "Bench", "position": [0, 0, 0], "size": [1.6, 0.9, 0.5]}
    assert edited(client, world, {**bench, "wall": {"material": "brick"}}).status_code == 422
    project = edited(client, world, bench).json()["project"]
    made = next(obj for obj in project["preview"]["objects"] if obj["label"] == "Bench")
    refused = edited(client, world, {"type": "update_object", "object_id": made["id"], "wall": {"top": "cap"}})
    assert refused.status_code >= 400


def test_the_studio_knows_the_same_words_and_colours():
    drawn = (Path(__file__).parents[2] / "frontend/src/viewport/pieces/walls.ts").read_text(encoding="utf-8")
    kinds = dict(re.findall(r'(\w+): \{ label: "[^"]+", color: "(#[0-9a-f]{6})"', drawn))
    tops = dict(re.findall(r'(\w+): \{ label: "[^"]+", color: "#[0-9a-f]{6}", top: "(\w+)"', drawn))
    assert kinds == {name: color for name, (_, color, _, _) in walls.KINDS.items()}
    assert tops == {name: top for name, (_, _, _, top) in walls.KINDS.items()}
    for name, words in (("TOPS", walls.WallTop), ("OPENINGS", walls.WallOpening)):
        listed = re.search(rf"export const {name}[^=]+= \{{([^}}]+)\}}", drawn)[1]
        assert set(re.findall(r"(\w+): \"", listed)) == set(get_args(words)), name


def test_every_wall_in_add_can_be_added(client):
    offered = client.get("/api/starters").json()["starters"]
    ready = [entry for entry in offered if entry.get("group") == "Walls"]
    assert len(ready) == 9
    assert {entry["recipe"]["params"]["material"] for entry in ready} == set(walls.KINDS)
    assert {entry["recipe"]["params"]["opening"] for entry in ready} == {"none", "door", "window", "gate"}


def test_a_wall_from_the_library_stays_a_wall_when_it_grows(client):
    world = client.get("/api/projects").json()["projects"][0]["id"]

    def edit(command):
        response = client.post(f"/api/projects/{world}/edits", json={"commands": [command]})
        assert response.status_code == 200, response.text
        return response.json()["project"]["preview"]["objects"][-1]

    wall = edit({"type": "add_asset_instance", "asset_id": "starter_stone_wall", "position": [0, 0, 0]})
    grown = edit({"type": "update_object", "object_id": wall["id"], "size": [9, 4, 0.6]})
    assert (grown["asset"]["archetype"], grown["size"]) == ("wall", [9, 4, 0.6])
