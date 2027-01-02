"""Spells: what one is made of (#331).

A spell is data, never code. The studio and the games made with it play it in
`frontend/src/engine/spells.ts`; this module says what one can be and checks it.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal, NamedTuple

from pydantic import Field, ValidationError, field_validator, model_serializer, model_validator

from app.services.parts import Element, Moves, Name, PartModel
from app.services.spell_helpers import STAYS, Helper, called, whole
from app.services.spell_things import MOST_THINGS, Thing, named_for, whole_thing

MAX_SPELLS = 10
# How many things one press may send out.
MOST_PARTS = 4
# And how many things each of them does.
MOST_EFFECTS = 6
MOST_AT_ONCE = 60

# Those that something falling from the sky can do as well.
FALLING = ("stream", "drill", "row")

ELEMENTS: tuple[str, ...] = ("ice", "fire", "lightning", "stone", "dark", "ghost", "thing")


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
    # Torn out of the ground around whoever casts it. An enemy that one hits staggers back (#411).
    "stone": Usual(6, "throw", "Rocks", "rock", "rocks"),
    # Not thrown at anybody: it fills a space, which `FieldShape` describes.
    "dark": Usual(1, "throw", "Dark glass", "field of dark glass", "fields of dark glass"),
    # A pale ship that sails at an enemy and runs through it (#433). `Spell` says how tall and fast it is, and its
    # color.
    "ghost": Usual(1, "throw", "Ghost ship", "ghost ship", "ghost ships"),
    # A model from the library, one of somebody's own, or a copy of what stands in the world (#434). `Thing` says which
    # one it is, how large, how it comes and what it's made of.
    "thing": Usual(1, "throw", "Anvil", "thing", "things"),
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
    # How its glass stands: one straight wall, single shards, panes that get higher towards the far end, or a hall with
    # low sides and a high middle.
    form: Literal["wall", "shards", "rising", "hall"] = "wall"

    def saved(self) -> dict[str, Any]:
        """Without a form when it's the usual one, as in worlds from before there were others."""
        return self.model_dump(exclude={"form"} if self.form == "wall" else None)


class SpellLook(PartModel):
    """How a spell looks and sounds (#440). Every number is a share of what its kind has by itself, so 1 changes
    nothing. The studio draws and plays it in `frontend/src/viewport/magic` and `frontend/src/sound/fightSound.ts`."""

    # What its light is colored in. None is the color of its kind.
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    bright: float = Field(default=1, ge=0.2, le=3, allow_inf_nan=False)
    # How large each shard, ball or bolt is, and how fast it flies. Neither changes how hard it hits.
    size: float = Field(default=1, ge=0.3, le=3, allow_inf_nan=False)
    speed: float = Field(default=1, ge=0.3, le=3, allow_inf_nan=False)
    # What it leaves behind in the air, and the light it throws on what is around it.
    trail: float = Field(default=1, ge=0, le=2.5, allow_inf_nan=False)
    light: float = Field(default=1, ge=0, le=3, allow_inf_nan=False)
    loud: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    pitch: float = Field(default=1, ge=0.5, le=2, allow_inf_nan=False)


PLAIN = SpellLook().model_dump()


# What an effect can do to the player. The others need somebody that the fight moves.
FOR_YOU = ("damage", "push", "heal", "shield", "summon", "jump")
# What only the player can do: somebody comes to their side, or they go where the spell lands.
ONLY_YOU = ("summon", "jump")
# How far a spell takes the player at most, in metres, when nobody says it.
JUMPS = 15.0


