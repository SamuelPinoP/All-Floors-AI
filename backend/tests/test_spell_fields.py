"""Spells that fill a space: a line, a wall, a ring, a dome, a cone or a path, of dark glass, ice, fire, lightning or
mist (#439)."""

from __future__ import annotations

import random
import re
from pathlib import Path
from typing import Any

import pytest

from app.services.spell_chat import read, told
from app.services.spell_designs import fresh, recipe_of
from app.services.spell_fields import measures, read_filled, read_shape
from app.services.spells import (
    A_SECOND, FILLS, ONLY_FILLS, SIZES, FieldShape, Spell, complete, usual_field, with_spell,
)

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"
SIDES = ("long", "wide", "high")


def world(*spells: dict[str, Any]) -> dict[str, Any]:
    last = [{"changes": [{"spell_id": spells[-1]["id"]}]}] if spells else []
    return {"preview": {"spells": list(spells), "objects": [], "terrain": {}}, "chat_messages": last}


def made(text: str, *spells: dict[str, Any]) -> dict[str, Any]:
    asked = read(text, world(*spells))
    assert asked is not None and asked.spell is not None, text
    return with_spell(list(spells), asked.spell)[1]


def outline(spell: dict[str, Any]) -> str:
    return spell["field"].get("outline", "line")


@pytest.mark.parametrize("fill", FILLS)
@pytest.mark.parametrize("shape", SIZES)
def test_a_sentence_that_names_a_shape_gets_it(fill: str, shape: str) -> None:
    spell = made(f"Create a spell with a {shape} of {FILLS[fill]} on R")
    assert (spell["element"], outline(spell), spell["key"]) == (fill, shape, "r")
    assert spell["damage"] == (0 if fill in ONLY_FILLS else A_SECOND)


@pytest.mark.parametrize(("said", "fill", "shape"), [
    ("Create an ice wall spell", "ice", "wall"),
    ("Create a spell that makes a circle of fire around me", "fire", "ring"),
    ("Create a spell that puts the enemy in a cage of lightning", "lightning", "dome"),
    ("Create a spell that breathes fire", "fire", "cone"), ("Create a spell: fog that hides us", "mist", "dome"),
    ("Create a spell that leaves fire where I walk", "fire", "path"),
    ("Create a spell that freezes the ground behind me as I walk", "ice", "path"),
    ("Create a spell with a field of dark glass", "dark", "line"),
    ("Create a spell of a strip of flames", "fire", "line"),
    ("Create a spell that raises an igloo of ice over me", "ice", "dome"),
])
def test_other_words_for_a_shape_are_understood(said: str, fill: str, shape: str) -> None:
    spell = made(said)
    assert (spell["element"], outline(spell)) == (fill, shape)


@pytest.mark.parametrize("said", [
    "Create an ice spell that throws a ring of fire balls", "Create a fire spell with a longer trail",
    "Create a spell that throws 20 ice shards at the enemy", "Create a lightning spell from the clouds",
])
def test_what_flies_stays_something_that_flies(said: str) -> None:
    assert "field" not in made(said)


@pytest.mark.parametrize(("said", "shape", "sizes"), [
    ("a ring of fire 20 meters across, 3 thick and 5 high", "ring", (20, 3, 5)),
    ("a ring of fire with a radius of 9 meters", "ring", (18, 2, 3)),
    ("a wall of ice 25 meters wide and 7 meters tall", "wall", (25, 1.5, 7)),
    ("a dome of mist 30 meters in diameter", "dome", (30, 2, 5)),
    ("a cone of fire 20 meters long and 16 meters wide", "cone", (20, 16, 4)),
    ("a line of lightning 40 meters long", "line", (40, 2.5, 3)),
    ("a wall of ice 30 feet long", "wall", (9.1, 1.5, 4)),
])
def test_the_size_that_was_said_is_the_size_it_gets(said: str, shape: str, sizes: tuple[float, ...]) -> None:
    spell = made(f"Create a spell with {said}")
    assert outline(spell) == shape
    assert tuple(spell["field"][side] for side in SIDES) == sizes


def test_a_size_past_what_one_can_be_is_brought_back_and_said() -> None:
    asked = read("Create a spell with a ring of ice 900 meters across", world())
    assert asked and asked.spell and asked.spell.field
    assert asked.spell.field.long == SIZES["ring"]["long"][1]
    assert any("as far as that goes" in note for note in asked.notes)


@pytest.mark.parametrize(("said", "at", "aim"), [
    ("a ring of fire around the enemy", "aim", "enemy"), ("a ring of fire around me", None, "look"),
    ("a wall of ice where I look", "aim", "look"), ("a dome of ice that traps the enemy", "aim", "enemy"),
])
def test_it_stands_where_the_sentence_says(said: str, at: str | None, aim: str) -> None:
    spell = made(f"Create a spell with {said}")
    assert (spell["field"].get("at"), spell["aim"]) == (at, aim)


