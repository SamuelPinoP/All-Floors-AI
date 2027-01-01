"""How what a spell sends out gets to its enemy, and how a field of dark glass is built, read out of a sentence (#483).

"One after the other", "out of the ground", "from all around": each of them is another movement, which
`frontend/src/engine/spells.ts` carries out. What is read here is taken out of the sentence, so nobody is told that a
spell can't do it.
"""

from __future__ import annotations

import re
from typing import Any

from app.services.spells import FALLING

_A = (r"(?:(?:in|like|as|with|along|through)\s+)?(?:(?:a|an|the|one)\s+)?"
      r"(?:(?:big|large|wide|tight|long|single|full|closed)\s+)?")
_ENEMY = (r"(?:(?:the|an|my|every|each|all)\s+)?(?:target(?:ed)?\s+)?"
          r"(?:enem(?:y|ies)|targets?|golems?|foes?|monsters?|them|him|her|it)")
_GROUND = r"(?:the\s+)?(?:ground|earth|floor|soil)"
# After a word that may also be about something else, like the stream that somebody stands in.
_ENDS = r"(?=\s+of\b|\s*(?:$|[,.;!]|(?:at|from|to|that|on|with)\b))"
_END = r"(?:the\s+|its\s+)?(?:far\s+)?end"
_SAYS = [(how, re.compile(rf"\b(?:{'|'.join(words)})(?![\w'])", re.I)) for how, *words in (
    ("rise",
     rf"(?:(?:break|burst|erupt|shoot|grow|come)(?:s|ing)?\s+)?(?:up\s+)?(?:out of|from|from under|from inside|through)"
     rf"\s+{_GROUND}(?:\s+(?:under|below|beneath|around)\s+{_ENEMY})?",
     rf"(?:from\s+)?(?:below|beneath|underneath|under)\s+(?:{_ENEMY}|(?:the\s+|its\s+|their\s+)?feet)",
     r"from (?:below|beneath|underneath)", r"erupt\w*"),
    ("around",
     rf"from\s+(?:all\s+around|everywhere|every\s+(?:side|direction)|all\s+(?:sides|directions))"
     rf"(?:\s+(?:of\s+)?{_ENEMY})?",
     rf"{_A}(?:ring|circle)s?\s+(?:of\s+\w+\s+)?(?:a)?round\s+{_ENEMY}", 
     r"(?:all\s+)?around\s+(?:the|an|my|every|each)\s+(?:target(?:ed)?\s+)?"
     r"(?:enem(?:y|ies)|targets?|golems?|foes?|monsters?)",
     rf"(?:surround|encircl|circl)(?:e|es|s|ing)?\s+{_ENEMY}", rf"clos(?:e|es|ing)\s+in(?:\s+on\s+{_ENEMY})?"),
    ("drill",
     rf"{_A}(?:spirals?|corkscrews?|drills?|helix|vortex|whirl(?:wind|pool)?s?)"
     r"(?:\s+(?:movement|motion|path|line|shape))?",
     r"(?:spiral|whirl|swirl|corkscrew|twist|spinn?|drill)(?:s|ing)?(?:\s+around\s+each\s+other)?"),
    ("lob",
     rf"{_A}(?:high|tall|steep)\s+(?:arcs?|curves?|bows?)", r"(?:lob|catapult)(?:s|bed|ed|bing|ing)?",
     r"(?:arc|arch)(?:s|es|ing)?\s+(?:high|up|over)\w*", r"high (?:up )?(?:in(?:to)?|through) the air",
     r"like (?:a )?(?:mortar|catapult)s?"),
    ("stream",
     r"one\s+(?:after|by)\s+(?:the\s+|an)?(?:other|one)", r"one at a time", r"in quick succession",
     r"(?:like (?:a )?)?machine[\s-]?guns?", r"rapid[\s-]?fire", rf"{_A}(?:stream|jet|beam)s?{_ENDS}"),
    ("swarm",
     rf"{_A}swarms?{_ENDS}", r"from\s+both\s+sides", r"from (?:the )?left and (?:the )?right",
     rf"{_A}(?:wide\s+)?curves", r"(?:curv|swerv)(?:e|es|ing)"),
    ("row",
     r"side by side", rf"{_A}(?:wide\s+|straight\s+)?(?:line|row|front)\s+(?:across|abreast|next to each other)",
     r"abreast", r"next to each other"),
)]
_FORMS = [(form, re.compile(rf"\b(?:{'|'.join(words)})(?![\w'])", re.I)) for form, *words in (
    ("shards",
     r"(?:that\s+)?(?:stand(?:ing|s)?|set|placed)\s+(?:far\s+)?apart",
     r"(?:single|standing|separate|loose|scattered|jagged|broken)\s+(?:dark\s+|black\s+)?(?:glass\s+)?"
     r"(?:shards?|splinters?|blades?|pieces|stones|panes)",
     r"(?:as|like|of|in)\s+(?:shards|splinters|blades|spikes)"),
    ("rising",
     r"(?:that\s+)?(?:rise|get|grow|climb)(?:s|ting|ing)?\s+(?:higher|taller)"
     rf"(?:\s+(?:and\s+(?:higher|taller)|towards?\s+{_END}))?",
     rf"higher\s+(?:at|towards?)\s+{_END}", r"like\s+(?:a\s+)?(?:stairs|staircase|steps|ramp)"),
    ("hall",
     r"(?:with|like)\s+(?:an?\s+)?(?:arch(?:ed|es)?|vault(?:ed|s)?)(?:\s+(?:roof|ceiling|hall|top))?",
     r"(?:arched|vaulted)(?:\s+(?:roof|ceiling|hall|tunnel|corridor))?",
     r"(?:like\s+)?a\s+(?:great\s+|long\s+)?(?:hall|cathedral|nave)"),
    ("wall", r"(?:as|like|in)\s+(?:a|one)\s+(?:straight|plain|solid|single)\s+(?:wall|block|line)"),
)]
# "Back to a fan" or "all at once from my hands again".
_USUAL = re.compile(r"\b(?:in|as|like)\s+a\s+fan\b|\bthe\s+usual\s+way\b|\bfann(?:ed|ing)\s+out\b", re.I)


def _take(text: str, says: list[tuple[str, re.Pattern[str]]]) -> tuple[str | None, str]:
    for how, pattern in says:
        if found := pattern.search(text):
            return how, f"{text[:found.start()]} {text[found.end():]}"
    return None, text


def read_moves(text: str) -> tuple[str | None, str]:
    """How they fly, when a sentence says so, and the sentence without it."""
    if found := _USUAL.search(text):
        return "fan", f"{text[:found.start()]} {text[found.end():]}"
    return _take(text, _SAYS)


def read_form(text: str) -> tuple[str | None, str]:
    """How a field of dark glass is built, when a sentence says so, and the sentence without it."""
    return _take(text, _FORMS)


def with_way(said: dict[str, Any], moves: str | None) -> dict[str, Any]:
    """What a sentence says about a spell, with its movement. What doesn't come from the sky is thrown."""
    if moves is None:
        return said
    thrown = moves not in (*FALLING, "fan") and "way" not in said
    return {**said, "moves": moves, **({"way": "throw"} if thrown else {})}


# What to say of each.
TOLD = {
    "stream": "one after the other", "drill": "winding around one line", "lob": "in a high arc",
    "swarm": "in wide curves", "around": "from all around", "rise": "out of the ground", "row": "side by side",
}
