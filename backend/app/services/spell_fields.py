"""Spells that fill a space for a while, read out of a sentence (#431, #439).

"A ring of fire around the enemy, 20 meters across": what fills it, which outline it has, where it stands and how large
it is. `frontend/src/engine/fields.ts` lays one out, and `FieldShape` says what it can be.
"""

from __future__ import annotations

import re
from typing import Any, NamedTuple

from app.services.spell_moves import read_form
from app.services.spell_numbers import SECONDS, UNIT, metres, seconds
from app.services.spells import A_SECOND, FILLS, ONLY_FILLS, SIZES, STANDS, FieldShape, usual_field

# What can fill one, by the words people use.
_OF = {
    "dark": r"dark(?:ness|ened)?(?:\s+glass)?|(?:black|smoked|tinted)\s+glass|obsidian|shadows?|shadowy|glass",
    "ice": r"ice|icy|icey|frost|frosty|frozen|snow|icicles?",
    "fire": r"fire|fiery|flames?|flaming|burning|blazing|lava|magma",
    "lightning": r"lightning|lightening|thunder|electric(?:ity|al)?|electrified|sparks?",
    "mist": r"mists?|misty|fogs?|foggy|haze|hazy|smoke",
}
_BY_VERB = {"ice": r"freez\w*", "fire": r"burn\w*|ignit\w*", "lightning": r"electrif\w*|shock\w*"}
MIST = r"mist\w*|fogs?|foggy|haze|hazy|smoke(?:\s?screens?)?"
_FILL = "|".join(_OF.values())
# And each outline.
_OUTLINE = {
    "ring": r"rings?|circles?|hoops?",
    "dome": r"domes?|bubbles?|igloos?|cages?|half[\s-]?spheres?|hemispheres?|cupolas?",
    "wall": r"walls?|barriers?|barricades?|fences?|curtains?|screens?", "cone": r"cones?|wedges?|breaths?",
    "path": r"paths?|trails?|tracks?|roads?", "line": r"lines?|strips?|lanes?|corridors?|tunnels?|streaks?",
    # A space whose outline nobody said.
    "": r"fields?|zones?|areas?|patch(?:es)?|pools?|puddles?|carpets?|banks?|sheets?|clouds?|spaces?|veils?",
}
_NOUN = "|".join(words for words in _OUTLINE.values() if words)
_FLIES = (r"(?:shards?|icicles?|spikes?|spears?|bolts?|balls?|crystals?|splinters?|lances?|needles?|missiles?|arrows?"
          r"|daggers?|blades?|shots?|pieces?|chunks?|strikes?|snowballs?)")
# "A ring of blue fire", but not "a ring of fire balls", which fly.
_SIZED = r"(?:[\w.'-]+\s+){0,2}?"
_NAMED = re.compile(
    rf"\b(?P<noun>{_NOUN})\s+(?:(?:that\s+is\s+|is\s+)?(?:made|built|consisting)\s+(?:up\s+|out\s+)?)?(?:of|from|with)\s+"
    rf"{_SIZED}(?P<of>{_FILL})\b(?!\s+{_FLIES}\b)"
    rf"|\b(?P<first>{_FILL})(?:\s+|-)(?:(?:big|large|huge|small|tall|high|wide|long|thick|thin|round|great)\s+)*"
    rf"(?P<then>{_NOUN})\b(?!\s+of\b)", re.I)
_BREATH = re.compile(rf"\bbreath(?:e|es|ing)?\s+(?:out\s+)?(?:of\s+)?(?P<of>{_OF['ice']}|{_OF['fire']})\b", re.I)
_WALKS = (r"(?:where(?:ver)?|as|when(?:ever)?|while)\s+(?:i|you|the\s+player)\s+(?:walk|run|go|move|step|tread)s?"
          r"|(?:in\s+)?(?:behind|under|at)\s+(?:me|you|my\s+feet|my\s+(?:foot)?steps)|in\s+my\s+(?:foot)?steps")
_WALK = re.compile(rf"\b(?:{_WALKS})\b", re.I)
# "In a cone in front of me" says how an ice spell spreads, whatever it throws.
_SPREADS = re.compile(
    r"\b(?:in|as|like)\s+(?:a|an|one)\s+(?:(?:wide|big|large|long|narrow)\s+)?(?P<noun>cone|dome)\b", re.I)

