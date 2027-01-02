"""Validated, replayable scene edit commands for Milestone 4 (#21)."""

from __future__ import annotations

import copy
import json
import math
import random
import uuid
from collections import Counter
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator, model_validator

from app.engines import bridges, cars, creatures, ocean, people, walls
from app.engines.assets import decorate_assets
from app.schemas import EnvironmentBlueprint, HEX_COLOR, TerrainPreset, TimeOfDay, Weather
from app.services import created
from app.services.asset_library import instance
from app.services.atmosphere import (
    BUILTIN_PRESETS, STORM_WIND, WEATHER_SKIES, AtmosphereSettings, AtmosphereTrack,
)
from app.services.foliage import Coordinate, ScatterSettings, SpeciesSettings, WindSettings, foliage_asset, scatter
from app.services.grass import GrassChange, ReadyLook, Spot, look_of, with_grass
from app.services.materials import MaterialSettings
from app.services.music import Music, Piece, fitting
from app.services.own_sounds import FileName, Kept, Take
from app.services.sound_mix import KINDS, NATURE, SETS, Heard, Sound, SoundSet, with_nature, with_sound
from app.services import model_versions, sound_versions
from app.services.sound_versions import NewVersion
from app.services.swimming import with_swimming
from app.services.parts import Behaviour, Parts, behaviour, called
from app.services.pieces import USUAL
from app.services.spells import Spell, with_spell
from app.services.water_features import WaterFeature
from app.units import UnitParseError, parse_footprint, parse_length

MAX_COMMANDS_PER_BATCH = 50
# Planting saves each plant, so one brush stroke can be dozens of edits.
MAX_PERSISTED_OBJECT_EDITS = 5000
MAX_SELECTED_OBJECTS = 100
MAX_SCENE_OBJECTS = 1500
# A land of more than a kilometre has more room, and so has a master for what its floors bring.
MAX_MASTER_OBJECTS = 6000
MAX_BRUSH_TOUCHES = 40
MAX_PEOPLE = 120
MAX_VIEWS = 24
PLAIN_COLOR = "#d8d6d1"

def _unit_input(value: Any) -> Any:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError("lengths must be numbers or unit phrases")
    if isinstance(value, str) and len(value) > 120:
        raise ValueError("unit phrases must be 120 characters or fewer")
    return value


UnitInput = Annotated[float | str, BeforeValidator(_unit_input)]
Vec3 = tuple[UnitInput, UnitInput, UnitInput]
FootprintInput = UnitInput | tuple[UnitInput, UnitInput]
Angle = Annotated[float, Field(ge=-math.tau, le=math.tau, allow_inf_nan=False)]
EditableBuildingStyle = Literal["modern", "classic", "industrial", "futuristic", "stepped"]
WallMaterial = Literal["concrete", "brick", "glass", "metal", "timber"]
RoofType = Literal["flat", "gable", "hip", "shed"]
# How a house feels, and what waits in its front room.
Mood = Literal["plain", "spooky"]
Surprise = Literal["none", "chest", "crystal", "telescope", "gramophone", "old_book"]
WindowCount = Annotated[int, Field(strict=True, ge=1, le=16)]
WindowGrid = tuple[WindowCount, WindowCount]
# A kind grows in a few shapes at each age. The number goes round them, whatever the kind.
TreeShape = Annotated[int, Field(strict=True, ge=0, le=59)]
ObjectKind = Literal[
    "building", "tree", "streetlight", "vehicle", "neon_sign", "billboard", "bench",
    "planter", "crate", "vending_machine", "dumpster", "antenna", "person", "prop",
    "door", "platform", "coin", "button", "flag", "signpost", "block", "ball", "barrel", "golem",
    "wraith", "creature", "wall", "bridge",
    "anvil", "hammer", "axe", "sword", "spear", "anchor", "bell", "cannonball",
]
EditableKind = Literal[
    "building", "tree", "streetlight", "vehicle", "neon_sign", "billboard", "bench",
    "planter", "crate", "vending_machine", "dumpster", "antenna", "person",
    "door", "platform", "coin", "button", "flag", "signpost", "block", "ball", "barrel", "golem",
    "wraith", "creature", "wall", "bridge",
    "anvil", "hammer", "axe", "sword", "spear", "anchor", "bell", "cannonball",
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


class WallLook(EditModel):
    """What a wall is made of, how it ends at the top, and what goes through it."""

    material: walls.WallKind | None = None
    top: walls.WallTop | None = None
    opening: walls.WallOpening | None = None
    # Where the opening is: 0 at the left end, 1 at the right.
    at: float | None = Field(default=None, ge=0, le=1)


class BridgeLook(EditModel):
    """What a bridge is made of, and how much higher its right end is than its left one, in metres."""

    material: bridges.BridgeKind | None = None
    fall: float | None = Field(default=None, ge=-20, le=20)


class ObjectArea(EditModel):
    minimum: Vec3
    maximum: Vec3


class AddObject(EditModel):
    type: Literal["add_object"]
    kind: EditableKind
    label: str = Field(min_length=1, max_length=80)
    position: Vec3
    size: Vec3 | None = None
    height: UnitInput | None = None
    footprint: FootprintInput | None = None
    floors: int | None = Field(default=None, ge=1, le=80)
    style: EditableBuildingStyle | None = None
    wall_material: WallMaterial | None = None
    window_grid: WindowGrid | None = None
    roof: RoofType | None = None
    door: bool | None = None
    mood: Mood | None = None
    surprise: Surprise | None = None
    wall: WallLook | None = None
    bridge: BridgeLook | None = None
    # Which creature, and what is unusual about it.
    creature: creatures.CreatureLook | None = None
    # Which of its many versions the studio builds. Without one, any.
    seed: int | None = Field(default=None, ge=0, le=999_999)
    color: str = PLAIN_COLOR
    rotation_y: Angle = 0
    species: Literal["pine", "broadleaf", "palm", "dead", "oak", "birch", "willow", "poplar", "apple"] | None = None
    # Which of its kind's shapes a tree has, and which car a car is. Without them the studio picks one.
    shape: TreeShape | None = None
    car: cars.CarKind | None = None
    # What it does in Play. A door, coin, button, flag or sign has a behaviour of its own.
    behaviour: Behaviour | None = None
    text: str | None = Field(default=None, min_length=1, max_length=240)
    # All of its parts, and what glows in it, for an enemy that was picked from several designs. The model doesn't
    # see these two.
    parts: Parts | None = None
    glow: str | None = Field(default=None, pattern=HEX_COLOR)
    person: people.Person | None = None
    # What somebody is known by, like Guard.
    role: str | None = Field(default=None, max_length=40)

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
        if self.shape is not None and self.kind != "tree":
            raise ValueError("shape is only valid when kind is tree.")
        if self.car is not None and self.kind != "vehicle":
            raise ValueError("car is only valid when kind is vehicle.")
        building_fields = (
            self.floors, self.style, self.wall_material, self.window_grid, self.roof, self.door, self.mood,
            self.surprise, self.seed,
        )
        if self.kind != "building" and any(value is not None for value in building_fields):
            raise ValueError("building parameters are only valid when kind is building.")
        if self.wall is not None and self.kind != "wall":
            raise ValueError("wall is only valid when kind is wall.")
        if self.bridge is not None and self.kind != "bridge":
            raise ValueError("bridge is only valid when kind is bridge.")
        if (self.creature is not None) != (self.kind == "creature"):
            raise ValueError("a creature needs creature, with its kind, and nothing else has it.")
        if self.kind == "creature":
            if self.creature.kind not in creatures.KINDS:
                raise ValueError(f"creature.kind is one of {', '.join(creatures.KINDS)}.")
            # Without a size it's as large as its kind is.
            if self.size is None and self.height is None:
                self.size = tuple(creatures.KINDS[self.creature.kind].size)
        if self.person is not None and self.kind != "person":
            raise ValueError("person is only valid when kind is person.")
        if self.role is not None and self.kind != "person":
            raise ValueError("role is only valid when kind is person.")
        if self.size is not None and (self.height is not None or self.footprint is not None):
            raise ValueError("Use size or height with footprint, not both formats.")
        if self.kind not in ("person", "creature") and self.size is None and (
            (self.height is None and self.floors is None) or self.footprint is None
        ):
            raise ValueError("add_object needs size, or height/floors with a footprint.")
        return self


class UpdateObject(EditModel):
    type: Literal["update_object"]
    object_id: str = Field(min_length=1, max_length=80)
    label: str | None = Field(default=None, max_length=80)
    position: Vec3 | None = None
    size: Vec3 | None = None
    height: UnitInput | None = None
    footprint: FootprintInput | None = None
    floors: int | None = Field(default=None, ge=1, le=80)
    style: EditableBuildingStyle | None = None
    wall_material: WallMaterial | None = None
    window_grid: WindowGrid | None = None
    roof: RoofType | None = None
    door: bool | None = None
    # Which of its many versions the studio builds, with the same style, floors and roof.
    seed: int | None = Field(default=None, ge=0, le=999_999)
    mood: Mood | None = None
    surprise: Surprise | None = None
    wall: WallLook | None = None
    bridge: BridgeLook | None = None
    creature: creatures.CreatureLook | None = None
    rotation_y: Angle | None = None
    color: str | None = None
    # What glows in it: the cracks of a golem, the ring of a wraith.
    glow: str | None = Field(default=None, pattern=HEX_COLOR)
    material: MaterialSettings | None = None
    clear_material: bool | None = None
    # What `material` and `clear_material` are about. Only a building has a roof of its own.
    material_on: Literal["walls", "roof"] | None = None
    foliage: SpeciesSettings | None = None
    person: people.Person | None = None
    # Another of its kind's shapes for a tree, and another car in the place of a car.
    shape: TreeShape | None = None
    car: cars.CarKind | None = None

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
            for value in (
                self.label, self.position, self.size, self.height, self.footprint,
                self.floors, self.style, self.wall_material, self.window_grid, self.roof,
                self.door, self.seed, self.rotation_y, self.color, self.glow, self.material,
                self.clear_material, self.foliage,
                self.person, self.mood, self.surprise, self.wall, self.bridge, self.creature, self.shape, self.car,
            )
        ):
            raise ValueError("update_object needs at least one field to change.")
        if self.size is not None and (self.height is not None or self.footprint is not None):
            raise ValueError("Use size or height/footprint, not both formats.")
        if self.material is not None and self.clear_material:
            raise ValueError("Choose a material or clear it, not both.")
        if self.material_on is not None and self.material is None and not self.clear_material:
            raise ValueError("Say which material goes there, or clear it.")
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


