"""How a spell should look and sound, read out of a sentence (#440).

"Make it green", "slower and heavier", "twice as loud with a long trail": every one of them sets values of
`SpellLook`. What is read here is taken out of the sentence, so "dark green" is never a spell of darkness.
"""

from __future__ import annotations

import colorsys
import re
from typing import Any

from app.services.spells import SpellLook

# The colors light can have, by the words people use.
GLOWS = {
    "red": "#ff4a3d", "crimson": "#e0213a", "scarlet": "#ff3527", "orange": "#ff9a3d", "amber": "#ffb52e",
    "yellow": "#ffe066", "gold": "#ffd25a", "golden": "#ffd25a", "lime": "#b9ff4a", "green": "#5dff8a",
    "emerald": "#35e07f", "turquoise": "#91ffed", "teal": "#4fd8c8", "cyan": "#4de3ff", "blue": "#5aa8ff",
    "indigo": "#6a5bff", "purple": "#b56bff", "violet": "#b56bff", "magenta": "#ff4de1", "pink": "#ff7ad1",
    "white": "#f4f8ff", "silver": "#dfe8f2", "gray": "#a9b4bd", "grey": "#a9b4bd", "black": "#14181d",
}  # fmt: skip
# Which values do something for each kind. A ship has a color and a speed of its own, and neither
# darkness nor rock gives light.
HAS: dict[str, tuple[str, ...]] = {
    "ice": tuple(SpellLook.model_fields), "fire": tuple(SpellLook.model_fields),
    "lightning": ("color", "bright", "size", "light", "loud", "pitch"),
    "stone": ("color", "size", "speed", "trail", "loud", "pitch"),
    "ghost": ("bright", "light", "loud", "pitch"), "dark": ("loud", "pitch"),
    "mist": ("color", "bright", "loud", "pitch"), "thing": ("speed", "loud", "pitch"),
}
# And for one that fills a space: how large that is, `FieldShape` says.
HAS_A_SPACE = ("color", "bright", "light", "loud", "pitch")
# What a kind looks like anyway: "blue ice" asks for nothing.
_ITS_OWN = {"ice": ("blue", "white", "cyan"), "fire": ("orange", "amber"), "lightning": ("blue", "white"),
            "stone": ("gray", "grey")}

_SOMEBODY = r"(?:enem\w+|targets?|golems?|foes?|monsters?|opponents?|people|knights?|dragons?)"
_COLOR = re.compile(
    rf"(?P<hex>#[0-9a-f]{{6}})\b|(?<!pitch[\s-])\b"
    rf"(?:(?P<shade>dark|deep|light|pale|bright|neon|vivid)[\s-]+)?"
    rf"(?P<name>{'|'.join(GLOWS)})(?:ish)?(?:\s+colou?r(?:ed)?)?\b(?![\s-]+(?:hot|glass|{_SOMEBODY})\b)", re.I)
_COLOR_IS = re.compile(r"\b(?:in |the |its |a |with )*colou?rs?\b(?: (?:to|of|is|be|should be|into))*", re.I)
_PLAIN = re.compile(
    r"\b(?:back to (?:normal|(?:the|its) (?:usual|normal|original|old|first)(?: (?:look|colou?r|self|sound))?)"
    r"|(?:usual|normal|original|plain|standard|default|regular)(?: (?:look|colou?r|sounds?))?(?: again)?"
    r"|(?:reset|undo)(?: (?:its|the))? (?:look|colou?r))\b", re.I)
_NO_COLOR = re.compile(r"\b(?:rainbow|multi[\s-]?colou?r\w*|colou?rful|all (?:the )?colou?rs|two colou?rs)\b", re.I)

# How much of it: "a bit louder", "much brighter", "twice as large".
_MUCH = (r"(?P<much>a (?:tiny |little )?bit|a little|slightly|somewhat|much|far|way|a lot|lots|very|really|super"
         r"|extremely)?\s*")
_THINGS = (r"(?:(?:ice|fire|lightning)\s+)?(?:shards?|icicles?|spikes?|spears?|bolts?|balls?|fireballs?|crystals?"
           r"|splinters?|lances?|needles?|missiles?|projectiles?|arrows?|daggers?|blades?|shots?|pieces?|chunks?"
           r"|meteors?|flames?|strikes?)")
