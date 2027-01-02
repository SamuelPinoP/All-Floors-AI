"""What an object does in Play: the parts it is made of (#198).

Parts are data, never code. The studio and the games made with it read them in
`frontend/src/engine`; this module says which ones exist and checks them.
"""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas import HEX_COLOR

MAX_RULES = 24
MAX_ACTIONS = 12

Metres = Annotated[float, Field(ge=-500, le=500, allow_inf_nan=False)]
Seconds = Annotated[float, Field(ge=0, le=600, allow_inf_nan=False)]
Distance = Annotated[float, Field(ge=0.2, le=200, allow_inf_nan=False)]
Name = Annotated[str, Field(min_length=1, max_length=40)]
# What a spell is made of (`spells.py`).
Element = Literal["ice", "fire", "lightning", "stone", "dark", "mist", "ghost", "thing"]
# How what is sent out gets there: one after the other, winding around one line, in a high arc, in wide curves, from all
# around the enemy, out of the ground, or side by side. "fan" is the way it goes when nobody says otherwise.
# `frontend/src/engine/spells.ts` has the same list.
Moves = Literal["fan", "stream", "drill", "lob", "swarm", "around", "rise", "row"]


class PartModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Motion(PartModel):
    """How an object moves between where it stands and its other end."""

    way: Literal["slide", "swing", "spin"]
    # Slide: metres to its right, up, and to its front.
    by: tuple[Metres, Metres, Metres] = (0.0, 0.0, 0.0)
    # Swing: degrees around one of its upright edges.
    angle: float = Field(default=100, ge=-180, le=180, allow_inf_nan=False)
    hinge: Literal["left", "right"] = "left"
    # From one end to the other. A spin takes this long to go round once.
    seconds: float = Field(default=1, ge=0.1, le=600, allow_inf_nan=False)
    # Goes back and forth, or round, by itself. Otherwise it waits to be opened.
    always: bool = False
    # Rests this long at each end.
    wait: Seconds = 0

    @model_validator(mode="after")
    def _goes_somewhere(self) -> Motion:
        if self.way == "slide" and not any(self.by):
            raise ValueError("a sliding object needs a distance to slide.")
        return self


class Light(PartModel):
    """A lamp that lights the ground, the walls and the people around it."""

    color: str = "#ffd49a"
    reach: float = Field(default=12, ge=1, le=60, allow_inf_nan=False)
    power: float = Field(default=1, ge=0.05, le=10, allow_inf_nan=False)
    on: bool = True

    @field_validator("color")
    @classmethod
    def _color(cls, value: str) -> str:
        if not HEX_COLOR.fullmatch(value):
            raise ValueError("color must be a six-digit hex value such as #ffd49a.")
        return value.lower()


class Item(PartModel):
    """Something the player can pick up."""

    name: Name = "Coin"
    worth: int = Field(default=1, ge=1, le=1000)


class Body(PartModel):
    """It has weight: it falls, rolls, stacks and can be pushed (#200)."""

    # Kilograms. A person can push about 140 of them over the ground.
    weight: float = Field(default=20, ge=0.05, le=100_000, allow_inf_nan=False)
    # 0 stops dead, 1 comes back up as far as it fell.
    bounce: float = Field(default=0.05, ge=0, le=0.95, allow_inf_nan=False)
    shape: Literal["box", "ball", "barrel"] = "box"


class Sound(PartModel):
    """A sound that goes on and on where the object stands (#98)."""

    name: Literal["fire", "fountain", "machine", "stream", "wind", "leaves", "crickets"] = "fire"
    # Metres from its walls where it can still be heard.
    reach: float = Field(default=20, ge=1, le=200, allow_inf_nan=False)
    volume: float = Field(default=1, ge=0.05, le=2, allow_inf_nan=False)
    on: bool = True


