"""Spells: what one is made of (#331).

A spell is data, never code. The studio and the games made with it play it in
`frontend/src/engine/spells.ts`; this module says what one can be and checks it.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal

from pydantic import Field, ValidationError, field_validator

from app.services.parts import Name, PartModel

MAX_SPELLS = 10
MOST_AT_ONCE = 60

Element = Literal["ice"]
ELEMENTS: tuple[str, ...] = ("ice",)
# Keys that already do something in Play.
TAKEN = {"w": "walks forward", "a": "walks to the left", "s": "walks back", "d": "walks to the right",
         "e": "uses what is near you", "v": "changes the view"}
# What a spell gets when nobody names a key, in the order they are given out.
FREE = "qrfcxzgt123456789"


class Spell(PartModel):
    """A spell as somebody asks for it. What is left out gets a sensible value in `complete`."""

    id: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: Name | None = None
    key: str | None = Field(default=None, min_length=1, max_length=1)
    element: Element = "ice"
    # Thrown from around the caster, or falling from the sky.
    way: Literal["throw", "fall"] = "throw"
    # The enemy that is aimed at, or the spot the player looks at.
    aim: Literal["enemy", "look"] = "enemy"
    count: int = Field(default=12, ge=1, le=MOST_AT_ONCE)
    # What each shard takes from an enemy's health.
    damage: float | None = Field(default=None, ge=0, le=10_000, allow_inf_nan=False)
    reach: float = Field(default=45, ge=3, le=150, allow_inf_nan=False)
    cooldown: float = Field(default=5, ge=0, le=120, allow_inf_nan=False)

    @field_validator("key")
    @classmethod
    def _key(cls, value: str | None) -> str | None:
        if value is None:
            return None
        key = value.casefold()
        if not re.fullmatch(r"[a-z0-9]", key):
            raise ValueError("a spell's key is one letter or one digit.")
        if key in TAKEN:
            raise ValueError(f"{key.upper()} {TAKEN[key]} in Play, so a spell can't use it.")
        return key


def usual_damage(count: int) -> float:
    """What each shard takes, so that three casts bring down a golem, however many shards there are."""
    return max(0.5, round(120 / count * 2) / 2)


def complete(ask: Spell, spells: list[dict[str, Any]]) -> dict[str, Any]:
    """A spell with everything it needs, next to the ones a world has already."""
    old = next((spell for spell in spells if spell["id"] == ask.id), None) if ask.id else None
    others = [spell for spell in spells if spell is not old]
    held = {spell["key"] for spell in others}
    key = ask.key or next((key for key in FREE if key not in held), None)
    if key is None:
        raise ValueError("Every key that a spell can use is taken. Remove a spell first.")
    return {
        "id": ask.id or f"spell_{uuid.uuid4().hex[:10]}", "name": ask.name or f"{ask.element.capitalize()} shards",
        "key": key, "element": ask.element, "way": ask.way, "aim": ask.aim, "count": ask.count,
        "damage": ask.damage if ask.damage is not None else usual_damage(ask.count),
        "reach": ask.reach, "cooldown": ask.cooldown,
    }


def with_spell(spells: list[dict[str, Any]], ask: Spell) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The spells with a new or changed one. It takes over its key from a spell that had it."""
    made = complete(ask, spells)
    kept = [spell for spell in spells if spell["id"] == made["id"] or spell["key"] != made["key"]]
    if any(spell["id"] == made["id"] for spell in kept):
        return [made if spell["id"] == made["id"] else spell for spell in kept], made
    if len(kept) >= MAX_SPELLS:
        raise ValueError(f"A world can hold {MAX_SPELLS} spells. Remove one first.")
    return [*kept, made], made


def known_spells(saved: Any) -> list[dict[str, Any]]:
    """The spells of a world file that this studio can play. Others are left out."""
    kept: list[dict[str, Any]] = []
    for item in saved if isinstance(saved, list) else []:
        try:
            spell = Spell.model_validate({name: item.get(name) for name in Spell.model_fields if name in item})
            kept, _ = with_spell(kept, spell)
        except (ValidationError, ValueError, AttributeError, TypeError):
            continue
    return kept