@pytest.mark.parametrize(("said", "before", "after"), [
    ("make it bigger", ("fire", "ring"), {"long": 18, "wide": 2, "high": 4.5}),
    ("make the ring twice as wide", ("fire", "ring"), {"long": 24, "wide": 2, "high": 3}),
    ("make it thicker", ("ice", "wall"), {"long": 12, "wide": 2.2, "high": 4}),
    ("make it 9 meters high", ("ice", "wall"), {"long": 12, "wide": 1.5, "high": 9}),
    ("make the cone narrower", ("fire", "cone"), {"long": 14, "wide": 8, "high": 4}),
])
def test_a_shape_can_be_made_larger_and_smaller_by_chat(
    said: str, before: tuple[str, str], after: dict[str, float]
) -> None:
    fill, shape = before
    old = complete(Spell(element=fill, field=FieldShape.model_validate(usual_field(fill, shape))), [])  # type: ignore[arg-type]
    new = made(said, old)
    assert new["id"] == old["id"]
    assert {side: new["field"][side] for side in SIDES} == after
    assert {**old, "field": 0, "casts": 0} == {**new, "field": 0, "casts": 0}


def test_one_becomes_another_shape_or_is_filled_with_something_else() -> None:
    ring = made("Create a spell with a ring of fire 20 meters across on R")
    dome = made("make it a dome", ring)
    assert (dome["element"], outline(dome), dome["name"]) == ("fire", "dome", "Dome of fire")
    assert (dome["field"]["long"], dome["field"]["high"]) == (20, 10)
    ice = made("make it of ice", dome)
    assert (ice["element"], outline(ice), ice["name"]) == ("ice", "dome", "Dome of ice")
    there = made("put it around the enemy", ice)
    assert (there["field"]["at"], there["aim"]) == ("aim", "enemy")
    longer = made("make it stay for 30 seconds", there)
    assert longer["field"]["stays"] == 30


def test_a_name_that_somebody_gave_stays() -> None:
    ring = {**made("Create a spell with a ring of fire"), "name": "Hot feet"}
    assert made("make it a dome", ring)["name"] == "Hot feet"


def test_mist_hides_and_dark_glass_stays_as_it_was() -> None:
    mist = made("Create a spell with thick mist")
    assert mist["field"]["blinds"] and mist["field"]["darkness"] == 0.95 and mist["damage"] == 0
    # Worlds from before there were other shapes say no outline, and nothing is added to them.
    old = {"long": 200, "wide": 8, "high": 5, "darkness": 0.7, "stays": 12, "blinds": True}
    shape = FieldShape.model_validate(old)
    assert shape.outline == "line" and shape.at is None
    assert set(shape.saved()) <= {*old, "form"}


def test_what_it_says_it_did_is_what_it_did() -> None:
    def says(text: str) -> str:
        asked = read(text, world())
        assert asked and asked.spell
        return told(with_spell([], asked.spell)[1], new=True, notes=asked.notes)

    ring = says("Create a spell with a ring of fire 20 meters across around the enemy")
    assert "a ring of fire flares up around the enemy you aim at" in ring and "20 meters across" in ring
    assert "15 health each second" in ring
    assert "Nobody who walks gets through it" in says("Create a spell with a wall of ice")
    assert "can't see" in says("Create a spell with a dome of mist")
    assert "wherever you walk" in says("Create a spell that leaves fire where I walk")


@pytest.mark.parametrize("shape", SIZES)
def test_no_shape_is_smaller_or_larger_than_it_can_be(shape: str) -> None:
    for side, (least, most, usual) in SIZES[shape].items():
        assert least <= usual <= most
        for wrong in (least / 2, most * 2):
            with pytest.raises(ValueError):
                FieldShape.model_validate({"outline": shape, side: wrong})


def test_a_ring_is_no_thicker_than_from_its_edge_to_its_middle() -> None:
    assert FieldShape(outline="ring", long=10, wide=9, high=3).wide == 5


def test_the_studio_measures_them_the_same_way() -> None:
    """Both halves keep the sizes, since a game runs without the server."""
    source = (FRONTEND / "engine" / "fields.ts").read_text(encoding="utf-8")
    table = re.search(r"export const SIZES[^=]*= \{(.*?)\n\};", source, re.S)
    assert table
    theirs = {name: {side: tuple(float(n) for n in re.search(rf"{side}: \[([^\]]*)\]", row)[1].split(","))  # type: ignore[index]
                     for side in SIDES}
              for name, row in re.findall(r"(\w+): \{([^}]*)\}", table[1])}
    assert theirs == {name: {side: tuple(map(float, sizes)) for side, sizes in row.items()}
                      for name, row in SIZES.items()}


def test_every_design_of_a_space_fills_one_and_says_how_large_it_is() -> None:
    for sentence, fill, shape in (("Create a spell with a ring of fire", "fire", "ring"),
                                  ("Create a spell with a field of ice", "ice", None)):
        asked = read(sentence, world())
        assert asked and asked.spell
        shown = fresh(recipe_of(asked.spell, (), asked.free, about=asked.about), random.Random(5))
        assert len(shown) == 4
        assert len({(str(one["spell"]["field"]), str(one["spell"].get("look")), str(one["spell"].get("more")))
                    for one in shown}) == len(shown)
        assert shown[0]["spell"]["element"] == fill
        for one in shown:
            assert one["spell"].get("field"), one["name"]
            assert measures(one["spell"]["field"]) in one["differs"]
            assert shape is None or outline(one["spell"]) == shape


def test_a_plain_color_or_size_word_isnt_a_change() -> None:
    said, _, _ = read_shape("a tall wall", "wall", "ice", usual_field("ice", "wall"))
    assert said == {}
    filled = read_filled("a field of purple glass")
    assert filled and filled.of == "dark" and "purple" in filled.rest
