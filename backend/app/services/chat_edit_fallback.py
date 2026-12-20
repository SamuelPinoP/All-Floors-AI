"""Conservative deterministic edits used when local inference cannot answer simply."""

from __future__ import annotations

import re
from typing import Any

from app.services.atmosphere import BUILTIN_PRESETS
from app.services.scene_edits import SceneEditBatch

COLORS = {
    "beige": "#d8c9a7",
    "blue": "#3978bd",
    "brown": "#8a5b3d",
    "gray": "#858b91",
    "green": "#4d8b58",
    "grey": "#858b91",
    "orange": "#cf7a37",
    "pink": "#d985a6",
    "red": "#ba4545",
    "teal": "#328d8e",
    "white": "#f2f0e8",
    "yellow": "#d7b849",
}

_UNIT = r"(?:feet|foot|ft|metres?|meters?|m|centimetres?|centimeters?|cm|stories|story|floors?)"
_HEIGHT = re.compile(rf"\b(?P<value>\d+(?:\.\d+)?\s*{_UNIT})\s+(?:tall|high)\b", re.I)
_FOOTPRINT = re.compile(
    r"\b(?P<value>\d+(?:\.\d+)?\s*(?:feet|foot|ft|metres?|meters?|m|centimetres?|centimeters?|cm)"
    r"\s+(?:by|x)\s+\d+(?:\.\d+)?\s*(?:feet|foot|ft|metres?|meters?|m|centimetres?|centimeters?|cm))\b",
    re.I,
)
_ADD_BUILDING = re.compile(
    r"\b(?:add|create|place)\s+(?:(?:a|an)\s+)?"
    r"(?P<style>modern|classic|industrial|futuristic)?\s*"
    r"(?:building|house|home|office)\b(?P<details>.*)$",
    re.I,
)
_COLOR_PHRASE = re.compile(
    r"\b(?:make|paint|change)\s+(?P<target>.+?)\s+"
    r"(?:(?:walls?|color|colour)\s+)?(?:to\s+)?(?P<color>[a-z]+)\s*$",
    re.I,
)
_TWICE_HEIGHT = re.compile(r"\b(?:make|set)\s+(?P<target>.+?)\s+twice\s+as\s+tall\b", re.I)
_EXPLICIT_HEIGHT = re.compile(
    rf"\b(?:make|set)\s+(?P<target>.+?)\s+(?:to\s+)?"
    rf"(?P<height>\d+(?:\.\d+)?\s*{_UNIT})\s+(?:tall|high)\b",
    re.I,
)


def _scene_objects(project: dict[str, Any]) -> list[dict[str, Any]]:
    return list((project.get("preview") or {}).get("objects") or [])


def _target_object(
    target: str,
    objects: list[dict[str, Any]],
    selected_object_id: str | None,
) -> dict[str, Any] | None:
    normalized = target.strip().casefold().strip(" .,!?\"'")
    if normalized in {
        "it", "this", "that", "selected object", "selected building", "selected tree",
        "the selected object", "the selected building", "the selected tree",
    }:
        return next((obj for obj in objects if obj.get("id") == selected_object_id), None)
    matches = [
        obj for obj in objects
        if str(obj.get("label", "")).casefold() == normalized
        or str(obj.get("label", "")).casefold() in normalized
    ]
    return matches[0] if len(matches) == 1 else None


