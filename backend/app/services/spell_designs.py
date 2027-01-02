"""Several designs of one spell, for the person to pick from (#483). Nothing is in the world until then.

They differ in how many there are, how large they are and how they get to the enemy, never only in color. What the
sentence said stays as it was in every one of them: its key, its number, its size, how hard it hits and whom.
"""

from __future__ import annotations

import random
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, NamedTuple

from app.services.designs import MAX_ROUNDS, NoDesign
from app.services.spell_helpers import MOST_HELPERS, Helper, called, resized, whole
from app.services.spell_fields import measures
from app.services.spell_looks import HAS, HAS_A_SPACE
from app.services.spell_things import MOST_THINGS, Thing, is_called, large, named_for, scaled
from app.services.spells import (
    A_SECOND, FALLING, FILLS, FREE, MOST_AT_ONCE, ONLY_FILLS, ONLY_YOU, PLAIN, SHIP_SPEED, SIZES, USUAL, FieldShape,
    Spell, complete_part, field_called, usual_damage, usual_field,
)

Design = dict[str, Any]
COUNT = 4


@dataclass
class Recipe:
    """What the designs are made from: the spell that the sentence asks for, and which parts of it it named."""

    spell: dict[str, Any]
    # Of element, count, way, moves, damage, size, speed, name, tall, long, wide and high: what has to stay.
    said: list[str]
    notes: list[str] = field(default_factory=list)
    mood: str | None = None
    # Designs that were shown already, so that others really are others.
    seen: list[str] = field(default_factory=list)


class Plan(NamedTuple):
    """One way for a spell to be. What the sentence said goes over it."""

    name: str
    says: str
    element: str
    moves: str = "fan"
    way: str = "throw"
    count: int = 12
    size: float = 1.0
    speed: float = 1.0
    look: dict[str, float] = {}
    # Something else that comes with the same press, and the share of the harm that it does.
    more: tuple[dict[str, Any], float] | None = None
    # What a model is made of, where that is part of the design.
    shown: str = ""
    # How much longer, wider and higher a space is than one of its outline usually is.
    sizes: dict[str, float] = {}
    # It fills a space, and `moves` is its outline.
    space: bool = False


