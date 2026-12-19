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


def water_geometry(feature: dict) -> tuple[list[float], list[int]]:
    """Create a horizontal ellipse or a path ribbon with a submerged edge."""
    path, width = feature["points"], feature["width"]
    positions: list[float] = []
    faces: list[int] = []
    if feature["kind"] == "surface":
        a, b = path[0], path[1]
        dx, dz = b[0] - a[0], b[2] - a[2]
        length = math.hypot(dx, dz) or width
        ux, uz = (dx / length, dz / length) if dx or dz else (1, 0)
        positions.extend((a[0], a[1], a[2]))
        for i in range(32):
            angle = math.tau * i / 32
            along, across = math.cos(angle) * length, math.sin(angle) * width / 2
            positions.extend((a[0] + ux * along - uz * across, a[1], a[2] + uz * along + ux * across))
            faces.extend((0, i + 1, (i + 1) % 32 + 1))
        for i in range(32):
            top = 1 + i
            positions.extend((positions[top * 3], a[1] - feature["depth"], positions[top * 3 + 2]))
            nxt = 1 + (i + 1) % 32
            faces.extend((top, nxt, 33 + i, 33 + i, nxt, 33 + (i + 1) % 32))
        return positions, faces
    for i, p in enumerate(path):
        before, after = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        dx, dz = after[0] - before[0], after[2] - before[2]
        length = math.hypot(dx, dz)
        nx, nz = (-dz / length, dx / length) if length else (1, 0)
        for sign in (-1, 1):
            positions.extend((p[0] + sign * nx * width / 2, p[1], p[2] + sign * nz * width / 2))
        if i:
            j = (i - 1) * 2
            faces.extend((j, j + 2, j + 1, j + 1, j + 2, j + 3))
    start = len(positions) // 3
    for i, p in enumerate(path):
        for side in (0, 1):
            top = i * 2 + side
            positions.extend((positions[top * 3], p[1] - feature["depth"], positions[top * 3 + 2]))
            if i:
                prev = (i - 1) * 2 + side
                faces.extend((prev, top, start + prev, start + prev, top, start + top))
    return positions, faces
