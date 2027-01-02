"""Numbers, seconds and lengths, the way people write them in a sentence about a spell."""

from __future__ import annotations

import re

NUMBERS = {word: number for number, word in enumerate((
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"))}
NUMBERS |= {"thirty": 30, "forty": 40, "fourty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80,
            "ninety": 90, "hundred": 100, "a hundred": 100, "a dozen": 12, "a couple of": 2, "a few": 5, "several": 7,
            "many": 30, "lots of": 40, "a lot of": 40, "a": 1, "an": 1, "a single": 1}
SECONDS = (r"(?P<n>\d{1,3}(?:\.\d+)?|" + "|".join(word for word in NUMBERS if " " not in word and len(word) > 2)
           + r")\s*(?:s|secs?|seconds?)\b")
# "Letters" is what a phone makes of "meters".
UNIT = r"(?P<unit>m|met+(?:re|er)s?|letters?|mts?|ft|feet|foot|yards?)\b"


def metres(number: str, unit: str | None) -> float:
    unit = (unit or "m").casefold()
    return round(float(number) * (0.3048 if unit[0] == "f" else 0.9144 if unit[0] == "y" else 1), 1)


def seconds(said: str) -> float:
    said = said.casefold()
    return float(said) if said[0].isdigit() else float(NUMBERS[re.sub(r"\s+", " ", said)])
