"""Editable water features and their export geometry."""

from __future__ import annotations

import math
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

WaterPoint = tuple[Annotated[float, Field(ge=-2000, le=2000, allow_inf_nan=False)],
                   Annotated[float, Field(ge=-500, le=1000, allow_inf_nan=False)],
                   Annotated[float, Field(ge=-2000, le=2000, allow_inf_nan=False)]]


class WaterFeature(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str | None = Field(default=None, min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    label: str = Field(default="Water feature", min_length=1, max_length=80)
    kind: Literal["surface", "river", "waterfall"] = "river"
    points: list[WaterPoint] = Field(min_length=2, max_length=32)
    width: float = Field(default=8, ge=0.5, le=200, allow_inf_nan=False)
    depth: float = Field(default=1, ge=0.05, le=30, allow_inf_nan=False)
    speed: float = Field(default=1, ge=0, le=5, allow_inf_nan=False)
    foam: float = Field(default=0.5, ge=0, le=1, allow_inf_nan=False)
    splash: float = Field(default=0.5, ge=0, le=1, allow_inf_nan=False)
    color: str = Field(default="#348f9d", pattern=r"^#[0-9a-fA-F]{6}$")
    opacity: float = Field(default=0.9, ge=0.1, le=1, allow_inf_nan=False)
    roughness: float = Field(default=0.18, ge=0.02, le=1, allow_inf_nan=False)

    @model_validator(mode="after")
    def _valid_path(self) -> WaterFeature:
        if self.kind == "surface" and math.hypot(self.points[1][0] - self.points[0][0],
                                                 self.points[1][2] - self.points[0][2]) < 0.01:
            raise ValueError("A surface needs distinct center and radius points.")
        if any(math.dist(a, b) < 0.01 for a, b in zip(self.points, self.points[1:], strict=False)):
            raise ValueError("Consecutive water points must be distinct.")
        return self
