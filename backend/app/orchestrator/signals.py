"""Deterministic prompt signals.

Used by the rule-based planner and to fill gaps when a language model omits a
field. No randomness: the same prompt always yields the same seed and sizing.
"""

from __future__ import annotations

import re
import zlib

NUMBER_WORDS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
    "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15,
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "hundred": 100,
}


def prepare(prompt: str) -> str:
    """Lowercase and turn small number words into digits for count parsing."""
    text = prompt.lower()
    for word, value in NUMBER_WORDS.items():
        text = re.sub(rf"\b{word}\b", str(value), text)
    return text


def mentions(text: str, words: str) -> bool:
    """Whether a prepared text has one of ``words`` (a regex) as a whole word.

    A plain ``in`` finds "rain" in "terrain", "lake" in "snowflake" and "sea" in "season".
    """
    return re.search(rf"\b(?:{words})\b", text) is not None


def seed_from_prompt(prompt: str) -> int:
    explicit = re.search(r"\bseed\s*[:=]?\s*(\d{1,10})", prompt.lower())
    if explicit:
        return int(explicit.group(1)) % 2_147_483_647
    return zlib.crc32(prompt.strip().encode("utf-8")) % 2_147_483_647


def accent_colours(prompt: str) -> list[str]:
    """The six-digit hex colours that a prompt names, the first two."""
    return re.findall(r"#[0-9a-f]{6}\b", prompt.lower())[:2]


def parse_size_m(prompt: str) -> float | None:
    """Find an environment footprint in metres without treating heights as sizes."""
    text = prepare(prompt)
    pair = re.search(
        r"(\d+(?:\.\d+)?)\s*(km|m)?\s*(?:x|×|by|\*)\s*(\d+(?:\.\d+)?)\s*(km|m)?",
        text,
    )
    if pair:
        first = float(pair.group(1)) * (1000 if pair.group(2) == "km" else 1)
        second = float(pair.group(3)) * (1000 if pair.group(4) == "km" else 1)
        size = max(first, second)
        if 100 <= size <= 2000:
            return size
    km = re.search(r"(\d+(?:\.\d+)?)\s*km\b", text)
    if km:
        size = float(km.group(1)) * 1000
        if 100 <= size <= 2000:
            return size
    bare = re.search(r"(\d{3,4})\s*(?:m\b|meters?|metres?)", text)
    if bare and 300 <= float(bare.group(1)) <= 2000:
        return float(bare.group(1))
    return None


def count_near(prompt: str, words: list[str], window: int = 4) -> int | None:
    text = prepare(prompt)
    alt = "|".join(re.escape(w) for w in words)
    for match in re.finditer(rf"(\d{{1,3}})\s+(?:[a-z][\w'-]*\s+){{0,{window}}}(?:{alt})\b", text):
        value = int(match.group(1))
        if 0 < value <= 400:
            return value
    labelled = re.search(rf"(?:{alt})\s*[:=]\s*(\d{{1,3}})", text)
    if labelled and int(labelled.group(1)) <= 400:
        return int(labelled.group(1))
    return None


_THEMES = (
    ("post_apocalyptic", r"post-?\s?apocalyptic|wastelands?|ruins|ruined|abandoned"),
    ("cyberpunk", r"cyberpunk|neon|sci-?\s?fi|science fiction|megacity|megacities"),
    ("fantasy", r"fantasy|elven|elvish|magical|enchanted|floating islands?|medieval"),
    ("industrial", r"industrial|warehouses?|factory|factories|refinery|refineries|mining"),
    ("coastal", r"islands?|isles?|coast|coasts|coastal|coastline|beach|beaches|harbou?rs?|tropical|seaside|waterfront"),
    ("modern", r"city|cities|urban|downtown|metropolis|towns?"),
)
_PRESETS = (
    ("canyon", r"canyons?|gorges?|ravines?"),
    ("valley", r"valleys?"),
    ("plateau", r"plateaus?|plateaux|mesas?|tablelands?"),
    ("lake", r"lakes?|lakeside|lakeshore"),
    ("coastal", r"coast|coasts|coastal|coastline|beach|beaches|harbou?rs?|seaside|waterfront|oceans?|seashore"),
    ("mountains", r"mountains?|mountainous|alpine|alps|peaks?"),
    ("hills", r"hills?|hilly|rolling"),
    ("flat", r"flat|plains?|deserts?|prairies?|steppes?|savannas?|savannahs?"),
)


def infer_theme(prompt: str) -> str:
    text = prepare(prompt)
    return next((theme for theme, words in _THEMES if mentions(text, words)), "natural")


def infer_preset(prompt: str, theme: str = "") -> str:
    text = prepare(prompt)
    if mentions(text, r"islands?|isles?"):
        return "mountainous_island" if mentions(text, r"mountains?|mountainous|volcanic|peaks?") else "island"
    for preset, words in _PRESETS:
        # A lake among hills is a lake in the hills, not a world that is one lake.
        if preset == "lake" and mentions(text, r"hills?|hilly|mountains?|alpine|peaks?"):
            continue
        if mentions(text, words):
            return preset
    if theme == "coastal":
        return "coastal"
    if theme in ("cyberpunk", "modern", "industrial"):
        return "flat"
    return "hills"


def infer_time_of_day(prompt: str, theme: str) -> str:
    text = prepare(prompt)
    if mentions(text, r"sunset|dusk|evening|golden hour|twilight"):
        return "dusk"
    if mentions(text, r"sunrise|dawn|morning|daybreak"):
        return "dawn"
    if mentions(text, r"night|nighttime|midnight|nocturnal|moonlit|moonlight"):
        return "night"
    if mentions(text, r"noon|midday|afternoon|daytime|daylight|day|sunny"):
        return "day"
    return "night" if theme == "cyberpunk" else "day"


def infer_weather(prompt: str) -> str:
    text = prepare(prompt)
    # A sandstorm fills the air with dust, not with rain.
    if mentions(text, r"fog|foggy|mist|misty|haze|hazy|(?:sand|dust) ?storms?"):
        return "foggy"
    # Snow that lies on a mountain is land, not weather.
    if mentions(text, r"snowing|snowfall|snow ?storms?|blizzards?|snowflakes?|falling snow|snow (?:is )?fall(?:s|ing)"):
        return "snow"
    if mentions(text, r"storms?|stormy|thunderstorms?|thunder|lightning"):
        return "storm"
    if mentions(text, r"rain|rains|rainy|raining|downpour|drizzle"):
        return "rain"
    if mentions(text, r"overcast|cloudy|clouds?|gr[ae]y sk(?:y|ies)"):
        return "overcast"
    return "clear"