_SOUND = r"(?:sounds?|noises?|pitch\w*|tones?|voices?)"
_OFF = r"(?:no|without(?: (?:a|any|the|its))?|zero|remove (?:the|its)|turn off (?:the|its))\s+"
# Part, how many times as much, and what says so. The first that fits a stretch of words takes it.
_IS = r"(?:(?:is|are|be|much|a bit) )*"
_ON_THINGS = rf"(?=[\s-]+(?:[\w-]+\s+){{0,2}}?{_THINGS}\b)"
_TRAILS = r"(?:trails?|tails?|streaks?)"
_MOVES = r"(?:fly|flies|flying|move|moves|moving|travels?|go|goes|come|comes)(?: \w+)?"
_SAYS = [
    (part, times, re.compile(rf"\b{_MUCH}(?:{'|'.join(words)})\b", re.I)) for part, times, *words in (
        ("trail", 0, rf"{_OFF}{_TRAILS}", "trailless"),
        ("light", 0, rf"{_OFF}(?:light|glow)(?: (?:around it|on the ground))?"),
        ("loud", 0, r"silent(?:ly)?|mute[ds]?|soundless|inaudible", rf"{_OFF}(?:sounds?|noises?|audio)",
         r"makes? no (?:sounds?|noise)"),
        ("trail", 1.7, r"(?:longer|more|bigger|larger|brighter|stronger|long|big|bright|glowing|thick|thicker) "
                       rf"(?:light )?{_TRAILS}", rf"{_TRAILS} {_IS}(?:longer|bigger|larger|thicker)",
         rf"(?:leav\w+|with) (?:a )?{_TRAILS}(?: behind(?: (?:it|them))?)?"),
        ("trail", 1 / 1.7, rf"(?:shorter|less|fewer|smaller|thinner|short|small|thin) {_TRAILS}",
         rf"{_TRAILS} {_IS}(?:shorter|smaller|thinner)"),
        ("light", 1.7, r"(?:more|stronger|brighter) light (?:on|around)(?: the)? "
                       r"(?:ground|floor|world|it|them|surroundings)",
         r"(?:lights?|lighting) up (?:more|(?:the |its )?(?:ground|floor|world|surroundings|area|place|night))"
         r"(?: more)?", r"(?:throws?|casts?|gives?) (?:off )?more light"),
        ("light", 1 / 1.7, r"less light(?: (?:on|around)(?: the)? \w+)?",
         r"(?:throws?|casts?|gives?) (?:off )?less light"),
        ("loud", 1.6, r"louder|more (?:sound|noise|volume)|noisier|loud(?:ly)?|noisy|deafening|thunderous"),
        ("loud", 1 / 1.6, r"quieter|less (?:loud|noise|sound|noisy|volume)|quiet(?:ly)?|softer (?:sounds?|noises?)",
         "muffled"),
        ("pitch", 1 / 1.3, rf"(?:deeper|lower|heavier|darker|bassier|deep|low)[\s-]+{_SOUND}",
         rf"{_SOUND} {_IS}(?:deeper|lower|heavier|darker|deep|low)", "more bass|bassier|deeper"),
        ("pitch", 1.3, rf"(?:higher|brighter|lighter|sharper|high)[\s-]+{_SOUND}",
         rf"{_SOUND} {_IS}(?:higher|brighter|lighter|sharper|high)", "shriller|squeakier"),
        ("heavy", 1, rf"(?:heavy|heavier){_ON_THINGS}"),
        ("bright", 1.6, r"brighter|shinier|glows? more|more (?:glow\w*|bright\w*|shin\w+|intense|vivid|radiant)",
         r"blinding|dazzling|radiant|bright(?:ly)?(?: glowing)?"),
        ("bright", 1 / 1.6, r"dimmer|less (?:bright\w*|glow\w*|shiny|intense)|duller|fainter|glows? less|dim|faint"),
        ("size", 1.8, rf"(?:huge|giant|gigantic|enormous|massive|colossal){_ON_THINGS}"),
        ("size", 1.5, rf"(?:big|large|great big|oversized|thick|bigger|larger|thicker){_ON_THINGS}"),
        ("size", 1 / 2.2, rf"(?:tiny|minuscule|miniature){_ON_THINGS}"),
        ("size", 1 / 1.5, rf"(?:small|little|thin|smaller|thinner){_ON_THINGS}"),
        ("speed", 1.6, rf"{_MOVES} (?:faster|quicker|fast|quickly)",
         rf"(?:fast|swift|speedy|faster|quicker){_ON_THINGS}", r"swifter|speed(?:s|ier)? up"),
        ("speed", 1 / 1.6, rf"{_MOVES} (?:slower|more slowly|slowly|slow)", rf"(?:slow|slower){_ON_THINGS}"),
    )]
# These only say something about a spell that is there: "make it bigger", but not "a spell that does bigger damage".
_SAYS_THEN = [(part, times, re.compile(rf"\b{_MUCH}(?:{words})\b(?!\s+(?:damage|hits?|area|effect)\b)", re.I))
              for part, times, words in (
                  ("heavy", 1, "heavier|weightier|more weight|heavy"), ("size", 1.5, "bigger|larger|thicker"),
                  ("size", 1 / 1.5, "smaller|thinner"),
                  ("speed", 1 / 1.6, "slower|more slowly|slow (?:it|them) down"))]
