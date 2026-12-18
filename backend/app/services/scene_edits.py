"""Validated, replayable scene edit commands for Milestone 4 (#21)."""

from __future__ import annotations

import copy
import json
import math
import uuid
from collections import Counter
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.engines.assets import decorate_assets
from app.engines.blockout import MAX_OBJECTS
from app.schemas import EnvironmentBlueprint, HEX_COLOR, TerrainPreset, TimeOfDay, Weather

MAX_COMMANDS_PER_BATCH = 50
MAX_PERSISTED_OBJECT_EDITS = 500
MAX_SELECTED_OBJECTS = 100

Axis = Annotated[float, Field(ge=-2000, le=2000, allow_inf_nan=False)]
Vec3 = tuple[Axis, Axis, Axis]
SizeAxis = Annotated[float, Field(gt=0, le=260, allow_inf_nan=False)]
Size3 = tuple[SizeAxis, SizeAxis, SizeAxis]
Angle = Annotated[float, Field(ge=-math.tau, le=math.tau, allow_inf_nan=False)]
ObjectKind = Literal[
    "building", "tree", "streetlight", "vehicle", "neon_sign", "billboard", "bench",
    "planter", "crate", "vending_machine", "dumpster", "antenna", "prop",
]
EditableKind = Literal[
    "building", "tree", "streetlight", "vehicle", "neon_sign", "billboard", "bench",
    "planter", "crate", "vending_machine", "dumpster", "antenna",
]


class EditModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _clean_text(value: str | None, field: str, limit: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field} cannot be blank.")
    if len(cleaned) > limit:
        raise ValueError(f"{field} must be {limit} characters or fewer.")
    return cleaned


def _color(value: str) -> str:
    cleaned = value.strip()
    if not HEX_COLOR.fullmatch(cleaned):
        raise ValueError("color must be a six-digit hex value such as #57c7ff.")
    return cleaned.lower()


class ObjectArea(EditModel):
    minimum: Vec3
    maximum: Vec3

    @model_validator(mode="after")
    def _ordered_bounds(self) -> "ObjectArea":
        if any(low > high for low, high in zip(self.minimum, self.maximum, strict=True)):
            raise ValueError("area minimum must be less than or equal to its maximum on every axis.")
        return self


class AddObject(EditModel):
    type: Literal["add_object"]
    kind: EditableKind
    label: str = Field(min_length=1, max_length=80)
    position: Vec3
    size: Size3
    color: str = "#d8d6d1"
    rotation_y: Angle = 0
    species: Literal["pine", "broadleaf", "palm", "dead"] | None = None

    @field_validator("label")
    @classmethod
    def _label(cls, value: str) -> str:
        cleaned = _clean_text(value, "label", 80)
        assert cleaned is not None
        return cleaned

    @field_validator("color")
    @classmethod
    def _valid_color(cls, value: str) -> str:
        return _color(value)

    @model_validator(mode="after")
    def _species_only_for_tree(self) -> "AddObject":
        if self.species is not None and self.kind != "tree":
            raise ValueError("species is only valid when kind is tree.")
        return self


class UpdateObject(EditModel):
    type: Literal["update_object"]
    object_id: str = Field(min_length=1, max_length=80)
    label: str | None = Field(default=None, max_length=80)
    position: Vec3 | None = None
    size: Size3 | None = None
    rotation_y: Angle | None = None
    color: str | None = None

    @field_validator("object_id")
    @classmethod
    def _object_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("object_id cannot be blank.")
        return cleaned

    @field_validator("label")
    @classmethod
    def _label(cls, value: str | None) -> str | None:
        return _clean_text(value, "label", 80)

    @field_validator("color")
    @classmethod
    def _valid_color(cls, value: str | None) -> str | None:
        return _color(value) if value is not None else None

    @model_validator(mode="after")
    def _has_a_change(self) -> "UpdateObject":
        if all(
            value is None
            for value in (self.label, self.position, self.size, self.rotation_y, self.color)
        ):
            raise ValueError("update_object needs at least one field to change.")
        return self


class MoveObject(EditModel):
    type: Literal["move_object"]
    object_id: str = Field(min_length=1, max_length=80)
    position: Vec3
    rotation_y: Angle | None = None

    @field_validator("object_id")
    @classmethod
    def _object_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("object_id cannot be blank.")
        return cleaned


