"""Several designs of one enemy, for the person to pick from (#483). Nothing is in the world until then.

They differ in body, size and how they move and fight, never only in color. What the sentence said about the enemy
stays as it was in every one of them.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field, replace
from typing import Any, NamedTuple

from app.engines.creatures import KINDS, sized, tones
from app.engines.creatures import changed as look_changed
from app.schemas import EnvironmentBlueprint
from app.services.creature_words import ELEMENTS, Seen, looks, named, without_body
from app.services.designs import MAX_ROUNDS, NoDesign
from app.services.enemy_words import changed as foe_changed
from app.services.enemy_words import enemy_wanted, foe_in_words, read_about
from app.services.houses import _COLORS as COLORS
from app.services.parts import WRAITH, Parts
from app.services.pieces import PIECES, creature_recipe
from app.services.scene_edits import PLAIN_COLOR

COUNT = 4
# Body: its size in metres, its color and what glows in it.
BODIES: dict[str, tuple[tuple[float, float, float], str, str]] = {
    "golem": ((3.42, 3.6, 1.59), "#8d9196", "#ff8a3c"),
    "wraith": ((1.5, 2.75, 1.4), "#3b4048", "#8fe6ff"),
}
_COLD = "#63d2ff"


@dataclass
class Recipe:
    """What the designs are made from: what a sentence said about the enemy."""

    foe: dict[str, Any] = field(default_factory=dict)
    body: str | None = None
    # How large next to the usual, or how tall in metres.
    size: float | None = None
    tall: float | None = None
    color: str | None = None
    mood: str | None = None
    left_out: str = ""
    # Which creature it is, what they called it, and what's unusual about how it looks.
    creature: str | None = None
    called: str | None = None
    look: dict[str, Any] = field(default_factory=dict)
    # One more attack, for one that is full of ice or fire.
    attack: dict[str, Any] | None = None
    # How many of them come.
    count: int = 1
    # Designs that were shown already, so that others really are others.
    seen: list[str] = field(default_factory=list)


class Plan(NamedTuple):
    """One kind of enemy. What the sentence said goes over it."""

    name: str
    body: str
    foe: dict[str, Any]
    size: float = 1.0
    color: str | None = None
    glow: str | None = None
    # Which answers to the question it suits.
    moods: tuple[str, ...] = ()
    # For a creature: what's unusual about how it looks.
    look: dict[str, Any] = {}  # noqa: RUF012


def _casts(
    element: str, count: int | None = None, moves: str | None = None, color: str | None = None
) -> dict[str, Any]:
    more = {"element": element, "count": count, "moves": moves, "color": color}
    return {"how": "cast"} | {name: value for name, value in more.items() if value}


_STRIKE, _CHARGE, _THROW = ({"how": how} for how in ("strike", "charge", "throw"))
_ARROW = {"how": "throw", "thrown": "arrow"}
# fmt: off
_PLANS = (
    Plan("Stone golem", "golem", {"attacks": [_STRIKE]}, moods=("close", "heavy")),
    Plan("Stone giant", "golem", {"health": 800, "speed": 1.3, "strength": 34, "attacks": [_STRIKE, _THROW]},
         1.7, moods=("close", "heavy")),
    Plan("Little golem", "golem", {"health": 90, "speed": 3.4, "strength": 9, "attacks": [_CHARGE, _STRIKE]},
         0.42, "#a08f78", "#ffd24a", ("close", "quick")),
    Plan("Boulder thrower", "golem", {"health": 260, "speed": 1.9, "strength": 20, "keeps": 12, "attacks": [_THROW]},
         1.1, "#7f8a72", "#b7e04a", ("afar",)),
    Plan("Ember golem", "golem", {"health": 320, "strength": 20, "weak": ["ice"], "tough": ["fire"],
                                  "attacks": [_casts("fire", 2), _STRIKE]},
         1.0, "#3a3433", "#ff4a1c", ("afar", "heavy")),
    Plan("Frost golem", "golem", {"health": 320, "strength": 18, "weak": ["fire"], "tough": ["ice"],
                                  "attacks": [_casts("ice", 8), _STRIKE]},
         1.05, "#9fb6c8", "#5cc8ff", ("afar", "heavy")),
    Plan("Storm golem", "golem", {"health": 280, "strength": 22, "moves": "float", "tough": ["lightning"],
                                  "attacks": [_casts("lightning"), _CHARGE]}, 0.9, "#5d5a72", "#b48cff", ("afar",)),
    Plan("Blind golem", "golem", {"health": 420, "speed": 2.1, "strength": 30, "notice": 0, "hears": 16,
                                  "attacks": [_STRIKE, _CHARGE]}, 1.2, "#6f6a63", "#e8e2d4", ("close", "heavy")),

    Plan("Wraith", "wraith", WRAITH, moods=("afar",)),
    Plan("Frost wraith", "wraith", {**WRAITH, "weak": ["fire"], "attacks": [_casts("ice", 5, "row")]},
         1.0, "#8fa3b5", "#c9f2ff", ("afar",)),
    Plan("Storm wraith", "wraith", {**WRAITH, "moves": "fly", "keeps": 12, "tough": ["lightning"], "strength": 18,
                                    "attacks": [_casts("lightning")]}, 1.0, "#2d2a40", "#c79bff", ("afar",)),
    Plan("Reaper", "wraith", {"moves": "float", "health": 420, "speed": 2.2, "strength": 32,
                              "attacks": [_STRIKE, _CHARGE]}, 1.5, "#26221f", "#ff3b2e", ("close", "heavy")),
    Plan("Hunting shade", "wraith", {"moves": "float", "health": 70, "speed": 4.2, "strength": 10,
                                     "attacks": [_CHARGE]}, 0.65, "#4a3d46", "#ffb35c", ("close", "quick")),
    Plan("Blind mourner", "wraith", {"moves": "float", "health": 240, "speed": 3.0, "strength": 24, "notice": 0,
                                     "hears": 18, "attacks": [_STRIKE]}, 1.15, "#77706a", "#d8ffe0", ("close",)),
    Plan("Fire caller", "wraith", {**WRAITH, "tough": ["fire"], "weak": ["ice"], "strength": 20,
                                   "attacks": [_casts("fire", 4, "around")]}, 1.1, "#4b2622", "#ff7a2a", ("afar",)),
    Plan("Stone caster", "wraith", {"moves": "float", "health": 160, "speed": 2.8, "strength": 15, "keeps": 11,
                                    "attacks": [_THROW]}, 0.9, "#575c4a", "#d6ff7a", ("afar", "quick")),
)
# Other ways for a creature to be: a name around what it's called, how large, what changes about its looks, and what about
# how it fights, where numbers are next to its kind's own. `full` names an element that it's full of.
_TAKES: dict[str, tuple[tuple[str, float, dict[str, Any], dict[str, Any], str | None], ...]] = {
    "beast": (
        ("Great {}", 1.35, {"bulk": 1.3, "hair": 1.4}, {"health": 1.9, "strength": 1.4, "speed": 0.9}, None),
        ("Lean {}", 0.9, {"bulk": 0.72, "legs": 1.14}, {"health": 0.7, "speed": 1.3}, None),
        ("Horned {}", 1.1, {"horns": "curved", "horn_size": 1.3}, {"health": 1.2, "attacks": [_CHARGE, _STRIKE]}, None),
        ("Spined {}", 1.15, {"spikes": "spikes", "bulk": 1.15}, {"health": 1.4, "weak": ["lightning"]}, None),
        ("Winged {}", 1.05, {"wings": "skin", "wing_size": 1.2}, {"moves": "fly", "attacks": [_CHARGE, _STRIKE]}, None),
        ("Frost {}", 1.1, {}, {"health": 1.3}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.3}, "fire"),
        ("Shadow {}", 1.0, {"hair": 1.3}, {"speed": 1.25, "hears": 20, "attacks": [_CHARGE, _STRIKE]}, "shadow"),
        ("Young {}", 0.6, {"head": 1.25, "bulk": 0.85}, {"health": 0.5, "speed": 1.2, "strength": 0.6}, None),
        ("Giant {}", 2.1, {"bulk": 1.25}, {"health": 3.0, "strength": 1.7, "speed": 0.8}, None),
    ),
    "biped": (
        ("Armored {}", 1.05, {"armor": 1.0, "shield": True}, {"health": 1.6, "speed": 0.8}, None),
        ("{} brute", 1.35, {"bulk": 1.45, "weapon": "hammer", "shield": False}, {"health": 2.0, "strength": 1.5, "speed": 0.8}, None),
        ("{} archer", 0.97, {"weapon": "bow", "bulk": 0.85, "shield": False}, {"keeps": 11, "attacks": [_ARROW, _STRIKE], "health": 0.7}, None),
        ("{} shaman", 1.0, {"weapon": "staff", "horns": "crown", "shield": False},
         {"keeps": 10, "attacks": [_casts("lightning"), _casts("ice", 5)], "health": 0.8}, None),
        ("{} raider", 0.95, {"weapon": "axe", "bulk": 0.9}, {"speed": 1.4, "health": 0.8, "attacks": [_CHARGE, _STRIKE]}, None),
        ("{} reaper", 1.15, {"weapon": "scythe", "eyes": "glow"}, {"strength": 1.5, "speed": 0.95}, "shadow"),
        ("Horned {}", 1.15, {"horns": "curved", "horn_size": 1.5, "bulk": 1.15}, {"health": 1.4, "attacks": [_CHARGE, _STRIKE]}, None),
        ("Frost {}", 1.1, {"horns": "crown"}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {"spikes": "spikes"}, {"health": 1.2}, "fire"),
        ("Giant {}", 2.0, {"bulk": 1.2}, {"health": 3.0, "strength": 1.7, "speed": 0.75, "attacks": [_STRIKE, _THROW]}, None),
        ("Gaunt {}", 1.1, {"bulk": 0.68, "arms": 1.25}, {"health": 0.75, "speed": 1.35, "hears": 20}, None),
        ("Spined {}", 1.15, {"spikes": "spikes", "bulk": 1.2}, {"health": 1.5}, None),
        ("Young {}", 0.6, {"head": 1.2}, {"health": 0.45, "strength": 0.6, "speed": 1.35}, None),
    ),
    "bug": (
        ("Brood {}", 1.8, {"bulk": 1.35}, {"health": 2.6, "strength": 1.5, "speed": 0.8}, None),
        ("Long-legged {}", 1.25, {"legs": 1.5, "bulk": 0.75}, {"speed": 1.35, "health": 0.8}, None),
        ("Little {}", 0.5, {}, {"health": 0.4, "strength": 0.5, "speed": 1.3}, None),
        ("Horned {}", 1.2, {"horns": "nose", "horn_size": 1.4, "bulk": 1.2}, {"health": 1.5, "attacks": [_CHARGE, _STRIKE]}, None),
        ("Hairy {}", 1.1, {"coat": "fur", "hair": 1.5}, {"health": 1.2, "hears": 20}, None),
        ("Frost {}", 1.15, {"coat": "shell"}, {"health": 1.3}, "ice"), ("Ember {}", 1.15, {"coat": "shell"}, {"health": 1.3}, "fire"),
        ("Venom {}", 1.0, {"coat": "shell"}, {"strength": 1.6, "attacks": [_CHARGE, _STRIKE]}, "poison"),
    ),
    "snake": (
        ("Coiled {}", 1.5, {"bulk": 1.35, "tail": 1.3}, {"health": 2.0, "strength": 1.4, "speed": 0.85}, None),
        ("Quick {}", 0.75, {"bulk": 0.75, "tail": 1.2}, {"health": 0.6, "speed": 1.5}, None),
        ("Horned {}", 1.15, {"horns": "short", "horn_size": 1.5}, {"health": 1.3, "attacks": [_CHARGE, _STRIKE]}, None),
        ("Spined {}", 1.25, {"spikes": "plates"}, {"health": 1.5}, None),
        ("Frost {}", 1.1, {}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.2}, "fire"),
        ("Venom {}", 1.0, {}, {"strength": 1.6}, "poison"),
    ),
    "blob": (
        ("Great {}", 1.9, {"bulk": 1.3}, {"health": 3.0, "strength": 1.6, "speed": 0.8}, None),
        ("Little {}", 0.45, {}, {"health": 0.4, "speed": 1.6, "strength": 0.5, "attacks": [_CHARGE]}, None),
        ("Frost {}", 1.1, {}, {"health": 1.2}, "ice"), ("Ember {}", 1.1, {}, {"health": 1.2}, "fire"),
        ("Venom {}", 1.1, {}, {"strength": 1.5, "attacks": [_casts("stone", 3, "lob"), _STRIKE]}, "poison"),
        ("Flat {}", 1.0, {"bulk": 1.9}, {"speed": 1.4, "hears": 18}, None),
    ),
}
# What doesn't suit a kind: nobody has seen a tree with a bow.
_UNLIKE_IT = {
    "treant": r"archer|shaman|raider|reaper|brute|Armored|Horned", "zombie": r"archer|shaman|raider|reaper|Horned|Spined",
    "werewolf": r"archer|shaman|raider|brute|Armored|reaper", "robot": r"shaman|raider|reaper|Ember|Frost|Young|Gaunt",
    "knight": r"shaman|Spined|Young|Gaunt|Armored", "gargoyle": r"archer|shaman|raider|Armored", "demon": r"archer|Horned|Spined|Young",
    "lich": r"brute|archer|shaman|raider|Young|Armored", "yeti": r"archer|shaman|raider|reaper|Armored", "minotaur": r"Horned",
    "bat": r"Winged|Spined", "eagle": r"Winged|Spined|Horned", "griffin": r"Winged", "dragon": r"Winged|Spined|Horned", "wyvern": r"Winged|Spined",
    "bull": r"Horned", "deer": r"Horned", "ram": r"Horned", "fox": r"Spined", "hellhound": r"Spined|Ember|Frost|Shadow",
    "skeleton": r"Gaunt|Spined|brute", "crocodile": r"Spined", "worm": r"Spined", "beetle": r"Horned",
}
# Creatures for somebody who only asked for an enemy, and which answers to the question they suit.
_ANY: dict[str, tuple[str, ...]] = {
    "wolf": ("close", "quick"), "sabertooth": ("close", "quick"), "bear": ("close", "heavy"), "minotaur": ("close", "heavy"),
    "ogre": ("close", "heavy"), "troll": ("heavy",), "treant": ("heavy",), "dragon": ("afar", "heavy"), "wyvern": ("quick",),
    "demon": ("afar", "heavy"), "gargoyle": ("quick",), "skeleton": ("close",), "lich": ("afar",), "knight": ("close", "heavy"),
    "robot": ("afar",), "spider": ("close", "quick"), "scorpion": ("close",), "slime": ("close",), "worm": ("heavy",),
    "sea_serpent": ("afar",), "goblin": ("quick",), "werewolf": ("close", "quick"), "griffin": ("quick",), "orc": ("close",),
}
# Which looks only some bodies can have.
_ONLY = {"weapon": ("biped",), "shield": ("biped",), "armor": ("biped",), "arms": ("biped",), "cloth": ("biped",), "metal": ("biped",),
         "wings": ("beast", "biped"), "wing_size": ("beast", "biped"), "spikes": ("beast", "biped", "snake"), "legs": ("beast", "biped", "bug"),
         "horns": ("beast", "biped", "bug", "snake"), "head": ("beast", "biped", "snake"), "tail": ("beast", "biped", "bug", "snake"),
         "neck": ("beast", "snake")}
# Something else about the one that somebody liked: what it's called, and what changes.
_LIKE: tuple[tuple[str, dict[str, Any]], ...] = (
    ("Larger", {"size": 1.45, "health": 1.6, "speed": 0.8, "strength": 1.3}),
    ("Smaller", {"size": 0.6, "health": 0.5, "speed": 1.5, "strength": 0.7}),
    ("Quicker", {"speed": 1.7, "health": 0.8}),
    ("Tougher", {"health": 2.2, "speed": 0.85}),
    ("Blind", {"notice": 0, "hears": 16}),
    ("Flying", {"moves": "fly"}),
    ("Stone throwing", {"attacks": [_THROW, _STRIKE]}),
    ("Charging", {"attacks": [_CHARGE, _STRIKE], "keeps": None}),
    ("Fire casting", {"attacks": [_casts("fire", 2), _STRIKE]}),
    ("Ice casting", {"attacks": [_casts("ice", 6), _STRIKE]}),
    ("Circling", {"keeps": 9, "attacks": [_casts("fire", 1, None, _COLD)]}),
)
# fmt: on
_MOODS = {"close": "Close by", "afar": "From afar", "quick": "Small and quick", "heavy": "Large and heavy"}
STYLE = {"text": "Four that fight", "answers": [{"id": name, "label": label} for name, label in _MOODS.items()]}
# The same answers as words in the chat.
WISHES = {
    "close": r"(?:fight(?:s|ing)? )?(?:close(?: by| up)?|up close|melee)(?: ones)?",
    "afar": r"(?:fight(?:s|ing)? )?(?:from )?(?:afar|far away|a distance|range(?:d)?)(?: ones)?",
    "quick": r"(?:more )?(?:small(?:er)?|little|quick(?:er)?|fast(?:er)?)(?: and (?:quick|fast))?(?: ones)?",
    "heavy": r"(?:more )?(?:large|larger|big(?:ger)?|heavy|heavier|huge)(?: and heavy)?(?: ones)?",
}

_SIZES = ((2.2, r"gigantic|enormous|colossal|titanic"), (1.7, r"giant|huge|massive"), (1.35, r"big|large|tall"),
          (0.45, r"tiny|mini(?:ature)?"), (0.6, r"small|little"))
# What can be large by itself about somebody who isn't.
_OF_IT = (r"wings?|horns?|antlers?|tails?|legs?|arms?|heads?|necks?|teeth|fangs?|claws?|eyes?|ears?|spikes?|spines?|swords?|axes?|clubs?|hammers?"
          r"|spears?|daggers?|bows?|staffs?|scythes?|shields?|maces?|stones?|rocks?|boulders?|fire\w*|balls?|hands?|feet|manes?|pincers?|hair")
_TALL = re.compile(r"\b(\d+(?:\.\d+)?)\s*(m|met(?:er|re)s?|feet|foot|ft)\s*(?:tall|high|large|big)?\b", re.I)
_BODIES = {"golem": r"(?:stone\s+)?golem|stone\s+(?:monster|giant|enemy)",
           "wraith": r"wraith|specter|spectre|phantom|ghost|reaper"}
_NEW = re.compile(
    r"(?:please\s+)?(?:(?:can|could)\s+you\s+)?"
    r"(?:(?:add|create|make|design|give|build|invent|generate|spawn|put)\s+(?:me\s+)?"
    r"|i\s+(?:want|need|would\s+like|'d\s+like)\s+|i'd\s+like\s+)(?:an?|another|one|some\s+kind\s+of)\s+"
    r"(?P<before>(?:(?!(?:that|which|who|with|for|at|on|against|the|my|to|of|spells?)\b)[\w'-]+\s+){0,6}?)(?P<name>enemy|monster|foe|boss|villain|creature|"
    + "|".join(_BODIES.values()) + r")(?:\s*,?\s*(?P<how>(?:that|which|who|with|and|to)\b.+))?", re.I)


_NUMBERS = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "a pair of": 2,
            "a couple of": 2, "a few": 3, "some": 3, "several": 4, "a dozen": 12}
MOST = 12
_GROUPS = {"pack": 4, "swarm": 6, "group": 4, "herd": 5, "horde": 8, "army": 10, "gang": 4, "band": 4, "flock": 6, "nest": 5, "pair": 2, "trio": 3,
           "squad": 5, "colony": 8, "pride": 4}
_ASKS = (r"(?:please\s+)?(?:(?:can|could|would)\s+you\s+(?:please\s+)?)?(?:add|create|make|design|give|build|invent|generate|spawn|put|bring|place|summon)"
         r"\s+(?:me\s+|us\s+|in\s+|here\s+)?|(?:i\s+(?:want|need|would\s+like|'d\s+like)|i'd\s+like)\s+(?:to\s+(?:have|fight|see|add)\s+)?|let\s+there\s+be\s+")
# How one goes on after its name, so that "the wolf statue" or "a dragon kite" is something else.
_ON = (r"(?:that|which|who|whose|with|without|and|but|to|made|built|wearing|holding|carrying|wielding|in|on|near|by|beside|behind|from|at|for|armed"
       r"|covered|of|attacking|hunting|guarding|next|around|inside|under|over|it|they|he|she)\b")
_CREATURE = re.compile(
    rf"(?:(?P<asks>{_ASKS}))?(?P<how_many>an?\s+(?:{'|'.join(_GROUPS)})\s+of\s+(?:(?:{'|'.join(list(_NUMBERS)[:9])}|\d{{1,2}})\s+)?"
    rf"|(?:{'|'.join(_NUMBERS)})\s+|\d{{1,2}}\s+|another\s+|an?\s+|one\s+|my\s+own\s+)?(?P<what>.+)", re.I)
# Where it goes. The place is found from the whole message (placing.py).
_WHERE = re.compile(
    r"\s*,?\s*\b(?:near|by|beside|next\s+to|close\s+to|in\s+front\s+of|behind|between|around|at|on|inside|in|under|guarding)\s+"
    r"(?:the|my|this|that|these|those|our|an?|front|me\b)\s*(?!(?:sword|shield|staff|huge|pair)\b)[\w\s'-]*$", re.I)


def _creature(text: str) -> Recipe | None:
    """One or more creatures in a sentence: "three wolves that circle me"."""
    found, one = _CREATURE.fullmatch(text), named(text)
    if not found or not one or not (found["asks"] or found["how_many"]):
        return None
    how_many, what = (found["how_many"] or "").casefold().strip(), found["what"]
    at = found.start("what")
    if one.start < at:
        return None
    before, after = what[:one.start - at], what[one.end - at:]
    # "A skeleton archer" is a skeleton with a bow.
    if role := re.match(r"\s+(?:archers?|mages?|wizards?|shamans?|warriors?|soldiers?|guards?|swordsm[ae]n|spearm[ae]n|lancers?|berserkers?"
                        r"|executioners?|kings?|queens?|lords?|boss(?:es)?|chiefs?|cubs?|pups?|hatchlings?|enem(?:y|ies)|monsters?)\b", after, re.I):
        before, after = f"{before} {role[0]}", after[role.end():]
    # A name comes soon, and only words that go on with it follow.
    if len(before.split()) > 7 or re.search(r"\b(?:the|this|that|my|to|of|for|who|which|like)\b", before, re.I) or (
            after.strip(" ,") and not re.match(rf"\s*,?\s*{_ON}", after, re.I)):
        return None
    made = Recipe(creature=one.kind, called=one.name)
    if group := next((word for word in _GROUPS if re.search(rf"\b{word}\b", how_many)), None):
        made.count = next((number for word, number in _NUMBERS.items() if re.search(rf"\bof {word}\b", how_many)), _GROUPS[group])
        if digits := re.search(r"\d+", how_many):
            made.count = int(digits[0])
    elif how_many.isdigit():
        made.count = int(how_many)
    else:
        made.count = _NUMBERS.get(how_many, 3 if one.many and not how_many else 1)
    made.count = max(1, min(MOST, made.count))
    words = _WHERE.sub("", f"{before.strip()} | {after.strip()}")
    _described(made, words, KINDS[one.kind].form)
    if re.fullmatch(r"(?:king|queen|lord|boss)", before.strip(), re.I):
        made.size = made.size or 1.5
    return made


_PLAIN = re.compile(r"\b(?:scary|evil|angry|mean|cool|awesome|nice|beautiful|terrifying|fierce|ferocious|vicious|deadly|wild|mad|hostile|dangerous"
                    r"|old|ancient|new|kind|sort|type|one|hard|very|really|super|hits?|looks?|like|all|both|each|other|every|whole|body|skin"
                    r"|covered|made|having|wearing|holding|carrying|wielding|armed|feral|rabid|killer|pack|king|queen|lord|boss|also|just|lots?|chiefs?|cubs?|pups?|hatchlings?|kings?|lords?)\b", re.I)


def _described(made: Recipe, words: str, form: str) -> None:
    """Takes everything that some words say about an enemy into its recipe: size, looks, and how it fights."""
    front, _, back = words.partition("|")
    words = _look_size(made, f"{front} | {back}")
    hard = re.search(r"\b(?:hits?|strikes?|bites?|punch(?:es)?|kicks?)\s+(?:very\s+|really\s+)?hard(?:er)?\b", words, re.I)
    seen: Seen = looks(words.replace("|", " , "), form)
    made.look, made.color = seen.look, seen.color or made.color
    change, left = read_about(seen.left.replace("|", " "))
    fights = dict(seen.foe)
    role, made.attack = fights.pop("role", None), fights.pop("attack", None)
    if seen.look.get("wings", "none") != "none" and "moves" not in change:
        change["moves"] = "fly"
    if role == "bow" and "attacks" not in change:
        change["attacks"] = [_ARROW, _STRIKE]
    elif role == "bow":
        change["attacks"] = [_ARROW if each["how"] == "throw" else each for each in change["attacks"]]
    elif role == "staff" and "attacks" not in change:
        change["attacks"] = [_casts("lightning"), _STRIKE]
    if role and "keeps" not in change:
        change["keeps"] = 10.0
    if hard:
        change["strength"] = ("times", 1.7)
    made.foe = {**fights, **made.foe, **foe_changed(dict(KINDS[made.creature].foe) if made.creature else {}, change)} if made.creature \
        else {**made.foe, **fights, **foe_changed({}, change)}
    if made.creature:
        # Only what was said is fixed. What its kind does by itself may differ between designs.
        said = {*change, *fights}
        made.foe = {name: value for name, value in made.foe.items() if name in said}
    made.left_out = " ".join(re.findall(r"[A-Za-z][\w'-]{2,}", _PLAIN.sub(" ", left)))


def read(message: str) -> Recipe | None:
    """What a sentence about new enemies says, or None when it isn't about that."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    if len(text) > 300:
        return None
    if made := _creature(text):
        return made
    found = _NEW.fullmatch(text)
    if not found:
        return None
    made, words = Recipe(), " | ".join(part for part in (found["before"].strip(), found["how"]) if part)
    made.body = next((body for body, said in _BODIES.items() if re.fullmatch(said, found["name"], re.I)), None)
    if found["name"].casefold() == "boss":
        made.foe = {"health": 900.0}
    armed = re.search(r"\b(?:swords?|axes?|shields?|armou?r|hammers?|clubs?|spears?|archers?|staffs?|daggers?)\b", words, re.I)
    _described(made, words if "|" in words else f"{words} |", "biped" if armed else "beast")
    if found["name"].casefold() == "boss" and not (made.size or made.tall):
        made.size = 1.7
    if made.body:
        # A golem and a wraith have a body of their own, which only takes a size and a color.
        made.look = {}
    return made