_THEM = (r"(?:(?:the|an|my|every|each|all|any)\s+)*(?:target(?:ed)?\s+)?"
         r"(?:enem(?:y|ies)|targets?|golems?|foes?|monsters?|opponents?)")
_AT_THEM = re.compile(
    rf"\b(?:(?:all\s+)?(?:a?round|over|on|onto|under(?:neath)?|beneath|at|about|in\s+front\s+of)\s+{_THEM}"
    rf"|(?:trap|cag|lock|surround|enclos|encircl|imprison|cover|engulf)\w*\s+{_THEM}(?:\s+in)?)\b", re.I)
_AT_SPOT = re.compile(
    r"\b(?:where(?:ver)?|(?:at|on)\s+the\s+(?:spot|place|ground)(?:\s+(?:where|that))?)\s+(?:i|you|the\s+player)"
    r"(?:'m|'re|\s+am|\s+are)?\s+(?:look|aim|point)\w*(?:\s+(?:at|to))?", re.I)
_AT_YOU = re.compile(
    r"\b(?:(?:all\s+)?a?round|over|between|about)\s+(?:me|myself|us|you|the\s+player)\b"
    r"|\b(?:protect|cover|guard|hid)(?:s|es|ing|e)?\s+(?:me|us|you)\b(?:\s+from\s+(?:the\s+)?\w+)?", re.I)


class Filled(NamedTuple):
    """A space that a sentence asks for."""

    of: str
    # None where nobody said which.
    outline: str | None
    # The sentence without the words that said so, and where in it they stood.
    rest: str
    at: int = 0


def _fill_of(words: str) -> str:
    return next(name for name, said in _OF.items() if re.fullmatch(said, words, re.I))


def _outline_of(words: str) -> str | None:
    return next((name or None for name, said in _OUTLINE.items() if re.fullmatch(said, words, re.I)), None)


def read_filled(text: str) -> Filled | None:
    """The space that a sentence fills, when it names one: "a ring of fire", "an ice wall", "fog"."""
    for found in _NAMED.finditer(text):
        noun, fill = found["noun"] or found["then"], found["of"] or found["first"]
        of, outline = _fill_of(re.sub(r"\s+", " ", fill)), _outline_of(noun)
        walked = _WALK.search(text)
        if outline == "path" and not walked and re.match(r"trail|track|streak", noun, re.I):
            # What a ball leaves in the air.
            continue
        if re.match("cloud|sheet|curtain|screen", noun, re.I) and of == "lightning":
            continue
        if walked and outline in (None, "path", "line"):
            outline, text = "path", f"{text[:walked.start()]}{' ' * len(walked[0])}{text[walked.end():]}"
        # "Purple" of "a field of purple glass" stays.
        rest = f"{text[:found.start()]}{found[0].replace(noun, '', 1)}{text[found.end():]}"
        return Filled(of, outline, re.sub(r"\s+", " ", rest), found.start())
    if found := _BREATH.search(text):
        return Filled(_fill_of(found["of"]), "cone", f"{text[:found.start()]}{found['of']}{text[found.end():]}",
                      found.start())
    fill = re.search(rf"\b(?:{_OF['ice']}|{_OF['fire']}|{_OF['lightning']}|{_OF['mist']})\b", text, re.I)
    if re.search(rf"\b{_FLIES}\b", text, re.I):
        return None
    if walked := _WALK.search(text):
        # "That freezes the ground where I walk" says what it's of as well.
        verb = next((name for name, said in _BY_VERB.items() if re.search(rf"\b(?:{said})\b", text, re.I)), None)
        if of := _fill_of(fill[0]) if fill else verb:
            return Filled(of, "path", f"{text[:walked.start()]} {text[walked.end():]}", walked.start())
    if fill:
        if spreads := _SPREADS.search(text):
            return Filled(_fill_of(fill[0]), _outline_of(spreads["noun"]),
                          f"{text[:spreads.start()]} {text[spreads.end():]}", fill.start())
    return None


