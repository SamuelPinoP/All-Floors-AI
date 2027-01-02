"""Chat sentences about spells, read exactly, with or without the local AI (#331).

"Create an ice spell that with Q lands 20 ice shards on the target enemy" always gives twenty
shards on Q, because nothing here is guessed by a model.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field, replace
from typing import Any

from pydantic import ValidationError

from app.services.creature_edits import creature_changes
from app.services.creature_words import named
from app.services.foliage import ground
from app.services.placing import Place, find_spot
from app.services.pieces import PIECES
from app.services.scene_edits import AddAssetInstance, RemoveSpell, SceneEditBatch, SetSpell
from app.services.spell_effects import effects_told, give, hits_for, read_effects, usual_effects
from app.services.spell_calls import change_call, nobody, read_call, same_kind
from app.services.spell_looks import ASPECT, GLOWS, HAS, HAS_A_SPACE, color_of, look_told, read_aspect, read_look
from app.services.spell_fields import (
    MIST, Filled, does_told, measures, read_field, read_filled, read_outline, read_place, read_shape, rises,
)
from app.services.spell_moves import TOLD, read_form, read_moves, with_way
from app.services.spell_numbers import NUMBERS, SECONDS, UNIT, seconds
from app.services.spell_thing_words import STAND_INS, change_thing, nothing_like, read_things
from app.services.spell_things import alive, MOST_THINGS, Thing, named_for, sends
from app.services.spells import (
    A_SECOND, ELEMENTS, FILLS, FREE, MAX_SPELLS, MOST_AT_ONCE, MOST_PARTS, ONLY_FILLS, ONLY_YOU, PLAIN,
    SHIP_COLOR, SHIP_SPEED, TAKEN, USUAL, Effect, Spell, SpellPart, complete, complete_part, copied_name, field_called, usual_damage,
    usual_field, with_spell,
)
from app.services.spell_wishes import (
    ALSO, DOES, DOES_A_SPACE, FILLS_IT, NAMED, SETS, SETS_SPACE, SETS_USUAL, TALK, WISHES,
)

TRY = "\"Create an ice spell that with Q lands 20 ice shards on the enemy\""

_ELEMENTS = {
    "ice": r"ice|icy|icey|frost|frosty|frozen|freez\w*|glacial|glacier|snow|cold|icicles?",
    "fire": r"fire|fiery|flames?|flaming|burn\w*|lava|magma|inferno|blaz\w*|fireballs?|meteors?",
    "lightning": r"lightning|lightening|thunder|electric\w*|electro|shock|storm|sparks?",
    # A stone golem is who it hits, and a stone wall is what it hits.
    "stone": r"(?:stone|rock)(?!\s+(?:golems?|giants?|walls?|bridges?|houses?|towers?|statues?|floors?|ground))s?"
             r"|rocky|stony|earth|boulders?|pebbles?|gravel",
    "water": r"water", "wind": r"wind|air|tornado", "poison": r"poison\w*|toxic|acid",
    "light": r"light|holy|sun", "arcane": r"arcane",
    "dark": r"dark\w*|shadow\w*|obsidian|blackness|pitch[\s-]?black|black glass|necro\w*",
    "mist": MIST,
    "ghost": r"ghosts?|ghostly|phantoms?|spectral|spect(?:er|re)|haunted",
    # What `spell_thing_words.py` puts where a sentence names a model.
    "thing": "|".join(STAND_INS),
}
_WORDS = {element: re.compile(rf"\b(?:{words})\b", re.I) for element, words in _ELEMENTS.items()}
_ANY_ELEMENT = "|".join(_ELEMENTS.values())
# With the ways people mistype them.
_THINGS = (r"(?:shards?|sharts?|chards?|shreds?|icicles?|spikes?|spears?|bolts?|balls?|fireballs?|crystals?|splinters?"
           r"|lances?|needles?|missiles?|projectiles?|arrows?|daggers?|blades?|knives|shots?|pieces?|chunks?|rocks?"
           rf"|boulders?|meteors?|strikes?|hailstones?|snowballs?|{'|'.join(STAND_INS)})")
# "Power" and "attack" are spells at the end of what is asked for, but not in "power line" and "attack helicopter".
_THEN = (r"(?=\s*(?:$|[,.;:!?]|(?:that|which|with|on|for|when|to|and|called|named|where|whose|using|in|at|by|from|of|is"
         r"|key|like|against|should|must|so|does|do|now)\b))")
_SPELL = (r"(?:spells?(?!\s?(?:book|shop|store|tower|school|stone|circle|caster|bound))"
          rf"|(?:magic(?:al)?\s+)?(?:magic|attacks?|abilit(?:y|ies)|powers?|skills?|hex(?:es)?){_THEN})")
_NUMBER = (r"(?:\d{1,4}|a hundred|a dozen|a couple of|a few|a lot of|a single|"
           + "|".join(sorted((word for word in NUMBERS if " " not in word), key=len, reverse=True)) + r")")
_COUNT = re.compile(rf"\b(?P<n>{_NUMBER})\s+(?:[a-z-]+\s+){{0,3}}?{_THINGS}\b(?!\s+(?:spells?|magic)\b)", re.I)
_TIMES = re.compile(rf"\b(?P<n>{_NUMBER})\s+times\b", re.I)
_BARE = re.compile(r"(?<![\w.])(?P<n>\d{1,4})(?![\w.])")
_ASKS = (r"(?:(?:please|hey|ok|okay|now|so|and|also|can you|could you|would you"
         r"|will you|i\s*(?:'d| would) like(?: you to)?"
         r"|i want(?: you)?(?: to)?|i need|let'?s|let me|give me|help me(?: to)?)\b[\s,]*)*")
_MAKES = r"(?:create|creat|make|add|build|design|invent|give|write|generate|do|have|get|craft|code|implement|cast|new)"
_NOT_A_NAME = r"(?!(?:who|that|which|with|of|says?|casts?|casting|for|the|my|this|on|in|to)\b)"
_CREATE = re.compile(
    rf"^{_ASKS}(?:{_MAKES}\s+)?(?:me\s+|us\s+)?(?:up\s+)?(?:a|an|another|one|one more|some|new)\s+"
    rf"(?:{_NOT_A_NAME}[\w'-]+\s+){{0,5}}?{_SPELL}\b"
    rf"|^{_ASKS}{_MAKES}\s+(?:{_NOT_A_NAME}[\w'-]+\s+){{0,3}}?{_SPELL}\b", re.I)
_LAUNCH = (r"(?:lands?|throws?|shoots?|fires?|launch(?:es)?|casts?|hurls?|sends?|rains?|drops?|hits?|strikes?"
           r"|flies|fly|summons?|spawns?)")
_CAST = re.compile(rf"\b{_LAUNCH}\b.*\b{_THINGS}\b|\b{_THINGS}\b.*\b{_LAUNCH}\b", re.I)
_ENEMY = re.compile(r"\b(?:enem(?:y|ies)|targets?|targett?ed|foes?|golems?|monsters?|opponents?)\b", re.I)
_ONE_KEY = r"[\"'“‘`\[(]?(?P<key>[A-Za-z0-9])[\"'”’`\])]?"
_KEYS = [re.compile(pattern, flags) for pattern, flags in (
    (rf"\b(?:key|button|letter|number)\s+{_ONE_KEY}(?![\w'])", re.I),
    (rf"(?<![\w']){_ONE_KEY}[\s-]+(?:key|button)\b", re.I),
    (rf"\b(?:press(?:es|ing)?|hit(?:ting)?|push(?:ing)?|tap(?:ping)?|bind(?:ed)?(?:\s+\w+)?\s+to|bound\s+to|assigned\s+to"
     rf"|hold(?:ing)?|pulsing|typing|type)\s+(?:the\s+|on\s+)*{_ONE_KEY}(?![\w'])", re.I),
    # "With q" and "on R", but not "with a frozen core".
    (r"\b(?:[Ww]ith|[Oo]n|[Uu]sing|[Bb]y|[Vv]ia|[Uu]se|[Tt]o|[Oo]nto|[Ff]rom)\s+(?:the\s+)?[\"'“‘`\[(]?"
     r"(?P<key>[B-HJ-Zb-hj-z]|A(?!\s+[a-z]))[\"'”’`\])]?(?![\w'])", 0),
    (rf"\b(?:with|on|using|by|via|use|to)\s+(?:the\s+)?[\"'“‘`\[(]?(?P<key>\d)[\"'”’`\])]?"
     rf"(?=\s*(?:$|[,.;:!]|(?:it|i|you|that|which|with|for|and|to|at)\b|{_LAUNCH}\b))",
     re.I),
    # "Ice spell. Q lands 20 shards." Nothing else in a sentence about a spell is one capital letter.
    (r"(?<![\w'\"“‘.-])(?P<key>[B-HJ-Z])(?![\w'’.-]\w|[\w'’])", 0),
)]
_OTHER_KEYS = re.compile(
    r"\b(?:press(?:es|ing)?|hit(?:ting)?|with|on|using|by|to)\s+(?:the\s+)?(?P<key>space(?:\s?bar)?|shift|ctrl|control|alt"
    r"|tab|enter|return|esc(?:ape)?|f\d{1,2}|(?:left |right |middle )?(?:mouse(?:\s+button)?|click)|arrow\w*)\b"
    r"(?!\s+(?:cursor|pointer))",
    re.I)
_FALLS = re.compile(r"\b(?:rain(?:s|ing)?|fall(?:s|ing)?|drop(?:s|ping)?|from (?:the )?(?:sky|above|clouds?)"
                    r"|down (?:on|from)"
                    r"|hail(?:s|ing)?|meteor\w*)\b", re.I)
_THROWN = re.compile(
    r"\b(?:throw(?:s|n)?|from (?:my|the) hands?|shoot(?:s|ing)?|from (?:me|the (?:player|caster)))\b", re.I)
_LOOKS = re.compile(
    r"\b(?:where(?:ver)? (?:i|you|the player)(?:'m|'re| am| are| is)? (?:look|aim|point)\w*"
    r"|(?:at|on|into) the (?:ground|floor|spot|place)"
    r"|in front of (?:me|the player)|straight ahead|everything|all (?:the )?enemies|every enemy)\b", re.I)
_DAMAGE = re.compile(
    r"\b(?P<n>\d{1,5}(?:\.\d+)?)\s*(?:points?\s+of\s+|hp\s+of\s+)?(?:damage|health|hit\s*points?|hp|life)\b(?P<after>[^,.;]*)"
    r"|\bdamage\s+(?:of\s+|to\s+|is\s+|=\s*)?(?P<m>\d{1,5}(?:\.\d+)?)\b(?P<then>[^,.;]*)", re.I)
_IN_ALL = re.compile(r"\b(?:in (?:all|total)|total|altogether|all together|overall)\b", re.I)
_COOLDOWN = re.compile(r"\b(?:every|each|once (?:every|in)|cool\s*-?\s*down(?:\s+(?:of|is|to|time))*"
                       rf"|recharg\w*(?:\s+(?:in|time|of|after))*|wait\w*)\s+{SECONDS}"
                       rf"|\b{SECONDS.replace('<n>', '<m>')}\s+(?:of\s+)?(?:cool\s*-?\s*down|recharge|wait)", re.I)
_REACH = re.compile(r"\b(?P<n>\d{1,4}(?:\.\d+)?)\s*(?P<unit>m|metres?|meters?|ft|feet|foot|yards?)\b", re.I)
_CALLED = re.compile(r"\b(?:called|named|call it|name it|with the name|rename(?:d)? (?:it |the spell )?(?:to|as)?)\s+"
                     r"(?:[\"“](?P<said>[^\"”]{1,40})[\"”]|['‘](?P<also>.{1,40}?)['’](?!\w)"
                     r"|(?P<name>[A-Z][\w'-]*(?:\s+(?:of|the|[A-Z][\w'-]*))*"
                     r"|[\w'-]+(?:\s+[\w'-]+)?(?=\s*(?:$|[,.;!]))))")
_QUOTED = re.compile(r"[\"“][^\"”]*[\"”]")
_SHAPES = r"(?:rings?|circles?|domes?|bubbles?|cages?|walls?|barriers?|cones?|paths?|lines?|fields?)"
_FILLED_WITH = r"(?:dark\s+glass|ice|fire|lightning|mist|fog)"
# What a spell fills a space with: "the ring of fire", "the ice wall".
_A_SPACE = rf"(?:{_SHAPES}\s+of\s+{_FILLED_WITH}|{_FILLED_WITH}\s+{_SHAPES})"
# "The ice spell", but not "the player an ice spell".
_ONE = rf"(?:the|my|that|this|our)\s+(?:(?!an?\b)[\w'-]+\s+){{0,3}}?(?:{_SPELL}|{_THINGS}|{_A_SPACE})\b"
_REMOVE = re.compile(
    rf"^{_ASKS}(?:remove|delete|get rid of|take away|forget|throw away|drop|undo)\s+"
    rf"(?P<what>.*\b(?:{_SPELL}|{_THINGS}|{_A_SPACE})\b.*)$", re.I)
_CHANGE = re.compile(
    rf"^{_ASKS}(?:change|make|set|put|move|give|let|have|turn|increase|decrease|raise|lower|double|halve|rename|call|bind"
    rf"|switch|update|assign|reduce|boost)\s+(?:the\s+(?:key|name|button|damage|number|colou?rs?|looks?"
    rf"|{ASPECT})\s+(?:of|for|on)\s+)?"
    rf"(?P<what>{_ONE}|it\b|them\b|(?:key\s+)?[B-HJ-Zb-hj-z0-9]\b(?=\s+to\b))(?P<how>.*)$"
    rf"|^{_ASKS}(?P<whole>{_ONE})\s+(?P<then>(?:should|must|needs? to|has to|now|lands?|throws?)\b.*)$", re.I)
_COPY = re.compile(
    rf"^{_ASKS}(?:copy|duplicate|clone|make a (?:copy|duplicate) of|make another copy of|another)\s+"
    rf"(?P<what>{_ONE}|it\b)(?P<how>.*)$", re.I)
_WHICH = re.compile(
    rf"^{_ASKS}(?:which|what|list|show(?: me)?)\s+(?:are\s+)?(?:all\s+)?(?:my\s+|the\s+)?spells?\b"
    r"(?:.*\b(?:have|there|got|world)\b.*|)[?.!]*$", re.I)


@dataclass(frozen=True)
class Asked:
    """What a sentence wants: a spell to make or change, one to take away, or an answer without any change."""

    spell: Spell | None = None
    remove: tuple[str, ...] = ()
    answer: str = ""
    # Said after what was done, such as that sixty is the most.
    notes: tuple[str, ...] = field(default=())
    # A spell that isn't there yet, described in the sentence. Several designs of it can be offered.
    new: bool = False
    # Whether it calls somebody without saying who.
    anybody: bool = False
    # Of goes, shown and size: what the sentence says about the model that it sends.
    about: tuple[str, ...] = ()

    @property
    def free(self) -> bool:
        """Whether nothing says what it's made of."""
        return any(note.startswith(UNSAID) for note in self.notes)


