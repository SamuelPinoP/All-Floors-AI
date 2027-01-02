"""A field of dark glass that enemies can't see in (#431): from a sentence to what the world keeps."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.services.spell_chat import read, told
from app.services.spells import FieldShape, Spell, complete, known_spells

ASKED = ("Create a spell that creates a field that is a dark glass and covers 200 letters in straight line and "
         "inside the light does not get in as much so it is darkish. Enemies have darkened eyes and cannot see but "
         "allies have normal sight in the area of the spell")
EMPTY = {"preview": {"objects": [], "spells": []}}
DARK = {"id": "spell_1", "name": "Dark glass", "key": "r", "element": "dark", "way": "throw", "aim": "look", "count": 1,
        "damage": 0.0, "reach": 45.0, "cooldown": 5.0,
        "field": {"long": 200.0, "wide": 8.0, "high": 5.0, "darkness": 0.7, "stays": 12.0, "blinds": True}}
WITH_DARK = {"preview": {"objects": [], "spells": [DARK]}, "chat_messages": [{"changes": [{"spell_id": "spell_1"}]}]}


@pytest.mark.parametrize(("message", "wanted"), [
    (ASKED, {"long": 200, "darkness": 0.55, "blinds": True}),
    ("A field that is a dark glass and covers 200 meters in a straight line", {"long": 200}),
    ("Make a dark field spell on R that is 40 feet long, 10 meters wide and 6 m high, with darkness 80%, for "
     "20 seconds",
     {"long": 12.2, "wide": 10, "high": 6, "darkness": 0.8, "stays": 20}),
    ("create a wall of dark glass 100 m long where enemies can't see", {"long": 100}),
    ("make a pitch black field spell 1000 meters long", {"long": 300, "darkness": 0.95}),
])
def test_a_sentence_becomes_the_field_it_says(message, wanted):
    asked = read(message, EMPTY)
    assert asked and asked.spell and asked.spell.element == "dark"
    shape = complete(asked.spell, [])["field"]
    assert {name: shape[name] for name in wanted} == pytest.approx(wanted)


@pytest.mark.parametrize(("message", "wanted"), [
    ("make it darker", {"darkness": 0.85}),
    ("make it 100 meters long and 12 m wide", {"long": 100, "wide": 12}),
    ("set the darkness intensity to 40%", {"darkness": 0.4}),
    ("make the dark glass stay 30 seconds", {"stays": 30}),
    ("make the dark field lighter", {"darkness": 0.55}),
])
def test_a_field_changes_with_a_sentence(message, wanted):
    asked = read(message, WITH_DARK)
    assert asked and asked.spell and asked.spell.id == "spell_1" and asked.spell.field
    assert asked.spell.field.saved() == pytest.approx({**DARK["field"], **wanted})


@pytest.mark.parametrize("message", [
    "make the area darker", "add a dark glass building", "add a dark line of trees", "make it night"])
def test_sentences_about_the_world_are_left_alone(message):
    assert read(message, EMPTY) is None


def test_darkness_that_flies_is_said_to_be_missing():
    asked = read("make a shadow bolt that hits the enemy with F", EMPTY)
    assert asked and asked.spell is None and "can't fly" in asked.answer


@pytest.mark.parametrize("message", [
    "make a spell that turns the enemy into a frog",
    "Add a spell on T that makes my friends invisible",
])
def test_what_a_spell_cannot_be_yet_never_becomes_ice(message):
    asked = read(message, EMPTY)
    assert asked and asked.spell is None and "changed nothing" in asked.answer


def test_a_field_is_kept_and_told_in_full():
    assert known_spells([DARK]) == [DARK]
    said = told(DARK, new=True)
    assert "200 meters long" in said and "Enemies inside can't see" in said and "70%" in said


def test_only_what_can_fill_a_space_has_a_field():
    for element in ("stone", "ghost", "thing"):
        assert "field" not in complete(Spell(element=element, field=FieldShape()), [])
    assert complete(Spell(element="fire", field=FieldShape()), [])["field"] == FieldShape().saved()
    assert "field" not in complete(Spell(element="fire"), []), "it's thrown unless somebody asks for a field"
    assert complete(Spell(id="spell_1", element="dark"), [DARK])["field"] == DARK["field"]
    with pytest.raises(ValidationError):
        FieldShape(long=2000)