# fmt: off
_PLANS = (
    Plan("Ice volley", "{n} from around your shoulders, all in one fan", "ice"),
    Plan("Hailstorm", "{n} fall from the sky, all over the enemy", "ice", way="fall", count=26, size=0.7, speed=1.15),
    Plan("Ice fangs", "{n} break out of the ground under the enemy", "ice", "rise", count=9, size=1.35),
    Plan("Closing ring", "{n} stand all around the enemy, then close in at once", "ice", "around", count=14),
    Plan("Frost drill", "{n} wind around one line on their way", "ice", "drill", count=18, size=0.8),
    Plan("Ice needles", "{n} one after the other in a straight line", "ice", "stream", count=26, size=0.55, speed=1.3),
    Plan("Winter swarm", "{n} come in wide curves from both sides", "ice", "swarm", count=18, size=0.75),
    Plan("Ice lances", "{n} side by side, all at the same moment", "ice", "row", count=7, size=1.5, speed=0.9),
    Plan("Ice mortar", "{n} fly up in a high arc and come down on the enemy", "ice", "lob", count=10, size=1.1),
    Plan("Great spear", "{n}, huge and slow", "ice", count=1, size=2.7, speed=0.75, look={"pitch": 0.7, "loud": 1.3}),
    Plan("Ice whirl", "{n} turn above the enemy, then wind down on it", "ice", "drill", "fall", 16, 0.85),
    Plan("Falling curtain", "{n} come down along a line, from one end to the other", "ice", "row", "fall", 12, 1.1),
    Plan("Ice downpour", "{n} from one spot in the sky, one after the other", "ice", "stream", "fall", 20, 0.8, 1.2),

    Plan("Fireballs", "{n} from around your shoulders, all in one fan", "fire", count=5),
    Plan("Meteors", "{n} fall from the sky, large and heavy", "fire", way="fall", count=3, size=2.0, speed=0.8,
         look={"pitch": 0.75, "loud": 1.25}),
    Plan("Eruption", "{n} burst out of the ground under the enemy", "fire", "rise", count=8, size=1.1),
    Plan("Ring of fire", "{n} burn all around the enemy, then close in at once", "fire", "around", count=10),
    Plan("Fire whirl", "{n} wind around one line on their way", "fire", "drill", count=10, size=0.8),
    Plan("Flame stream", "{n} one after the other, like a jet of fire", "fire", "stream", count=24, size=0.6, speed=1.2,
         look={"trail": 1.5}),
    Plan("Firestorm", "{n} come in wide curves from both sides", "fire", "swarm", count=14, size=0.7),
    Plan("Wall of fire", "{n} side by side, all at the same moment", "fire", "row", count=7, size=1.1),
    Plan("Firebombs", "{n} fly up in a high arc and come down on the enemy", "fire", "lob", count=6, size=1.3),
    Plan("Comet", "{n}, huge and slow, with a long tail", "fire", count=1, size=2.8, speed=0.7,
         look={"trail": 1.9, "pitch": 0.7, "loud": 1.3}),
    Plan("Burning rain", "{n} from one spot in the sky, one after the other", "fire", "stream", "fall", 12, 0.9, 1.1),
    Plan("Fire curtain", "{n} come down along a line, from one end to the other", "fire", "row", "fall", 9, 1.1),
    Plan("Falling whirl", "{n} turn above the enemy, then wind down on it", "fire", "drill", "fall", 10, 0.9),

    Plan("Lightning", "{n} from the sky, one soon after the other", "lightning", way="fall", count=3),
    Plan("Thunderclap", "{n} from the sky, thick and loud", "lightning", way="fall", count=1, size=2.5,
         look={"bright": 1.3, "loud": 1.6, "pitch": 0.7}),
    Plan("Thunderstorm", "{n} from the sky, thin and without a pause", "lightning", "stream", "fall", 12, 0.7),
    Plan("Lightning hands", "{n} jump from your hands", "lightning", count=5),
    Plan("Cage of lightning", "{n} jump at the enemy from all around", "lightning", "around", count=12, size=0.8),
    Plan("Crackling beam", "{n} from one hand, without a pause", "lightning", "stream", count=16, size=0.7),
    Plan("Ground strike", "{n} shoot up out of the ground", "lightning", "rise", count=6, size=1.2),
    Plan("Lightning fence", "{n} from the sky along a line, from one end to the other", "lightning", "row", "fall", 7),
    Plan("Lightning comb", "{n} shoot straight ahead, side by side", "lightning", "row", count=7),

    Plan("Rocks", "{n} tear out of the ground around you, hang there and fly at the enemy", "stone", count=6),
    Plan("Boulder", "{n}, huge and slow", "stone", count=1, size=2.6, speed=0.75, look={"pitch": 0.7, "loud": 1.3}),
    Plan("Rockslide", "{n} fall from the sky, all over the enemy", "stone", way="fall", count=14, size=1.1),
    Plan("Stone fangs", "{n} break out of the ground under the enemy", "stone", "rise", count=8, size=1.2),
    Plan("Stone circle", "{n} come up all around the enemy, then close in at once", "stone", "around", count=10),
    Plan("Catapult", "{n} fly up in a high arc and come down on the enemy", "stone", "lob", count=5, size=1.4),
    Plan("Stone drill", "{n} wind around one line on their way", "stone", "drill", count=12, size=0.75),
    Plan("Gravel blast", "{n} one after the other in a straight line", "stone", "stream", count=26, size=0.5,
         speed=1.3),
    Plan("Stone swarm", "{n} come in wide curves from both sides", "stone", "swarm", count=14, size=0.8),
    Plan("Stone rank", "{n} side by side, all at the same moment", "stone", "row", count=6, size=1.25, speed=0.9),
    Plan("Falling boulders", "{n} from one spot in the sky, one after the other", "stone", "stream", "fall", 6, 1.8,
         0.9),
    Plan("Stone hail", "{n} come down along a line, from one end to the other", "stone", "row", "fall", 10, 1.1),

    Plan("Ghost ship", "One ship that rises on your left", "ghost"),
    Plan("Two ghost ships", "One on your left, and a smaller one on your right a moment later", "ghost",
         more=({"element": "ghost", "after": 0.9}, 0.4)),
    Plan("Ship in a storm", "One ship, and lightning that strikes around its target", "ghost",
         more=({"element": "lightning", "way": "fall", "moves": "stream", "count": 5, "after": 0.5}, 0.3)),
    Plan("Ship out of the cold", "One ship, and ice that rises where it strikes", "ghost",
         more=({"element": "ice", "moves": "rise", "count": 9, "after": 2.1}, 0.3)),
    Plan("Ghostly cutter", "A small ship, twice as fast", "ghost", size=0.6, speed=1.9),
    Plan("Ghost galleon", "A huge ship, slow and heavy", "ghost", size=1.7, speed=0.65,
         look={"pitch": 0.8, "loud": 1.25}),

    Plan("Dark wall", "One straight block of glass", "dark", "wall"),
    Plan("Dark shards", "Single blades of glass, with darkness between them", "dark", "shards"),
    Plan("Rising dark", "Low before you, and higher towards the far end", "dark", "rising"),
    Plan("Dark hall", "A high middle with a low side on each hand", "dark", "hall"),
)
# How a space that a spell fills can differ when its outline was said (#439). What comes with it is another of the same
# kind, and how much longer, wider and higher that one is.
_SPACES: dict[str, tuple[tuple[str, str, dict[str, float], dict[str, Any] | None], ...]] = {
    "line": (("{Of} line", "It runs straight ahead", {}, None),
             ("Broad {of} line", "Broader and shorter", {"wide": 2.4, "long": 0.75}, None),
             ("High {of} line", "Nearly twice as high", {"high": 1.9}, None),
             ("Long {of} line", "It runs much further", {"long": 1.8}, None),
             ("Low {of} line", "Low and broad, like a carpet", {"high": 0.7, "wide": 1.8}, None)),
    "wall": (("{Of} wall", "One wall across your way", {}, None),
             ("High {of} wall", "Nearly twice as high", {"high": 1.9}, None),
             ("Long {of} wall", "Nearly twice as long, and a little lower", {"long": 1.8, "high": 0.8}, None),
             ("Two {of} walls", "One in front of you, and one where you aim", {}, {"at": True, "after": 0.5}),
             ("Thick {of} wall", "Three times as thick", {"wide": 3.0}, None)),
    "ring": (("{Of} ring", "One ring, all the way round", {}, None),
             ("High {of} ring", "Tall and thin, like a tower without a roof", {"high": 2.0, "wide": 0.8}, None),
             ("Wide {of} ring", "Much wider, and lower", {"long": 1.7, "high": 0.75}, None),
             ("Two {of} rings", "One ring, and a wider one around it a moment later", {}, {"long": 1.8, "after": 0.7}),
             ("Small {of} ring", "A tight ring with little room inside", {"long": 0.6}, None)),
    "dome": (("{Of} dome", "One round dome", {}, None),
             ("Great {of} dome", "Much larger to every side", {"long": 1.7, "high": 1.6}, None),
             ("Flat {of} dome", "Wide and low, like a shell", {"long": 1.35, "high": 0.55}, None),
             ("Small {of} dome", "A small dome, just large enough to stand in", {"long": 0.55, "high": 0.65}, None),
             ("Two {of} domes", "One dome, and a larger one over it a moment later", {},
              {"long": 1.6, "high": 1.5, "after": 0.7})),
    "cone": (("{Of} cone", "It opens wider the further it goes", {}, None),
             ("Narrow {of} cone", "Narrower, and it goes further", {"wide": 0.5, "long": 1.5}, None),
             ("Wide {of} cone", "A wide fan close in front of you", {"wide": 1.7, "long": 0.8}, None),
             ("Two {of} cones", "One cone, and a longer one a moment later", {}, {"long": 1.5, "after": 1.2}),
             ("High {of} cone", "Nearly twice as high", {"high": 1.9}, None)),
    "path": (("{Of} path", "It follows your steps", {}, None),
             ("Broad {of} path", "Nearly twice as broad", {"wide": 1.9}, None),
             ("High {of} path", "High on both sides of your steps", {"high": 2.0}, None),
             ("Long {of} path", "It reaches much further back", {"long": 1.9}, None),
             ("Low {of} path", "Narrow, and only as high as your knees", {"high": 0.55, "wide": 0.7}, None)),
}
_OF = {"dark": "dark", "ice": "ice", "fire": "fire", "lightning": "lightning", "mist": "mist"}
# What each is when nobody said what it's made of.
_MADE_OF = {"dark": "Dark glass that takes the light", "ice": "Crystals that nobody on foot gets through",
            "fire": "Flames from the ground up", "lightning": "Bolts without a pause",
            "mist": "Thick mist that hides you"}