class DeleteObjects(EditModel):
    type: Literal["delete_objects"]
    object_ids: list[str] | None = Field(default=None, min_length=1, max_length=MAX_SELECTED_OBJECTS)
    kind: ObjectKind | None = None
    area: ObjectArea | None = None

    @field_validator("object_ids")
    @classmethod
    def _unique_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned = [item.strip() for item in value]
        if any(not item for item in cleaned):
            raise ValueError("object_ids cannot contain a blank ID.")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("object_ids cannot contain duplicates.")
        return cleaned

    @model_validator(mode="after")
    def _has_selector(self) -> "DeleteObjects":
        if self.object_ids is not None and (self.kind is not None or self.area is not None):
            raise ValueError("Use object_ids or a kind/area selector, not both.")
        if self.object_ids is None and self.kind is None and self.area is None:
            raise ValueError("delete_objects needs object_ids or a kind/area selector.")
        return self


class SetLighting(EditModel):
    type: Literal["set_lighting"]
    time_of_day: TimeOfDay | None = None
    weather: Weather | None = None
    fog: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    neon: bool | None = None

    @model_validator(mode="after")
    def _has_a_change(self) -> "SetLighting":
        if all(value is None for value in (self.time_of_day, self.weather, self.fog, self.neon)):
            raise ValueError("set_lighting needs at least one field to change.")
        return self


class SetTerrain(EditModel):
    type: Literal["set_terrain"]
    preset: TerrainPreset | None = None
    size_m: float | None = Field(default=None, ge=100, le=2000, allow_inf_nan=False)
    relief_m: float | None = Field(default=None, ge=4, le=450, allow_inf_nan=False)
    water_coverage: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    roughness: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)

    @model_validator(mode="after")
    def _has_a_change(self) -> "SetTerrain":
        if all(
            value is None
            for value in (self.preset, self.size_m, self.relief_m, self.water_coverage, self.roughness)
        ):
            raise ValueError("set_terrain needs at least one field to change.")
        return self


SceneEditCommand = Annotated[
    AddObject | UpdateObject | MoveObject | DeleteObjects | SetLighting | SetTerrain,
    Field(discriminator="type"),
]


class SceneEditBatch(EditModel):
    commands: list[SceneEditCommand] = Field(min_length=1, max_length=MAX_COMMANDS_PER_BATCH)


class SceneEditError(ValueError):
    """A validly shaped edit command cannot be applied to this scene."""


def apply_blueprint_settings(
    blueprint: EnvironmentBlueprint, commands: list[SceneEditCommand]
) -> tuple[EnvironmentBlueprint, list[dict[str, Any]]]:
    """Apply terrain and lighting changes to a copy of the validated blueprint."""
    payload = blueprint.model_dump()
    changes: list[dict[str, Any]] = []
    for command in commands:
        if isinstance(command, SetTerrain):
            fields = command.model_dump(exclude={"type"}, exclude_none=True)
            payload["terrain"].update(fields)
            changes.append({"type": command.type, "values": fields})
        elif isinstance(command, SetLighting):
            fields = command.model_dump(exclude={"type"}, exclude_none=True)
            payload["lighting"].update(fields)
            changes.append({"type": command.type, "values": fields})
    try:
        return EnvironmentBlueprint.model_validate(payload), changes
    except Exception as exc:
        raise SceneEditError(f"The requested terrain or lighting values are invalid: {exc}.") from exc


def _object_index(objects: list[dict[str, Any]], object_id: str) -> int:
    for index, obj in enumerate(objects):
        if obj.get("id") == object_id:
            return index
    raise SceneEditError(f"Object {object_id!r} was not found in this scene.")


def _validate_bounds(
    blueprint: EnvironmentBlueprint, position: tuple[float, float, float], size: tuple[float, float, float]
) -> None:
    x, y, z = position
    width, height, depth = size
    half = blueprint.terrain.size_m / 2
    if abs(x) + width / 2 > half or abs(z) + depth / 2 > half:
        raise SceneEditError("The object footprint must fit inside the terrain bounds.")
    if y < -500 or y > 1000 or y + height > 1260:
        raise SceneEditError("Object height must keep its base between -500 m and 1,000 m.")


def _set_object_color(obj: dict[str, Any], color: str) -> None:
    obj["color"] = color
    materials = obj.setdefault("asset", {}).setdefault("materials", {})
    if obj.get("asset", {}).get("group") == "vegetation":
        for surface in ("trim", "glass", "glow"):
            materials[surface] = color
    else:
        materials["body"] = color


def _ensure_assets(blueprint: EnvironmentBlueprint, objects: list[dict[str, Any]]) -> None:
    missing = [obj for obj in objects if not obj.get("asset")]
    if missing:
        decorate_assets(blueprint, missing)


