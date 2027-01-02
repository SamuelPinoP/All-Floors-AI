"""World files: one documented file that holds a whole world (docs/WORLD_FORMAT.md).

A `.allfloors` file is a ZIP. `world.json` describes the world in plain words and numbers, with its land,
pictures and imported shapes as files beside it. `studio.json` holds what only this studio needs to go on
editing: the plan, the undo steps and the chat. Another program can ignore it, or leave it out.

Nothing in a file is trusted. It is read in memory, never unpacked to disk, with limits on every size, and
checked before a project is made of it.
"""

from __future__ import annotations

import array
import base64
import hashlib
import io
import json
import re
import sys
import zipfile
import zlib
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app import __version__
from app.engines.people import Person
from app.schemas import EnvironmentBlueprint
from app.services.atmosphere import AtmosphereTrack
from app.services.foliage import WindSettings
from app.services.materials import MaterialSettings
from app.services import own_models, own_pictures, own_sounds
from app.services.own_models import inspect, models_in
from app.services.own_sounds import Kept, Take, kept_in
from app.services.sound_versions import Version
from app.services.parts import Parts as PlayParts
from app.services.parts import read_parts
from app.services.scene_edits import MAX_MASTER_OBJECTS
from app.services.spells import known_spells
from app.services.water_features import WaterFeature

FORMAT = "all-floors-world"
VERSION = 1
MAX_FILE_BYTES = 200_000_000
MAX_UNPACKED_BYTES = 600_000_000
MAX_ENTRIES = 5_000
PNG = "data:image/png;base64,"
# The provider of a world whose land the studio did not make, so it can't make it again either.
OPENED = "file"
# What the studio works out or remembers about a world. It goes to studio.json.
STUDIO_PREVIEW = ("version", "generator", "source", "stats", "assets", "stage_ms", "total_ms", "atmosphere_presets",
                  "views")
STUDIO_PROJECT = ("blueprint", "plan", "validation", "engine", "history", "scene_edits", "edit_history",
                  "chat_messages", "asset_library")
# Where the parts of a world lie in the studio's own scene, as (section, name there): name in the scene.
SECTIONS = {
    ("water", "surface"): "water", ("water", "rivers"): "rivers", ("water", "features"): "water_features",
    ("water", "hidden"): "hidden_water_ids", ("light", "day"): "lighting", ("light", "sky"): "atmosphere",
    ("light", "wind"): "wind",
}
PLAIN = ("theme", "art", "grass", "roads", "paths", "landmark", "spells", "music", "sound", "sound_versions",
         "swimming")
LOOK = ("color", "accent", "emissive", "neon")
PLANT = ("species", "foliage")
# Set by the studio for each object, and of no use to another program.
STUDIO_OBJECT = ("category", "detail", "prop_kind", "steep_site", "library_asset_id", "group_id", "group_name")


class WorldFileError(ValueError):
    """This file can't be opened. The message says why, in words for the person who chose it."""


# --------------------------------------------------------------- what a world.json may hold
Number = Annotated[float, Field(ge=-100_000, le=100_000, allow_inf_nan=False)]
Point = tuple[Number, Number, Number]
Size = Annotated[float, Field(gt=0, le=2_000, allow_inf_nan=False)]
Colour = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Id = Annotated[str, Field(min_length=1, max_length=80)]
Text = Annotated[str, Field(max_length=400)]
Inside = Annotated[str, Field(pattern=r"^[a-z]+/[A-Za-z0-9_-]+\.[a-z0-9]+$", max_length=120)]


class Open(BaseModel):
    """Newer versions may add fields. They are kept, not refused."""

    model_config = ConfigDict(extra="allow")


class Heights(Open):
    file: Inside
    decimals: int = Field(default=2, ge=0, le=6)


class Land(Open):
    size_m: float = Field(ge=10, le=10_000, allow_inf_nan=False)
    resolution: int = Field(ge=2, le=1_025)
    heights: Heights
    cover: dict[str, Inside] = Field(default={}, max_length=16)
    surface: Id | None = None
    water_level_m: Number = 0


