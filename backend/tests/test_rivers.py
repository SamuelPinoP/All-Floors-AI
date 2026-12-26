"""Rivers flow in a bed from source to mouth (#162)."""

from __future__ import annotations

import math
from itertools import pairwise
from typing import get_args

import pytest

from app.engines.blockout import build_preview
from app.engines.terrain import Heightfield, build_terrain
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint, TerrainPreset, TerrainSpec, WaterSpec

PRESETS = get_args(TerrainPreset)
SEA_PRESETS = ("island", "mountainous_island", "coastal")


def _field(preset: str, seed: int, *, size_m: float = 800, lake: bool = False, resolution: int = 65) -> Heightfield:
    spec = TerrainSpec(preset=preset, size_m=size_m, relief_m=140, water_coverage=0.45, seed=seed)
    water = WaterSpec(sea=preset in SEA_PRESETS, river=True, lake=lake)
    return build_terrain(spec, water, resolution=resolution)


@pytest.mark.parametrize("preset", PRESETS)
def test_water_never_rises_and_ground_never_covers_it(preset: str) -> None:
    for seed in range(1, 9):
        field = _field(preset, seed, lake=seed % 4 == 0, resolution=49)
        assert field.rivers, f"{preset} seed {seed} has no river"
        for river in field.rivers:
            where = f"{preset} seed {seed} {river['label']}"
            for a, b in pairwise(river["points"]):
                assert b[1] <= a[1], f"{where} flows uphill at {b}"
                for step in range(6):
                    t = step / 5
                    x, level, z = (a[i] + (b[i] - a[i]) * t for i in range(3))
                    assert field.height_at(x, z) < level, f"{where} is buried at {x:.0f}, {z:.0f}"


@pytest.mark.parametrize("preset", PRESETS)
def test_a_river_lies_below_its_banks(preset: str) -> None:
    for seed in range(1, 6):
        field = _field(preset, seed)
        cell = field.size_m / (field.resolution - 1)
        for river in field.rivers:
            points = river["points"]
            for k in range(3, len(points) - 3):
                (ax, _, az), (x, level, z), (bx, _, bz) = points[k - 1], points[k], points[k + 1]
                length = math.hypot(bx - ax, bz - az)
                if points[k - 1][1] - points[k + 1][1] > 0.7 * length:
                    continue  # a waterfall
                nx, nz = -(bz - az) / length, (bx - ax) / length
                for side in (-1, 1):
                    aside = side * (river["widths_m"][k] / 2 + cell * 1.5)
                    px, pz = x + nx * aside, z + nz * aside
                    if field.nearest_river(px, pz)[0] < cell or max(abs(px), abs(pz)) > field.size_m / 2 - cell:
                        continue  # the next bend, a side stream or the map's edge
                    if field.water_kind.startswith("sea") and field.height_at(px, pz) <= field.water_level_m + 1:
                        continue  # the mouth
                    assert field.height_at(px, pz) > level, f"{preset} seed {seed} floats over its bank at {points[k]}"


def test_a_river_widens_downstream_and_suits_the_worlds_size() -> None:
    small, large = _field("hills", 3, size_m=400).rivers[0], _field("hills", 3, size_m=1600).rivers[0]
    for river in (small, large):
        assert river["widths_m"] == sorted(river["widths_m"])
        assert river["widths_m"][-1] > river["widths_m"][0]
    assert large["width_m"] > 2 * small["width_m"]


def test_a_river_that_rises_on_land_begins_as_a_brook() -> None:
    risen = 0
    for preset in PRESETS:
        for seed in range(1, 5):
            field = _field(preset, seed)
            for river in field.rivers:
                x, _, z = river["points"][0]
                if max(abs(x), abs(z)) > 340 or len(river["points"]) < 12:
                    continue
                risen += 1
                assert river["widths_m"][0] < 0.35 * max(river["widths_m"]) + 2.6, f"{preset} seed {seed}"
    assert risen > 20


@pytest.mark.parametrize("preset", ["valley", "canyon"])
def test_the_main_river_follows_the_floor(preset: str) -> None:
    for seed in (1, 2, 3):
        field = _field(preset, seed)
        points = field.rivers[0]["points"]
        assert abs(points[0][0] - points[-1][0]) > 0.95 * field.size_m, "it runs from one end to the other"
        for x, level, _ in points[2:-2]:
            column = [field.height_at(x, z) for z in range(-380, 381, 20)]
            assert level < sorted(column)[len(column) // 4], f"{preset} seed {seed}: the river leaves the floor"


def test_the_number_of_rivers_is_the_one_asked_for() -> None:
    def rivers(prompt: str) -> int:
        plan = heuristic_blueprint(prompt)
        return plan["water"]["river_count"] if plan["water"]["river"] else 0

    assert rivers("A green valley with a river.") == 1
    assert rivers("A mountainous island with three rivers.") == 3
    assert rivers("Rolling hills with streams.") == 3
    assert rivers("Rolling hills.") == 0


def test_a_road_crosses_a_river_above_the_water() -> None:
    preview = build_preview(EnvironmentBlueprint.model_validate(heuristic_blueprint(
        "Create an 800m modern city with 12 buildings, a river and 4 roads."
    )))
    for road in preview["roads"]:
        for x, y, z in road["points"]:
            for river in preview["rivers"]:
                for px, level, pz in river["points"]:
                    if math.hypot(x - px, z - pz) < river["width_m"] / 2:
                        assert y > level + 0.5
