"""The grass of a world: everywhere, painted on parts, and in the words of the chat (#554)."""

import json

import pytest

from app.services import grass_chat
from app.services.grass import MOST_STROKES, OWN, READY, GrassChange, change_to, cut_out, with_grass

RED = OWN | {"color": "#b0302a"}


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def edit(client, world, **command):
    response = client.post(f"/api/projects/{world}/edits", json={"commands": [{"type": "set_grass"} | command]})
    return response.json()["project"]["preview"] if response.status_code == 200 else response


def said(client, world, message):
    response = client.post(f"/api/projects/{world}/chat/stream", json={"message": message})
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]


def land(**more):
    return {"preview": {"terrain": {"size_m": 400}, "objects": [], "water": {"bodies": []}} | more}


def read(message, project=None, near=(0.0, 0.0)):
    return grass_chat.change(message, project or land(), near)


def test_grass_gets_a_look_everywhere_and_loses_it_again(client, world):
    assert "grass" not in client.get(f"/api/projects/{world}").json()["preview"]
    assert edit(client, world, look={"color": "#b0302a"})["grass"] == {"look": RED, "strokes": []}
    # What isn't given stays.
    assert edit(client, world, look={"height": 2})["grass"]["look"] == RED | {"height": 2}
    assert edit(client, world, look={"color": "own"})["grass"]["look"] == OWN | {"height": 2}
    assert edit(client, world, look="dry")["grass"]["look"] == OWN | READY["dry"]
    assert "grass" not in edit(client, world, look=None)


def test_a_part_of_it_is_painted_and_rubbed_out(client, world):
    painted = edit(client, world, look="blue", points=[[0, 0], [20, 5]], radius=8)["grass"]
    assert painted == {"look": None, "strokes": [
        {"look": OWN | READY["blue"], "radius": 8, "points": [[0, 0], [20, 5]]}]}
    rubbed = edit(client, world, look=None, points=[[10, 0]], radius=4)["grass"]
    assert [stroke["look"] is None for stroke in rubbed["strokes"]] == [False, True]
    assert edit(client, world, look={"thickness": 3}).status_code == 422


def test_undo_and_a_saved_world_keep_it(client, world):
    edit(client, world, look="red")
    edit(client, world, look="lawn", points=[[1, 2]], radius=5)
    cursor = client.get(f"/api/projects/{world}").json()["edit_history"]["cursor"]
    undone = client.post(f"/api/projects/{world}/edits/history/{cursor - 1}").json()
    assert undone["preview"]["grass"] == {"look": OWN | READY["red"], "strokes": []}
    client.post(f"/api/projects/{world}/edits/history/{cursor}")
    saved = client.get(f"/api/projects/{world}/world")
    opened = client.post("/api/worlds", content=saved.content).json()
    assert opened["preview"]["grass"]["look"] == OWN | READY["red"]
    assert len(opened["preview"]["grass"]["strokes"]) == 1


def test_many_strokes_make_room_for_new_ones():
    grass = None
    for x in range(MOST_STROKES + 5):
        grass = with_grass(grass, RED, [[x, 0]], 3)
    assert len(grass["strokes"]) == MOST_STROKES
    assert grass["strokes"][-1]["points"] == [[MOST_STROKES + 4, 0]]


def test_a_part_that_is_cut_out_brings_its_paint():
    grass = with_grass(with_grass(None, RED, [[100, 100], [300, 100]], 5), OWN | {"height": 2}, [], 0)
    cut = cut_out(grass, lambda x, z: (x - 100, z - 100), 50)
    assert cut == {"look": OWN | {"height": 2}, "strokes": [{"look": RED, "radius": 5, "points": [[0, 0]]}]}
    assert cut_out(None, None, 50) is None


@pytest.mark.parametrize("message, expected", [
    ("make the grass red", {"color": "#b0302a"}),
    ("Can you turn the grass blue?", {"color": "#3a6fb5"}),
    ("change the grass color to #a03050", {"color": "#a03050"}),
    ("make the grass taller and thicker", {"height": 1.5, "thickness": 1.4}),
    ("the grass is too tall", {"height": 0.6}),
    ("mow the lawn", {"height": 0.3}),
    ("remove the grass", {"thickness": 0.0, "flowers": 0.0}),
    ("more flowers in the grass", {"flowers": 1.7}),
    ("tall grass with red flowers", {"height": 1.8, "flowers": 1.6, "flower_color": "#b0302a"}),
    ("dry yellow grass", {"color": "#c2a23c", "dryness": 0.8}),
    ("dead grass everywhere", READY["dead"]),
])
def test_the_chat_understands_what_is_said_about_grass(message, expected):
    made, reply = read(message)
    assert made["look"] == change_to(OWN | expected)
    assert "points" not in made
    assert reply.startswith("The grass ") and reply.endswith(".")
    GrassChange.model_validate(made["look"])


@pytest.mark.parametrize("message", [
    "put a house on the grass", "add a bench near the grass", "is the grass green?", "make the trees red",
    "make the trees and the grass red", "grass", "why is the grass so dry?", "select the grass and change its color"])
def test_other_sentences_are_left_to_others(message):
    assert read(message) is None


def test_a_place_in_the_words_is_painted():
    river = {"id": "r", "points": [[x, 0, 20] for x in range(-100, 101, 2)], "width_m": 8}
    world = land(rivers=[river], water={"bodies": [
        {"kind": "lake", "center": [50, -60], "radius_m": 20, "level_m": 1}]})
    made, reply = read("dry yellow grass by the river", world)
    assert (len(made["points"]), made["radius"]) == (101, 13.0)
    assert reply == "The grass by the river is yellow and drier now."
    made, _ = read("make the grass red around the lake", world)
    assert all(abs((x - 50) ** 2 + (z + 60) ** 2 - 400) < 1 for x, z in made["points"])
    made, reply = read("make the grass red by the river")
    assert made is None and "nothing here for \"by the river\"" in reply


def test_the_chat_changes_the_grass_without_an_ai(client, world):
    result = said(client, world, "make the grass red")
    assert result["project"]["preview"]["grass"]["look"] == RED
    assert "The grass is red now." in json.dumps(result)
    assert said(client, world, "put the grass back")["project"]["preview"].get("grass") is None