class Line(Open):
    id: Id
    points: list[Point] = Field(max_length=5_000)
    width_m: float = Field(gt=0, le=2_000, allow_inf_nan=False)


class Shape(Open):
    archetype: str = Field(min_length=1, max_length=60, pattern=r"^[a-z0-9_]+$")
    params: dict[str, float | bool | str] = Field(default={}, max_length=60)
    materials: dict[str, Colour] = Field(default={}, max_length=16)
    mesh: Id | None = None

    @model_validator(mode="after")
    def _params_can_be_built(self) -> Shape:
        for name, value in self.params.items():
            if name != "seed" and isinstance(value, float) and not -1_000 <= value <= 1_000:
                raise ValueError(f"{name} is too large to build")
            if isinstance(value, str) and len(value) > 80:
                raise ValueError(f"{name} is too long")
        return self


class Look(Open):
    color: Colour = "#aab3c2"
    accent: Colour = "#78879b"
    emissive: float = Field(default=0, ge=0, le=20, allow_inf_nan=False)


class Surface(Open):
    surface: Id


class Somebody(Person):
    model_config = ConfigDict(extra="ignore")


class Parts(Open):
    shape: Shape | None = None
    person: Somebody | None = None
    look: Look | None = None
    surface: Surface | None = None


class Thing(Open):
    id: Id
    name: Text
    kind: str = Field(pattern=r"^[a-z_]{1,40}$")
    position: Point
    size: tuple[Size, Size, Size]
    turn: Number = 0
    parts: Parts = Parts()


class Mesh(Open):
    file: Inside


class Pictured(Open):
    pictures: dict[str, Inside] = Field(default={}, max_length=5)


class Water(Open):
    surface: dict[str, Any] | None = None
    rivers: list[Line] = Field(default=[], max_length=100)
    features: list[WaterFeature] = Field(default=[], max_length=64)
    hidden: list[Id] = Field(default=[], max_length=200)


class Day(Open):
    sky_top: Colour
    sky_horizon: Colour
    fog_color: Colour
    sun: Colour
    ambient: Colour
    direction: Point
    time_of_day: str = Field(max_length=20)
    weather: str = Field(max_length=20)


class Light(Open):
    day: Day | None = None
    sky: AtmosphereTrack | None = None
    wind: WindSettings | None = None


class Tune(Open):
    """The music that plays. A piece that this studio doesn't know stays silent."""

    piece: str = Field(pattern=r"^[a-z0-9_-]{1,40}$")
    volume: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    take: Take | None = None


class Swims(Open):
    """How people swim: times the usual speed, how many metres they dive, and how many seconds a breath lasts."""

    speed: float = Field(default=1, ge=0.25, le=4, allow_inf_nan=False)
    depth: float = Field(default=100, ge=0, le=100, allow_inf_nan=False)
    breath: float = Field(default=45, ge=5, le=600, allow_inf_nan=False)


class Heard(Open):
    """How loud and how high a kind of sound, or a single one, is next to how it came."""

    volume: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    pitch: float = Field(default=1, ge=0.5, le=2, allow_inf_nan=False)
    takes: list[Take] = Field(default=[], max_length=64)


class Recording(Kept):
    """A sound file beside world.json, and what is known about it."""

    file: str = Field(pattern=r"^sounds/" + own_sounds.NAME.pattern.removeprefix("^"))


