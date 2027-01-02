"""What the local AI gets to see of a world, so that its answer still fits.

The rules, the world, the conversation and the answer share one space of ``P2W_LLAMA_CTX`` tokens (#462).
A world has hundreds of things, so only those that a request is about are given with their numbers.
The rest is told in a line for each kind: what it is, how many, and where.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable, Collection, Iterable
from typing import Any

# What an answer may take, and what a second try adds: the first answer and what was wrong with it.
ANSWER, SECOND_TRY = 1200, 900
# The words that the model's own chat format puts around a message, and how far the estimate may be off.
AROUND = 120
# A world of this many things is given whole. Of a larger one, this many that matter are given even without room.
FEW = 12
# How many things nobody asked about are given with their numbers, and how common a thing may be to be one of them.
UNASKED, COMMON = 24, 8
# Lines for the rest, and how many where there is hardly any room. What is left after them goes into one line for
# each kind.
MOST_LINES, SPARE_LINES = 10, 8

# What people call things, next to what the studio calls them.
CALLED = {
    "building": (
        "house", "home", "cottage", "cabin", "shop", "tower", "church", "barn", "villa", "skyscraper"),
    "vehicle": ("car", "truck", "van", "bus", "taxi"),
    "streetlight": ("lamp", "light", "lantern", "lamppost"),
    "person": (
        "people", "man", "woman", "men", "women", "child", "children", "guy", "girl", "boy", "somebody", "everyone"),
    "tree": ("forest", "wood", "plant", "vegetation"),
}
WATER = frozenset((
    "river", "stream", "brook", "creek", "water", "bank", "shore", "lake", "pond", "waterfall", "bridge"))
SKY = frozenset((
    "sky", "sun", "light", "lighting", "time", "day", "night", "dawn", "dusk", "noon", "morning", "evening", "sunset",
    "sunrise", "weather", "rain", "snow", "fog", "mist", "cloud", "wind", "storm", "atmosphere", "exposure", "keyframe",
    "darker", "brighter"))
_IDLE = frozenset((
    "add", "all", "and", "are", "can", "change", "few", "for", "from", "give", "make", "more", "move", "near", "new",
    "next", "one", "place", "put", "remove", "some", "that", "the", "them", "there", "this", "three", "turn", "two",
    "want", "with", "you"))

_PIECES = re.compile(r"[^\W\d_]+|\d|_|[^\w\s]+|\n")


def tokens(text: str) -> int:
    """About how many tokens a text takes, without the model's own dictionary.

    Every digit is one, which is why numbers are dear. Measured against Qwen3-VL's own count: from 1% too few to
    4% too many for a world in JSON, and 16% too many for plain English.
    """
    return sum(
        1 if piece.isdigit() or piece in "_\n" else math.ceil(len(piece) / (6 if piece[0].isalpha() else 3))
        for piece in _PIECES.findall(text))


def as_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def meant(words: Collection[str]) -> set[str]:
    """The words of a request that can point at something, with what the studio calls it."""
    kept = {word for word in words if word not in _IDLE and len(word) > 2}
    return kept | {kind for kind, called in CALLED.items() if kept & {*called}}


def _plain(label: Any) -> str:
    """A label without the number that tells it from others like it."""
    return re.sub(r"[\s#_-]*\d+$", "", str(label or "")).strip() or str(label or "")


def _apart(a: dict[str, Any], places: list[tuple[float, float]]) -> float:
    x, _, z = a.get("position") or (0, 0, 0)
    return min((math.hypot(x - px, z - pz) for px, pz in places), default=0.0)


def choose(
    objects: list[dict[str, Any]], words: Callable[[str], set[str]], asked: set[str], pinned: Iterable[str | None],
    waters: list[tuple[float, float]], row: Callable[[dict[str, Any]], dict[str, Any]], room: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Rows with exact numbers for what a request points at, and lines for the rest of a world.

    ``pinned`` are the IDs that must be there: the selected thing first, then what the conversation was about.
    ``waters`` are points of the water that the request names. What lies near them comes first.
    """
    if len(objects) <= FEW:
        return [row(obj) for obj in objects], []
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for obj in objects:
        groups.setdefault((str(obj.get("kind") or "unknown"), _plain(obj.get("label"))), []).append(obj)

    def hits(key: tuple[str, str], one: dict[str, Any]) -> int:
        asset = one.get("asset") or {}
        about = " ".join(str(value or "") for value in (
            *key, one.get("prop_kind"), asset.get("archetype"), (asset.get("params") or {}).get("style")))
        return len(asked & words(about.replace("_", " ")))

    by_id = {obj.get("id"): obj for obj in objects}
    first = [by_id[one] for one in dict.fromkeys(pinned) if one in by_id]
    found = sorted(((hits(key, members[0]), len(members), members) for key, members in groups.items()),
                   key=lambda one: (-one[0], one[1]))
    # The rare things that a request names are where its many things are: "the trees by the cabin".
    places = waters + [(obj["position"][0], obj["position"][2]) for obj in first]
    places += [(obj["position"][0], obj["position"][2]) for score, count, members in found if score and count <= 3
               for obj in members]
    named = [
        obj for score, _, members in found if score for obj in sorted(members, key=lambda obj: _apart(obj, places))]
    rare = [obj for score, count, members in found if not score and count <= COMMON for obj in members]

    lines = 45 * min(MOST_LINES + 3, len(groups))
    rows: list[dict[str, Any]] = []
    taken, spent = set[Any](), 0
    for at, obj in enumerate([*first, *named, *rare]):
        if obj.get("id") in taken:
            continue
        if at >= len(first) + len(named) and len(rows) >= UNASKED:
            break
        made = row(obj)
        cost = tokens(as_json(made)) + 1
        if spent + cost > room - lines and len(rows) >= FEW:
            break
        rows.append(made)
        taken.add(obj.get("id"))
        spent += cost
    return rows, _lines(groups, taken, MOST_LINES if spent + lines <= room else SPARE_LINES)


def _lines(groups: dict[tuple[str, str], list[dict[str, Any]]], taken: set[Any], most: int) -> list[dict[str, Any]]:
    left = sorted(((key, rest) for key, members in groups.items()
                   if (rest := [obj for obj in members if obj.get("id") not in taken])), key=lambda one: -len(one[1]))
    told = [(kind, label, rest) for (kind, label), rest in left[:most]]
    others: dict[str, list[dict[str, Any]]] = {}
    for (kind, _), rest in left[most:]:
        others.setdefault(kind, []).extend(rest)
    told += [(kind, "others", rest) for kind, rest in others.items()]

    def span(rest: list[dict[str, Any]], axis: int) -> list[int]:
        values = [obj["position"][axis] for obj in rest if obj.get("position")]
        return [math.floor(min(values)), math.ceil(max(values))] if values else []

    return [{"label": label[:60], "kind": kind, "count": len(rest), "x": span(rest, 0), "z": span(rest, 2)}
            for kind, label, rest in told]
