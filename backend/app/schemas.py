"""Validated scene specification (the contract between AI and engines).

The language model never calls code. It emits this structure, the backend
validates it, and only registered operations can act on it.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Theme = Literal[
    "cyberpunk", "coastal", "natural", "industrial", "fantasy", "modern", "post_apocalyptic"
]
TerrainPreset = Literal[
    "island",
    "mountainous_island",
    "coastal",
    "mountains",
    "hills",
    "valley",
    "canyon",
    "plateau",
    "lake",
    "flat",
]
BuildingStyle = Literal[
    "futuristic", "cyberpunk", "industrial", "modular", "residential", "brutalist"
]
RoadNetwork = Literal["grid", "radial", "organic", "minimal", "none"]
PropKind = Literal[
    "streetlight",
    "vending_machine",
    "neon_sign",
    "billboard",
    "bench",
    "vehicle",
    "planter",
    "crate",
    "antenna",
    "dumpster",
]
VegetationSpecies = Literal[
    "pine", "broadleaf", "palm", "mixed", "dead", "dry", "oak", "birch", "willow", "poplar", "apple",
]
SnowCover = Literal["auto", "none", "peaks", "covered"]
Nature = Literal["wind", "leaves", "stream", "shore", "rain", "thunder", "bird", "crickets"]
TimeOfDay = Literal["dawn", "day", "dusk", "night"]
Weather = Literal["clear", "overcast", "foggy", "rain", "storm", "snow"]
District = Literal["core", "waterfront", "spread"]
ArtPalette = Literal["cinematic", "vivid", "muted", "noir", "neon", "pastel"]
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class TerrainSpec(StrictModel):
    preset: TerrainPreset = "hills"
    size_m: float = Field(default=800, ge=100, le=2000)
    relief_m: float = Field(default=120, ge=4, le=450)
    water_coverage: float = Field(default=0.35, ge=0, le=1)
    roughness: float = Field(default=0.55, ge=0, le=1)
    seed: int = Field(default=20261, ge=0, le=2_147_483_647)
    # "auto" keeps snow to high mountains; "peaks" puts it on the heights of any land.
    snow: SnowCover = "auto"


class BuildingSpec(StrictModel):
    count: int = Field(default=12, ge=0, le=60)
    style: BuildingStyle = "futuristic"
    min_height_m: float = Field(default=18, ge=4, le=200)
    max_height_m: float = Field(default=90, ge=4, le=260)
    footprint_m: float = Field(default=18, ge=6, le=60)
    footprint_depth_m: float | None = Field(default=None, ge=6, le=60)
    district: District = "core"
    # Fences, vegetable beds and a path to the door, for homes in a village.
    gardens: bool = True

    @model_validator(mode="after")
    def _order_heights(self) -> "BuildingSpec":
        if self.max_height_m < self.min_height_m:
            self.max_height_m = self.min_height_m
        return self


class RoadSpec(StrictModel):
    network: RoadNetwork = "grid"
    width_m: float = Field(default=12, ge=4, le=30)
    main_roads: int = Field(default=4, ge=0, le=8)
    sidewalks: bool = True


class PropSpec(StrictModel):
    kind: PropKind
    count: int = Field(default=6, ge=0, le=120)


class PeopleSpec(StrictModel):
    # Plans saved before people existed have none, so their worlds stay as they were.
    count: int = Field(default=0, ge=0, le=60)


# Trees in one world, on 2 km of land.
MAX_TREES = 3000


class VegetationSpec(StrictModel):
    species: VegetationSpecies = "mixed"
    count: int = Field(default=120, ge=0, le=MAX_TREES)
    # Oaks, birches, willows and others in one wood, each where it grows. Plans saved before trees had kinds have none
    # of it, so their woods stay as they were.
    kinds: bool = False


class WaterSpec(StrictModel):
    sea: bool = False
    river: bool = False
    # How many rivers, the largest first. Only used when ``river`` is on.
    river_count: int = Field(default=2, ge=1, le=5)
    lake: bool = False


class LightingSpec(StrictModel):
    time_of_day: TimeOfDay = "day"
    weather: Weather = "clear"
    fog: float = Field(default=0.25, ge=0, le=1)
    neon: bool = False


class ArtDirectionSpec(StrictModel):
    """The model's aesthetic choices. Engines apply them to colours and light."""

    palette: ArtPalette = "cinematic"
    accent_color: str = "#7fe8ff"
    secondary_color: str = "#ffd9a1"

    @field_validator("accent_color", "secondary_color", mode="before")
    @classmethod
    def _hex_colour(cls, value: object) -> str:
        text = str(value).strip()
        if re.fullmatch(r"#[0-9a-fA-F]{3}", text):
            text = "#" + "".join(char * 2 for char in text[1:])
        if not HEX_COLOR.match(text):
            raise ValueError("colour must be a six-digit hex value such as #57c7ff")
        return text.lower()


class EnvironmentBlueprint(StrictModel):
    name: str = Field(default="Untitled Environment", min_length=1, max_length=60)
    summary: str = Field(default="", max_length=400)
    theme: Theme = "natural"
    terrain: TerrainSpec = Field(default_factory=TerrainSpec)
    buildings: BuildingSpec = Field(default_factory=BuildingSpec)
    roads: RoadSpec = Field(default_factory=RoadSpec)
    props: list[PropSpec] = Field(default_factory=list, max_length=10)
    vegetation: VegetationSpec = Field(default_factory=VegetationSpec)
    people: PeopleSpec = Field(default_factory=PeopleSpec)
    water: WaterSpec = Field(default_factory=WaterSpec)
    lighting: LightingSpec = Field(default_factory=LightingSpec)
    art_direction: ArtDirectionSpec = Field(default_factory=ArtDirectionSpec)
    district_focus: str = Field(default="city center", max_length=80)
    key_landmarks: list[str] = Field(default_factory=list, max_length=8)
    assumptions: list[str] = Field(default_factory=list, max_length=8)
    # What the prompt asked for that no engine builds yet, so it can be reported.
    not_built: list[str] = Field(default_factory=list, max_length=24)
    # The sounds of nature that the prompt asked for (#522). An older world has no list, and is heard as it was.
    heard: list[Nature] | None = None

    @field_validator("name", "summary", "district_focus", mode="before")
    @classmethod
    def _text(cls, value: object) -> str:
        return str(value).strip() if value is not None else ""


class ValidationCheck(StrictModel):
    id: str
    label: str
    status: Literal["pass", "warn", "fail"]
    detail: str


class ValidationReport(StrictModel):
    ok: bool
    checks: list[ValidationCheck]
    repairs: list[str]
    errors: list[str]


class PlanTask(StrictModel):
    id: str
    op: str
    title: str
    subsystem: str
    status: Literal["planned", "running", "done", "deferred", "failed"] = "planned"
    depends_on: list[str] = Field(default_factory=list)
    params: str = ""
    milestone: str = "M0"
    implemented: bool = True
    duration_ms: int | None = None
    detail: str | None = None


class TaskPlan(StrictModel):
    seed: int
    tasks: list[PlanTask]
    summary: dict[str, int]


class EngineInfo(StrictModel):
    kind: Literal["llm", "heuristic"]
    ai: bool
    name: str
    provider: str
    local: bool = True
    model_file: str | None = None
    duration_ms: int | None = None
    load_ms: int | None = None
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    tokens_per_second: float | None = None
    attempts: int = 1
    normalizations: list[str] = Field(default_factory=list)
    fallback_reason: str | None = None
