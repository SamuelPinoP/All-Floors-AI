"""Editable PBR material settings for objects and the ground."""

from __future__ import annotations

import base64
import binascii
import struct
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services import own_pictures

Channel = Literal["base_color", "roughness", "metalness", "normal", "opacity"]
Unit = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Scale = Annotated[float, Field(ge=0.01, le=100, allow_inf_nan=False)]
Offset = Annotated[float, Field(ge=-100, le=100, allow_inf_nan=False)]


class MaterialSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_color: str = Field(default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    roughness: Unit = 0.5
    metalness: Unit = 0
    opacity: Unit = 1
    uv_scale: tuple[Scale, Scale] = (1, 1)
    uv_offset: tuple[Offset, Offset] = (0, 0)
    uv_rotation: Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)] = 0
    maps: dict[Channel, str] = Field(default_factory=dict)

    @field_validator("maps")
    @classmethod
    def png_maps(cls, maps: dict[Channel, str]) -> dict[Channel, str]:
        for value in maps.values():
            # A large picture is a file of its own, and the world only names it.
            if own_pictures.NAME.match(value):
                continue
            if not value.startswith("data:image/png;base64,") or len(value) > 1_400_000:
                raise ValueError("Texture maps must be PNG images up to 1 MB.")
            try:
                raw = base64.b64decode(value.split(",", 1)[1], validate=True)
            except (ValueError, binascii.Error) as exc:
                raise ValueError("Texture maps must contain valid PNG data.") from exc
            if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n" or raw[12:16] != b"IHDR":
                raise ValueError("Texture maps must be PNG images.")
            width, height = struct.unpack(">II", raw[16:24])
            if not 1 <= width <= 2048 or not 1 <= height <= 2048:
                raise ValueError("Texture dimensions must be between 1 and 2048 pixels.")
            if len(raw) < 29 or raw[24] != 8 or raw[25] not in (0, 2, 3, 4, 6) or raw[28] != 0:
                raise ValueError("Texture maps must be non-interlaced 8-bit PNG images.")
        return maps
