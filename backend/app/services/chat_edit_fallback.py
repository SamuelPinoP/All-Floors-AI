"""Conservative deterministic edits used when local inference cannot answer simply."""

from __future__ import annotations

import math
import re
from itertools import pairwise
from typing import Any

from app.engines.blockout import PROP_DIMS, TREES
from app.services.atmosphere import BUILTIN_PRESETS
from app.services.foliage import ground
from app.services.scene_edits import PLAIN_COLOR, SceneEditBatch
from app.units import UnitParseError, parse_footprint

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
_ADD_THINGS = re.compile(
    r"(?:please\s+)?(?:add|place|put)\s+(?:(?P<count>[a-z]+|\d+)\s+)?(?P<name>[a-z][a-z -]*)", re.I
)
_SET_SKY = re.compile(
    r"(?:please\s+)?(?:make it|set (?:the )?(?:weather|lighting|light|time|sky) to)\s+([a-z]+)", re.I
)
_SKIES = {
    **{word: ("weather", word) for word in ("clear", "overcast", "foggy", "rain")}, "rainy": ("weather", "rain"),
    **{word: ("time_of_day", word) for word in ("dawn", "day", "dusk", "night")},
    "sunrise": ("time_of_day", "dawn"), "sunset": ("time_of_day", "dusk"),
}
_COUNTS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10,
}
# What each thing may be called, its kind, its size and its color.
_THINGS: dict[str, tuple[str, tuple[float, float, float], str]] = {
    "streetlight": ("streetlight", PROP_DIMS["streetlight"], "#4b535e"),
    "car": ("vehicle", PROP_DIMS["vehicle"], "#a94438"),
    "bench": ("bench", PROP_DIMS["bench"], "#8a5b3d"),
    "planter": ("planter", PROP_DIMS["planter"], "#b98c6a"),
    "crate": ("crate", PROP_DIMS["crate"], "#a47a4c"),
    "vending machine": ("vending_machine", PROP_DIMS["vending_machine"], "#ba4545"),
    "neon sign": ("neon_sign", PROP_DIMS["neon_sign"], "#4fd8ff"),
    "billboard": ("billboard", PROP_DIMS["billboard"], "#d8d6d1"),
    "person": ("person", (0.55, 1.72, 0.4), PLAIN_COLOR),
    **{name: ("tree", (TREES[name][0], TREES[name][1], TREES[name][0]), TREES[name][2]) for name in ("pine", "palm")},
}
_OTHER_NAMES = {"street light": "streetlight", "lamp": "streetlight", "lamp post": "streetlight", "vehicle": "car",
                "pine tree": "pine", "palm tree": "palm",
                "people": "person", "villager": "person", "townspeople": "person"}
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


def _open_spot(
    project: dict[str, Any], width: float, depth: float, selected_object_id: str | None
) -> tuple[float, float]:
    """The nearest dry, free ground to what is selected, or else to the middle of the built-up part."""
    preview, objects = project.get("preview") or {}, _scene_objects(project)
    terrain = preview["terrain"]
    beside = next((obj for obj in objects if obj["id"] == selected_object_id), None) or min(
        (obj for obj in objects if obj["kind"] == "building"),
        key=lambda obj: math.hypot(obj["position"][0], obj["position"][2]), default=None)
    x0, z0 = (beside["position"][0], beside["position"][2]) if beside else (0.0, 0.0)
    reach, edge = math.hypot(width, depth) / 2, terrain["size_m"] / 2
    taken = [(obj["position"][0], obj["position"][2], math.hypot(obj["size"][0], obj["size"][2]) / 2)
             for obj in objects]
    for road in [*(preview.get("roads") or []), *(preview.get("rivers") or [])]:
        for (ax, _, az), (bx, _, bz) in pairwise(road["points"]):
            steps = max(1, math.ceil(math.hypot(bx - ax, bz - az) / 4))
            taken += [(ax + (bx - ax) * i / steps, az + (bz - az) * i / steps, road["width_m"] / 2)
                      for i in range(steps + 1)]
    for ring in range(60):
        for turn in range(max(1, ring * 6)):
            angle = turn * math.tau / max(1, ring * 6) + 0.4
            x, z = x0 + math.cos(angle) * ring * 3, z0 + math.sin(angle) * ring * 3
            if max(abs(x), abs(z)) + reach > edge:
                continue
            if any(math.hypot(x - ox, z - oz) < reach + radius + 0.5 for ox, oz, radius in taken):
                continue
            if ground(terrain, x, z)[0] > terrain["water_level_m"] + 0.3:
                return round(x, 2), round(z, 2)
    return round(x0, 2), round(z0, 2)


def _on_ground(project: dict[str, Any], x: float, z: float) -> list[float]:
    return [round(x, 2), round(ground(project["preview"]["terrain"], x, z)[0], 2), round(z, 2)]


def _add_things(
    match: re.Match[str], project: dict[str, Any], selected_object_id: str | None
) -> SceneEditBatch | None:
    """Put a few everyday things in a row, on open ground."""
    said = (match.group("count") or "").casefold()
    count = int(said) if said.isdigit() else _COUNTS.get(said)
    name = match.group("name").strip().casefold()
    if count is None:
        name, count = f"{said} {name}".strip(), 1
    names = [name, name.removesuffix("s"), name.removesuffix("es")]
    found = next((item for item in (_OTHER_NAMES.get(item, item) for item in names) if item in _THINGS), None)
    if found is None or not 1 <= count <= 20:
        return None
    kind, size, color = _THINGS[found]
    gap = max(size[0], size[2]) + (1 if kind == "person" else 3)
    x, z = _open_spot(project, gap * (count - 1) + size[0], size[2], selected_object_id)
    return SceneEditBatch.model_validate({"commands": [{
        "type": "add_object", "kind": kind, "label": found.capitalize(), "color": color,
        **({"size": size} if kind != "person" else {}),
        "position": _on_ground(project, x + (index - (count - 1) / 2) * gap, z),
        **({"species": found} if kind == "tree" else {}),
    } for index in range(count)]})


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

    sky = _SET_SKY.fullmatch(text)
    if sky and sky.group(1).casefold() in _SKIES:
        field, value = _SKIES[sky.group(1).casefold()]
        return SceneEditBatch.model_validate({"commands": [{"type": "set_lighting", field: value}]})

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
        try:
            width, depth = parse_footprint(footprint)
        except UnitParseError:
            return None
        spot = _on_ground(project, *_open_spot(project, width, depth, selected_object_id))
        command = {
            "type": "add_object",
            "kind": "building",
            "label": f"{style.title()} building",
            "position": spot,
            "height": height,
            "footprint": footprint,
            "style": style,
            "color": COLORS.get(color_name, "#d8d6d1"),
        }
        return SceneEditBatch.model_validate({"commands": [command]})

    things = _ADD_THINGS.fullmatch(text)
    if things:
        return _add_things(things, project, selected_object_id)

    delete = re.fullmatch(r"(?:please\s+)?(?:remove|delete)\s+(?:the\s+)?(?P<target>.+?)\s*[.!]?", text, re.I)
    if delete:
        target = delete.group("target").strip()
        if re.fullmatch(r"(?:all\s+(?:of\s+)?(?:the\s+)?)?trees", target, re.I):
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