def _new_object(blueprint: EnvironmentBlueprint, command: AddObject) -> dict[str, Any]:
    position = tuple(command.position)
    size = tuple(command.size)
    _validate_bounds(blueprint, position, size)
    kind = command.kind
    category = (
        "Buildings" if kind == "building" else "Vegetation" if kind == "tree"
        else "Vehicles" if kind == "vehicle" else "Props"
    )
    object_kind = kind if kind in ("building", "tree", "streetlight", "vehicle") else "prop"
    obj: dict[str, Any] = {
        "id": f"edit_{uuid.uuid4().hex[:12]}",
        "label": command.label,
        "kind": object_kind,
        "category": category,
        "position": list(position),
        "size": list(size),
        "rotation_y": command.rotation_y,
        "color": command.color,
        "accent": blueprint.art_direction.accent_color,
        "emissive": 0.9 if blueprint.lighting.neon else 0.1,
        "detail": "Added by a scene edit.",
    }
    if object_kind == "prop":
        obj["prop_kind"] = kind
    elif kind == "tree":
        obj["species"] = command.species or (
            blueprint.vegetation.species if blueprint.vegetation.species != "mixed" else "pine"
        )
    decorate_assets(blueprint, [obj])
    _set_object_color(obj, command.color)
    return obj


def _kind_matches(obj: dict[str, Any], kind: str) -> bool:
    if kind == "prop":
        return obj.get("category") == "Props"
    return (obj.get("prop_kind") or obj.get("kind")) == kind


def _select_objects(objects: list[dict[str, Any]], command: DeleteObjects) -> list[str]:
    if command.object_ids is not None:
        present = {obj.get("id") for obj in objects}
        missing = [object_id for object_id in command.object_ids if object_id not in present]
        if missing:
            raise SceneEditError(f"Object {missing[0]!r} was not found in this scene.")
        return command.object_ids
    selected: list[str] = []
    for obj in objects:
        if command.kind is not None and not _kind_matches(obj, command.kind):
            continue
        if command.area is not None:
            position = obj.get("position") or ()
            if len(position) != 3 or any(
                value < low or value > high
                for value, low, high in zip(position, command.area.minimum, command.area.maximum, strict=True)
            ):
                continue
        selected.append(str(obj.get("id", "")))
    if not selected:
        raise SceneEditError("The delete selector did not match any objects.")
    if len(selected) > MAX_SELECTED_OBJECTS:
        raise SceneEditError(
            f"The delete selector matched {len(selected)} objects; narrow it to {MAX_SELECTED_OBJECTS} or fewer."
        )
    return selected


def _apply_update(
    blueprint: EnvironmentBlueprint,
    objects: list[dict[str, Any]],
    object_id: str,
    changes: dict[str, Any],
) -> None:
    obj = objects[_object_index(objects, object_id)]
    _ensure_assets(blueprint, [obj])
    position = tuple(changes.get("position", obj["position"]))
    size = tuple(changes.get("size", obj["size"]))
    _validate_bounds(blueprint, position, size)
    color = changes.get("color", obj.get("color"))
    for key in ("label", "position", "size", "rotation_y"):
        if key in changes:
            obj[key] = list(changes[key]) if key in ("position", "size") else changes[key]
    if "size" in changes:
        decorate_assets(blueprint, [obj])
    if "color" in changes or "size" in changes:
        _set_object_color(obj, color)


def apply_scene_edit_log(
    blueprint: EnvironmentBlueprint, preview: dict[str, Any], scene_edits: list[dict[str, Any]]
) -> dict[str, Any]:
    """Replay saved object edits over a freshly built preview."""
    result = copy.deepcopy(preview)
    objects = result.setdefault("objects", [])
    for edit in scene_edits:
        edit_type = edit.get("type")
        if edit_type == "add_object":
            obj = copy.deepcopy(edit.get("object"))
            if not isinstance(obj, dict) or not obj.get("id") or any(o.get("id") == obj["id"] for o in objects):
                raise SceneEditError("A saved add_object edit has an invalid or duplicate object ID.")
            _validate_bounds(blueprint, tuple(obj.get("position", ())), tuple(obj.get("size", ())))
            _ensure_assets(blueprint, [obj])
            objects.append(obj)
        elif edit_type == "update_object":
            _apply_update(blueprint, objects, str(edit.get("object_id", "")), edit.get("changes") or {})
        elif edit_type == "move_object":
            object_id = str(edit.get("object_id", ""))
            obj = objects[_object_index(objects, object_id)]
            position = tuple(edit.get("position", ()))
            size = tuple(obj.get("size", ()))
            _validate_bounds(blueprint, position, size)
            obj["position"] = list(position)
            if edit.get("rotation_y") is not None:
                obj["rotation_y"] = edit["rotation_y"]
        elif edit_type == "delete_objects":
            object_ids = set(edit.get("object_ids") or [])
            objects[:] = [obj for obj in objects if obj.get("id") not in object_ids]
        else:
            raise SceneEditError("A saved scene edit has an unknown command type; edit history cannot be replayed.")
    _refresh_preview_stats(result)
    return result