UNSAID = "You didn't say what it's made of"
CANT = "I can't make a spell of that yet"


def _number(said: str) -> int:
    return int(said) if said.isdigit() else NUMBERS[re.sub(r"\s+", " ", said.casefold())]


def _count(text: str) -> int | None:
    found = _COUNT.search(text)
    if found:
        said = found["n"].casefold()
        # "An ice shard" is one of them. "A spell that throws shards" says nothing of how many.
        one = _THINGS.replace("s?", "")
        if said not in ("a", "an") or re.search(rf"\b{said}\s+(?:[a-z-]+\s+){{0,2}}?{one}\b(?!s)", text, re.I):
            return _number(said)
    times = _TIMES.search(text)
    return _number(times["n"]) if times else None


def _key(text: str) -> str | None:
    for pattern in _KEYS:
        for found in pattern.finditer(text):
            key = found["key"]
            # "Press a key" and "2 ice balls on 3 enemies" name no key.
            clear = rf"[\"'“‘`\[(]{key}|{key}[\s-]+(?:key|button)|(?:key|button|letter)\s+{key}"
            if key in "aI" and not re.search(clear, found[0]):
                continue
            # "A button that opens the lift" is a thing, and "the a button" a key.
            if key == "a" and re.match(r"a\s+(?:key|button)", text[found.start("key"):]) and not re.search(
                    r"\bthe\s+$", text[:found.start("key")], re.I):
                continue
            counts = rf"\s*(?:[a-z-]+\s+){{0,3}}?(?:{_THINGS}|times|seconds?|damage|metres?|meters?|enem\w+)\b"
            if key.isdigit() and re.match(counts, text[found.end():], re.I):
                continue
            return key.casefold()
    return None


def _metres(found: re.Match[str]) -> float:
    unit = found["unit"].casefold()
    return float(found["n"]) * (0.3048 if unit[0] == "f" else 0.9144 if unit[0] == "y" else 1)


def _element(text: str) -> str | None:
    """The element a sentence names first. "Light" in "lightning" and "fire 20 shards" don't count."""
    text = re.sub(rf"\bfires?\s+(?={_NUMBER}\b)", " ", text, flags=re.I)
    if _WORDS["thing"].search(text):
        # Whatever else is said of it says how it looks.
        return "thing"
    places = {element: found.start() for element, pattern in _WORDS.items() if (found := pattern.search(text))}
    return min(places, key=lambda element: places[element]) if places else None


def _details(text: str) -> dict[str, Any]:
    """Everything else that a sentence says about a spell. What it doesn't say is left out."""
    said: dict[str, Any] = {}
    count = _count(text)
    if count is not None:
        said["count"] = count
    if key := _key(text):
        said["key"] = key
    if _LOOKS.search(text):
        said["aim"] = "look"
    elif _ENEMY.search(text):
        said["aim"] = "enemy"
    if _FALLS.search(text):
        said["way"] = "fall"
    elif _THROWN.search(text):
        said["way"] = "throw"
    if found := _DAMAGE.search(text):
        value, after = float(found["n"] or found["m"]), found["after"] or found["then"] or ""
        whole = _IN_ALL.search(after) or _IN_ALL.search(text[max(0, found.start() - 12):found.start()])
        said["damage"], said["in_all"] = value, bool(whole)
    if found := _COOLDOWN.search(text):
        said["cooldown"] = seconds(found["n"] or found["m"])
    if found := _REACH.search(text):
        said["reach"] = round(_metres(found), 1)
    if found := _CALLED.search(text):
        said["name"] = (found["said"] or found["also"] or found["name"]).strip()
    return said