# "Makes enemies slower" is about them.
_ABOUT_THEM = re.compile(rf"\b{_SOMEBODY}(?:\s+\w+){{0,2}}\s*$", re.I)
# After "make it": "make the shards huge". Without those words in front it may be anything that is huge.
_BARE_SIZE = [(times, re.compile(rf"^\s*(?:be\s+|look\s+)?{_MUCH}(?:{words})\s*(?:$|[,.!]|and\b)", re.I))
              for times, words in ((1.8, "huge|giant|gigantic|enormous|massive"), (1.5, "big|large"),
                                   (1 / 2.2, "tiny"), (1 / 1.5, "small"))]
_TIMES = re.compile(
    r"\b(?:(?P<half>half)|(?P<two>twice|double)|(?P<three>three times|triple|3 times|3x)"
    r"|(?P<n>\d(?:\.\d+)?) ?(?:times|x)) (?:as |the )?"
    r"(?P<what>bright(?:ness)?|glow|large|big|size|loud(?:ness)?|volume|trails?|light|speed)"
    r"(?: as (?:now|before|that|it (?:is|was)))?\b", re.I)
_TIMED = {"bright": "bright", "brightness": "bright", "glow": "bright", "large": "size", "big": "size", "size": "size",
          "loud": "loud", "loudness": "loud", "volume": "loud", "trail": "trail", "trails": "trail", "light": "light",
          "speed": "speed"}


def color_of(text: str) -> tuple[str | None, str]:
    """The color a sentence names, and the sentence without it."""
    found = _COLOR.search(text)
    return (_color(found), f"{text[:found.start()]} {text[found.end():]}") if found else (None, text)


def _color(found: re.Match[str]) -> str:
    if found["hex"]:
        return found["hex"].lower()
    color, shade = GLOWS[found["name"].casefold()], (found["shade"] or "").casefold()
    if shade not in ("dark", "deep", "light", "pale"):
        return color
    hue, light, full = colorsys.rgb_to_hls(*(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)))
    light = light * 0.55 if shade in ("dark", "deep") else light + (1 - light) * 0.5
    return "#" + "".join(f"{round(part * 255):02x}" for part in colorsys.hls_to_rgb(hue, light, full))


def _limit(part: str, value: float) -> float:
    least = most = None
    for rule in SpellLook.model_fields[part].metadata:
        least, most = getattr(rule, "ge", None) or least, getattr(rule, "le", None) or most
    return round(min(most or value, max(least or 0, value)), 2)


def read_look(
    text: str, element: str, old: dict[str, Any] | None = None, *, change: bool = False
) -> tuple[dict[str, Any] | None, str, list[str]]:
    """The look a sentence asks for, the sentence without those words, and what to say about it. The look is None
    when the sentence says nothing about one. With `change` the sentence is about a spell that is there already."""
    has, notes = HAS[element], []
    was = {**SpellLook().model_dump(), **(old or {})}
    said: dict[str, Any] = {}

    def take(found: re.Match[str], end: int | None = None) -> None:
        nonlocal text
        text = f"{text[:found.start()]} {text[found.end() if end is None else end:]}"

    def by(part: str, times: float) -> None:
        if part in has:
            # Something that has none of it yet can still get more.
            said[part] = _limit(part, (said.get(part, was[part]) or (0.6 if times > 1 else 0)) * times)

    if change and "color" in has and (found := _PLAIN.search(text)):
        only = "color" if re.search("colou?r", found[0], re.I) else None
        said = {"color": None} if only else SpellLook().model_dump()
        take(found)
    if "color" in has and (found := _NO_COLOR.search(text)):
        notes.append("A spell shines in one color at a time, so I left the others out. Name one, like green.")
        take(found)
    if "color" in has:
        for found in reversed(list(_COLOR.finditer(text))):
            name = (found["name"] or "").casefold()
            if name == "black" and element != "stone":
                notes.append("Light can't be black, so I left that out.")
            elif not change and not found["shade"] and name in _ITS_OWN[element]:
                pass
            else:
                said["color"] = _color(found)
            take(found)
        if ("color" in said or notes) and (found := _COLOR_IS.search(text)):
            take(found)
    for found in reversed(list(_TIMES.finditer(text))):
        part = _TIMED[found["what"].casefold()]
        if part in has:
            by(part, 0.5 if found["half"] else 2 if found["two"] else 3 if found["three"] else float(found["n"]))
            take(found)
    if change and "size" in has:
        for times, pattern in _BARE_SIZE:
            if found := pattern.search(text):
                by("size", times)
                take(found)
                break
    for part, times, pattern in [*_SAYS, *(_SAYS_THEN if change else [])]:
        if part not in has and part != "heavy" or part == "heavy" and "size" not in has:
            continue
        found = pattern.search(text)
        if not found or part in ("size", "speed", "heavy") and _ABOUT_THEM.search(text[:found.start()]):
            continue
        much = (found["much"] or "").casefold()
        if part == "heavy":
            for each, share in (("size", 1.25), ("speed", 1 / 1.3), ("loud", 1.25), ("pitch", 1 / 1.25)):
                by(each, share)
        elif not times:
            said[part] = 0.0
        else:
            little = much.startswith("a ") and much != "a lot" or much in ("slightly", "somewhat")
            by(part, times ** (0.45 if little else 1.5 if much else 1))
        take(found)
    if not said:
        return None, text, notes
    look = {part: value for part, value in {**was, **said}.items() if part in SpellLook.model_fields}
    return look, text, notes