def apply_object_commands(
    blueprint: EnvironmentBlueprint,
    preview: dict[str, Any],
    commands: list[SceneEditCommand],
) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    """Apply object commands to a candidate preview and return replay log and user-facing changes."""
    result = copy.deepcopy(preview)
    objects = result.setdefault("objects", [])
    replay: list[dict[str, Any]] = []
    changes: list[dict[str, Any]] = []

    for command in commands:
        if isinstance(command, AddObject):
            if len(objects) >= MAX_OBJECTS:
                raise SceneEditError(f"A scene can contain at most {MAX_OBJECTS} objects.")
            obj = _new_object(blueprint, command)
            objects.append(obj)
            replay.append({"type": "add_object", "object": copy.deepcopy(obj)})
            changes.append({"type": command.type, "object_id": obj["id"], "label": obj["label"]})
        elif isinstance(command, UpdateObject):
            fields = command.model_dump(exclude={"type", "object_id"}, exclude_none=True)
            _apply_update(blueprint, objects, command.object_id, fields)
            replay.append({"type": "update_object", "object_id": command.object_id, "changes": fields})
            changes.append({"type": command.type, "object_id": command.object_id, "values": fields})
        elif isinstance(command, MoveObject):
            index = _object_index(objects, command.object_id)
            obj = objects[index]
            _ensure_assets(blueprint, [obj])
            position = tuple(command.position)
            _validate_bounds(blueprint, position, tuple(obj["size"]))
            before = obj["position"]
            obj["position"] = list(position)
            replay_op: dict[str, Any] = {
                "type": "move_object", "object_id": command.object_id, "position": list(position)
            }
            if command.rotation_y is not None:
                obj["rotation_y"] = command.rotation_y
                replay_op["rotation_y"] = command.rotation_y
            replay.append(replay_op)
            change: dict[str, Any] = {
                "type": command.type,
                "object_id": command.object_id,
                "from": before,
                "to": list(position),
            }
            if command.rotation_y is not None:
                change["rotation_y"] = command.rotation_y
            changes.append(change)
        elif isinstance(command, DeleteObjects):
            object_ids = _select_objects(objects, command)
            removed = {obj.get("id") for obj in objects if obj.get("id") in object_ids}
            objects[:] = [obj for obj in objects if obj.get("id") not in removed]
            replay.append({"type": "delete_objects", "object_ids": sorted(str(value) for value in removed)})
            changes.append({"type": command.type, "object_ids": sorted(str(value) for value in removed)})

    _refresh_preview_stats(result)
    return result, replay, changes


def _refresh_preview_stats(preview: dict[str, Any]) -> None:
    objects = preview.get("objects") or []
    stats = preview.setdefault("stats", {})
    counts = Counter(str(obj.get("category", "Props")) for obj in objects)
    stats["object_count"] = len(objects)
    stats["by_category"] = dict(sorted(counts.items()))

    used: Counter[str] = Counter()
    groups: Counter[str] = Counter()
    unique_meshes: set[str] = set()
    triangles = 0
    for obj in objects:
        asset = obj.get("asset") or {}
        archetype = str(asset.get("archetype") or "unknown")
        used[archetype] += 1
        groups[str(asset.get("group") or "prop")] += 1
        triangles += int(asset.get("triangles", 0) or 0)
        params = asset.get("params") or {}
        geometry_params = {key: value for key, value in params.items() if key != "seed"}
        unique_meshes.add(
            json.dumps(
                [archetype, [round(float(value), 3) for value in obj.get("size", [])], geometry_params,
                 asset.get("materials") or {}],
                sort_keys=True,
            )
        )

    assets = preview.setdefault("assets", {})
    assets.update(
        {
            "used_archetypes": len(used),
            "unique_meshes": len(unique_meshes),
            "triangles": triangles,
            "counts": dict(sorted(used.items())),
            "categories": dict(sorted(groups.items())),
        }
    )
    stats["asset_triangles"] = triangles
    stats["asset_archetypes"] = int(assets.get("archetypes", 0) or 0)
    stats["asset_unique_meshes"] = len(unique_meshes)
    stats["asset_categories"] = dict(sorted(groups.items()))
