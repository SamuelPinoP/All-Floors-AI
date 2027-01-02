"""Spells that call somebody to the player's side, and spells that take the player somewhere (#438)."""

from __future__ import annotations

import random
from typing import Any

import pytest
from pydantic import ValidationError

from app.services import spell_designs
from app.services.spell_chat import carry_out, read, read_change, told
from app.services.spell_helpers import MOST_HELPERS, STAYS, called, usual, whole
from app.services.spells import JUMPS, Effect, Spell, complete, known_spells

EMPTY: dict[str, Any] = {"preview": {"spells": [], "objects": []}, "chat_messages": []}


def made(message: str) -> dict[str, Any]:
    asked = read(message, EMPTY)
    assert asked and asked.spell, asked
    return complete(asked.spell, [])


def effect(spell: dict[str, Any], what: str = "summon") -> dict[str, Any]:
    return next(each for each in spell["does"] if each["what"] == what)


@pytest.mark.parametrize(
    ("message", "kind", "count", "lasts", "fights"),
    [
        ("Create a spell on F that summons a wolf", "wolf", 1, STAYS, "close"),
        ("a spell that calls two ice wolves with curved horns to my side for 30 seconds", "wolf", 2, 30, "close"),
        (
            "Create a spell that summons three skeleton archers that fight for me for a minute",
            "skeleton",
            3,
            60,
            "arrows",
        ),
        ("make a spell that raises the dead", "skeleton", 3, STAYS, "close"),
        ("Create a spell that summons a stone golem 4 meters tall", "golem", 1, STAYS, "close"),
        ("Create a spell that summons a ghost to help me", "wraith", 1, STAYS, "close"),
        ("summon a dragon that protects me for 45 seconds with key R", "dragon", 1, 45, "fire"),
        ("Create a spell that summons an army of knights with axes", "knight", 4, STAYS, "close"),
        ("a spell that summons my pet dog", "wolf", 1, STAYS, "close"),
    ],
)
def test_a_sentence_says_who_comes(message: str, kind: str, count: int, lasts: float, fights: str) -> None:
    spell = made(message)
    helps = effect(spell)
    helper = helps["helper"]
    assert (helper["look"]["kind"], helper["count"], helps["lasts"], helper["fights"]) == (kind, count, lasts, fights)
    assert helps["whom"] == "you"
    assert spell["aim"] == "look", "they come where the player looks"
    assert called(helper) in told(spell, new=True)


def test_what_they_look_like_is_what_was_said() -> None:
    helper = effect(made("Create a spell that summons a huge red bear with 500 health"))
    assert (helper["much"], helper["helper"]["label"], helper["helper"]["size"][1]) == (500, "Bear", 2.72)
    assert helper["helper"]["color"] == "#8f2a1f"
    horned = effect(made("a spell that calls two ice wolves with curved horns"))["helper"]
    assert horned["look"]["horns"] == "curved" and horned["look"]["iris"] == "#8fe6ff"
    assert effect(made("Create a spell that summons a golem 2.6 meters tall"))["helper"]["size"][1] == 2.6


def test_an_ice_wolf_comes_out_of_ice_and_hurts_nobody_by_coming() -> None:
    spell = made("a spell that calls two ice wolves")
    assert (spell["element"], spell["moves"]) == ("ice", "rise")
    assert [each["what"] for each in spell["does"]] == ["summon"]


def test_a_spell_that_hurts_can_call_somebody_as_well() -> None:
    spell = made("a spell that throws 10 fireballs and summons a hellhound")
    assert (spell["element"], spell["count"]) == ("fire", 10)
    assert [each["what"] for each in spell["does"]] == ["damage", "burn", "summon"]


@pytest.mark.parametrize(
    "message",
    [
        "Create a spell that calls a ghost ship",
        "Create a spell that summons 20 ice shards",
        "Create a spell that calls down lightning",
        "Create a lightning spell that jumps from one enemy to the next",
        "Create an ice spell that lands 20 shards on the enemy",
    ],
)
def test_what_is_only_thrown_calls_nobody_and_moves_nobody(message: str) -> None:
    assert not {"summon", "jump"} & {each["what"] for each in made(message).get("does", [])}


def test_one_without_a_body_is_named_with_the_closest() -> None:
    answer = read("Create a spell that summons a kraken", EMPTY).answer
    assert "no body for a kraken" in answer and "sea serpent" in answer and "changed nothing" in answer


