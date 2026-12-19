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


def seed_from_prompt(prompt: str) -> int:
    explicit = re.search(r"\bseed\s*[:=]?\s*(\d{1,10})", prompt.lower())
    if explicit:
        return int(explicit.group(1)) % 2_147_483_647
    return zlib.crc32(prompt.strip().encode("utf-8")) % 2_147_483_647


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


def infer_theme(prompt: str) -> str:
    text = prepare(prompt)
    rules = [
        ("post_apocalyptic", ["post-apocalyptic", "post apocalyptic", "wasteland", "ruins", "abandoned"]),
        ("cyberpunk", ["cyberpunk", "neon", "sci-fi", "sci fi", "megacity"]),
        ("fantasy", ["fantasy", "elven", "magical", "floating island", "medieval"]),
        ("industrial", ["industrial", "warehouse", "factory", "refinery", "mining"]),
        ("coastal", ["island", "coast", "beach", "harbor", "harbour", "tropical", "seaside", "waterfront"]),
        ("modern", ["city", "urban", "downtown", "metropolis", "town"]),
        ("natural", ["forest", "mountain", "valley", "lake", "canyon", "wilderness", "plains"]),
    ]
    for theme, words in rules:
        if any(word in text for word in words):
            return theme
    return "natural"


def infer_preset(prompt: str, theme: str = "") -> str:
    text = prepare(prompt)
    if "mountainous island" in text or ("island" in text and "mountain" in text):
        return "mountainous_island"
    if "island" in text:
        return "island"
    checks = [
        ("canyon", ["canyon", "gorge"]),
        ("valley", ["valley"]),
        ("plateau", ["plateau", "mesa", "tableland"]),
        ("lake", ["lake"]),
        ("coastal", ["coast", "beach", "harbor", "harbour", "seaside", "waterfront", "ocean"]),
        ("mountains", ["mountain", "alpine", "peaks"]),
        ("flat", ["flat", "plains", "desert"]),
    ]
    for preset, words in checks:
        if any(word in text for word in words):
            return preset
    if theme == "coastal":
        return "coastal"
    if theme in ("cyberpunk", "modern", "industrial"):
        return "flat"
    if theme in ("natural",):
        return "hills"
    return "hills"


def infer_time_of_day(prompt: str, theme: str) -> str:
    text = prepare(prompt)
    if any(word in text for word in ["sunset", "dusk", "evening", "golden hour"]):
        return "dusk"
    if any(word in text for word in ["sunrise", "dawn", "morning"]):
        return "dawn"
    if any(word in text for word in ["night", "midnight", "nocturnal"]):
        return "night"
    if any(word in text for word in ["noon", "daytime", "day"]):
        return "day"
    return "night" if theme == "cyberpunk" else "day"


def infer_weather(prompt: str) -> str:
    text = prepare(prompt)
    if "fog" in text or "mist" in text:
        return "foggy"
    if "rain" in text or "storm" in text:
        return "rain"
    if "overcast" in text or "cloud" in text:
        return "overcast"
    return "clear"
