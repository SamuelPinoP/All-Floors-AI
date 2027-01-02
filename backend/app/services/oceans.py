"""An ocean that comes into a world, changes or goes again, and what stands there with it (#550)."""

from __future__ import annotations

import copy
import math
from typing import Any

from app.engines import bridges, ocean
from app.engines.rivers import height_at
from app.schemas import EnvironmentBlueprint
from app.services.scene_edits import (
    MoveObject,
    SceneEditError,
    SetOcean,
    UpdateObject,
    apply_object_commands,
    apply_scene_edit_log,
    ocean_of,
)

Made = tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]


def has_one(edits: list[dict[str, Any]]) -> bool:
    """Whether the sea came in at some time, so that a change to it needs the world as it was before."""
    return any(edit.get("type") == "set_ocean" for edit in edits)


def sketch(
    preview: dict[str, Any], edits: list[dict[str, Any]], wish: SetOcean
) -> tuple[dict[str, Any], dict[str, Any]]:
    """A world with its first ocean, before anything is saved, and that ocean."""
    if preview.get("floors"):
        raise SceneEditError("A world that other maps lie in can't get an ocean yet.")
    result = copy.deepcopy(preview)
    own = {edit["object"]["id"] for edit in edits if edit.get("type") == "add_object"}
    made = _wanted(preview, None, own, wish)
    ocean.apply(result, made)
    return result, made


def _wanted(preview: dict[str, Any], now: dict[str, Any] | None, own: set[str], wish: SetOcean) -> dict[str, Any]:
    made = ocean.wanted(preview, now, own, side=wish.side, share=wish.share, island_m=wish.island_m,
                        gap_m=wish.gap_m, near=wish.near)
    if wish.island_m and not made["island"]:
        raise SceneEditError("There is no room for an island in this sea. Try a smaller one.")
    return made


def with_ocean(
    blueprint: EnvironmentBlueprint, preview: dict[str, Any], first: dict[str, Any] | None,
    edits: list[dict[str, Any]], wish: SetOcean,
) -> Made:
    """The world with the sea as somebody wants it, what to save, and what changed.

    ``first`` is the world before anyone changed it. It is only needed when an ocean came in before.
    """
    if first is None:
        if wish.remove:
            raise SceneEditError("This world has no ocean that was added. A sea it was made with is part of its land.")
        result, made = sketch(preview, edits, wish)
        return result, [{"type": "set_ocean", "ocean": made}], [_change(preview, result, made)]
    now = ocean_of(edits)
    if wish.remove and now is None:
        raise SceneEditError("The ocean is gone already.")
    before = next(i for i, edit in enumerate(edits) if edit.get("type") == "set_ocean")
    own = {edit["object"]["id"] for edit in edits[:before] if edit.get("type") == "add_object"}
    land = apply_scene_edit_log(blueprint, first, [edit for edit in edits if edit.get("type") != "set_ocean"])
    made = None if wish.remove else _wanted(land, now, own, wish)
    edit = {"type": "set_ocean", "ocean": made}
    result = apply_scene_edit_log(blueprint, first, [*edits, edit])
    later = {edit["object"]["id"] for edit in edits[before:] if edit.get("type") == "add_object"}
    result, moves, _ = apply_object_commands(blueprint, result, _followed(preview, result, now, made, later))
    return result, [edit, *moves], [_change(preview, result, made)]


def _change(before: dict[str, Any], after: dict[str, Any], made: dict[str, Any] | None) -> dict[str, Any]:
    left = {obj["id"] for obj in after["objects"]}
    gone = [obj["id"] for obj in before["objects"] if obj["id"] not in left]
    return {"type": "set_ocean", "ocean": made, "gone": len(gone)}


def _followed(
    old: dict[str, Any], new: dict[str, Any], was: dict[str, Any] | None, now: dict[str, Any] | None, later: set[str]
) -> list[Any]:
    """The edits that take what was added since the sea came in along with its island, and put it on the new ground."""
    there, here = (state["terrain"] for state in (old, new))
    island, moved = (was or {}).get("island"), (now or {}).get("island")

    def ground(terrain: dict[str, Any], x: float, z: float) -> float:
        return height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], x, z)

    follow: list[Any] = []
    for obj in new["objects"]:
        if obj["id"] not in later:
            continue
        x, y, z = obj["position"]
        if (obj.get("asset") or {}).get("archetype") == "bridge":
            led = island and math.dist((x, z), island["at"]) < obj["size"][0] / 2 + island["radius_m"]
            if led and moved and (span := bridges.from_island(new, moved, obj["size"][2])):
                fall = round(span.high - span.low, 2)
                material = obj["asset"]["params"]["material"]
                follow.append(UpdateObject(
                    type="update_object", object_id=obj["id"], **span.stands(), bridge={"fall": fall},
                    size=bridges.usual_size(material, span.long, fall, obj["size"][2])))
            continue
        to = (x, z)
        if island and moved and math.dist((x, z), island["at"]) < island["radius_m"] * 1.1:
            to = (x + moved["at"][0] - island["at"][0], z + moved["at"][1] - island["at"][1])
        up = ground(here, *to) - ground(there, x, z)
        if to != (x, z) or abs(up) > 0.02:
            follow.append(MoveObject(type="move_object", object_id=obj["id"],
                                     position=(round(to[0], 2), round(y + up, 2), round(to[1], 2))))
    return follow