def read_outline(text: str) -> tuple[str | None, str]:
    """Any outline that a sentence about a space names, and the sentence without it."""
    for outline, words in _OUTLINE.items():
        named = rf"\b(?:(?:in(?:to)?|as|be|like)\s+)?(?:(?:an?|the|one)\s+)?(?:{words})\b"
        if outline and (found := re.search(named, text, re.I)):
            return outline, f"{text[:found.start()]} {text[found.end():]}"
    return None, text


def read_place(text: str, outline: str) -> tuple[dict[str, str], str]:
    """Where one stands and whom it's for, as `at` and `aim`, and the sentence without it."""
    for pattern, said in ((_AT_YOU, {"aim": "look"}), (_AT_THEM, {"at": "aim", "aim": "enemy"}),
                          (_AT_SPOT, {"at": "aim", "aim": "look"})):
        if found := pattern.search(text):
            kept = {name: value for name, value in said.items() if name != "at" or outline in STANDS}
            return kept, f"{text[:found.start()]} {text[found.end():]}"
    return {}, text


# --- How large ------------------------------------------------------------------------------------------------

_N = r"(?P<n>\d{1,4}(?:\.\d+)?)"
# "20 meters across, 3 thick and 5 high" says its unit once.
_SAID = rf"{_N}\s*(?:{UNIT}\s*)?"
_LONG = [re.compile(pattern, re.I) for pattern in (
    rf"{_SAID}(?:long|length|in (?:a |one )?(?:straight )?line|ahead|forward|deep)",
    rf"(?:length|long|covers?|reach(?:es)?|line)\s+(?:is\s+|of\s+|to\s+)?{_N}\s*{UNIT}(?!\s*(?:wide|tall|high|thick))",
    rf"{_N}\s*{UNIT}(?!\s*(?:wide|tall|high|across|thick))")]
_THEN_SIZE = (r"\s+(?:is\s+|of\s+|to\s+)?(?P<m>\d{1,4}(?:\.\d+)?)\s*(?:" + UNIT.replace("<unit>", "<also>") + ")?")
_WIDE = re.compile(rf"{_SAID}(?:wide|across|in width|broad)|(?:width|wide){_THEN_SIZE}", re.I)
_HIGH = re.compile(rf"{_SAID}(?:tall|high|in height)|(?:height|high|tall){_THEN_SIZE}", re.I)
_THICK = re.compile(rf"{_SAID}(?:thick|in thickness)|(?:thickness|thick){_THEN_SIZE}", re.I)
_ACROSS = re.compile(
    rf"{_SAID}(?:wide|across|in width|broad|in diameter|diameter|from side to side)"
    rf"|(?:diameter|width|wide|across){_THEN_SIZE}", re.I)
_RADIUS = re.compile(rf"{_N}\s*{UNIT}\s*(?:in\s+)?radius|radius{_THEN_SIZE}", re.I)
_DARKNESS = re.compile(
    r"\b(?:dark(?:ness)?(?:\s+intensity)?|intensity)\s+(?:is\s+|of\s+|to\s+|at\s+|=\s*)*(?P<n>\d{1,3}(?:\.\d+)?)"
    r"\s*(?P<of>%|percent)?|(?P<m>\d{1,3})\s*(?:%|percent)\s+dark", re.I)
_STAYS = re.compile(rf"\b(?:for|lasts?|stays?(?:\s+for)?|during|remains?(?:\s+for)?)\s+{SECONDS}", re.I)
_DARKER = re.compile(
    r"\b(?P<less>less (?:dark|dense)|lighter|brighter|clearer)\b|\b(?:darker|more dark\w*|denser)\b", re.I)
_STAYS_LONGER = re.compile(
    r"\b(?:(?P<up>(?:stays?|lasts?)\s+longer)|(?:stays?|lasts?)\s+(?:shorter|less))\b", re.I)
# A size on its own, which says how large something is and not that it grows.
_PLAIN = re.compile(r"long|thick|thin|wide|narrow|high|tall|low|big|large|small|length|width|height|size", re.I)
# "Bigger", and every side of it by itself.
_TIMES = (r"(?P<times>twice|two times|double|three times|half)?(?:\s+as|\s+the)?\s*"
          r"(?P<much>much\s+|a (?:bit|little)\s+)?")