class AddAssetInstance(EditModel):
    type: Literal["add_asset_instance"]
    asset_id: str = Field(min_length=1, max_length=80)
    position: Vec3
    rotation_y: Angle = 0


class ReplaceModel(EditModel):
    """Another version of a model in the place of the one that is there. Everything else about the objects stays."""

    type: Literal["replace_model"]
    object_ids: list[str] = Field(min_length=1, max_length=MAX_SCENE_OBJECTS)
    asset_id: str = Field(min_length=1, max_length=80)
    was: Vec3 | None = None
    """How large the old version is by itself, when an object may show it larger or smaller."""
    offset: Vec3 = (0, 0, 0)
    """From where the old version stands to where the new one does, before they are made larger or smaller."""
    version: model_versions.NewModelVersion | None = None
    """Keeps the model that is there, and makes this one a version beside it."""


class UseModelVersion(EditModel):
    type: Literal["use_model_version"]
    object_ids: list[str] = Field(min_length=1, max_length=MAX_SCENE_OBJECTS)
    version: str = Field(min_length=1, max_length=40)


class RemoveModelVersion(EditModel):
    type: Literal["remove_model_version"]
    object_ids: list[str] = Field(min_length=1, max_length=MAX_SCENE_OBJECTS)
    version: str = Field(min_length=1, max_length=40)


class DuplicateObject(EditModel):
    type: Literal["duplicate_object"]
    object_id: str = Field(min_length=1, max_length=80)
    position: Vec3
    from_project: str | None = Field(default=None, min_length=1, max_length=80)
    """Another world to copy from."""


class GroupObjects(EditModel):
    type: Literal["group_objects"]
    object_ids: list[str] = Field(min_length=1, max_length=MAX_SELECTED_OBJECTS)
    name: str | None = Field(default=None, min_length=1, max_length=80)


class SetTerrainMaterial(EditModel):
    type: Literal["set_terrain_material"]
    material: MaterialSettings | None


ObjectIds = Annotated[list[Annotated[str, Field(min_length=1, max_length=80)]],
                      Field(min_length=1, max_length=MAX_SELECTED_OBJECTS)]


class SetParts(EditModel):
    """What objects do in Play. None takes it all away."""

    type: Literal["set_parts"]
    object_ids: ObjectIds
    parts: Parts | None


class GiveBehaviour(EditModel):
    """The same, from a ready-made set that fits each object's size."""

    type: Literal["give_behaviour"]
    object_ids: ObjectIds
    behaviour: Behaviour
    text: str | None = Field(default=None, min_length=1, max_length=240)
    # What a button opens or switches.
    target: str | None = Field(default=None, min_length=1, max_length=80)


BrushPath = Annotated[list[tuple[Coordinate, Coordinate]], Field(max_length=MAX_BRUSH_TOUCHES)]


class SetGrass(EditModel):
    """How the grass looks: everywhere, or along a brush stroke. No look is the land's own again."""

    type: Literal["set_grass"]
    look: GrassChange | ReadyLook | None
    points: list[Spot] = Field(default=[], max_length=400)
    radius: float = Field(default=6, ge=0.5, le=200, allow_inf_nan=False)


class ScatterFoliage(EditModel):
    """Plants around `settings.center`, and around every further touch of the same brush stroke."""

    type: Literal["scatter_foliage"]
    settings: ScatterSettings
    path: BrushPath = []


class EraseFoliage(EditModel):
    type: Literal["erase_foliage"]
    center: tuple[Coordinate, Coordinate]
    radius: float = Field(ge=1, le=200, allow_inf_nan=False)
    path: BrushPath = []


class SetWind(EditModel):
    type: Literal["set_wind"]
    wind: WindSettings


class SetSwimming(EditModel):
    """How fast people swim, how deep they dive and how long a breath lasts. What isn't given stays."""

    type: Literal["set_swimming"]
    speed: float | None = Field(default=None, ge=0.25, le=4, allow_inf_nan=False)
    # Times what it is now: 0.7 is slower.
    by: float | None = Field(default=None, ge=0.05, le=20, allow_inf_nan=False)
    depth: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)
    breath: float | None = Field(default=None, ge=5, le=600, allow_inf_nan=False)


class SetMusic(EditModel):
    type: Literal["set_music"]
    # "fitting" is the one that suits the world. None is silence.
    piece: Piece | Literal["fitting", "own"] | None
    volume: float | None = Field(default=None, ge=0.05, le=2, allow_inf_nan=False)
    # What plays when it is "own".
    take: Take | None = None

    @model_validator(mode="after")
    def _has_its_file(self) -> SetMusic:
        if (self.piece == "own") != (self.take is not None):
            raise ValueError("Music of your own needs its file.")
        return self


class AddSoundFile(EditModel):
    """A file that was kept goes into the list of a world."""

    type: Literal["add_sound_file"]
    file: str = FileName
    about: Kept


class RemoveSoundFile(EditModel):
    type: Literal["remove_sound_file"]
    file: str = FileName


class AddSoundVersion(EditModel):
    """A sound that came back better from another program, beside the one before it."""

    type: Literal["add_sound_version"]
    of: Sound | Literal["music"]
    version: NewVersion


class UseSoundVersion(EditModel):
    type: Literal["use_sound_version"]
    of: Sound | Literal["music"]
    version: str = Field(max_length=40)


class RemoveSoundVersion(EditModel):
    type: Literal["remove_sound_version"]
    of: Sound | Literal["music"]
    version: str = Field(max_length=40)


class SetSound(EditModel):
    type: Literal["set_sound"]
    of: Heard | Literal["music", "everything"]
    volume: float | None = Field(default=None, ge=0, le=2, allow_inf_nan=False)
    # Times what it is now: 0.7 is quieter.
    by: float | None = Field(default=None, ge=0.05, le=10, allow_inf_nan=False)
    pitch: float | None = Field(default=None, ge=0.5, le=2, allow_inf_nan=False)
    # Recordings of one's own, heard in turn. An empty list brings the studio's back.
    takes: list[Take] | None = Field(default=None, max_length=64)
    # Which of the studio's sets is heard, for the sounds that have several.
    set: SoundSet | None = None
    # Brings a sound of nature that isn't heard, or all of them. One that is heard stays as loud as it is.
    on: Literal[True] | None = None

    @model_validator(mode="after")
    def _says_something(self) -> SetSound:
        if self.on:
            if self.of not in (*NATURE, "nature"):
                raise ValueError("Only the sounds of nature can be turned on.")
            return self
        if self.volume is None and self.by is None and self.pitch is None and self.takes is None and self.set is None:
            raise ValueError("Say how loud or how high the sound should be.")
        if self.set and self.set not in SETS.get(self.of, ("", ()))[1]:
            raise ValueError("Swimming, running and the wind have sets to choose from, each its own.")
        if self.takes is not None and self.of in ("music", "everything", *KINDS):
            raise ValueError("Choose a single sound for your recording.")
        if self.pitch is not None and self.of in ("music", "everything"):
            raise ValueError("Only sounds can be made higher or deeper.")
        return self


class UpsertWater(EditModel):
    type: Literal["upsert_water"]
    feature: WaterFeature


class RemoveWater(EditModel):
    type: Literal["remove_water"]
    feature_id: str = Field(min_length=1, max_length=80)


