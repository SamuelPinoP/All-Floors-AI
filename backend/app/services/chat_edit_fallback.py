"""Conservative deterministic edits used when local inference cannot answer simply."""

from __future__ import annotations

import re
from typing import Any

from app.engines.blockout import PROP_DIMS, TREES
from app.services.atmosphere import BUILTIN_PRESETS
from app.services.music import music_wanted
from app.services.sound_mix import sound_wanted
from app.services.swimming import swimming_wanted
from app.services.enemy_words import Wanted, changed, enemy_added, enemy_wanted
from app.services.play_words import ally_wanted, does_wanted, loose_wanted, named, piece, pieces_wanted, stack_wanted
from app.services.scene_edits import MAX_SELECTED_OBJECTS, PLAIN_COLOR, SceneEditBatch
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
    **{word: ("weather", word) for word in ("clear", "overcast", "foggy", "rain", "storm", "snow")},
    "rainy": ("weather", "rain"), "stormy": ("weather", "storm"), "snowy": ("weather", "snow"),
    **{word: ("time_of_day", word) for word in ("dawn", "day", "dusk", "night")},
    "sunrise": ("time_of_day", "dawn"), "sunset": ("time_of_day", "dusk"),
}
# ``placing`` finds the real place.
NOWHERE = (0, 0, 0)
_COUNTS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10,
}
# What each thing may be called, its kind, its size and its color.
# The paint of a car when nobody names one.
CAR_PAINT = "#a94438"
_THINGS: dict[str, tuple[str, tuple[float, float, float], str]] = {
    "streetlight": ("streetlight", PROP_DIMS["streetlight"], "#4b535e"),
    "car": ("vehicle", PROP_DIMS["vehicle"], CAR_PAINT),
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


def _add_things(match: re.Match[str]) -> SceneEditBatch | None:
    """A few everyday things."""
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
    return SceneEditBatch.model_validate({"commands": [{
        "type": "add_object", "kind": kind, "label": found.capitalize(), "color": color, "position": NOWHERE,
        **({"size": size} if kind != "person" else {}),
        **({"species": found} if kind == "tree" else {}),
    }] * count})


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


def _enemies(wanted: Wanted, objects: list[dict[str, Any]], selected_object_id: str | None) -> SceneEditBatch | None:
    """Makes enemies of some objects, changes those that are, or lets them be. None when it's about something else."""
    one = _target_object(wanted.target, objects, selected_object_id)
    chosen = [one] if one else named(wanted.target, objects)
    parts = {obj["id"]: obj.get("parts") or {} for obj in chosen}
    # "Make the crate fly" is about an enemy only where the crate is one. Words that weren't understood go to the AI.
    if not chosen or len(chosen) > MAX_SELECTED_OBJECTS or wanted.left or (
            not wanted.becomes and not all("foe" in each for each in parts.values())):
        return None
    also = wanted.becomes is False and wanted.also
    commands = []
    for each, now in parts.items():
        # Nobody is an enemy and a friend, and what comes for the player isn't a door or something to pick up as well.
        rest = {name: part for name, part in now.items() if name not in ("foe", "ally", "motion", "body", "item")} \
            if wanted.becomes else {name: part for name, part in now.items() if name != "foe"}
        if wanted.becomes is not None:
            rest["foe"] = changed(now.get("foe") or {}, wanted.change, also=also)
        if wanted.change or wanted.becomes is not False:
            commands.append({"type": "set_parts", "object_ids": [each], "parts": rest or None})
        if wanted.glow:
            commands.append({"type": "update_object", "object_id": each, "glow": wanted.glow})
    return SceneEditBatch.model_validate({"commands": commands})


def _added(plain: str, how: str) -> SceneEditBatch | None:
    """New enemies: what the sentence adds without them being any, and how they attack. None when that isn't known."""
    wanted, things = pieces_wanted(plain), _ADD_THINGS.fullmatch(plain)
    if wanted:
        name, count, _ = wanted
        entry = piece(name)
        add = {"type": "add_object", "kind": entry["prop_kind"], "label": entry["label"], "size": entry["size"],
               "color": entry["recipe"]["materials"]["body"], "position": NOWHERE}
        commands = [add] * count
    elif batch := _add_things(things) if things else None:
        commands = [command.model_dump(mode="json", exclude_none=True) for command in batch.commands]
    else:
        return None
    return SceneEditBatch.model_validate({"commands": [
        command | {"behaviour": "enemy", "text": how[:240]} for command in commands]})


def _in_play(
    text: str, project: dict[str, Any], objects: list[dict[str, Any]], selected_object_id: str | None
) -> SceneEditBatch | None:
    """Things for a game, and what things do in it: "add five coins", "make the crate spin"."""
    stack = stack_wanted(text)
    if stack:
        name, places = stack
        width, height, _ = piece(name)["size"]
        # Where each stands next to the others. The whole stack gets its place later.
        return SceneEditBatch.model_validate({"commands": [
            {"type": "add_asset_instance", "asset_id": f"piece_{name}",
             "position": [round(side * (width + 0.02), 3), round(level * height, 3), 0]}
            for side, level in places]})
    loose = loose_wanted(text)
    wanted = (*loose, None) if loose else pieces_wanted(text)
    if wanted:
        name, count, said = wanted
        if said:
            entry = piece(name)
            return SceneEditBatch.model_validate({"commands": [{
                "type": "add_object", "kind": entry["prop_kind"], "label": said[:24], "size": entry["size"],
                "color": entry["recipe"]["materials"]["body"], "text": said, "position": NOWHERE}] * count})
        return SceneEditBatch.model_validate({"commands": [
            {"type": "add_asset_instance", "asset_id": f"piece_{name}", "position": NOWHERE}] * count})
    if (enemy := enemy_wanted(text)) and (made := _enemies(enemy, objects, selected_object_id)):
        return made
    if added := enemy_added(text):
        return _added(*added)
    if side := ally_wanted(text):
        who = _target_object(side[0], objects, selected_object_id)
        if who and who.get("kind") == "person":
            parts = {name: part for name, part in (who.get("parts") or {}).items() if name != "ally"}
            if side[1]:
                parts["ally"] = {**((who.get("parts") or {}).get("ally") or {}), "stays": side[1]}
            return SceneEditBatch.model_validate({"commands": [
                {"type": "set_parts", "object_ids": [who["id"]], "parts": parts or None}]})
    does = does_wanted(text)
    if not does:
        return None
    target, behaviour, said, other = does
    one = _target_object(target, objects, selected_object_id)
    chosen = [one] if one else named(target, objects)
    works = _target_object(other, objects, None) if other else None
    if not chosen or len(chosen) > MAX_SELECTED_OBJECTS or (other and not works):
        return None
    return SceneEditBatch.model_validate({"commands": [{
        "type": "give_behaviour", "object_ids": [obj["id"] for obj in chosen], "behaviour": behaviour,
        **({"text": said} if said else {}), **({"target": works["id"]} if works else {}),
    }]})


def sound_edit(message: str) -> SceneEditBatch | None:
    """What a sentence asks of the sounds, the music and how people swim, or None when it isn't about them."""
    text = message.strip().rstrip(" .!?")
    change = swimming_wanted(text) or sound_wanted(text)
    if change is None and (music := music_wanted(text)):
        change = {"type": "set_music", "piece": music[0]}
    return SceneEditBatch.model_validate({"commands": [change]}) if change else None


def deterministic_edit(
    message: str,
    project: dict[str, Any],
    selected_object_id: str | None,
    *,
    sure: bool = False,
) -> SceneEditBatch | None:
    """Recognize a small, unambiguous set of edit phrases; return None rather than guess.

    ``sure`` leaves out the ones that may have more in them than was read. The local AI reads those."""
    text = message.strip().rstrip(" .!?")
    objects = _scene_objects(project)

    if heard := sound_edit(message):
        return heard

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
                "type": "add_asset_instance", "asset_id": matches[0]["id"], "position": NOWHERE,
            }]})
        return None

    in_play = _in_play(text, project, objects, selected_object_id)
    if in_play:
        return in_play
    if sure:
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
            parse_footprint(footprint)
        except UnitParseError:
            return None
        command = {
            "type": "add_object",
            "kind": "building",
            "label": f"{style.title()} building",
            "position": NOWHERE,
            "height": height,
            "footprint": footprint,
            "style": style,
            "color": COLORS.get(color_name, "#d8d6d1"),
        }
        return SceneEditBatch.model_validate({"commands": [command]})

    things = _ADD_THINGS.fullmatch(text)
    if things:
        return _add_things(things)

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