class Effect(PartModel):
    """One thing that a part of a spell does, and to whom (#430). `engine/fight.ts` carries it out."""

    what: Literal["damage", "slow", "freeze", "burn", "stop", "blind", "push", "pull", "sleep", "heal",
                  "shield", "summon", "jump"]
    whom: Literal["enemies", "allies", "you", "everyone"] = "enemies"
    # Health for damage, heal and shield, health a second for burn, metres a second for push and pull, a share from 0
    # to 1 for slow, the health of whoever is called, and metres for a jump. A field does as much every second to
    # whoever stands in it.
    much: float = Field(default=10, ge=0, le=10_000, allow_inf_nan=False)
    # Seconds it goes on. 0 is as long as usual.
    lasts: float = Field(default=0, ge=0, le=120, allow_inf_nan=False)
    # Who comes, for a spell that calls somebody.
    helper: Helper | None = None

    @model_validator(mode="before")
    @classmethod
    def _yours(cls, given: Any) -> Any:
        """Somebody is called to your side and nobody else's, whatever was said."""
        if isinstance(given, dict) and given.get("what") in ONLY_YOU:
            return {"much": 0, **given, "whom": "you"}
        return given

    @model_serializer(mode="wrap")
    def _saved(self, plain: Any) -> dict[str, Any]:
        """Without a helper where there is none, as in worlds from before spells could call one."""
        return {name: value for name, value in plain(self).items() if name != "helper" or value is not None}

    def complete(self) -> dict[str, Any]:
        """Everything about it, with who comes."""
        if self.what == "jump":
            return {**self.model_dump(exclude={"helper"}), "much": min(100.0, self.much or JUMPS), "lasts": 0.0}
        if self.what != "summon":
            return self.model_dump(exclude={"helper"})
        helper, health = whole(self.helper)
        return {"what": "summon", "whom": "you", "much": self.much or health, "lasts": self.lasts or STAYS,
                "helper": helper}

    @model_validator(mode="after")
    def _fits(self) -> Effect:
        if self.whom == "you" and self.what not in FOR_YOU:
            raise ValueError(f"{self.what} can't be done to the player yet.")
        if self.what == "shield" and self.whom == "enemies":
            raise ValueError("a shield protects you or your allies, not an enemy.")
        if self.what == "slow" and self.much > 1:
            raise ValueError("how much slower is a share from 0 to 1.")
        return self


class SpellPart(PartModel):
    """One thing that a spell sends out: shards, balls, bolts, a field, a ship or a model. A spell is one of them and
    may have more, which come with the same press of a key."""

    element: Element = "ice"
    # Thrown from around the caster, or falling from the sky.
    way: Literal["throw", "fall"] | None = None
    moves: Moves | None = None
    count: int | None = Field(default=None, ge=1, le=MOST_AT_ONCE)
    # What each shard, ball or bolt takes from an enemy's health.
    damage: float | None = Field(default=None, ge=0, le=10_000, allow_inf_nan=False)
    # Only for a spell that fills a space.
    field: FieldShape | None = None
    # Only for a ghost ship: metres from its keel to the top of its mast.
    tall: float | None = Field(default=None, ge=1, le=30, allow_inf_nan=False)
    # Its speed in metres a second, and what it glows in.
    speed: float | None = Field(default=None, ge=3, le=60, allow_inf_nan=False)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    # Only for a spell that sends a model.
    thing: Thing | None = None
    look: SpellLook | None = None
    # What it does and to whom, instead of what its kind does by itself.
    does: list[Effect] | None = Field(default=None, max_length=MOST_EFFECTS)
    # Seconds after the press until it begins.
    after: float = Field(default=0, ge=0, le=10, allow_inf_nan=False)


class Spell(SpellPart):
    """A spell as somebody asks for it. What is left out gets a sensible value in `complete`."""

    id: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: Name | None = None
    # The key that casts it: one letter or digit. None takes the first one that is free.
    key: str | None = Field(default=None, min_length=1, max_length=1)
    # The enemy that is aimed at, or the spot the player looks at.
    aim: Literal["enemy", "look"] = "enemy"
    reach: float = Field(default=45, ge=3, le=150, allow_inf_nan=False)
    cooldown: float = Field(default=5, ge=0, le=120, allow_inf_nan=False)
    # What else comes with it. None keeps what the spell has already.
    more: list[SpellPart] | None = Field(default=None, max_length=MOST_PARTS - 1)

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


def _usual_name(ask: Spell) -> str:
    """What a spell is called until somebody names it: what it is, or who it calls when it does nothing else."""
    does = ask.does or []
    if does and all(effect.what in ONLY_YOU for effect in does):
        calls = next((effect for effect in does if effect.what == "summon"), None)
        return f"Call {called(whole(calls.helper)[0])}"[:60] if calls else "Leap"
    return named_for(whole_thing(ask.thing), ask.count or 1) if ask.element == "thing" else USUAL[ask.element].name


