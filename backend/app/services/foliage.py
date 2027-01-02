"""Seeded foliage placement and reusable species recipes."""

from __future__ import annotations

import base64
import math
import random
import uuid
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.engines.asset_mesh import BROAD_LEAVED, build_asset_mesh

Species = Literal["pine", "broadleaf", "shrub", "grass", "moss", "oak", "birch", "willow", "poplar", "apple"]
Biome = Literal["any", "grass", "rock", "sand", "snow"]
Coordinate = Annotated[float, Field(ge=-2000, le=2000, allow_inf_nan=False)]


class SpeciesSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    species: Species = "broadleaf"
    seed: int = Field(default=1, ge=0, le=1_000_000)
    detail: int = Field(default=12, ge=4, le=24)


class ScatterSettings(SpeciesSettings):
    center: tuple[Coordinate, Coordinate]
    radius: float = Field(default=20, ge=1, le=200, allow_inf_nan=False)
    count: int = Field(default=8, ge=1, le=80)
    height: float = Field(default=5, ge=0.05, le=40, allow_inf_nan=False)
    width: float = Field(default=3, ge=0.05, le=30, allow_inf_nan=False)
    variation: float = Field(default=0.2, ge=0, le=0.8, allow_inf_nan=False)
    max_slope: float = Field(default=35, ge=0, le=90, allow_inf_nan=False)
    mask: Biome = "grass"
    color: str = Field(default="#598342", pattern=r"^#[0-9a-fA-F]{6}$")


class WindSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    direction: float = Field(default=35, ge=-360, le=360, allow_inf_nan=False)
    strength: float = Field(default=0.35, ge=0, le=2, allow_inf_nan=False)
    speed: float = Field(default=1, ge=0, le=5, allow_inf_nan=False)
    time: float = Field(default=0, ge=0, le=86400, allow_inf_nan=False)


def ground(terrain: dict, x: float, z: float) -> tuple[float, float, int]:
    n, size, heights = terrain["resolution"], terrain["size_m"], terrain["heights"]
    gx = max(0, min(n - 1, (x / size + 0.5) * (n - 1)))
    gz = max(0, min(n - 1, (z / size + 0.5) * (n - 1)))
    ix, iz = min(n - 2, int(gx)), min(n - 2, int(gz))
    fx, fz = gx - ix, gz - iz
    a, b = heights[iz * n + ix], heights[(iz + 1) * n + ix]
    d, c = heights[iz * n + ix + 1], heights[(iz + 1) * n + ix + 1]
    height = a + (d - a) * fx + (b - a) * fz if fx + fz <= 1 else (
        c + (b - c) * (1 - fx) + (d - c) * (1 - fz)
    )
    dx, dz = ((d - a, b - a) if fx + fz <= 1 else (c - b, c - d))
    slope = math.degrees(math.atan(math.hypot(dx, dz) / (size / (n - 1))))
    return height, slope, round(gz) * n + round(gx)


def foliage_asset(spec: dict[str, Any], size: list[float], color: str) -> dict[str, Any]:
    species, seed, detail = spec["species"], spec["seed"], spec["detail"]
    archetype = {"pine": "pine_tree", "broadleaf": "broadleaf_tree", "shrub": "shrub",
                 "grass": "grass_tuft", "moss": "moss_patch"}.get(species, f"{species}_tree")
    params: dict[str, Any] = {"seed": seed, "detail": detail}
    if species == "pine":
        params.update(layers=3 + detail // 6, segments=6 + detail // 8)
    elif archetype in BROAD_LEAVED:
        params.update(branches=3 + detail // 6, canopy=4 + detail // 3)
    materials = {"body": "#4a3628", "trim": color, "glass": color, "glow": color}
    recipe = {"engine": "p2w-assets-v1", "archetype": archetype, "label": species.title(),
              "group": "vegetation", "category": "Vegetation", "variant": seed % 3,
              "params": params, "materials": materials}
    recipe["triangles"] = len(build_asset_mesh(recipe, tuple(size)).triangles)
    return recipe


def scatter(terrain: dict, objects: list[dict], settings: ScatterSettings,
            neighbours: list[dict] | None = None) -> list[dict]:
    """Place plants under one touch of the brush, clear of `neighbours` from the same stroke."""
    rng = random.Random(settings.seed)
    masks = terrain.get("masks") or {}
    mask = base64.b64decode(masks[settings.mask]) if settings.mask in masks else None
    if settings.mask != "any" and mask is None:
        return []
    # The water mask covers lakes above the sea, which the sea level alone misses.
    flooded = base64.b64decode(masks["water"]) if "water" in masks else b""
    half = terrain["size_m"] / 2
    placed: list[dict] = []
    for _ in range(settings.count * 30):
        if len(placed) >= settings.count:
            break
        angle, distance = rng.random() * math.tau, math.sqrt(rng.random()) * settings.radius
        x = settings.center[0] + math.cos(angle) * distance
        z = settings.center[1] + math.sin(angle) * distance
        if abs(x) + settings.width / 2 > half or abs(z) + settings.width / 2 > half:
            continue
        y, slope, index = ground(terrain, x, z)
        if slope > settings.max_slope or (mask is not None and (index >= len(mask) or mask[index] < 100)):
            continue
        if index < len(flooded):
            if flooded[index] > 127:
                continue
        elif y < terrain.get("water_level_m", -1000):
            continue
        if any(obj.get("kind") == "building" and abs(x - obj["position"][0]) < obj["size"][0] / 2
               and abs(z - obj["position"][2]) < obj["size"][2] / 2 for obj in objects):
            continue
        if any(math.hypot(x - obj["position"][0], z - obj["position"][2]) < settings.width * 0.4
               for obj in (*(neighbours or ()), *placed)):
            continue
        scale = 1 + rng.uniform(-settings.variation, settings.variation)
        size = [round(settings.width * scale, 3), round(settings.height * scale, 3),
                round(settings.width * scale, 3)]
        spec = {"species": settings.species, "seed": rng.randrange(1_000_001), "detail": settings.detail}
        placed.append({"id": "fol_" + uuid.uuid4().hex[:12], "label": settings.species.title(),
                       "kind": "tree", "category": "Vegetation", "species": settings.species,
                       "position": [round(x, 3), round(y, 3), round(z, 3)], "size": size,
                       "rotation_y": rng.random() * math.tau, "color": settings.color, "accent": settings.color,
                       "emissive": 0, "foliage": spec, "asset": foliage_asset(spec, size, settings.color),
                       "detail": "Seeded foliage placement."})
    return placed