_GROWS = [(parts, grows, re.compile(rf"\b{_TIMES}(?:{words})\b", re.I)) for parts, grows, words in (
    (("long",), True, r"longer|long|length|goes? (?:on )?(?:further|farther)"), (("long",), False, "shorter"),
    (("wide",), True, r"thicker|thick"), (("wide",), False, r"thinner|thin"),
    (("across",), True, r"wider|wide|width|broader"), (("across",), False, r"narrower|narrow"),
    (("high",), True, r"higher|taller|high|tall|height"), (("high",), False, r"lower|low"),
    (("long", "wide", "high"), True, r"bigger|larger|big|large|size|huge"),
    (("long", "wide", "high"), False, r"smaller|small|tiny"))]


def read_shape(
    text: str, outline: str = "line", element: str = "dark", old: dict[str, Any] | None = None
) -> tuple[dict[str, Any], list[str], str]:
    """What a sentence says about the size, the time and the darkness of a field, inside what one can be, what to say
    about it, and the sentence without the sizes."""
    said: dict[str, Any] = {}
    if element == "dark" and outline in ("line", "wall"):
        form, text = read_form(text)
        if form and not (form == "wall" and outline == "wall"):
            said["form"] = form

    def take(part: str, pattern: re.Pattern[str], times: float = 1) -> None:
        nonlocal text
        if part not in said and (found := pattern.search(text)):
            groups = found.groupdict()
            said[part] = round(metres(found["n"] or groups["m"], found["unit"] or groups["also"]) * times, 1)
            text = f"{text[:found.start()]} {text[found.end():]}"

    if outline in ("ring", "dome"):
        take("long", _RADIUS, 2)
        take("long", _ACROSS)
    if outline in ("ring", "wall", "path", "line"):
        take("wide", _THICK)
    # A wall goes from side to side, so it's as long as somebody says it's wide.
    take("long" if outline == "wall" else "wide", _WIDE)
    take("high", _HIGH)
    for pattern in _LONG:
        take("long", pattern)
    was = (old or {}).get("darkness", 0.7)
    if found := _DARKNESS.search(text):
        value = float(found["n"] or found["m"])
        said["darkness"] = value / 100 if found["m"] or found["of"] or value > 1 else value
    elif re.search(r"\b(?:pitch|completely|totally|fully|very|extremely|really)[\s-]+(?:black|dark)\b", text, re.I) or (
            element == "mist" and re.search(r"\b(?:thick|dense|heavy)\b", text, re.I) and not old):
        said["darkness"] = 0.95
    elif re.search(r"\b(?:darkish|slightly dark|a (?:bit|little) dark(?!er)|dim)\b", text, re.I) or (
            element == "mist" and re.search(r"\b(?:light|thin|faint)\b", text, re.I) and not old):
        said["darkness"] = 0.55
    elif old and element in ONLY_FILLS and (found := _DARKER.search(text)):
        said["darkness"] = was - 0.15 if found["less"] else was + 0.15
    if found := _STAYS.search(text):
        said["stays"] = seconds(found["n"])
    elif old and (found := _STAYS_LONGER.search(text)):
        said["stays"] = round(old["stays"] * (1.5 if found["up"] else 1 / 1.5), 1)
        text = f"{text[:found.start()]} {text[found.end():]}"
    if old and not {"long", "wide", "high"} & set(said):
        more, text = _grown(text, outline, element, old)
        said |= more
    return *_inside(said, outline), text