@pytest.mark.parametrize(
    ("message", "much", "aim"),
    [
        ("Create a spell that teleports me where I look", JUMPS, "look"),
        ("a spell that lets me jump to where I look, up to 20 meters", JUMPS, "look"),
        ("Create a dash spell on C", JUMPS, "look"),
        ("a spell that takes me 30 feet forward", 9.1, "look"),
        ("a lightning spell that hits the enemy and teleports me to it", JUMPS, "enemy"),
        ("a spell that moves me to the spot I look at on Z and heals me 10", JUMPS, "look"),
    ],
)
def test_a_sentence_takes_the_player_there(message: str, much: float, aim: str) -> None:
    spell = made(message)
    jump = effect(spell, "jump")
    assert (jump["whom"], jump["much"], spell["aim"]) == ("you", much, aim)
    assert "takes you there" in told(spell, new=True)


def test_how_far_is_read() -> None:
    assert effect(made("Create a spell that lets me jump to where I look up to 25 meters"), "jump")["much"] == 25


def test_behind_an_enemy_is_said_to_be_in_front() -> None:
    assert "in front" in " ".join(read("Create an ice spell that teleports me behind the enemy", EMPTY).notes)


def test_dark_glass_says_that_it_cannot() -> None:
    asked = read("Create a spell with a field of dark glass that summons a wolf", EMPTY)
    assert "can't call anybody" in " ".join(asked.notes)
    assert not complete(asked.spell, []).get("does")


WOLF = made("Create a spell on F that summons a wolf")


