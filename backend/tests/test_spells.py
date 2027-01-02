"""Spells and enemies: from a sentence to what the world keeps (#330, #331)."""

from __future__ import annotations

import json
import math

import pytest
from pydantic import ValidationError

from app.llm.edit_prompts import EDIT_RESPONSE_SCHEMA
from app.services.scene_edits import ChatEditProposal
from app.services.spell_chat import read, told
from app.services.spells import MAX_SPELLS, Spell, complete, known_spells, usual_damage, with_spell
from app.world_file import read_world, write_world

ASKED = "Create an ice spell that with Q lands 20 ice shards on the target enemy"
EMPTY = {"preview": {"objects": [], "spells": []}}
ICE = {"id": "spell_1", "name": "Ice shards", "key": "q", "element": "ice", "way": "throw", "aim": "enemy",
       "count": 20, "damage": 6.0, "reach": 45.0, "cooldown": 5.0}
WITH_ICE = {"preview": {"objects": [], "spells": [ICE]}}


@pytest.mark.parametrize(("message", "wanted"), [
    (ASKED, {"key": "q", "count": 20, "way": "throw", "aim": "enemy"}),
    ("Create an ice spell that with Q lands 20 ice chards on the target enemy.", {"key": "q", "count": 20}),
    ("create a ice spell that when i press q lands 20 ice shards on the targeted enemy", {"key": "q", "count": 20}),
    ("Make me a frost spell on R that throws thirty icicles at my target", {"key": "r", "count": 30}),
    ("add a freezing spell, key F, 8 shards, 50 damage each", {"key": "f", "count": 8, "damage": 50}),
    ("When I press X, 15 ice spikes should rain from the sky on the enemy", {"key": "x", "count": 15, "way": "fall"}),
    ("With Q, throw 20 ice shards at the enemy", {"key": "q", "count": 20}),
    ("Give the player an ice attack on the G key that hits the enemy with a dozen frozen spears",
     {"key": "g", "count": 12}),
    ("I want an ice spell", {"key": None, "count": 12}),
    ("Create an ice spell with Q that lands 500 shards doing 210 damage in total", {"count": 60, "damage": 3.5}),
    ("make an ice spell with 3 big shards that reaches 60 feet", {"count": 3, "reach": 18.3, "key": None}),
    ("can you create an ice spell that lands 20 shards on the enemy when I press the Q button?", {"key": "q"}),
    ("Create an ice spell that drops 20 ice shards where I look", {"aim": "look", "way": "fall"}),
    ("create an ice spell. Q lands 20 ice shards on the enemy, with 2 seconds cooldown", {"key": "q", "cooldown": 2}),
    ("Build a spell on 2 that sends 12 crystals", {"key": "2", "count": 12}),
    ('Create a spell called "Winter\'s Bite" on 1 with 40 shards of ice every 8 seconds',
     {"name": "Winter's Bite", "key": "1", "count": 40, "cooldown": 8}),
])
def test_a_sentence_becomes_the_spell_it_says(message, wanted):
    asked = read(message, EMPTY)
    assert asked and asked.spell and asked.spell.element == "ice"
    # A key that nobody named is given out later.
    said = {**complete(asked.spell, []), "key": asked.spell.key}
    assert {name: said[name] for name in wanted} == wanted


@pytest.mark.parametrize(("message", "wanted", "reply"), [
    ("Create a fire spell that throws 5 fireballs with R", {"element": "fire", "key": "r", "count": 5, "way": "throw"},
     "Press Play, then R: 5 fireballs fly at the enemy you aim at, and each takes 24 of its health. "
     "It keeps burning for a while."),
    ("A lightning spell on F that strikes the enemy three times",
     {"element": "lightning", "key": "f", "count": 3, "way": "fall"},
     "Press Play, then F: 3 lightning bolts strike the enemy you aim at from the sky, and each takes 40 of its health. "
     "It can't move for a moment after."),
    ("Make a spell on X that rains 12 meteors where I look",
     {"element": "fire", "key": "x", "count": 12, "way": "fall", "aim": "look"},
     "Press Play, then X: 12 fireballs fall from the sky where you look, and each takes 10 of its health."),
    ("add a thunder spell that shoots one bolt from my hands, key G",
     {"element": "lightning", "key": "g", "count": 1, "way": "throw"},
     "Press Play, then G: 1 lightning bolt strikes the enemy you aim at, and it takes 120 of its health. "
     "It can't move for a moment after."),
    ("When I press C, hurl flaming balls at the enemy", {"element": "fire", "key": "c", "count": 5}, None),
    ("I want a lightning spell", {"element": "lightning", "count": 3, "way": "fall", "name": "Lightning"}, None),
])
def test_fire_and_lightning_are_read_the_same_way(message, wanted, reply):
    asked = read(message, EMPTY)
    assert asked and asked.spell, asked
    made = complete(asked.spell, [])
    assert {name: made[name] for name in wanted} == wanted
    assert reply is None or told(made, new=True) == reply


