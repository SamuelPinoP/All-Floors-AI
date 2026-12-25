"""Nothing stands in the water, and a lake stays inside its shore (#161)."""

from __future__ import annotations

import math
from typing import Any, get_args

import pytest

from app.engines.blockout import build_preview
from app.engines.terrain import build_terrain
from app.schemas import EnvironmentBlueprint, TerrainPreset, TerrainSpec, WaterSpec

PRESETS = get_args(TerrainPreset)
SEA_PRESETS = ("island", "mountainous_island", "coastal")


def _blueprint(preset: str, seed: int) -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate({
        "name": "Wet world",
        "theme": "coastal" if preset in SEA_PRESETS else "natural",
        "terrain": {"preset": preset, "size_m": 700, "relief_m": 90, "water_coverage": 0.45, "seed": seed},
        "buildings": {"count": 6, "style": "residential", "min_height_m": 5, "max_height_m": 9, "footprint_m": 10},
        "roads": {"network": "organic", "width_m": 6, "main_roads": 1},
        "props": [{"kind": "streetlight", "count": 6}, {"kind": "bench", "count": 6}, {"kind": "vehicle", "count": 2}],
        "vegetation": {"species": "mixed", "count": 40},
        "water": {"sea": preset in SEA_PRESETS, "river": True, "lake": True},
    })


def _river_edge_m(x: float, z: float, rivers: list[dict[str, Any]]) -> float:
    """Metres from the nearest river's edge; negative inside the river."""
    nearest = math.inf
    for river in rivers:
        for a, b, width in zip(river["points"], river["points"][1:], river["widths_m"][1:], strict=False):
            dx, dz = b[0] - a[0], b[2] - a[2]
            t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[2]) * dz) / max(1e-9, dx * dx + dz * dz)))
            nearest = min(nearest, math.hypot(x - a[0] - t * dx, z - a[2] - t * dz) - width / 2)
    return nearest


@pytest.mark.parametrize("preset", PRESETS)
def test_nothing_is_placed_in_a_lake_a_river_or_the_sea(preset: str) -> None:
    for seed in range(1, 21):
        preview = build_preview(_blueprint(preset, seed), resolution=49)
        for obj in preview["objects"]:
            x, y, z = obj["position"]
            where = f"{preset} seed {seed}: {obj['label']} at {obj['position']}"
            if preview["water"]["kind"].startswith("sea"):
                assert y > preview["water"]["level_m"] - 0.5, f"{where} stands in the sea"
            for lake in preview["water"]["bodies"]:
                inside = math.hypot(x - lake["center"][0], z - lake["center"][1]) < lake["radius_m"]
                assert not inside or y > lake["level_m"] - 0.5, f"{where} stands in the lake"
            if obj["kind"] != "vehicle":  # a car may be on a road's bridge
                assert _river_edge_m(x, z, preview["rivers"]) > 0, f"{where} stands in a river"


@pytest.mark.parametrize("preset", PRESETS)
def test_the_lake_surface_ends_at_its_shore(preset: str) -> None:
    """Every spot on the lake's disc is either connected lake or ground above the water."""
    for seed in range(1, 21):
        water = WaterSpec(sea=preset in SEA_PRESETS, lake=True)
        spec = TerrainSpec(preset=preset, size_m=800, relief_m=120, water_coverage=0.5, seed=seed)
        field = build_terrain(spec, water, resolution=49)
        lake, n = field.water_bodies[0], field.resolution
        cell = field.size_m / (n - 1)
        level, (cx, cz) = lake["level_m"], lake["center"]

        def distance(index: int, cx: float = cx, cz: float = cz, n: int = n, cell: float = cell) -> float:
            return math.hypot((index % n) * cell - 400 - cx, (index // n) * cell - 400 - cz)

        disc = {i for i in range(n * n) if distance(i) <= lake["radius_m"]}
        wet = {i for i in disc if field.heights[i] < level}
        assert wet, f"{preset} seed {seed}: the lake is dry"
        reached, stack = set(), [min(wet, key=lambda i: field.heights[i])]
        while stack:
            index = stack.pop()
            if index in reached:
                continue
            reached.add(index)
            x, y = index % n, index // n
            for i in range(max(0, x - 1), min(n, x + 2)):
                for j in range(max(0, y - 1), min(n, y + 2)):
                    if field.heights[j * n + i] < level:
                        stack.append(j * n + i)
        assert reached == wet, f"{preset} seed {seed}: the lake floats over other ground, or runs past its edge"


def test_a_bridge_can_opt_in_to_standing_over_a_river() -> None:
    field = build_terrain(
        TerrainSpec(preset="valley", size_m=800, relief_m=120, seed=7), WaterSpec(river=True), resolution=65
    )
    x, _, z = field.rivers[0]["points"][len(field.rivers[0]["points"]) // 2]
    assert field.is_land(x, z) is False
    assert field.is_land(x, z, over_rivers=True) is True
