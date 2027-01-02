"""How a spell looks and sounds: said in a sentence, kept in the world, and kept for other worlds (#440)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.spell_chat import carry_out, read, told
from app.services.spells import Spell, complete, known_spells, with_spell

EMPTY = {"preview": {"objects": [], "spells": []}}
LOOK = {"color": None, "bright": 1.0, "size": 1.0, "speed": 1.0, "trail": 1.0, "light": 1.0, "loud": 1.0, "pitch": 1.0}


def world(*elements: str, look: dict | None = None, recent: bool = True) -> dict:
    spells: list = []
    for element in elements:
        spells, made = with_spell(spells, Spell.model_validate({"element": element, "look": {**LOOK, **(look or {})}}))
    about = [{"changes": [{"spell_id": spells[-1]["id"]}]}] if recent else []
    return {"preview": {"objects": [], "spells": spells}, "chat_messages": about}


def changed(message: str, project: dict) -> dict:
    """What a sentence changes in a look."""
    asked = read(message, project)
    assert asked and asked.spell, asked
    old = next(spell for spell in project["preview"]["spells"] if spell["id"] == asked.spell.id)
    was, now = {**LOOK, **(old.get("look") or {})}, {**LOOK, **(complete(asked.spell, [old]).get("look") or {})}
    return {part: now[part] for part in LOOK if now[part] != was[part]}


@pytest.mark.parametrize(("message", "element", "look"), [
    ("Create a dark green fire spell with 12 balls on R", "fire", {"color": "#00bf35"}),
    ("Make a purple lightning spell with 8 bolts", "lightning", {"color": "#b56bff"}),
    ("Create an ice spell that throws 20 huge red shards at the enemy with Q", "ice",
     {"color": "#ff4a3d", "size": 1.8}),
    ("Create a light blue ice spell", "ice", {"color": "#acd3ff"}),
    ("Create a silent ice spell without a trail", "ice", {"loud": 0.0, "trail": 0.0}),
    ("create a spell of green fire that lights up the ground", "fire", {"color": "#5dff8a", "light": 1.7}),
    ("Create a fire spell twice as bright and twice as loud", "fire", {"bright": 2.0, "loud": 2.0}),
    ('create an ice spell with "T" that lands 8 gold shards', "ice", {"color": "#ffd25a"}),
    ("create a bright pink ice spell called Green Death", "ice", {"color": "#ff7ad1"}),
    # What a kind looks like by itself, somebody else's color, a name, and what it does to others ask for nothing.
    ("Create a blue ice spell with 20 shards", "ice", None),
    ("Create an ice spell that hits the red golem with 5 shards", "ice", None),
    ('Create a fire spell called "Purple Rain"', "fire", None),
    ("Create an ice spell that makes enemies slower", "ice", None),
    ("Create a fire spell with big damage", "fire", None),
])
def test_a_new_spell_looks_the_way_it_is_told(message, element, look) -> None:
    asked = read(message, EMPTY)
    assert asked and asked.spell and asked.spell.element == element
    assert complete(asked.spell, []).get("look") == ({**LOOK, **look} if look else None)


@pytest.mark.parametrize(("message", "change"), [
    ("make it green", {"color": "#5dff8a"}),
    ("make the ice spell dark green", {"color": "#00bf35"}),
    ("make it slower and heavier", {"size": 1.25, "speed": 0.48, "loud": 1.25, "pitch": 0.8}),
    ("make it bigger", {"size": 1.5}),
    ("make it a bit brighter", {"bright": 1.24}),
    ("make it brighter and louder", {"bright": 1.6, "loud": 1.6}),
    ("make the ice spell fly faster", {"speed": 1.6}),
    ("change the color of the ice spell to purple", {"color": "#b56bff"}),
    ("change the ice spell's color to #12AB9F", {"color": "#12ab9f"}),
    ("make the ice spell sound deeper", {"pitch": 0.77}),
    ("make the sound of the ice spell higher", {"pitch": 1.3}),
    ("give the ice spell a longer trail", {"trail": 1.7}),
    ("give the ice spell no trail", {"trail": 0.0}),
    ("set the brightness of the ice spell to 2", {"bright": 2.0}),
    ("set the ice spell's brightness to 150%", {"bright": 1.5}),
    ("lower the volume of the ice spell", {"loud": 0.67}),
    ("reduce the ice spell's size by 20%", {"size": 0.8}),
    ("double the brightness of the ice spell", {"bright": 2.0}),
])
def test_a_look_is_changed_in_the_chat(message, change) -> None:
    assert changed(message, world("ice")) == change


def test_what_changes_is_only_what_was_said() -> None:
    red = world("fire", look={"color": "#ff0000", "loud": 0.5})
    assert changed("make it bigger", red) == {"size": 1.5}
    assert changed("make it back to normal", red) == {"color": None, "loud": 1.0}
    assert changed("make the fire spell its original color", red) == {"color": None}
    spell = read("make the fire spell throw 20 balls with R", red).spell
    assert (spell.count, spell.key, spell.look.color, spell.look.loud) == (20, "r", "#ff0000", 0.5)


def test_faster_is_read_both_ways_and_nothing_grows_without_end() -> None:
    project = world("ice")
    asked = read("make the ice spell faster", project)
    assert asked.spell.look.speed == 1.6 and asked.spell.cooldown < 5
    assert changed("make the ice spell cast faster", project) == {}
    assert changed("make it much bigger", world("ice", look={"size": 2.8})) == {"size": 3.0}


def test_another_kind_of_spell_drops_the_look_unless_it_is_said_again() -> None:
    project = world("ice", look={"color": "#ff0000", "size": 2})
    asked = read("make the ice spell a fire spell", project)
    assert "look" not in complete(asked.spell, project["preview"]["spells"])
    asked = read("make the ice spell a green fire spell", project)
    assert complete(asked.spell, project["preview"]["spells"])["look"] == {**LOOK, "color": "#5dff8a"}
    # The panel sends only what it changes, and the look stays.
    old = project["preview"]["spells"][0]
    assert complete(Spell(id=old["id"], element="ice", count=3), [old])["look"]["color"] == "#ff0000"


def test_a_ship_and_dark_glass_take_what_they_can_have() -> None:
    project = world("ghost")
    ship = read("make the ship dark red and louder", project).spell
    assert ship.color == "#ae0c00" and ship.look.loud == 1.6 and ship.look.color is None
    dark = world("dark")
    assert changed("make the darkness louder", dark) == {"loud": 1.6}
    assert read("make the dark field brighter", dark).spell.field.darkness == pytest.approx(0.55)


def test_the_answer_says_how_it_looks_and_what_was_left_out() -> None:
    project = world("ice")
    batch, reply = carry_out(read("make it slower and heavier", project), project)
    assert batch and "it's larger, slower in the air, louder and deeper in its sound" in reply
    batch, reply = carry_out(read("make it black", project), project)
    assert batch is None and reply == "Light can't be black, so I left that out."
    rainbow = read("Create a rainbow lightning spell", EMPTY)
    assert rainbow.spell and "one color at a time" in rainbow.notes[0]
    assert "Next to" not in told(complete(Spell(element="ice"), []), new=True)


def test_a_spell_is_copied_onto_a_free_key() -> None:
    project = world("ice", look={"color": "#ff0000"})
    first = project["preview"]["spells"][0]
    asked = read("copy the ice spell", project)
    spells, made = with_spell(project["preview"]["spells"], asked.spell)
    assert len(spells) == 2 and made["id"] != first["id"] and made["key"] != first["key"]
    assert made["name"] == "Ice shards 2" and made["look"] == first["look"]
    asked = read("duplicate the ice spell on R and call it Frost", project)
    assert (asked.spell.key, asked.spell.name) == ("r", "Frost")


def test_a_look_that_cannot_be_drawn_does_not_lose_the_spell() -> None:
    saved = [{"id": "s1", "key": "q", "element": "ice", "look": {**LOOK, "size": 90}},
             {"id": "s2", "key": "r", "element": "fire", "look": {**LOOK, "color": "#12AB9F"}}]
    first, second = known_spells(saved)
    assert "look" not in first and second["look"]["color"] == "#12ab9f"


def test_spells_are_kept_for_every_world(settings) -> None:
    with TestClient(create_app(settings)) as client:
        spell = {"id": "s1", "name": "Green fire", "key": "r", "element": "fire", "look": {**LOOK, "color": "#5dff8a"}}
        first = client.post("/api/spells", json=spell)
        assert first.status_code == 201 and "id" not in first.json()["spell"]
        # The same one is kept once.
        assert client.post("/api/spells", json={**spell, "id": "s9"}).json()["id"] == first.json()["id"]
        second = client.post("/api/spells", json={"element": "ice", "count": 3}).json()
        kept = client.get("/api/spells").json()["spells"]
        assert [item["spell"]["name"] for item in kept] == ["Ice shards", "Green fire"]
        assert kept[1]["spell"]["look"]["color"] == "#5dff8a"
        assert client.post("/api/spells", json={"element": "ice", "count": 900}).status_code == 422
        assert client.delete(f"/api/spells/{second['id']}").status_code == 204
        assert client.delete(f"/api/spells/{second['id']}").status_code == 404
    # They are still there the next time.
    with TestClient(create_app(settings)) as client:
        assert len(client.get("/api/spells").json()["spells"]) == 1