class Attack(PartModel):
    """One thing that an enemy does to whoever it goes for (#441)."""

    # Close by, by running at them, with a stone from afar, or with a spell.
    how: Literal["strike", "charge", "throw", "cast"] = "strike"
    # Only for a spell: what it's made of, how it gets there and how many there are. What all of them take together is
    # the enemy's strength.
    element: Literal["ice", "fire", "lightning", "stone"] | None = None
    moves: Moves | None = None
    count: int | None = Field(default=None, ge=1, le=20)
    # Only for a throw: what it is. None is a stone.
    thrown: Literal["stone", "arrow"] | None = None
    # What its light is colored in. None has the element's own.
    color: str | None = Field(default=None, pattern=HEX_COLOR)

    @model_validator(mode="after")
    def _only_a_spell_has_more(self) -> Attack:
        if self.how != "cast" and (self.element or self.moves or self.count or self.color):
            raise ValueError("only an attack that casts has an element, a way to move, a count and a color.")
        if self.thrown and self.how != "throw":
            raise ValueError("only a throw has something thrown.")
        return self


# Grinding stone, cold glass, a beast, a snake or an insect, somebody dead, slime, armor, a tree, a bird, or nothing.
Voice = Literal["stone", "glass", "beast", "hiss", "dead", "slime", "metal", "wood", "bird", "none"]


class Foe(PartModel):
    """An enemy: it comes for the player and attacks, and falls when its health is gone (#330, #441)."""

    health: float = Field(default=300, ge=1, le=100_000, allow_inf_nan=False)
    # Metres per second.
    speed: float = Field(default=1.7, ge=0, le=8, allow_inf_nan=False)
    # What a blow takes from the player, who has 100.
    strength: float = Field(default=18, ge=0, le=1000, allow_inf_nan=False)
    # Metres from which it sees the player. At 0 it is blind.
    notice: float = Field(default=22, ge=0, le=200, allow_inf_nan=False)
    # Metres from which it hears somebody walk. A run is heard from further away, and nobody hears who stands still.
    hears: float | None = Field(default=None, ge=0, le=200, allow_inf_nan=False)
    # How it gets about. None walks.
    moves: Literal["walk", "float", "fly", "crawl"] | None = None
    # What it does, the one it likes best first. None strikes.
    attacks: list[Attack] | None = Field(default=None, min_length=1, max_length=4)
    # Metres it likes to stay away, and circles there. None comes as close as its attacks need.
    keeps: float | None = Field(default=None, ge=0, le=40, allow_inf_nan=False)
    # What hurts it twice as much, and what hardly gets through.
    weak: list[Element] | None = Field(default=None, max_length=7)
    tough: list[Element] | None = Field(default=None, max_length=7)
    # What it sounds like. None is how its body sounds.
    voice: Voice | None = None
    # How high that is. 1 is as it was recorded, lower numbers are deeper.
    pitch: float | None = Field(default=None, ge=0.4, le=2.5, allow_inf_nan=False)

    @model_validator(mode="after")
    def _not_both(self) -> Foe:
        if both := set(self.weak or []) & set(self.tough or []):
            raise ValueError(f"an enemy can't be both weak to {min(both)} and tough against it.")
        return self


class Ally(PartModel):
    """Somebody on the player's side: they fight enemies by themselves, and spells for allies reach them (#437)."""

    # They come along with the player, or stay near where they stand.
    stays: Literal["follow", "guard"] = "follow"
    # How much they take before they go down for a while.
    health: float = Field(default=100, ge=1, le=100_000, allow_inf_nan=False)
    # What a blow of theirs takes from an enemy.
    strength: float = Field(default=12, ge=0, le=1000, allow_inf_nan=False)


Act = Literal[
    "open", "close", "toggle", "light_on", "light_off", "light_toggle", "sound_on", "sound_off", "sound_toggle",
    "take", "show", "hide", "say", "play", "signal", "send_player", "win",
]
# What a rule can play, once.
Noise = Literal[
    "bell", "click", "coin", "win", "door_open", "door_close", "knock_wood", "knock_metal", "knock_stone", "splash",
    "thunder",
]


