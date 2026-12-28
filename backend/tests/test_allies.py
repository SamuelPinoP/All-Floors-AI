"""People who fight at the player's side, by hand and in the chat (#437)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.services.chat_edit_fallback import deterministic_edit
from app.services.parts import Parts, read_parts
from app.services.replies import describe

MARA = {"id": "mara", "label": "Mara", "kind": "person", "position": [0, 0, 0], "size": [0.6, 1.7, 0.4],
        "parts": {"rules": [{"when": "near", "do": [{"act": "say", "text": "Hello"}]}]}}
TOWER = {"id": "tower", "label": "Tower", "kind": "building", "position": [9, 0, 0], "size": [4, 9, 4]}


def _wanted(message: str, mara: dict = MARA):
    project = {"preview": {"objects": [mara, TOWER], "spells": []}, "chat_messages": []}
    batch = deterministic_edit(message, project, None)
    return batch.model_dump(exclude_none=True)["commands"][0] if batch else None


@pytest.mark.parametrize(("message", "stays"), [
    ("Make Mara my ally", "follow"), ("Mara should fight at my side", "follow"),
    ("let Mara follow me and fight", "follow"),
    ("Mara is my ally", "follow"), ("Have Mara protect me", "follow"), ("Make Mara guard the tower", "guard"),
    ("Mara should defend this place", "guard"),
])
def test_somebody_is_set_at_the_players_side_and_keeps_what_they_say(message, stays) -> None:
    change = _wanted(message)
    assert change["type"] == "set_parts" and change["object_ids"] == ["mara"]
    assert change["parts"]["ally"] == {"stays": stays, "health": 100, "strength": 12}
    assert change["parts"]["rules"][0]["when"] == "near"


@pytest.mark.parametrize("message", ["Mara is no longer my ally", "Stop Mara from fighting", "Make Mara stop guarding"])
def test_somebody_leaves_the_fight(message) -> None:
    ally = {**MARA, "parts": {**MARA["parts"], "ally": {"stays": "follow", "health": 250}}}
    assert "ally" not in _wanted(message, ally)["parts"]
    # Another post keeps how strong they are.
    assert _wanted("Make Mara guard the tower", ally)["parts"]["ally"]["health"] == 250


@pytest.mark.parametrize("message", ["Make the tower guard the gate", "Make the tower my ally"])
def test_only_people_fight_at_the_players_side(message) -> None:
    change = _wanted(message)
    assert change is None or change["type"] != "set_parts"


def test_nobody_is_an_enemy_and_an_ally() -> None:
    with pytest.raises(ValidationError):
        Parts.model_validate({"foe": {}, "ally": {}})
    # A newer studio may have written more.
    assert read_parts({"ally": {"stays": "guard", "rides": "a horse"}}).ally.stays == "guard"


def test_the_answer_says_who_fights_beside_the_player_now() -> None:
    change = [{"type": "set_parts", "object_ids": ["mara"], "behaviour": None}]
    guards, follows = ({**MARA, "parts": {"ally": {"stays": stays}}} for stays in ("guard", "follow"))
    assert describe(change, [MARA], [follows])[0] == "Put Mara at your side, to follow you and fight."
    assert describe(change, [follows], [guards])[0] == "Put Mara at your side, to guard their place and fight."
    assert describe(change, [guards], [MARA])[0] == "Took Mara out of the fight."
    # Anything else about somebody who fights is told as it was.
    assert describe(change, [guards], [guards])[0] == "Changed what Mara does in Play."