# How a model gets to the enemy (#434). `moves` is how it goes.
_SENDS = (
    Plan("From the sky", "{who} drop{s} onto the enemy from high above", "thing", "fall", "fall", 1),
    Plan("Thrown", "{who} hang{s} beside you, then fl{y} at the enemy", "thing", "throw", count=1),
    Plan("Out of the ground", "{who} break{s} out of the ground under the enemy", "thing", "rise", count=1),
    Plan("Head-on", "{who} charge{s} through everyone between you and the enemy", "thing", "drive", count=1),
    Plan("A rain of them", "{who} drop from the sky, one soon after the other", "thing", "fall", "fall", 6, 0.6),
    Plan("A volley", "{who} fly at the enemy from around your shoulders", "thing", "throw", count=5, size=0.55),
    Plan("A stampede", "{who} charge side by side, through everyone on their way", "thing", "drive", count=3, size=0.8),
    Plan("A thicket", "{who} break out of the ground all around the enemy", "thing", "rise", count=5, size=0.65),
    Plan("Colossal", "{who} fall{s} from the sky, slow and with a deep sound", "thing", "fall", "fall", 1, 2.2, 0.7,
         look={"pitch": 0.7, "loud": 1.3}),
    Plan("Pale ghost", "{who} glide{s} through everyone between you and the enemy", "thing", "drive", count=1,
         size=1.3, shown="ghost"),
    Plan("Red hot", "{who} fall{s} from the sky with flames around {it}", "thing", "fall", "fall", 1, shown="fire"),
    Plan("Burning throw", "{who} fl{y} at the enemy with flames behind {it}", "thing", "throw", count=1, shown="fire"),
    Plan("Ice statue", "{who} break{s} out of the ground under the enemy", "thing", "rise", count=1, size=1.2,
         shown="ice"),
    Plan("Falling ice", "{who} drop{s} from the sky and shatter{s}", "thing", "fall", "fall", 1, shown="ice"),
    Plan("Stone statue", "{who} break{s} out of the ground under the enemy", "thing", "rise", count=1, size=1.2,
         shown="stone"),
    Plan("Falling ghost", "{who} sink{s} out of the sky onto the enemy", "thing", "fall", "fall", 1, 1.3, 0.8,
         shown="ghost"),
    Plan("Burning run", "{who} charge{s} through everyone on the way, with flames behind {it}", "thing", "drive",
         count=1,
         shown="fire"),
    Plan("Cold throw", "{who} fl{y} at the enemy and shatter{s}", "thing", "throw", count=1, shown="ice"),
)
# How somebody comes whom a spell calls, and how the player gets where the spell lands.
_CALLS = (
    Plan("Out of the ground", "Rocks break out of the ground, with {who} between them", "stone", "rise", count=7,
         size=1.15),
    Plan("Struck down", "One bolt of lightning hits the ground and leaves {who} behind", "lightning", way="fall",
         count=1, size=1.9, look={"bright": 1.2, "loud": 1.3, "pitch": 0.8}),
    Plan("Out of the fire", "A ball of fire falls from the sky, with {who} inside", "fire", way="fall", count=1,
         size=2.2, speed=0.9, look={"trail": 1.6, "pitch": 0.8}),
    Plan("Out of the frost", "Shards of ice close in on one spot, with {who} where they meet", "ice", "around",
         count=14),
    Plan("Stone circle", "Rocks come up in a ring and close in, with {who} where they meet", "stone", "around",
         count=10),
    Plan("Ring of fire", "Flames burn in a ring and close in, with {who} where they meet", "fire", "around", count=10),
    Plan("In a thunderstorm", "Bolts strike without a pause, and {who} with the first", "lightning", "stream", "fall",
         7, 0.9),
    Plan("With the hail", "Ice falls from the sky, and {who} with it", "ice", way="fall", count=20, size=0.7),
    Plan("Ice out of the ground", "Ice breaks out of the ground, with {who} between it", "ice", "rise", count=9,
         size=1.2),
    Plan("Out of the flames", "Flames burst out of the ground, with {who} between them", "fire", "rise", count=8),
)
_JUMPS = (
    Plan("Flash", "One bolt of lightning, and you stand where it hits", "lightning", way="fall", count=1, size=1.6),
    Plan("Ember step", "A ball of fire flies ahead, and you stand where it lands", "fire", count=1, size=1.5,
         speed=1.6),
    Plan("Frost step", "Ice breaks out of the ground, and you stand between it", "ice", "rise", count=9),
    Plan("Stone step", "Rocks break out of the ground, and you stand between them", "stone", "rise", count=6),
    Plan("Comet step", "Fire falls from the sky, and you come down with it", "fire", way="fall", count=1, size=2.0,
         speed=1.2),
    Plan("Storm step", "Bolts strike without a pause, and you come with the first", "lightning", "stream", "fall", 6,
         0.8),
    Plan("Ice step", "A row of ice flies ahead, and you stand where it lands", "ice", "row", count=5, speed=1.5),
    Plan("Stone throw", "One rock flies ahead, and you stand where it lands", "stone", count=1, size=1.4, speed=1.4),
)
# Who else could come, when nobody says who.
_ANYBODY = ("wolf", "golem", "knight", "bear", "wraith", "griffin", "skeleton", "tiger", "treant", "hellhound", "lion")
# The same one in other ways: what the card calls it, how many more, and the size, health, harm and pace next to theirs.
_OTHERWISE = (("A pack", 3, 0.78, 0.45, 0.5, 1.1), ("A giant", 1, 1.6, 2.0, 1.7, 0.85),
              ("A pair", 2, 0.9, 0.65, 0.65, 1.0), ("A quick one", 1, 0.8, 0.7, 0.9, 1.5))
