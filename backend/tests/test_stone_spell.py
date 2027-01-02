"""Rocks that tear out of the ground and throw an enemy back (#411)."""

from __future__ import annotations

import random
from typing import Any

import pytest

from app.engines.game_export import sounds_in
from app.services.enemy_words import foe_in_words, foe_of
from app.services.spell_chat import read, told
from app.services.spell_designs import fresh, recipe_of
from app.services.spell_effects import KNOCK, usual_effects
from app.services.spells import complete

EMPTY: dict[str, Any] = {"preview": {"spells": [], "objects": []}}


def made(sentence: str) -> dict[str, Any]:
    asked = read(sentence, EMPTY)
    assert asked is not None and asked.spell is not None, asked
    return complete(asked.spell, [])


@pytest.mark.parametrize("sentence", [
    "Create a stone spell that throws 6 rocks with T",
    "Create a spell that throws 6 rocks with T",
    "Create a spell on T that rips six rocks out of the ground and throws them at the enemy",
    "An earth spell on T that hurls 6 boulders at the enemy",
])
def test_a_sentence_makes_six_rocks_on_t(sentence: str) -> None:
    spell = made(sentence)
    assert (spell["element"], spell["count"], spell["key"], spell["way"]) == ("stone", 6, "t", "throw")
    assert "moves" not in spell, "rocks come out of the ground without being told to"
    says = told(spell, new=True)
    assert "6 rocks fly at the enemy you aim at" in says and says.endswith("Each hit makes it stagger back.")


def test_a_rock_spell_has_as_many_rocks_as_usual_and_one_boulder_is_one() -> None:
    assert made("Create a rock spell with F")["count"] == 6
    boulder = made("A spell with one huge boulder that falls from the sky")
    assert (boulder["count"], boulder["way"]) == (1, "fall")


def test_rocks_come_up_under_the_enemy_only_when_that_is_said() -> None:
    assert made("A stone spell that makes rocks rise out of the ground under the enemy")["moves"] == "rise"


def test_stone_goes_with_the_other_kinds_and_can_be_painted() -> None:
    spell = made("Create a stone and ice spell with Q")
    assert [spell["element"], *(part["element"] for part in spell["more"])] == ["stone", "ice"]
    asked = read("Create a stone spell with black rocks", EMPTY)
    assert asked and asked.spell and asked.spell.look and asked.spell.look.color, "light can't be black, but rock can"
    assert not asked.notes


@pytest.mark.parametrize("sentence", [
    "Create a fire spell that hits the stone golem", "Make a lightning spell that strikes the rock wall"])
def test_what_is_only_made_of_stone_adds_no_rocks(sentence: str) -> None:
    spell = made(sentence)
    assert spell["element"] in ("fire", "lightning") and "more" not in spell


def test_what_rocks_do_by_themselves_can_be_changed_one_by_one() -> None:
    hits, push = usual_effects(made("Create a stone spell"))
    assert (hits["what"], push["what"], push["much"]) == ("damage", "push", KNOCK)


def test_four_designs_of_rocks_go_four_ways() -> None:
    asked = read("Create a stone spell with T", EMPTY)
    assert asked and asked.spell
    recipe = recipe_of(asked.spell)
    first, second = fresh(recipe, random.Random(4)), fresh(recipe, random.Random(5))
    assert first[0]["name"] == "Rocks" and len(first) == len(second) == 4
    spells = [design["spell"] for design in first + second]
    ways = {(spell.get("moves"), spell["way"], spell["count"]) for spell in spells}
    assert len(ways) == 8 and all(spell["element"] == "stone" for spell in spells)
    # Nothing that is said about rocks is about their light.
    assert not any("light" in design["differs"] or "bright" in design["differs"] for design in first + second)


def test_an_enemy_casts_rocks_when_told_to_and_throws_stones_as_before() -> None:
    foe = foe_of("casts four stones in a high arc and is weak to fire")
    assert foe["attacks"] == [{"how": "cast", "element": "stone", "count": 4, "moves": "lob"}]
    assert foe["weak"] == ["fire"] and "casts stone" in foe_in_words(foe)
    foe = foe_of("throws stones and is weak to stone")
    assert foe["attacks"] == [{"how": "throw"}] and foe["weak"] == ["stone"]


def test_a_game_takes_the_sounds_that_rocks_make_along(tmp_path) -> None:
    for name in ("golem-slam.mp3", "ice-hit.mp3", "knock-stone.mp3"):
        (tmp_path / name).write_bytes(b"")
    world = {"objects": [], "spells": [{"element": "stone"}]}
    assert "golem-slam.mp3" in sounds_in(world, tmp_path)
    assert "golem-slam.mp3" not in sounds_in({**world, "spells": [{"element": "ice"}]}, tmp_path)
