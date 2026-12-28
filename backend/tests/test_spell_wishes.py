"""What a sentence asks of a spell is in the spell or named in the answer (#436)."""

from __future__ import annotations

import pytest

from app.services.spell_chat import read

EMPTY = {"preview": {"spells": []}}
ICE = {"id": "s1", "name": "Ice shards", "key": "q", "element": "ice", "way": "throw", "aim": "enemy", "count": 12,
       "damage": 10, "reach": 45, "cooldown": 5}


@pytest.mark.parametrize(("message", "element", "says", "nearest"), [
    ("Create an ice spell that lands 20 shards on the enemy and makes the enemies fight each other", "ice",
     "turn enemies against each other", "can't see you"),
    ("Create a fire spell with R that heals me when it hits", "fire", "heal anybody", "how much health it takes"),
    ("Make a lightning spell that jumps from one enemy to the next", "lightning", "jump from one enemy",
     "as many as 60"),
    ("Create an ice spell that knocks the enemy back", "ice", "push or pull", "enough ice freezes one"),
    ("Create a fire spell that explodes on impact and hurts everyone nearby", "fire", "blow up", "hurts what it hits"),
    ("Create an ice spell on F that summons three wolves", "ice", "call creatures", "a ghost ship"),
    ("Create a dark spell with a field of purple glass", "dark", "take another color", "can shine in any color"),
    ("Create a fire spell that slows the enemy", "fire", "slow anybody", "Ice does"),
    ("Create an icy fire spell with Q", "ice", "has no fire", "ice and fire"),
    ("Create an ice spell with Q made of stone", "ice", "has no stone", "can't be that yet"),
    ("Create an ice spell that teleports me behind the enemy", "ice", "what you can do yourself", "dark glass"),
    ("Create a fire spell that costs 20 mana", "fire", "paid for", "every 10 seconds"),
    ("Create an ice spell in a spiral around me", "ice", "take that shape", "fall from the sky"),
    ("Create a fire spell that chases the enemy and sings a song", "fire", '"sings", "song"', "how hard they hit"),
    ("Create a spell with a ghost ship that shoots cannonballs at the enemy", "ghost", '"cannonballs"',
     "how tall and fast it is"),
])
def test_what_a_spell_cannot_do_is_named_with_the_nearest_thing(message, element, says, nearest) -> None:
    asked = read(message, EMPTY)
    assert asked.spell.element == element, "the rest of the sentence is still made"
    notes = " ".join(asked.notes)
    assert says in notes and nearest in notes


@pytest.mark.parametrize("message", [
    "Create an ice spell that freezes the enemy",
    "Create a powerful ice spell with 30 sharp shards that rain from the sky on Q every 10 seconds",
    "Create a lightning spell that stuns the enemy",
    "make me a cool fire spell called Dragon Breath that shoots 12 fireballs from my hand and does 300 damage in total",
    "Create an ice spell for my daughter, please",
    "I want an ice spell that when I press Q throws a lot of big ice spikes at whoever I'm looking at",
    "Create a ghost ship spell that rises out of the sea and rams the enemy, 12 meters tall",
    "Create a dark field that covers 50 meters where enemies can't see and my allies can",
])
def test_nothing_is_said_when_nothing_is_missing(message) -> None:
    assert read(message, EMPTY).notes == ()


def test_several_missing_things_share_one_sentence() -> None:
    notes = read("Create an ice spell that shields me and pushes enemies away", EMPTY).notes
    assert notes == ("A spell can't protect anybody or push or pull enemies yet, so I left that out. A field of dark "
                     "glass is the nearest: enemies inside it can't see you.",)


def test_a_field_of_dark_glass_is_not_offered_to_somebody_who_makes_one() -> None:
    notes = read("Create a dark field where enemies can't see that shields my allies", EMPTY).notes
    assert notes == ("A spell can't protect anybody yet, so I left that out.",)


def test_a_spell_that_is_nothing_else_changes_nothing() -> None:
    asked = read("Create a spell that makes the enemies fight each other", EMPTY)
    assert asked.spell is None and "so I changed nothing" in asked.answer and "dark glass" in asked.answer


def test_a_change_names_what_is_missing_too() -> None:
    asked = read("Make the ice spell throw 30 shards and heal me", {"preview": {"spells": [ICE]}})
    assert asked.spell.count == 30 and "heal anybody" in asked.notes[-1]
