"""Reads how somebody should look from ordinary words: "an old fisherman with a grey beard and a yellow raincoat".

Every word is either understood, or named as something the studio can't make yet, or handed back as not
understood. Nothing is left out quietly. The local AI may put a wish in other words first, but what the words come
to is always worked out here, so the same words give the same person.
"""

from __future__ import annotations

import colorsys
import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.engines import people
from app.engines.figure import Figure, Marks

# --- Colours -------------------------------------------------------------------------------------------

COLORS = {
    "amber": "#c98a2b", "aqua": "#4fb3b8", "beige": "#d8c9a7", "black": "#24262b", "blue": "#3978bd",
    "bronze": "#8c6239", "brown": "#7a5236", "burgundy": "#6b2233", "charcoal": "#3a3d42", "copper": "#a35a32",
    "coral": "#e07a5f", "cream": "#ece4d4", "crimson": "#a3162a", "cyan": "#3fb6c9", "emerald": "#1f7a55",
    "gold": "#c9992e", "golden": "#c9992e", "gray": "#858b91", "green": "#4d7a4f", "grey": "#858b91",
    "indigo": "#3b3f7d", "ivory": "#efe8d6", "khaki": "#a3946b", "lavender": "#a99ac9", "lilac": "#b79fcf",
    "lime": "#93b83a", "magenta": "#b5357f", "maroon": "#6e2430", "mint": "#9fd0b5", "mustard": "#c9992e",
    "navy": "#26324f", "ochre": "#b57f2e", "olive": "#6b6b3a", "orange": "#d9742e", "peach": "#eab38f",
    "pink": "#d985a6", "plum": "#5e3552", "purple": "#6f4d8c", "red": "#ba3f3f", "rose": "#c96f7f",
    "rust": "#a04e2a", "salmon": "#e0917a", "scarlet": "#c22b2b", "silver": "#b9bec3", "sky": "#7fb2d9",
    "tan": "#c2a172", "teal": "#328d8e", "turquoise": "#3aa6a6", "violet": "#7a55a8", "white": "#f2f0e8",
    "yellow": "#dcb63f",
}  # fmt: skip
HAIR = {
    "auburn": "#6e2f1c", "black": "#17120f", "blond": "#d6b06c", "blonde": "#d6b06c", "brown": "#4d3020",
    "brunette": "#3a2418", "chestnut": "#5a3018", "dark": "#2b1b14", "fair": "#d6b06c", "ginger": "#a8512c",
    "golden": "#cf9f4e", "gray": "#a9a39b", "grey": "#a9a39b", "honey": "#b98a4e", "light": "#b98a4e",
    "platinum": "#e6d9bd", "red": "#a8512c", "sandy": "#b98a4e", "silver": "#c4c2be", "white": "#f2f0e8",
}  # fmt: skip
EYES = {
    "amber": "#8a5a30", "black": "#20140e", "blue": "#4f7fa8", "brown": "#5a3b22", "dark": "#3a2416",
    "gray": "#8a949a", "green": "#5f8a58", "grey": "#8a949a", "hazel": "#8a5a30",
}  # fmt: skip
SKIN = {
    "black": "#543222", "bronze": "#b27a50", "brown": "#8d5a3c", "dark": "#6e432c", "ebony": "#432819",
    "fair": "#f0c8a8", "golden": "#d9a37a", "ivory": "#f3d3b8", "light": "#efc4a2", "olive": "#cf9b70",
    "pale": "#f4d6c0", "tan": "#c98d68", "tanned": "#c98d68", "white": "#f0c8a8",
}  # fmt: skip
SHADES = ("light", "pale", "dark", "deep", "bright", "faded")
_COLOR = "|".join(sorted(COLORS, key=len, reverse=True))


def shaded(color: str, shade: str | None) -> str:
    """A colour made lighter, darker, brighter or duller."""
    if not shade:
        return color
    red, green, blue = (int(color[at : at + 2], 16) / 255 for at in (1, 3, 5))
    hue, light, full = colorsys.rgb_to_hls(red, green, blue)
    light, full = {
        "light": (light + (1 - light) * 0.4, full), "pale": (light + (1 - light) * 0.55, full * 0.7),
        "dark": (light * 0.55, full), "deep": (light * 0.7, min(1, full * 1.2)),
        "bright": (light, min(1, full * 1.5)), "faded": (light + (1 - light) * 0.15, full * 0.5),
    }[shade]  # fmt: skip
    return "#" + "".join(f"{round(value * 255):02x}" for value in colorsys.hls_to_rgb(hue, light, full))


# --- What was understood ---------------------------------------------------------------------------------


@dataclass
class Looks:
    """What some words say about somebody. A dict holds only what the words name."""

    change: dict[str, Any] = field(default_factory=dict)
    figure: dict[str, Any] = field(default_factory=dict)
    shape: dict[str, float] = field(default_factory=dict)
    # Steps from how somebody looks now: "a bigger nose", "a little older".
    nudge: dict[str, float] = field(default_factory=dict)
    marks: dict[str, Any] = field(default_factory=dict)
    # What gets darker or lighter than it is: a colour of the look, and by how much.
    tones: dict[str, float] = field(default_factory=dict)
    # Clothes that are worn already, and the colour they get.
    dyes: dict[str, str] = field(default_factory=dict)
    # "short", "tall" and the like, or metres.
    tall: str | float | None = None
    said: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    # The words that nobody understood.
    left: str = ""

    def __bool__(self) -> bool:
        return bool(
            self.change or self.figure or self.shape or self.nudge or self.marks or self.tones or self.dyes or self.tall
        )


_FILLER = (
    r"a|an|the|and|with|in|of|on|has|have|having|had|is|are|was|who|whose|that|which|his|her|their|its|he|she|they|him"
    r"|them|some|very|quite|rather|really|so|too|bit|little|slightly|much|pair|kind|sort|looks?|looking|like|be|being"
    r"|wearing|wears?|wore|dressed|dress|carrying|carries|holding|holds|both|also|but|as|to|from|for|by|at|over|under"
    r"|person|man|woman|somebody|someone|character|make|give|please|should|old-looking|build|built|body|face|figure"
    r"|years?|age|aged|colou?red|colou?rs?|tone|complexion|all|nice|beautiful|handsome|pretty|good|hair|eyes|clothes"
    r"|haircut|hairstyle|hairdo|hair-?cut|glowing|shining|shiny|friendly|elegant|stylish|cool|cute|attractive|gorgeous|friendly-looking|ordinary|game|hero|lots|more|less"
    r"|outfit|made|out|up|around|about|or|it|one|new|normal|average|medium|plain|simple|regular|typical|his|own"
)
_AMOUNT = {
    "a bit": 0.5, "a little": 0.5, "slightly": 0.5, "a little bit": 0.5, "somewhat": 0.6, "much": 1.8, "a lot": 1.8,
    "way": 2.0, "far": 1.8, "very": 1.35, "extremely": 1.6, "really": 1.35, "super": 1.6, "huge": 1.6,
}  # fmt: skip
# Words that say how much of something there is, either way.
_MORE = {
    "big": 0.6, "large": 0.6, "huge": 1.0, "enormous": 1.0, "massive": 1.0, "giant": 1.0, "prominent": 0.6,
    "wide": 0.6, "broad": 0.6, "long": 0.7, "thick": 0.7, "full": 0.65, "fuller": 0.65, "plump": 0.75, "strong": 0.7,
    "heavy": 0.7, "high": 0.7, "round": 0.6,
    "small": -0.6, "little": -0.5, "tiny": -0.95, "narrow": -0.6, "thin": -0.7, "slim": -0.6, "slender": -0.6,
    "short": -0.7, "weak": -0.7, "soft": -0.5, "low": -0.6, "flat": -0.6, "hollow": -0.8, "sunken": -0.8,
    "delicate": -0.5, "petite": -0.6,
}  # fmt: skip
_STEP = {
    "bigger": 0.4, "larger": 0.4, "wider": 0.4, "broader": 0.4, "longer": 0.4, "thicker": 0.4, "fuller": 0.4,
    "stronger": 0.4, "higher": 0.4, "rounder": 0.4, "squarer": 0.4, "heavier": 0.4,
    "smaller": -0.4, "narrower": -0.4, "thinner": -0.4, "shorter": -0.4, "slimmer": -0.4, "weaker": -0.4,
    "softer": -0.4, "lower": -0.4, "flatter": -0.4,
}  # fmt: skip
_MATERIALS = {
    "leather": ("boots", "shoes", "hat"), "wool": ("jumper", "beanie", "scarf"), "woollen": ("jumper", "beanie", "scarf"),
    "woolen": ("jumper", "beanie", "scarf"), "woolly": ("jumper", "beanie", "scarf"), "knitted": ("jumper", "beanie", "scarf"),
    "knit": ("jumper", "beanie", "scarf"), "denim": ("trousers", "shorts", "dungarees"),
    "cotton": ("shirt", "T-shirt", "dress", "robe", "trousers"), "linen": ("shirt", "T-shirt", "dress", "robe", "trousers"),
    "straw": ("straw hat",), "felt": ("felt hat",), "silk": (), "velvet": (), "fur": (), "furry": (), "satin": (),
}  # fmt: skip
_PATTERNS = {
    "striped": ("shirt", "blouse"), "checked": (), "checkered": (), "plaid": (), "tartan": (), "flannel": (), "polka-dot": (),
    "flowery": ("dress",), "floral": ("dress",), "patterned": ("dress",), "camouflage": (), "torn": (), "ripped": (),
    "ragged": (), "worn": (), "dirty": (), "muddy": (), "hooded": (),
}  # fmt: skip
_QUIET = {"old", "simple", "plain", "nice", "elegant", "fancy", "loose", "tight", "baggy", "warm", "open", "long-sleeved", "fine",
          "matching", "new", "clean", "neat", "smart", "traditional", "classic", "modern", "casual", "formal", "beautiful",
          "natural", "lovely", "pretty", "own", "work", "winter", "summer", "heavy", "thick", "light", "big", "small",
          "large", "sturdy", "comfortable", "colorful", "colourful"}  # fmt: skip