class World(Open):
    format: str
    version: int
    name: str = Field(min_length=1, max_length=60)
    theme: str = Field(default="natural", max_length=40)
    land: Land
    water: Water = Water()
    light: Light = Light()
    music: Tune | None = None
    swimming: Swims | None = None
    sound: dict[str, Heard] = Field(default={}, max_length=80)
    sounds: list[Recording] = Field(default=[], max_length=500)
    # What came first and what came back better from another program, for each sound that has versions.
    sound_versions: dict[str, list[Version]] = Field(default={}, max_length=80)
    roads: list[Line] = Field(default=[], max_length=1_000)
    objects: list[Thing] = Field(default=[], max_length=MAX_MASTER_OBJECTS)
    surfaces: dict[Id, Pictured] = Field(default={}, max_length=MAX_MASTER_OBJECTS)
    shapes: dict[Id, Mesh] = Field(default={}, max_length=MAX_MASTER_OBJECTS)

    @model_validator(mode="after")
    def _names_are_there(self) -> World:
        ids = [item.id for item in self.objects]
        if len(set(ids)) != len(ids):
            raise ValueError("two objects have the same id")
        for item in self.objects:
            if item.parts.surface and item.parts.surface.surface not in self.surfaces:
                raise ValueError(f"the surface of {item.name} is missing")
            if item.parts.shape and item.parts.shape.mesh and item.parts.shape.mesh not in self.shapes:
                raise ValueError(f"the shape of {item.name} is missing")
        if self.land.surface and self.land.surface not in self.surfaces:
            raise ValueError("the surface of the land is missing")
        return self


# --------------------------------------------------------------- writing
class _Writer:
    """Collects the files that lie beside world.json. The same content is written once."""

    def __init__(self, pictures: Path | None = None) -> None:
        self.own = pictures
        self.files: dict[str, bytes] = {}
        self.surfaces: dict[str, dict[str, Any]] = {}
        self.shapes: dict[str, dict[str, Any]] = {}

    def surface(self, material: dict[str, Any]) -> str:
        name = "s" + _short(json.dumps(material, sort_keys=True).encode())
        if name not in self.surfaces:
            rest = {key: value for key, value in material.items() if key != "maps"}
            pictures = {}
            for channel, picture in (material.get("maps") or {}).items():
                if own := own_pictures.path_of(self.own or Path(), picture):
                    # One that got lost leaves the surface with the rest of its pictures.
                    if self.own and own.is_file():
                        pictures[channel] = f"surfaces/{picture}"
                        self.files[pictures[channel]] = own.read_bytes()
                    continue
                raw = base64.b64decode(picture.removeprefix(PNG))
                pictures[channel] = f"surfaces/{_short(raw)}.png"
                self.files[pictures[channel]] = raw
            self.surfaces[name] = rest | {"pictures": pictures}
        return name

    def shape(self, mesh: dict[str, Any]) -> str:
        lines = [f"v {' '.join(repr(float(value)) for value in point)}" for point in mesh["vertices"]]
        lines += [f"f {' '.join(str(int(corner) + 1) for corner in face)}" for face in mesh["faces"]]
        raw = ("\n".join(lines) + "\n").encode("ascii")
        name = "m" + _short(raw)
        self.files[f"shapes/{name}.obj"] = raw
        self.shapes[name] = {"file": f"shapes/{name}.obj"}
        return name