# What is said of a plan for many when the sentence asks for one.
_ONE = {
    ("fan", "throw"): "flies straight from above your shoulder", ("fan", "fall"): "falls from the sky onto the enemy",
    ("rise", "throw"): "breaks out of the ground under the enemy",
    ("around", "throw"): "appears behind the enemy, then strikes", ("drill", "throw"): "winds its way to the enemy",
    ("stream", "throw"): "leaves your hand at once, in a straight line",
    ("swarm", "throw"): "swings out to the side and comes back in a wide curve",
    ("row", "throw"): "flies low and straight", ("lob", "throw"): "flies up in a high arc and comes down on the enemy",
    ("drill", "fall"): "turns above the enemy, then winds down on it",
    ("row", "fall"): "comes down right above the enemy", ("stream", "fall"): "comes down at once from high above",
}
# When a sentence says everything about how they move, designs are lighter or heavier instead.
_WEIGHTS = (
    ("Steady", "as large and fast as usual", {}),
    ("Heavy", "larger and slower, with a deeper sound", {"size": 1.6, "speed": 0.65, "pitch": 0.75, "loud": 1.2}),
    ("Quick", "smaller and faster, with a thin trail", {"size": 0.65, "speed": 1.6, "trail": 0.6, "pitch": 1.2}),
    ("Blazing", "with long trails and a strong light around them", {"trail": 2.0, "light": 1.8, "bright": 1.4}),
)
# What "more like this" changes.
_LIKE = (
    ("more of them, and smaller", "Many", {"count": 1.7, "size": 0.75}),
    ("fewer and larger", "Few", {"count": 0.5, "size": 1.5}),
    ("larger and slower", "Heavy", {"size": 1.6, "speed": 0.65, "pitch": 0.8}),
    ("smaller and faster", "Quick", {"size": 0.65, "speed": 1.5, "pitch": 1.15}),
    ("brighter, with longer trails", "Bright", {"bright": 1.5, "light": 1.7, "trail": 1.8}),
    ("with a softer light and less noise", "Soft", {"loud": 0.55, "bright": 0.7, "light": 0.6, "trail": 0.7}),
)
# The same way for a model, when everything else about it was said.
_PACES = (
    ("Slow", "slower, with a deeper sound", {"speed": 0.6, "pitch": 0.75}),
    ("Swift", "much faster, with a sharper sound", {"speed": 1.7, "pitch": 1.2}),
    ("Loud", "with a much deeper and louder sound", {"loud": 1.6, "pitch": 0.65}),
    ("Huge", "nearly twice as large", {"size": 1.8}),
    ("Small", "half as large, and faster", {"size": 0.5, "speed": 1.4}),
)
# What else can be different about a model that somebody liked.
_LIKE_A_THING = (
    ("as a pale ghost", "Ghostly", {"shown": "ghost"}), ("made of ice", "Frozen", {"shown": "ice"}),
    ("with flames around it", "Burning", {"shown": "fire"}), ("made of stone", "Stone", {"shown": "stone"}),
)
# The same for somebody that a spell calls: how many, and the size, health, harm and pace next to theirs.
_ALIKE = (
    ("Huge", "much larger and stronger", 1, 1.7, 2.0, 1.7, 0.85),
    ("Three", "three smaller ones", 3, 0.8, 0.5, 0.5, 1.1),
    ("Quick", "smaller and faster", 1, 0.75, 0.8, 0.9, 1.6), ("Two", "two of them", 2, 1.0, 0.7, 0.7, 1.0),
    ("Tough", "with twice the health, and slower", 1, 1.15, 2.0, 1.0, 0.8),
)
# The same for dark glass.
_MEASURES = (
    ("Long", "half as long again", {"long": 1.5}), ("Wide", "nearly twice as wide", {"wide": 1.8}),
    ("High", "nearly twice as high", {"high": 1.8}), ("Narrow", "low and narrow", {"high": 0.6, "wide": 0.6}),
    ("Pitch", "nearly black inside", {"darkness": 1.35}),
    ("Faint", "a veil that light comes through", {"darkness": 0.6}),
)
# The same for a space with any outline. A dome has no width of its own.
_ROOMS = (
    ("Larger", "larger to every side", {"long": 1.5, "high": 1.3}),
    ("Higher", "nearly twice as high", {"high": 1.8}),
    ("Smaller", "smaller to every side", {"long": 0.65, "high": 0.8}),
    ("Broader", "nearly twice as broad", {"wide": 1.8}),
    ("Lasting", "and it stays twice as long", {"stays": 2.0}),
    ("Brief", "but gone in half the time", {"stays": 0.5}),
)
_MOODS = {
    "calm": ("Calmer", {"speed": 0.75, "bright": 0.8, "light": 0.6, "loud": 0.6, "trail": 0.7}),
    "wild": ("Wilder", {"speed": 1.3, "bright": 1.3, "light": 1.5, "loud": 1.2, "trail": 1.7}),
    "heavy": ("Heavier", {"size": 1.35, "speed": 0.8, "loud": 1.2, "pitch": 0.75}),
}
STYLE = {"text": "Four more", "answers": [{"id": name, "label": label} for name, (label, _) in _MOODS.items()]}
# The same answers as words in the chat.
WISHES = {
    "calm": r"(?:more )?(?:calm(?:er)?|quiet(?:er)?|gentler?|soft(?:er)?|peaceful)(?: ones)?",
    "wild": r"(?:more )?(?:wild(?:er)?|crazy|crazier|dramatic|spectacular|intense)(?: ones)?",
    "heavy": r"(?:more )?(?:heavy|heavier|massive|powerful)(?: ones)?",
}
# fmt: on


def recipe_of(
    spell: Spell, notes: tuple[str, ...] = (), free: bool = False, anybody: bool = False, about: tuple[str, ...] = ()
) -> Recipe:
    """What a sentence asked for. `free` when it didn't say what the spell is made of, `anybody` when it calls
    somebody without saying who, and `about` is what it said of a model: its size, how it goes and what it's of."""
    kept = spell.model_dump(exclude_none=True, exclude={"id"})
    said = [part for part in ("count", "way", "moves", "damage", "name", "key", "tall") if kept.get(part) is not None]
    said += [] if free else ["element"]
    said += about
    said += [part for part, value in (kept.get("look") or {}).items() if value != PLAIN[part]]
    if kept.get("speed") not in (None, SHIP_SPEED) and "speed" not in said:
        said.append("speed")
    if spell.field:
        kept["field"] = spell.field.saved()
        usual = FieldShape.model_validate(usual_field(spell.element, spell.field.outline))
        said += [part for part in ("form", "long", "wide", "high", "darkness", "stays")
                 if getattr(spell.field, part) != getattr(usual, part)]
    if call := _call(kept):
        helper = call["helper"]
        usual_, health = whole(None if anybody else Helper(look=helper["look"]))
        said += [] if anybody else ["who"]
        said += ["many"] if helper.get("count", 1) != 1 else []
        said += ["stature"] if (
            list(helper.get("size") or usual_["size"]) != usual_["size"] or call["much"] not in (0, health)) else []
    if free and _only_you(kept):
        # Somebody can come, and go, in any light.
        said = [part for part in said if part not in ("way", "moves", "count")]
    elif free and _mine(kept):
        # What helps somebody comes down as a light, and only how it comes is open.
        said = [*(part for part in said if part != "way"), "element"]
    return Recipe(kept, said, list(notes))


