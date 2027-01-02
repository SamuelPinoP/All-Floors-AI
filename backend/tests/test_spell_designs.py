"""Several designs of one spell: made, asked for again, changed with words, picked, and undone (#483)."""

from __future__ import annotations

import asyncio
import random

import pytest

from app.services import spell_chat, spell_designs
from app.services.designs import NoDesign
from app.services.spells import PLAIN, Spell, known_spells, with_spell

EMPTY = {"preview": {"spells": [], "objects": []}}


def recipe(message: str) -> spell_designs.Recipe:
    asked = spell_chat.read(message, EMPTY)
    assert asked and asked.spell and asked.new, message
    return spell_designs.recipe_of(asked.spell, (), asked.free, about=asked.about)


def shape(design: dict) -> tuple:
    """Everything about a design that isn't its color or its sound."""
    spell = design["spell"]
    look = {part: value for part, value in (spell.get("look") or {}).items() if part in ("size", "speed", "trail")}
    return (spell["element"], spell.get("way"), spell.get("moves"), spell.get("count"), str(look),
            str(spell.get("field")), str(spell.get("more")), spell.get("tall"), spell.get("speed"))


@pytest.mark.parametrize("message", [
    "Create a spell", "Create an ice spell", "Create a fire spell", "Create a lightning spell",
    "Create an ice spell that with Q lands 20 ice shards on the enemy", "rain of 30 fireballs on G",
    "a field of dark glass that covers 50 meters, where enemies can't see",
    "Create a spell that sends a ghost ship 6 meters tall at the enemy", "a spell that heals me 20",
    "Create a spell that throws one huge fireball", "Create an ice spell in a spiral with 12 shards",
    "Create a spell: ice and then lightning", "Create a spell that freezes enemies for 3 seconds",
    "Make a lightning spell from the sky on R", "create a spell with ice shards out of the ground",
    "Create a ring of fire around the enemy on R", "Create a mist spell that hides me", "a dome of ice around me on Q",
    "Create a spell with a wall of lightning 20 meters long and 6 meters high",
    "Create a spell: a dome that heals me 20",
    "Create a spell that leaves a path of fire where I walk", "Create a spell that breathes fire",
    "Create a spell with a field of ice", "Create a spell: a ring of dark glass 30 meters across"])
@pytest.mark.parametrize("seed", [1, 2])
def test_four_designs_differ_in_shape_or_movement_and_keep_what_was_said(message, seed):
    asked = recipe(message)
    said, kept = list(asked.said), dict(asked.spell)
    made = spell_designs.fresh(asked, random.Random(seed))
    assert len(made) == 4
    assert len({design["name"] for design in made}) == 4 and all(design["differs"] for design in made)
    assert len({shape(design) for design in made}) == 4, "two never differ only in color"
    for design in made:
        spell = design["spell"]
        Spell.model_validate({**spell, "key": "q"})
        for part in ("count", "way", "moves", "damage", "element", "tall"):
            if part in said:
                assert spell.get(part, "fan") == kept[part], (design["name"], part)
        for part, value in (kept.get("look") or {}).items():
            if value != PLAIN[part]:
                assert spell["look"][part] == value
        assert spell.get("does") == kept.get("does"), "who is touched, and how"
        for part in ("key", "aim", "cooldown"):
            assert spell.get(part) == kept.get(part)


def test_the_first_one_is_what_everybody_expects_and_the_harm_stays_the_same():
    made = spell_designs.fresh(recipe("Create an ice spell"), random.Random(3))
    assert made[0]["name"] == "Ice volley" and made[0]["spell"]["count"] == 12
    for design in made:
        assert 100 <= design["spell"]["count"] * design["spell"]["damage"] <= 130
    ships = spell_designs.fresh(recipe("Create a spell with a ghost ship"), random.Random(3))
    for design in ships:
        spell = design["spell"]
        harm = sum(part["count"] * part["damage"] for part in [spell, *spell.get("more", [])])
        assert harm == pytest.approx(100, abs=1)