def missing(message: str) -> tuple[str, tuple[str, ...]] | None:
    """A creature that somebody asks for and that has no body yet, with the closest ones. None for anything else."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    found = _CREATURE.fullmatch(text)
    if not found or not found["asks"] or len(text) > 300:
        return None
    if not (none := without_body(text)):
        return None
    # A fish pond and a plant by the door are nobody's enemy.
    fights = re.search(r"\b(?:enem(?:y|ies)|monsters?|boss|giant|evil|attack\w*|hunt\w*|chas\w+|fight\w*|bit(?:e|es|ing)|kill\w*|charg\w+|throw\w*"
                       r"|breath\w*|spit\w*|circl\w+)\b", text, re.I)
    sure = re.search(r"\b(?:krakens?|t[- ]?rex|cerberus|chimera|medusa|centaur|beholder|mimic|dinosaur|raptor|alien|unicorn|pegasus)", text, re.I)
    return none if fights or sure else None


def recipe_of(asked: Recipe, commands: list[Any]) -> Recipe | None:
    """What the local AI understood of one enemy that the rules read only in part. None when it did something else."""
    made = commands[0] if commands else None
    if getattr(made, "type", None) != "add_object" or made.kind not in (*BODIES, "creature") or any(
            getattr(each, "kind", None) != made.kind for each in commands):
        return None
    change, _ = read_about(made.text or "")
    if made.kind == "creature":
        look = made.creature.model_dump(exclude_none=True)
        kind, color = look.pop("kind"), None if made.color == PLAIN_COLOR else made.color
        # What the rules read goes over what the model made of it.
        return Recipe(
            creature=asked.creature or kind, called=asked.called or KINDS[kind].name.casefold(), look={**look, **asked.look},
            foe={**foe_changed({}, change), **asked.foe}, size=asked.size, tall=asked.tall, color=asked.color or color,
            attack=asked.attack, count=max(asked.count, min(MOST, len(commands))))
    if asked.creature or len(commands) != 1:
        return None
    return Recipe(
        foe={**foe_changed({}, change), **asked.foe}, body=asked.body or (made.kind if made.kind != "golem" else None),
        size=asked.size, tall=asked.tall, color=asked.color)


def _look_size(made: Recipe, words: str) -> str:
    """Takes the size out of some words."""
    if tall := _TALL.search(words):
        metres = float(tall[1]) * (0.3048 if tall[2].casefold().startswith("f") else 1)
        if re.search(r"tall|high|large|big", tall[0], re.I) and 0.3 <= metres <= 40:
            made.tall = round(metres, 2)
            words = f"{words[:tall.start()]} {words[tall.end():]}"
    for size, said in _SIZES:
        # A huge axe isn't a huge ogre.
        words, many = re.subn(rf"\b(?:{said})\b(?!\s+(?:\w+\s+)?(?:{_OF_IT})\b)", " ", words, flags=re.I)
        if many:
            made.size = size
    return words


def _look(made: Recipe, words: str) -> str:
    """Takes the size and the color out of some words."""
    words = _look_size(made, words)
    for name, color in COLORS.items():
        if re.search(rf"\b(?:{name})\b(?!\s*(?:balls?|flames?|fire|ice|light))", words, re.I):
            made.color = color
            words = re.sub(rf"\b(?:{name})\b", " ", words, flags=re.I)
            break
    return words


def _foe(recipe: Recipe, plan: Plan, *more: dict[str, Any]) -> dict[str, Any]:
    """The plan's ways with what was said over them, and nothing that speaks against each other."""
    foe = dict(plan.foe)
    for name, value in (each for change in more for each in change.items()):
        if name in recipe.foe or name == "size":
            continue
        if name in ("health", "speed", "strength"):
            usual = {"health": 300, "speed": 1.7, "strength": 18}[name]
            foe[name] = round(foe.get(name, usual) * value, 1)
        elif value is None:
            foe.pop(name, None)
        else:
            foe[name] = value
    foe = {**foe, **recipe.foe}
    foe["speed"] = min(8.0, foe.get("speed", 1.7))
    for name, other in (("weak", "tough"), ("tough", "weak")):
        if name in recipe.foe and other in foe and other not in recipe.foe:
            foe[other] = [kind for kind in foe[other] if kind not in foe[name]] or None
    # Whoever can only strike has to come close.
    if "keeps" in foe and "keeps" not in recipe.foe and all(
            each["how"] in ("strike", "charge") for each in foe.get("attacks") or [_STRIKE]):
        foe.pop("keeps")
    left = {name: value for name, value in foe.items() if value is not None}
    return Parts.model_validate({"foe": left}).saved()["foe"]