class SetOcean(EditModel):
    """The sea along one side of the world, with or without an island in it. What isn't given stays as it is."""

    type: Literal["set_ocean"]
    side: ocean.Side | None = None
    # How much of the world it takes.
    share: float | None = Field(default=None, ge=0.15, le=0.6)
    # Metres from the middle of its island to the shore. 0 takes the island away.
    island_m: float | None = Field(default=None, ge=0, le=80)
    # Metres of water between the island and the coast.
    gap_m: float | None = Field(default=None, ge=8, le=150)
    near: tuple[Coordinate, Coordinate] | None = None
    # Fills the sea in again, and the land is what it was.
    remove: bool = False


class SetAtmosphere(EditModel):
    type: Literal["set_atmosphere"]
    track: AtmosphereTrack


class SaveAtmospherePreset(EditModel):
    type: Literal["save_atmosphere_preset"]
    name: str = Field(min_length=1, max_length=60)
    settings: AtmosphereSettings


class ApplyAtmospherePreset(EditModel):
    type: Literal["apply_atmosphere_preset"]
    name: str = Field(min_length=1, max_length=60)


ViewPoint = tuple[Coordinate, Coordinate, Coordinate]


class SavedView(EditModel):
    """A place to look from, with a name of its own."""

    name: str = Field(min_length=1, max_length=60)
    position: ViewPoint
    target: ViewPoint

    @field_validator("name")
    @classmethod
    def _named(cls, value: str) -> str:
        return _clean_text(value, "The view's name", 60) or ""

    @model_validator(mode="after")
    def _looks_somewhere(self) -> SavedView:
        if math.dist(self.position, self.target) < 0.01:
            raise ValueError("A view has to look at something.")
        return self


class SetViews(EditModel):
    """All the views of a world, in their order."""

    type: Literal["set_views"]
    views: list[SavedView] = Field(max_length=MAX_VIEWS)

    @model_validator(mode="after")
    def _own_names(self) -> SetViews:
        if len({view.name.casefold() for view in self.views}) < len(self.views):
            raise ValueError("Every view needs a name of its own.")
        return self


class SetSpell(EditModel):
    """A spell for the player: a new one, or the one with this ID changed."""

    type: Literal["set_spell"]
    spell: Spell


class RemoveSpell(EditModel):
    type: Literal["remove_spell"]
    spell_id: str = Field(min_length=1, max_length=40)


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
    size_m: UnitInput | None = None
    relief_m: UnitInput | None = None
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


FloorNumber = Annotated[int, Field(ge=1, le=999)]


class BringFloor(EditModel):
    """Bring a map into the master it lies on, or bring it up to date there. `services/floors.py` does it."""

    type: Literal["bring_floor"]
    floor: FloorNumber
    # Where both changed the same thing, take the floor's version instead of the master's.
    theirs: bool = False


class TakeOutFloor(EditModel):
    type: Literal["take_out_floor"]
    floor: FloorNumber


_Edit = (
    AddObject | AddAssetInstance | ReplaceModel | UseModelVersion | RemoveModelVersion
    | DuplicateObject | GroupObjects | UpdateObject | MoveObject
    | DeleteObjects | SetParts | GiveBehaviour
    | SetLighting | SetTerrain | SetTerrainMaterial | SetGrass | ScatterFoliage | EraseFoliage | SetWind | SetMusic
    | SetSwimming
    | SetSound | AddSoundFile | RemoveSoundFile | AddSoundVersion | UseSoundVersion | RemoveSoundVersion
    | UpsertWater | RemoveWater | SetOcean | SetAtmosphere | SaveAtmospherePreset | ApplyAtmospherePreset
    | BringFloor | TakeOutFloor
    | SetSpell | RemoveSpell | SetViews
)
SceneEditCommand = Annotated[_Edit, Field(discriminator="type")]


Ends = Literal["back", "round", "stop"]


class AddPerson(EditModel):
    """Somebody new, in words. `services/people_chat.py` turns it into add_object commands."""

    type: Literal["add_person"]
    who: str = Field("person", max_length=60)
    name: str | None = Field(None, max_length=60)
    count: int = Field(1, ge=1, le=20)
    body: people.Body | None = None
    looks: str | None = Field(None, max_length=600)
    wearing: str | None = Field(None, max_length=160)
    near: str | None = Field(None, max_length=80)
    doing: people.Doing | None = None
    visit: list[str] = Field(default_factory=list, max_length=8)
    ends: Ends = "stop"


class DirectPerson(EditModel):
    """What somebody who is there already does next, in words."""

    type: Literal["direct_person"]
    who: str = Field(max_length=80)
    name: str | None = Field(None, max_length=60)
    looks: str | None = Field(None, max_length=600)
    # Somebody else from the same words.
    again: bool = False
    wearing: str | None = Field(None, max_length=160)
    near: str | None = Field(None, max_length=80)
    doing: people.Doing | None = None
    visit: list[str] = Field(default_factory=list, max_length=8)
    ends: Ends = "stop"


# What the local AI may answer: every edit, and people in words.
ChatCommand = Annotated[_Edit | AddPerson | DirectPerson, Field(discriminator="type")]


class SceneEditBatch(EditModel):
    commands: list[SceneEditCommand] = Field(min_length=1, max_length=MAX_COMMANDS_PER_BATCH)
    # Finds a sensible place near this x and z for what the commands add, instead of their positions.
    near: tuple[Coordinate, Coordinate] | None = None


class ChatEditProposal(EditModel):
    """Model output envelope; an empty list means the request needs clarification."""

    commands: list[ChatCommand] = Field(max_length=MAX_COMMANDS_PER_BATCH)


class SceneEditError(ValueError):
    """A validly shaped edit command cannot be applied to this scene."""


def _convert_length(value: Any, field: str, story_height_m: float) -> float:
    try:
        return parse_length(value, story_height_m=story_height_m)
    except UnitParseError as exc:
        raise SceneEditError(f"{field}: {exc}") from exc


def _convert_vector(
    value: Any,
    field: str,
    minimum: float,
    maximum: float,
    story_height_m: float,
    *,
    minimum_exclusive: bool = False,
) -> list[float]:
    if not isinstance(value, (tuple, list)) or len(value) != 3:
        raise SceneEditError(f"{field} needs three dimensions.")
    result = [_convert_length(item, field, story_height_m) for item in value]
    if any((item <= minimum if minimum_exclusive else item < minimum) or item > maximum for item in result):
        raise SceneEditError(f"{field} dimensions must be between {minimum:g} and {maximum:g} metres.")
    return result


def _convert_footprint(value: Any, field: str, story_height_m: float) -> list[float]:
    try:
        width, depth = parse_footprint(value, story_height_m=story_height_m)
    except UnitParseError as exc:
        raise SceneEditError(f"{field}: {exc}") from exc
    if any(item <= 0 or item > 260 for item in (width, depth)):
        raise SceneEditError(f"{field} dimensions must be greater than zero and at most 260 metres.")
    return [width, depth]


def normalize_edit_units(batch: SceneEditBatch, story_height_m: float) -> SceneEditBatch:
    """Convert every edit measurement to metres and enforce metric scene limits."""
    payload = batch.model_dump(mode="python")
    for command in payload["commands"]:
        command_type = command["type"]
        if command_type == "add_object":
            command["position"] = _convert_vector(
                command["position"], "position", -2000, 2000, story_height_m
            )
            if command.get("size") is not None:
                command["size"] = _convert_vector(
                    command["size"], "size", 0, 260, story_height_m, minimum_exclusive=True
                )
            elif command["kind"] == "person":
                if command.get("height") is not None:
                    height = _convert_length(command["height"], "height", story_height_m)
                    command["size"] = [height * 0.32, height, height * 0.22]
            else:
                height = (
                    _convert_length(command["height"], "height", story_height_m)
                    if command.get("height") is not None
                    else command["floors"] * story_height_m
                )
                if height <= 0 or height > 260:
                    raise SceneEditError("height must be greater than zero and at most 260 metres.")
                width, depth = _convert_footprint(command["footprint"], "footprint", story_height_m)
                command["size"] = [width, height, depth]
                if command["kind"] == "building" and command.get("floors") is None:
                    command["floors"] = max(1, min(80, int(round(height / story_height_m))))
            command["height"] = None
            command["footprint"] = None
        elif command_type == "update_object":
            if command.get("position") is not None:
                command["position"] = _convert_vector(
                    command["position"], "position", -2000, 2000, story_height_m
                )
            if command.get("size") is not None:
                command["size"] = _convert_vector(
                    command["size"], "size", 0, 260, story_height_m, minimum_exclusive=True
                )
            if command.get("height") is not None:
                command["height"] = _convert_length(command["height"], "height", story_height_m)
                if command["height"] <= 0 or command["height"] > 260:
                    raise SceneEditError("height must be greater than zero and at most 260 metres.")
            elif command.get("floors") is not None:
                command["height"] = command["floors"] * story_height_m
            if command.get("footprint") is not None:
                command["footprint"] = _convert_footprint(
                    command["footprint"], "footprint", story_height_m
                )
        elif command_type in ("move_object", "add_asset_instance", "duplicate_object"):
            command["position"] = _convert_vector(
                command["position"], "position", -2000, 2000, story_height_m
            )
        elif command_type == "delete_objects" and command.get("area") is not None:
            area = command["area"]
            area["minimum"] = _convert_vector(
                area["minimum"], "area.minimum", -2000, 2000, story_height_m
            )
            area["maximum"] = _convert_vector(
                area["maximum"], "area.maximum", -2000, 2000, story_height_m
            )
            if any(low > high for low, high in zip(area["minimum"], area["maximum"], strict=True)):
                raise SceneEditError("delete area minimum must be less than or equal to its maximum on every axis.")
        elif command_type == "set_terrain":
            for field, minimum, maximum in (("size_m", 100, 2000), ("relief_m", 4, 450)):
                if command.get(field) is not None:
                    parsed = _convert_length(command[field], field, story_height_m)
                    if parsed < minimum or parsed > maximum:
                        raise SceneEditError(
                            f"{field} must be between {minimum:g} and {maximum:g} metres."
                        )
                    command[field] = parsed
    return SceneEditBatch.model_validate(payload)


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
        raise SceneEditError("That spot is past the edge of the world. Pick one further in.")
    if y < -500 or y > 1000 or y + height > 1260:
        raise SceneEditError("Object height must keep its base between -500 m and 1,000 m.")