def _mine(kept: dict[str, Any]) -> bool:
    """Whether everything that it does is for the player and those at their side."""
    does = kept.get("does") or []
    return bool(does) and all(effect["whom"] in ("you", "allies") for effect in does)


def _call(kept: dict[str, Any]) -> dict[str, Any] | None:
    """What of a spell calls somebody."""
    return next((effect for effect in kept.get("does") or [] if effect["what"] == "summon"), None)


def _only_you(kept: dict[str, Any]) -> bool:
    """Whether it does nothing but call somebody or take the player somewhere."""
    does = kept.get("does") or []
    return bool(does) and all(effect["what"] in ONLY_YOU for effect in does)


def _plans(recipe: Recipe) -> tuple[Plan, ...]:
    """The ways that fit what it's for."""
    if recipe.spell["element"] == "thing":
        return _SENDS
    if _is_space(recipe):
        return _spaces(recipe)
    if not _mine(recipe.spell):
        return _PLANS
    return _CALLS if _call(recipe.spell) else _JUMPS if any(
        effect["what"] == "jump" for effect in recipe.spell["does"]) else _PLANS


def _is_space(recipe: Recipe) -> bool:
    """Whether it fills a space, other than with a line of dark glass: that has forms of its own."""
    field = recipe.spell.get("field")
    return bool(field) and (recipe.spell["element"] != "dark" or field.get("outline", "line") != "line"
                            or "element" not in recipe.said or "outline" in recipe.said and "form" not in recipe.said)


def _spaces(recipe: Recipe) -> tuple[Plan, ...]:
    """Every way for the space of this spell to be."""
    element, outline = recipe.spell["element"], recipe.spell["field"].get("outline", "line")
    if "element" not in recipe.said:
        kinds = [element, *(fill for fill in _MADE_OF if fill != element)]
        return tuple(Plan(f"{outline.capitalize()} of {FILLS[fill]}", _MADE_OF[fill], fill, outline, space=True) for fill in kinds)
    if "outline" not in recipe.said:
        # One of each outline, the usual one first.
        each = [outline, *(other for other in _SPACES if other != outline)]
        return tuple(Plan(field_called(element, {"outline": other}), _SPACES[other][0][1], element, other, space=True)
                     for other in each)
    return tuple(
        Plan(name.replace("{Of}", _OF[element].capitalize()).replace("{of}", _OF[element]), says, element, outline,
             sizes=sizes, more=(more, 0.5) if more else None, space=True) for name, says, sizes, more in _SPACES[outline])