def _design(recipe: Recipe, plan: Plan, name: str, *more: dict[str, Any]) -> dict[str, Any]:
    """A plan as an enemy that could stand in the world."""
    foe = _foe(recipe, plan, *more)
    times = (recipe.size or plan.size) * next((change["size"] for change in more if "size" in change), 1.0)
    if kind := KINDS.get(plan.body):
        height = recipe.tall or round(kind.size[1] * times, 2)
        look = {"kind": plan.body, **plan.look, **recipe.look}
        asset = creature_recipe(look, recipe.color or plan.color)
        if recipe.color and "eyes" in plan.look and "iris" not in recipe.look and plan.glow:
            asset["materials"]["glow"] = plan.glow
        large, color, glow = sized(plan.body, height), asset["materials"]["body"], asset["materials"]["glow"]
    else:
        size, body, glow = BODIES[plan.body]
        if recipe.tall:
            times = recipe.tall / size[1]
        large = [round(each * times, 2) for each in size]
        color, glow = recipe.color or plan.color or body, plan.glow or glow
        recipe_of_model = PIECES["piece_stone_golem" if plan.body == "golem" else "piece_wraith"]["recipe"]
        asset = {**recipe_of_model,
                 "materials": {**recipe_of_model["materials"], "body": color, "trim": glow, "glow": glow}}
    thing = {
        "id": "design", "kind": "prop", "prop_kind": "creature" if kind else plan.body, "label": name[:40],
        "category": "Creatures" if kind else "For games", "position": [0, 0, 0], "size": large, "rotation_y": 0,
        "color": color, "accent": glow, "emissive": 0.1, "asset": asset, "parts": {"foe": foe},
    }
    made = {"id": uuid.uuid4().hex[:12], "plan": f"{plan.body}: {plan.name}" if kind else plan.name, "name": name,
            "differs": _differs(thing, recipe.count), "thing": thing}
    return made | ({"count": recipe.count} if recipe.count > 1 else {})