def _set_object_color(obj: dict[str, Any], color: str) -> None:
    obj["color"] = color
    if obj.get("kind") == "person":
        obj["person"]["jacket"] = color
        return
    materials = obj.setdefault("asset", {}).setdefault("materials", {})
    if obj["asset"].get("archetype") == "creature" and materials.get("body") != color:
        # Its belly and its marks go with its back.
        materials |= creatures.tones(color)
    if obj.get("asset", {}).get("group") == "vegetation":
        for surface in ("trim", "glass", "glow"):
            materials[surface] = color
    else:
        materials["body"] = color


# Enemies with something in them that glows: the cracks of a golem, the ring of a wraith, the eyes of a creature.
GLOWING = ("golem", "wraith", "creature")


def _set_object_glow(obj: dict[str, Any], glow: str) -> None:
    obj["accent"] = glow
    asset = obj.setdefault("asset", {})
    materials = asset.setdefault("materials", {})
    if asset.get("archetype") == "creature":
        materials["glow"], asset["params"]["eyes"] = glow, "glow"
    else:
        materials["trim"] = materials["glow"] = glow


def _ensure_assets(blueprint: EnvironmentBlueprint, objects: list[dict[str, Any]]) -> None:
    missing = [obj for obj in objects if not obj.get("asset") and obj.get("kind") != "person"]
    if missing:
        decorate_assets(blueprint, missing)


def _behave(
    name: str, obj: dict[str, Any], others: list[dict[str, Any]], *, text: str | None = None, target: str | None = None
) -> Parts | None:
    """A ready-made behaviour. A button without a target works the nearest thing that opens or shines."""
    if name == "sounds":
        if text and not called(text):
            raise SceneEditError(
                "I know the sound of a fire, a fountain, a machine, a stream, wind, leaves and crickets.")
        # A door that creaks still opens.
        fresh = behaviour(name, obj["size"], text=text)
        return Parts.model_validate((obj.get("parts") or {}) | {"sound": fresh.sound})
    if name != "button":
        return behaviour(name, obj["size"], text=text, kind=obj.get("prop_kind") or obj.get("kind"),
                         creature=((obj.get("asset") or {}).get("params") or {}).get("kind"))

    def away(other: dict[str, Any]) -> float:
        return math.dist(other["position"][::2], obj["position"][::2])

    able = [other for other in others if other.get("id") != obj.get("id")
            and any((other.get("parts") or {}).get(part) for part in ("motion", "light"))]
    chosen = next((other for other in able if other["id"] == target), None)
    if chosen is None and not text:
        chosen = min((other for other in able if away(other) < 40), key=away, default=None)
    return behaviour(name, obj["size"], text=text, target=chosen["id"] if chosen else target,
                     shines=bool(chosen and not chosen["parts"].get("motion")))


def _person_height(size: Any) -> float:
    if not 0.5 <= size[1] <= 3.0:
        raise SceneEditError("A person can be from 0.5 to 3 metres tall.")
    return float(size[1])


def _new_person(blueprint: EnvironmentBlueprint, command: AddObject, taken: set[str]) -> dict[str, Any]:
    object_id = f"edit_{uuid.uuid4().hex[:12]}"
    rng = random.Random(object_id)
    look, height = people.new_person(rng, people.wardrobe(blueprint))
    look = command.person or look
    if command.size is not None:
        height = _person_height(command.size)
    # Somebody without a name gets one, so that later messages can use it.
    unnamed = command.label.casefold() in {"person", "someone", "somebody", "man", "woman", "child", "boy", "girl"}
    name = people.new_name(rng, look.body, taken) if unnamed else command.label
    obj = people.person_object(look, height, name, object_id, list(command.position), command.rotation_y)
    if command.role:
        obj["detail"] = command.role
    if command.person is None and command.color != PLAIN_COLOR:
        _set_object_color(obj, command.color)
    _validate_bounds(blueprint, tuple(obj["position"]), tuple(obj["size"]))
    return obj


def shape_of(obj: dict[str, Any]) -> int:
    """The shape a tree has in the studio: the one somebody picked, or the one its id comes to (`forest.ts`)."""
    picked = ((obj.get("asset") or {}).get("params") or {}).get("shape")
    if isinstance(picked, int):
        return picked
    value = 2166136261
    for letter in str(obj["id"]):
        value = (value ^ ord(letter)) * 16777619 & 0xFFFFFFFF
    return (value ^ value >> 15) % 60


def _choose(obj: dict[str, Any], picked: dict[str, Any]) -> None:
    """Writes down the shape of a tree, or which car a car is, where somebody picked one."""
    params = obj["asset"]["params"]
    if picked.get("shape") is not None:
        params["shape"] = picked["shape"]
    if car := picked.get("car"):
        # Where the finished model is missing, a van and a car are built from simple shapes.
        params |= {"car": car, "type": "van" if car == "van" else "car"}


def new_object(
    blueprint: EnvironmentBlueprint, command: AddObject, objects: list[dict[str, Any]], object_id: str = ""
) -> dict[str, Any]:
    """The object a command asks for. Its look follows from ``object_id``, which is a new one unless given."""
    if command.kind == "person":
        if sum(obj.get("kind") == "person" for obj in objects) >= MAX_PEOPLE:
            raise SceneEditError(f"A world can hold {MAX_PEOPLE} people.")
        return _new_person(blueprint, command, {str(obj.get("label")) for obj in objects})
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
        "id": object_id or f"edit_{uuid.uuid4().hex[:12]}",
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
        if kind == "wall":
            obj["_wall"] = walls.look(command.wall.model_dump() if command.wall else None)
        elif kind == "bridge":
            obj["_bridge"] = bridges.look(command.bridge.model_dump() if command.bridge else None)
        elif kind == "creature":
            own = None if command.color == PLAIN_COLOR else command.color
            obj["_creature"] = creatures.made(command.creature.model_dump(), own)
            obj["category"] = "Creatures"
    elif kind == "tree":
        obj["species"] = command.species or (
            blueprint.vegetation.species if blueprint.vegetation.species != "mixed" else "pine"
        )
    elif kind == "building":
        obj["_building_request"] = {
            "style": command.style,
            "floors": command.floors,
            "wall_material": command.wall_material,
            "window_grid": command.window_grid,
            "roof": command.roof,
            "door": command.door,
            "mood": command.mood,
            "surprise": command.surprise,
            "seed": command.seed,
        }
    decorate_assets(blueprint, [obj])
    _choose(obj, {"shape": command.shape, "car": command.car})
    if kind == "creature":
        if command.glow:
            _set_object_glow(obj, command.glow)
        return obj
    own = {"wall": walls, "bridge": bridges}.get(kind) if command.color == PLAIN_COLOR else None
    _set_object_color(obj, own.KINDS[obj["asset"]["params"]["material"]][1] if own else command.color)
    if command.glow:
        _set_object_glow(obj, command.glow)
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
        raise SceneEditError("There is nothing like that here to remove.")
    return selected


