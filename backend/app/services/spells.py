"""Spells: what one is made of (#331).

A spell is data, never code. The studio and the games made with it play it in
`frontend/src/engine/spells.ts`; this module says what one can be and checks it.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal, NamedTuple

from pydantic import Field, ValidationError, field_validator

from app.services.parts import Name, PartModel

MAX_SPELLS = 10
MOST_AT_ONCE = 60

Element = Literal["ice", "fire", "lightning", "dark", "ghost"]
ELEMENTS: tuple[str, ...] = ("ice", "fire", "lightning", "dark", "ghost")


class Usual(NamedTuple):
    """What a spell of an element is when nobody says otherwise, and what its parts are called."""

    count: int
    way: Literal["throw", "fall"]
    name: str
    one: str
    many: str


USUAL: dict[str, Usual] = {
    "ice": Usual(12, "throw", "Ice shards", "ice shard", "ice shards"),
    "fire": Usual(5, "throw", "Fireballs", "fireball", "fireballs"),
    "lightning": Usual(3, "fall", "Lightning", "lightning bolt", "lightning bolts"),
    # Not thrown at anybody: it fills a space, which `FieldShape` describes.
    "dark": Usual(1, "throw", "Dark glass", "field of dark glass", "fields of dark glass"),
    # A pale ship that sails at an enemy and runs through it (#433). `Spell` says how tall and fast it is, and its
    # color.
    "ghost": Usual(1, "throw", "Ghost ship", "ghost ship", "ghost ships"),
}
# How fast a ghost ship sails, in metres a second, and what it glows in, when nobody says otherwise.
SHIP_SPEED, SHIP_COLOR = 13.0, "#91ffed"
# Keys that already do something in Play.
TAKEN = {"w": "walks forward", "a": "walks to the left", "s": "walks back", "d": "walks to the right",
         "e": "uses what is near you", "v": "changes the view"}
# What a spell gets when nobody names a key, in the order they are given out.
FREE = "qrfcxzgt123456789"


class FieldShape(PartModel):
    """A space that a spell fills for a while (#431): walls of dark glass that run ahead in a straight line."""

    # Metres ahead of the player, from side to side, and up.
    long: float = Field(default=30, ge=3, le=300, allow_inf_nan=False)
    wide: float = Field(default=8, ge=2, le=60, allow_inf_nan=False)
    high: float = Field(default=5, ge=2, le=40, allow_inf_nan=False)
    # How much light it takes away: 0 is clear glass, 1 is nearly black.
    darkness: float = Field(default=0.7, ge=0, le=1, allow_inf_nan=False)
    # Seconds until it falls.
    stays: float = Field(default=12, ge=1, le=120, allow_inf_nan=False)
    # Whether enemies inside can't see. The player and people always can.
    blinds: bool = True


class Spell(PartModel):
    """A spell as somebody asks for it. What is left out gets a sensible value in `complete`."""

    id: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: Name | None = None
    key: str | None = Field(default=None, min_length=1, max_length=1)
    element: Element = "ice"
    # Thrown from around the caster, or falling from the sky.
    way: Literal["throw", "fall"] | None = None
    # The enemy that is aimed at, or the spot the player looks at.
    aim: Literal["enemy", "look"] = "enemy"
    count: int | None = Field(default=None, ge=1, le=MOST_AT_ONCE)
    # What each shard, ball or bolt takes from an enemy's health.
    damage: float | None = Field(default=None, ge=0, le=10_000, allow_inf_nan=False)
    reach: float = Field(default=45, ge=3, le=150, allow_inf_nan=False)
    cooldown: float = Field(default=5, ge=0, le=120, allow_inf_nan=False)
    # Only for a spell that fills a space.
    field: FieldShape | None = None
    # Only for a ghost ship: metres from its keel to the top of its mast.
    tall: float | None = Field(default=None, ge=1, le=30, allow_inf_nan=False)
    # Its speed in metres a second, and what it glows in.
    speed: float | None = Field(default=None, ge=3, le=60, allow_inf_nan=False)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")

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
    """What each one takes, so that three casts bring down a golem, however many there are."""
    return max(0.5, round(120 / count * 2) / 2)


def complete(ask: Spell, spells: list[dict[str, Any]]) -> dict[str, Any]:
    """A spell with everything it needs, next to the ones a world has already."""
    old = next((spell for spell in spells if spell["id"] == ask.id), None) if ask.id else None
    others = [spell for spell in spells if spell is not old]
    held = {spell["key"] for spell in others}
    key = ask.key or next((key for key in FREE if key not in held), None)
    if key is None:
        raise ValueError("Every key that a spell can use is taken. Remove a spell first.")
    usual = USUAL[ask.element]
    count = ask.count or usual.count
    if ask.element == "dark":
        shape = ask.field.model_dump() if ask.field else (old or {}).get("field") or FieldShape().model_dump()
        return {
            "id": ask.id or f"spell_{uuid.uuid4().hex[:10]}", "name": ask.name or usual.name, "key": key,
            "element": "dark", "way": "throw", "aim": ask.aim, "count": 1, "damage": 0.0,
            "reach": ask.reach, "cooldown": ask.cooldown, "field": shape,
        }
    if ask.element == "ghost":
        return {
            "id": ask.id or f"spell_{uuid.uuid4().hex[:10]}", "name": ask.name or usual.name, "key": key,
            "element": "ghost", "way": "throw", "aim": ask.aim, "count": 1,
            "damage": ask.damage if ask.damage is not None else 100.0, "reach": ask.reach, "cooldown": ask.cooldown,
            "tall": ask.tall or (old or {}).get("tall") or 6.0,
            "speed": ask.speed or (old or {}).get("speed") or SHIP_SPEED,
            "color": (ask.color or (old or {}).get("color") or SHIP_COLOR).lower(),
        }
    return {
        "id": ask.id or f"spell_{uuid.uuid4().hex[:10]}", "name": ask.name or usual.name,
        "key": key, "element": ask.element, "way": ask.way or usual.way, "aim": ask.aim, "count": count,
        "damage": ask.damage if ask.damage is not None else usual_damage(count),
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