def _differs(thing: dict[str, Any], count: int = 1) -> str:
    """What the card of a design says under its name."""
    does, tall = foe_in_words(thing["parts"]["foe"]), f"{thing['size'][1]:.1f} m tall"
    return f"{count} of them, each {tall}. Each {does}." if count > 1 else f"{tall}. It {does}."


def _unlike(made: list[dict[str, Any]], one: dict[str, Any]) -> bool:
    """Whether a design differs from the others in more than its color."""
    def way(design: dict[str, Any]) -> tuple[Any, ...]:
        thing = design["thing"]
        foe, params = thing["parts"]["foe"], thing["asset"]["params"]
        shape = {name: value for name, value in params.items() if name not in ("seed", "detail_version", "eyes", "cloth", "metal")}
        return (thing["prop_kind"], str(sorted(shape.items())) if thing["prop_kind"] == "creature" else "", round(thing["size"][1], 1),
                foe.get("moves"), str(foe.get("attacks")), foe.get("notice"), foe.get("keeps"))
    return all(way(one) != way(each) for each in made)


def _titled(words: str) -> str:
    return words[:1].upper() + words[1:]


def _as_usual(kind: str, called: str | None, recipe: Recipe) -> Plan:
    """A kind of creature as it usually is, with what it's full of when the sentence says so."""
    foe = dict(KINDS[kind].foe)
    if recipe.attack and "attacks" not in recipe.foe and recipe.attack not in foe["attacks"]:
        foe["attacks"] = [recipe.attack, *(each for each in foe["attacks"] if each["how"] != "cast")][:4]
    return Plan(_titled(called or KINDS[kind].name), kind, foe, moods=_ANY.get(kind, ()))


