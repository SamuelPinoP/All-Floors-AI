"""Mountains have ridges, canyons have layers, islands have beaches (#163)."""

from __future__ import annotations

import math

import pytest

from app.engines import hydrology
from app.engines.noise import noise_grid, perlin
from app.engines.terrain import Heightfield, build_terrain, grid_for
from app.schemas import TerrainSpec, WaterSpec

SEEDS = (1, 2, 3)


def _field(preset: str, seed: int, relief_m: float, **water: bool) -> Heightfield:
    snow = "peaks" if preset in ("mountains", "valley") else "auto"
    spec = TerrainSpec(preset=preset, size_m=800, relief_m=relief_m, water_coverage=0.5, seed=seed, snow=snow)
    return build_terrain(spec, WaterSpec(**water), resolution=129)


def _slopes(field: Heightfield) -> list[float]:
    return [math.hypot(nx, nz) / ny for nx, ny, nz in field.normals]


def test_a_noise_grid_is_the_same_noise_as_one_point_at_a_time() -> None:
    grid = noise_grid(17, 5.0, 9)
    for y in range(17):
        for x in range(17):
            assert grid[y * 17 + x] == pytest.approx(perlin(x * 5 / 16, y * 5 / 16, 9), abs=1e-9)


@pytest.mark.parametrize("seed", SEEDS)
def test_mountains_are_ridges_that_rain_runs_off(seed: int) -> None:
    field = _field("mountains", seed, 360)
    n = field.resolution
    filled = hydrology.fill_depressions(field.heights, n)
    ponds = sum(1 for a, b in zip(filled, field.heights, strict=True) if a - b > 3)
    assert ponds < 0.03 * n * n, "closed pits instead of valleys"
    slopes = _slopes(field)
    assert sum(slope > 0.8 for slope in slopes) > 0.25 * len(slopes), "rounded hills instead of faces"
    # A ridgeline: many cells that stand above both neighbours across it.
    crests = sum(
        1
        for y in range(1, n - 1)
        for x in range(1, n - 1)
        for i in [y * n + x]
        if min(field.heights[i] - max(field.heights[i - 1], field.heights[i + 1]),
               field.heights[i] - max(field.heights[i - n - 1], field.heights[i + n + 1])) > 0
    )
    assert crests > n


@pytest.mark.parametrize("preset", ["mountains", "valley"])
def test_snow_lies_high_and_not_on_cliffs(preset: str) -> None:
    field = _field(preset, 4, 300)
    snow = field.masks["snow"]
    span = field.max_height_m - field.min_height_m
    snowy = [i for i, value in enumerate(snow) if value > 127]
    assert snowy
    assert min(field.heights[i] for i in snowy) > field.min_height_m + 0.5 * span
    slopes = _slopes(field)
    assert max(slopes[i] for i in snowy) < 1.6


@pytest.mark.parametrize("seed", SEEDS)
def test_a_canyon_has_layers(seed: int) -> None:
    """Going up its wall, cliffs and benches take turns."""
    field = _field("canyon", seed, 190)
    slopes = _slopes(field)
    span = field.max_height_m - field.min_height_m
    bands: list[list[float]] = [[] for _ in range(36)]
    for height, slope in zip(field.heights, slopes, strict=True):
        share = (height - field.min_height_m) / span
        if 0.12 < share < 0.75:
            bands[int(share * 36)].append(slope)
    steep = [sorted(band)[len(band) // 2] for band in bands if len(band) > 8]
    turns = sum((b - a) * (c - b) < 0 for a, b, c in zip(steep, steep[1:], steep[2:], strict=False))
    assert turns >= 6
    assert max(steep) > 2 * min(steep)


@pytest.mark.parametrize("seed", SEEDS)
def test_an_island_has_beaches_and_a_coast_with_coves(seed: int) -> None:
    field = _field("island", seed, 110, sea=True)
    slopes, n = _slopes(field), field.resolution
    shore = [i for i, height in enumerate(field.heights) if 0 < height - field.water_level_m < 2.5]
    assert sum(slopes[i] < 0.2 for i in shore) > 0.4 * len(shore), "no beach to walk on"
    # Headlands and coves: seen from the middle, the coast is near in some places and far in others.
    land = [height > field.water_level_m for height in field.heights]
    edge = [
        i for i in range(n, n * n - n)
        if land[i] and not (land[i - 1] and land[i + 1] and land[i - n] and land[i + n])
    ]
    middle = (n - 1) / 2
    reach = sorted(math.hypot(i % n - middle, i // n - middle) for i in edge)
    assert reach[-len(reach) // 20] > 1.2 * reach[len(reach) // 20]
    border = [*range(n), *range(n * n - n, n * n), *range(0, n * n, n), *range(n - 1, n * n, n)]
    assert not any(land[i] for i in border), "the island runs off the map"


def test_the_ground_is_finer_than_before() -> None:
    assert [grid_for(size) for size in (300, 550, 800, 1500)] == [129, 129, 193, 257]
    spec = TerrainSpec(preset="hills", size_m=800, relief_m=90, seed=1)
    assert build_terrain(spec, WaterSpec()).resolution == 193
