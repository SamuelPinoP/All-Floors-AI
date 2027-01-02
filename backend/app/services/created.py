"""What people made or brought in, in any world, so that Add can offer it in every other one (#534).

An entry holds the whole look of a thing, so it outlives the world it was made in, and taking it out of
the list changes nothing in the worlds that use it.
"""

from __future__ import annotations

import copy
import hashlib
from typing import Any

from app.services.own_models import model_of

# How much is remembered. The oldest goes first.
MOST = 400
SOURCE = "Made by you"
# What makes a thing look and act the way it does. Its place in a world isn't part of it.
_LOOK = ("size", "color", "accent", "emissive", "prop_kind", "parts", "person", "foliage", "building", "wall",
         "window_grid")


def entry_of(project_id: str, thing: dict[str, Any]) -> dict[str, Any] | None:
    """One thing that stands in a world as an entry of the list, or None when nobody made it here."""
    if thing.get("library_asset_id") or not str(thing.get("id", "")).startswith("edit_"):
        return None
    if not (thing.get("asset") or thing.get("person")) or thing.get("kind") == "tree":
        return None
    name = hashlib.sha256(f"{project_id}/{thing['id']}".encode()).hexdigest()[:16]
    look = {key: copy.deepcopy(thing[key]) for key in _LOOK if thing.get(key) is not None}
    return look | {"id": f"made_{name}", "label": str(thing.get("label") or "Something")[:80], "source": SOURCE,
                   "license": "Yours", "kind": thing["kind"], "category": thing.get("category") or "Props",
                   "recipe": copy.deepcopy(thing.get("asset"))}


def after_edit(project_id: str, changes: list[dict[str, Any]], objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What an edit made or changed. Of many alike, such as the pieces of one long wall, only one is kept."""
    ids = {change.get("object_id") for change in changes
           if change.get("type") in ("add_object", "update_object", "duplicate_object", "replace_model")}
    entries: dict[str, dict[str, Any]] = {}
    for thing in objects:
        if thing["id"] in ids and (entry := entry_of(project_id, thing)):
            entries.setdefault(f"{entry['kind']} {entry['label']}", entry)
    return list(entries.values())


def in_world(project: dict[str, Any]) -> list[dict[str, Any]]:
    """All that was made or brought into a world from before there was a list."""
    objects = (project.get("preview") or {}).get("objects") or []
    made = after_edit(project["id"], [{"type": "add_object", "object_id": thing["id"]} for thing in objects], objects)
    return [*made, *(entry for entry in (project.get("asset_library") or {}).values() if brought(entry))]


def brought(entry: dict[str, Any]) -> bool:
    """Whether a library entry is a model of somebody's own, and not one of the steps that Undo needs."""
    recipe = entry.get("recipe") or {}
    own = model_of({"asset": recipe}) is not None or bool(recipe.get("custom_mesh"))
    return own and entry.get("source") != "Changed by you"


def instance(entry: dict[str, Any], position: list[float], rotation: float, object_id: str) -> dict[str, Any]:
    """One more of a thing that somebody made."""
    look = {key: copy.deepcopy(entry[key]) for key in _LOOK if entry.get(key) is not None}
    asset = {"asset": copy.deepcopy(entry["recipe"])} if entry.get("recipe") else {}
    return look | asset | {"id": object_id, "label": entry["label"], "kind": entry["kind"],
                           "category": entry["category"], "position": position, "rotation_y": rotation,
                           "library_asset_id": entry["id"], "detail": "Something you made."}