def changed(message: str, spell: dict[str, Any] = WOLF, objects: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    project = {
        "preview": {"spells": [spell], "objects": objects or []},
        "chat_messages": [{"changes": [{"spell_id": spell["id"]}]}],
    }
    asked = read(message, project)
    assert asked and asked.spell, asked
    return complete(asked.spell, [spell])


def test_who_comes_is_changed_by_words() -> None:
    was = effect(WOLF)["helper"]
    assert effect(changed("make the wolf bigger"))["helper"]["size"][1] > was["size"][1]
    assert effect(changed("give the wolf curved horns"))["helper"]["look"]["horns"] == "curved"
    assert effect(changed("make the wolves red"))["helper"]["color"] != was["color"]
    assert effect(changed("give the helper 300 health"))["much"] == 300
    assert effect(changed("make the wolf stay for 40 seconds"))["lasts"] == 40
    assert effect(changed("call three of them"))["helper"]["count"] == 3
    assert effect(changed("make the spell call two wolves"))["helper"]["count"] == 2
    assert effect(changed("make the wolf breathe fire"))["helper"]["fights"] == "fire"
    bear = effect(changed("turn the wolf into a bear"))
    assert (bear["helper"]["label"], bear["helper"]["look"]["kind"]) == ("Bear", "bear")
    assert bear["much"] == usual("bear")["health"], "a bear is as tough as a bear"


def test_the_spell_itself_is_changed_by_words_about_the_spell() -> None:
    green = changed("make the wolf spell green")
    assert green["look"]["color"] == "#5dff8a" and green["does"] == WOLF["does"]
    assert changed("put the wolf spell on R")["key"] == "r"


def test_a_wolf_in_the_world_comes_before_one_of_a_spell() -> None:
    from app.services.pieces import creature_recipe

    wolf = {
        "id": "w1",
        "label": "Wolf",
        "size": [0.45, 0.95, 1.6],
        "color": "#9c9184",
        "asset": creature_recipe({"kind": "wolf"}),
        "parts": {"foe": {"health": 90}},
    }
    project = {"preview": {"spells": [WOLF], "objects": [wolf]}, "chat_messages": []}
    asked = read("make the wolf bigger", project)
    assert asked is None or asked.spell is None
    assert read("make the wolf of the spell bigger", project).spell


def test_a_helper_can_be_taken_out_again() -> None:
    fire = made("a spell that throws 10 fireballs and summons a hellhound")
    assert not changed("remove the hellhound from the spell", fire).get("does"), "what fire does by itself stays"
    project = {"preview": {"spells": [WOLF], "objects": []}, "chat_messages": []}
    assert "all that this spell does" in read("remove the wolf from the spell", project).answer


def test_four_designs_differ_in_how_somebody_comes_and_who() -> None:
    asked = read("Create a spell that summons a wolf", EMPTY)
    recipe = spell_designs.recipe_of(asked.spell, (), asked.free, asked.anybody)
    designs = spell_designs.fresh(recipe, random.Random(1))
    assert len(designs) == 4
    assert effect(designs[0]["spell"])["helper"]["count"] == 1, "the first is the one that was asked for"
    assert {effect(each["spell"])["helper"]["look"]["kind"] for each in designs} == {"wolf"}
    assert len({(each["spell"]["element"], each["spell"].get("moves"), each["spell"]["way"]) for each in designs}) == 4
    assert len({str(effect(each["spell"])["helper"]["size"]) for each in designs}) == 4
    assert all("wol" in each["differs"] and "{" not in each["differs"] for each in designs)
    assert all(each["spell"]["name"].startswith("Call ") for each in designs)
    more = spell_designs.alike(recipe, designs[1], random.Random(2))
    assert len(more) == 4 and len({each["name"] for each in more}) == 4


def test_what_was_said_about_them_holds_in_every_design() -> None:
    asked = read("Create a spell that summons three red bears with 500 health for 50 seconds", EMPTY)
    recipe = spell_designs.recipe_of(asked.spell, (), asked.free, asked.anybody)
    for design in spell_designs.fresh(recipe, random.Random(4)):
        helps = effect(design["spell"])
        assert (helps["much"], helps["lasts"], helps["helper"]["count"]) == (500, 50, 3)
        assert helps["helper"]["color"] == "#8f2a1f"


def test_nobody_named_gives_four_kinds() -> None:
    asked = read("Create a spell that summons a helper", EMPTY)
    assert asked.anybody
    recipe = spell_designs.recipe_of(asked.spell, (), asked.free, asked.anybody)
    kinds = [effect(each["spell"])["helper"]["look"]["kind"] for each in spell_designs.fresh(recipe, random.Random(1))]
    assert len(set(kinds)) == 4


def test_a_jump_comes_in_several_designs_too() -> None:
    asked = read("Create a spell that teleports me where I look", EMPTY)
    designs = spell_designs.fresh(spell_designs.recipe_of(asked.spell, (), asked.free), random.Random(1))
    assert len({each["spell"]["element"] for each in designs}) >= 3
    assert all([each["what"] for each in design["spell"]["does"]] == ["jump"] for design in designs)


def test_designs_are_changed_by_words_before_one_is_picked() -> None:
    asked = read("Create a spell that summons a wolf", EMPTY)
    recipe = spell_designs.recipe_of(asked.spell, (), asked.free, asked.anybody)
    kept = {"rounds": [{"designs": spell_designs.fresh(recipe, random.Random(1))}]}
    again = spell_designs.changed(recipe, kept, "make it red", read_change)
    assert again and all(effect(each["spell"])["helper"]["color"] != "#9c9184" for each in again["designs"])


def test_every_kind_can_be_called_and_comes_back_from_a_saved_world() -> None:
    from app.engines.creatures import KINDS

    for kind in [*KINDS, "golem", "wraith"]:
        helper, health = whole(
            Spell.model_validate({"does": [{"what": "summon", "helper": {"look": {"kind": kind}}}]}).does[0].helper
        )
        assert health > 0 and helper["speed"] >= 1 and helper["look"]["kind"] == kind
        spell = complete(Spell.model_validate({"does": [{"what": "summon", "helper": helper}]}), [])
        assert known_spells([spell]) == [spell]


def test_old_worlds_keep_their_effects_as_they_were() -> None:
    old = {"what": "heal", "whom": "you", "much": 20.0, "lasts": 0.0}
    assert Effect.model_validate(old).model_dump() == old


def test_what_makes_no_sense_is_refused() -> None:
    for wrong in (
        {"count": MOST_HELPERS + 1},
        {"speed": 99},
        {"fights": "poison"},
        {"look": {"kind": "wolf", "tail": 99}},
    ):
        with pytest.raises(ValidationError):
            Effect.model_validate({"what": "summon", "helper": wrong})
    assert Effect.model_validate({"what": "jump", "whom": "enemies"}).whom == "you"


def test_a_called_wolf_needs_an_enemy_like_any_other_spell() -> None:
    asked = read("Create a spell on F that summons a wolf", EMPTY)
    batch, reply = carry_out(
        asked,
        {"preview": {"spells": [], "objects": [], "buildings": [], "terrain": {"size_m": 100}, "water_features": []}},
        (0.0, 0.0, 0.0),
        None,
    )
    assert any(command.type == "set_spell" for command in batch.commands) and "wolf" in reply