def _takes(recipe: Recipe, usual: Plan) -> list[Plan]:
    """The other ways for a creature to be that the sentence leaves open."""
    out, form = [], KINDS[usual.body].form
    for name, size, look, foe, full in _TAKES[form]:
        own = {part: value for part, value in look.items() if part not in recipe.look}
        # A sentence that says all of it leaves nothing that would be another way.
        if look and not own or (not look and not full and size != 1 and (recipe.size or recipe.tall)):
            continue
        if full and (recipe.color or recipe.attack or any(part in recipe.look for part in ("coat", "iris", "pattern"))):
            continue
        # Somebody who says how large it is doesn't want a giant one and a young one.
        if (recipe.size or recipe.tall) and not 0.66 < size < 1.6 or re.search(_UNLIKE_IT.get(usual.body, r"^$"), name):
            continue
        if re.match(name.format(".*"), usual.name, re.I) or "attacks" in foe and "attacks" in recipe.foe and not own and not full:
            continue
        ways, color, glow = dict(usual.foe), None, None
        for part, value in foe.items():
            ways[part] = round(ways[part] * value, 1) if part in ("health", "speed", "strength") else value
        if full:
            _, tone, color, fights = ELEMENTS[full]
            own, glow = {**tone, **own}, tone["iris"]
            attack = fights.get("attack")
            ways |= {part: value for part, value in fights.items() if part != "attack"}
            if attack and "attacks" not in foe:
                ways["attacks"] = [attack, *(each for each in ways["attacks"] if each["how"] != "cast")][:4]
        called = usual.name[:1].lower() + usual.name[1:] if not name.startswith("{}") else usual.name
        out.append(Plan(name.format(called), usual.body, ways, size, color, glow, usual.moods, own))
    return out