def _space(
    recipe: Recipe, plan: Plan, changes: tuple[dict[str, float], ...]
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The field of a design, with what the sentence said of it, and what comes with it."""
    kept, element, outline = recipe.spell["field"], plan.element, plan.moves
    field = {**usual_field(element, outline), **{part: kept[part] for part in ("darkness", "stays", "blinds")}}
    if outline == kept.get("outline", "line"):
        field |= kept
    else:
        field |= {part: kept[part] for part in ("long", "wide", "high") if part in recipe.said}
        field |= {"at": kept["at"]} if kept.get("at") else {}
    for change in (plan.sizes, *changes):
        for part, times in change.items():
            if part in field and part not in recipe.said:
                field[part] = _sized(part, field[part] * times, outline)
    more = []
    if plan.more:
        other = {**field}
        for part, times in plan.more[0].items():
            if part in ("long", "wide", "high"):
                other[part] = _sized(part, other[part] * times, outline)
        if plan.more[0].get("at"):
            other = {part: value for part, value in other.items() if part != "at"} | (
                {} if field.get("at") else {"at": "aim"})
        more = [{"element": element, "field": FieldShape.model_validate(other).saved(),
                 "after": plan.more[0]["after"]}]
    return FieldShape.model_validate(field).saved(), more


def _sized(part: str, value: float, outline: str) -> float:
    least, most = {"darkness": (0, 1), "stays": (1, 120)}.get(part) or SIZES[outline][part][:2]
    return round(min(most, max(least, value)), 2 if part == "darkness" else 1)


def _comes(recipe: Recipe, design: Design, at: int, rng: random.Random) -> Design:
    """The same spell with who comes in this design, and that on its card. The first has the one that was asked for."""
    spell = design["spell"]
    effect = _call(spell)
    if effect is None:
        return design
    helper, much = effect["helper"], effect["much"]
    if "who" not in recipe.said:
        others = [kind for kind in _ANYBODY if kind not in recipe.seen] or list(_ANYBODY)
        kind = others[0] if at == 0 and not recipe.seen else rng.choice(others)
        recipe.seen.append(kind)
        helper, much = whole(Helper(look={"kind": kind}, count=helper["count"]))
    elif at and "stature" not in recipe.said:
        ways = [way for way in _OTHERWISE if "many" not in recipe.said or way[1] == 1]
        helper, much = _otherwise(helper, much, *ways[(at - 1 + len(recipe.seen) // COUNT) % len(ways)][1:],
                                  many="many" not in recipe.said)
    return _with_helper(design, helper, much)


def _otherwise(helper: dict[str, Any], much: float, count: int, size: float, health: float, harm: float, pace: float,
               many: bool = True) -> tuple[dict[str, Any], float]:
    return {
        **helper, "count": min(MOST_HELPERS, count) if many else helper["count"],
        "size": resized(helper, max(0.3, min(12.0, helper["size"][1] * size))),
        "strength": round(max(4.0, helper["strength"] * harm), 1),
        "speed": round(min(8.0, max(1.2, helper["speed"] * pace)), 1),
    }, float(round(max(20.0, much * health)))


def _with_helper(design: Design, helper: dict[str, Any], much: float) -> Design:
    does = [{**effect, "helper": helper, "much": much} if effect["what"] == "summon" else effect
            for effect in design["spell"]["does"]]
    who, each = called(helper), "each " if helper["count"] > 1 else ""
    says = design["differs"].split(". ")[0].replace("{who}", who).rstrip(".")
    if who not in says:
        says += f", and {who} comes" if helper["count"] == 1 else f", and {who} come"
    about = f"{each}{helper['size'][1]:g} m tall, with {much:g} health"
    spell = {**design["spell"], "does": does}
    if design["name"] == spell["name"] and _only_you(spell):
        # Its name says who comes, and the card how.
        spell["name"] = f"Call {who}"[:60]
    return {**design, "differs": f"{says}. {about[0].upper()}{about[1:]}.", "spell": spell}


def _fits(recipe: Recipe, plan: Plan) -> bool:
    """Whether a plan says nothing else than the sentence did."""
    kept, said = recipe.spell, recipe.said
    if "element" in said and plan.element != kept["element"] or plan.element == "dark" and kept["element"] != "dark":
        return False
    if plan.element == "thing":
        return not (
            "goes" in said and plan.moves != kept["thing"]["goes"] or "shown" in said and plan.shown
            # Six of them are another design only when nobody said how many, or how hard each one hits.
            or plan.count != _count(recipe, plan.count) or plan.size > 2 and "size" in said)
    if plan.space:
        return not (plan.more and (kept.get("more") or kept.get("does")) or set(plan.sizes) & set(recipe.said)
                    or plan.more and {"long", "high"} & set(recipe.said) & set(plan.more[0]))
    if plan.element in ("dark", "ghost"):
        # Something else with it would do more than what was asked for.
        if plan.more and (kept.get("more") or kept.get("does")):
            return False
        return not ("form" in said or plan.size != 1 and {"tall", "speed"} & set(said))
    return not (
        "way" in said and plan.way != kept["way"] or "moves" in said and plan.moves != kept["moves"]
        or "moves" in said and kept["moves"] not in FALLING and plan.way == "fall"
        or "way" in said and kept["way"] == "throw" and plan.moves in ("around", "rise")
        # One that is huge because it's alone isn't a design for twenty.
        or plan.count == 1 and (_count(recipe, 1) != 1 or "size" in said))


def _count(recipe: Recipe, wanted: int) -> int:
    """How many: what was said, or as many as it takes for what each of them does, or what the design has."""
    kept = recipe.spell
    if "count" in recipe.said:
        return kept["count"]
    if "damage" in recipe.said or kept.get("does") and not _only_you(kept):
        return USUAL[kept["element"]].count
    return max(1, min(MOST_AT_ONCE, wanted))


def _look(recipe: Recipe, element: str, *changes: dict[str, float]) -> dict[str, Any] | None:
    """What the sentence said of its look, with what a design changes about the rest."""
    look = {**PLAIN, **(recipe.spell.get("look") or {})}
    mood = _MOODS[recipe.mood][1] if recipe.mood else {}
    for change in (*changes, mood):
        for part, times in change.items():
            if part in HAS[element] and part not in recipe.said:
                least, most = (0.5, 2) if part == "pitch" else (0.3, 2.5)
                look[part] = round(min(most if part != "size" else 3, max(least, look[part] * times)), 2)
    return look if look != PLAIN else None


def _design(recipe: Recipe, plan: Plan, name: str, says: str, *changes: dict[str, float]) -> Design:
    kept, element = recipe.spell, plan.element
    spell: dict[str, Any] = {part: kept[part] for part in ("key", "aim", "reach", "cooldown", "does", "more", "after")
                             if part in kept}
    spell |= {"element": element, "name": kept.get("name") or name}
    if element == "thing":
        made, says = _thing(recipe, plan, says, changes)
        spell |= made
        spell["name"] = kept.get("name") or named_for(made["thing"], made["count"])
        look = _look(recipe, element, {"speed": plan.speed, **plan.look}, *changes)
    elif plan.space:
        spell["field"], more = _space(recipe, plan, changes)
        spell |= {"more": more} if more and not spell.get("more") else {}
        if not kept.get("name"):
            spell["name"] = field_called(element, spell["field"])
        if element not in ONLY_FILLS:
            harm = kept["damage"] if kept.get("damage") else A_SECOND
            spell["damage"] = harm
            for part in more:
                part["damage"] = harm
        stays = spell["field"]["stays"]
        says = f"{says}: {measures(spell['field'])}" + (f", for {stays:g} seconds" if stays != 12 else "")
        look = _look(recipe, element, plan.look, *({part: times for part, times in change.items() if part in HAS_A_SPACE}
                                                   for change in changes))
        look = {**look, "size": 1.0, "speed": 1.0, "trail": 1.0} if look else None
        look = None if look == PLAIN else look
    elif element == "dark":
        spell["field"] = {**FieldShape().model_dump(), **(kept.get("field") or {})}
        if "form" not in recipe.said:
            spell["field"]["form"] = plan.moves
        look = _look(recipe, element, plan.look, *changes)
    elif element == "ghost":
        tall, speed = kept.get("tall") or 6.0, kept.get("speed") or SHIP_SPEED
        mood = _MOODS[recipe.mood][1] if recipe.mood else {}
        for change in (*changes, mood):
            tall *= change.get("size", 1) if "tall" not in recipe.said else 1
            speed *= change.get("speed", 1) if "speed" not in recipe.said else 1
        whole = kept.get("damage") or 100.0
        spell |= {"tall": round(min(30.0, max(1.0, tall * plan.size)), 1),
                  "speed": round(min(60.0, max(3.0, speed * plan.speed)), 1),
                  "damage": round(whole * (1 - (plan.more[1] if plan.more else 0)), 1)}
        spell |= {"color": kept["color"]} if kept.get("color") else {}
        look = _look(recipe, element, plan.look, *changes)
        if plan.more and not spell.get("more"):
            part = {**plan.more[0]}
            part["damage"] = round(whole * plan.more[1] / part.get("count", 1), 2)
            if part["element"] == "ghost":
                part |= {"tall": round(spell["tall"] * 0.7, 1), "speed": spell["speed"]}
                part |= {"color": spell["color"]} if "color" in spell else {}
            spell["more"] = [part]
    else:
        many = {name: value for change in changes for name, value in change.items() if name == "count"}
        count = _count(recipe, round(plan.count * many.get("count", 1)))
        spell |= {"way": plan.way, "moves": plan.moves, "count": count,
                  "damage": kept["damage"] if "damage" in recipe.said else usual_damage(count)}
        # Thirty of them leave less room for each than three.
        size = 1 + (plan.size - 1) * min(1.0, plan.count / count) ** 0.5 if plan.size > 1 else plan.size
        look = _look(recipe, element, {"size": size, "speed": plan.speed, **plan.look}, *changes)
        things = USUAL[element].one if count == 1 else USUAL[element].many
        if count == 1 and plan.count > 1:
            says = says.replace(plan.says, "{n} " + _ONE[plan.moves, plan.way])
        says = says.replace("{n}", f"{count} {things}" if count > 1 else f"One {things}")
        if kept.get("aim") == "look":
            says = says.replace("the enemy", "the spot you look at")
    if look:
        spell["look"] = look
    made = Spell.model_validate(spell)
    return {"id": uuid.uuid4().hex[:12], "name": name, "differs": says[0].upper() + says[1:], "plan": plan.name,
            "spell": {**made.model_dump(exclude_none=True), **_whole(made)}}


def _thing(recipe: Recipe, plan: Plan, says: str, changes: tuple[dict[str, Any], ...]) -> tuple[dict[str, Any], str]:
    """The model that a design sends, and what its card says of it."""
    kept, thing = recipe.spell, Thing.model_validate(recipe.spell["thing"])
    mood = _MOODS[recipe.mood][1] if recipe.mood else {}
    times, many, shown = plan.size, 1.0, plan.shown
    for change in (*changes, mood):
        times, many, shown = times * change.get("size", 1), many * change.get("count", 1), change.get("shown", shown)
    count = min(MOST_THINGS, _count(recipe, round(max(plan.count, 2 if many > 1 else 1) * many)))
    thing = scaled(thing, 1 if "size" in recipe.said else times)
    thing = thing.model_copy(update={
        "goes": plan.moves, "shown": shown if shown and "shown" not in recipe.said else thing.shown})
    whole, one = thing.saved(), count == 1
    for mark, text in (("{who}", is_called(whole, count)), ("{s}", "s" if one else ""), ("{y}", "ies" if one else "y"),
                       ("{it}", "it" if one else "them")):
        says = says.replace(mark, text)
    if kept.get("aim") == "look":
        says = says.replace("the enemy", "the spot you look at")
    return {"thing": whole, "count": count,
            "damage": kept["damage"] if "damage" in recipe.said else usual_damage(count),
            }, f"{says}. {large(whole)[0].upper()}{large(whole)[1:]}"


def _whole(spell: Spell) -> dict[str, Any]:
    """Everything that the studio needs to draw it, before it's in a world."""
    more = [complete_part(part, None) for part in spell.more or []]
    return {**complete_part(spell, None), **({"more": more} if more else {})}


def fresh(recipe: Recipe, rng: random.Random) -> list[Design]:
    """Four ways for the same words to come true. The first round begins with the one that everybody expects."""
    plans = [plan for plan in _plans(recipe) if _fits(recipe, plan)]
    new = [plan for plan in plans if plan.name not in recipe.seen] or plans
    if len(new) < COUNT and len(plans) >= COUNT:
        new += [plan for plan in plans if plan not in new][:COUNT - len(new)]
    chosen: list[Plan] = [] if recipe.seen else _expected(recipe, new)
    for plan in rng.sample(new, len(new)):
        if len(chosen) >= COUNT:
            break
        # Another kind each time, when nobody said which, and never the same way twice.
        kinds = {each.element for each in chosen}
        if plan not in chosen and ("element" in recipe.said or plan.element not in kinds or len(kinds) > 3):
            chosen.append(plan)
    if len(chosen) < COUNT:
        out = _weights(recipe, chosen or _own(recipe))
    else:
        # One that was shown before comes back with something else about it.
        other = rng.sample(ways := _ways(recipe, _others(chosen[0])), len(ways))
        out = [_other(recipe, plan, *other[at % len(other)]) if plan.name in recipe.seen and other
               else _design(recipe, plan, plan.name, plan.says) for at, plan in enumerate(chosen)]
    out = [_comes(recipe, design, at, rng) for at, design in enumerate(out)]
    recipe.seen = [*recipe.seen, *(design["plan"] for design in out)][-40:]
    return out


def _expected(recipe: Recipe, plans: list[Plan]) -> list[Plan]:
    """The plan that is closest to what a spell of this kind is when nobody says more."""
    usual = USUAL[recipe.spell["element"]]
    if _only_you(recipe.spell) and "element" not in recipe.said:
        return sorted(plans, key=lambda plan: plan.element != recipe.spell["element"])[:1]
    if _is_space(recipe):
        return [plan for plan in plans if plan.element == recipe.spell["element"]
                and plan.moves == recipe.spell["field"].get("outline", "line")][:1]
    return [plan for plan in plans if plan.element == recipe.spell["element"]
            and (plan.element in ("dark", "ghost") or plan.way == (recipe.spell.get("way") or usual.way)
                 or plan.element == "thing" and plan.moves == recipe.spell["thing"]["goes"])][:1]


def _own(recipe: Recipe) -> list[Plan]:
    """The sentence itself as a plan."""
    kept, element = recipe.spell, recipe.spell["element"]
    if element == "thing":
        return [next(plan for plan in _SENDS if plan.moves == kept["thing"]["goes"] and not plan.shown)]
    if _is_space(recipe):
        return [_spaces(recipe)[0]]
    usual = USUAL[element]
    moves = (kept.get("field") or {}).get("form", "wall") if element == "dark" else kept.get("moves") or "fan"
    plan = next((plan for plan in _plans(recipe) if plan.element == element and plan.moves == moves and (
        element in ("dark", "ghost") or plan.way == (kept.get("way") or usual.way))), None)
    return [plan or Plan(usual.name, "{n}", element, moves, kept.get("way") or usual.way, usual.count)]


def _ways(recipe: Recipe, ways: Any) -> list[tuple[str, str, dict[str, float]]]:
    """Those of them that change something the sentence left open."""
    can = _can(recipe.spell["element"]) if "element" in recipe.said else _can("ice") & _can("lightning")
    if ways is _ROOMS:
        can = {"long", "high", "stays", *(() if recipe.spell["field"].get("outline") == "dome" else ("wide",))}
    return [(name, says, change) for name, says, change in ways
            if any(part in can and part not in recipe.said for part in change)
            # Nobody who said how large a model is gets one of another size.
            and not ("size" in change and "size" in recipe.said and ways is _PACES)
            # Nothing makes a rock shine.
            and ("light" in can or "light" not in change)]


def _others(plan: Plan) -> Any:
    """What can be different when the way stays the same."""
    if plan.space:
        return _ROOMS
    return {"dark": _MEASURES, "thing": _PACES}.get(plan.element, _WEIGHTS[1:])


def _can(element: str) -> set[str]:
    if element == "dark":
        return {"long", "wide", "high", "darkness"}
    return {*HAS[element], *(("size", "speed") if element in ("ghost", "thing") else ())}


def _other(
    recipe: Recipe, plan: Plan, name: str, says: str, change: dict[str, float], like: str = "The same"
) -> Design:
    """A plan with something else about it."""
    label = f"{name} {plan.name[0].lower()}{plan.name[1:]}"
    if plan.element != "dark" or plan.space:
        return _design(recipe, plan, label, f"{like}, {says}", change)
    was = {**FieldShape().model_dump(), **(recipe.spell.get("field") or {})}
    shape = {part: round(min(1.0, was[part] * times), 2) if part == "darkness" else round(was[part] * times, 1)
             for part, times in change.items() if part not in recipe.said}
    other = Recipe({**recipe.spell, "field": {**was, **shape}}, recipe.said, recipe.notes, recipe.mood)
    return _design(other, plan, label, f"{like}, {says}")


def _weights(recipe: Recipe, plans: list[Plan]) -> list[Design]:
    """Every plan that is left, and the same ones lighter and heavier until there are four."""
    out = [_design(recipe, plan, plan.name, plan.says) for plan in plans]
    ways = _ways(recipe, _others(plans[0]))
    for at in range(COUNT * 2):
        if len(out) >= COUNT or not ways:
            break
        made = _other(recipe, plans[at % len(plans)], *ways[at % len(ways)])
        if all(design["name"] != made["name"] for design in out):
            out.append(made)
    return out


def alike(recipe: Recipe, design: Design, rng: random.Random) -> list[Design]:
    """The one somebody liked, with something else about each."""
    every = (*_plans(recipe), *_PLANS)
    plan = next((each for each in every if each.name == design.get("plan")), None) or _own(recipe)[0]
    if (call := _call(design["spell"])) and _only_you(design["spell"]):
        # What people like about it is who comes.
        made = []
        for name, says, *other in _ALIKE:
            helper, much = _otherwise(call["helper"], call["much"], *other)
            if helper["count"] != call["helper"]["count"] and "many" in recipe.said:
                continue
            one = _design(recipe, plan, f"{name} {plan.name[0].lower()}{plan.name[1:]}", plan.says)
            made.append((_with_helper(one, helper, much), says))
        return [{**one, "differs": f"Like it, {says}. {one['differs'].split('. ')[-1]}"}
                for one, says in rng.sample(made, min(COUNT, len(made)))]
    if _is_space(recipe):
        ways = _ways(recipe, _ROOMS)
    elif plan.element == "dark":
        ways = [(name, says, change) for name, says, change in _MEASURES if not set(change) & set(recipe.said)]
    else:
        fixed = {*recipe.said, *(("count",) if "damage" in recipe.said or recipe.spell.get("does") else ())}
        free = (_can(plan.element) | ({"count"} if plan.element != "ghost" else set())) - fixed
        ways = [(name, says, change) for says, name, change in _LIKE if next(iter(change)) in free
                and (plan.element != "thing" or "count" in change)]
        ways += _ways(recipe, _PACES) if plan.element == "thing" else []
        if plan.element == "thing" and "shown" not in recipe.said:
            ways += [(name, says, change) for says, name, change in _LIKE_A_THING
                     if change["shown"] != design["spell"]["thing"]["shown"]]
    if not ways:
        raise NoDesign("The sentence fixed everything about it, so there is nothing left to change. Pick it, "
                       "and change it in Spells.")
    return [_other(recipe, plan, name, says, change, "Like it")
            for name, says, change in rng.sample(ways, min(COUNT, len(ways)))]


def another(recipe: Recipe, kept: dict[str, Any], liked: Design | None, answer: str | None,
            rng: random.Random) -> dict[str, Any]:
    """One more round: like one of them, as the answer says, or just others."""
    if len(kept["rounds"]) >= MAX_ROUNDS:
        raise NoDesign("That's a lot of designs. Pick one, or describe another spell.")
    title = "Others"
    if answer:
        if answer not in _MOODS:
            raise NoDesign("That isn't one of the answers.")
        recipe.mood, title = answer, _MOODS[answer][0]
    if liked:
        title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}"
        return {"title": title, "designs": alike(recipe, liked, rng)}
    return {"title": title, "designs": fresh(recipe, rng)}


