"""A spell is put together from parts, and says what each does and to whom (#430)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.services.spell_chat import read, told
from app.services.spells import MOST_PARTS, Effect, Spell, complete, known_spells, with_spell

FIELD = {"long": 40.0, "wide": 8.0, "high": 5.0, "darkness": 0.7, "stays": 9.0, "blinds": True}


def test_a_spell_from_before_stays_exactly_as_it_was() -> None:
    saved = [
        {"id": "s1", "name": "Ice shards", "key": "q", "element": "ice", "way": "throw", "aim": "enemy", "count": 20,
         "damage": 6.0, "reach": 45.0, "cooldown": 5.0},
        {"id": "s2", "name": "Dark glass", "key": "c", "element": "dark", "way": "throw", "aim": "look", "count": 1,
         "damage": 0.0, "reach": 45.0, "cooldown": 5.0, "field": FIELD},
        {"id": "s3", "name": "Ghost ship", "key": "g", "element": "ghost", "way": "throw", "aim": "enemy", "count": 1,
         "damage": 100.0, "reach": 60.0, "cooldown": 8.0, "tall": 6.1, "speed": 13.0, "color": "#91ffed"},
    ]
    assert known_spells(saved) == saved


def test_two_parts_come_with_one_key_and_each_gets_what_it_needs() -> None:
    ask = Spell.model_validate({"element": "ice", "key": "q", "more": [
        {"element": "dark", "field": FIELD}, {"element": "fire", "count": 3, "after": 1.5}]})
    spells, made = with_spell([], ask)
    dark, fire = made["more"]
    assert dark == {"element": "dark", "way": "throw", "count": 1, "damage": 0.0, "field": FIELD}
    assert (fire["way"], fire["count"], fire["damage"], fire["after"]) == ("throw", 3, 40.0, 1.5)
    assert not {"id", "key", "name", "more"} & set(fire)
    # What a world keeps opens again as it is.
    assert known_spells(spells) == spells
    # A change that says nothing of the parts keeps them, and an empty list takes them away.
    kept = complete(Spell(id=made["id"], element="ice", count=5), spells)
    assert kept["more"] == made["more"] and kept["count"] == 5
    assert "more" not in complete(Spell(id=made["id"], element="ice", more=[]), spells)


def test_an_effect_says_whom_it_touches_and_only_what_it_can_do_to_them() -> None:
    ask = Spell(element="ice", does=[Effect(what="damage", much=12), Effect(what="heal", whom="you", much=3)])
    made = complete(ask, [])
    assert made["does"] == [{"what": "damage", "whom": "enemies", "much": 12.0, "lasts": 0.0},
                            {"what": "heal", "whom": "you", "much": 3.0, "lasts": 0.0}]
    # It goes when the spell becomes another kind, like its look.
    assert "does" in complete(Spell(id=made["id"], element="ice"), [made])
    assert "does" not in complete(Spell(id=made["id"], element="fire"), [made])
    for wrong in ({"what": "burn", "whom": "you"}, {"what": "shield"}, {"what": "slow", "much": 3},
                  {"what": "fly"}, {"what": "sleep", "whom": "you"}, {"what": "heal", "whom": "dragons"}):
        with pytest.raises(ValidationError):
            Effect.model_validate(wrong)


def test_one_press_sends_out_only_so_many_things() -> None:
    with pytest.raises(ValidationError):
        Spell.model_validate({"element": "ice", "more": [{"element": "fire"}] * MOST_PARTS})


EMPTY = {"preview": {"objects": [], "spells": []}}


@pytest.mark.parametrize(("message", "first", "more"), [
    ("Create an ice and fire spell with Q", ("ice", 12), [("fire", 5, None)]),
    ("Create a spell that throws 20 ice shards and 3 fireballs at the enemy with R", ("ice", 20), [("fire", 3, None)]),
    ("Create an ice spell with Q, then 5 fireballs fall from the sky", ("ice", 12), [("fire", 5, 1.5)]),
    ("An ice spell that lands 10 shards, and a ghost ship 8 meters tall hits the enemy two seconds later", ("ice", 10),
     [("ghost", 1, 2.0)]),
    ("create a spell on F that raises a field of dark glass 50 meters long and throws 12 ice shards", ("dark", 1),
     [("ice", 12, None)]),
    # A name, a color and how something looks are no second thing.
    ('Create a fire spell called "Ice and Fire" on X', ("fire", 5), []),
    ("Create a lightning storm spell and make it bright", ("lightning", 3), []),
    ("Create an ice spell with a cold wind and frozen shards", ("ice", 12), []),
])
def test_a_sentence_can_ask_for_several_things_at_once(message, first, more) -> None:
    made = complete(read(message, EMPTY).spell, [])
    assert (made["element"], made["count"]) == first
    assert [(part["element"], part["count"], part.get("after")) for part in made.get("more", [])] == more


def test_each_thing_keeps_its_own_color_and_the_key_is_said_once() -> None:
    made = complete(read("Create a fire spell with 4 green fireballs and purple lightning on Z", EMPTY).spell, [])
    assert made["key"] == "z" and made["look"]["color"] == "#5dff8a"
    assert made["more"][0]["look"]["color"] == "#b56bff"
    reply = told(made, new=True)
    assert "4 fireballs fly at the enemy" in reply and "With it, 3 lightning bolts strike the enemy" in reply


def test_things_are_added_to_a_spell_and_taken_out_again_in_the_chat() -> None:
    spells, ice = with_spell([], Spell(element="ice"))
    project = {"preview": {"objects": [], "spells": spells}, "chat_messages": [{"changes": [{"spell_id": ice["id"]}]}]}
    asked = read("make the ice spell also raise a field of dark glass 60 meters long", project)
    spells, made = with_spell(spells, asked.spell)
    assert made["count"] == 12 and made["more"][0]["field"]["long"] == 60
    project["preview"]["spells"] = spells
    spells, made = with_spell(spells, read("add 3 fireballs to it", project).spell)
    assert [part["element"] for part in made["more"]] == ["dark", "fire"]
    project["preview"]["spells"] = spells
    assert "no lightning in it" in read("remove the lightning from the ice spell", project).answer
    _, made = with_spell(spells, read("take the dark glass out of the ice spell", project).spell)
    assert [part["element"] for part in made["more"]] == ["fire"]


def _does(made) -> list[tuple]:
    return [(effect["what"], effect["whom"], effect["much"], effect["lasts"]) for effect in made.get("does", [])]


@pytest.mark.parametrize(("message", "does"), [
    # What the kind does by itself stays, and what is healed is the sum of all that land.
    ("Create a fire spell with R that heals me 30 when it hits",
     [("damage", "enemies", 24, 0), ("burn", "enemies", 1.92, 4), ("heal", "you", 6, 0)]),
    ("Create a lightning spell that stuns the enemy for 4 seconds",
     [("damage", "enemies", 40, 0), ("stop", "enemies", 0, 4)]),
    ("Create an ice spell with 20 shards and a shield of 60 for 10 seconds",
     [("damage", "enemies", 6, 0), ("slow", "enemies", 0.5, 0), ("shield", "you", 60, 10)]),
    ("make a field of dark glass 40 meters long that heals me 5 every second and slows enemies by 60%",
     [("blind", "enemies", 0, 0), ("heal", "you", 5, 0), ("slow", "enemies", 0.6, 0)]),
    # Nothing but healing: no enemy is touched.
    ("Create a spell that heals me 50", [("heal", "you", 50, 0)]),
    # Ice does that anyway.
    ("Create an ice spell that freezes the enemy", []),
    ("Create a slow ghost ship spell that hits the enemy", []),
])
def test_a_sentence_says_what_a_spell_does_and_to_whom(message, does) -> None:
    asked = read(message, EMPTY)
    made = complete(asked.spell, [])
    assert _does(made) == does
    if "50" in message:
        assert made["count"] == 1 and "heals you 50" in told(made, new=True) and "takes" not in told(made, new=True)


def test_effects_come_and_go_in_the_chat_and_damage_stays_one_number() -> None:
    spells, ice = with_spell([], Spell(element="ice"))
    project = {"preview": {"objects": [], "spells": spells}, "chat_messages": [{"changes": [{"spell_id": ice["id"]}]}]}
    for message, does in (
        ("make the ice spell throw 30 shards and heal me 60", ["damage", "slow", "heal"]),
        ("make it push enemies away", ["damage", "slow", "heal", "push"]),
        ("make it take 9 damage", ["damage", "slow", "heal", "push"]),
        ("remove the healing from the ice spell", ["damage", "slow", "push"]),
        ("remove the pushing from it", []),
    ):
        spells, ice = with_spell(spells, read(message, project).spell)
        project["preview"]["spells"] = spells
        assert [what for what, *_ in _does(ice)] == does, message
        assert ice["count"] == 30
        if does and "9" in message:
            assert ice["damage"] == 9 and ice["does"][0]["much"] == 9


def test_a_spell_for_allies_says_who_they_are() -> None:
    asked = read("Create a spell on T that heals my allies 30", EMPTY)
    made = complete(asked.spell, [])
    assert _does(made) == [("heal", "allies", 30, 0)]
    assert "make Mara my ally" in told(made, new=True)


@pytest.mark.parametrize(("sentence", "effect", "says"), [
    ("Create a fire spell with one fireball that pulls the enemy towards me",
     {"what": "pull", "whom": "enemies", "much": 14.0, "lasts": 0.0}, "pulls enemies closer"),
    ("Create a fire spell that puts enemies to sleep for 8 seconds",
     {"what": "sleep", "whom": "enemies", "much": 0.0, "lasts": 8.0}, "puts enemies to sleep for 8 seconds"),
    ("A lightning spell that makes the enemy fall asleep",
     {"what": "sleep", "whom": "enemies", "much": 0.0, "lasts": 6.0}, "puts enemies to sleep"),
])
def test_a_spell_pulls_and_puts_to_sleep(sentence: str, effect: dict, says: str) -> None:
    asked = read(sentence, {})
    assert asked and asked.spell and not asked.notes
    made = complete(asked.spell, [])
    assert effect in made["does"] and says in told(made, new=True)