def _bodies_for(recipe: Recipe) -> list[str]:
    """Creatures that can look and move as a sentence says that names none."""
    able = [kind for kind in _ANY if all(KINDS[kind].form in _ONLY.get(part, (KINDS[kind].form,)) for part in recipe.look)]
    if recipe.foe.get("moves") == "fly":
        able = [kind for kind in able if KINDS[kind].foe.get("moves") == "fly" or kind == "demon"] or able
    return able


def fresh(recipe: Recipe, rng: random.Random) -> list[dict[str, Any]]:
    """Four enemies that are all what the sentence says. The first round begins with the one that everybody expects."""
    if recipe.creature:
        usual = _as_usual(recipe.creature, recipe.called, recipe)
        plans = [usual, *_takes(recipe, usual)]
        key = {plan.name: f"{plan.body}: {plan.name}" for plan in plans}
    else:
        plans = [plan for plan in _PLANS
                 if recipe.body in (None, plan.body) and (not recipe.mood or recipe.mood in plan.moods)
                 and not (recipe.look or recipe.attack)]
        if recipe.body is None:
            usual = [_as_usual(kind, None, recipe) for kind in _bodies_for(recipe)]
            plans += [plan for plan in usual if not recipe.mood or recipe.mood in plan.moods]
        key = {plan.name: f"{plan.body}: {plan.name}" if plan.body in KINDS else plan.name for plan in plans}
    new = [plan for plan in plans if key[plan.name] not in recipe.seen]
    first = [] if recipe.seen else plans[:1]
    order = first + [plan for plan in rng.sample(new, len(new)) if plan not in first]
    # Every body gets its turn when nobody said which.
    if recipe.body is None and not recipe.creature:
        bodies = list(dict.fromkeys(plan.body for plan in order))
        by = {body: [plan for plan in order if plan.body == body] for body in bodies}
        longest = max((len(each) for each in by.values()), default=0)
        order = [by[body][at] for at in range(longest) for body in bodies if at < len(by[body])]
    out: list[dict[str, Any]] = []
    for plan in order:
        if len(out) < COUNT and _unlike(out, made := _design(recipe, plan, plan.name)):
            out.append(made)
    # When the words leave little open, the same ones come larger, quicker and so on.
    for name, change in rng.sample(_LIKE, len(_LIKE)):
        if len(out) >= COUNT or not plans:
            break
        if made := _with(recipe, rng.choice(plans), name, change):
            if _unlike(out, made):
                out.append(made)
    if not out:
        raise NoDesign("I have no other enemy like that. Pick one, or describe it in other words.")
    recipe.seen = [*recipe.seen, *(design["plan"] for design in out)][-40:]
    return out