class Action(PartModel):
    act: Act
    # Which object does it. Without one, the object the rule belongs to.
    object: str | None = Field(default=None, min_length=1, max_length=80)
    # What it says, the name of a signal, or the words at the end of the game.
    text: str | None = Field(default=None, min_length=1, max_length=240)
    # Where the player is sent. Without a place, back to the start.
    to: tuple[Metres, Metres, Metres] | None = None
    # What it plays.
    sound: Noise | None = None
    after: Seconds = 0

    @model_validator(mode="after")
    def _says_enough(self) -> Action:
        if self.act in ("say", "signal") and not (self.text or "").strip():
            raise ValueError(f"{self.act} needs a text.")
        if self.act == "play" and not self.sound:
            raise ValueError("play needs a sound.")
        return self


class Rule(PartModel):
    """When something happens, do these things."""

    when: Literal["start", "near", "leave", "touch", "use", "signal", "every", "all_items"]
    # Metres from its walls, for near, leave and use.
    within: Distance = 3
    # The signal to wait for, and the seconds between two times.
    signal: Name | None = None
    seconds: float = Field(default=5, ge=0.1, le=600, allow_inf_nan=False)
    # Only the first time.
    once: bool = False
    # Only when the player has picked up at least this much.
    needs: int = Field(default=0, ge=0, le=100_000)
    do: list[Action] = Field(min_length=1, max_length=MAX_ACTIONS)

    @model_validator(mode="after")
    def _knows_its_signal(self) -> Rule:
        if self.when == "signal" and not self.signal:
            raise ValueError("a rule that waits for a signal needs its name.")
        return self


class Parts(PartModel):
    motion: Motion | None = None
    light: Light | None = None
    item: Item | None = None
    body: Body | None = None
    sound: Sound | None = None
    foe: Foe | None = None
    ally: Ally | None = None
    rules: list[Rule] = Field(default_factory=list, max_length=MAX_RULES)

    @model_validator(mode="after")
    def _one_way_to_move(self) -> Parts:
        if self.motion and self.body:
            raise ValueError("an object either moves by itself or falls and is pushed, not both.")
        if self.foe and (self.motion or self.body or self.item):
            raise ValueError("an enemy walks by itself, so it can't also slide, fall or be picked up.")
        if self.foe and self.ally:
            raise ValueError("somebody is an enemy or an ally, not both.")
        return self

    def saved(self) -> dict | None:
        """The parts as they are kept in a project, or None when there are none."""
        kept = self.model_dump(mode="json", exclude_none=True)
        if not kept["rules"]:
            del kept["rules"]
        return kept or None


def read_parts(saved: dict[str, Any]) -> Parts:
    """The parts in a world file. A newer studio may have written more about them, which is left out."""
    def known(model: type[PartModel], value: Any) -> Any:
        if not isinstance(value, dict):
            return value
        inner = {"motion": Motion, "light": Light, "item": Item, "body": Body, "sound": Sound,
                 "foe": Foe, "attacks": Attack, "ally": Ally, "rules": Rule, "do": Action}
        return {name: [known(inner[name], item) for item in part] if isinstance(part, list) and name in inner
                else known(inner[name], part) if name in inner else part
                for name, part in value.items() if name in model.model_fields}
    return Parts.model_validate(known(Parts, saved))


Behaviour = Literal[
    "none", "door", "lift", "moving", "spins", "pick_up", "lamp", "speaks", "button", "finish", "danger",
    "loose", "sounds", "enemy",
]
# What people call the sounds that go on.
_CALLED: tuple[tuple[str, str], ...] = (
    (r"fire|flame|crackl|torch", "fire"), (r"machine|engine|motor|generator|hum\b", "machine"),
    (r"stream|river|brook|creek", "stream"), (r"fountain|water|splash", "fountain"),
    (r"wind", "wind"), (r"leaves|rustl", "leaves"), (r"cricket", "crickets"),
)


def called(text: str) -> str | None:
    """The sound that some words are about."""
    return next((name for words, name in _CALLED if re.search(words, text, re.I)), None)