_NAMED = ("key", "name", "count", "way", "moves", "damage", "cooldown", "reach", "aim", "tall", "speed", "color",
          "does", "more")


def changed(
    recipe: Recipe, kept: dict[str, Any], message: str, change: Callable[[str, dict[str, Any]], Spell | None]
) -> dict[str, Any] | None:
    """The designs that were just shown, each with what "make it green" changes about it. None when it says nothing
    about them. From now on it's part of what was asked for."""
    out: list[Design] = []
    for design in kept["rounds"][-1]["designs"]:
        made = change(message, design["spell"])
        if made is None:
            return None
        new = made.model_dump(exclude_none=True, exclude={"id"})
        if "key" not in design["spell"] and new["key"] == FREE[0]:
            new.pop("key")
        out.append({**design, "id": uuid.uuid4().hex[:12], "spell": {**new, **_whole(made)}})
    was, now = kept["rounds"][-1]["designs"][0]["spell"], out[0]["spell"]
    for part in _NAMED:
        if part in now and now[part] != was.get(part):
            recipe.spell[part] = now[part]
            recipe.said = list(dict.fromkeys([*recipe.said, part]))
    before, after = was.get("look") or PLAIN, now.get("look") or PLAIN
    for part, value in after.items():
        if value != before[part]:
            recipe.spell["look"] = {**PLAIN, **(recipe.spell.get("look") or {}), part: value}
            recipe.said = list(dict.fromkeys([*recipe.said, part]))
    if "field" in now and now["field"] != was.get("field"):
        recipe.spell["field"] = now["field"]
        if now["field"].get("outline") != (was.get("field") or {}).get("outline"):
            recipe.said = list(dict.fromkeys([*recipe.said, "outline"]))
    if "thing" in now and now["thing"] != was.get("thing"):
        recipe.spell["thing"] = now["thing"]
        recipe.said = list(dict.fromkeys([*recipe.said, *(
            part for part in ("size", "goes", "shown") if now["thing"][part] != was["thing"][part])]))
    words = message.strip().rstrip(".!")
    return {"title": words[:1].upper() + words[1:40], "designs": out}


def offer(recipe: Recipe, made: list[Design]) -> str:
    """What the chat says beside them."""
    return " ".join([f"Here are {len(made)} designs of that spell to pick from. "
                     "Nothing is in your world until you pick one.", *recipe.notes])


def picked(design: Design, key: str | None) -> Spell:
    """The design as a spell for a world. Without a key that somebody named, it gets the first one that is free."""
    return Spell.model_validate({**design["spell"], "key": key})
