"""A spell is put together from parts, and says what each does and to whom (#430)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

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
                  {"what": "sleep"}, {"what": "heal", "whom": "dragons"}):
        with pytest.raises(ValidationError):
            Effect.model_validate(wrong)


def test_one_press_sends_out_only_so_many_things() -> None:
    with pytest.raises(ValidationError):
        Spell.model_validate({"element": "ice", "more": [{"element": "fire"}] * MOST_PARTS})
