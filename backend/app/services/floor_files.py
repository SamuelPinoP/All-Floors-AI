"""A master in a world file, with its floors: each is a world file of its own inside it (#359).

Nothing in a file is trusted here either. Every floor, and every version of one that the master was
made with, goes through the same reader as any world file, and gets a new name from what it holds.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services.floors import MOST_FLOORS, Floors, PlaceRequest, brought, content_of, version_of
from app.store import Store
from app.world_file import (
    WorldFileError,
    as_opened,
    read_beside,
    read_world,
    take_models,
    take_pictures,
    take_sounds,
    write_world,
)

# Versions that only an undo step needs are kept as well, newest first, up to this many.
MOST_VERSIONS = 60


class _Floor(BaseModel):
    model_config = ConfigDict(extra="ignore")

    file: str = Field(pattern=r"^floors/\d{1,3}\.allfloors$")
    number: int = Field(ge=1, le=999)
    place: PlaceRequest
    version: str | None = Field(default=None, max_length=40)


class _Version(BaseModel):
    model_config = ConfigDict(extra="ignore")

    file: str = Field(pattern=r"^versions/\d{1,3}\.allfloors$")
    id: str = Field(max_length=40)
    made: str = Field(max_length=40)


class _Family(BaseModel):
    model_config = ConfigDict(extra="ignore")

    floors: list[_Floor] = Field(default=[], max_length=MOST_FLOORS)
    versions: list[_Version] = Field(default=[], max_length=MOST_VERSIONS)


def _bring_ins(project: dict[str, Any]) -> list[dict[str, Any]]:
    """Every step that names a version, those that are undone or can be undone included. The current ones come first."""
    steps = list(brought(project.get("scene_edits") or []).values()) + list(project.get("scene_edits") or [])
    for entry in reversed((project.get("edit_history") or {}).get("entries") or []):
        steps += entry.get("edits") or []
    return [edit for edit in steps if isinstance(edit, dict) and edit.get("type") == "bring_floor"]


def save(
    store: Store, floors: Floors, project: dict[str, Any], picture: bytes | None, models: Path | None = None,
    sounds: Path | None = None, pictures: Path | None = None,
) -> bytes:
    """The world file of any world. That of a master holds its floors too."""
    beside: dict[str, bytes] = {}
    family: dict[str, list[dict[str, Any]]] = {"floors": [], "versions": []}
    lying = set()
    for floor in store.floors(project["id"]):
        own = store.get(floor["id"])
        if own is None or not own.get("preview"):
            continue
        place = dict(floor["place"])
        number, version = place.pop("number"), floors.version(floor["id"])
        name = f"floors/{len(family['floors']) + 1}.allfloors"
        beside[name] = write_world(own, store.picture(floor["id"]), models, sounds=sounds, pictures=pictures)
        family["floors"].append({"file": name, "number": number, "place": place, "version": version})
        lying.add(version)
    for edit in _bring_ins(project):
        version = edit["version"]
        if version in lying or len(family["versions"]) >= MOST_VERSIONS:
            continue
        lying.add(version)
        if content := store.kept_floor(version):
            name = f"versions/{len(family['versions']) + 1}.allfloors"
            beside[name] = write_world({"name": edit["name"], "preview": content}, None, models,
                                       sounds=sounds, pictures=pictures)
            family["versions"].append({"file": name, "id": version, "made": content["made"]})
    return write_world(project, picture, models, beside, family if beside else None, sounds, pictures)


def open_file(
    store: Store, raw: bytes, models: Path | None = None, sounds: Path | None = None, pictures: Path | None = None,
) -> dict[str, Any]:
    """A new project from a world file, and one more for each floor in it. Nothing that is there is replaced."""
    def reader(content: bytes) -> tuple[dict[str, Any], bytes | None]:
        world, small = read_world(content)
        if models:
            take_models(content, world, models)
        if sounds:
            take_sounds(content, world, sounds)
        if pictures:
            take_pictures(content, world, pictures)
        return world, small

    project, picture = reader(raw)
    steps = _bring_ins(project)
    told, read = read_beside(raw)
    try:
        family = _Family.model_validate(told or {})
    except ValidationError as exc:
        raise WorldFileError("This world file is damaged: its floors can't be read.") from exc
    named: dict[str, tuple[str, dict[str, Any]]] = {}
    maps = []
    for floor in family.floors:
        own, small = reader(read(floor.file))
        place = floor.place.model_dump() | {"number": floor.number, "size_m": own["preview"]["terrain"]["size_m"]}
        maps.append((own, small, place))
        if floor.version:
            content = content_of(own)
            named[floor.version] = version_of(content), content
    for item in family.versions:
        content = content_of(reader(read(item.file))[0]) | {"made": item.made}
        named.setdefault(item.id, (version_of(content), content))
    if all(edit.get("version") in named for edit in steps):
        for edit in steps:
            if edit["version"] in named:
                edit["version"], content = named[edit["version"]]
                edit["made"] = content["made"]
                store.keep_floor(edit["version"], content)
    else:
        # A part is missing, so the land can't be made again step by step. The world itself is whole.
        project = as_opened(project)
    master = store.add(project, picture)
    for own, small, place in maps:
        store.set_place(store.add(own, small)["id"], master["id"], place)
    return master