def _apply_update(
    blueprint: EnvironmentBlueprint,
    objects: list[dict[str, Any]],
    object_id: str,
    changes: dict[str, Any],
) -> None:
    obj = objects[_object_index(objects, object_id)]
    _ensure_assets(blueprint, [obj])
    custom_keys = ("floors", "style", "wall_material", "window_grid", "roof", "door", "seed", "mood", "surprise")
    custom_change = any(key in changes for key in custom_keys)
    if custom_change and obj.get("kind") != "building":
        raise SceneEditError("Building parameters can only be applied to a building.")
    is_wall = (obj.get("asset") or {}).get("archetype") == "wall"
    if "wall" in changes and not is_wall:
        raise SceneEditError("Only a wall can be made of something else or get an opening.")
    is_bridge = (obj.get("asset") or {}).get("archetype") == "bridge"
    if "bridge" in changes and not is_bridge:
        raise SceneEditError("Only a bridge can be made of what bridges are made of.")
    is_creature = (obj.get("asset") or {}).get("archetype") == "creature"
    if "creature" in changes and not is_creature:
        raise SceneEditError("Only a creature can get horns, wings, claws or another coat.")
    if "foliage" in changes and obj.get("kind") != "tree":
        raise SceneEditError("Foliage parameters can only be applied to vegetation.")
    if "shape" in changes and (obj.get("kind") != "tree" or obj.get("foliage")):
        raise SceneEditError("Only a tree has other shapes to grow in.")
    if "car" in changes and (obj.get("asset") or {}).get("archetype") != "vehicle":
        raise SceneEditError("Only a car can become another car.")
    previous_size = tuple(obj["size"])
    position = tuple(changes.get("position", obj["position"]))
    size = list(changes.get("size", obj["size"]))
    if "height" in changes:
        size[1] = changes["height"]
    if "footprint" in changes:
        size[0], size[2] = changes["footprint"]
    if obj.get("kind") == "person":
        if changes.get("material"):
            raise SceneEditError("People wear clothes instead of a surface. Change their colors.")
        # People grow as a whole, by their height.
        size = people.size_of(_person_height(size))
        if changes.get("person"):
            obj["person"] = copy.deepcopy(changes["person"])
            obj["color"], obj["accent"] = obj["person"]["jacket"], obj["person"]["trim"]
    elif "person" in changes:
        raise SceneEditError("Only people have clothes to change.")
    elif is_creature and any(key in changes for key in ("size", "height", "footprint")):
        # It grows as a whole, by the side that was pulled the furthest.
        grown = max((new / old for new, old in zip(size, obj["size"], strict=True) if old > 0),
                    key=lambda times: abs(math.log(max(1e-3, times))))
        size = [round(each * grown, 3) for each in obj["size"]]
        if kind := (changes.get("creature") or {}).get("kind"):
            size = creatures.sized(kind, changes.get("height") or changes.get("size", size)[1])
    size = tuple(size)
    _validate_bounds(blueprint, position, size)
    color = changes.get("color", obj.get("color"))
    if changes.get("material_on") == "roof" and obj.get("kind") != "building":
        raise SceneEditError("Only a building has a roof to cover.")
    covered = "roof_material" if changes.get("material_on") == "roof" else "material"
    if changes.get("clear_material"):
        obj.pop(covered, None)
    elif changes.get("material") is not None:
        obj[covered] = copy.deepcopy(changes["material"])
    for key in ("label", "position", "rotation_y"):
        if key in changes:
            obj[key] = list(changes[key]) if key == "position" else changes[key]
    size_change = any(key in changes for key in ("size", "height", "footprint"))
    # Another size makes it anew, and what somebody picked for it stays.
    picked = dict((obj.get("asset") or {}).get("params") or {})
    if "glow" in changes and obj.get("prop_kind") not in GLOWING:
        raise SceneEditError("Only a golem, a wraith and the eyes of a creature glow.")
    existing_parametric = obj.get("asset", {}).get("archetype") == "parametric_building"
    regenerate_parametric = obj.get("kind") == "building" and (
        custom_change or (existing_parametric and (size_change or "color" in changes))
    )
    if size_change:
        obj["size"] = list(size)
    if regenerate_parametric:
        previous_params = obj.get("asset", {}).get("params") or {}
        previous_grid = (previous_params.get("window_columns"), previous_params.get("window_rows"))
        request = {
            "style": previous_params.get("style", "modern"),
            "floors": previous_params.get("floors"),
            "wall_material": previous_params.get("wall_material", "concrete"),
            "window_grid": previous_grid if all(isinstance(value, int) for value in previous_grid) else None,
            "roof": previous_params.get("roof"),
            "door": previous_params.get("door", True),
            "seed": previous_params.get("seed"),
            "mood": previous_params.get("mood"),
            "surprise": previous_params.get("surprise"),
        }
        for key in custom_keys:
            if key in changes:
                request[key] = changes[key]
        if size_change and "floors" not in changes and previous_size[1] > 0:
            old_floors = int(request.get("floors") or max(1, round(previous_size[1] / 3.0)))
            request["floors"] = max(1, min(80, int(round(old_floors * size[1] / previous_size[1]))))
        if "color" in changes:
            obj["color"] = color
        obj["_building_request"] = request
        materials = obj.get("asset", {}).get("materials") or {}
        decorate_assets(blueprint, [obj])
        if "style" not in changes or changes["style"] == previous_params.get("style"):
            # Another floor or roof doesn't repaint the doors, frames and tiles.
            obj["asset"]["materials"] = {**materials, "body": obj["asset"]["materials"]["body"]}
    elif obj.get("foliage") or "foliage" in changes:
        if "foliage" in changes:
            obj["foliage"] = copy.deepcopy(changes["foliage"])
        if size_change or "foliage" in changes:
            obj["asset"] = foliage_asset(obj["foliage"], obj["size"], color)
    elif is_wall and (size_change or "wall" in changes):
        params = obj["asset"]["params"]
        obj.setdefault("prop_kind", "wall")
        obj["_wall"] = walls.merged(params, changes.get("wall"))
        if "color" not in changes and obj["_wall"]["material"] != params.get("material"):
            color = walls.KINDS[obj["_wall"]["material"]][1]
        decorate_assets(blueprint, [obj])
        _set_object_color(obj, color)
    elif is_bridge and (size_change or "bridge" in changes):
        params = obj["asset"]["params"]
        chosen = {key: value for key, value in (changes.get("bridge") or {}).items() if value is not None}
        obj.setdefault("prop_kind", "bridge")  # One from the library doesn't have it.
        obj["_bridge"] = bridges.look({key: params.get(key) for key in ("material", "fall")} | chosen)
        if "color" not in changes and obj["_bridge"]["material"] != params.get("material"):
            color = bridges.KINDS[obj["_bridge"]["material"]][1]
        decorate_assets(blueprint, [obj])
        _set_object_color(obj, color)
    elif is_creature:
        # Its colors first, so that red stripes on a black one stay red.
        if "color" in changes:
            _set_object_color(obj, color)
        if "creature" in changes:
            was, foe = obj["asset"]["params"].get("kind"), (obj.get("parts") or {}).get("foe")
            creatures.changed(obj["asset"], changes["creature"])
            if foe and "kind" in (changes["creature"] or {}):
                obj["parts"] = obj["parts"] | {"foe": creatures.fights_as(foe, was, changes["creature"]["kind"])}
            if "kind" in (changes["creature"] or {}) and not size_change:
                obj["size"] = creatures.sized(changes["creature"]["kind"], obj["size"][1])
    elif size_change and not obj.get("library_asset_id") and obj.get("kind") != "person":
        decorate_assets(blueprint, [obj])
    if obj.get("kind") in ("tree", "vehicle"):
        _choose(obj, picked | changes)
    if not regenerate_parametric and not is_creature and ("color" in changes or size_change):
        _set_object_color(obj, color)
    # Another size makes its surfaces anew, and what somebody let it glow in stays.
    if "glow" in changes or size_change and obj.get("prop_kind") in GLOWING and not is_creature:
        _set_object_glow(obj, changes.get("glow") or obj["accent"])


def _is_bridge(obj: dict[str, Any]) -> bool:
    return (obj.get("asset") or {}).get("archetype") == "bridge"


def _over_the_water(preview: dict[str, Any], obj: dict[str, Any]) -> dict[str, Any]:
    """The changes that lay a bridge across the water it was put on, or with both ends on the ground where it's dry."""
    x, _, z = obj["position"]
    long, _, wide = obj["size"]
    material = obj["asset"]["params"]["material"]
    waters = bridges.Waters(preview)
    span = bridges.across(waters, (x, z), wide) if waters.over(x, z) else None
    span = span or bridges.on_ground(waters, (x, z), float(obj.get("rotation_y") or 0), long)
    fall = round(span.high - span.low, 2)
    return span.stands() | {"size": bridges.usual_size(material, span.long, fall, wide), "bridge": {"fall": fall}}


def _on_its_banks(preview: dict[str, Any], obj: dict[str, Any], fields: dict[str, Any]) -> dict[str, Any]:
    """What else changes when a bridge is moved, turned or made longer: both its ends stay on the ground."""
    if not _is_bridge(obj) or not {"position", "rotation_y", "size"} & fields.keys():
        return {}
    if (fields.get("bridge") or {}).get("fall") is not None:
        return {}  # Its place was worked out already.
    (x, y, z), size = fields.get("position", obj["position"]), fields.get("size", obj["size"])
    was = obj["position"]
    if [x, z] == [was[0], was[2]] and y != was[1] and "size" not in fields and "rotation_y" not in fields:
        return {}  # Somebody lifts it.
    material = (fields.get("bridge") or {}).get("material") or obj["asset"]["params"]["material"]
    turn = float(fields.get("rotation_y", obj.get("rotation_y") or 0))
    span = bridges.on_ground(bridges.Waters(preview), (x, z), turn, size[0])
    fall, old = round(span.high - span.low, 2), float(obj["asset"]["params"].get("fall") or 0)
    rise = max(0.0, size[1] - bridges.DECK - bridges.RAIL - abs(old))
    high = bridges.DECK + bridges.RAIL + rise + abs(fall)
    return {"position": [x, round(span.low, 2), z], "size": [size[0], round(high, 2), size[2]],
            "bridge": {"material": material, "fall": fall}}