def _with(recipe: Recipe, plan: Plan, name: str, change: dict[str, Any]) -> dict[str, Any] | None:
    """A plan with something else about it, when the sentence left that open."""
    sized = "size" in change
    if (sized and (recipe.size or recipe.tall)) or (not sized and all(part in recipe.foe for part in change)):
        return None
    # What it can do already is nothing else.
    now = _foe(recipe, plan)
    if "moves" in change and now.get("moves") == change["moves"] or "notice" in change and not now.get("notice", 22):
        return None
    return _design(recipe, plan, f"{name} {plan.name[0].lower()}{plan.name[1:]}", change)


def alike(recipe: Recipe, liked: dict[str, Any], rng: random.Random) -> list[dict[str, Any]]:
    """The one somebody liked, with something else about each."""
    thing = liked["thing"]
    if thing["prop_kind"] == "creature":
        params, materials = dict(thing["asset"]["params"]), thing["asset"]["materials"]
        kind = params.pop("kind")
        look = {name: value for name, value in params.items() if name not in ("seed", "detail_version")}
        look |= {"belly": materials["trim"], "marks": materials["glass"], "iris": materials["glow"]}
        own = Plan(liked["name"], kind, thing["parts"]["foe"], thing["size"][1] / KINDS[kind].size[1], materials["body"], None, (), look)
        # What it is stays, also where the sentence left it open.
        base = replace(recipe, creature=kind, called=liked["name"], look={}, attack=None)
        others = [plan._replace(size=plan.size * own.size, color=plan.color or own.color, look={**look, **plan.look})
                  for plan in _takes(recipe, own._replace(look={}))]
        made = [_design(base, plan, plan.name) for plan in rng.sample(others, len(others))]
        out: list[dict[str, Any]] = []
        for one in made:
            if len(out) < COUNT and _unlike([liked, *out], one):
                out.append(one)
        for name, change in rng.sample(_LIKE, len(_LIKE)):
            if len(out) < COUNT and (one := _with(base, own, name, change)) and _unlike([liked, *out], one):
                out.append(one)
        return out
    plan = next((each for each in _PLANS if each.name == liked.get("plan")), _PLANS[0])
    made = [design for name, change in rng.sample(_LIKE, len(_LIKE)) if (design := _with(recipe, plan, name, change))]
    if not made:
        raise NoDesign("The sentence fixed everything about it, so there is nothing left to change. Pick it, and "
                       "change it under In Play.")
    return made[:COUNT]