_WORDS = sorted(
    {*COLORS, *HAIR, *EYES, *SKIN, *SHADES, *_MORE, *_STEP, *_MATERIALS, *_PATTERNS, *_QUIET}, key=len, reverse=True
)
_DESCRIBING = rf"(?:(?:{'|'.join(map(re.escape, _WORDS))})(?:\s+and\s+|\s*,\s*|\s+))"


class _Reader:
    """Takes phrases out of a text, one kind after another. What is left at the end was not understood."""

    def __init__(self, words: str):
        text = " ".join(words.replace("’", "'").casefold().split())
        self.text = re.sub(r"(\d)\s*'\s*(\d+)\s*(?:\"|''|in\b)?", r"\1 feet \2", text)
        self.looks = Looks()

    def take(self, pattern: str) -> re.Match[str] | None:
        match = re.search(rf"(?<![\w-])(?:{pattern})(?![\w-])", self.text)
        if match:
            self.text = f"{self.text[: match.start()]} | {self.text[match.end() :]}"
        return match

    def every(self, pattern: str):
        while match := self.take(pattern):
            yield match

    def item(self, noun: str):
        """Each time a thing is named, with the words that describe it and stand right before it."""
        for match in self.every(rf"(?P<how>(?:{_DESCRIBING})*)(?P<noun>{noun})"):
            how = [word for word in re.split(r"\s+and\s+|\s*,\s*|\s+", match["how"]) if word]
            yield match["noun"], how

    def say(self, *words: str):
        self.looks.said += [word for word in words if word not in self.looks.said]

    def miss(self, *words: str):
        self.looks.missing += [word for word in words if word not in self.looks.missing]


def _named_color(how: list[str], table: dict[str, str]) -> tuple[str | None, str]:
    """The first colour among some words, and how it was said."""
    for at, word in enumerate(how):
        if word in table and not (word in SHADES and at + 1 < len(how) and how[at + 1] in {*table, *COLORS}):
            shade = how[at - 1] if at and how[at - 1] in SHADES else None
            return shaded(table[word], shade), f"{shade} {word}" if shade else word
        if word in COLORS and table is not COLORS:
            shade = how[at - 1] if at and how[at - 1] in SHADES else None
            return shaded(
                COLORS[word], shade or ("bright" if table is HAIR else None)
            ), f"{shade} {word}" if shade else word
    return None, ""


def _amount(how: list[str], reader: _Reader, *features: str, ways: dict[str, float] | None = None) -> str | None:
    """Turns "big" or "smaller" into amounts for parts of a body. `ways` says which parts go the other way."""
    ways = ways or {}
    for word in how:
        if word in _STEP:
            for feature in features:
                reader.looks.nudge[feature] = _STEP[word] * ways.get(feature, 1)
            return word
        if word in _MORE:
            for feature in features:
                reader.looks.shape[feature] = max(-1.0, min(1.0, _MORE[word] * ways.get(feature, 1)))
            return word
    return None


# --- The body --------------------------------------------------------------------------------------------

