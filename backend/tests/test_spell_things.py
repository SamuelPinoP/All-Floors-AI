"""Any model as a spell (#434): which one a sentence names, its size, how it comes and what it's made of."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from app.engines.creatures import made as creature
from app.engines.creatures import sized
from app.services import spell_chat
from app.services.own_models import model_of, models_in
from app.services.pieces import PIECES
from app.services.spell_things import MOST, Thing, object_of, scaled, thing_of
from app.services.spells import Spell, complete, known_spells

DRAGON = {
    **object_of(PIECES["piece_bell"]),
    "id": "my_dragon",
    "label": "My dragon",
    "position": [30, 0, 0],
    "rotation": 0,
    "size": [6.0, 3.0, 8.0],
}
OWN = {
    "label": "Old statue",
    "kind": "prop",
    "category": "Your models",
    "size": [1.0, 2.5, 1.0],
    "recipe": {"archetype": "own_model", "params": {"model": "m" + "0a" * 12}, "materials": {"body": "#ffffff"}},
}


def world(*objects: dict, spells: list[dict] | None = None, library: dict | None = None) -> dict:
    return {
        "preview": {"objects": list(objects), "spells": spells or []},
        "chat_messages": [],
        "asset_library": library or {},
    }


def made(text: str, project: dict | None = None) -> dict:
    """The spell that a sentence makes, with everything it needs."""
    asked = spell_chat.read(text, project or world())
    assert asked and asked.spell, (text, asked and asked.answer)
    return complete(asked.spell, spell_chat.spells_of(project or world()))


@pytest.mark.parametrize(
    ("text", "label", "goes", "shown"),
    [
        ("A giant anvil falls on the enemy", "Anvil", "fall", "itself"),
        ("Create a spell that drops an anvil on the enemy", "Anvil", "fall", "itself"),
        ("a spell that throws a barrel at the enemy", "Barrel", "throw", "itself"),
        ("a spell that hits the enemy with a hammer", "War hammer", "throw", "itself"),
        ("make a spell that lets me throw an axe at the enemy", "Battle axe", "throw", "itself"),
        ("a spell where a house rises from the ground under the enemy", "Cottage", "rise", "itself"),
        ("a spell where a tree grows under the enemy", "Leafy tree", "rise", "itself"),
        ("drives a red car through the enemy", "Red car", "drive", "itself"),
        ("a spell that sends a ghostly car at the enemy", "Red car", "drive", "ghost"),
        ("a spell where a big bell rolls at the enemy", "Bell", "drive", "itself"),
        ("a spell where a wolf runs over the enemy", "Wolf", "drive", "itself"),
        ("a spell where a wolf tramples the enemy", "Wolf", "drive", "itself"),
        ("Create a spell on R where a bull charges at the enemy", "Bull", "drive", "itself"),
        ("a spell where a bear attacks the enemy", "Bear", "drive", "itself"),
        ("a spell on T where a stone tree falls on the enemy", "Leafy tree", "fall", "stone"),
        ("a spell where an ice sword flies at the enemy", "Sword", "throw", "ice"),
        ("a spell in which a flaming barrel rolls into the enemy", "Barrel", "drive", "fire"),
    ],
)
def test_a_sentence_names_a_model_and_how_it_comes(text: str, label: str, goes: str, shown: str) -> None:
    spell = made(text)
    assert spell["element"] == "thing"
    assert (spell["thing"]["label"], spell["thing"]["goes"], spell["thing"]["shown"]) == (label, goes, shown)


def test_nothing_that_was_understood_is_called_unknown() -> None:
    for text in (
        "a spell where a wolf tramples the enemy",
        "Create a spell on R where a bull charges at the enemy",
        "a spell where three wolves chase the enemy",
        "A giant anvil falls on the enemy",
    ):
        assert spell_chat.read(text, world()).notes == (), text


@pytest.mark.parametrize(
    ("text", "longest"),
    [
        ("a spell that drops a 5 meter anvil on the enemy", 5.0),
        ("Create a spell where a 10 foot tall ghostly bear runs at the enemy", 3.05),
        ("a spell where a skyscraper falls on the enemy", MOST),
    ],
)
def test_it_has_the_size_that_was_asked_for(text: str, longest: float) -> None:
    thing = made(text)["thing"]
    assert max(thing["size"]) == pytest.approx(longest, abs=0.05) or thing["size"][1] == pytest.approx(
        longest, abs=0.05
    )


def test_several_come_at_once_and_share_the_strength() -> None:
    one, three = made("a spell that throws a barrel at the enemy"), made("a spell where three wolves chase the enemy")
    assert three["count"] == 3
    assert three["damage"] * 3 == pytest.approx(one["damage"] * one["count"], rel=0.05)


def test_an_object_of_the_world_is_sent_as_it_looks() -> None:
    spell = made("my dragon flies at the golem", world(DRAGON))
    assert spell["thing"]["label"] == "My dragon"
    assert spell["thing"]["size"] == [6.0, 3.0, 8.0]
    assert spell["thing"]["body"]["asset"] == DRAGON["asset"]
    # It keeps working when the thing itself is gone: nothing in it points at the world.
    assert "my_dragon" not in json.dumps(spell)


def test_a_model_of_ones_own_goes_along_with_the_world() -> None:
    project = world(library={"old_statue": OWN})
    spell = made("a spell that drops the old statue on the enemy", project)
    name = model_of({"asset": spell["thing"]["body"]["asset"]})
    assert name == "m" + "0a" * 12
    assert models_in(world(spells=[spell])) == {name}


@pytest.mark.parametrize(
    ("text", "what", "near"),
    [
        ("a spell where a piano falls on the enemy", "a piano", "a crate"),
        ("Create a spell that throws a unicorn at the enemy", "a unicorn", "a deer"),
        ("a spell where a horse charges at the enemy", "a horse", "a deer"),
        ("a spell where an elephant stomps on the enemy", "an elephant", "a bull"),
        ("a spell that drops a pumpkin on the enemy", "a pumpkin", "a barrel"),
    ],
)
def test_a_model_that_is_missing_is_said_with_the_nearest_and_a_way_to_get_one(text: str, what: str, near: str) -> None:
    asked = spell_chat.read(text, world())
    assert asked and asked.spell is None and asked.answer
    assert f"I have no model of {what}" in asked.answer
    assert near in asked.answer and "from a picture" in asked.answer
    # What it suggests to say works.
    [again] = [part for part in asked.answer.split('"') if part.startswith("a spell")]
    assert made(again)["element"] == "thing"


@pytest.mark.parametrize(
    "text",
    [
        "Create an ice spell that with Q lands 20 ice shards on the target enemy",
        "Create a fire spell with 5 fireballs on F",
        "Create a spell with a ghost ship that shoots cannonballs at the enemy",
        "Create a spell on F that summons a wolf for 40 seconds",
        "a spell that throws rocks at the enemy",
    ],
)
def test_other_spells_stay_what_they_were(text: str) -> None:
    assert made(text)["element"] != "thing"


@pytest.mark.parametrize(
    "text",
    [
        "Add an anvil",
        "Put a red car next to the house",
        "Make the dragon bigger",
        "Add a wolf that attacks the golem",
        "Create a wolf that attacks the enemy",
        "Create a horse that attacks the enemy",
        "Add an anvil that falls on the enemy",
        # "A button" is no key.
        "make my dragon a button that opens the lift",
        "Drop my dragon to the ground",
        "Add a hammer on the crate",
    ],
)
def test_the_world_is_still_built_by_the_same_words(text: str) -> None:
    assert spell_chat.read(text, world(DRAGON)) is None


@pytest.mark.parametrize(
    ("text", "changed"),
    [
        ("Make the anvil fall from the sky", {"goes": "fall"}),
        ("Make it a ghost", {"shown": "ghost"}),
        ("Make it of stone", {"shown": "stone"}),
        ("Use a barrel instead", {"label": "Barrel", "goes": "throw"}),
        ("Drop a car instead of the anvil", {"label": "Red car", "goes": "fall"}),
        ("Turn the anvil into a bell", {"label": "Bell", "goes": "throw"}),
    ],
)
def test_it_can_be_changed_by_a_sentence(text: str, changed: dict) -> None:
    old = made("a spell that throws an anvil at the enemy") | {"id": "s1"}
    project = world(spells=[old])
    project["chat_messages"] = [{"changes": [{"spell_id": "s1"}]}]
    asked = spell_chat.read(text, project)
    assert asked and asked.spell, (text, asked and asked.answer)
    spell = complete(asked.spell, [old])
    assert spell["id"] == "s1"
    assert {name: spell["thing"][name] for name in changed} == changed
    if "label" not in changed:
        assert spell["thing"]["label"] == "Anvil"


def test_another_model_that_is_missing_leaves_the_spell_as_it_was() -> None:
    old = made("a spell that throws an anvil at the enemy") | {"id": "s1"}
    project = world(spells=[old])
    project["chat_messages"] = [{"changes": [{"spell_id": "s1"}]}]
    for text in ("Turn it into a piano", "Use a piano instead", "Throw a piano instead"):
        asked = spell_chat.read(text, project)
        assert asked and asked.spell is None and "I have no model of a piano" in asked.answer, text
    three = spell_chat.read("Throw 3 barrels instead", project).spell
    assert (three.thing.label, three.count) == ("Barrel", 3)


def test_it_grows_and_shrinks_in_its_own_shape() -> None:
    old = made("a spell that throws an anvil at the enemy") | {"id": "s1"}
    project = world(spells=[old])
    project["chat_messages"] = [{"changes": [{"spell_id": "s1"}]}]
    new = complete(spell_chat.read("Make it twice as big", project).spell, [old])
    for before, after in zip(old["thing"]["size"], new["thing"]["size"], strict=True):
        assert after == pytest.approx(before * 2, rel=0.01)


def test_a_house_that_is_made_small_keeps_the_size_it_was_built_in() -> None:
    house = thing_of(
        {"label": "House", "kind": "prop", "size": [8.0, 30.0, 80.0], "color": "#aabbcc", "accent": "#223344"}
    )
    assert max(house.size) == MOST and house.made == (8.0, 30.0, 80.0)
    saved = scaled(house, 0.1).saved()
    assert max(saved["size"]) == pytest.approx(4.0) and saved["made"] == [8.0, 30.0, 80.0]
    assert Thing.model_validate(saved).saved() == saved
    # One that was never scaled says it once.
    assert "made" not in thing_of({"label": "Box", "size": [1, 1, 1]}).saved()


@pytest.mark.parametrize(
    "thing",
    [
        {"size": [100, 1, 1]},
        {"size": [0, 1, 1]},
        {"made": [0, 1, 1]},
        {"goes": "teleport"},
        {"shown": "slime"},
        {"body": {"asset": {"archetype": "../secret"}}},
        {"body": {"asset": {"archetype": "anvil", "params": {"a": [1]}}}},
        {"body": {"color": "red"}},
    ],
)
def test_a_thing_that_cannot_be_is_refused(thing: dict) -> None:
    with pytest.raises(ValidationError):
        Thing.model_validate(thing)


def test_a_world_file_keeps_its_thing_spells() -> None:
    spell = made("a spell where a skyscraper falls on the enemy") | {"id": "s1"}
    [kept] = known_spells(json.loads(json.dumps([spell])))
    assert kept["thing"] == spell["thing"]


def test_a_creature_is_sent_with_its_own_look() -> None:
    params, colors = creature({"kind": "wolf"}, "#aa2211")
    wolf = {
        "id": "w1",
        "position": [0, 0, 0],
        "rotation": 0,
        "label": "Red wolf",
        "kind": "prop",
        "prop_kind": "creature",
        "color": colors["body"],
        "accent": colors["trim"],
        "size": sized("wolf", 1.2),
        "asset": {"archetype": "creature", "params": params, "materials": colors},
    }
    spell = made("a spell where my red wolf runs at the enemy", world(wolf))
    assert spell["thing"]["label"] == "Red wolf"
    assert spell["thing"]["body"]["asset"]["materials"] == colors


def test_a_spell_without_a_thing_to_send_gets_the_anvil() -> None:
    assert complete(Spell(element="thing"), [])["thing"]["label"] == "Anvil"