def another(
    recipe: Recipe, kept: dict[str, Any], blueprint: EnvironmentBlueprint | None, liked: dict[str, Any] | None,
    answer: str | None = None, rng: random.Random | None = None,
) -> dict[str, Any]:
    """One more round: like one of them, as the answer says, or just others."""
    if len(kept["rounds"]) >= MAX_ROUNDS:
        raise NoDesign("That's a lot of designs. Pick one, or describe another enemy.")
    rng, title = rng or random.Random(uuid.uuid4().hex), "Others"
    if liked:
        title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}"
        return {"title": title, "designs": alike(recipe, liked, rng)}
    if answer:
        if answer not in _MOODS:
            raise NoDesign("That isn't one of the answers.")
        recipe.mood, recipe.seen, title = answer, recipe.seen if recipe.mood == answer else [], _MOODS[answer]
    return {"title": title, "designs": fresh(recipe, rng)}


def changed(recipe: Recipe, kept: dict[str, Any], message: str) -> dict[str, Any] | None:
    """The designs that were just shown, each with what "make them fly" or "make it red" changes. None when it says
    nothing about them. From now on it's part of what was asked for."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    about = re.fullmatch(r"(?:please\s+)?(?:make|let|have|paint|color|give)\s+(?:it|them|all\s+of\s+them|these)\s+"
                         r"(?P<how>.+)", text, re.I)
    if not about:
        return None
    sized_as = Recipe()
    plain = re.sub(r"\b(?:bigger|larger|taller)\b", "big", re.sub(r"\bsmaller\b", "small", about["how"], flags=re.I),
                   flags=re.I)
    things = [design["thing"] for design in kept["rounds"][-1]["designs"]]
    creature = all(thing["prop_kind"] == "creature" for thing in things)
    if creature:
        seen = looks(_look_size(sized_as, plain), KINDS[things[0]["asset"]["params"]["kind"]].form)
        words, sized_as.color, look = seen.left, seen.color, seen.look
    else:
        words, look = _look(sized_as, plain), {}
    words = re.sub(r"^\W*(?:(?:an?|the|some)\s*)+$|^\W+$", "", words)
    wanted = enemy_wanted(f"make them {words.strip()}") if words.strip(" ,and") else None
    if words.strip(" ,and") and (not wanted or wanted.left or not wanted.change):
        return None
    if not (wanted or sized_as.size or sized_as.tall or sized_as.color or look):
        return None
    out = []
    for design in kept["rounds"][-1]["designs"]:
        foe = foe_changed(design["thing"]["parts"]["foe"], wanted.change if wanted else {})
        thing = {**design["thing"], "parts": {"foe": foe}}
        times = sized_as.tall / thing["size"][1] if sized_as.tall else sized_as.size or 1.0
        thing["size"] = [round(each * times, 2) for each in thing["size"]]
        asset = thing["asset"] = {**thing["asset"], "materials": dict(thing["asset"]["materials"]),
                                  "params": dict(thing["asset"]["params"])}
        if sized_as.color:
            thing["color"] = asset["materials"]["body"] = sized_as.color
            if creature:
                asset["materials"] |= tones(sized_as.color)
        if look:
            look_changed(asset, look)
            thing["accent"] = asset["materials"]["glow"]
        out.append({**design, "id": uuid.uuid4().hex[:12], "thing": thing,
                    "differs": _differs(thing, design.get("count", 1))})
    recipe.color, recipe.tall = sized_as.color or recipe.color, sized_as.tall or recipe.tall
    recipe.look = {**recipe.look, **look}
    for name in wanted.change if wanted else ():
        recipe.foe[name] = out[0]["thing"]["parts"]["foe"][name]
    return {"title": text[:1].upper() + text[1:40], "designs": out}


def command_of(design: dict[str, Any], standing: dict[str, Any] | None) -> dict[str, Any]:
    """What puts a design into the world, or where the last one stands."""
    thing = design["thing"]
    creature = {}
    if thing["prop_kind"] == "creature":
        materials = thing["asset"]["materials"]
        look = {name: value for name, value in thing["asset"]["params"].items() if name not in ("seed", "detail_version")}
        creature = {"creature": look | {"belly": materials["trim"], "marks": materials["glass"], "iris": materials["glow"]}}
    return creature | {
        "type": "add_object", "kind": thing["prop_kind"], "label": thing["label"], "size": thing["size"],
        "color": thing["color"], "parts": thing["parts"], **({} if creature else {"glow": thing["accent"]}),
        "position": standing["position"] if standing else [0, 0, 0],
        "rotation_y": standing["rotation_y"] if standing else 0,
    }


def offer(recipe: Recipe, made: list[dict[str, Any]]) -> str:
    """What the chat says beside them."""
    said = f"Here are {len(made)} enemies to pick from. Nothing is in your world until you pick one."
    if recipe.count > 1:
        said = f"Here are {len(made)} designs to pick from. Whichever you pick, {recipe.count} of them come as a group."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said