_DECADES = {
    "twenties": 25,
    "thirties": 35,
    "forties": 45,
    "fifties": 55,
    "sixties": 65,
    "seventies": 75,
    "eighties": 85,
    "nineties": 93,
}
_NUMBERS = {word: number for number, word in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen "
    "eighteen nineteen twenty".split())} | {"thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}  # fmt: skip
_BUILDS: tuple[tuple[str, dict[str, float], dict[str, float]], ...] = (
    (r"body ?-?builder|(?:very |extremely |super )(?:muscular|strong)|hulking|ripped", {"muscle": 1.0, "weight": 0.1}, {"shoulders": 0.8, "taper": 0.7, "arms": 0.9, "neckWidth": 0.5}),
    (r"muscular|muscly|brawny|strapping|well-built|beefy|powerful(?:ly built)?", {"muscle": 0.85, "weight": 0.15}, {"shoulders": 0.5, "taper": 0.4, "arms": 0.6, "neckWidth": 0.3}),
    (r"burly|stocky|thickset|sturdy|hefty", {"muscle": 0.6, "weight": 0.5}, {"shoulders": 0.4, "neckWidth": 0.5, "belly": 0.15}),
    (r"athletic|fit|toned|sporty|strong", {"muscle": 0.6, "weight": -0.15}, {"taper": 0.3}),
    (r"obese|very fat|(?:very |extremely )(?:heavy|overweight)|enormously fat", {"weight": 1.0, "muscle": 0.1}, {"belly": 0.6, "fullness": 0.8, "doubleChin": 0.7}),
    (r"fat|overweight|heavy(?:set|-set)?|portly|corpulent|big-bellied", {"weight": 0.8, "muscle": 0.1}, {"belly": 0.35, "fullness": 0.6, "doubleChin": 0.4}),
    (r"chubby|plump|stout|tubby|rotund|round(?:ish)?|curvy|full-figured|pudgy", {"weight": 0.55}, {"belly": 0.2, "fullness": 0.45}),
    (r"skeletal|emaciated|scrawny|(?:very |extremely )(?:thin|skinny)|bony|gaunt", {"weight": -1.0, "muscle": 0.0}, {"cheeks": -0.7, "fullness": -0.6}),
    (r"skinny|thin|lanky|lean|wiry|slight", {"weight": -0.75}, {"fullness": -0.35}),
    (r"slim|slender|petite|willowy|graceful", {"weight": -0.5}, {}),
)  # fmt: skip
_BODY_STEPS = {
    r"(?:fatter|heavier|chubbier|plumper|bigger)": ("weight", 0.35), r"(?:thinner|slimmer|skinnier|leaner|lighter)": ("weight", -0.35),
    r"(?:stronger|more muscular|more muscle)": ("muscle", 0.3), r"(?:less muscular|weaker|less muscle)": ("muscle", -0.3),
    r"older": ("years", 14.0), r"younger": ("years", -14.0), r"taller": ("height", 0.1), r"(?:shorter|smaller)": ("height", -0.1),
}  # fmt: skip
_ORIGINS: tuple[tuple[str, str, str, str | None, str | None], ...] = (
    (r"african(?:-american)?|nigerian|kenyan|ghanaian|ethiopian|senegalese|jamaican|haitian|black(?= (?:man|woman|person|boy|girl|guy|lady|kid|child|teen))", "african", "#6e432c", "#17120f", "#3a2416"),
    (r"(?:east )?asian|chinese|japanese|korean|vietnamese|thai|mongolian", "asian", "#e6b68f", "#17120f", "#3a2416"),
    (r"indian|pakistani|bangladeshi|sri lankan|south asian", "european", "#a86d48", "#17120f", "#3a2416"),
    (r"arab(?:ic|ian)?|egyptian|moroccan|persian|iranian|turkish|middle eastern", "european", "#c98d68", "#1d1512", "#3a2416"),
    (r"latin[oax]?|latin american|hispanic|mexican|cuban|colombian|peruvian|brazilian|dominican|puerto rican", "european", "#c98d68", "#1d1512", "#4a2f1c"),
    (r"scandinavian|nordic|swedish|norwegian|danish|finnish|icelandic", "european", "#f3d3b8", "#d6b06c", "#4f7fa8"),
    (r"european|caucasian|english|british|german|french|polish|russian|dutch|white(?= (?:man|woman|person|boy|girl|guy|lady|kid|child|teen))", "european", "#f0c8a8", None, None),
    (r"irish|scottish", "european", "#f4d6c0", "#a8512c", "#5f8a58"),
    (r"italian|spanish|greek|portuguese|mediterranean", "european", "#d9a37a", "#2b1b14", "#5a3b22"),
)  # fmt: skip


def _ages(reader: _Reader) -> None:
    looks, years = reader.looks, None
    number = rf"(\d{{1,3}}|{'|'.join(_NUMBERS)})(?:[- ](one|two|three|four|five|six|seven|eight|nine))?"
    if match := reader.take(
        rf"{number}[- ]?(?:years?|yrs?)?[- ]?(?:old|of age)|aged? (?:of )?{number}|{number}[- ](?:years?|yrs?)"
    ):
        words = [group for group in match.groups() if group]
        years = sum(int(word) if word.isdigit() else _NUMBERS[word] for word in words)
    elif match := reader.take(rf"in (?:his|her|their|the) (?:(early|mid|late)[- ])?({'|'.join(_DECADES)}|\d0'?s)"):
        base = _DECADES.get(match[2]) or int(re.sub(r"\D", "", match[2])) + 5
        years = base + {"early": -3, "late": 3}.get(match[1] or "", 0)
    elif match := reader.take(r"(?:about|around|nearly|almost|roughly) ([1-9]\d)(?=\s*(?:$|[,|]|and\b|with\b|who\b))"):
        years = int(match[1])
    elif reader.take(r"(?:very|extremely|really) (?:old|elderly|aged)|ancient"):
        years = 88
    elif reader.take(r"middle[- ]aged|mature"):
        years = 48
    elif reader.take(
        r"(?:old|elderly|aged|senior|ageing|aging)(?! (?:hat|coat|boots|shoes|jacket|shirt|trousers|clothes))"
    ):
        years = 72
    elif reader.take(r"teen(?:age(?:d|r)?)?s?|adolescent"):
        years = 16
    elif reader.take(r"(?:very )?young(?! (?:boy|girl|child|kid))"):
        years = 22
    elif reader.take(r"(?:little|small|young) (?=boy|girl|child|kid)"):
        years = 6
    if reader.take(r"bab(?:y|ies)|toddler|infant|newborn"):
        years = 4
        reader.miss("babies and toddlers: four is the youngest")
    if years is not None:
        if years < 4 or years > 100:
            reader.miss("anybody younger than 4 or older than 100")
        looks.figure["years"] = max(4, min(100, years))
        reader.say(f"{looks.figure['years']} years old" if match else "")


def _heights(reader: _Reader) -> None:
    looks, tail = reader.looks, r"(?:\s*(?:tall|high|in height))?"
    if match := reader.take(rf"(\d(?:[.,]\d+)?)\s*(?:m|metres?|meters?){tail}"):
        looks.tall = float(match[1].replace(",", "."))
    elif match := reader.take(rf"(\d{{2,3}})\s*(?:cm|centimetres?|centimeters?){tail}"):
        looks.tall = int(match[1]) / 100
    elif match := reader.take(
        rf"(\d)[ -]*(?:feet|foot|ft)(?:[ -]*(?:and )?(\d{{1,2}})(?:[ -]*(?:inch(?:es)?|in))?)?{tail}"
    ):
        looks.tall = round(int(match[1]) * 0.3048 + int(match[2] or 0) * 0.0254, 2)
    elif reader.take(r"(?:very|extremely|really|super) tall|towering"):
        looks.tall = "very tall"
    elif reader.take(r"tall"):
        looks.tall = "tall"
    elif reader.take(r"(?:very|extremely|really|super) short|tiny(?! (?:nose|ears?|eyes|mouth|hands|chin))"):
        looks.tall = "very short"
    elif reader.take(
        r"short(?=,| and| (?:man|woman|person|guy|lady|boy|girl|fat|thin|chubby|stocky|old|young|plump|stout|\|)|$)"
    ):
        looks.tall = "short"
    if looks.tall is not None:
        if isinstance(looks.tall, float) and not 0.5 <= looks.tall <= 3:
            reader.miss("anybody under 0.5 or over 3 metres tall")
            looks.tall = max(0.5, min(3.0, looks.tall))
        reader.say(f"{looks.tall:g} m tall" if isinstance(looks.tall, float) else looks.tall)


def _bodies(reader: _Reader) -> None:
    looks = reader.looks
    amounts = "|".join(sorted(map(re.escape, _AMOUNT), key=len, reverse=True))
    for pattern, (what, step) in _BODY_STEPS.items():
        if match := reader.take(
            rf"(?:(?P<much>{amounts})\s+)?(?P<word>{pattern})(?!\s+(?:nose|ears?|eyes?|mouth|lips?|chin|jaw|hands?|arms?|legs?|beard|hair|cheeks?|eyebrows?|neck|shoulders|hips|belly|forehead|face|head|\w*brows?))"
        ):
            looks.nudge[what] = step * _AMOUNT.get(match["much"] or "", 1)
            reader.say(match["word"])
    for pattern, figure, shape in _BUILDS:
        if match := reader.take(
            rf"(?:{pattern})(?!\s+(?:nose|ears?|eyes?|mouth|lips?|chin|jaw|hands?|arms?|legs?|beard|hair|cheeks?|eyebrows?|neck|shoulders|hips|belly|face|moustache|mustache|brows?|coat|jacket|jumper|sweater|frame|glasses|boots))"
        ):
            looks.figure |= figure
            looks.shape |= shape
            reader.say(match[0].strip())
            break
    if reader.take(r"(?:big|large|huge|massive|enormous)(?=\s*(?:$|[,|]|and\b))"):
        looks.figure |= {"weight": looks.figure.get("weight", 0.2), "muscle": looks.figure.get("muscle", 0.4)}
        looks.tall = looks.tall or "tall"
        reader.say("big")
    if match := reader.take(
        r"(?:(?:big|round|large|pot|beer|fat|huge)[- ]?)(?:belly|stomach|tummy|gut)|pot-?bellied|paunch"
    ):
        looks.shape["belly"] = 0.75
        reader.say(match[0])
    for noun, how in reader.item(r"shoulders|hips|arms|hands|legs|neck"):
        parts = {
            "shoulders": ("shoulders",),
            "hips": ("hips",),
            "arms": ("arms",),
            "hands": ("hands",),
            "legs": ("legLength",),
            "neck": ("neckLength",) if {"long", "short", "longer", "shorter"} & set(how) else ("neckWidth",),
        }[noun]
        if word := _amount(how, reader, *parts):
            reader.say(f"{word} {noun}")
    if reader.take(r"broad-shouldered"):
        looks.shape["shoulders"] = 0.6
        reader.say("broad shoulders")


def _origins(reader: _Reader) -> None:
    looks = reader.looks
    for pattern, roots, skin, hair, eyes in _ORIGINS:
        if match := reader.take(pattern):
            looks.figure["roots"] = roots
            looks.change["skin"] = skin
            if hair:
                looks.change["hair"] = hair
            if eyes:
                looks.change["eyes"] = eyes
            reader.say(match[0])
            return


# --- The head --------------------------------------------------------------------------------------------

_CUTS: tuple[tuple[str, str, str | None, str | None], ...] = (
    # Words, the hairstyle, and the very cut on a man and on a woman.
    (r"bald(?:-headed)?(?: head)?|shaved head|no hair|hairless", "bald", None, None),
    (r"(?:hair )?(?:in |with )?(?:a |two )?(?:pigtails|(?:two|double|twin) (?:braids|plaits)|braids|plaits)", "ponytail", "double-braid", "double-braid"),
    (r"(?:in |with )?(?:a )?french (?:braid|plait)", "ponytail", "french-braid", "french-braid"),
    (r"(?:in |with )?(?:a )?(?:braided|plaited) (?:bun|updo)|top ?knot|updo", "bun", "braided-bun", "braided-bun"),
    (r"(?:in |with )?(?:a )?(?:braid|plait)|(?:braided|plaited) hair", "ponytail", "braid", "braid"),
    (r"(?:in |with )?(?:a )?pony ?tail|(?:hair )?(?:tied|pulled) back", "ponytail", "ponytail", "ponytail"),
    (r"(?:in |with )?(?:a |her hair in a |man )?bun|chignon", "bun", "bun", "bun"),
    (r"pixie(?: cut)?", "short", "pixie", "pixie"),
    (r"(?:buzz|crew)[- ]?cut|(?:closely |close-)cropped(?: hair)?|shaved hair|military (?:cut|haircut)", "short", "buzz", "pixie"),
    (r"bob(?: cut)?(?: with (?:a )?(?:fringe|bangs))|(?:fringe|bangs)", "short", "buzz", "blunt-fringe"),
    (r"bob(?: cut)?|bobbed hair", "short", "bob", "bob"),
    (r"(?:slicked|combed|swept)[- ]back(?: hair)?|slick hair", "short", "side", "ponytail"),
    (r"quiff|pompadour", "tousled", "cropped", "pixie"),
    (r"afro", "curly", "afro", "afro"),
)  # fmt: skip
_NO_CUTS = r"dread(?:lock)?s|corn ?rows|mohawk|mohican|mullet|undercut|receding hairline|receding hair|balding|half-bald|tonsure|bowl cut|spiky hair|spikes|widow's peak|perm|sideburns|mutton chops"
_SAYS_HAIR = r"(?:hair|curls|locks|mane)"


def _hairs(reader: _Reader) -> None:
    looks = reader.looks
    for match in reader.every(_NO_CUTS):
        reader.miss(match[0])
    for match in reader.every(
        rf"(?P<how>(?:{_DESCRIBING})*)(?P<style>{'|'.join(f'(?:{pattern})' for pattern, *_ in _CUTS)})"
    ):
        how = [word for word in re.split(r"\W+", match["how"]) if word and word != "and"]
        for pattern, style, man, woman in _CUTS:
            if re.fullmatch(pattern, match["style"]):
                looks.change["hairstyle"] = style
                looks.figure["cut"] = (man, woman) if man else None
                color, words = _named_color(how, HAIR)
                if color:
                    looks.change["hair"] = color
                reader.say(f"{words} {match['style']}".strip())
                break
    curls = rf"(?:(?:{'|'.join(_WORDS)}|curly|wavy|straight|frizzy|messy|tousled|wild|unkempt|shoulder-length|medium-length|chin-length|loose|flowing|shiny|greasy|dyed|salt and pepper|strawberry)(?:\s+and\s+|\s*,\s*|\s+))"
    for match in reader.every(rf"(?P<how>{curls}*){_SAYS_HAIR}"):
        words = match["how"].replace("salt and pepper", "saltpepper").replace("strawberry blond", "honey")
        how = [word for word in re.split(r"[\s,]+", words) if word and word != "and"]
        color, name = _named_color(how, HAIR | {"saltpepper": "#7d7872"})
        if color:
            looks.change["hair"] = color
        given, kind = set(how), ""
        if {"curly", "frizzy"} & given:
            looks.change["hairstyle"], looks.figure["cut"], kind = "curly", ("afro", "afro"), "curly"
        elif {"long", "longer", "flowing", "loose"} & given:
            looks.change["hairstyle"], looks.figure["cut"], kind = "long", ("swept", "swept"), "long"
        elif {"shoulder-length", "medium-length", "chin-length", "medium", "wavy"} & given:
            looks.change["hairstyle"], looks.figure["cut"] = (
                "long",
                ("swept", "wavy-bob" if "wavy" in given else "curled"),
            )
            kind = "wavy" if "wavy" in given else "chin-length"
        elif {"short", "shorter"} & given:
            looks.change["hairstyle"], looks.figure["cut"], kind = "short", ("short", "pixie"), "short"
        elif {"messy", "tousled", "wild", "unkempt"} & given:
            looks.change["hairstyle"], looks.figure["cut"], kind = "tousled", ("dreads", "wavy-bob"), "messy"
        if color or kind:
            reader.say(
                " ".join(word for word in (kind, name.replace("saltpepper", "salt and pepper")) if word) + " hair"
            )
    if match := reader.take(
        r"(?:strawberry |platinum )?(blonde?|redhead(?:ed)?|brunette|red-haired|fair-haired|dark-haired|grey-haired|gray-haired|white-haired|black-haired|brown-haired|ginger|long-haired|short-haired|curly-haired)"
    ):
        word = re.sub(r"-haired|head(?:ed)?$", "", match[1])
        if word in ("long", "short", "curly"):
            looks.change["hairstyle"] = word
            looks.figure["cut"] = {"long": ("swept", "swept"), "short": ("short", "pixie"), "curly": ("afro", "afro")}[
                word
            ]
        else:
            looks.change["hair"] = HAIR[word]
        reader.say(f"{word} hair")


_BEARD_LENGTHS = {
    "short": 0.0,
    "shorter": 0.0,
    "long": 0.7,
    "longer": 0.7,
    "big": 0.35,
    "bigger": 0.4,
    "huge": 0.9,
    "thick": 0.2,
}


def _beards(reader: _Reader) -> None:
    looks = reader.looks
    if reader.take(
        r"clean[- ]shaven|no beard|without a beard|beardless|(?:remove|shave off|lose) (?:his|the) (?:beard|mou?stache)"
    ):
        looks.change["beard"] = "none"
        looks.marks["stubble"] = 0.0
        reader.say("no beard")
        return
    if reader.take(r"(?:light |heavy |dark |grey |gray )?stubble|unshaven|five o'clock shadow|stubbly(?: beard)?"):
        looks.change["beard"], looks.marks["stubble"] = "none", 0.9
        reader.say("stubble")
    for match in reader.every(
        rf"(?:a )?(?:{_DESCRIBING})*(?:goatee|handlebar mou?stache|braided beard|plaited beard|forked beard|soul patch)"
    ):
        words = match[0].removeprefix("a ").split()
        color, _ = _named_color(words, HAIR)
        if color:
            looks.figure["beardColor"] = color
        reader.miss(_article(" ".join(words[-2:]) if len(words) > 1 and words[-1] != "goatee" else words[-1]))
        looks.change["beard"] = "moustache" if "stache" in match[0] else "full"
    for noun, how in reader.item(r"beards?|bearded|mou?stache|mou?stached|mou?stachioed"):
        looks.change["beard"] = "moustache" if noun.startswith("mo") or noun.startswith("mu") else "full"
        color, name = _named_color(how, HAIR)
        if color:
            looks.figure["beardColor"] = color
        if noun.startswith("beard") and (word := next((word for word in how if word in _BEARD_LENGTHS), None)):
            looks.figure["beardLength"] = _BEARD_LENGTHS[word] if "very" not in how else 1.0
        kind = "moustache" if looks.change["beard"] == "moustache" else "beard"
        reader.say(
            " ".join(word for word in (next((word for word in how if word in _BEARD_LENGTHS), ""), name, kind) if word)
        )


_NOSES: tuple[tuple[str, dict[str, float]], ...] = (
    (r"hooked|aquiline|roman|hawk-?like|beaky", {"noseHump": 0.7, "noseCurve": 0.6, "noseTip": -0.4}),
    (r"crooked|broken|bent", {"noseHump": 0.8, "bridge": 0.4}),
    (r"pointed|pointy|sharp", {"noseTipWidth": -0.8, "noseDepth": 0.4}),
    (r"upturned|snub|turned-up|button", {"noseTip": 0.8, "noseLength": -0.4, "noseHump": -0.5}),
    (r"bulbous|round|fleshy|potato", {"noseTipWidth": 0.9, "noseWidth": 0.4}),
    (r"straight", {"noseHump": -0.5, "noseCurve": 0.0}),
    (r"flat", {"noseDepth": -0.7, "bridge": 0.6, "noseWidth": 0.5}),
    (r"wide|broad", {"noseWidth": 0.7, "bridge": 0.5, "nostrils": 0.4}),
    (r"narrow|thin|slim", {"noseWidth": -0.7, "bridge": -0.5}),
    (r"long", {"noseLength": 0.8, "noseDepth": 0.2}),
    (r"short", {"noseLength": -0.7}),
    (r"big|large|huge|prominent|enormous", {"noseLength": 0.55, "noseWidth": 0.6, "noseDepth": 0.7}),
    (r"small|little|tiny|delicate|cute", {"noseLength": -0.45, "noseWidth": -0.55, "noseDepth": -0.5}),
)
_FACES: tuple[tuple[str, dict[str, float]], ...] = (
    (r"round|chubby|full|plump", {"fullness": 0.6, "faceWidth": 0.4, "cheeks": 0.4}),
    (r"long|oblong", {"faceLength": 0.7, "faceWidth": -0.3}),
    (r"narrow|thin|slim|lean", {"faceWidth": -0.6, "fullness": -0.4}),
    (r"gaunt|hollow|sunken|bony", {"fullness": -0.7, "cheeks": -0.9, "cheekbones": 0.6}),
    (r"wide|broad", {"faceWidth": 0.7}),
    (r"square|angular|chiselled|chiseled|rugged", {"jaw": 0.7, "chinWidth": 0.5, "cheekbones": 0.3}),
    (r"heart-shaped", {"chinWidth": -0.7, "forehead": 0.3, "cheekbones": 0.3}),
    (r"oval", {"faceLength": 0.2, "jaw": -0.3}),
    (r"short|small", {"faceLength": -0.6}),
    (
        r"kind|friendly|gentle|warm|jolly|smiling|happy|cheerful",
        {"mouthCorners": 0.7, "browAngle": 0.4, "laughLines": 0.4},
    ),
    (
        r"stern|angry|grumpy|mean|fierce|serious|severe|evil",
        {"mouthCorners": -0.5, "browAngle": -0.8, "browHeight": -0.4},
    ),
    (r"sad|melancholic|worried", {"mouthCorners": -0.8, "browAngle": 0.8}),
)
_SCARS = {
    "cheek": "cheek",
    "face": "cheek",
    "jaw": "cheek",
    "eye": "eye",
    "eyebrow": "eye",
    "brow": "eye",
    "lip": "lip",
    "mouth": "lip",
    "lips": "lip",
}


def _shaped(
    reader: _Reader, noun: str, table: tuple[tuple[str, dict[str, float]], ...], steps: tuple[str, ...]
) -> None:
    """A part of the face with a list of its own: every word before it that the list knows counts."""
    words = "|".join(f"(?:{pattern})" for pattern, _ in table)
    for match in reader.every(
        rf"(?P<how>(?:(?:{words}|{'|'.join(_STEP)}|very|rather|quite)(?:\s+and\s+|\s*,\s*|\s+|-))+)(?P<noun>{noun})"
    ):
        said, strong = [], 1.35 if re.search(r"\bvery\b", match["how"]) else 1.0
        for word in re.split(r"\s+and\s+|\s*,\s*|\s+", match["how"].strip()):
            if word in _STEP:
                reader.looks.nudge |= {name: _STEP[word] * way for name, way in _steps(noun, word, steps)}
                said.append(word)
            for pattern, shape in table:
                if re.fullmatch(pattern, word):
                    reader.looks.shape |= {name: max(-1.0, min(1.0, value * strong)) for name, value in shape.items()}
                    said.append(word)
                    break
        reader.say(f"{' '.join(said)} {match['noun']}")


def _steps(noun: str, word: str, steps: tuple[str, ...]) -> list[tuple[str, float]]:
    if "nose" in noun:
        return [
            (name, 1.0)
            for name in {
                "longer": ("noseLength",),
                "shorter": ("noseLength",),
                "wider": ("noseWidth", "bridge"),
                "broader": ("noseWidth", "bridge"),
                "narrower": ("noseWidth", "bridge"),
                "thinner": ("noseWidth", "bridge"),
                "flatter": ("noseDepth",),
            }.get(word, steps)
        ]
    return [
        (name, 1.0)
        for name in {
            "longer": ("faceLength",),
            "shorter": ("faceLength",),
            "wider": ("faceWidth",),
            "narrower": ("faceWidth",),
            "rounder": ("fullness", "cheeks"),
        }.get(word, steps)
    ]


def _faces(reader: _Reader) -> None:
    looks = reader.looks
    if match := reader.take(
        r"scars?(?: (?:on|over|across|above|under|through|down) (?:his|her|their|one|the|an?) (?:left |right )?(\w+))?|scarred(?: face)?"
    ):
        where = _SCARS.get(match[1] or "face")
        if where:
            looks.marks["scar"] = where
            reader.say(f"a scar {'by the ' if where != 'cheek' else 'on the '}{where}")
        else:
            reader.miss(f"a scar on the {match[1]}")
    if match := reader.take(
        r"(?:(a few|some|many|lots of|heavy|light) )?freckles|(?:heavily |very )?freckled(?: face)?|freckly"
    ):
        looks.marks["freckles"] = 0.45 if (match[1] or "") in ("a few", "some", "light") else 0.95
        reader.say("freckles")
    if match := reader.take(
        r"(?:(deep|many|a few|some|lots of) )?wrinkles|(?:very |deeply |heavily )?(?:wrinkled|wrinkly|weather(?:ed|-beaten)|lined|craggy)(?: (?:face|skin))?"
    ):
        looks.marks["wrinkles"] = 0.5 if (match[1] or "") in ("a few", "some") else 0.95
        reader.say("wrinkles")
    if reader.take(
        r"(?:dirty|sooty|grimy|muddy|soot-covered)(?: (?:face|skin))?|(?:covered in |with )?(?:soot|dirt|grime|mud)(?: on (?:his|her|their) face)?"
    ):
        looks.marks["dirt"] = 0.8
        reader.say("a dirty face")
    for match in reader.every(rf"(?:({_COLOR}) )?(?:(?:war|face) ?paint)"):
        looks.marks["paint"] = COLORS[match[1] or "blue"]
        reader.say(match[0])
    for match in reader.every(
        rf"(?:(?:({'|'.join(SHADES)}) )?({_COLOR}) )?(?:lipstick)|(?:({'|'.join(SHADES)}) )?({_COLOR}) lips"
    ):
        looks.marks["lipstick"] = shaded(COLORS[match[2] or match[4] or "red"], match[1] or match[3])
        reader.say(f"{match[2] or match[4] or 'red'} lipstick")
    for match in reader.every(rf"(?:({_COLOR}) )?eye ?shadow|(?:heavy |dark )?(?:make-?up|eyeliner|mascara)"):
        looks.marks["shadow"] = COLORS[match[1] or "charcoal"] if match.re.groups else COLORS["charcoal"]
        reader.say(match[0])
    _shaped(reader, r"nose", _NOSES, ("noseLength", "noseWidth", "noseDepth"))
    _shaped(reader, r"face|features|head", _FACES, ("faceWidth", "faceLength"))
    for _noun, how in reader.item(r"eyes"):
        said = [_amount(how, reader, "eyeSize", "eyeOpen", ways={"eyeOpen": 0.4}) or ""]
        color, name = _named_color(how, EYES)
        if color and name.split()[-1] in EYES:
            looks.change["eyes"] = color
            said.append(name)
        elif color:
            reader.miss(f"{name} eyes")
        if any(said):
            reader.say(" ".join(word for word in said if word) + " eyes")
    for pattern, shape in (
        (r"(?:tired|sleepy|droopy|baggy)(?: eyes)?|bags under (?:his|her|their|the) eyes", {"eyeBags": 0.8, "eyeOpen": -0.4}),
        (r"(?:almond|almond-shaped) eyes", {"eyeSlant": 0.4, "eyeFold": 0.3}), (r"(?:squinting|narrowed) eyes|squint", {"eyeOpen": -0.8}),
        (r"wide-set eyes|eyes (?:far|wide) apart", {"eyeApart": 0.8}), (r"close-set eyes|eyes close together", {"eyeApart": -0.8}),
        (r"(?:deep-set|sunken) eyes", {"browRidge": 0.7, "eyeBags": 0.4}), (r"(?:kind|friendly|gentle|warm) eyes", {"browAngle": 0.4, "laughLines": 0.4}),
        (r"cleft chin|chin (?:dimple|cleft)|dimpled chin", {"cleft": 0.95}), (r"double chin", {"doubleChin": 0.95}), (r"(?:pointed|pointy|sharp) chin", {"chinWidth": -0.8}),
        (r"(?:square|strong|big|firm|wide|chiselled|chiseled) jaw(?:line)?|square-jawed|lantern jaw", {"jaw": 0.8, "chinWidth": 0.5}), (r"(?:weak|receding|soft) (?:chin|jaw)", {"chin": -0.8, "jaw": -0.5}),
        (r"underbite|jutting (?:chin|jaw)", {"underbite": 0.8, "chin": 0.5}), (r"overbite", {"underbite": -0.8}), (r"dimples|(?:deep )?laugh lines|smile lines", {"laughLines": 0.8}),
        (r"(?:high|strong|sharp|prominent) cheekbones", {"cheekbones": 0.9}), (r"(?:chubby|round|plump|full) cheeks", {"cheeks": 0.8}), (r"(?:hollow|sunken|gaunt) cheeks", {"cheeks": -0.95}),
        (r"(?:pointed|pointy|elf|elven|elvish|elfin) ears", {"earPoint": 1.0, "earSize": 0.45}), (r"ears (?:that )?stick(?:ing)? out|protruding ears|jug ears", {"earsOut": 1.0}),
        (r"high forehead", {"forehead": 0.8}), (r"low forehead", {"forehead": -0.8}), (r"heavy brows?(?: ridge)?|brow ridge", {"browRidge": 0.9}),
        (r"smiling|smile|smiles", {"mouthCorners": 0.8}), (r"frown(?:ing|s)?|scowl(?:ing)?", {"mouthCorners": -0.7, "browAngle": -0.7}),
    ):  # fmt: skip
        if match := reader.take(pattern):
            looks.shape |= shape
            reader.say(match[0])
    for noun, how in reader.item(r"lips|mouth|ears|chin|jaw|cheeks|cheekbones|forehead"):
        parts = {
            "lips": ("upperLip", "lowerLip"), "mouth": ("mouthWidth",), "ears": ("earSize", "earsOut"), "chin": ("chinHeight", "chin") if {"long", "short", "longer", "shorter"} & set(how) else ("chin", "chinWidth"),
            "jaw": ("jaw", "chinWidth"), "cheeks": ("cheeks",), "cheekbones": ("cheekbones",), "forehead": ("forehead",),
        }[noun]  # fmt: skip
        if word := _amount(how, reader, *parts, ways={"earsOut": 0.4}):
            reader.say(f"{word} {noun}")
    if match := reader.take(
        r"(?P<how>bushy|thick|heavy|big|bushier|thicker|thin|thinner|plucked|arched|straight) (?:eye)?brows|unibrow|monobrow"
    ):
        word = match["how"] or "bushy"
        looks.figure["brows"] = {"thin": 5, "thinner": 5, "plucked": 5, "arched": 3, "straight": 2}.get(word, 4)
        reader.say(f"{word} eyebrows")
    for match in reader.every(
        rf"(?P<how>(?:(?:very|{'|'.join(SHADES)}) )?)(?P<color>{'|'.join({*SKIN, *COLORS})})(?:-skinned|(?:-| )colou?red skin| skin(?: tone)?| complexion)|(?P<pale>pale|tanned|sunburnt|sunburned|dark-skinned|fair-skinned|light-skinned)"
    ):
        name = match["pale"].removesuffix("-skinned") if match["pale"] else match["color"]
        name = {"sunburnt": "tanned", "sunburned": "tanned"}.get(name, name)
        shade = match["how"].strip() if match["how"] else None
        looks.change["skin"] = SKIN.get(name) or shaded(COLORS[name], shade if shade in SHADES else None)
        if name in SKIN and shade in ("very", "dark", "deep") and name in ("dark", "black", "brown", "ebony"):
            looks.change["skin"] = "#432819" if name != "brown" else "#6e432c"
        if name not in SKIN:
            # Orcs and people from other stars: the bones come from anywhere, and the colour from here.
            looks.figure.setdefault("roots", "european")
        reader.say(f"{shade + ' ' if shade else ''}{name} skin")


# --- Clothes ---------------------------------------------------------------------------------------------

Wear = tuple[str, str, dict[str, Any], dict[str, Any], str | None]
# Words, what to call it, the look, the exact outfit on a man and on a woman, and which colour the word before it gives.
_CLOTHES: tuple[Wear, ...] = (
    (r"(?:rain ?coat|oilskins?|slicker|sou'?wester coat|mackintosh|mac)", "raincoat", {"top": "coat"}, {"outfit": "raincoat"}, "jacket"),
    (r"(?:trench ?coat|over ?coat|long coat|greatcoat|duster|winter coat|coat)", "long coat", {"top": "coat"}, {"outfit": "long-coat"}, "jacket"),
    (r"(?:tuxedo|dinner jacket|dinner suit|bow ?tie|suit with a bow ?tie)", "suit with a bow tie", {"top": "coat"}, {"outfit": "bow-tie-suit", "footwear": "brogues"}, "suit"),
    (r"(?:skirt suit|suit with a skirt)", "skirt suit", {"top": "coat"}, {"outfit": "skirt-suit"}, "jacket"),
    (r"(?:pinstripe suit|double-breasted suit)", "double-breasted suit", {"top": "coat"}, {"outfit": ("suit", "blazer")}, "suit"),
    (r"(?:three-piece suit|business suit|suit and tie|suit)", "suit", {"top": "coat"}, {"outfit": ("black-suit", "blazer")}, "suit"),
    (r"(?:field jacket|jacket|windbreaker|parka|anorak|blazer|bomber jacket)", "jacket", {"top": "jacket"}, {"outfit": "jacket"}, "jacket"),
    (r"(?:turtleneck|roll ?neck|jumper|sweater|pullover|sweatshirt|cardigan|long-sleeved (?:top|shirt|t-?shirt|tee))", "jumper", {"top": "jacket"}, {"outfit": "long-tee"}, "jacket"),
    (r"(?:hoodie|hooded (?:jumper|sweatshirt|top))", "jumper without its hood", {"top": "jacket"}, {"outfit": "long-tee"}, "jacket"),
    (r"(?:work ?shirt)", "work shirt", {"top": "shirt"}, {"outfit": "jumper"}, "jacket"),
    (r"(?:t-?shirts?|tee|tee ?-?shirt)", "T-shirt", {"top": "tee"}, {"outfit": ("tee", "fitted-tee")}, "jacket"),
    (r"(?:shirt|blouse|tunic shirt)", "shirt", {"top": "shirt"}, {"outfit": "plain-shirt"}, "jacket"),
    (r"(?:overalls|dungarees|boiler suit|coveralls)", "dungarees", {"top": "tee"}, {"outfit": "overalls"}, "trousers"),
    (r"(?:bath ?robe|dressing gown|kimono|robes?|cassock|habit)", "robe", {"top": "dress"}, {"outfit": "robe"}, "jacket"),
    (r"(?:toga|ancient tunic|tunic)", "tunic", {"top": "dress"}, {"outfit": "tunic"}, "jacket"),
    (r"(?:evening (?:dress|gown)|halter(?: |-)?(?:neck )?dress|cocktail dress)", "evening dress", {"top": "dress"}, {"outfit": "halter-dress", "footwear": "slippers"}, "jacket"),
    (r"(?:ball ?gown|gown|long dress|maxi dress|tiered dress)", "long dress", {"top": "dress"}, {"outfit": "tiered-dress", "footwear": "slippers"}, "jacket"),
    (r"(?:strapless dress|party dress)", "strapless dress", {"top": "dress"}, {"outfit": "ruffle-dress", "footwear": "slippers"}, "jacket"),
    (r"(?:short dress|summer dress|sun ?dress|mini ?dress)", "short dress", {"top": "dress"}, {"outfit": "lace-dress", "footwear": "slippers"}, "jacket"),
    (r"dress(?!ed)", "dress", {"top": "dress"}, {"outfit": "halter-dress", "footwear": "slippers"}, "jacket"),
    (r"(?:mini ?skirt|pencil skirt|skirt)", "skirt", {"top": "shirt"}, {"outfit": "skirt"}, "trousers"),
    (r"(?:shorts)", "shorts", {"top": "tee"}, {"outfit": "shorts"}, "trousers"),
    (r"(?:trousers|pants|jeans|slacks|breeches|leggings|chinos)", "trousers", {}, {}, "trousers"),
    (r"(?:hiking boots|work boots|rubber boots|wellingtons?|wellies|boots)", "boots", {"shoes": "boots"}, {"footwear": "hiking"}, "boots"),
    (r"(?:trainers|sneakers|running shoes|tennis shoes)", "trainers", {"shoes": "shoes"}, {"footwear": "trainers"}, None),
    (r"(?:dress shoes|brogues|loafers|shoes)", "shoes", {"shoes": "shoes"}, {"footwear": "brogues"}, "boots"),
    (r"(?:straw hat|sun ?hat)", "straw hat", {"hat": "straw"}, {}, "hatColor"),
    (r"(?:woolly hat|wool(?:len)? hat|knit(?:ted)? (?:hat|cap)|beanie|bobble hat|watch cap)", "beanie", {"hat": "beanie"}, {}, "hatColor"),
    (r"(?:felt hat|fedora|trilby|homburg|hat)", "felt hat", {"hat": "fedora"}, {}, "hatColor"),
    (r"(?:baseball cap|peaked cap|cap)", "cap", {"hat": "cap"}, {}, "hatColor"),
    (r"(?:back ?pack|rucksack)", "backpack", {"carries": "pack"}, {}, "pack"),
    (r"(?:scarf|muffler|shawl)", "scarf", {"carries": "scarf"}, {}, "trim"),
    (r"(?:sun ?glasses|shades)", "sunglasses", {}, {"glasses": "sun"}, None),
    (r"round (?:glasses|spectacles|specs)", "round glasses", {}, {"glasses": "round"}, None),
    (r"(?:(?:thick|square|black|horn-rimmed|reading) )?(?:eye)?(?:glasses|spectacles|specs)", "glasses", {}, {"glasses": "square"}, None),
    (r"(?:neck ?tie|tie)", "tie", {}, {}, "trim"),
    (r"belt|socks|buttons", "", {}, {}, None),
)  # fmt: skip
# Outfits that have to be made before anybody can wear them. A name here is said to be missing.
OUTFITS = set(Figure.model_fields["outfit"].annotation.__args__[0].__args__)  # type: ignore[union-attr]
_NOT_YET = (
    r"(?:suit of )?armou?r|chain ?mail|breastplate|shield|helmet|hard hat|crown|tiara|turban|head ?scarf|hijab|veil|top hat|bowler(?: hat)?|cowboy hat|witch(?:'s)? hat|wizard(?:'s)? hat|pointed hat"
    r"|beret|bandana|headband|hood|cape|cloak|poncho|apron|vest|waistcoat|tank top|corset|uniform|lab coat|space ?suit|gloves|mittens|gauntlets|high heels|heels|sandals|flip-?flops|slippers|swimsuit|bikini|swimming trunks|kilt|sari|poncho"
    r"|eye ?patch|monocle|goggles|mask|necklace|ear ?rings?|piercings?|nose ring|bracelet|rings?|jewell?ery|watch|tattoos?|horns?|wings?|tail|fangs|claws|halo|robot(?:ic)? (?:arm|leg|hand)|cyborg (?:arm|eye)|prosthetic (?:arm|leg)|wooden leg|peg leg|hook|hand hook"
    r"|swords?|axe|dagger|knife|spear|bow and arrows?|bow|quiver|staff|wand|gun|rifle|pistol|walking stick|cane|crutch(?:es)?|pipe|cigar(?:ette)?|umbrella|parasol|basket|bag|handbag|purse|suitcase|briefcase|lantern|torch|book|scroll|hammer|shovel|pitchfork|fishing (?:rod|net)|net|guitar|violin|flute|camera|phone|parrot|dog|cat|flowers|badge|medals?"
)  # fmt: skip


# What is worn over a shirt that shows. The suits are pairs: on a man, and on a woman.
_OVER_A_SHIRT = ("long-coat", "raincoat", "jacket", "bow-tie-suit", "skirt-suit", ("suit", "blazer"), ("black-suit", "blazer"))


def _article(words: str) -> str:
    plural = words.endswith("s") and not words.endswith("ss")
    return (
        words
        if plural or words in ("armour", "armor", "jewellery", "jewelry", "chain mail")
        else f"{'an' if words[0] in 'aeiou' else 'a'} {words}"
    )


def _clothes(reader: _Reader) -> None:
    looks = reader.looks
    if match := reader.take(
        r"(?:without|no|remove (?:the|his|her)|take off (?:the|his|her)) (hat|cap|beanie|glasses|sunglasses|scarf|backpack)"
    ):
        off = {
            "hat": {"hat": "none"},
            "cap": {"hat": "none"},
            "beanie": {"hat": "none"},
            "scarf": {"carries": "nothing"},
            "backpack": {"carries": "nothing"},
        }
        looks.change |= off.get(match[1], {})
        if "glasses" in match[1]:
            looks.figure["glasses"] = "none"
        reader.say(f"no {match[1]}")
    if re.search(r"rain ?coat|oilskin", reader.text) and (hood := reader.take(r"(?:a |its |the )?hood(?: (up|down))?")):
        # It has one, which lies on the back.
        if hood[1] == "up":
            reader.miss("a hood that is up")
    for match in reader.every(rf"(?P<how>(?:{_DESCRIBING})*)(?P<noun>{_NOT_YET})"):
        reader.miss(_article(re.sub(r"^suit of |armor", lambda m: "armour" if m[0] == "armor" else "", match["noun"])))
    for pattern, name, look, figure, dyes in _CLOTHES:
        for _noun, how in reader.item(pattern):
            if not name:
                continue
            called, look, figure = name, dict(look), dict(figure)
            colors = _named_colors(how)
            if name in ("shirt", "T-shirt", "jumper", "work shirt") and looks.figure.get("outfit") in _OVER_A_SHIRT:
                # "A brown coat and a white shirt": the shirt shows in the collar.
                if colors:
                    looks.change["shirt"] = colors[0][0]
                    reader.say(f"{colors[0][1]} shirt")
                continue
            if name == "shirt" and "striped" in how:
                called, figure["outfit"] = "striped shirt", "shirt"
            if name == "dress" and "long" in how:
                called, figure["outfit"] = "long dress", "tiered-dress"
            if name == "dress" and "short" in how:
                called, figure["outfit"] = "short dress", "lace-dress"
            if name == "dress" and {"flowery", "floral", "patterned"} & set(how):
                called, figure["outfit"] = "patterned dress", "flapper-dress"
            if name == "trainers" and "white" in how:
                figure["footwear"] = "white-trainers"
            wanted = figure.get("outfit")
            if isinstance(wanted, str) and wanted not in OUTFITS:
                # The nearest thing there is keeps the colour, and the reply says what it isn't.
                reader.miss(_article(name))
                called, figure["outfit"] = "jacket", "jacket"
            if called == "jumper without its hood":
                called = "jumper"
                reader.miss("a hood")
            looks.change |= look
            looks.figure |= figure
            if dyes and colors:
                _dye(looks, dyes, name, colors)
            elif colors and dyes is None and name in ("trainers",) and colors[0][1] not in ("white", "blue"):
                reader.miss(f"{colors[0][1]} trainers")
            for word in how:
                for table in (_MATERIALS, _PATTERNS):
                    if word in table and name not in table[word] and not (word == "straw" and name == "straw hat"):
                        reader.miss(f"{word} {called}" if called.endswith("s") else f"a {word} {called}")
            reader.say(" ".join([*(name_ for _, name_ in colors), called]))


def _named_colors(how: list[str]) -> list[tuple[str, str]]:
    found = []
    for at, word in enumerate(how):
        if word in COLORS:
            shade = how[at - 1] if at and how[at - 1] in SHADES else None
            found.append((shaded(COLORS[word], shade), f"{shade} {word}" if shade else word))
    return found


def _dye(looks: Looks, slot: str, name: str, colors: list[tuple[str, str]]) -> None:
    color = colors[0][0]
    if slot == "suit":
        looks.change |= {"jacket": color, "trousers": color, "shirt": "#f2f0e8"}
    elif slot == "jacket":
        looks.change |= {"jacket": color}
        if name in ("shirt", "T-shirt", "jumper", "work shirt"):
            looks.change["shirt"] = color
        if len(colors) > 1:
            looks.change["trim"] = colors[1][0]
    else:
        looks.change[slot] = color


# --- Reading ---------------------------------------------------------------------------------------------


def read_looks(words: str, worn: bool = False) -> Looks:
    """Everything some words say about how somebody looks. `worn` is for somebody who is there, in clothes already."""
    reader = _Reader(words)
    reader.text = re.sub(rf"\bface (?:painted )?({_COLOR})\b", r"\1 face paint", reader.text)
    for step in (
        *((_dyed,) if worn else ()),
        _turned,
        _origins,
        _phrases,
        _beards,
        _hairs,
        _faces,
        _clothes,
        _ages,
        _heights,
        _bodies,
    ):
        step(reader)
    looks = reader.looks
    if not worn and "beardColor" in looks.figure and "hair" not in looks.change:
        looks.change["hair"] = looks.figure.pop("beardColor")
    if plain := re.search(rf"(?<![\w-])in ({_COLOR})(?=\s*(?:$|[,.|]|and\b|who\b))", reader.text):
        reader.text = reader.text.replace(plain[0], " | ", 1)
        looks.change |= {"jacket": COLORS[plain[1]], "shirt": COLORS[plain[1]]}
        reader.say(f"in {plain[1]}")
    looks.said = [words for words in looks.said if words]
    left = re.sub(rf"(?<![\w'-])(?:{_FILLER})(?![\w'-])", " ", reader.text)
    looks.left = " ".join(re.sub(r"[|.,;:!?\"()]", " ", left).split())
    return looks


_PARTS = (
    r"hair|beard|mou?stache|eyes|skin|(?:eye)?brows|lips|mouth|nose|ears|chin|jaw|cheeks|cheekbones|forehead|face|head|neck"
    r"|shoulders|arms|hands|legs|hips|belly|coat|raincoat|jacket|suit|shirt|blouse|t-?shirt|jumper|sweater|dress|skirt|robe"
    r"|tunic|trousers|pants|jeans|shorts|dungarees|boots|shoes|hat|cap|beanie|scarf|backpack|lipstick"
)


def _turned(reader: _Reader) -> None:
    """Turns "his hair is grey" and "nose bigger" around, so that what describes a thing stands before it."""
    kinds = "|".join(
        [
            *map(re.escape, _WORDS),
            "curly",
            "wavy",
            "straight",
            "messy",
            "bushier",
            "bushy",
            "darker",
            "lighter",
            "paler",
            "brighter",
        ]
    )
    often = "|".join(sorted(map(re.escape, _AMOUNT), key=len, reverse=True))
    reader.text = re.sub(
        rf"(?<![\w-])({_PARTS}) (?:(?:that |which )?(?:is|are|'s|to be|should be|must be|to|into) )?(?:(?:{often}) )?"
        rf"((?:(?:{kinds})(?:\s+and\s+|\s*,\s*|\s+))*(?:{kinds}))(?=\s*(?:$|[,.|]|and\b|with\b|who\b))(?! (?:{_PARTS}))",
        r"\2 \1",
        reader.text,
    )


_SLOTS = {
    "hair": "hair", "beard": "hair", "skin": "skin", "eyes": "eyes", "coat": "jacket", "raincoat": "jacket", "jacket": "jacket",
    "suit": "jacket", "shirt": "jacket", "blouse": "jacket", "t-shirt": "jacket", "jumper": "jacket", "sweater": "jacket",
    "dress": "jacket", "robe": "jacket", "tunic": "jacket", "trousers": "trousers", "pants": "trousers", "jeans": "trousers",
    "skirt": "trousers", "shorts": "trousers", "dungarees": "trousers", "boots": "boots", "shoes": "boots", "hat": "hatColor",
    "cap": "hatColor", "beanie": "hatColor", "scarf": "trim", "backpack": "pack",
}  # fmt: skip


def _dyed(reader: _Reader) -> None:
    """ "His coat green" is about the coat that he has on, and "a green coat" is about another one."""
    worn = "|".join(name for name, slot in _SLOTS.items() if slot not in ("hair", "skin", "eyes"))
    for match in reader.every(
        rf"({worn}) (?:(?:is|are|should be|to|into) )?(?:({'|'.join(SHADES)}) )?({'|'.join(COLORS)})(?! (?:{_PARTS}))"
    ):
        reader.looks.dyes[match[1]] = shaded(COLORS[match[3]], match[2])
        reader.say(" ".join(word for word in (match[2], match[3], match[1]) if word))


def _phrases(reader: _Reader) -> None:
    """Phrases that hold a word which means something else by itself."""
    for match in reader.every(
        rf"(?:(?P<much>much|a lot|a bit|a little|slightly) )?(?P<way>darker|lighter|paler|brighter) (?P<what>{'|'.join(_SLOTS)})"
    ):
        step = {"much": 1.8, "a lot": 1.8}.get(match["much"] or "", 0.6 if match["much"] else 1.0)
        reader.looks.tones[_SLOTS[match["what"]]] = step if match["way"] != "darker" else -step
        reader.say(f"{match['way']} {match['what']}")
    if match := reader.take(
        r"(?:hair|beard) (?:and|&) (?:beard|hair) (?:are |is )?(grey|gray|white|black|brown|red|blond)"
    ):
        reader.looks.change["hair"] = HAIR[match[1]]
        reader.say(f"{match[1]} hair and beard")


# --- Making it so ----------------------------------------------------------------------------------------

_TALL = {"very tall": 1.13, "tall": 1.065, "short": 0.92, "very short": 0.85}
# How tall children are, by their years.
_GROWING = {
    4: 1.02,
    5: 1.09,
    6: 1.15,
    7: 1.21,
    8: 1.27,
    9: 1.33,
    10: 1.38,
    11: 1.43,
    12: 1.49,
    13: 1.56,
    14: 1.63,
    15: 1.68,
    16: 1.71,
}


def dice(name: str) -> Callable[[], float]:
    """The studio's own dice (`dice` in recipe.ts), so that "a bigger nose" starts from the nose somebody has."""
    state = 2166136261
    for letter in name:
        state = ((state ^ ord(letter)) * 16777619) & 0xFFFFFFFF

    def roll() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        mixed = ((state ^ (state >> 15)) * (1 | state)) & 0xFFFFFFFF
        mixed = ((mixed + (((mixed ^ (mixed >> 7)) * (61 | mixed)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ mixed
        return ((mixed ^ (mixed >> 14)) & 0xFFFFFFFF) / 4294967296

    return roll


_THROWN = (
    ("fullness", 0.45), ("chinWidth", 0.6), ("chin", 0.5), ("chinHeight", 0.5), ("noseLength", 0.5), ("noseWidth", 0.5),
    ("noseDepth", 0.4), ("noseHump", 0.6), ("noseTipWidth", 0.6), ("noseTip", 0.5), ("mouthWidth", 0.5),
    ("lowerLip", 0.6), ("upperLip", 0.6), ("mouthHeight", 0.4), ("mouthCorners", 0.4),
)  # fmt: skip


def now(person: people.Person, face: str) -> dict[str, float]:
    """The body and the face somebody has, whether they were set or thrown by the dice."""
    figure, roll = person.figure or Figure(), dice(f"{face}/face")
    roll()
    shape = {name: (roll() + roll() - 1) * most for name, most in _THROWN} | dict(figure.shape)
    roll = dice(f"{face}/body")
    old = 0.55 + roll() * 0.4 if person.age == "elder" else 0.0
    weight = max(-1.0, min(1.0, (person.build - 1) / 0.12 + (roll() - 0.5) * 0.7)) * 0.8
    muscle = roll() * (0.45 if person.body == "man" else 0.25) * (1 - abs(weight))
    if abs(weight) > 0.5:
        # The studio's sliders go further from here on (`PAST` in recipe.ts).
        weight = math.copysign(0.5 + (abs(weight) - 0.5) / (3.8 if weight > 0 else 2.0), weight)
    years = figure.years or {"child": 9, "adult": 25, "elder": round(25 + old * 62)}[person.age]
    return shape | {
        "weight": figure.weight if figure.weight is not None else weight,
        "muscle": figure.muscle if figure.muscle is not None else muscle,
        "years": years,
    }


def _toned(color: str, step: float) -> str:
    """A colour some steps lighter, or darker when `step` is below 0."""
    red, green, blue = (int(color[at : at + 2], 16) / 255 for at in (1, 3, 5))
    hue, light, full = colorsys.rgb_to_hls(red, green, blue)
    light = light + (1 - light) * 0.28 * step if step > 0 else light * 0.72**-step
    return "#" + "".join(f"{round(value * 255):02x}" for value in colorsys.hls_to_rgb(hue, min(1.0, light), full))


def wear(person: people.Person, height: float, looks: Looks, face: str) -> tuple[people.Person, float]:
    """The same person as the words want them, and how tall they are then."""
    man, before = person.body == "man", now(person, face)
    change, figure = dict(looks.change), (person.figure or Figure()).model_dump()
    for name, value in looks.figure.items():
        figure[name] = value[0 if man else 1] if isinstance(value, tuple) else value
    if "hairstyle" in change and "cut" not in looks.figure:
        figure["cut"] = None
    figure["shape"] = {**figure["shape"], **looks.shape}
    marks = (figure["marks"] or Marks().model_dump()) | looks.marks
    if not man or person.age == "child":
        marks["stubble"] = 0.0
    figure["marks"] = marks if marks != Marks().model_dump() else None
    for name, step in looks.nudge.items():
        if name == "years":
            figure["years"] = max(4, min(100, round(before["years"] + step)))
        elif name in ("weight", "muscle"):
            low = -1 if name == "weight" else 0
            figure[name] = round(max(low, min(1, before[name] + step)), 2)
        elif name != "height":
            figure["shape"][name] = round(max(-1.0, min(1.0, before.get(name, 0.0) + step)), 2)
    for noun, color in looks.dyes.items():
        slot = _SLOTS[noun]
        if (
            noun in ("shirt", "blouse")
            and person.top in ("jacket", "coat")
            and figure["outfit"] not in ("jumper", "long-tee")
        ):
            slot = "shirt"
        elif noun == "suit" or (slot == "jacket" and person.shirt == person.jacket):
            change["trousers" if noun == "suit" else "shirt"] = color
        change[slot] = color
    if "outfit" in looks.figure and "footwear" not in looks.figure and figure["footwear"] == "slippers":
        figure["footwear"] = None
    for slot, step in looks.tones.items():
        change[slot] = _toned(getattr(person, slot), step)
        if slot == "jacket" and person.shirt == person.jacket:
            change["shirt"] = change[slot]
    age = person.age
    if years := figure["years"]:
        age = "child" if years < 14 else "elder" if years > 64 else "adult"
        if ("years" in looks.figure or "years" in looks.nudge) and not isinstance(looks.tall, float):
            grown = people.usual_height(person.body)
            height = (
                min(height, grown)
                if years > 16 and height > 1.45
                else _GROWING.get(years, grown) * (1.0 if years > 16 or man else 0.985)
            )
        if years > 64 and "hair" not in change and person.age != "elder" and "years" in looks.figure:
            change["hair"] = "#b8b2aa"
    if isinstance(looks.tall, float):
        height = looks.tall
    elif looks.tall:
        height = (people.usual_height(person.body) if age != "child" else height) * _TALL[looks.tall]
    height *= 1 + looks.nudge.get("height", 0)
    if change.get("beard", person.beard) != "none" and (not man or age == "child"):
        change["beard"] = "none"
    changed = person.model_dump() | change | {"age": age, "figure": figure}
    if changed["figure"] == Figure().model_dump():
        changed["figure"] = None
    return people.Person.model_validate(changed), round(max(0.5, min(3.0, height)), 2)