def deterministic_edit(
    message: str,
    project: dict[str, Any],
    selected_object_id: str | None,
) -> SceneEditBatch | None:
    """Recognize a small, unambiguous set of edit phrases; return None rather than guess."""
    text = message.strip().rstrip(" .!?")
    objects = _scene_objects(project)

    preset = re.fullmatch(r"(?:please\s+)?(?:apply|use|load)\s+(?:the\s+)?(.+?)(?:\s+preset)?", text, re.I)
    if preset:
        names = [*BUILTIN_PRESETS, *((project.get("preview") or {}).get("atmosphere_presets") or {})]
        matches = [name for name in names if name.casefold() == preset.group(1).strip().casefold()]
        if matches:
            return SceneEditBatch.model_validate({
                "commands": [{"type": "apply_atmosphere_preset", "name": matches[0]}]
            })

    weather = re.fullmatch(r"(?:make it|set weather to)\s+(clear|overcast|foggy|rainy|rain)", text, re.I)
    if weather:
        value = weather.group(1).casefold()
        return SceneEditBatch.model_validate({"commands": [{
            "type": "set_lighting", "weather": "rain" if value == "rainy" else value,
        }]})

    duplicate = re.fullmatch(r"(?:please\s+)?(?:duplicate|copy)\s+(?:the\s+)?(.+)", text, re.I)
    if duplicate:
        obj = _target_object(duplicate.group(1), objects, selected_object_id)
        if obj:
            x, y, z = obj["position"]
            return SceneEditBatch.model_validate({"commands": [{
                "type": "duplicate_object", "object_id": obj["id"],
                "position": [x + obj["size"][0] + 1, y, z],
            }]})
        return None

    place = re.fullmatch(r"(?:place|add)\s+(?:a\s+)?(?:library\s+)?asset\s+(.+)", text, re.I)
    if place:
        label = place.group(1).strip().casefold()
        matches = [entry for entry in (project.get("asset_library") or {}).values()
                   if entry["label"].casefold() == label or entry["id"].casefold() == label]
        if len(matches) == 1:
            return SceneEditBatch.model_validate({"commands": [{
                "type": "add_asset_instance", "asset_id": matches[0]["id"], "position": [0, 0, 0],
            }]})
        return None

    add = _ADD_BUILDING.search(text)
    if add:
        details = add.group("details")
        height_match = _HEIGHT.search(details)
        footprint_match = _FOOTPRINT.search(details)
        wall_match = re.search(r"\bwith\s+(?P<color>[a-z]+)\s+walls?\b", details, re.I)
        color_name = wall_match.group("color").casefold() if wall_match else ""
        if wall_match and color_name not in COLORS:
            return None
        height = height_match.group("value") if height_match else "3 stories"
        footprint = footprint_match.group("value") if footprint_match else "10 by 10 m"
        style = (add.group("style") or "modern").casefold()
        command = {
            "type": "add_object",
            "kind": "building",
            "label": f"{style.title()} building",
            "position": [0, 0, 0],
            "height": height,
            "footprint": footprint,
            "style": style,
            "color": COLORS.get(color_name, "#d8d6d1"),
        }
        return SceneEditBatch.model_validate({"commands": [command]})

    delete = re.fullmatch(r"(?:please\s+)?(?:remove|delete)\s+(?:the\s+)?(?P<target>.+?)\s*[.!]?", text, re.I)
    if delete:
        target = delete.group("target").strip()
        if target.casefold() in {"all trees", "all of the trees"}:
            return SceneEditBatch.model_validate({"commands": [{"type": "delete_objects", "kind": "tree"}]})
        obj = _target_object(target, objects, selected_object_id)
        if obj:
            return SceneEditBatch.model_validate(
                {"commands": [{"type": "delete_objects", "object_ids": [obj["id"]]}]}
            )
        return None

    twice = _TWICE_HEIGHT.search(text)
    explicit = _EXPLICIT_HEIGHT.search(text)
    if twice or explicit:
        match = twice or explicit
        assert match is not None
        obj = _target_object(match.group("target"), objects, selected_object_id)
        if obj is None or obj.get("kind") != "building":
            return None
        height = f"{float(obj['size'][1]) * 2:g} m" if twice else explicit.group("height")
        return SceneEditBatch.model_validate(
            {
                "commands": [
                    {"type": "update_object", "object_id": obj["id"], "height": height}
                ]
            }
        )

    color = _COLOR_PHRASE.search(text)
    if color and color.group("color").casefold() in COLORS:
        obj = _target_object(color.group("target"), objects, selected_object_id)
        if obj:
            return SceneEditBatch.model_validate(
                {
                    "commands": [
                        {
                            "type": "update_object",
                            "object_id": obj["id"],
                            "color": COLORS[color.group("color").casefold()],
                        }
                    ]
                }
            )
    return None