def _within(said: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """The same, inside what a spell can hold, and what to say about it."""
    notes: list[str] = []
    said = dict(said)
    if said.get("count", 1) > MOST_AT_ONCE:
        notes.append(f"One cast can throw {MOST_AT_ONCE} at most, so I made it {MOST_AT_ONCE}.")
        said["count"] = MOST_AT_ONCE
    elif said.get("count") == 0:
        del said["count"]
    if "reach" in said and not 3 <= said["reach"] <= 150:
        said["reach"] = min(150.0, max(3.0, said["reach"]))
        far = "far" if said["reach"] > 9 else "short"
        notes.append(f"It reaches {said['reach']:g} metres, which is as {far} as a spell can go.")
    if "cooldown" in said:
        said["cooldown"] = min(120.0, said["cooldown"])
    return said, notes


def _open_keys(spells: list[dict[str, Any]]) -> str:
    held = {spell["key"] for spell in spells}
    keys = [key.upper() for key in FREE if key not in held][:5]
    return ", ".join(keys[:-1]) + f" and {keys[-1]} are free." if len(keys) > 1 else ""


def _wrong_key(text: str, said: dict[str, Any], spells: list[dict[str, Any]]) -> str | None:
    key = said.get("key")
    if key in TAKEN:
        return f"{key.upper()} {TAKEN[key]} in Play, so a spell can't use it. {_open_keys(spells)}".strip()
    if key is None and (other := _OTHER_KEYS.search(text)):
        name = "The mouse" if re.search("mouse|click", other["key"], re.I) else other["key"].capitalize()
        return f"{name} can't cast a spell yet. Choose a letter or a digit: {_open_keys(spells)}".strip()
    return None


def _cannot(element: str) -> str:
    return (f"I can make ice, fire, lightning, stone, dark glass and mist spells so far, so I didn't make this "
            f"{element} spell.")


# A space, not a thing that flies: "a field of dark glass", "darkness in a straight line".
_SPACE = re.compile(
    r"\b(?:fields?|zones?|areas?|spaces?|barriers?|corridors?|tunnels?|walls?|line|veils?|glass)\b", re.I)
_SIGHT = re.compile(
    r"\b(?:blind\w*|(?:can\s?not|can'?t|cannot|don'?t|not able to|unable to)\s+see|darkened eyes|normal sight"
    r"|enem(?:y|ies)|all(?:y|ies)|straight line|light (?:does|doesn|can|gets?)\b.*\bin)\b", re.I)
_DARK_ONE = re.compile(
    rf"^{_ASKS}(?:change|make|set|put|give|let|have|turn|increase|decrease|raise|lower)\s+(?:the|my|that|this|our)\s+"
    r"(?:(?:obsidian|shadow)\b|dark\w*\s+(?:glass|fields?|zone|walls?|spell|intensity)\b|darkness\b)", re.I)
# The ship is the one ghost there is. "Make the ghost ship 40 feet tall" is about it.
_SHIP = re.compile(r"\b(?:ships?|boats?|galleons?|vessels?|sailing)\b", re.I)
_RAMS = re.compile(r"\b(?:hits?|strikes?|rams?|attacks?|crash\w*|smash\w*|sails?|runs?|goes|flies|charges?)\b", re.I)
_SHIP_ONE = re.compile(
    rf"^{_ASKS}(?:change|make|set|put|give|let|have|turn|increase|raise|lower)\s+(?:the|my|that|this|our)\s+"
    r"(?:(?:ghost\w*|phantom|spectral|haunted)\s+)?(?:ship|boat|galleon|vessel)\b(?P<how>.*)$", re.I)
_TALL = [re.compile(pattern, re.I) for pattern in (
    rf"(?P<n>\d{{1,3}}(?:\.\d+)?)\s*-?\s*{UNIT}[\s-]*(?:tall|high|in height|big|large)",
    rf"\b(?:tall|high|height|size)\b[^\d,.;]{{0,16}}(?P<n>\d{{1,3}}(?:\.\d+)?)\s*{UNIT}")]


_PACE = re.compile(
    r"\b(?P<n>\d{1,3}(?:\.\d+)?)\s*(?P<unit>m(?:et(?:er|re)s?)?\s*(?:/|per|a|each)\s*s(?:ec(?:ond)?)?"
    r"|km\s*/?\s*h|kph|kilomet\w+ (?:per|an) hour|mph|miles (?:per|an) hour|knots?)\b", re.I)
_HASTE = re.compile(r"\b(?:(?P<up>fast(?:er)?|quick(?:er|ly)?|swift\w*|speedy|speeds? up)|slow(?:er|ly)?)\b", re.I)


def _ghost(text: str, old: dict[str, Any] | None = None) -> tuple[dict[str, Any], list[str]]:
    """What a sentence says about a ghost ship. How tall it is isn't how far it goes, and neither is how fast."""
    said: dict[str, Any] = {}
    notes: list[str] = []
    if found := _PACE.search(text):
        unit = found["unit"].casefold()
        by = 1 / 3.6 if unit[0] == "k" and unit[1] != "n" else 0.4470 if unit.startswith(("mph", "mile")) else (
            0.5144 if unit[0] == "k" else 1)
        speed = float(found["n"]) * by
        said["speed"] = round(min(60.0, max(3.0, speed)), 1)
        if said["speed"] != round(speed, 1):
            notes.append(f"I made it sail at {said['speed']:g} meters a second, which is as far as that goes.")
        text = text[:found.start()] + " " + text[found.end():]
    elif found := _HASTE.search(text):
        speed = (old or {}).get("speed", SHIP_SPEED) * (1.6 if found["up"] else 1 / 1.6)
        said["speed"] = round(min(60.0, max(3.0, speed)), 1)
    if color := color_of(_CALLED.sub(" ", text))[0]:
        said["color"] = color
    if found := next((one for pattern in _TALL if (one := pattern.search(text))), None):
        unit = found["unit"].casefold()
        metres = float(found["n"]) * (0.3048 if unit in ("ft", "feet", "foot") else 0.9144 if unit[0] == "y" else 1)
        said["tall"] = round(min(30.0, max(1.0, metres)), 2)
        if said["tall"] != round(metres, 2):
            notes.append(f"I made it {said['tall']:g} meters tall, which is as far as that goes.")
        text = text[:found.start()] + " " + text[found.end():]
    rest, more = _within(_details(text))
    # There is one ship, and all of its damage comes at once.
    rest.pop("in_all", None)
    return {**{part: rest[part] for part in ("key", "name", "damage", "reach", "cooldown", "aim") if part in rest},
            **said}, [*notes, *more]


def _look(
    text: str, element: str, old: dict[str, Any] | None = None, *, change: bool = False
) -> tuple[dict[str, Any] | None, str, list[str]]:
    """`read_look`, but what stands in quotes and what a spell is called say nothing about how it looks."""
    bare, kept = _hide(text)
    look, rest, notes = read_look(bare, element, old, change=change)
    return look, re.sub(r"\s+", " ", _bring_back(rest, kept)), notes


def _moves(text: str) -> tuple[str | None, str]:
    """`read_moves`, without what is a name or stands in quotes."""
    text, hidden = _hide(text)
    moves, text = read_moves(text)
    return moves, _bring_back(text, hidden)


def _hide(text: str) -> tuple[str, list[str]]:
    """A sentence without what stands in quotes and what a spell is called, which mean nothing else."""
    kept: list[str] = []

    def hide(found: re.Match[str]) -> str:
        kept.append(found[0])
        return f"\0{len(kept) - 1}\0"

    return _QUOTED.sub(hide, _CALLED.sub(hide, text)), kept


def _bring_back(text: str, kept: list[str]) -> str:
    while "\0" in text:
        text = re.sub(r"\0(\d+)\0", lambda found: kept[int(found[1])], text)
    return text


def spells_of(project: dict[str, Any]) -> list[dict[str, Any]]:
    return list((project.get("preview") or {}).get("spells") or [])


def _recent(spells: list[dict[str, Any]], project: dict[str, Any]) -> list[dict[str, Any]]:
    """The spell that the message before this one was about."""
    turns = project.get("chat_messages") or []
    ids = [change.get("spell_id") for change in (turns[-1].get("changes") or [])] if turns else []
    return [spell for spell in spells if spell["id"] in ids][-1:]


def _spaces_meant(words: str, spells: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The spell that fills a space, when some words name both what fills it and its outline: "the ice wall"."""
    found = re.search(rf"\b{_A_SPACE}\b", words, re.I)
    filled = read_filled(found[0]) if found else None
    return [spell for spell in spells if filled and spell.get("field") and spell["element"] == filled.of
            and filled.outline in (None, spell["field"].get("outline", "line"))][-1:]


def _meant(words: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> list[dict[str, Any]]:
    """Which of the world's spells some words are about."""
    bare = words.casefold()
    named = [spell for spell in spells if spell["name"].casefold() in bare]
    if named:
        # "Frost nova" isn't about "Frost".
        return [spell for spell in named if not any(
            spell["name"].casefold() in other["name"].casefold() for other in named
            if len(other["name"]) > len(spell["name"]))]
    if key := _key(words):
        return [spell for spell in spells if spell["key"] == key]
    if spaces := _spaces_meant(words, spells):
        return spaces
    if re.search(r"\b(?:all|every|both)\b", bare):
        return spells
    if (element := _element(words)) is not None:
        return [spell for spell in spells if spell["element"] == element][-1:]
    return _recent(spells, project) or (spells if len(spells) == 1 else [])


def _stronger(how: str) -> float | None:
    times = 2.0 if re.search(r"\b(?:twice|double|two times|2x|x2)\b", how, re.I) else 1.5
    if re.search(r"\b(?:stronger|powerful|strong|harder|deadlier|more damage|double (?:the |its )?damage)\b",
                 how, re.I):
        return times
    weaker = re.search(r"\b(?:weaker|weak|softer|less damage|half (?:the |its )?damage)\b", how, re.I)
    return 1 / times if weaker else None


# "Make the ring bigger", "turn the wall of fire into a dome", where a spell fills such a space.
_FIELD_ONE = re.compile(
    rf"^{_ASKS}(?:change|make|set|put|give|let|have|turn|increase|decrease|raise|lower|move)\s+(?P<what>(?:the|my|that"
    r"|this|our)\s+(?:[\w'-]+\s+){0,3}?(?:rings?|circles?|domes?|bubbles?|walls?|barriers?|cones?|paths?|lines?|fields?"
    r"|mists?|fogs?|glass)(?:\s+of\s+(?:dark\s+glass|[\w'-]+))?)(?P<how>\b.*)$", re.I)
# "Make it of ice", "turn it into fire".
_MADE_OF = re.compile(r"\b(?:(?:in)?to|of|be|become|from)\s+(?:be\s+)?(?P<of>[\w\s]+)"
                      r"|^\s*(?P<bare>[\w\s]+?)\s*[.!]?$", re.I)


def _the_field(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
    """The spell with a field that a sentence wants changed, and what it says about it."""
    found = _FIELD_ONE.match(text)
    if not found:
        return None
    fields, (outline, _) = [spell for spell in spells if spell.get("field")], read_outline(found["what"])
    fill = _element(found["what"])
    fields = [spell for spell in fields if fill in (None, spell["element"])
              and outline in (None, spell["field"].get("outline", "line"))]
    if not fields:
        return None
    recent = _recent(fields, project)
    if not fill and not recent and not re.search(rf"\b{_SPELL}\b", found["what"], re.I):
        # "Make the wall white" is about a house.
        return None
    return (recent or fields)[-1], found["how"]


def _change_field(how: str, old: dict[str, Any], spells: list[dict[str, Any]]) -> Asked | None:
    """A spell that fills a space, with another outline, other sizes, another place, darkness, key or name, or of
    something else."""
    field, kind, whole = old["field"], old["element"], how
    bare = _CALLED.sub(" ", _QUOTED.sub(" ", how))
    made = _MADE_OF.search(bare)
    element = next((name for name in FILLS if made and name != kind and _WORDS[name].search(made["of"] or made["bare"])
                    ), None) or (_element(bare) if not made else None)
    element = element if element in FILLS and element != kind else kind
    was = field.get("outline", "line")
    outline, rest = read_outline(bare)
    outline = outline or was
    place, rest = read_place(rest, outline)
    if outline != was:
        # It keeps how long it stays and how dark it is.
        kept = {part: field[part] for part in ("darkness", "stays", "blinds", "at") if part in field}
        base = {**usual_field(element, outline), **kept}
    else:
        base = field
    shape, notes, rest = read_shape(rest, outline, element, base)
    said = _details(how)
    # Its sizes are read first, so "bigger" is never a bigger flame.
    look, *_ = _look(rest, kind, old.get("look"), change=True)
    if look:
        look = {part: value if part in HAS_A_SPACE else PLAIN[part] for part, value in look.items()}
        look = None if look == (old.get("look") or PLAIN) else look
    # How far it goes is how long it is.
    kept = {part: said[part] for part in ("key", "name", "cooldown") if part in said} | ({"look": look} if look else {})
    if "aim" in place:
        kept["aim"] = place["aim"]
        base = {part: value for part, value in base.items() if part != "at"} | ({"at": "aim"} if "at" in place else {})
    strong = _stronger(whole)
    if element not in ONLY_FILLS and ("damage" in said or strong):
        kept["damage"] = said["damage"] if "damage" in said else round(max(0.5, old["damage"] * (strong or 1)), 1)
    elif element not in ONLY_FILLS and kind in ONLY_FILLS:
        kept["damage"] = None
    new = {**base, **shape}
    if new == field and not kept and element == kind:
        return None
    if wrong := _wrong_key(how, said, [spell for spell in spells if spell is not old]):
        return Asked(answer=wrong)
    if element != kind:
        # What it did by itself goes with what it was made of.
        kept |= {"element": element, "does": [], "look": look}
    return Asked(spell=Spell.model_validate({**old, **kept, "field": new}), notes=tuple(notes))


def _change(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> Asked | None:
    if _DARK_ONE.match(text) and (dark := [spell for spell in spells if spell["element"] == "dark"]):
        about = _the_field(text, dark, project)
        return _change_field(about[1] if about else text, dark[-1], spells)
    if about := _the_field(text, spells, project):
        return _change_field(about[1], about[0], spells)
    ghosts = [spell for spell in spells if spell["element"] == "ghost"]
    if ghosts and (ship := _SHIP_ONE.match(text)):
        look, how, _ = _look(ship["how"], "ghost", ghosts[-1].get("look"), change=True)
        said, notes = _ghost(how, ghosts[-1])
        said |= {"look": look} if look else {}
        if (strong := _stronger(ship["how"])) and "damage" not in said:
            said["damage"] = round(ghosts[-1]["damage"] * strong, 1)
        size = re.search(r"\b(?:(?P<up>bigger|larger|taller)|smaller)\b", ship["how"], re.I)
        if size and "tall" not in said:
            said["tall"] = round(min(30.0, max(1.0, ghosts[-1]["tall"] * (1.5 if size["up"] else 1 / 1.5))), 2)
        if wrong := _wrong_key(ship["how"], said, [spell for spell in spells if spell is not ghosts[-1]]):
            return Asked(answer=wrong)
        return Asked(spell=Spell.model_validate({**ghosts[-1], **said}), notes=tuple(notes)) if said else None
    found = _CHANGE.match(text)
    if not found:
        return None
    what, how = found["what"] or found["whole"], found["how"] if found["what"] else found["then"]
    about = re.match(r"\s+(?:on|with|that is on)\s+(?:the\s+)?(?:key\s+)?[A-Za-z0-9]\b(?!\s*$)", how)
    if about:  # "The spell on Q": that key says which one, and isn't the new one.
        what, how = what + about[0], how[about.end():]
    chosen, took = _newest(_meant(what, spells, project))
    plain = what.casefold() in ("it", "them")
    # Whatever is said of its look is read first, so "dark green" isn't darkness and "heavy" isn't a name.
    kind = chosen[0]["element"] if len(chosen) == 1 else "ice"
    whole_how, look, looks, old_look = how, None, [], chosen[0].get("look") if chosen else None
    if kind != "dark" and not re.match(rf"^{_ASKS}(?:rename|call)\b", text, re.I):
        # "The brightness of the ice spell" and "the ice spell's brightness" name one of its values.
        said_first = re.match(rf"^{_ASKS}(?P<verb>\w+)\s+the\s+(?P<part>{ASPECT})\s+(?:of|for|on)\s", text, re.I)
        then = re.match(rf"\s*['’]s\s+(?P<part>{ASPECT})\b", how, re.I)
        named = said_first or then
        verb = said_first["verb"] if said_first else re.sub(rf"^{_ASKS}", "", text, flags=re.I).split()[0]
        how = how[then.end():] if then and not said_first else how
        if named and (found_look := read_aspect(verb, named["part"], how, kind, old_look)):
            look, how = found_look
        else:
            look, how, looks = _look(f"{how} {named['part']}" if named else how, kind, old_look, change=True)
    moves = None
    if kind not in ("dark", "ghost") and not re.match(rf"^{_ASKS}(?:rename|call)\b", text, re.I):
        moves, how = _moves(how)
    said = with_way(_details(how), moves)
    numbers = [int(one["n"]) for one in _BARE.finditer(how)]
    if "count" not in said and len(numbers) == 1 and not {"damage", "cooldown", "reach", "key"} & set(said) \
            and (plain or re.search(_THINGS, what, re.I)):
        said["count"] = numbers[0]
    if "count" not in said and re.search(r"\bmore\s+(?:\w+\s+)?" + _THINGS, how, re.I) and chosen:
        said["count"] = min(MOST_AT_ONCE, round(chosen[0]["count"] * 1.5))
    strong = _stronger(how)
    faster = re.search(r"\b(?:more often|faster|quicker|sooner)\b", how, re.I)
    if faster and "speed" in HAS[kind] and not re.search(r"\b(?:often|sooner|cast\w*|recharg\w*|cool\w*)\b", how, re.I):
        # "Faster" may be meant either way, so it's both: it flies faster, and can be cast again sooner.
        look, *_ = read_look("flies faster", kind, look or old_look)
    element = _element(how)
    renamed = re.match(r"\s*(?:(?:to|as)\s+)?[\"“'‘]?(?P<name>[^\"”]{1,40}?)[\"”'’]?[.!]?$", how)
    renamed_to = bool(renamed and re.match(rf"^{_ASKS}(?:rename|call)\b", text, re.I))
    if renamed and renamed_to:
        said, element, how = {"name": renamed["name"].strip()}, None, ""
    fields = [spell for spell in chosen if spell.get("field")]
    if len(fields) == 1 and "count" in said and re.search(rf"\b{_THINGS}\b", how, re.I):
        # "Make it 5 fireballs": it flies from now on.
        kept = {part: fields[0][part] for part in ("id", "key", "reach", "cooldown")}
        kind = element if element in ELEMENTS and element not in ONLY_FILLS else fields[0]["element"]
        kept |= {"name": fields[0]["name"]} if fields[0]["name"] != named_field(fields[0]) else {}
        if kind not in ONLY_FILLS:
            said, notes = _within(said)
            said.pop("in_all", None)
            return Asked(spell=Spell.model_validate({**kept, "element": kind, **said}), notes=tuple(notes))
    if len(fields) == 1 and element in (None, *FILLS) and not renamed_to and not (
            plain and not _recent(spells, project)):
        return _change_field(whole_how, fields[0], spells)
    if chosen and not fields and chosen[0]["element"] in FILLS and (filled := _as_field(whole_how, chosen[0])):
        return filled
    if not said and strong is None and not faster and not element and not look and not looks:
        return None
    if plain and not re.search(_THINGS, whole_how, re.I) and not (
            _recent(spells, project) and (
                said.keys() - {"way"} or strong or faster or look or looks or "sky" in how)):
        return None  # "Make it rain" and "make it bigger" are about the world.
    if not chosen:
        if plain:
            return None
        return Asked(answer=f"There's no such spell in this world yet. Say what it should do, like {TRY}.")
    old = chosen[0]
    others = [spell for spell in spells if spell is not old]
    if wrong := _wrong_key(how, said, others):
        return Asked(answer=wrong)
    said, notes = _within(said)
    if element:
        if element not in ELEMENTS:
            return Asked(answer=_cannot(element))
        said["element"] = element
        # What came with the old element goes with it.
        was = USUAL[old["element"]]
        for part in ("name", "way", "count"):
            if part not in said and old[part] == getattr(was, part):
                said[part] = getattr(USUAL[element], part)
    count = said.get("count", old["count"])
    if "damage" in said:
        said["damage"] = said["damage"] / (count if said["in_all"] else 1)
    elif "count" in said and old["damage"] == usual_damage(old["count"]):
        said["damage"] = usual_damage(count)
    said.pop("in_all", None)
    if strong is not None:
        said["damage"] = round(max(0.5, said.get("damage", old["damage"]) * strong), 1)
    if faster and "cooldown" not in said:
        said["cooldown"] = round(max(0.5, old["cooldown"] / 1.5), 1)
    if look and element and element != old["element"]:
        # It was read next to how the old kind looked.
        look, *_ = _look(whole_how, element, None, change=True)
    if look or element and element != old["element"]:
        said["look"] = look
    if looks and not said:
        return Asked(answer=" ".join(looks))
    if old.get("does") and said.get("element", old["element"]) != old["element"]:
        said["does"] = []
    elif old.get("does") and "damage" in said:
        said["does"] = [{**effect, "much": said["damage"]} if effect["what"] == "damage" and effect["whom"] != "you"
                        else effect for effect in old["does"]]
    left = _left_out(how, said.get("element", old["element"]))
    return Asked(spell=Spell.model_validate({**old, **said}), notes=(*took, *notes, *looks, *left))


def named_field(spell: dict[str, Any]) -> str:
    return field_called(spell["element"], spell["field"])


def _as_field(how: str, old: dict[str, Any]) -> Asked | None:
    """"Make the fire spell a ring around me": what flew fills a space from now on."""
    found = re.match(r"^\s*(?:(?:in)?to\s+|be(?:come)?\s+|as\s+)?(?:an?|one)\s+(?P<what>.+)$", how, re.I)
    filled = found and read_filled(f"a {found['what']}") or None
    outline = filled.outline if filled else read_outline(found["what"])[0] if found else None
    if not found or outline is None or re.search(rf"\b(?:{_THINGS}|trails?|streaks?)\b", found["what"], re.I):
        return None
    element = filled.of if filled else old["element"]
    field, place, _, notes = read_field(filled.rest if filled else read_outline(found["what"])[1], element, outline)
    kept = {part: old[part] for part in ("id", "key", "reach", "cooldown") if part in old}
    name = {} if old["name"] == USUAL[old["element"]].name else {"name": old["name"]}
    return Asked(spell=Spell.model_validate(
        {**kept, **name, "aim": place.get("aim", "look"), "element": element, "field": field,
         **({"look": old["look"]} if old.get("look") and element == old["element"] else {})}), notes=tuple(notes))


# Words that say something a spell already has a place for, or nothing at all.
_KNOWN = re.compile(
    rf"\b(?:{_MAKES}|{_THINGS}|{_NUMBER}|{_LAUNCH}"
    r"|spells?|attacks?|abilit\w+|powers?|skills?|hex\w*|enem\w+|targets?|targett?ed|foes?|golems?|monsters?|opponents?"
    r"|creat\w*|mak\w*|turn\w*|becom\w*|appear\w*|summon\w*|cast\w*|can|could|would|will|please|hey|now|also|want|need|like|give|help|let|you|your|the|this|that|these|those|which"
    r"|who|what|when|where|whenever|wherever|while|then|than|there|they|them|their|its|it's|his|her|him|she|and|but|for"
    r"|from|with|without|into|onto|over|under|out|off|all|any|each|every|some|one|only|just|very|really|much|more|most"
    r"|has|have|does|did|are|was|should|must|may|might|not|don't|by|at|to|of|on|in|is|be|an|as|or|if|so|my|me|us|we|do"
    r"|key|button|letter|number|press\w*|hit\w*|push\w*|tap\w*|hold\w*|bind|bound|use|uses|using|player|caster|character"
    r"|hands?|sky|above|clouds?|ground|floor|spot|place|look\w*|aim\w*|point\w*|front|ahead|straight|everything|everybody"
    r"|damage|damages|health|hp|life|points?|seconds?|secs?|cool\s?down|recharge|wait|times?|once|twice|total|altogether"
    r"|metres?|meters?|feet|foot|yards?|reach\w*|range|far|away|near|long|wide|tall|high"
    r"|powerful|strong|deadly|mighty|devastating|massive|big|small|large|huge|tiny|giant|little|weak|fast|quick|slow|cool"
    r"|nice|good|great|awesome|amazing|beautiful|epic|simple|basic|best|new|another|different|second|first|next|kind|type"
    r"|called|named|name|top|quality|high-quality|aaa|game|play|world|fly|flying|falling|magic|magical)\b", re.I)


def _unknown(text: str) -> str:
    """What a sentence wants of a spell that none of its parts can hold, such as a ghost ship."""
    left = _KNOWN.sub(" ", _CALLED.sub(" ", re.sub(r"\d+(?:\.\d+)?\s*%?", " ", text)))
    words = [word for word in re.findall(r"[A-Za-z][\w'-]{2,}", left) if not word.casefold().endswith("'s")]
    return " ".join(list(dict.fromkeys(words))[:4])


def _left_out(text: str, element: str, fills: bool = False) -> tuple[str, ...]:
    """What a sentence asks of a spell that no part of it can hold, said so that nobody has to find out in Play."""
    rest, missing = _CALLED.sub(" ", _QUOTED.sub(" ", text)), []
    for wish in WISHES:
        if element not in wish.does and not (fills and wish.what in FILLS_IT) and wish.said.search(rest):
            missing.append(wish)
            rest = wish.said.sub(" ", rest)
    notes = []
    if missing:
        whats = [wish.what.replace("dark glass", NAMED[element]) if fills else wish.what for wish in missing]
        said = whats[0] if len(whats) == 1 else ", ".join(whats[:-1]) + " or " + whats[-1]
        # A field of dark glass is no answer to somebody who is making one.
        mine = element in ("dark", "ghost") and NAMED[element] in missing[0].nearest or (
            element == "mist" and "dark glass" in missing[0].nearest)
        nearest = "" if mine else missing[0].nearest
        notes.append(f"A spell can't {said} yet, so I left that out. {nearest}".rstrip())
    others = [other for other in _ELEMENTS if element != "thing" and other not in (element, "thing") and any(
        not ALSO.fullmatch(found[0]) for found in _WORDS[other].finditer(_WORDS[element].sub(" ", rest)))]
    if others:
        without = " or ".join(NAMED[other].removeprefix("a ") for other in others)
        both = [other for other in others if other in ELEMENTS]
        notes.append(f"This one is {NAMED[element]} and has no {without}. "
                     + (f"Say \"{NAMED[element]} and {NAMED[both[0]]}\" for both." if both else
                        "A spell can't be that yet."))
        for other in others:
            rest = _WORDS[other].sub(" ", rest)
    does = f"{DOES[element]}|{DOES_A_SPACE}" if fills else DOES[element]
    rest = re.sub(rf"\b(?:{does})\b", " ", ALSO.sub(" ", _WORDS[element].sub(" ", rest)), flags=re.I)
    if words := _unknown(TALK.sub(" ", rest)).split():
        named = ", ".join(f"\"{word}\"" for word in words)
        notes.append(f"I left out {named} too." if notes else
                     f"I didn't know what to do with {named}. "
                     f"{SETS.get(element, SETS_SPACE if fills else SETS_USUAL)}")
    return tuple(notes)


_NEXT = re.compile(
    r"\s*(?:,\s*)?\b(?:and(?: also| then)?|then|also|plus|as well as|followed by|together with|with)\b\s*"
    r"|\s*,\s*", re.I)
# "Two seconds later", or the usual pause after "then".
_LATER = re.compile(rf"\bafter\s+{SECONDS}|\b{SECONDS.replace('<n>', '<m>')}\s+(?:later|after)\b", re.I)


def _is_part(element: str | None, text: str) -> bool:
    """Whether a stretch of words names something of another kind that a spell can send out as well."""
    if element not in ELEMENTS:
        return False
    if element == "ghost":
        return bool(_SHIP.search(text))
    if element in FILLS and read_filled(text):
        return True
    if element == "mist":
        return bool(re.match(rf"\s*(?:(?:an?|some|thick|dense|light|throws?)\s+)*(?:{MIST})\b", text, re.I))
    if element == "dark":
        return bool(_SPACE.search(text))
    return any(not ALSO.fullmatch(found[0]) for found in _WORDS[element].finditer(text))


def _going(element: str, text: str) -> tuple[str | None, str]:
    """How the things of a new spell get there, and the sentence without it. Rocks come out of the ground anyway, so
    only where that is under the enemy does it say more."""
    if element in ("dark", "mist", "ghost"):
        return None, text
    moves, rest = _moves(text)
    under = re.search(r"\b(?:under(?:neath)?|beneath|below)\b", text, re.I)
    return (None if element == "stone" and moves == "rise" and not under else moves), rest


def _one_part(
    element: str, text: str, later: bool, things: dict[str, Thing] | None = None
) -> tuple[SpellPart, tuple[str, ...]]:
    """One more thing that comes with a spell, from the words that are about it."""
    wanted, text = read_effects(text)
    look, rest, looks = _look(text, element)
    filled = _filled(rest, element)
    moves, rest = (None, rest) if filled else _going(element, rest)
    said, notes = _within(with_way(_details(rest), moves))
    part: dict[str, Any] = {"element": element, "look": look}
    if filled:
        part["field"], _, _, notes = read_field(filled.rest, element, filled.outline)
        if element not in ONLY_FILLS and "damage" in said:
            part["damage"] = said["damage"]
    elif element == "ghost":
        ship, notes = _ghost(rest)
        part |= {name: ship[name] for name in ("tall", "speed", "color", "damage") if name in ship}
    elif element == "thing":
        part |= _sent_thing(rest, said, things or {})
    else:
        if "damage" in said and said.pop("in_all"):
            said["damage"] = round(said["damage"] / said.get("count", USUAL[element].count), 2)
        part |= {name: said[name] for name in ("count", "way", "moves", "damage") if name in said}
    if found := _LATER.search(rest):
        part["after"] = min(10.0, seconds(found["n"] or found["m"]))
    elif later:
        part["after"] = 1.5
    if wanted and (does := give(complete_part(SpellPart.model_validate(part), None), wanted)):
        part["does"] = does
    return SpellPart.model_validate(part), (*notes, *looks)


def _filled(text: str, element: str | None) -> Filled | None:
    """The space that an element fills in a sentence, when it does. Dark glass and mist always do."""
    filled = read_filled(text)
    if filled and filled.of == element:
        return filled
    if element in ONLY_FILLS:
        outline, rest = read_outline(text)
        return Filled(element, outline, rest)
    return None


def _sent_thing(text: str, said: dict[str, Any], things: dict[str, Thing]) -> dict[str, Any]:
    """The model that a stretch of words sends, and how many of it."""
    stand_in = next((name for name in things if name in text), None)
    part: dict[str, Any] = {"thing": things[stand_in]} if stand_in else {}
    if "count" in said:
        part["count"] = min(MOST_THINGS, said["count"])
    if "damage" in said:
        part["damage"] = round(said["damage"] / part.get("count", 1), 2) if said.get("in_all") else said["damage"]
    return part


def _parts(
    text: str, main: str, things: dict[str, Thing] | None = None, fills: bool = False
) -> tuple[str, list[SpellPart], tuple[str, ...]]:
    """What a sentence sends out besides its first kind, and the sentence without those words. `fills` when the first
    fills a space."""
    text, hidden = _hide(text)
    kept, parts, notes, at, words = [], [], [], 0, ""
    for start, end, joined in [*((found.start(), found.end(), found[0]) for found in _NEXT.finditer(text)),
                               (len(text), len(text), "")]:
        piece = text[at:start]
        bare = read_look(piece, "ice")[1]
        element = _element(bare)
        another = element == "thing" and next(iter(things or {}), "") not in bare
        space = bool(read_filled(bare))
        if fills and element is None and _COUNT.search(bare) and not space:
            # "A ring of ice around me and 20 shards at the enemy": those are of ice, too.
            element = "ice" if main in ONLY_FILLS else main
            piece = f"{piece} {NAMED[element]}"
            bare = piece
        flies = space != fills and not {element, main} & set(ONLY_FILLS) and bool(space or _COUNT.search(bare))
        if element == main and not another and not flies or not _is_part(element, bare) or (
                # A ship comes out of the mist anyway.
                main == "ghost" and element == "mist"):
            kept.append(words + piece)
        elif len(parts) < MOST_PARTS - 1:
            part, more = _one_part(element, _bring_back(piece, hidden), bool(re.search("then|followed", words, re.I)),
                                   things)
            parts.append(part)
            notes += more
        else:
            notes.append(f"One press can send out {MOST_PARTS} things at most, so I left the others out.")
        at, words = end, joined
    return _bring_back("".join(kept), hidden), parts, tuple(dict.fromkeys(notes))


def _create(text: str, spells: list[dict[str, Any]], things: dict[str, Thing] | None = None) -> Asked | None:
    """A new spell, with everything that comes with it. `things` are the models it sends, by their stand-ins."""
    whole = _create_one(text, spells, things)
    if whole is None or whole.spell is None:
        return whole
    rest, parts, notes = _parts(text, whole.spell.element, things, whole.spell.field is not None)
    if not parts:
        return whole
    if not re.search(rf"\b{_SPELL}\b", rest, re.I):
        rest = f"Create a spell: {rest}"
    one = _create_one(rest, spells, things)
    if one is None or one.spell is None:
        return whole
    # The key, the name, the wait and the aim are said once for all of them, wherever that is in the sentence.
    shared = {name: value for name in ("key", "name", "cooldown", "aim") if (value := getattr(whole.spell, name))}
    if whole.spell.field and any(part.field is None for part in parts) and _ENEMY.search(text):
        shared["aim"] = "enemy"
    return Asked(spell=one.spell.model_copy(update={**shared, "more": parts}), notes=(*one.notes, *notes),
                 about=one.about)


# "Sends a wraith at the enemy": then they come up beside whoever the player aims at.
_AT_ONE = re.compile(r"\b(?:at|on|onto|beside|next\s+to|near)\s+(?:the|my|an)\s+(?:target(?:ed)?\s+)?"
                     r"(?:enemy|target|foe)\b", re.I)


def _create_one(text: str, spells: list[dict[str, Any]], things: dict[str, Thing] | None = None) -> Asked | None:
    """A new spell with the one thing it sends out, and what that does and to whom."""
    bare, hidden = _hide(text)
    wanted, rest = read_effects(bare)
    rest = _bring_back(rest, hidden)
    if not wanted:
        if _CREATE.search(_QUOTED.sub(" ", text)) and (none := nobody(bare)):
            return Asked(answer=none)
        return _create_plain(text, spells, things)
    does_what = {effect.what for effect, *_ in wanted}
    if not _CREATE.search(_QUOTED.sub(" ", text)) and not (
            "summon" in does_what and _key(_QUOTED.sub(" ", text))) and _create_plain(text, spells, things) is None:
        return None
    # "Two ice wolves" says what the wolves are made of, and not the spell.
    called, apart = read_call(bare)
    named, notes = _element(_QUOTED.sub(" ", read_look(_bring_back(apart, hidden), "ice")[1])), ()
    if named and not _element(_QUOTED.sub(" ", read_look(rest, "ice")[1])):
        # "A spell that freezes enemies" says what it's made of in those words.
        rest = f"{rest} {NAMED[named]}"
    elif not named and read_outline(rest)[0] and not re.search(rf"\b{_THINGS}\b", rest, re.I):
        # "A dome that heals me".
        rest, notes = f"{rest} dark glass", (f"{UNSAID}, so it's dark glass.",)
        named = "dark"
    elif not named:
        # Nothing says what it's made of. What is only for the player comes down as one bolt of light.
        mine = all(effect.whom in ("you", "allies") for effect, *_ in wanted)
        kind = "lightning" if mine or "stop" in does_what else "ice"
        green = "" if does_what & set(ONLY_YOU) else "green "
        rest = f"{rest} {f'1 {green}lightning bolt from the sky where I look' if mine else kind}"
        notes = (f"{UNSAID}, so it's one {green}bolt where you look.",) if mine else (f"{UNSAID}, so it's {kind}.",)
    asked = _create_plain(
        rest if re.search(rf"\b{_SPELL}\b", rest, re.I) else f"Create a spell: {rest}", spells, things)
    if asked is None or asked.spell is None:
        return asked
    made = complete(asked.spell, [])
    if named is None and notes and "bolt" in notes[0]:
        made["does"] = [effect.complete() for effect, *_ in wanted]
    else:
        # Nobody can come or go in a whole space.
        can = [said for said in wanted if "field" not in made or said.effect.what not in ONLY_YOU]
        made["does"] = give(made, can) if can else []
    does = [Effect.model_validate(effect) for effect in made["does"]]
    spell = asked.spell.model_copy(update={"does": does or None})
    if does_what & set(ONLY_YOU):
        if spell.field:
            notes = (*notes, f"{NAMED[spell.element].capitalize()} that fills a space can't call anybody or take you "
                             "anywhere, so I left that out.")
        # Somebody comes, and you go, where you look, unless the sentence sends them to an enemy.
        elif _AT_ONE.search(bare):
            spell = spell.model_copy(update={"aim": "enemy"})
        elif not _ENEMY.search(rest):
            spell = spell.model_copy(update={"aim": "look"})
        elif "jump" in does_what and re.search(r"\bbehind\b", bare, re.I):
            notes = (*notes, "You come out in front of an enemy so far, not behind it.")
        if named is None and called and does_what <= set(ONLY_YOU):
            # Who comes breaks out of the ground, and an ice wolf out of ice.
            full = _element(bare.replace(apart, " "))
            kind, count, things = {"ice": ("ice", 9, "ice breaks"), "fire": ("fire", 8, "flames burst")}.get(
                full or "", ("stone", 6, "rocks break"))
            spell = spell.model_copy(update={"element": kind, "way": "throw", "moves": "rise", "count": count})
            notes = (f"{UNSAID}, so {things} out of the ground where they come up.",)
    return Asked(spell=spell, notes=(*notes, *asked.notes), anybody=any(said.open for said in wanted), about=asked.about)


_TOWARDS = (r"\b(?:at|on|onto|into|to|towards?|through|under|over|above|against|around|beside|in|hits?|hitting"
            r"|strikes?|crush\w*|smash\w*|attacks?|rams?|flatten\w*|bur(?:y|ies))\s+"
            r"(?:(?:the|an?|my|all|any|every|each|whole|target(?:ed)?)\s+)*")
# "When the door opens, a crate falls on the golem" is a rule of the game, and "when I press Q" isn't.
_WHEN = re.compile(r"\b(?:when(?:ever)?|if|once)\s+(?!i\b|you\b|pressed|cast)", re.I)


def _at_somebody(text: str) -> bool:
    """Whether something in a sentence goes for an enemy or for an animal."""
    return any(_ENEMY.match(text, found.end()) or (one := named(text[found.end():])) and one.start == 0
               for found in re.finditer(_TOWARDS, text, re.I))


# "Add a wolf that attacks the golem" puts a wolf into the world.
_INTO_THE_WORLD = re.compile(rf"^{_ASKS}(?:add|put|place|build|set|(?P<made>create|make|generate|design|give))\b", re.I)


def _create_thing(text: str, spells: list[dict[str, Any]], things: dict[str, Thing]) -> Asked | None:
    """A spell that sends a model. It doesn't have to be called a spell: a key or an enemy is enough."""
    plain = _QUOTED.sub(" ", text)
    if not _CREATE.search(plain):
        if _WHEN.search(plain) or not _key(plain) and not _at_somebody(plain):
            return None
        put, lives = _INTO_THE_WORLD.match(plain), any(alive(thing.body.model_dump()) for thing in things.values())
        if put and not _key(plain) and (lives or not put["made"]):
            return None
    look, rest, looks = _look(text, "thing")
    said, bare = _details(rest), _QUOTED.sub(" ", rest)
    if wrong := _wrong_key(bare, said, spells):
        return Asked(answer=wrong)
    said, notes = _within(said)
    if said.get("count", 1) > MOST_THINGS:
        notes.append(f"One press can send {MOST_THINGS} of them at most, so I made it {MOST_THINGS}.")
    spell = {**_sent_thing(rest, said, things),
             **{name: said[name] for name in ("key", "name", "aim", "reach", "cooldown") if name in said}}
    if "damage" not in spell and re.search(r"\b(?:powerful|strong|deadly|mighty|devastating)\b", bare, re.I):
        spell["damage"] = round(usual_damage(spell.get("count", 1)) * 1.5, 1)
    return Asked(spell=Spell.model_validate({"element": "thing", **spell, **({"look": look} if look else {})}),
                 notes=(*notes, *looks, *_left_out(rest, "thing")))


def _main_space(text: str, element: str | None) -> Filled | None:
    """The space that a spell fills, unless something that flies is named before it: then that is the spell, and the
    space comes with it."""
    filled = read_filled(text)
    if not filled or filled.of == "dark" and not _WORDS["dark"].search(text) and not re.search("glass", text, re.I):
        return None
    flies = re.search(rf"\b{_THINGS}\b", text[:filled.at], re.I)
    return None if flies or element in ("ghost", "thing") else filled


def _create_space(
    text: str, filled: Filled, look: dict[str, Any] | None, looks: list[str], spells: list[dict[str, Any]]
) -> Asked:
    """A new spell that fills a space for a while."""
    element, said = filled.of, _details(text)
    if wrong := _wrong_key(_QUOTED.sub(" ", text), said, spells):
        return Asked(answer=wrong)
    bare = _CALLED.sub(" ", _QUOTED.sub(" ", filled.rest))
    field, place, rest, notes = read_field(bare, element, filled.outline)
    # It runs where the player looks, unless the sentence sends it to an enemy.
    at_one = re.search(r"\b(?:at|to|towards?|on)\s+(?:the|an|my)\s+(?:target(?:ed)?\s+)?enemy\b", bare, re.I)
    spell: dict[str, Any] = {
        "element": element, "field": field, "aim": place.get("aim") or ("enemy" if at_one else "look"),
        **{part: said[part] for part in ("key", "name", "cooldown") if part in said},
        **({"look": look} if look else {})}
    if element not in ONLY_FILLS:
        if "damage" in said:
            spell["damage"] = round(said["damage"] / (field["stays"] if said["in_all"] else 1), 2)
        elif re.search(r"\b(?:powerful|strong|deadly|mighty|devastating|massive)\b", bare, re.I):
            spell["damage"] = A_SECOND * 1.5
    return Asked(spell=Spell.model_validate(spell), about=("outline",) if filled.outline else (),
                 notes=(*notes, *looks, *_left_out(read_form(rest)[1], element, fills=True)))


def _create_plain(text: str, spells: list[dict[str, Any]], things: dict[str, Thing] | None = None) -> Asked | None:
    if things and any(name in text for name in things):
        return _create_thing(text, spells, things)
    # What is said of its look goes first, so a dark green fire isn't darkness.
    whole, (_, text, _) = text, _look(text, "ice")
    plain = _QUOTED.sub(" ", text)
    element = _element(plain)
    is_spell = bool(_CREATE.search(plain))
    # "When I press Q, 20 ice shards hit the enemy" is one too, though it never says spell.
    thrown = bool(element and _CAST.search(plain) and (_key(plain) or _ENEMY.search(plain)))
    # "A ghost ship hits the enemy" never says spell either. A ghost ship on the beach is a thing in the world.
    thrown = thrown or bool(element == "ghost" and _SHIP.search(plain) and _RAMS.search(plain) and (
        _key(plain) or _ENEMY.search(plain)))
    filled = _main_space(plain, element)
    space = _SPACE.search(plain) and _WORDS["dark"].search(plain)
    # "A ring of fire around the enemy" never says spell either. In "put a ring of fire on the beach" it's a thing.
    asked = filled and (_key(plain) or _SIGHT.search(plain) and not _INTO_THE_WORLD.match(plain) or (
        (_ENEMY.search(plain) or "aim" in read_place(plain, "ring")[0])
        and not re.match(rf"^{_ASKS}(?:add|put|place|build|set)\b", plain, re.I)))
    if filled and (is_spell or asked):
        element = filled.of
    elif space and (is_spell or _SIGHT.search(plain)):
        element, filled = "dark", _filled(plain, "dark")
    elif element == "dark" and (is_spell or thrown):
        return Asked(answer="Darkness can fill a space so far, but it can't fly at anybody yet. Say \"a field of dark "
                            "glass that covers 50 meters, where enemies can't see\".")
    elif element == "mist" and is_spell:
        filled = _filled(plain, "mist")
    elif element is None and is_spell and (named := read_outline(plain))[0] and not _unknown(named[1]):
        # "A spell: a dome that heals me" says nothing of what it's made of.
        asked = _create_space(text, Filled("dark", *named), _look(whole, "dark")[0], [], spells)
        return replace(asked, notes=(f"{UNSAID}, so it's dark glass.", *asked.notes)) if asked.spell else asked
    elif not is_spell and not thrown:
        return None
    if element and element not in ELEMENTS:
        return Asked(answer=_cannot(element))
    wish = next((wish for wish in WISHES if wish.said.search(plain)), None)
    if not element and wish and not _CAST.search(plain):
        return Asked(answer=f"A spell can't {wish.what} yet, so I changed nothing. {wish.nearest}")
    if not element and (unknown := _unknown(plain)):
        # Making ice of it would be an answer to another question.
        return Asked(answer=f"{CANT} ({unknown}), so I changed nothing. So far a spell can "
                            "throw ice, fire, lightning or rocks, send a ghost ship, fill a space with dark glass, "
                            "mist, ice, fire or lightning, or drop something you have a model of, such as an anvil. Name one of those, or say it "
                            "another way.")
    if element == "ghost" and not _SHIP.search(plain):
        return Asked(answer="The only ghost a spell can send so far is a ship, so I changed nothing. Say \"a spell "
                            "that sends a ghost ship 6 meters tall at the enemy\".")
    look, text, looks = _look(whole, element or "ice")
    if filled and element:
        # Its size and its place are read before anything else is, without what was said of its look.
        return _create_space(text, _filled(_QUOTED.sub(" ", text), element) or filled, look, looks, spells)
    moves, text = _going(element or "ice", text)
    plain, looked = _QUOTED.sub(" ", text), {"look": look} if look else {}
    said, usual = with_way(_details(text), moves), USUAL[element or "ice"]
    if wrong := _wrong_key(plain, said, spells):
        return Asked(answer=wrong)
    if element == "ghost":
        said, notes = _ghost(text)
        return Asked(spell=Spell.model_validate({"element": "ghost", **said, **looked}),
                     notes=(*notes, *_left_out(text, "ghost")))
    said, notes = _within(said)
    if "damage" in said and said.pop("in_all"):
        said["damage"] = round(said["damage"] / said.get("count", usual.count), 2)
    if re.search(r"\b(?:powerful|strong|deadly|mighty|devastating|massive)\b", plain, re.I) and "damage" not in said:
        said["damage"] = round(usual_damage(said.get("count", usual.count)) * 1.5, 1)
    said.pop("in_all", None)
    if not element:
        notes.append(f"{UNSAID}, so it's ice.")
    element = element or "ice"
    return Asked(spell=Spell.model_validate({"element": element, **said, **looked}),
                 notes=(*notes, *looks, *_left_out(text, element)))


_ADD = re.compile(rf"^{_ASKS}add\s+(?P<what>.+?)\s+to\s+(?P<spell>{_ONE}|it)\s*[.!]?$", re.I)
_ALSO = re.compile(rf"^{_ASKS}(?:make|let|have)\s+(?P<spell>{_ONE}|it)\s+also\s+(?P<what>.+)$", re.I)
_OUT = re.compile(
    rf"^{_ASKS}(?:remove|delete|take(?: away)?|drop|leave out)\s+(?:the\s+)?(?P<what>.+?)\s+(?:from|out of)\s+"
    rf"(?P<spell>{_ONE}|it)\s*[.!]?$", re.I)


_GIVES = re.compile(rf"^{_ASKS}(?:make|let|have|change|set)\s+(?P<spell>{_ONE}|it)\b(?P<how>.*)$", re.I)


def _does_more(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> Asked | None:
    """"Make the ice spell heal me 20 as well": what a spell does by itself stays, and that comes with it."""
    found = _GIVES.match(text)
    if not found:
        return None
    wanted, _ = read_effects(found["how"])
    chosen = _meant(found["spell"], spells, project)
    if not wanted or len(chosen) != 1 or found["spell"].casefold() == "it" and not _recent(spells, project):
        return None
    rest = read_effects(text)[1]
    changed = _thing_changed(rest, spells, project) or _change(rest, spells, project)
    if changed and changed.answer:
        return changed
    spell = changed.spell if changed and changed.spell else Spell.model_validate(chosen[0])
    does = [Effect.model_validate(effect) for effect in give(complete(spell, spells), wanted)]
    return Asked(spell=spell.model_copy(update={"does": does}), notes=changed.notes if changed else ())


def _helper_changed(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> Asked | None:
    """"Make the wolf bigger", about a wolf that a spell calls. One that stands in the world comes first, unless the
    sentence speaks of a spell or a helper."""
    callers = [spell for spell in spells if any(effect["what"] == "summon" for effect in spell.get("does") or [])]
    if not callers or _CREATE.search(text):
        return None
    of_spell = re.search(rf"\b(?:{_SPELL}|helpers?|summoned|called)\b", text, re.I)
    if not of_spell and creature_changes(text, (project.get("preview") or {}).get("objects") or [], None):
        return None
    recent = _recent(callers, project)
    for spell in [*reversed(recent), *(spell for spell in reversed(callers) if spell not in recent)]:
        # "It" is who comes, where the last thing that was made or changed is their spell.
        said = text
        if of_spell is None and spell in recent:
            said = re.sub(r"\b(?:it|them)\b", "the helper", text, count=1, flags=re.I)
        for about in (text, said):
            at = next(at for at, effect in enumerate(spell["does"]) if effect["what"] == "summon")
            if (new := change_call(about, spell["does"][at])) and new != spell["does"][at]:
                does = [*spell["does"][:at], new, *spell["does"][at + 1:]]
                return Asked(spell=Spell.model_validate({**spell, "does": does}))
    return None


_OF_A_THING = (r"(?:change|make|set|let|have|turn|give|paint|colou?r|drop|throw|raise|increase|decrease|shrink"
               r"|enlarge|put|move|bind|switch)")
# "Turn it into a car", "drop a car instead".
_INSTEAD = re.compile(r"^\s*(?:(?:in)?to(?:\s+be)?|be|become|use|an?)\s+", re.I)
# "Use a barrel instead", "drop a car instead of the anvil".
_RATHER = re.compile(rf"^{_ASKS}(?:(?P<same>use|make\s+it|take|have|try)|(?P<way>throw|drop|send|raise|drive|roll))\s+"
                     r"(?P<new>(?:an?|my|the|\d+|two|three|four|five)\s+.+?)\s+instead(?:\s+of\s+(?P<old>.+?))?[\s.!]*$",
                     re.I)


def _thing_changed(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> Asked | None:
    """"Make the anvil bigger", about a model that a spell sends. One that stands in the world comes first, unless the
    sentence speaks of a spell or the last one was about it."""
    if _CREATE.search(text):
        return None
    recent = _recent(spells, project)
    rather = _RATHER.match(text)
    for spell in [*recent, *(spell for spell in reversed(spells) if spell not in recent)]:
        for at, part in enumerate([spell, *(spell.get("more") or [])]):
            if part["element"] != "thing":
                continue
            label = part["thing"]["label"].casefold()
            if rather:
                if (re.search(rf"\b{re.escape(label.split()[-1])}", rather["old"], re.I) if rather["old"] else
                        spell in recent) and (asked := _another_way(
                            f"{rather['way']}s {rather['new']}" if rather["way"] else f" into {rather['new']}",
                            spell, at, spells, project)):
                    return asked
                if (rather["old"] or spell in recent) and (none := nothing_like(f"throws {rather['new']}", project)):
                    return Asked(answer=none)
                continue
            names = [re.escape(name) for name in dict.fromkeys((spell["name"].casefold(), label, label.split()[-1]))]
            pronoun = "|it|them" if spell in recent else ""
            found = re.match(rf"^{_ASKS}{_OF_A_THING}\s+(?P<what>(?:(?:the|my|that|this|our|all|falling|flying|rising"
                             rf"|charging|giant|huge|big)\s+)*(?:(?:{'|'.join(names)})(?:e?s)?{pronoun}|{_SPELL})\b)"
                             r"(?P<how>.*)$", text, re.I)
            if not found:
                continue
            what, how = found["what"], found["how"]
            if on := re.match(r"\s+(?:on|with)\s+(?:the\s+)?(?:key\s+)?[A-Za-z0-9]\b(?!\s*$)", how):
                what, how = what + on[0], how[on.end():]
            of_spell = bool(re.search(rf"\b{_SPELL}|{names[0]}|\b(?:falling|flying|rising|charging)\b", what, re.I))
            if re.search(rf"\b{_SPELL}", what, re.I) and spell not in _newest(_meant(what, spells, project))[0]:
                continue
            if not of_spell and spell not in recent and any(
                    label in str(item.get("label", "")).casefold()
                    for item in (project.get("preview") or {}).get("objects") or []):
                return None
            if asked := _another_way(how, spell, at, spells, project):
                return asked
    return None


def _another_way(
    how: str, spell: dict[str, Any], at: int, spells: list[dict[str, Any]], project: dict[str, Any]
) -> Asked | None:
    """A spell whose model is another one from now on, or larger, or made of ice, and whatever else the words say."""
    if read_effects(how)[0]:
        return None
    parts = [spell, *(spell.get("more") or [])]
    old = parts[at]["thing"]
    swap = _INSTEAD.match(how)
    said = read_things(f"throws {how[swap.end():]}" if swap else how, project)
    if said.things:
        new = next(iter(said.things.values()))
        given = {name: old[name] for name in ("goes", "shown") if name not in said.said or swap and name == "goes"}
        thing, rest, changed = new.model_copy(update=given).saved(), "", None
        several = re.search(rf"\b(\d+) {STAND_INS[0]}\b", said.text)
        if several and int(several[1]) > 1 and not at:
            spell = {**spell, "count": int(several[1])}
    elif re.match(r"\s*into\b", how) and (none := nothing_like(f"throws {how[swap.end():]}", project)) and (
            change_thing(how, old)[0] is None):
        return Asked(answer=none)
    else:
        thing, rest = change_thing(how, old)
    if re.search(r"\w", rest) and at == 0:
        # Its key, its number and its harm are changed like those of any other spell.
        just = {**project, "chat_messages": [{"changes": [{"spell_id": spell["id"]}]}]}
        rest = re.sub(rf"\b{re.escape(old['label'].split()[-1])}(?:e?s)?\b", STAND_INS[0], rest, flags=re.I)
        changed = _change(f"make it {rest.strip()}", spells, just)
        if changed and changed.answer:
            return changed
    else:
        changed = None
    if thing is None and not (changed and changed.spell):
        return changed
    if at:
        more = [{**part, "thing": thing} if place == at else part for place, part in enumerate(parts) if place]
        return Asked(spell=Spell.model_validate({**spell, "more": more}))
    new_spell = {**spell, **(changed.spell.model_dump(exclude_none=True) if changed and changed.spell else {})}
    thing = thing or old
    if new_spell["name"] in (named_for(old), named_for(old, 2)):
        new_spell["name"] = named_for(thing, new_spell.get("count", 1))
    return Asked(spell=Spell.model_validate({**new_spell, "thing": thing}), notes=changed.notes if changed else ())


def _more(text: str, spells: list[dict[str, Any]], project: dict[str, Any]) -> Asked | None:
    """Something that comes with a spell from now on, or doesn't any more."""
    found = _ADD.match(text) or _ALSO.match(text) or _OUT.match(text)
    if not found:
        return None
    chosen = _meant(found["spell"], spells, project)
    element = _element(read_look(found["what"], "ice")[1])
    gone: set[str] = set()
    if found.re is _OUT and len(chosen) == 1 and element is None:
        gone = {effect.what for effect, *_ in read_effects(found["what"])[0]} or {
            "summon" for effect in chosen[0].get("does") or [] if effect["what"] == "summon" and (
                same_kind(effect, found["what"]) or re.search(r"\bhelpers?\b", found["what"], re.I))}
    if gone:
        kept = [effect for effect in chosen[0].get("does") or [] if effect["what"] not in gone]
        if kept == (chosen[0].get("does") or []):
            return Asked(answer=f"{chosen[0]['name']} doesn't do that.")
        if not kept:
            return Asked(answer="That's all that this spell does. To take the spell away, say \"remove the spell\".")
        kept = [] if kept == usual_effects(chosen[0]) else kept
        return Asked(spell=Spell.model_validate({**chosen[0], "does": kept}))
    if len(chosen) == 1 and found.re is _OUT and element is None:
        labels = [part for part in chosen[0].get("more") or [] if part["element"] == "thing" and re.search(
            rf"\b{re.escape(part['thing']['label'].split()[-1])}", found["what"], re.I)]
        if labels:
            left = [part for part in chosen[0]["more"] if part is not labels[0]]
            return Asked(spell=Spell.model_validate({**chosen[0], "more": left}))
    what, things = found["what"], {}
    if found.re is not _OUT and not _is_part(element, what):
        said = read_things(what if re.match(rf"{_LAUNCH}\b", what, re.I) else f"throws {what}", project)
        what, things, element = said.text, said.things, "thing" if said.things else element
    if len(chosen) != 1 or not _is_part(element, what):
        return None
    old, parts = chosen[0], list(chosen[0].get("more") or [])
    if found.re is _OUT:
        left = [part for part in parts if part["element"] != element]
        if len(left) == len(parts):
            return None if old["element"] == element else Asked(answer=f"{old['name']} has no {NAMED[element]} in it.")
        return Asked(spell=Spell.model_validate({**old, "more": left}))
    if len(parts) >= MOST_PARTS - 1:
        return Asked(answer=f"One press can send out {MOST_PARTS} things at most. Take one out first.")
    part, notes = _one_part(element, what, bool(re.search(r"\bthen\b", what, re.I)), things)
    return Asked(spell=Spell.model_validate({**old, "more": [*parts, part.model_dump(exclude_none=True)]}), notes=notes)


def _copy(old: dict[str, Any], how: str, spells: list[dict[str, Any]]) -> Asked:
    """The same spell once more, on another key."""
    said = _details(how)
    if wrong := _wrong_key(how, said, spells):
        return Asked(answer=wrong)
    if len(spells) >= MAX_SPELLS:
        return Asked(answer=f"A world can hold {MAX_SPELLS} spells. Remove one first.")
    name = said.get("name") or copied_name(old["name"], spells)
    new = {part: value for part, value in old.items() if part != "id"} | {"key": said.get("key"), "name": name}
    return Asked(spell=Spell.model_validate(new))


def read(message: str, project: dict[str, Any]) -> Asked | None:
    """What a sentence asks of spells, or None when it isn't about them."""
    text = re.sub(r"\s+", " ", message).strip()
    if len(text) > 400:
        return None
    spells = spells_of(project)
    if _WHICH.match(text):
        return Asked(answer=_names(spells) + "." if spells else
                     f"There are no spells in this world yet. Say one, like {TRY}.")
    if spells and (more := _more(text, spells, project) or _thing_changed(text, spells, project)
                   or _helper_changed(text, spells, project) or _does_more(text, spells, project)):
        return more
    if found := _REMOVE.match(text):
        if not re.search(rf"\b{_SPELL}\b", found["what"], re.I) and not any(
                spell["name"].casefold() in found["what"].casefold() for spell in spells) and not (
                    _spaces_meant(found["what"], spells)):
            return None  # "Remove the rocks" is about rocks.
        chosen, took = _meant(found["what"], spells, project), ()
        if not re.search(r"\b(?:all|every|both)\b|spells\b", found["what"], re.I):
            chosen, took = _newest(chosen)
        if not chosen:
            return Asked(answer="There's no such spell in this world.")
        return Asked(remove=tuple(spell["id"] for spell in chosen), notes=took)
    if spells and (found := _COPY.match(text)):
        chosen, _ = _newest(_meant(found["what"], spells, project))
        if chosen:
            return _copy(chosen[0], found["how"], spells)
    try:
        about = spells or re.search(rf"\b(?:the|my|this|that)\b.*\b{_SPELL}\b", text, re.I)
        if about and (changed := _change(text, spells, project)):
            return changed
        said = read_things(text, project, element=_element(_QUOTED.sub(" ", text)) is not None)
        made = _create(said.text or text, spells, said.things)
        if made is None or made.answer.startswith(CANT):
            at_one = made or _key(text) or _at_somebody(text) and not _INTO_THE_WORLD.match(text)
            if not said.things and at_one and not _WHEN.search(text) and (none := nothing_like(text, project)):
                return Asked(answer=none)
        return replace(made, new=True, about=(*made.about, *said.said)) if made and made.spell else made
    except ValidationError as exc:
        return Asked(answer="I couldn't make that spell: " + str(exc.errors()[0]["msg"]).removeprefix("Value error, "))


def read_change(message: str, spell: dict[str, Any]) -> Spell | None:
    """What "make it green" or "make them larger" comes to for a spell that isn't in any world yet."""
    text = re.sub(r"\s+", " ", message).strip()
    text = re.sub(r"\bthem(?: all)?\b|\ball of (?:them|these)\b", "it", text, flags=re.I)
    if len(text) > 400 or not re.search(r"\bit\b", text, re.I):
        return None
    one = {**spell, "id": "design", "key": spell.get("key") or FREE[0]}
    just = {"preview": {"spells": [one]}, "chat_messages": [{"changes": [{"spell_id": "design"}]}]}
    try:
        asked = (_more(text, [one], just) or _thing_changed(text, [one], just) or _helper_changed(text, [one], just)
                 or _does_more(text, [one], just) or _change(text, [one], just))
    except ValidationError:
        return None
    return asked.spell if asked else None


# --- Saying what was done --------------------------------------------------------------------------------


def _newest(chosen: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], tuple[str, ...]]:
    """The one spell to go on with, and what to say when the words fitted several: nobody is asked, Undo is enough."""
    if len(chosen) < 2:
        return chosen, ()
    others = " or ".join(f"\"{spell['name']}\"" for spell in chosen[:-1][:3])
    return chosen[-1:], (f"That is the newest that fits. Undo takes it back, and saying {others} means that one.",)


def _names(spells: list[dict[str, Any]]) -> str:
    items = [f"{spell['name']} on {spell['key'].upper()}" for spell in spells]
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1] if items else ""


def told(
    spell: dict[str, Any], *, new: bool, instead: str | None = None, golem: bool = False, notes: tuple[str, ...] = ()
) -> str:
    """What a spell does now, in plain words."""
    if field := spell.get("field"):
        kind = spell["element"]
        said = [f"{'' if new else 'Changed. '}Press Play, then {spell['key'].upper()}: "
                f"{rises(kind, field, spell['aim'])}, "
                f"{measures(field)}, and stays {field['stays']:g} seconds.",
                does_told(kind, field, spell["damage"]) if not spell.get("does") or kind in ONLY_FILLS else
                f"It takes {hits_for(spell):g} health each second from enemies in it." if hits_for(spell) else "",
                f"Its darkness is {round(field['darkness'] * 100)}%. Change that, its shape and its size in Spells, "
                "the wand on the left." if kind == "dark" else
                "Change its shape and size in Spells, the wand on the left, or pull it larger in the world there."]
        if more := effects_told(spell):
            said.append(more)
        if looks := look_told(spell.get("look")):
            said.append(looks)
        said += _with_it(spell)
        if instead:
            said.append(f"It takes the place of {instead} on that key.")
        if golem:
            said.append("There was no enemy in this world, so I put a stone golem near where Play begins.")
        return " ".join(filter(None, [*said, *notes]))
    if spell["element"] == "ghost":
        where = "the spot you look at" if spell["aim"] == "look" else "the enemy you aim at"
        said = [f"{'' if new else 'Changed. '}Press Play, then {spell['key'].upper()}: a ghost ship {spell['tall']:g} "
                f"meters tall rises out of the mist beside you, sails at {where} and runs through it."
                + (f" It takes {harm:g} of its health." if (harm := hits_for(spell)) else "")]
        if more := effects_told(spell):
            said.append(more)
        if (color := spell.get("color", SHIP_COLOR)) != SHIP_COLOR:
            said.append(f"It glows {next((name for name, glow in GLOWS.items() if glow == color), f'in {color}')}.")
        if (speed := spell.get("speed", SHIP_SPEED)) != SHIP_SPEED:
            said.append(f"It sails at {speed:g} meters a second.")
        said.append(look_told(spell.get("look")) or "Change its size, speed and color in Spells, the wand on the left.")
        said += _with_it(spell)
        if instead:
            said.append(f"It takes the place of {instead} on that key.")
        if golem:
            said.append("There was no enemy in this world, so I put a stone golem near where Play begins.")
        return " ".join([*said, *notes])
    said = [f"{'' if new else 'Changed. '}Press Play, then {spell['key'].upper()}: {_sends(spell, spell['aim'])}."]
    if spell["element"] == "thing":
        said += ["" if spell.get("does") else {
            "ice": "Whoever it hits gets slower.", "fire": "Whoever it hits burns on for a while."}.get(
            spell["thing"]["shown"], ""), "Change which thing it is, its size and how it comes in Spells, the wand on "
            "the left."]
    elif spell["aim"] == "enemy" and spell["element"] != "ice" and (not spell.get("does") or any(
            effect in spell["does"] for effect in usual_effects(spell)[1:])):
        said.append({"fire": "It keeps burning for a while.", "stone": "Each hit makes it stagger back."}.get(
            spell["element"], "It can't move for a moment after."))
    if more := effects_told(spell):
        said.append(more)
    if looks := look_told(spell.get("look")):
        said.append(looks)
    said += _with_it(spell)
    if instead:
        said.append(f"It takes the place of {instead} on that key.")
    if golem:
        said.append("There was no enemy in this world, so I put a stone golem near where Play begins.")
    return " ".join(filter(None, [*said, *notes]))


def _with_it(spell: dict[str, Any]) -> list[str]:
    """What else comes with the same press."""
    said = []
    for part in spell.get("more") or []:
        later = f"{part['after']:g} second{'' if part['after'] == 1 else 's'} later" if part.get("after") else "With it"
        said.append(f"{later[0].upper()}{later[1:]}, {_sends(part, spell['aim'])}.")
        if more := effects_told(part):
            said.append(more)
    return said


def _sends(spell: dict[str, Any], aim: str) -> str:
    """What one part of a spell does, in plain words."""
    if spell["element"] == "thing":
        harm = f", and {'it' if spell['count'] == 1 else 'each'} takes {hits_for(spell):g} of its health"
        return sends(spell["thing"], spell["count"], aim) + (harm if hits_for(spell) else "")
    if field := spell.get("field"):
        return f"{rises(spell['element'], field, aim)}, {measures(field)}, and stays {field['stays']:g} seconds"
    if spell["element"] == "ghost":
        where = "the spot you look at" if aim == "look" else "the enemy you aim at"
        return f"a ghost ship {spell['tall']:g} meters tall sails at {where}" + (
            f", and it takes {hits_for(spell):g} of its health" if hits_for(spell) else "")
    count, one, element, falls = spell["count"], spell["count"] == 1, spell["element"], spell["way"] == "fall"
    things = f"{count} {USUAL[element].one if one else USUAL[element].many}"
    if element == "lightning":
        does = f"strike{'s' if one else ''}" + (" from the sky" if falls else "")
        where = "where you look" if aim == "look" else "the enemy you aim at"
        if falls and aim == "enemy":
            does, where = f"strike{'s' if one else ''}", "the enemy you aim at from the sky"
    else:
        does = f"fall{'s' if one else ''} from the sky" if falls else f"fl{'ies' if one else 'y'}"
        where = "where you look" if aim == "look" else (
            "onto the enemy you aim at" if falls else "at the enemy you aim at")
    if how := TOLD.get(spell.get("moves") or ""):
        does = f"{does}, {how}," if spell["moves"] != "rise" else f"come{'s' if one else ''} {how}"
    harm = f", and {'it' if one else 'each'} takes {hits_for(spell):g} of its health" if hits_for(spell) else ""
    return f"{things} {does} {where}{harm}"


def ahead(start: tuple[float, float, float], metres: float = 15.0) -> tuple[float, float]:
    """The spot so far in front of where Play begins: x, z and the way the player looks."""
    x, z, yaw = start
    return x - math.sin(yaw) * metres, z - math.cos(yaw) * metres


GOLEM = "piece_stone_golem"


def _golem(
    project: dict[str, Any], start: tuple[float, float, float] | None, looking_at: tuple[float, float] | None
) -> AddAssetInstance:
    """An enemy to try a spell on. It stands ahead of where Play begins, and faces that spot."""
    place = Place(project["preview"])
    size = PIECES[GOLEM]["size"]
    near = ahead(start) if start else looking_at or (0.0, 0.0)
    spot = find_spot(place, "golem", size, near, exact=True)
    flat = find_spot(place, "golem", size, near, exact=True, level=True)
    if flat and math.dist((flat.x, flat.z), near) < 8:
        spot = flat
    x, z = (spot.x, spot.z) if spot else near
    turned = math.atan2(start[0] - x, start[1] - z) if start else 0.0
    foot = ground(project["preview"]["terrain"], x, z)[0]
    return AddAssetInstance(type="add_asset_instance", asset_id=GOLEM, rotation_y=round(turned, 3),
                            position=(round(x, 2), round(foot, 2), round(z, 2)))


def has_enemy(project: dict[str, Any]) -> bool:
    return any((obj.get("parts") or {}).get("foe") for obj in (project.get("preview") or {}).get("objects") or [])


def carry_out(
    asked: Asked, project: dict[str, Any], start: tuple[float, float, float] | None = None,
    looking_at: tuple[float, float] | None = None,
) -> tuple[SceneEditBatch | None, str]:
    """The edits a sentence comes to, and what to answer. Without any edit there is only the answer."""
    spells = spells_of(project)
    if asked.remove:
        gone = [spell for spell in spells if spell["id"] in asked.remove]
        return SceneEditBatch(commands=[RemoveSpell(type="remove_spell", spell_id=spell["id"]) for spell in gone]), \
            " ".join([f"Removed {_names(gone)}.", *asked.notes])
    if asked.spell is None:
        return None, asked.answer
    commands: list[Any] = []
    new = asked.spell.id is None
    after, made = with_spell(spells, asked.spell)
    instead = next((old["name"] for old in spells if old["id"] != made["id"] and old["key"] == made["key"]), None)
    commands.append(SetSpell(type="set_spell", spell=Spell.model_validate(made)))
    commands += enemy_for(commands, project, start, looking_at) if new else []
    return SceneEditBatch(commands=commands), told(
        made, new=new, instead=instead, golem=len(commands) > 1, notes=asked.notes)


def enemy_for(
    commands: list[Any], project: dict[str, Any], start: tuple[float, float, float] | None,
    looking_at: tuple[float, float] | None,
) -> list[Any]:
    """A golem, when these commands make a spell that aims at an enemy and there is none to aim at."""
    aims = any(isinstance(command, SetSpell) and (command.spell.aim == "enemy" or command.spell.field)
               for command in commands)
    comes = any(getattr(command, "kind", None) == "golem" or getattr(command, "asset_id", None) == GOLEM
                for command in commands)
    return [_golem(project, start, looking_at)] if aims and not comes and not has_enemy(project) else []