def test_others_are_others_and_an_answer_holds_for_what_comes_after():
    asked, rng = recipe("Create a fire spell on F"), random.Random(5)
    first = spell_designs.fresh(asked, rng)
    kept = {"rounds": [{"title": "First designs", "designs": first}]}
    others = spell_designs.another(asked, kept, None, None, rng)
    assert others["title"] == "Others" and not {d["name"] for d in first} & {d["name"] for d in others["designs"]}
    calm = spell_designs.another(asked, kept, None, "calm", rng)
    assert calm["title"] == "Calmer" and all(d["spell"]["look"]["loud"] < 1.3 for d in calm["designs"])
    assert all(d["spell"]["key"] == "f" for d in calm["designs"])
    with pytest.raises(NoDesign):
        spell_designs.another(asked, kept, None, "rm -rf", rng)
    with pytest.raises(NoDesign):
        spell_designs.another(asked, {"rounds": kept["rounds"] * 12}, None, None, rng)


@pytest.mark.parametrize("message", ["Create an ice spell",
                                     "a field of dark glass that covers 50 meters, where enemies can't see",
                                     "Create a spell with a ghost ship", "Create a lightning spell with 4 bolts"])
def test_more_like_one_changes_something_else_in_each(message):
    asked, rng = recipe(message), random.Random(7)
    liked = spell_designs.fresh(asked, rng)[1]
    more = spell_designs.another(asked, {"rounds": [{}]}, liked, None, rng)
    assert more["title"].startswith("More like ") and 3 <= len(more["designs"]) <= 4
    looks = {str({**design["spell"], "name": ""}) for design in [liked, *more["designs"]]}
    assert len(looks) == len(more["designs"]) + 1
    for design in more["designs"]:
        assert design["spell"].get("moves") == liked["spell"].get("moves")
        assert (design["spell"].get("look") or {}).get("color") is None


def test_dark_glass_has_others_too_when_all_its_forms_were_shown():
    asked, rng = recipe("a field of dark glass that covers 50 meters, where enemies can't see"), random.Random(2)
    first = spell_designs.fresh(asked, rng)
    others = spell_designs.fresh(asked, rng)
    assert {d["spell"]["field"]["long"] for d in [*first, *others]} == {50.0}
    assert len({str(d["spell"]["field"]) for d in [*first, *others]}) == 8


ICE = {"id": "spell_1", "name": "Ice shards", "key": "q", "element": "ice", "way": "throw", "aim": "enemy", "count": 12,
       "damage": 10.0, "reach": 45.0, "cooldown": 5.0}
WITH_ICE = {"preview": {"spells": [ICE], "objects": []}, "chat_messages": [{"changes": [{"spell_id": "spell_1"}]}]}


@pytest.mark.parametrize(("message", "moves", "way"), [
    ("Create a fire spell that bursts out of the ground", "rise", "throw"),
    ("An ice spell from all around the enemy", "around", "throw"),
    ("Create a lightning spell with bolts from every side", "around", "throw"),
    ("Create an ice spell on R where 20 shards come one after the other", "stream", None),
    ("Create a spell that rains 30 icicles in a spiral", "drill", "fall"),
    ("Create a fire spell that lobs 3 fireballs at the enemy", "lob", "throw"),
    ("Create an ice spell with 9 spears side by side", "row", None),
    ("Create an ice spell that lands 20 shards on the ground where I look", None, None),
    ("Create an ice spell with frost all around it", None, None)])
def test_how_it_moves_is_read_from_a_sentence(message, moves, way):
    asked = spell_chat.read(message, EMPTY)
    assert asked and asked.spell, message
    assert (asked.spell.moves, asked.spell.way) == (moves, way)
    assert not any("can't" in note for note in asked.notes), asked.notes


@pytest.mark.parametrize(("message", "moves"), [
    ("Make it go in a spiral", "drill"), ("Make them fly in a high arc", "lob"),
    ("Make the ice spell come out of the ground", "rise"), ("Let it come one after the other", "stream"),
    ("Make the ice spell fall from the sky in a spiral", "drill")])
def test_how_it_moves_changes_with_a_sentence_and_back(message, moves):
    asked = spell_chat.read(message, WITH_ICE)
    assert asked and asked.spell and asked.spell.id == "spell_1"
    _, made = with_spell([ICE], asked.spell)
    assert made["moves"] == moves and made["count"] == 12
    back = spell_chat.read("Make it fly in a fan", {**WITH_ICE, "preview": {"spells": [made], "objects": []}})
    assert "moves" not in with_spell([made], back.spell)[1]


def test_what_falls_from_the_sky_does_not_come_out_of_the_ground():
    _, made = with_spell([], Spell(element="ice", way="fall", moves="rise"))
    assert "moves" not in made
    assert known_spells([{**ICE, "moves": "around"}])[0]["moves"] == "around"


