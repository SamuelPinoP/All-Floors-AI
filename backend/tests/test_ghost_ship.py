"""A ghost ship from a sentence (#433)."""

import pytest

from app.services.spell_chat import read, told
from app.services.spells import Spell, complete, known_spells

EMPTY = {"preview": {"spells": [], "objects": []}, "chat_messages": []}


@pytest.mark.parametrize(("message", "tall", "key"), [
    ("The same spell creates a ghost ship and it hits the enemy, the ship is 20 feet tall", 6.1, "q"),
    ("Create a spell that creates a Ghost ships and it hits the enemy the ship is 20 feet tall", 6.1, "q"),
    ("make a spell on T: a phantom galleon 12 meters high sails at the target", 12, "t"),
    ("Add a ghost ship spell", 6, "q"),
    ("When I press G a ghost ship 10 meters tall rams the enemy", 10, "g"),
])
def test_a_sentence_makes_a_ship_as_tall_as_it_says(message, tall, key):
    asked = read(message, EMPTY)
    assert asked and asked.spell, asked
    spell = complete(asked.spell, [])
    assert (spell["element"], spell["key"], spell["count"]) == ("ghost", key, 1)
    assert spell["tall"] == pytest.approx(tall, abs=0.01)
    # Twenty feet are its height, not how far it goes.
    assert spell["reach"] == 45
    assert f"{spell['tall']:g} meters tall" in told(spell, new=True)


def test_a_ship_is_changed_by_name_and_kept():
    spell = complete(Spell(element="ghost", tall=6), [])
    world = {"preview": {"spells": [spell], "objects": []}, "chat_messages": []}
    taller = read("make the ghost ship 40 feet tall", world)
    assert taller and taller.spell and taller.spell.tall == pytest.approx(12.19)
    assert taller.spell.id == spell["id"]
    assert read("make the ship bigger", world).spell.tall == 9
    assert known_spells([spell]) == [spell]


def test_a_ghost_ship_in_the_world_is_no_spell():
    assert read("Add a ghost ship to the beach", EMPTY) is None


def test_a_ghost_that_is_no_ship_comes_as_somebody_who_fights():
    asked = read("create a spell that sends a ghost at the enemy", EMPTY)
    [effect] = asked.spell.does
    assert (effect.what, effect.helper.label, asked.spell.aim) == ("summon", "Ghost", "enemy")
    # Nobody can come as a ghost that there is no body for.
    asked = read("create a ghostly spell that hits the enemy", EMPTY)
    assert asked and asked.spell is None and "changed nothing" in asked.answer


def test_a_ship_is_as_fast_and_glows_as_somebody_says():
    made = complete(read("Create a red ghost ship on G that hits the enemy at 20 meters per second", EMPTY).spell, [])
    assert (made["speed"], made["color"], made["reach"]) == (20, "#ff4a3d", 45)
    assert "It glows red. It sails at 20 meters a second." in told(made, new=True)
    world = {"preview": {"spells": [made]}}
    slower = complete(read("make the ghost ship slower", world).spell, [made])
    assert (slower["speed"], slower["color"]) == (12.5, "#ff4a3d")
    blue = complete(read("make the ship #0044ff", world).spell, [made])
    assert (blue["speed"], blue["color"]) == (20, "#0044ff") and "It glows in #0044ff." in told(blue, new=False)
    capped = read("make the ghost ship sail at 300 mph", world)
    assert capped.spell.speed == 60 and "60 meters a second" in capped.notes[0]


def test_a_ship_that_nobody_said_more_about_stays_pale():
    made = complete(Spell(element="ghost"), [])
    assert (made["speed"], made["color"]) == (13, "#91ffed")
    assert "glows" not in told(made, new=True)
    # A world file from before had neither.
    assert known_spells([{name: made[name] for name in made if name not in ("speed", "color")}]) == [made]