# "The brightness of it to 150%", "its size by half": one value by its name.
ASPECT = (r"(?:brightness|glow|size|speed|volume|loudness|sounds?|pitch|trails?|light)")
_ASPECTS = {"brightness": "bright", "glow": "bright", "size": "size", "speed": "speed", "volume": "loud",
            "loudness": "loud", "sound": "loud", "sounds": "loud", "pitch": "pitch", "trail": "trail",
            "trails": "trail", "light": "light"}
_MORE = re.compile(r"\b(?:increase|raise|boost|double|up|higher|more|bigger|greater)\b", re.I)
_LESS = re.compile(r"\b(?:decrease|lower|reduce|halve|down|less|smaller|lessen)\b", re.I)
_TO = re.compile(r"\b(?P<by>to|by|at|=)\s*(?P<n>\d{1,3}(?:\.\d+)?)\s*(?P<of>%|percent|x|times)?", re.I)


def read_aspect(
    verb: str, aspect: str, how: str, element: str, old: dict[str, Any] | None
) -> tuple[dict[str, Any], str] | None:
    """The look after "set the brightness of it to 2" or "increase its size", and what is left of the sentence.
    None when that says nothing about how much."""
    part = _ASPECTS[aspect.casefold()]
    # A higher sound isn't a louder one.
    of_height = aspect.casefold().startswith("sound") and re.search(r"\b(?:higher|lower)\b", how, re.I)
    if part not in HAS[element] or of_height:
        return None
    was = {**SpellLook().model_dump(), **(old or {})}
    up, down = _MORE.search(verb) or _MORE.search(how), _LESS.search(verb) or _LESS.search(how)
    if found := _TO.search(how):
        value = float(found["n"])
        if (found["of"] or "").casefold() in ("%", "percent"):
            value /= 100
        if found["by"].casefold() == "by":
            if (found["of"] or "").casefold() in ("%", "percent"):
                value = was[part] * (max(0.0, 1 - value) if down else 1 + value)
            else:
                value = was[part] * (1 / max(0.1, value) if down else value)
        return {**was, part: _limit(part, value)}, f"{how[:found.start()]} {how[found.end():]}"
    if not up and not down:
        return None
    times = 2.0 if re.search(r"\b(?:double|halve|half|twice)\b", f"{verb} {how}", re.I) else 1.5
    if part == "pitch":
        times = 1.25
    base = was[part] or (0.6 if up else 0)
    left = (_LESS if down else _MORE).sub(" ", how, count=1)
    return {**was, part: _limit(part, base * times if up else base / times)}, left


def _named(color: str) -> str:
    return next((name for name, glow in GLOWS.items() if glow == color), f"in {color}")


def look_told(look: dict[str, Any] | None) -> str:
    """How a spell looks next to one that is as it comes, in plain words."""
    if not look:
        return ""
    words = [_named(look["color"])] if look["color"] else []
    for part, more, less, none in (
        ("bright", "brighter", "dimmer", ""), ("size", "larger", "smaller", ""),
        ("speed", "faster in the air", "slower in the air", ""), ("loud", "louder", "quieter", "silent"),
        ("pitch", "higher in its sound", "deeper in its sound", ""),
    ):
        if look[part] != 1:
            words.append(none if none and not look[part] else more if look[part] > 1 else less)
    for part, more, less, none in (("trail", "with a longer trail", "with a shorter trail", "without a trail"),
                                   ("light", "with more light around it", "with less light around it",
                                    "without light around it")):
        if look[part] != 1:
            words.append(none if not look[part] else more if look[part] > 1 else less)
    if not words:
        return ""
    said = words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]
    return f"Next to a usual one it's {said}. Change that in Spells, the wand on the left."
