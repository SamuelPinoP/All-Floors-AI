"""Everyday sentences are carried out by rules, and never wait for the local AI (#539)."""

from __future__ import annotations

import copy
import json
import math

import pytest

from app.engines.blockout import build_preview, relit
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.schemas import EnvironmentBlueprint
from app.services import quick_chat
from app.services.scene_edits import SceneEditBatch

AHEAD = {"looking_at": (10.0, 10.0), "looking_from": (10.0, 40.0)}


def _thing(name: str, kind: str, x: float, z: float, **more):
    return {"id": name, "label": name.capitalize(), "kind": kind, "position": [x, 1.0, z], "size": [2.0, 1.0, 1.0],
            "rotation_y": 0.0, "color": "#ffffff", **more}


@pytest.fixture(scope="module")
def world():
    blueprint, _ = _plan("a small village by a lake")
    preview = build_preview(blueprint)
    # Dry land all over, so that these stand where a person can walk to them.
    preview["water"], preview["rivers"] = {**preview["water"], "visible": False}, []
    preview["terrain"] = {**preview["terrain"], "water_level_m": -100.0}
    preview["objects"] = [
        _thing("bench 1", "prop", 12, 10, prop_kind="bench"), _thing("bench 2", "prop", 80, 90, prop_kind="bench"),
        _thing("car", "vehicle", 0, 0), _thing("house", "building", 40, 0, size=[10.0, 6.0, 8.0]),
        _thing("pine", "tree", -20, 0, species="pine"), _thing("tree", "tree", -30, 0, species="broadleaf"),
    ]
    return {"id": "p", "blueprint": blueprint.model_dump(), "preview": preview, "chat_messages": []}


def _plan(prompt: str) -> tuple[EnvironmentBlueprint, list[str]]:
    payload, repairs = normalize_blueprint(heuristic_blueprint(prompt), prompt)
    return EnvironmentBlueprint.model_validate(payload), repairs


def read(world, message, selected=None):
    found = quick_chat.read(message, world, selected, **AHEAD)
    if found and found.commands:
        SceneEditBatch.model_validate({"commands": found.commands})
    return found


@pytest.mark.parametrize(("message", "kinds"), [
    ("add a bench", ["bench"]),
    ("Please add a small red car over there.", ["vehicle"]),
    ("can you add three pine trees near the car", ["tree"] * 3),
    ("add trees", ["tree"] * 5),
    ("put a car and two benches here", ["vehicle", "bench", "bench"]),
    ("add two streetlights by the road", ["streetlight"] * 2),
])
def test_things_to_add_are_read_whole(world, message, kinds):
    assert [command["kind"] for command in read(world, message).commands] == kinds


def test_what_is_added_gets_its_color_and_its_place(world):
    car = read(world, "add a red car next to the house")
    assert car.commands[0]["color"] == "#ba4545"
    assert math.dist(car.at, (40, 0)) < 14
    behind = read(world, "add a tree behind the house").at
    assert behind == (40, -8)  # The house looks along z, so its back is the other way.
    # The person looks north, so left is west.
    assert read(world, "add a tree to the left of the house").at == (32, 0)


@pytest.mark.parametrize("message", [
    "add a bench that glows at night", "add a boat", "make the bench look scary", "delete the oldest bench",
    "add a castle on the hill", "make the village feel cozy", "add a bench on the roof", "make the pine red",
    "delete everything that is ugly", "add bushes along the road", "should I add a bench?", "add a red pine",
])
def test_a_sentence_with_more_in_it_goes_to_the_local_ai(world, message):
    assert read(world, message) is None


@pytest.mark.parametrize(("message", "size"), [
    ("make it bigger", [2.8, 1.4, 1.4]), ("make it twice as tall", [2, 2, 1]), ("make it 3 m wide", [3, 1, 1]),
    ("make it 50% smaller", [1, 0.5, 0.5]), ("double the size of the car", [4, 2, 2]),
    ("make it half as tall", [2, 0.5, 1]),
])
def test_things_get_the_size_that_was_said(world, message, size):
    assert read(world, message, "car").commands == [{"type": "update_object", "object_id": "car", "size": size}]


def test_a_building_grows_by_its_height_so_it_gets_floors(world):
    assert read(world, "make the house twice as tall").commands == [
        {"type": "update_object", "object_id": "house", "height": "12 m"}]


@pytest.mark.parametrize(("message", "at"), [
    ("move it 10 meters north", (0, 0, -10)), ("move it 5 m to the right", (5, 0, 0)),
    ("move the car 3 m closer", (0, 0, 3)), ("raise it by 2 meters", (0, 3, 0)), ("move it 20 feet east", (6.1, 0, 0)),
    ("push it 4 m away", (0, 0, -4)),
])
def test_things_move_the_way_the_person_sees_it(world, message, at):
    command, = read(world, message, "car").commands
    assert command["type"] == "move_object" and tuple(command["position"]) == at


def test_things_move_to_a_place(world):
    command, = read(world, "move the car to the house").commands
    x, _, z = command["position"]
    assert 3 < math.dist((x, z), (40, 0)) < 16