# What rolls. Everything else falls like a box.
ROUND = {"ball": "ball", "barrel": "barrel", "cannonball": "ball"}
# Kilograms in a cubic metre of its box. Crates are empty.
_DENSITY = {"crate": 16, "vehicle": 90, "anvil": 1300, "cannonball": 3600}


def _weight(size: list[float], kind: str | None) -> float:
    """About what a thing of this size weighs: an empty crate of a metre 16 kg, a car a bit over a ton."""
    width, height, depth = size
    if kind == "ball":
        return round(max(0.4, 3 * width ** 2), 1)
    return round(min(5000, max(0.5, width * height * depth * _DENSITY.get(kind or "", 40))), 1)


WRAITH: dict[str, Any] = {
    "health": 180, "speed": 2.6, "strength": 14, "notice": 30, "moves": "float", "keeps": 9, "tough": ["ice"],
    "attacks": [{"how": "cast", "element": "fire", "count": 1, "color": "#63d2ff"}],
}


def behaviour(
    name: str, size: list[float], *, text: str | None = None, target: str | None = None, shines: bool = False,
    kind: str | None = None, creature: str | None = None
) -> Parts | None:
    """A ready-made set of parts, fitted to the size of an object. A button's target opens, or `shines`."""
    from app.engines.creatures import KINDS
    from app.services.enemy_words import foe_of

    width, height, depth = size
    across = max(width, depth)
    # A wraith keeps its distance and throws cold fire, unless the words say something else.
    usual = KINDS[creature].foe if kind == "creature" and creature in KINDS else WRAITH if kind == "wraith" else {}
    foe = usual | foe_of(text) if name == "enemy" else {}
    ready: dict[str, dict] = {
        "door": {
            "motion": {"way": "swing", "angle": 100, "hinge": "left", "seconds": 0.8},
            "rules": [{"when": "near", "within": 2.2, "do": [{"act": "open"}]},
                      {"when": "leave", "within": 3.2, "do": [{"act": "close"}]}],
        },
        "lift": {
            "motion": {"way": "slide", "by": (0, 5, 0), "seconds": 4},
            "rules": [{"when": "touch", "do": [{"act": "open", "after": 0.6}]},
                      {"when": "leave", "within": 2.5, "do": [{"act": "close", "after": 1.5}]}],
        },
        "moving": {"motion": {"way": "slide", "by": (round(max(4.0, across * 2), 2), 0, 0), "seconds": 4,
                              "always": True, "wait": 1}},
        "spins": {"motion": {"way": "spin", "seconds": 5, "always": True}},
        "pick_up": {"motion": {"way": "spin", "seconds": 3, "always": True},
                    "item": {"name": (text or "Coin")[:40], "worth": 1}},
        "lamp": {"light": {"on": False, "reach": round(min(60, max(10, height * 3)), 1)},
                 "rules": [{"when": "near", "within": 8, "do": [{"act": "light_on"}]},
                           {"when": "leave", "within": 10, "do": [{"act": "light_off"}]}]},
        "speaks": {"rules": [{"when": "near", "within": 3, "do": [{"act": "say", "text": text or "Hello there!"}]}]},
        "button": {"rules": [{"when": "use", "within": 2, "do": [
            {"act": "light_toggle" if shines else "toggle", "object": target} if target
            else {"act": "say", "text": text or "Click!"}]}]},
        "sounds": {"sound": {"name": called(text or "fire") or "fire",
                             "reach": round(min(60, max(12, across * 5)), 1)}},
        "loose": {"body": {"weight": _weight(size, kind), "bounce": 0.7 if kind == "ball" else 0.05,
                           "shape": ROUND.get(kind or "", "box")}},
        "finish": {"rules": [{"when": "touch", "do": [{"act": "win", "text": text or "You made it!"}]}]},
        "enemy": {"foe": foe},
        "danger": {"rules": [{"when": "touch", "do": [
            {"act": "say", "text": text or "Ouch! Back to the start."}, {"act": "send_player"}]}]},
    }
    return Parts.model_validate(ready[name]) if name in ready else None
