"""Versions of a model: what stood there first, and what came back better from another program (#449).

An object keeps them in `versions`, each with everything that makes it look the way it does. One of them is what
stands there now. Its name, place, turn, group and what it does in Play belong to the object, not to a version.
"""

from __future__ import annotations

import copy
import math
import uuid
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

MOST = 12
# What stays the object's own, whichever version stands there.
OWN = ("id", "label", "position", "rotation_y", "group_id", "group_name", "parts", "versions", "version")


class NewModelVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    # The program that it was improved in.
    program: str = Field(default="", max_length=60)


def _look(thing: dict[str, Any]) -> dict[str, Any]:
    return {name: copy.deepcopy(value) for name, value in thing.items() if name not in OWN}


def _turned(offset: list[float], turn: float) -> list[float]:
    x, y, z = offset
    return [x * math.cos(turn) + z * math.sin(turn), y, z * math.cos(turn) - x * math.sin(turn)]


def _first(thing: dict[str, Any]) -> dict[str, Any]:
    brought = (thing.get("asset") or {}).get("archetype") == "own_model"
    return {"id": "first", "name": "Your model" if brought else "The studio's own", "look": _look(thing),
            "foot": [0, 0, 0]}


def _with_now(thing: dict[str, Any]) -> list[dict[str, Any]]:
    """The versions, all made larger or smaller as the object was since. The one that stands there has its new look."""
    versions, now = copy.deepcopy(thing.get("versions") or [_first(thing)]), thing.get("version", "first")
    was = next(item for item in versions if item["id"] == now)["look"]["size"]
    scale = [new / old for new, old in zip(thing["size"], was, strict=True)]
    for version in versions:
        version["foot"] = [round(value * by, 4) for value, by in zip(version["foot"], scale, strict=True)]
        size = [round(value * by, 4) for value, by in zip(version["look"]["size"], scale, strict=True)]
        version["look"] = _look(thing) if version["id"] == now else version["look"] | {"size": size}
    return versions


def new_id() -> str:
    return f"v{uuid.uuid4().hex[:10]}"


def add_version(before: dict[str, Any], after: dict[str, Any], new: NewModelVersion, which: str) -> None:
    """`after` is the object with its new model in place. The one before stays among its versions."""
    versions, now = _with_now(before), before.get("version", "first")
    if len(versions) >= MOST:
        raise ValueError(f"A model keeps up to {MOST} versions. Take one away first.")
    old = next(item for item in versions if item["id"] == now)
    moved = _turned([a - b for a, b in zip(after["position"], before["position"], strict=True)], -after["rotation_y"])
    after["versions"] = [*versions, {
        "id": which, **new.model_dump(), "made": datetime.now(UTC).isoformat(timespec="seconds"), "made_from": now,
        "look": _look(after), "foot": [round(a + b, 4) for a, b in zip(old["foot"], moved, strict=True)]}]
    after["version"] = which


def use_version(thing: dict[str, Any], which: str) -> dict[str, Any]:
    """The object with another of its versions in the same place, as large as it is now."""
    versions, now = _with_now(thing), thing.get("version", "first")
    new = next((item for item in versions if item["id"] == which), None)
    if new is None or len(versions) < 2:
        raise ValueError("This version is no longer in the list.")
    old = next(item for item in versions if item["id"] == now)
    foot = _turned([a - b for a, b in zip(new["foot"], old["foot"], strict=True)], thing["rotation_y"])
    return {name: thing[name] for name in OWN if name in thing} | copy.deepcopy(new["look"]) | {
        "position": [round(a + b, 4) for a, b in zip(thing["position"], foot, strict=True)],
        "versions": versions, "version": which}


def remove_version(thing: dict[str, Any], which: str) -> dict[str, Any]:
    versions = _with_now(thing)
    if which == "first":
        raise ValueError("The first version always stays.")
    if which == thing.get("version", "first"):
        raise ValueError("This version is the one that stands there. Choose another one first.")
    left = [item for item in versions if item["id"] != which]
    if len(left) == len(versions):
        raise ValueError("This version is no longer in the list.")
    rest = {name: value for name, value in thing.items() if name not in ("versions", "version")}
    # One alone is nothing to choose from.
    return rest | ({"versions": left, "version": thing.get("version", "first")} if len(left) > 1 else {})