@pytest.mark.parametrize(("message", "turn"), [
    ("rotate it 90 degrees", 90), ("turn it around", 180), ("turn it 45 degrees to the right", -45),
    ("rotate the car", 90), ("rotate it 30 degrees clockwise", -30),
])
def test_things_turn(world, message, turn):
    command, = read(world, message, "car").commands
    assert math.cos(command["rotation_y"] - math.radians(turn)) == pytest.approx(1, abs=1e-6)


def test_one_of_many_is_the_nearest_and_the_answer_says_so(world):
    found = read(world, "delete the bench")
    assert found.commands == [{"type": "delete_objects", "object_ids": ["bench 1"]}] and "There are 2" in found.more
    chosen = read(world, "delete the bench", "bench 2")
    assert chosen.commands[0]["object_ids"] == ["bench 2"] and not chosen.more
    assert read(world, "delete the selected bench", "bench 2").commands[0]["object_ids"] == ["bench 2"]
    assert read(world, "delete the selected bench", "car") is None
    talked = world | {"chat_messages": [{"changes": [{"type": "update_object", "object_id": "bench 2"}]}]}
    assert read(talked, "make the bench blue").commands[0]["object_id"] == "bench 2"


def test_what_is_not_there_is_said_at_once(world):
    for message in ("delete the billboard", "make all the crates red", "add a tree behind the vending machine"):
        found = read(world, message)
        assert not found.commands and found.more.startswith("There is no ")
    # The local AI may know which building somebody calls a cottage.
    assert read(world, "delete the cottage") is None


def test_all_of_them_means_all_of_them(world):
    assert read(world, "remove all benches").commands[0]["object_ids"] == ["bench 1", "bench 2"]
    assert len(read(world, "make all the benches blue").commands) == 2
    assert read(world, "delete all pine trees").commands[0]["object_ids"] == ["pine"]


@pytest.mark.parametrize(("message", "light"), [
    ("make it rain", {"weather": "rain"}), ("turn on the rain", {"weather": "rain"}),
    ("let it snow", {"weather": "snow"}),
    ("I want it to snow", {"weather": "snow"}), ("stop the rain", {"weather": "clear"}),
    ("no more fog", {"weather": "clear"}),
    ("set the time to midnight", {"time_of_day": "night"}), ("make it a sunny day", {"weather": "clear"}),
    ("change the weather to storm", {"weather": "storm"}), ("make it sunset", {"time_of_day": "dusk"}),
    ("turn off the neon lights", {"neon": False}), ("make it more foggy", {"fog": 0.25}),
])
def test_the_sky_listens(world, message, light):
    sky = world | {"preview": world["preview"] | {"lighting": {"time_of_day": "day", "fog": 0}}}
    assert read(sky, message).commands == [{"type": "set_lighting", **light}]


def test_darker_goes_one_step_and_ends_at_night(world):
    for now, then in (("day", "dusk"), ("dawn", "night"), ("dusk", "night")):
        sky = world | {"preview": world["preview"] | {"lighting": {"time_of_day": now}}}
        assert read(sky, "make it darker").commands == [{"type": "set_lighting", "time_of_day": then}]
    night = world | {"preview": world["preview"] | {"lighting": {"time_of_day": "night"}}}
    assert read(night, "make it darker").commands == []


def test_another_light_is_the_same_as_the_world_made_again():
    prompt = "a rainy neon city at night with 20 streetlights, cars, benches, crates and billboards"
    before, _ = _plan(prompt)
    first = build_preview(before)
    for light in ({"time_of_day": "day", "weather": "snow", "neon": False},
                  {"time_of_day": "dusk", "weather": "foggy", "fog": 0.7}):
        now = before.model_copy(update={"lighting": before.lighting.model_copy(update=light)})
        made, quick = build_preview(now), relit(copy.deepcopy(first), before, now)
        assert quick["lighting"] == made["lighting"]
        assert json.dumps(quick["objects"], sort_keys=True) == json.dumps(made["objects"], sort_keys=True)


def test_everyday_sentences_never_wake_the_local_ai(client, monkeypatch):
    service = client.app.state.generation

    async def woken(*_args, **_more):
        raise AssertionError("The local AI was asked.")

    monkeypatch.setattr(type(service.settings), "model_configured", property(lambda _self: True))
    monkeypatch.setattr(service.manager, "ensure_ready", woken)
    project = client.get("/api/projects").json()["projects"][0]["id"]
    for message, reply in (
        ("add three benches here", "Added 3 benches."), ("make the bench red", "Changed the color of"),
        ("make it bigger", "Made "), ("move it 5 m north", "Moved "), ("turn it around", "Turned "),
        ("delete it", "Removed "), ("make it snow", "It's snowing now."), ("make it night", "It's night now."),
        ("make it darker", "It's as dark as it gets."),
    ):
        said = client.post(f"/api/projects/{project}/chat/edits",
                           json={"message": message, "looking_at": [10, 10], "looking_from": [10, 40]})
        assert said.status_code == 200, said.text
        assert said.json()["reply"].startswith(reply), said.json()["reply"]
        assert "no local AI" in said.json()["engine"]["fallback_reason"]