def test_a_spell_turned_into_another_element_takes_its_ways():
    asked = read("Make the ice spell a lightning spell", {"preview": {"spells": [{**ICE, "count": 12, "damage": 10}]}})
    assert asked and asked.spell
    assert (asked.spell.element, asked.spell.name, asked.spell.way, asked.spell.count, asked.spell.damage) == (
        "lightning", "Lightning", "fall", 3, 40)
    # What somebody chose stays.
    asked = read("Turn the ice spell into fire", WITH_ICE)
    assert asked and asked.spell
    assert (asked.spell.element, asked.spell.name, asked.spell.count) == ("fire", "Fireballs", 20)


@pytest.mark.parametrize("message", [
    "Add a magic shop by the road", 'Add a sign that says "Ice spell shop"', "Add five coins", "Remove the rocks",
    "Add an ice cream stand", "Make it snow", "Add a wizard who casts ice spells", "Add 20 rocks by the river",
    "Add a crystal ball", "Make it rain", "Add a power line", "Add an attack helicopter", "Add a stone golem",
    "Drop 20 crates from the sky", "Create a frozen lake with 20 pine trees", "Make the building stronger",
    "Make it bigger", "Make the golem stronger",
])
def test_other_sentences_are_left_alone(message):
    assert read(message, EMPTY) is None
    assert read(message, WITH_ICE) is None


@pytest.mark.parametrize(("message", "wanted"), [
    ("Make the ice spell stronger", {"damage": 9}), ("Put the ice spell on R", {"key": "r"}),
    ("Change the spell to 40 shards", {"count": 40, "damage": 3}), ("make it 40 shards", {"count": 40}),
    ("Change the key of the ice spell to F", {"key": "f"}), ("make the spell on Q twice as strong", {"damage": 12}),
    ("rename the ice spell to Frost storm", {"name": "Frost storm"}), ("Change Q to 30 shards", {"count": 30}),
    ("Make the ice shards fall from the sky", {"way": "fall"}), ("make the spell on q use r", {"key": "r"}),
    ("Make the ice spell cast every 2 seconds", {"cooldown": 2}),
])
def test_a_spell_changes_with_a_sentence(message, wanted):
    asked = read(message, WITH_ICE)
    assert asked and asked.spell and asked.spell.id == "spell_1"
    left = {name: value for name, value in ICE.items() if name not in {*wanted, "damage", "count"}}
    assert {name: getattr(asked.spell, name) for name in {**left, **wanted}} == {**left, **wanted}


def test_nobody_is_asked_which_spell_they_mean():
    """The newest that fits is taken, and the answer says how to get another one (#535)."""
    first, second = {**ICE, "name": "Frost"}, {**ICE, "id": "s2", "key": "f", "name": "Hail"}
    third = {**ICE, "id": "s3", "key": "g", "name": "Frost nova"}
    three = {"preview": {"spells": [first, second, third]}}
    assert read("Make the Frost spell throw 5 shards", three).spell.id == "spell_1"
    assert read("Make the Frost nova spell throw 5 shards", three).spell.id == "s3"
    gone = read("Remove the Frost or the Hail spell", three)
    assert gone.remove == ("s2",)
    assert gone.notes == ('That is the newest that fits. Undo takes it back, and saying "Frost" means that one.',)
    assert len(read("Remove all ice spells", three).remove) == 3


@pytest.mark.parametrize(("message", "answer"), [
    ("Create an ice spell with W", "W walks forward in Play"),
    ("Create a poison spell with F", "I didn't make this poison spell."),
    ("Create a water spell with F", "I didn't make this water spell."),
    ("Create an ice spell with the left mouse button", "The mouse can't cast"),
    ("What spells do I have?", "Ice shards on Q."), ("Remove the fire spell", "no such spell"),
])
def test_what_it_cannot_do_is_said(message, answer):
    asked = read(message, WITH_ICE)
    assert asked and asked.spell is None and answer in asked.answer


def test_a_spell_keeps_to_what_play_can_show():
    for wrong in ({"key": "w"}, {"key": "?"}, {"count": 0}, {"count": 61}, {"element": "cheese"}, {"damage": -1}):
        with pytest.raises(ValidationError):
            Spell.model_validate(wrong)
    assert usual_damage(20) == 6 and usual_damage(1) == 120 and usual_damage(60) == 2


