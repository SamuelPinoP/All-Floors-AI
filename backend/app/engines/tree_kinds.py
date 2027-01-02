"""The broad-leaved trees that have a name of their own, how large each one gets, and where each one grows."""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import Literal

from app.engines.noise import perlin
from app.engines.terrain import Heightfield

NamedTree = Literal["oak", "birch", "willow", "poplar", "apple"]
Age = Literal["young", "grown", "old"]


@dataclass(frozen=True)
class TreeKind:
    """Sizes are width and height in metres, the ones that the studio draws each age for (`treeHabits.ts`)."""

    young: tuple[float, float]
    grown: tuple[float, float]
    old: tuple[float, float]
    green: str
    dark: str

    def size(self, age: Age) -> tuple[float, float]:
        return {"young": self.young, "grown": self.grown, "old": self.old}[age]


KINDS: dict[str, TreeKind] = {
    "oak": TreeKind((3.4, 4.6), (13, 12), (17, 13), "#4d6b35", "#3c572d"),
    "birch": TreeKind((2.3, 5.2), (6.2, 14), (8.4, 17), "#73904a", "#5f7d40"),
    "willow": TreeKind((3.6, 4.4), (12, 10.5), (15, 12), "#87994f", "#728644"),
    "poplar": TreeKind((1.5, 6), (4, 18), (5.6, 22), "#55773f", "#446434"),
    "apple": TreeKind((1.7, 2.5), (5.8, 5), (7.8, 5.6), "#587c3d", "#4a6b35"),
}
# Words for each, for chat and for prompts.
WORDS: dict[str, str] = {
    "oak": r"oaks?", "birch": r"birch(?:es)?", "willow": r"(?:weeping )?willows?", "poplar": r"poplars?",
    "apple": r"(?:apple|fruit) trees?|(?:apple )?orchards?",
}
# Within so many metres of a river or a shore a willow finds the water it needs.
WET_M = 9.0


def by_water(hf: Heightfield, x: float, z: float) -> bool:
    if hf.nearest_river(x, z)[0] < WET_M:
        return True
    return any(
        not hf.is_land(x + math.cos(turn) * WET_M, z + math.sin(turn) * WET_M, 0.0)
        for turn in (k * math.tau / 8 for k in range(8))
    )


def grows_here(hf: Heightfield, x: float, z: float, depth: float, rng: random.Random) -> str:
    """Which broad-leaved tree stands at a place: one with a name, or "broadleaf" for any other.

    ``depth`` is 0 at the edge of a wood or in the open, and 1 deep inside it. Kinds stand in groups, because a tree's
    seeds fall near it.
    """
    chance = rng.random()
    if by_water(hf, x, z) and chance < 0.62:
        # A beach has salt in its ground, and willows don't stand that.
        return "broadleaf" if hf.water_kind.startswith("sea") and hf.nearest_river(x, z)[0] >= WET_M else "willow"
    group = perlin(x / 47 + 3.1, z / 47 - 8.7, hf.seed + 211)
    if depth <= 0.0 and hf.slope(x, z) < 0.16 and chance > 0.72:
        return "poplar"
    # Birches need light: they stand at the edge, and where something cleared the ground. Oaks make the heart of a wood.
    if group > 0.10 - 0.16 * (1 - depth):
        return "birch" if chance < 0.80 - 0.45 * depth else "broadleaf"
    if group < -0.04:
        return "oak" if chance < 0.42 + 0.34 * depth else "broadleaf"
    return "broadleaf" if chance < 0.78 else "oak"


def grown_to(kind: str, scale: float, depth: float = 0.0) -> tuple[float, float]:
    """How wide and how high a tree of this kind is, where a plain one would have this share of its usual size."""
    tree = KINDS[kind]
    age: Age = "young" if scale < 0.60 else "old" if scale > 1.22 else "grown"
    # Never so large or small that the studio takes it for one of another age.
    usual, least, most = {"young": (0.52, 0.84, 1.12), "grown": (0.95, 0.84, 1.06), "old": (1.5, 0.96, 1.12)}[age]
    share = min(most, max(least, 1 + (scale / usual - 1) * 0.5))
    width, height = tree.size(age)
    # Between others a tree goes up for the light and not out. An old one was there before them.
    return width * share * (1 if age == "old" else 1 - 0.24 * min(1.0, max(0.0, depth))), height * share
