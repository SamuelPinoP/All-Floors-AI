"""Placing and directing people in words, with and without the local AI."""

from __future__ import annotations

import asyncio
import json
import math
import random
import sys
from pathlib import Path

import pytest

from app.engines import people
from app.services.people_chat import CannotDirect, carry_out, dress, read

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.eval_chat import check_result, clone_project, seed_project  # noqa: E402

CASES = json.loads((ROOT / "scripts" / "data" / "people_cases.json").read_text(encoding="utf-8"))


@pytest.fixture()
def scene(client):
    state = client.app.state
    return state, asyncio.run(seed_project(state.generation, state.store))


def test_there_are_twenty_different_commands():
    assert len(CASES) == len({case["message"] for case in CASES}) == 20


def test_every_command_does_what_it_says_without_the_local_ai(scene):
    state, base = scene
    failed = {}
    for case in CASES:
        project = clone_project(state.store, base)
        result = asyncio.run(state.generation.chat_edit(project["id"], case["message"]))
        errors = check_result(case, project, result["project"])
        if errors or result["engine"]["ai"] or not result["reply"]:
            failed[case["message"]] = errors or result["reply"]
    assert failed == {}


def test_a_new_name_works_in_later_messages_and_him_means_the_last_one(scene):
    state, base = scene

    def say(message):
        result = asyncio.run(state.generation.chat_edit(base["id"], message))
        everyone = {obj["label"]: obj for obj in result["project"]["preview"]["objects"] if obj["kind"] == "person"}
        return result, everyone

    result, everyone = say("Add a guard named Bruno by the house")
    assert result["reply"] == "Added Bruno by the house."
    assert [link["text"] for link in result["links"]] == ["Bruno"]
    _, everyone = say("Send him to the tree and back")
    assert everyone["Bruno"]["person"]["doing"] == "walk"
    _, everyone = say("Bruno, sit on the bench")
    assert everyone["Bruno"]["person"]["doing"] == "sit"
    # What he does is remembered when he is known by his work.
    _, everyone = say("Tell the guard to wave")
    assert everyone["Bruno"]["person"]["doing"] == "wave"
    result, _ = say("Remove Bruno")
    assert "Bruno" not in {obj["label"] for obj in result["project"]["preview"]["objects"]}


def test_it_says_so_when_a_place_or_a_person_is_not_there(scene):
    state, base = scene
    result = asyncio.run(state.generation.chat_edit(base["id"], "Send Mara to the lake"))
    assert result["changes"] == []
    assert result["reply"] == "There is no lake in this world."
    result = asyncio.run(state.generation.chat_edit(base["id"], "Send Mara to the moon"))
    assert "can't find the moon" in result["reply"]


def test_sentences_about_other_things_are_left_alone(scene):
    _, base = scene
    for message in (
        "Add a modern building 10 feet tall with white walls",
        "Add three streetlights",
        "Make it twice as tall",
        "Move the bench to the tree",
        "Paint the house red",
        "Make Mara dance",
        "Set the time of day to night",
        "Add a statue of a man",
        "What can people do?",
    ):
        assert read(message, base, None) is None, message


def test_nobody_is_put_inside_a_wall_or_another_person(scene):
    _, base = scene
    spots = []
    for command in carry_out(read("Add ten people by the house", base, None), base, None).batch.commands:
        x, _, z = command.position
        assert not (abs(x + 30) < 5.3 and abs(z) < 5.3)
        assert all(math.dist((x, z), spot) > 0.6 for spot in spots)
        spots.append((x, z))


def test_clothes_come_from_words_and_unknown_ones_are_refused():
    look, _ = people.new_person(random.Random(1), people.RURAL, "adult", "man")
    dressed = dress(look, "a long coat, a green hat, a red scarf, white hair and a moustache")
    assert (
        dressed.top,
        dressed.hat,
        dressed.hatColor,
        dressed.carries,
        dressed.trim,
        dressed.hair,
        dressed.beard,
    ) == ("coat", "fedora", "#4d7a4f", "scarf", "#ba3f3f", "#f2f0e8", "moustache")
    with pytest.raises(CannotDirect):
        dress(look, "a crown")


def test_the_local_ai_can_answer_with_directions(client, scene, tmp_path):
    from test_chat_edits import _prepare_model

    state, base = scene
    _prepare_model(
        client,
        tmp_path,
        [
            json.dumps(
                {
                    "commands": [
                        {
                            "type": "add_person",
                            "who": "guard",
                            "name": "Rolf",
                            "near": "the front door",
                            "doing": "walk",
                            "visit": ["the tree"],
                            "ends": "back",
                        },
                        {"type": "direct_person", "who": "Mara", "doing": "wave"},
                    ]
                }
            )
        ],
    )
    result = asyncio.run(
        state.generation.chat_edit(
            base["id"], "I'd love Rolf, a guard, pacing from the door to the tree while Mara greets him"
        )
    )
    assert result["engine"]["ai"]
    assert result["reply"] == "Added Rolf by the front door. Rolf walks to the tree and back in Play. Mara is waving."
    everyone = {obj["label"]: obj for obj in result["project"]["preview"]["objects"] if obj["kind"] == "person"}
    assert everyone["Rolf"]["person"]["route_ends"] == "back" and everyone["Mara"]["person"]["doing"] == "wave"


def test_a_pine_keeps_people_out_of_its_branches():
    """Its lowest branches hang at eye level, while other trees can be stood under."""
    tree = {"size": [6.0, 14.0, 6.0]}
    assert people.tree_width(tree | {"species": "pine"}) == pytest.approx(4.2)
    assert people.tree_width(tree | {"species": "broadleaf"}) == pytest.approx(1.2)
