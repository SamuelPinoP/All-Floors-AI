"""Editable atmosphere settings, presets and animation tracks."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.services.foliage import WindSettings

Color = str

# What each kind of weather sets on the sky. The studio's own (viewport/atmosphere.ts) match these.
WEATHER_SKIES: dict[str, dict[str, float]] = {
    "clear": {"rain": 0, "snow": 0, "cloud": 0.38},
    "overcast": {"rain": 0, "snow": 0, "cloud": 0.9},
    "foggy": {"rain": 0, "snow": 0, "cloud": 0.9},
    "rain": {"rain": 0.8, "snow": 0, "cloud": 0.9},
    "storm": {"rain": 1, "snow": 0, "cloud": 1},
    "snow": {"rain": 0, "snow": 0.8, "cloud": 0.85},
}
# A storm bends the trees. Other weather keeps the wind that was set.
STORM_WIND = 0.95


class AtmosphereSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hour: float = Field(default=12, ge=0, le=24, allow_inf_nan=False)
    azimuth: float = Field(default=35, ge=-360, le=360, allow_inf_nan=False)
    elevation: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    sun_intensity: float = Field(default=2.8, ge=0, le=10, allow_inf_nan=False)
    sky_intensity: float = Field(default=0.85, ge=0, le=5, allow_inf_nan=False)
    exposure: float = Field(default=1, ge=0.1, le=4, allow_inf_nan=False)
    fog: float = Field(default=0.25, ge=0, le=1, allow_inf_nan=False)
    rain: float = Field(default=0, ge=0, le=1, allow_inf_nan=False)
    snow: float = Field(default=0, ge=0, le=1, allow_inf_nan=False)
    cloud: float = Field(default=0.38, ge=0, le=1, allow_inf_nan=False)
    sky_top: Color = Field(default="#5d8fca", pattern=r"^#[0-9a-fA-F]{6}$")
    horizon: Color = Field(default="#c7dcef", pattern=r"^#[0-9a-fA-F]{6}$")
    fog_color: Color = Field(default="#b9cfe6", pattern=r"^#[0-9a-fA-F]{6}$")
    sun_color: Color = Field(default="#fff2d8", pattern=r"^#[0-9a-fA-F]{6}$")
    wind: WindSettings = Field(default_factory=WindSettings)


class AtmosphereKeyframe(BaseModel):
    model_config = ConfigDict(extra="forbid")
    time: float = Field(ge=0, le=1, allow_inf_nan=False)
    settings: AtmosphereSettings


class AtmosphereTrack(BaseModel):
    model_config = ConfigDict(extra="forbid")
    settings: AtmosphereSettings = Field(default_factory=AtmosphereSettings)
    keyframes: list[AtmosphereKeyframe] = Field(default_factory=list, max_length=16)
    duration: float = Field(default=60, ge=5, le=600, allow_inf_nan=False)
    cursor: float = Field(default=0, ge=0, le=1, allow_inf_nan=False)
    playing: bool = False

    @model_validator(mode="after")
    def _ordered(self) -> AtmosphereTrack:
        times = [frame.time for frame in self.keyframes]
        if times != sorted(set(times)):
            raise ValueError("Keyframe times must be unique and ordered.")
        return self


PresetName = Literal["Sunlit valley", "Rainy forest"]

BUILTIN_PRESETS = {
    "Sunlit valley": AtmosphereSettings(hour=10, azimuth=35, sun_intensity=3.2, sky_intensity=0.95,
                                         fog=0.15, cloud=0.25),
    "Rainy forest": AtmosphereSettings(
        hour=15, azimuth=65, sun_intensity=0.9, sky_intensity=1.1, exposure=1.15, fog=0.57,
        rain=0.8, cloud=0.9, sky_top="#536779", horizon="#9aabb6", fog_color="#8397a1",
        sun_color="#d5e5f2", wind=WindSettings(direction=80, strength=0.8, speed=1.5),
    ),
}