def test_a_new_spell_takes_over_its_key_and_there_is_an_end():
    spells, _ = with_spell([], Spell(key="q"))
    spells, second = with_spell(spells, Spell(key="q", count=3))
    assert spells == [second] and second["count"] == 3
    for _ in range(MAX_SPELLS - 1):
        spells, _ = with_spell(spells, Spell())
    assert len({spell["key"] for spell in spells}) == MAX_SPELLS
    with pytest.raises(ValueError, match="Remove one"):
        with_spell(spells, Spell(key="y"))


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    return client, client.get(f"/api/projects/{project['id']}").json()


def say(client, project, message, **more):
    response = client.post(f"/api/projects/{project['id']}/chat/edits", json={"message": message, **more})
    assert response.status_code == 200, response.text
    return response.json()


def choose(client, project, message, **more):
    """Says it, and picks the first of the designs that come."""
    said = say(client, project, message, **more)["project"]
    turn = said["chat_messages"][-1]
    assert (said["preview"].get("spells") or []) == (project["preview"].get("spells") or []), "nothing until the pick"
    body = {"design": turn["designs"]["rounds"][0]["designs"][0]["id"], **more}
    response = client.post(f"/api/projects/{project['id']}/designs/{turn['id']}/pick", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_his_sentence_makes_twenty_shards_on_q_and_an_enemy_to_land_them_on(world):
    client, project = world
    start = (10.0, -6.0, 0.7)
    result = choose(client, project, ASKED, play_from=start)
    preview = result["project"]["preview"]
    (spell,) = preview["spells"]
    assert (spell["element"], spell["key"], spell["count"], spell["aim"]) == ("ice", "q", 20, "enemy")
    assert "Press Play, then Q: 20 ice shards fly at the enemy" in result["reply"]
    golem = preview["objects"][-1]
    assert golem["prop_kind"] == "golem" and golem["parts"]["foe"]["health"] == 300
    # It stands ahead of the player, near enough to aim at, and looks back.
    dx, dz = golem["position"][0] - start[0], golem["position"][2] - start[1]
    assert 6 < math.hypot(dx, dz) < 40
    assert math.cos(golem["rotation_y"] - math.atan2(-dx, -dz)) > 0.99
    assert [link["object_ids"] for link in result["links"]] == [[golem["id"]]]
    # The next one has its enemy already.
    count = len(preview["objects"])
    again = choose(client, result["project"], "Add an ice spell on R")["project"]["preview"]
    assert len(again["objects"]) == count and [item["key"] for item in again["spells"]] == ["q", "r"]


def test_what_an_enemy_glows_in_and_sounds_like_stays_with_another_size(world):
    client, project = world
    world_now = say(client, project, "Add two golems")["project"]
    first, other = [each for each in world_now["preview"]["objects"] if (each.get("parts") or {}).get("foe")]
    edit = {"commands": [{"type": "update_object", "object_id": first["id"], "glow": "#5aa8ff"},
                         {"type": "update_object", "object_id": first["id"], "height": 6}]}
    answer = client.post(f"/api/projects/{project['id']}/edits", json=edit)
    assert answer.status_code == 200, answer.text
    now = {each["id"]: each for each in answer.json()["project"]["preview"]["objects"]}
    assert now[first["id"]]["asset"]["materials"]["glow"] == now[first["id"]]["accent"] == "#5aa8ff"
    assert now[first["id"]]["size"][1] == 6 and now[other["id"]]["accent"] == other["accent"]


def test_spells_are_undone_rebuilt_and_kept_in_world_files(world):
    client, project = world
    made = choose(client, project, ASKED)["project"]
    spells = made["preview"]["spells"]
    assert client.post(f"/api/projects/{project['id']}/rebuild").json()["preview"]["spells"] == spells
    undone = client.post(f"/api/projects/{project['id']}/edits/history/0").json()["preview"]
    assert not undone.get("spells") and len(undone["objects"]) == len(project["preview"]["objects"])
    redone = client.post(f"/api/projects/{project['id']}/edits/history/1").json()
    assert redone["preview"]["spells"] == spells
    opened, _ = read_world(write_world(redone))
    assert opened["preview"]["spells"] == spells
    changed = say(client, redone, "Make the ice spell stronger")
    assert changed["project"]["preview"]["spells"][0]["damage"] == 9
    gone = say(client, changed["project"], "Remove the ice spell")
    assert gone["reply"] == "Removed Ice volley on Q." and gone["project"]["preview"]["spells"] == []


def test_a_world_file_with_strange_spells_still_opens():
    assert known_spells([ICE, {"key": "w"}, 7, {"element": "cheese"}, {**ICE, "id": "x", "key": "r", "later": 1}]) == [
        ICE, {**ICE, "id": "x", "key": "r"}]
    assert known_spells("spells") == []


def test_what_stands_in_the_ground_cannot_be_an_enemy(world):
    client, project = world
    house = next(item for item in project["preview"]["objects"] if item["kind"] == "building")["id"]
    response = client.post(f"/api/projects/{project['id']}/edits", json={"commands": [
        {"type": "give_behaviour", "object_ids": [house], "behaviour": "enemy"}]})
    assert response.status_code == 422 and "can't be an enemy" in response.json()["detail"]


def test_the_chat_makes_an_enemy_of_a_thing_and_says_what_it_does(world):
    client, project = world
    say(client, project, "Add a crate")
    answer = say(client, project, "Make the crate an enemy that floats and throws stones")
    assert "an enemy: it floats and throws stones" in answer["reply"]
    (crate,) = [item for item in answer["project"]["preview"]["objects"] if (item.get("parts") or {}).get("foe")]
    assert crate["parts"]["foe"]["moves"] == "float" and crate["prop_kind"] == "crate"
    answer = say(client, project, "The crate is weak to ice")
    assert "fights" in answer["reply"] and "weak to ice" in answer["reply"]
    answer = say(client, project, "Stop the crate from attacking me")
    assert "leave you alone" in answer["reply"]
    assert not any((item.get("parts") or {}).get("foe") for item in answer["project"]["preview"]["objects"])


def test_a_new_enemy_comes_in_several_designs_and_one_step_undoes_it(world):
    client, project = world
    answer = say(client, project, "Add a blind monster that hears me and casts fire")
    turn = answer["project"]["chat_messages"][-1]
    assert answer["project"]["preview"]["objects"] == project["preview"]["objects"]
    assert turn["designs"]["kind"] == "enemy"
    first = turn["designs"]["rounds"][0]["designs"][0]
    # Another sentence changes all of them, and "the second one" picks.
    answer = say(client, project, "Make them red")
    shown = answer["project"]["chat_messages"][-1]["designs"]["rounds"][-1]["designs"]
    assert len(shown) == 4 and len({each["thing"]["color"] for each in shown}) == 1 != first["thing"]["color"]
    url = f"/api/projects/{project['id']}/designs/{answer['project']['chat_messages'][-1]['id']}"
    more = client.post(f"{url}/more", json={"answer": "heavy"})
    assert more.status_code == 200, more.text
    after = say(client, project, "the second one")["project"]
    (foe,) = [item for item in after["preview"]["objects"] if (item.get("parts") or {}).get("foe")]
    assert foe["parts"]["foe"]["attacks"] == [{"how": "cast", "element": "fire"}] and not foe["parts"]["foe"]["notice"]
    assert foe["asset"]["materials"]["body"] == foe["color"] and foe["asset"]["materials"]["glow"] == foe["accent"]
    steps = [len(each["edit_history"]["entries"]) for each in (answer["project"], after)]
    assert steps[1] == steps[0] + 1, "a pick is one step to undo"


@pytest.mark.parametrize(("message", "count"), [
    ("Add two golems", 2), ("add three stone golems", 3), ("Add 2 wraiths", 2)])
def test_the_chat_adds_enemies(world, message, count):
    client, project = world
    preview = say(client, project, message)["project"]["preview"]
    foes = [item for item in preview["objects"] if (item.get("parts") or {}).get("foe")]
    assert len(foes) == count


@pytest.mark.parametrize(("message", "count"), [("Add two enemies", 2), ("Add 3 enemies", 3)])
def test_enemies_without_a_name_come_as_designs_of_so_many(world, message, count):
    client, project = world
    turn = say(client, project, message)["project"]["chat_messages"][-1]
    offered = turn["designs"]["rounds"][-1]["designs"]
    assert len(offered) == 4 and f"{count} of them" in turn["reply"]
    answer = client.post(f"/api/projects/{project['id']}/designs/{turn['id']}/pick", json={"design": offered[0]["id"]})
    foes = [item for item in answer.json()["project"]["preview"]["objects"] if (item.get("parts") or {}).get("foe")]
    assert len(foes) == count and len({item["label"] for item in foes}) == 1


def test_a_new_world_that_begins_with_a_spell_has_it(client):
    project = client.post("/api/projects", json={"name": "Spells"}).json()
    response = client.post(f"/api/projects/{project['id']}/blueprint", json={"prompt": ASKED})
    assert response.status_code == 200, response.text
    assert response.json()["preview"]["spells"][0]["count"] == 20


def test_the_local_model_can_make_spells_too():
    assert "set_spell" in json.dumps(EDIT_RESPONSE_SCHEMA)
    made = ChatEditProposal.model_validate({"commands": [{"type": "set_spell", "spell": {"key": "F", "count": 12}}]})
    assert made.commands[0].spell.key == "f"