def complete(ask: Spell, spells: list[dict[str, Any]]) -> dict[str, Any]:
    """A spell with everything it needs, next to the ones a world has already."""
    old = next((spell for spell in spells if spell["id"] == ask.id), None) if ask.id else None
    held = {spell["key"] for spell in spells if spell is not old}
    key = ask.key or next((key for key in FREE if key not in held), None)
    if key is None:
        raise ValueError("Every key that a spell can use is taken. Remove a spell first.")
    more = [complete_part(part, None) for part in ask.more] if ask.more is not None else (old or {}).get("more")
    return {
        "id": ask.id or f"spell_{uuid.uuid4().hex[:10]}", "name": ask.name or _usual_name(ask), "key": key,
        "aim": ask.aim, "reach": ask.reach, "cooldown": ask.cooldown, **complete_part(ask, old),
        **({"more": more} if more else {}),
    }


def complete_part(ask: SpellPart, old: dict[str, Any] | None) -> dict[str, Any]:
    """One part with everything it needs. `old` is what it was before, if it was there."""
    usual, was = USUAL[ask.element], old if old and old["element"] == ask.element else {}
    made: dict[str, Any] = {"element": ask.element, "way": "throw", "count": 1, "damage": 0.0}
    if ask.element == "dark":
        made["field"] = ask.field.saved() if ask.field else was.get("field") or FieldShape().saved()
    elif ask.element == "ghost":
        made |= {"damage": ask.damage if ask.damage is not None else 100.0, "tall": ask.tall or was.get("tall") or 6.0,
                 "speed": ask.speed or was.get("speed") or SHIP_SPEED,
                 "color": (ask.color or was.get("color") or SHIP_COLOR).lower()}
    elif ask.element == "thing":
        thing, count = whole_thing(ask.thing) if ask.thing else was.get("thing") or whole_thing(None), ask.count or 1
        count = min(MOST_THINGS, count)
        made |= {"way": "fall" if thing["goes"] == "fall" else "throw", "count": count, "thing": thing,
                 "damage": ask.damage if ask.damage is not None else usual_damage(count)}
    else:
        count = ask.count or usual.count
        made |= {"way": ask.way or usual.way, "count": count,
                 "damage": ask.damage if ask.damage is not None else usual_damage(count)}
        moves = ask.moves or was.get("moves")
        if moves and moves != "fan" and (made["way"] == "throw" or moves in FALLING):
            made["moves"] = moves
    # A look and what it does stay with a spell until it becomes one of another kind.
    look = ask.look.model_dump() if ask.look else was.get("look")
    if look and look != PLAIN:
        made["look"] = {**look, "color": look["color"].lower()} if look["color"] else look
    does = [effect.complete() for effect in ask.does] if ask.does is not None else was.get("does")
    if does and ask.element == "dark":
        # Glass goes on for a long way, so there is no one place where somebody could come or go.
        does = [effect for effect in does if effect["what"] not in ONLY_YOU]
    if does:
        made["does"] = does
    if ask.after:
        made["after"] = ask.after
    return made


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
            known = {name: item.get(name) for name in Spell.model_fields if name in item}
            try:
                spell = Spell.model_validate(known)
            except ValidationError:
                # A look that this studio can't draw is no reason to lose the spell.
                spell = Spell.model_validate({**known, "look": None})
            kept, _ = with_spell(kept, spell)
        except (ValidationError, ValueError, AttributeError, TypeError):
            continue
    return kept


def copied_name(name: str, spells: list[dict[str, Any]]) -> str:
    """"Fireballs 2" for a copy of "Fireballs". The studio names its copies the same way (`lib/spellKeys.ts`)."""
    bare, held = re.sub(r" \d+$", "", name)[:55], {spell["name"] for spell in spells}
    return next(new for number in range(2, 999) if (new := f"{bare} {number}") not in held)


# How many can be kept for other worlds.
MOST_KEPT = 200


def to_keep(ask: Spell) -> dict[str, Any]:
    """A spell on its own, so that any world can have it. A world gives it an id when it comes in."""
    return {name: value for name, value in complete(ask.model_copy(update={"id": None}), []).items() if name != "id"}
