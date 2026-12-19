"""Editable PBR material settings shared by scene edits and exports."""

from __future__ import annotations

import base64
import binascii
import struct
import zlib
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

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


def texture_bytes(data_url: str) -> bytes:
    return base64.b64decode(data_url.split(",", 1)[1])


def _png_rgba(data: bytes) -> tuple[int, int, bytearray]:
    """Read the supported 8-bit PNG formats for glTF channel packing."""
    width, height, _, kind = struct.unpack(">IIBB", data[16:26])
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[kind]
    compressed, palette, alpha = bytearray(), b"", b""
    offset = 8
    while offset + 12 <= len(data):
        length = struct.unpack_from(">I", data, offset)[0]
        tag = data[offset + 4:offset + 8]
        chunk = data[offset + 8:offset + 8 + length]
        if tag == b"IDAT":
            compressed.extend(chunk)
        elif tag == b"PLTE":
            palette = chunk
        elif tag == b"tRNS":
            alpha = chunk
        elif tag == b"IEND":
            break
        offset += length + 12
    stride = width * channels
    raw = zlib.decompress(compressed)
    if len(raw) != (stride + 1) * height:
        raise ValueError("Texture PNG has an invalid pixel layout.")
    previous = bytearray(stride)
    pixels = bytearray()
    for y in range(height):
        start = y * (stride + 1)
        filtering = raw[start]
        row = bytearray(raw[start + 1:start + 1 + stride])
        for i in range(stride):
            left = row[i - channels] if i >= channels else 0
            up = previous[i]
            corner = previous[i - channels] if i >= channels else 0
            if filtering == 1:
                value = left
            elif filtering == 2:
                value = up
            elif filtering == 3:
                value = (left + up) // 2
            elif filtering == 4:
                p = left + up - corner
                distances = (abs(p - left), abs(p - up), abs(p - corner))
                value = (left, up, corner)[distances.index(min(distances))]
            elif filtering == 0:
                value = 0
            else:
                raise ValueError("Texture PNG uses an unsupported row filter.")
            row[i] = (row[i] + value) & 255
        for i in range(0, stride, channels):
            if kind == 6:
                pixels.extend(row[i:i + 4])
            elif kind == 2:
                pixels.extend((*row[i:i + 3], 255))
            elif kind == 3:
                index = row[i]
                pixels.extend((*palette[index * 3:index * 3 + 3], alpha[index] if index < len(alpha) else 255))
            else:
                pixels.extend((row[i], row[i], row[i], row[i + 1] if kind == 4 else 255))
        previous = row
    return width, height, pixels


def _encode_png(width: int, height: int, pixels: bytearray) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

    rows = b"".join(b"\0" + pixels[y * width * 4:(y + 1) * width * 4] for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def packed_texture(maps: dict[str, str], channels: tuple[str, ...]) -> bytes | None:
    """Pack source channels into the glTF base-color alpha or metallic/roughness texture."""
    if channels == ("base_color", "opacity") and "base_color" in maps and "opacity" not in maps:
        return texture_bytes(maps["base_color"])
    try:
        sources = {name: _png_rgba(texture_bytes(maps[name])) for name in channels if name in maps}
    except (IndexError, KeyError, struct.error, zlib.error) as exc:
        raise ValueError("A texture PNG could not be decoded.") from exc
    if not sources:
        return None
    width = max(item[0] for item in sources.values())
    height = max(item[1] for item in sources.values())
    pixels = bytearray()

    def sample(name: str, x: int, y: int) -> tuple[int, int, int, int]:
        if name not in sources:
            return (255, 255, 255, 255)
        w, h, data = sources[name]
        index = ((y * h // height) * w + x * w // width) * 4
        return tuple(data[index:index + 4])

    for y in range(height):
        for x in range(width):
            if channels == ("base_color", "opacity"):
                r, g, b, a = sample("base_color", x, y)
                if "opacity" in sources:
                    a = a * sample("opacity", x, y)[1] // 255
                pixels.extend((r, g, b, a))
            else:
                pixels.extend((255, sample("roughness", x, y)[1], sample("metalness", x, y)[2], 255))
    return _encode_png(width, height, pixels)


def projected_uv(point: tuple[float, float, float], normal: tuple[float, float, float],
                 size: tuple[float, float, float], material: dict) -> tuple[float, float]:
    """Project each face along its dominant axis, then apply the material's UV transform."""
    x, y, z = point
    w, h, d = size
    nx, ny, nz = map(abs, normal)
    if ny >= nx and ny >= nz:
        u, v = x / w + 0.5, z / d + 0.5
    elif nx >= nz:
        u, v = z / d + 0.5, y / h
    else:
        u, v = x / w + 0.5, y / h
    return transform_uv(u, v, material)


def transform_uv(u: float, v: float, material: dict) -> tuple[float, float]:
    import math

    sx, sy = material.get("uv_scale", (1, 1))
    ox, oy = material.get("uv_offset", (0, 0))
    angle = math.radians(material.get("uv_rotation", 0))
    u, v = u * sx, v * sy
    return (u * math.cos(angle) - v * math.sin(angle) + ox,
            u * math.sin(angle) + v * math.cos(angle) + oy)