@pytest.mark.parametrize(("words", "form"), [
    ("made of standing shards", "shards"), ("that gets higher towards the end", "rising"),
    ("with an arched roof", "hall"), ("", "wall")])
def test_how_dark_glass_stands_is_read_too(words, form):
    asked = spell_chat.read(f"a field of dark glass {words} that covers 50 meters, where enemies can't see", EMPTY)
    assert asked.spell.field.form == form and asked.spell.field.long == 50
    assert not asked.notes


def project_of(client) -> dict:
    project = client.get("/api/projects").json()["projects"][0]
    return client.get(f"/api/projects/{project['id']}").json()


def say(client, project_id: str, message: str) -> dict:
    answer = client.post(f"/api/projects/{project_id}/chat/edits", json={"message": message})
    assert answer.status_code == 200, answer.text
    return answer.json()["project"]


def test_a_spell_is_offered_picked_in_one_step_and_undone(client):
    base = project_of(client)["id"]
    asked = say(client, base, "Create an ice spell that with Q lands 20 ice shards on the enemy")
    turn = asked["chat_messages"][-1]
    assert turn["designs"]["kind"] == "spell" and turn["designs"]["by"] == "rules" and not turn["changes"]
    assert not asked["preview"].get("spells"), "nothing is in the world until one is picked"
    assert "4 designs" in turn["reply"] and turn["designs"]["question"]["answers"]
    url = f"/api/projects/{base}/designs/{turn['id']}"
    more = client.post(f"{url}/more", json={"answer": "wild"}).json()["project"]["chat_messages"][-1]["designs"]
    assert [each["title"] for each in more["rounds"]] == ["First designs", "Wilder"]
    chosen = more["rounds"][1]["designs"][2]
    steps = len(asked["edit_history"]["entries"])
    done = client.post(f"{url}/pick", json={"design": chosen["id"], "play_from": [0, 0, 0]})
    assert done.status_code == 200, done.text
    world = done.json()["project"]
    (spell,) = world["preview"]["spells"]
    assert spell["key"] == "q" and spell["count"] == 20 and spell["name"] == chosen["name"]
    assert spell.get("moves", "fan") == chosen["spell"].get("moves", "fan")
    last = world["chat_messages"][-1]
    assert last["designs"]["picked"] == [chosen["id"]] and "then Q" in last["reply"]
    assert [change["spell_id"] for change in last["changes"] if change.get("spell_id")] == [spell["id"]]
    assert len(world["edit_history"]["entries"]) == steps + 1, "the spell and its enemy are one step"
    assert any((thing.get("parts") or {}).get("foe") for thing in world["preview"]["objects"])


def test_words_choose_and_change_the_designs(client):
    base = project_of(client)["id"]
    first = say(client, base, "Create a fire spell")["chat_messages"][-1]["designs"]
    green = say(client, base, "make them green")
    shown = green["chat_messages"][-1]["designs"]
    assert not green["preview"].get("spells") and shown["rounds"][-1]["title"] == "Make them green"
    assert [d["name"] for d in shown["rounds"][-1]["designs"]] == [d["name"] for d in first["rounds"][-1]["designs"]]
    assert all(d["spell"]["look"]["color"] == "#5dff8a" for d in shown["rounds"][-1]["designs"])
    heavy = say(client, base, "heavier")["chat_messages"][-1]["designs"]
    assert heavy["rounds"][-1]["title"] == "Heavier"
    assert all(d["spell"]["look"]["color"] == "#5dff8a" for d in heavy["rounds"][-1]["designs"]), "green stays said"
    done = say(client, base, "the second one")
    (spell,) = done["preview"]["spells"]
    assert spell["name"] == heavy["rounds"][-1]["designs"][1]["name"] and spell["key"] == "q"
    # Now that one is in the world, the next words are about that one.
    after = say(client, base, "make it blue")
    assert after["preview"]["spells"][0]["look"]["color"] == "#5aa8ff" and "designs" not in after["chat_messages"][-1]


def test_a_world_that_is_made_with_a_spell_has_it_at_once(client):
    state, project = client.app.state, project_of(client)
    prompt = "Create an ice spell that with Q lands 20 ice shards on the target enemy"
    made = asyncio.run(state.generation.with_its_spell(project, prompt))
    assert [spell["count"] for spell in made["preview"]["spells"]] == [20]
