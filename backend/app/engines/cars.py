"""The cars that the studio has a model of, and what people call each.

All of them are made for the same place in a street, `PROP_DIMS["vehicle"]`, and keep their own size in it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

CarKind = Literal["sedan", "hatch", "suv", "coupe", "van"]


@dataclass(frozen=True)
class Car:
    """How it differs from the others, and a paint that suits it."""

    name: str
    says: str
    color: str


KINDS: dict[str, Car] = {
    "sedan": Car("Sedan", "Long and low, with a boot of its own", "#3f5f86"),
    "hatch": Car("Small car", "Short, with a door at the back", "#b23a32"),
    "suv": Car("Off-roader", "High off the ground, with large wheels", "#4b5a45"),
    "coupe": Car("Sports car", "Flat and wide, with two doors", "#d2a12c"),
    "van": Car("Van", "Tall, with a sliding door and room for a lot", "#d9dbd8"),
}
# What people call each. The plain "car" is any of them.
WORDS: dict[str, str] = {
    "sedan": r"sedans?|saloons?|family cars?",
    "hatch": r"hatchbacks?|small cars?|city cars?|compact cars?",
    "suv": r"suvs?|off-?roaders?|jeeps?|4x4s?|four by fours?",
    "coupe": r"coup[eé]s?|sports? cars?|race cars?|racing cars?|supercars?",
    "van": r"(?:mini|delivery |camper ?)?vans?|minibus(?:es)?",
}