def _join_copies(copies: dict[str, str], objects: list[dict[str, Any]], replay: list[dict[str, Any]]) -> None:
    """A button and a door that were copied together work together. What stayed in another world is let go."""
    by_id = {obj.get("id"): obj for obj in objects}
    made = {entry["object"]["id"]: entry for entry in replay if entry["type"] == "add_object"}
    for object_id in copies.values():
        obj = by_id.get(object_id)
        parts = (obj or {}).get("parts")
        if obj is None or not parts or not parts.get("rules"):
            continue
        rules = []
        for rule in parts["rules"]:
            acts = [action | ({"object": copies.get(action["object"], action["object"])} if "object" in action else {})
                    for action in rule["do"]]
            acts = [action for action in acts if "object" not in action or action["object"] in by_id]
            if acts:
                rules.append(rule | {"do": acts})
        kept = {name: part for name, part in parts.items() if name != "rules"} | ({"rules": rules} if rules else {})
        for item in (obj, made[object_id]["object"]):
            _put_parts(item, kept)


def _put_grass(result: dict[str, Any], edit: dict[str, Any]) -> None:
    grass = with_grass(result.get("grass"), copy.deepcopy(edit["look"]), edit["points"], edit["radius"])
    if grass:
        result["grass"] = grass
    else:
        result.pop("grass", None)


def _put_swimming(result: dict[str, Any], swimming: dict[str, Any] | None) -> None:
    if swimming:
        result["swimming"] = dict(swimming)
    else:
        result.pop("swimming", None)


def _put_views(result: dict[str, Any], views: list[dict[str, Any]]) -> None:
    if views:
        result["views"] = copy.deepcopy(views)
    else:
        result.pop("views", None)


def _put_sounds(result: dict[str, Any], edit: dict[str, Any]) -> None:
    for part in ("sound", "music", "sound_files", "sound_versions"):
        if edit.get(part):
            result[part] = copy.deepcopy(edit[part])
        elif part in edit:
            result.pop(part, None)


def _put_parts(obj: dict[str, Any], parts: dict[str, Any] | None) -> None:
    if parts:
        obj["parts"] = copy.deepcopy(parts)
    else:
        obj.pop("parts", None)


# What is part of the land or of a street and can't get up and go.
ROOTED = ("tree", "building", "wall", "bridge")


def _fitting_parts(obj: dict[str, Any], objects: list[dict[str, Any]], parts: Parts | None) -> dict[str, Any] | None:
    """The parts as they are saved, once it's sure that this object can have them."""
    if parts is None:
        return None
    label = obj.get("label") or "This"
    if obj.get("kind") in ("tree", "person") and (
            parts.motion or parts.light or parts.item or parts.body):
        raise SceneEditError(f"{label} can speak and set other things off, but it can't move, shine or be picked up.")
    if parts.foe and obj.get("kind") in ROOTED:
        raise SceneEditError(f"{label} can't be an enemy, because it can't leave its place. A thing or a person can.")
    if parts.ally and obj.get("kind") != "person":
        raise SceneEditError(f"{label} can't fight at your side. Only people can.")
    present = {other.get("id") for other in objects}
    for rule in parts.rules:
        for action in rule.do:
            if action.object is not None and action.object not in present:
                raise SceneEditError(f"A rule of {label} asks for something that isn't in this world.")
    return parts.saved()


