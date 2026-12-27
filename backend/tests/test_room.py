"""A world fits into the local AI's memory, together with the rules and the answer (#462)."""

import json

import pytest

from app.engines.blockout import build_preview
from app.llm import room
from app.llm.edit_prompts import EDIT_SYSTEM_PROMPT, compact_scene_summary, edit_messages, room_left
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint

CONTEXT, LEAST = 8192, 1500
WORLDS = {
    "village": "A small village by a river", "city": "A modern city at night", "forest": "A pine forest with a lake",
    "mountain": "A snowy mountain with a cabin", "canyon": "A desert canyon",
}
REQUESTS = ("Add three benches near the lake", "Remove the trees by the river", "Make all the houses red and taller",
            "Move the pine to the cabin")


@pytest.fixture(scope="module", params=WORLDS)
def world(request):
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint(WORLDS[request.param]))
    preview = build_preview(blueprint)
    ids = [obj["id"] for obj in preview["objects"]]
    turns = [{"message": f"Please change these {'very large old trees ' * 12}",
              "reply": f"I moved {'the Great old tree, ' * 14}",
              "changes": [{"object_id": one} for one in ids[k * 20:k * 20 + 20]]} for k in range(4)]
    return {"id": "w", "name": WORLDS[request.param], "blueprint": blueprint.model_dump(mode="json"),
            "preview": preview, "chat_messages": turns}


@pytest.mark.parametrize("message", REQUESTS)
def test_an_ordinary_world_and_a_conversation_leave_room_for_the_answer(world, message):
    summary = compact_scene_summary(world, message, world["preview"]["objects"][-1]["id"])
    assert room_left(edit_messages(message, summary), CONTEXT) >= LEAST
    # A second try fits too, with the first answer and what was wrong with it.
    again = edit_messages(
        message, summary, previous_output='{"commands":[' * 300, errors=["No such object: tree_99999."] * 9)
    assert room_left(again, CONTEXT) >= room.ANSWER
    # Nothing is left out in silence.
    assert len(summary["objects"]) + sum(line["count"] for line in summary.get("other_objects", [])) == len(
        world["preview"]["objects"])


def test_the_selection_the_conversation_and_what_is_named_keep_their_numbers(world):
    objects = world["preview"]["objects"]
    selected = objects[-1]
    summary = compact_scene_summary(world, "Make it bigger", selected["id"])
    ids = [row["id"] for row in summary["objects"]]
    assert ids[0] == selected["id"]
    assert ids[1] == world["chat_messages"][-1]["changes"][0]["object_id"]
    assert summary["objects"][0]["position"] == [round(value, 1) for value in selected["position"]]
    kind = next((obj["kind"] for obj in objects if obj["kind"] == "building"), None)
    if kind:
        named = compact_scene_summary({**world, "chat_messages": []}, "Paint every house blue", None)["objects"]
        assert {row["kind"] for row in named[:min(6, sum(obj["kind"] == kind for obj in objects))]} == {kind}


def test_trees_by_the_river_are_the_ones_by_the_river():
    trees = [{"id": f"t{k}", "kind": "tree", "label": f"Pine {k}", "position": [k * 10.0, 0, 0], "size": [2, 6, 2]}
             for k in range(-100, 100)]
    river = {"id": "r", "label": "River", "width_m": 8, "points": [[600, 0, -50], [600, 0, 50]]}
    world = {"preview": {"objects": trees, "rivers": [river]}}
    summary = compact_scene_summary(world, "Remove the trees near the river", None)
    near = [row["position"][0] for row in summary["objects"]]
    assert near[0] == 600 and max(abs(x - 600) for x in near) < 300
    [line] = summary["other_objects"]
    assert (line["label"], line["kind"], line["count"]) == ("Pine", "tree", 200 - len(near))
    assert line["x"][0] == -1000


def test_a_small_world_is_given_whole():
    few = [{"id": f"o{k}", "kind": "prop", "label": "Bench", "position": [k, 0, 0], "size": [1, 1, 1]}
           for k in range(12)]
    summary = compact_scene_summary({"preview": {"objects": few}}, "Make it night", None)
    assert len(summary["objects"]) == 12 and "other_objects" not in summary


def test_the_estimate_is_not_below_what_the_model_counts():
    # At f12d4d7 the rules had 8,362 characters, and Qwen3-VL's own dictionary counted 2,136 tokens (#462).
    counted = len(EDIT_SYSTEM_PROMPT) * 2136 / 8362
    assert counted <= room.tokens(EDIT_SYSTEM_PROMPT) <= counted * 1.25


def test_a_sky_with_many_hours_is_told_in_short_unless_it_is_meant():
    hours = [{"time": k, "settings": {"hour": k, "sun_intensity": 1.234, "sky_top": "#112233"}} for k in range(24)]
    world = {"preview": {"objects": [], "atmosphere": {"settings": {"hour": 6}, "keyframes": hours}}}
    short = compact_scene_summary(world, "Add a bench", None)["atmosphere"]
    assert short == {"settings": {"hour": 6}, "keyframe_count": 24}
    assert json.dumps(hours) in json.dumps(compact_scene_summary(world, "Make the sunset longer", None))