def _grown(text: str, outline: str, element: str, old: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """"Bigger", "twice as high", "thinner": the sides of a field that change, how large they are then, and the
    sentence without that."""
    said: dict[str, Any] = {}
    for parts, grows, pattern in _GROWS:
        found = pattern.search(text)
        if not found or element == "mist" and parts == ("wide",):
            continue
        if _PLAIN.fullmatch(found[0].split()[-1]) and not found["times"]:
            continue
        times = {"half": 0.5, "three times": 3.0}.get((found["times"] or "").casefold(), 2.0) if found["times"] else (
            1.2 if (found["much"] or "").startswith("a") else 2.0 if found["much"] else 1.5)
        times = times if grows or found["times"] else 1 / times
        sides = ("long" if outline in ("wall", "ring", "dome") else "wide",) if parts == ("across",) else parts
        for side in sides:
            # A wall, a ring and a path get no thicker when they get larger.
            if len(parts) == 3 and side == "wide" and outline in ("wall", "ring", "path"):
                continue
            said.setdefault(side, round(old[side] * times, 1))
        text = f"{text[:found.start()]} {text[found.end():]}"
    return said, text


def _inside(said: dict[str, Any], outline: str) -> tuple[dict[str, Any], list[str]]:
    notes: list[str] = []
    limits = {**SIZES[outline], "darkness": (0, 1, 0), "stays": (1, 120, 0)}
    for part, (least, most, _) in limits.items():
        if part in said and not least <= said[part] <= most:
            said[part] = float(min(most, max(least, said[part])))
            if part != "darkness":
                unit = "seconds" if part == "stays" else "meters"
                notes.append(f"I made it {said[part]:g} {unit}, which is as far as that goes.")
        elif part in said:
            said[part] = round(said[part], 2)
    return said, notes


def read_field(text: str, element: str, outline: str | None) -> tuple[dict[str, Any], dict[str, Any], str, list[str]]:
    """The field that a sentence asks for, whom it's for, the sentence without where it stands, and what to say."""
    outline = outline or usual_outline(element)
    place, text = read_place(text, outline)
    said, notes, _ = read_shape(text, outline, element)
    field = {**usual_field(element, outline), **said, **({"at": place["at"]} if "at" in place else {})}
    return FieldShape.model_validate(field).saved(), place, text, notes


def usual_outline(element: str) -> str:
    """What a space is when nobody says: mist hangs all around, and the others run ahead."""
    return "dome" if element == "mist" else "line"


# --- Saying what it is -------------------------------------------------------------------------------------------

def measures(field: dict[str, Any]) -> str:
    """"12 meters across, 2 thick and 3 high"."""
    outline = field.get("outline", "line")
    long, wide, high = (f"{field[part]:g}" for part in ("long", "wide", "high"))
    if outline == "dome":
        return f"{long} meters across and {high} high"
    if outline == "ring":
        return f"{long} meters across, {wide} thick and {high} high"
    across = {"wall": "thick", "cone": "wide at its end"}.get(outline, "wide")
    return f"{long} meters long, {wide} {across} and {high} high"


def rises(element: str, field: dict[str, Any], aim: str) -> str:
    """"A ring of fire rises around the enemy you aim at"."""
    outline, fill = field.get("outline", "line"), FILLS[element]
    what = fill if outline == "line" else f"a {outline} of {fill}"
    comes = {"ice": "grows", "fire": "flares up", "lightning": "crackles up", "mist": "gathers"}.get(element, "rises")
    if outline == "path":
        return f"{what} {comes} wherever you walk"
    if outline in STANDS:
        around = "in front of" if outline == "wall" else "around"
        where = f"{around} you" if field.get("at") != "aim" else f"{'at' if outline == 'wall' else 'around'} " + (
            "the enemy you aim at" if aim == "enemy" else "the spot you look at")
    else:
        where = "towards the enemy you aim at" if aim == "enemy" else "where you look"
    return f"{what} {comes} {where}"


def does_told(element: str, field: dict[str, Any], damage: float) -> str:
    """What it does by itself to whoever is in it."""
    if element in ONLY_FILLS:
        return "Enemies inside can't see. You and your allies can." if field["blinds"] else "Everybody inside can see."
    harm = f"{damage:g} health each second"
    if element == "ice":
        holds = " Nobody who walks gets through it while it stands." if field.get("outline") in STANDS else ""
        return f"It takes {harm} from enemies in it, and slows them until they freeze.{holds}"
    if element == "fire":
        return f"It takes {harm} from enemies in it, and they burn on for a while when they get out."
    return f"Bolts strike the enemies in it, one after the other, for about {harm}."


__all__ = ["A_SECOND", "FILLS", "MIST", "ONLY_FILLS", "Filled", "does_told", "measures", "read_field",
           "read_filled", "read_outline", "read_place", "read_shape", "rises", "usual_outline"]