def _short(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()[:16]


def _picked(item: dict[str, Any], names: tuple[str, ...]) -> dict[str, Any]:
    return {name: item[name] for name in names if name in item}


def _write_object(item: dict[str, Any], writer: _Writer) -> dict[str, Any]:
    rest = dict(item)
    # What it does in Play is a few parts already.
    parts: dict[str, Any] = dict(rest.pop("parts", None) or {})
    asset, material, roof = rest.pop("asset", None), rest.pop("material", None), rest.pop("roof_material", None)
    if asset is not None:
        parts["shape"] = {key: value for key, value in asset.items() if key != "custom_mesh"}
        if asset.get("custom_mesh"):
            parts["shape"]["mesh"] = writer.shape(asset["custom_mesh"])
    if material is not None:
        parts["surface"] = {"surface": writer.surface(material)}
    if roof is not None:
        parts["roof"] = {"surface": writer.surface(roof)}
    for name, fields in (("look", LOOK), ("plant", PLANT), ("studio", STUDIO_OBJECT)):
        if part := _picked(rest, fields):
            parts[name] = part
            for field in part:
                del rest[field]
    written = {"id": rest.pop("id"), "name": rest.pop("label"), "kind": rest.pop("kind"),
               "position": rest.pop("position"), "turn": rest.pop("rotation_y", 0), "size": rest.pop("size")}
    # Whatever an object gains later is a part of its own, without a change here.
    for name, value in rest.items():
        if isinstance(value, dict) and name not in parts:
            parts[name] = value
        else:
            parts.setdefault("studio", {})[name] = value
    return written | {"parts": parts}


def _heights(values: list[float]) -> tuple[bytes, int]:
    """32-bit numbers, and to how many decimals they have to be rounded to be the saved ones again."""
    packed = array.array("f", values)
    for decimals in (2, 3, 4):
        if all(round(small, decimals) == value for small, value in zip(packed, values, strict=True)):
            break
    if sys.byteorder == "big":
        packed.byteswap()
    return packed.tobytes(), decimals


def write_world(
    project: dict[str, Any], picture: bytes | None = None, models: Path | None = None,
    beside: dict[str, bytes] | None = None, family: dict[str, Any] | None = None,
    sounds: Path | None = None, pictures: Path | None = None,
) -> bytes:
    """One world. ``models``, ``sounds`` and ``pictures`` are where those are kept that people brought, ``beside`` are
    the world files of its floors, and ``family`` says what they are."""
    preview = project.get("preview") or {}
    terrain = dict(preview.get("terrain") or {})
    count = int(terrain.get("resolution") or 0)
    if count < 2 or len(terrain.get("heights") or []) != count * count:
        raise WorldFileError("Make a world first, then save it as a file.")
    writer = _Writer(pictures)
    writer.files["land/heights.f32"], decimals = _heights(terrain.pop("heights"))
    masks = terrain.pop("masks", None)
    for name, mask in (masks or {}).items():
        writer.files[f"land/{name}.u8"] = base64.b64decode(mask)
    land: dict[str, Any] = terrain | {"heights": {"file": "land/heights.f32", "decimals": decimals}}
    if masks is not None:
        land["cover"] = {name: f"land/{name}.u8" for name in masks}
    if "terrain_material" in preview:
        material = preview["terrain_material"]
        land["surface"] = writer.surface(material) if material else None
    world: dict[str, Any] = {
        "format": FORMAT, "version": VERSION, "made_with": f"All Floors AI {__version__}",
        "name": project["name"], "units": "metres and radians, y points up", "land": land,
    }
    world |= _picked(preview, PLAIN)
    for (section, name), key in SECTIONS.items():
        if key in preview:
            world.setdefault(section, {})[name] = preview[key]
    world["objects"] = [_write_object(item, writer) for item in preview.get("objects") or []]
    world |= {"surfaces": writer.surfaces, "shapes": writer.shapes, "sounds": [
        {"file": f"sounds/{name}"} | about for name, about in (preview.get("sound_files") or {}).items()]}
    known = {*STUDIO_PREVIEW, *PLAIN, *SECTIONS.values(), "terrain", "terrain_material", "objects", "sound_files"}
    if more := {key: value for key, value in preview.items() if key not in known}:
        world["more"] = more
    studio = {"prompt": project.get("prompt", ""), "preview": _picked(preview, STUDIO_PREVIEW)}
    studio |= _picked(project, STUDIO_PROJECT)
    if family:
        studio["family"] = family
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("world.json", json.dumps(world, indent=1, ensure_ascii=False))
        for name, content in writer.files.items():
            archive.writestr(name, content)
        for name in sorted(models_in(project)) if models else ():
            if (models / f"{name}.glb").is_file():
                # Its pictures are packed already.
                archive.write(models / f"{name}.glb", f"models/{name}.glb", zipfile.ZIP_STORED)
        if picture:
            archive.writestr("picture.jpg", picture, zipfile.ZIP_STORED)
        for name in sorted(kept_in(preview)) if sounds else ():
            if (sounds / name).is_file():
                # Most of them are packed already.
                archive.write(sounds / name, f"sounds/{name}",
                              zipfile.ZIP_DEFLATED if name.endswith(".wav") else zipfile.ZIP_STORED)
        for name, content in (beside or {}).items():
            archive.writestr(name, content, zipfile.ZIP_STORED)
        archive.writestr("studio.json", json.dumps(studio, separators=(",", ":"), ensure_ascii=False))
    return result.getvalue()


# --------------------------------------------------------------- reading
# How a world.json of each older version becomes one of the next.
UPGRADES: dict[int, Callable[[dict[str, Any]], dict[str, Any]]] = {}


def _loads(raw: bytes, name: str) -> Any:
    def refuse(value: str) -> None:
        raise ValueError(f"{value} is not a number")

    try:
        return json.loads(raw, parse_constant=refuse)
    except (ValueError, RecursionError) as exc:
        raise WorldFileError(f"This world file is damaged: {name} can't be read.") from exc


def _problem(exc: ValidationError) -> str:
    first = exc.errors()[0]
    where = ".".join(str(step) for step in first["loc"])
    return f"This world file is damaged: {where or 'world.json'}: {first['msg'].removeprefix('Value error, ')}."


class _Archive:
    def __init__(self, raw: bytes) -> None:
        try:
            self.zip = zipfile.ZipFile(io.BytesIO(raw))
            entries = self.zip.infolist()
        except (zipfile.BadZipFile, ValueError, NotImplementedError) as exc:
            raise WorldFileError("This isn't a world file. Choose one that ends in .allfloors.") from exc
        if len(entries) > MAX_ENTRIES or sum(entry.file_size for entry in entries) > MAX_UNPACKED_BYTES:
            raise WorldFileError("This world file is too large to open.")
        self.sizes = {entry.filename: entry.file_size for entry in entries}

    def read(self, name: str) -> bytes:
        if name not in self.sizes:
            raise WorldFileError(f"This world file is damaged: {name} is missing.")
        try:
            with self.zip.open(name) as entry:
                # A ZIP can lie about how much is inside, so never read past what it says.
                raw = entry.read(self.sizes[name] + 1)
        except (zipfile.BadZipFile, zlib.error, NotImplementedError, RuntimeError, EOFError) as exc:
            raise WorldFileError(f"This world file is damaged: {name} can't be read.") from exc
        if len(raw) != self.sizes[name]:
            raise WorldFileError(f"This world file is damaged: {name} has the wrong size.")
        return raw


def _read_heights(raw: bytes, count: int, decimals: int) -> list[float]:
    if len(raw) != count * count * 4:
        raise WorldFileError("This world file is damaged: the heights don't fit the land.")
    values = array.array("f")
    values.frombytes(raw)
    if sys.byteorder == "big":
        values.byteswap()
    heights = [round(value, decimals) for value in values]
    if not all(-100_000 <= value <= 100_000 for value in heights):
        raise WorldFileError("This world file is damaged: the land has heights that aren't numbers.")
    return heights


def _read_mesh(raw: bytes) -> dict[str, Any]:
    vertices: list[list[float]] = []
    faces: list[list[int]] = []
    try:
        for line in raw.decode("ascii").splitlines():
            tag, *values = line.split() or [""]
            if tag == "v":
                vertices.append([float(value) for value in values[:3]])
            elif tag == "f":
                corners = [int(value.split("/")[0]) - 1 for value in values]
                faces.extend([corners[0], corners[i], corners[i + 1]] for i in range(1, len(corners) - 1))
    except (ValueError, IndexError) as exc:
        raise WorldFileError("This world file is damaged: an imported shape can't be read.") from exc
    whole = all(len(point) == 3 and all(-10 <= value <= 10 for value in point) for point in vertices)
    if not whole or len(vertices) > 20_000 or len(faces) > 40_000 or any(
        not 0 <= corner < len(vertices) for face in faces for corner in face
    ):
        raise WorldFileError("This world file is damaged: an imported shape is broken.")
    return {"vertices": vertices, "faces": faces}


def _read_surface(surface: dict[str, Any], archive: _Archive) -> dict[str, Any]:
    rest = {key: value for key, value in surface.items() if key != "pictures"}
    # A large one stays a file, which `take_pictures` keeps once the world is read.
    maps = {channel: own if own_pictures.NAME.match(own := name.removeprefix("surfaces/"))
            else PNG + base64.b64encode(archive.read(name)).decode("ascii")
            for channel, name in (surface.get("pictures") or {}).items()}
    try:
        MaterialSettings.model_validate(rest | {"maps": maps})
    except ValidationError as exc:
        raise WorldFileError(_problem(exc)) from exc
    return rest | {"maps": maps}


def _read_object(item: dict[str, Any], surfaces: dict[str, Any], shapes: dict[str, Any]) -> dict[str, Any]:
    parts = dict(item.get("parts") or {})
    result = {"id": item["id"], "label": item["name"], "kind": item["kind"], "position": list(item["position"]),
              "size": list(item["size"]), "rotation_y": item.get("turn", 0)}
    look = parts.pop("look", None) or {}
    result |= {"color": "#aab3c2", "accent": "#78879b", "emissive": 0} | look
    result |= parts.pop("plant", None) or {}
    result |= {"category": "Props"} | (parts.pop("studio", None) or {})
    if shape := parts.pop("shape", None):
        asset = {key: value for key, value in shape.items() if key != "mesh"}
        if shape.get("mesh"):
            asset["custom_mesh"] = shapes[shape["mesh"]]
        result["asset"] = asset
    if surface := parts.pop("surface", None):
        result["material"] = surfaces[surface["surface"]]
    if roof := parts.pop("roof", None):
        result["roof_material"] = surfaces[roof["surface"]]
    if play := {name: parts.pop(name) for name in PlayParts.model_fields if name in parts}:
        try:
            result |= {"parts": saved} if (saved := read_parts(play).saved()) else {}
        except ValidationError as exc:
            raise WorldFileError(f"{item['name']}: {_problem(exc)}") from exc
    return result | parts


def _upgraded(world: Any) -> dict[str, Any]:
    if not isinstance(world, dict) or world.get("format") != FORMAT or type(world.get("version")) is not int:
        raise WorldFileError("This isn't a world file. Choose one that ends in .allfloors.")
    if world["version"] > VERSION:
        raise WorldFileError("This world was made with a newer All Floors AI. Update the studio, then open it again.")
    while world["version"] < VERSION:
        upgrade = UPGRADES.get(world["version"])
        if upgrade is None:
            raise WorldFileError("This isn't a world file. Choose one that ends in .allfloors.")
        world = upgrade(world)
    return world


def _preview(world: dict[str, Any], archive: _Archive) -> dict[str, Any]:
    try:
        World.model_validate(world)
    except ValidationError as exc:
        raise WorldFileError(_problem(exc)) from exc
    surfaces = {name: _read_surface(item, archive) for name, item in (world.get("surfaces") or {}).items()}
    shapes = {name: _read_mesh(archive.read(item["file"])) for name, item in (world.get("shapes") or {}).items()}
    land = dict(world["land"])
    where = land.pop("heights")
    count = land["resolution"]
    heights = _read_heights(archive.read(where["file"]), count, where.get("decimals", 2))
    terrain = land | {"heights": heights}
    cover = terrain.pop("cover", None)
    if cover is not None:
        terrain["masks"] = {}
        for name, file in cover.items():
            raw = archive.read(file)
            if len(raw) != count * count:
                raise WorldFileError("This world file is damaged: the ground doesn't fit the land.")
            terrain["masks"][name] = base64.b64encode(raw).decode("ascii")
    preview: dict[str, Any] = dict(world.get("more") or {}) | {"terrain": terrain}
    if "surface" in terrain:
        surface = terrain.pop("surface")
        preview["terrain_material"] = surfaces[surface] if surface else None
    preview |= _picked(world, PLAIN)
    for (section, name), key in SECTIONS.items():
        if name in (world.get(section) or {}):
            preview[key] = world[section][name]
    if files := {item["file"].removeprefix("sounds/"): {key: value for key, value in item.items() if key != "file"}
                 for item in world.get("sounds") or []}:
        preview["sound_files"] = files
    if "spells" in preview:
        preview["spells"] = known_spells(preview["spells"])
    preview["objects"] = [_read_object(item, surfaces, shapes) for item in world.get("objects") or []]
    return preview


def _filled(world: dict[str, Any], preview: dict[str, Any]) -> dict[str, Any]:
    """The scene with what the studio can't do without, for a world that another program made."""
    terrain, objects = preview["terrain"], preview["objects"]
    low, high = min(terrain["heights"]), max(terrain["heights"])
    terrain = {"water_level_m": 0.0, "relief_m": round(high - low, 2), "preset": "hills", "seed": 0} | terrain
    level = terrain["water_level_m"]
    defaults = {
        "version": 3, "generator": "file", "theme": "natural", "roads": [], "rivers": [],
        "source": {"name": world["name"], "seed": terrain["seed"], "milestone": ""},
        "water": {"visible": False, "level_m": level, "kind": "none", "coverage": 0, "bodies": []},
        "lighting": {"sky_top": "#5d8fca", "sky_horizon": "#c7dcef", "fog_color": "#b9cfe6", "sun": "#fff2d8",
                     "sun_intensity": 2.8, "ambient": "#cfe0f5", "ambient_intensity": 0.85,
                     "direction": [0.45, 0.78, 0.35], "exposure": 1.0, "time_of_day": "day", "weather": "clear",
                     "fog_density": 0.2, "neon": False, "rain": False},
        "stats": {"object_count": len(objects), "by_category": {}, "requested_objects": len(objects),
                  "truncated_objects": 0, "object_budget": MAX_MASTER_OBJECTS, "terrain_triangles": 0,
                  "road_count": len(preview.get("roads") or []), "seed": terrain["seed"]},
        "stage_ms": {}, "total_ms": 0,
    }
    return defaults | preview | {"terrain": terrain}


def read_world(raw: bytes) -> tuple[dict[str, Any], bytes | None]:
    """The project in a world file, and the picture of it. Also reads the older `.p2w.json` project files."""
    if raw[:1] == b"{":
        return _read_project(_loads(raw, "the file")), None
    archive = _Archive(raw)
    world = _upgraded(_loads(archive.read("world.json"), "world.json"))
    preview = _preview(world, archive)
    studio = _loads(archive.read("studio.json"), "studio.json") if "studio.json" in archive.sizes else {}
    if not isinstance(studio, dict):
        raise WorldFileError("This world file is damaged: studio.json can't be read.")
    known = studio.get("preview")
    preview = _filled(world, (known if isinstance(known, dict) else {}) | preview)
    picture = archive.read("picture.jpg") if archive.sizes.get("picture.jpg", 0) in range(4, 500_000) else None
    project = _project(world["name"], studio.get("prompt"), preview, studio)
    return project, picture if picture and picture.startswith(b"\xff\xd8\xff") else None


def take_sounds(raw: bytes, project: dict[str, Any], folder: Path) -> None:
    """Keeps the sounds that a world file brought along, once each of them has been checked."""
    if raw[:1] == b"{" or not (needed := kept_in(project["preview"])):
        return
    archive = _Archive(raw)
    for name in needed:
        if f"sounds/{name}" not in archive.sizes:
            continue
        sound = archive.read(f"sounds/{name}")
        try:
            same = own_sounds.keep(folder, sound) == name
        except ValueError:
            same = False
        if not same:
            raise WorldFileError("This world file is damaged: a sound isn't the one it says.")


def take_pictures(raw: bytes, project: dict[str, Any], folder: Path) -> None:
    """Keeps the large pictures of surfaces that a world file brought along, once each has been checked."""
    if raw[:1] == b"{" or not (needed := own_pictures.pictures_in(project["preview"])):
        return
    archive = _Archive(raw)
    for name in needed:
        if f"surfaces/{name}" not in archive.sizes:
            continue
        try:
            same = own_pictures.keep(folder, archive.read(f"surfaces/{name}")) == name
        except ValueError:
            same = False
        if not same:
            raise WorldFileError("This world file is damaged: a picture isn't the one it says.")


def read_beside(raw: bytes) -> tuple[Any, Callable[[str], bytes]]:
    """What a master's file says about its floors, and a reader for the files that hold them."""
    if raw[:1] == b"{":
        return None, lambda name: b""
    archive = _Archive(raw)
    studio = _loads(archive.read("studio.json"), "studio.json") if "studio.json" in archive.sizes else {}
    return (studio.get("family") if isinstance(studio, dict) else None), archive.read


def take_models(raw: bytes, project: dict[str, Any], folder: Path) -> None:
    """Keeps the models that a world file brought along, once each of them has been checked."""
    if raw[:1] == b"{" or not (needed := models_in(project)):
        return
    archive = _Archive(raw)
    for name in needed:
        inside = f"models/{name}.glb"
        if not own_models.NAME.match(name) or inside not in archive.sizes:
            continue
        model = archive.read(inside)
        try:
            inspect(model)
        except ValueError as exc:
            raise WorldFileError(f"This world file is damaged: {exc}") from exc
        if own_models.keep(folder, model) != name:
            raise WorldFileError("This world file is damaged: a model isn't the one it says.")


def _read_project(data: Any) -> dict[str, Any]:
    """A project file of 0.5 and before: the studio's own columns as JSON."""
    if not isinstance(data, dict) or not isinstance(data.get("preview"), dict) or not data.get("blueprint"):
        raise WorldFileError("This isn't a world file. Choose one that ends in .allfloors.")
    try:
        # Written and read once, it passes the same checks as every other world.
        project, _ = read_world(write_world({**data, "name": str(data.get("name") or "World")[:60]}))
    except (KeyError, TypeError, AttributeError, ValueError, OverflowError) as exc:
        if isinstance(exc, WorldFileError):
            raise
        raise WorldFileError("This project file is damaged and can't be opened.") from exc
    return project


SPARE = re.compile(r"[\x00-\x1f\x7f]")


def _project(name: str, prompt: Any, preview: dict[str, Any], studio: dict[str, Any]) -> dict[str, Any]:
    """The columns the store saves. A world without a plan gets one that says where it came from."""
    project: dict[str, Any] = {"name": SPARE.sub(" ", name), "prompt": prompt if isinstance(prompt, str) else "",
                               "preview": preview}
    lists, maps = {"history", "scene_edits", "chat_messages"}, {"plan", "validation", "engine", "asset_library"}
    for key in lists:
        project[key] = studio[key] if isinstance(studio.get(key), list) else []
    for key in maps:
        project[key] = studio[key] if isinstance(studio.get(key), dict) else None
    edits = studio.get("edit_history")
    whole = isinstance(edits, dict) and isinstance(edits.get("entries"), list) and type(edits.get("cursor")) is int
    project["edit_history"] = edits if whole and 0 <= edits["cursor"] <= len(edits["entries"]) else {
        "entries": [], "cursor": 0}
    try:
        EnvironmentBlueprint.model_validate(studio.get("blueprint"))
        project["blueprint"] = studio["blueprint"]
    except ValidationError:
        project["engine"] = None
        project["blueprint"] = None
    # A floor that was cut from its master has no plan of its own either.
    if not project["blueprint"] or (project["engine"] or {}).get("provider") in (OPENED, "land"):
        return as_opened(project)
    return project


def as_opened(project: dict[str, Any]) -> dict[str, Any]:
    """A world that begins with the scene in its file, because there is nothing to make that from again."""
    preview = project["preview"]
    blueprint = EnvironmentBlueprint.model_validate({
        "name": project["name"], "terrain": {"size_m": min(2000, max(100, preview["terrain"]["size_m"]))},
        "buildings": {"count": 0}, "vegetation": {"count": 0}, "roads": {"network": "none", "main_roads": 0},
    }).model_dump()
    return project | {
        "blueprint": blueprint, "scene_edits": [], "edit_history": {"entries": [], "cursor": 0}, "base": preview,
        "engine": {"kind": "heuristic", "ai": False, "name": "Opened from a file", "provider": OPENED,
                   "local": True, "attempts": 0},
    }