def ocean_of(scene_edits: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The ocean that saved changes gave a world, or None when it has none."""
    return next((edit["ocean"] for edit in reversed(scene_edits) if edit.get("type") == "set_ocean"), None)


def apply_scene_edit_log(
    blueprint: EnvironmentBlueprint, preview: dict[str, Any], scene_edits: list[dict[str, Any]]
) -> dict[str, Any]:
    """Replay saved object edits over a freshly built preview."""
    result = copy.deepcopy(preview)
    objects = result.setdefault("objects", [])
    # The sea comes in when it first did, the way the last change to it left it. What it covers is gone.
    sea, gone = ocean_of(scene_edits), None
    for edit in scene_edits:
        edit_type = edit.get("type")
        if edit_type == "set_ocean":
            if gone is None:
                gone = set(ocean.apply(result, sea)) if sea else set()
            continue
        if gone:
            if edit.get("object_id") in gone:
                continue
            if edit_type in ("set_group", "set_parts"):
                edit = edit | {"object_ids": [each for each in edit["object_ids"] if each not in gone]}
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
        elif edit_type == "set_group":
            for object_id in edit["object_ids"]:
                obj = objects[_object_index(objects, object_id)]
                obj["group_id"], obj["group_name"] = edit.get("group_id"), edit.get("group_name")
        elif edit_type == "set_parts":
            for object_id in edit["object_ids"]:
                _put_parts(objects[_object_index(objects, object_id)], edit.get("parts"))
        elif edit_type == "set_terrain_material":
            result["terrain_material"] = copy.deepcopy(edit.get("material"))
        elif edit_type == "set_grass":
            _put_grass(result, edit)
        elif edit_type == "set_music":
            if edit["music"]:
                result["music"] = copy.deepcopy(edit["music"])
            else:
                result.pop("music", None)
        elif edit_type in ("set_sound", "add_sound_file", "remove_sound_file", "add_sound_version",
                           "use_sound_version", "remove_sound_version"):
            _put_sounds(result, edit)
        elif edit_type == "set_swimming":
            _put_swimming(result, edit["swimming"])
        elif edit_type == "set_wind":
            result["wind"] = copy.deepcopy(edit["wind"])
            if result.get("atmosphere"):
                result["atmosphere"]["settings"]["wind"] = copy.deepcopy(edit["wind"])
        elif edit_type == "set_atmosphere":
            result["atmosphere"] = copy.deepcopy(edit["track"])
            result["wind"] = copy.deepcopy(edit["track"]["settings"]["wind"])
        elif edit_type == "set_atmosphere_presets":
            result["atmosphere_presets"] = copy.deepcopy(edit["presets"])
        elif edit_type == "set_water_features":
            result["water_features"] = copy.deepcopy(edit["features"])
            result["hidden_water_ids"] = list(edit["hidden"])
        elif edit_type == "set_views":
            _put_views(result, edit["views"])
        elif edit_type == "set_spells":
            result["spells"] = copy.deepcopy(edit["spells"])
        else:
            raise SceneEditError("A saved scene edit has an unknown command type; edit history cannot be replayed.")
    _refresh_preview_stats(result)
    return result


def apply_object_commands(
    blueprint: EnvironmentBlueprint,
    preview: dict[str, Any],
    commands: list[SceneEditCommand],
    library: dict[str, Any] | None = None,
    others: dict[str, list[dict[str, Any]]] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    """Apply object commands to a candidate preview and return replay log and user-facing changes.

    `others` holds the objects of other worlds that a copy may come from.
    """
    result = copy.deepcopy(preview)
    objects = result.setdefault("objects", [])
    replay: list[dict[str, Any]] = []
    changes: list[dict[str, Any]] = []
    big = preview.get("floors") or blueprint.terrain.size_m > 1000
    most = MAX_MASTER_OBJECTS if big else MAX_SCENE_OBJECTS
    # What was copied together, as old ID and new one.
    copies: dict[str, str] = {}

    for command in commands:
        if isinstance(command, SetOcean):
            raise SceneEditError("An ocean changes the land first. Ask for it on its own.")
        if isinstance(command, (SetAtmosphere, SaveAtmospherePreset, ApplyAtmospherePreset, SetLighting)):
            track = result.get("atmosphere")
            if isinstance(command, SaveAtmospherePreset):
                presets = result.setdefault("atmosphere_presets", {})
                if command.name not in presets and len(presets) >= 32:
                    raise SceneEditError("A project can save at most 32 atmosphere presets.")
                presets[command.name] = command.settings.model_dump(mode="json")
                replay.append({"type": "set_atmosphere_presets", "presets": copy.deepcopy(presets)})
            else:
                if isinstance(command, SetAtmosphere):
                    track = command.track.model_dump(mode="json")
                elif isinstance(command, ApplyAtmospherePreset):
                    saved = (result.get("atmosphere_presets") or {}).get(command.name)
                    if saved is None and command.name in BUILTIN_PRESETS:
                        saved = BUILTIN_PRESETS[command.name].model_dump(mode="json")
                    if saved is None:
                        raise SceneEditError("That atmosphere preset was not found.")
                    track = AtmosphereTrack(settings=AtmosphereSettings.model_validate(saved)).model_dump(mode="json")
                elif track:
                    track = copy.deepcopy(track)
                    settings = track["settings"]
                    if command.time_of_day is not None:
                        settings["hour"] = {"dawn": 6, "day": 12, "dusk": 18, "night": 0}[command.time_of_day]
                        settings["elevation"] = None
                    if command.weather is not None:
                        settings.update(WEATHER_SKIES[command.weather])
                        if command.weather == "storm":
                            settings["wind"] = {**settings["wind"], "strength": STORM_WIND}
                    if command.fog is not None:
                        settings["fog"] = command.fog
                    if any(value is not None for value in (command.time_of_day, command.weather, command.fog)):
                        track["keyframes"] = []
                        track["playing"] = False
                if track:
                    result["atmosphere"] = track
                    result["wind"] = copy.deepcopy(track["settings"]["wind"])
                    replay.append({"type": "set_atmosphere", "track": copy.deepcopy(track)})
            if not isinstance(command, SetLighting):
                changes.append({"type": command.type})
        elif isinstance(command, (UpsertWater, RemoveWater)):
            features = result.setdefault("water_features", [])
            hidden = result.setdefault("hidden_water_ids", [])
            original_ids = {river["id"] for river in result.get("rivers", [])}
            if isinstance(command, UpsertWater):
                feature = command.feature.model_dump(mode="json")
                feature["id"] = feature["id"] or "water_" + uuid.uuid4().hex[:12]
                if feature["id"] in original_ids:
                    hidden[:] = [value for value in hidden if value != feature["id"]]
                existing = next((i for i, item in enumerate(features) if item["id"] == feature["id"]), None)
                if existing is None:
                    if len(features) >= 64:
                        raise SceneEditError("A scene can contain at most 64 editable water features.")
                    features.append(feature)
                else:
                    features[existing] = feature
                changes.append({"type": command.type, "feature_id": feature["id"]})
            else:
                if command.feature_id not in original_ids and not any(f["id"] == command.feature_id for f in features):
                    raise SceneEditError("That water feature was not found.")
                features[:] = [f for f in features if f["id"] != command.feature_id]
                if command.feature_id in original_ids and command.feature_id not in hidden:
                    hidden.append(command.feature_id)
                changes.append({"type": command.type, "feature_id": command.feature_id})
            replay.append({"type": "set_water_features", "features": copy.deepcopy(features), "hidden": list(hidden),
                           "feature_id": changes[-1]["feature_id"]})
        elif isinstance(command, (SetSpell, RemoveSpell)):
            spells = list(result.get("spells") or [])
            if isinstance(command, SetSpell):
                try:
                    spells, made = with_spell(spells, command.spell)
                except ValueError as exc:
                    raise SceneEditError(str(exc)) from exc
                changes.append({"type": command.type, "spell_id": made["id"], "spell": copy.deepcopy(made)})
            else:
                gone = next((spell for spell in spells if spell["id"] == command.spell_id), None)
                if gone is None:
                    raise SceneEditError("That spell isn't in this world any more.")
                spells.remove(gone)
                changes.append({"type": command.type, "spell_id": gone["id"], "spell": copy.deepcopy(gone)})
            result["spells"] = spells
            replay.append({"type": "set_spells", "spells": copy.deepcopy(spells), "spell_id": changes[-1]["spell_id"]})
        elif isinstance(command, ScatterFoliage):
            touches = [command.settings.center, *command.path]
            if len(objects) + command.settings.count * len(touches) > most:
                raise SceneEditError(f"A world can hold {most} things. Plant fewer, or clear some first.")
            placed: list[dict[str, Any]] = []
            for index, center in enumerate(touches):
                seed = (command.settings.seed + index * 7919) % 1_000_001
                touch = command.settings.model_copy(update={"center": center, "seed": seed})
                placed.extend(scatter(result["terrain"], objects, touch, placed))
            if not placed:
                raise SceneEditError("Nothing can grow there. Try drier or flatter ground, or 'Any ground'.")
            objects.extend(placed)
            replay.extend({"type": "add_object", "object": copy.deepcopy(obj)} for obj in placed)
            changes.append({"type": command.type, "object_ids": [obj["id"] for obj in placed]})
        elif isinstance(command, EraseFoliage):
            ids = [obj["id"] for obj in objects if obj.get("kind") == "tree" and
                   any(math.hypot(obj["position"][0] - x, obj["position"][2] - z) <= command.radius
                       for x, z in (command.center, *command.path))]
            if not ids:
                raise SceneEditError("There are no plants there to clear.")
            objects[:] = [obj for obj in objects if obj["id"] not in ids]
            replay.append({"type": "delete_objects", "object_ids": ids})
            changes.append({"type": command.type, "object_ids": ids})
        elif isinstance(command, SetMusic):
            music = None
            if command.piece:
                volume = command.volume or (result.get("music") or {}).get("volume") or 1
                piece = fitting(result) if command.piece == "fitting" else command.piece
                music = Music(piece=piece, volume=volume, take=command.take).saved()
                result["music"] = music
            else:
                result.pop("music", None)
            replay.append({"type": command.type, "music": music})
            changes.append({"type": command.type, "piece": music and music["piece"]})
        elif isinstance(command, SetSound):
            try:
                sound, music = with_nature(result, command.of) if command.on else with_sound(
                    result, command.of, command.volume, command.by, command.pitch, command.takes, command.set)
            except ValueError as error:
                raise SceneEditError(str(error)) from error
            cut = sound_versions.follow(result, command.of, command.takes) if command.takes else {}
            replay.append({"type": command.type, "sound": sound, "music": music} | cut)
            _put_sounds(result, replay[-1])
            first = KINDS[0] if command.of == "everything" else command.of
            shown = music if command.of == "music" else sound.get(first)
            changes.append({"type": command.type, "of": command.of, "pitch": command.pitch,
                            "volume": None if command.volume is None and command.by is None
                            else (shown or {"volume": 1})["volume"],
                            "takes": None if command.takes is None else len(command.takes), "set": command.set,
                            **({"on": True} if command.on else {})})
        elif isinstance(command, (AddSoundFile, RemoveSoundFile)):
            files = dict(result.get("sound_files") or {})
            if isinstance(command, AddSoundFile):
                files[command.file] = command.about.model_dump()
                replay.append({"type": command.type, "sound_files": files})
            elif files.pop(command.file, None) is None:
                raise SceneEditError("This file is no longer in the list.")
            else:
                replay.append({"type": command.type, "sound_files": files}
                              | sound_versions.without_file(result, command.file))
            _put_sounds(result, replay[-1])
            changes.append({"type": command.type})
        elif isinstance(command, (AddSoundVersion, UseSoundVersion, RemoveSoundVersion)):
            put = {"add_sound_version": sound_versions.add_version, "use_sound_version": sound_versions.use_version,
                   "remove_sound_version": sound_versions.remove_version}[command.type]
            try:
                replay.append({"type": command.type} | put(result, command.of, command.version))
            except ValueError as error:
                raise SceneEditError(str(error)) from error
            _put_sounds(result, replay[-1])
            changes.append({"type": command.type, "of": command.of})
        elif isinstance(command, SetSwimming):
            swimming = with_swimming(result, command.speed, command.by, command.depth, command.breath)
            _put_swimming(result, swimming)
            replay.append({"type": command.type, "swimming": swimming})
            asked = [name for name in ("speed", "depth", "breath") if getattr(command, name) is not None
                     or name == "speed" and command.by is not None]
            changes.append({"type": command.type, "swimming": swimming, "asked": asked})
        elif isinstance(command, SetViews):
            views = [view.model_dump(mode="json") for view in command.views]
            kept, now = ({view["name"] for view in some} for some in (result.get("views") or [], views))
            _put_views(result, views)
            replay.append({"type": command.type, "views": views})
            changes.append({"type": command.type, "added": sorted(now - kept), "removed": sorted(kept - now)})
        elif isinstance(command, SetWind):
            wind = command.wind.model_dump(mode="json")
            result["wind"] = wind
            if result.get("atmosphere"):
                result["atmosphere"]["settings"]["wind"] = copy.deepcopy(wind)
            replay.append({"type": command.type, "wind": wind})
            changes.append({"type": command.type})
        elif isinstance(command, SetTerrainMaterial):
            material = command.material.model_dump(mode="json") if command.material else None
            result["terrain_material"] = material
            replay.append({"type": command.type, "material": material})
            changes.append({"type": command.type})
        elif isinstance(command, SetGrass):
            look = look_of(command.look, (result.get("grass") or {}).get("look"))
            replay.append({"type": command.type, "look": look, "points": [list(point) for point in command.points],
                           "radius": command.radius})
            _put_grass(result, replay[-1])
            changes.append({"type": command.type, "everywhere": not command.points})
        elif isinstance(command, (AddAssetInstance, DuplicateObject)):
            if len(objects) >= most:
                raise SceneEditError(f"A scene can contain at most {most} objects.")
            object_id = "edit_" + uuid.uuid4().hex[:12]
            if isinstance(command, AddAssetInstance):
                entry = (library or {}).get(command.asset_id)
                if entry is None:
                    raise SceneEditError("That isn't in this world's library. Open Add to see what is.")
                make = created.instance if entry["source"] == created.SOURCE else instance
                obj = make(entry, list(command.position), command.rotation_y, object_id)
                if entry.get("prop_kind") == "button":
                    _put_parts(obj, _fitting_parts(obj, objects, _behave("button", obj, objects)))
            else:
                source = (others or {}).get(command.from_project, objects) if command.from_project else objects
                obj = copy.deepcopy(source[_object_index(source, command.object_id)])
                label = obj["label"] + " copy" if source is objects else obj["label"]
                obj.update(id=object_id, position=list(command.position), label=label[:80])
                obj.pop("group_id", None)
                obj.pop("group_name", None)
                copies[command.object_id] = object_id
                if obj["kind"] == "person":
                    taken = {str(other.get("label")) for other in objects}
                    rng = random.Random(object_id)
                    obj["label"] = people.new_name(rng, obj["person"]["body"], taken)
                    obj["person"]["face"] = rng.randrange(1, 1_000_000)
            if _is_bridge(obj):
                _apply_update(blueprint, [obj], obj["id"], _over_the_water(result, obj))
            _validate_bounds(blueprint, tuple(obj["position"]), tuple(obj["size"]))
            objects.append(obj)
            replay.append({"type": "add_object", "object": copy.deepcopy(obj)})
            changes.append({"type": command.type, "object_id": object_id, "label": obj["label"]})
        elif isinstance(command, ReplaceModel):
            entry = (library or {}).get(command.asset_id)
            if entry is None:
                raise SceneEditError("That isn't in this world's library. Open Add to see what is.")
            ids, which = list(dict.fromkeys(command.object_ids)), model_versions.new_id()
            for object_id in ids:
                obj = objects[_object_index(objects, object_id)]
                if obj["kind"] == "person":
                    raise SceneEditError("A person moves with a skeleton, so their model can't be swapped.")
                scale = [now / was for now, was in zip(obj["size"], command.was or obj["size"], strict=True)]
                x, y, z = (value * by for value, by in zip(command.offset, scale, strict=True))
                turn = obj["rotation_y"]
                spot = [obj["position"][0] + x * math.cos(turn) + z * math.sin(turn), obj["position"][1] + y,
                        obj["position"][2] - x * math.sin(turn) + z * math.cos(turn)]
                new = instance(entry, [round(value, 4) for value in spot], turn, object_id)
                new["size"] = [round(value * by, 4) for value, by in zip(entry["size"], scale, strict=True)]
                _validate_bounds(blueprint, tuple(new["position"]), tuple(new["size"]))
                kept = {name: obj[name] for name in ("label", "group_id", "group_name", "parts") if obj.get(name)}
                before = copy.deepcopy(obj)
                obj.clear()
                obj.update(new, **kept)
                if command.version:
                    try:
                        model_versions.add_version(before, obj, command.version, which)
                    except ValueError as exc:
                        raise SceneEditError(str(exc)) from exc
                replay += [{"type": "delete_objects", "object_ids": [object_id]},
                           {"type": "add_object", "object": copy.deepcopy(obj)}]
            changes.append({"type": command.type, "object_ids": ids, "label": entry["label"]})
        elif isinstance(command, (UseModelVersion, RemoveModelVersion)):
            ids = list(dict.fromkeys(command.object_ids))
            uses = isinstance(command, UseModelVersion)
            change = model_versions.use_version if uses else model_versions.remove_version
            for object_id in ids:
                obj = objects[_object_index(objects, object_id)]
                try:
                    now = change(obj, command.version)
                except ValueError as exc:
                    raise SceneEditError(str(exc)) from exc
                _validate_bounds(blueprint, tuple(now["position"]), tuple(now["size"]))
                obj.clear()
                obj.update(now)
                replay += [{"type": "delete_objects", "object_ids": [object_id]},
                           {"type": "add_object", "object": copy.deepcopy(obj)}]
            changes.append({"type": command.type, "object_ids": ids, "label": obj["label"]})
        elif isinstance(command, GroupObjects):
            ids = list(dict.fromkeys(command.object_ids))
            selected = [objects[_object_index(objects, object_id)] for object_id in ids]
            group_id = "group_" + uuid.uuid4().hex[:12] if command.name else None
            for obj in selected:
                obj["group_id"], obj["group_name"] = group_id, command.name
            replay.append({"type": "set_group", "object_ids": ids, "group_id": group_id, "group_name": command.name})
            changes.append({"type": command.type, "object_ids": ids, "label": command.name or "Ungrouped"})
        elif isinstance(command, (SetParts, GiveBehaviour)):
            ids = list(dict.fromkeys(command.object_ids))
            for object_id in ids:
                obj = objects[_object_index(objects, object_id)]
                parts = command.parts if isinstance(command, SetParts) else _behave(
                    command.behaviour, obj, objects, text=command.text, target=command.target)
                saved = _fitting_parts(obj, objects, parts)
                # Something to say, or nothing to do, doesn't take anybody from the player's side. Being an enemy does.
                ally = (obj.get("parts") or {}).get("ally")
                if ally and isinstance(command, GiveBehaviour) and command.behaviour != "enemy":
                    saved = {**(saved or {}), "ally": ally}
                _put_parts(obj, saved)
                replay.append({"type": "set_parts", "object_ids": [object_id], "parts": copy.deepcopy(saved)})
            changes.append({"type": "set_parts", "object_ids": ids,
                            "behaviour": command.behaviour if isinstance(command, GiveBehaviour) else None})
        elif isinstance(command, AddObject):
            if len(objects) >= most:
                raise SceneEditError(f"A scene can contain at most {most} objects.")
            obj = new_object(blueprint, command, objects)
            if command.parts:
                _put_parts(obj, _fitting_parts(obj, objects, command.parts))
            elif does := command.behaviour or USUAL.get(command.kind):
                _put_parts(obj, _fitting_parts(obj, objects, _behave(does, obj, objects, text=command.text)))
            objects.append(obj)
            replay.append({"type": "add_object", "object": copy.deepcopy(obj)})
            changes.append({"type": command.type, "object_id": obj["id"], "label": obj["label"]})
        elif isinstance(command, UpdateObject):
            fields = command.model_dump(mode="json", exclude={"type", "object_id"}, exclude_none=True)
            fields |= _on_its_banks(result, objects[_object_index(objects, command.object_id)], fields)
            _apply_update(blueprint, objects, command.object_id, fields)
            replay.append({"type": "update_object", "object_id": command.object_id, "changes": fields})
            changes.append({"type": command.type, "object_id": command.object_id, "values": fields})
        elif isinstance(command, MoveObject) and _is_bridge(objects[_object_index(objects, command.object_id)]):
            obj = objects[_object_index(objects, command.object_id)]
            before, fields = obj["position"], {"position": list(command.position)}
            if command.rotation_y is not None:
                fields["rotation_y"] = command.rotation_y
            fields |= _on_its_banks(result, obj, fields)
            _apply_update(blueprint, objects, command.object_id, fields)
            replay.append({"type": "update_object", "object_id": command.object_id, "changes": fields})
            changes.append({"type": command.type, "object_id": command.object_id, "from": before,
                            "to": fields["position"]})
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
            removed = set(_select_objects(objects, command))
            objects[:] = [obj for obj in objects if obj.get("id") not in removed]
            replay.append({"type": "delete_objects", "object_ids": sorted(str(value) for value in removed)})
            changes.append({"type": command.type, "object_ids": sorted(str(value) for value in removed)})

    _join_copies(copies, objects, replay)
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
        if obj.get("kind") == "person":
            continue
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


def object_delta(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, Any]]:
    """Record only changed objects and their positions in the scene list."""
    old = {obj["id"]: (index, obj) for index, obj in enumerate(before.get("objects") or [])}
    new = {obj["id"]: (index, obj) for index, obj in enumerate(after.get("objects") or [])}
    return [
        {"id": object_id, "before": old.get(object_id), "after": new.get(object_id)}
        for object_id in sorted(old.keys() | new.keys())
        if old.get(object_id, (None, None))[1] != new.get(object_id, (None, None))[1]
    ]


def restore_object_deltas(
    preview: dict[str, Any], entries: list[dict[str, Any]], *, forward: bool
) -> dict[str, Any]:
    result = {**preview, "objects": list(preview.get("objects") or []),
              "stats": dict(preview.get("stats") or {}), "assets": dict(preview.get("assets") or {})}
    objects = result["objects"]
    for entry in entries if forward else reversed(entries):
        delta = entry["object_delta"]
        changed = {item["id"] for item in delta}
        objects[:] = [obj for obj in objects if obj["id"] not in changed]
        snapshots = [item["after" if forward else "before"] for item in delta]
        for index, obj in sorted((item for item in snapshots if item is not None), key=lambda item: item[0]):
            objects.insert(index, copy.deepcopy(obj))
    _refresh_preview_stats(result)
    return result
