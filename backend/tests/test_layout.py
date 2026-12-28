"""Places are laid out: villages round a green, cities in blocks, woods in groves (#164)."""

from __future__ import annotations

import math
from itertools import pairwise
from typing import Any

import pytest

from app.engines import layout
from app.engines.blockout import build_preview
from app.engines.terrain import Heightfield
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.foliage import ground

VILLAGE = "Create a small village in green hills on a clear day with 8 cottages, a forest, a lake, benches and a road."
CITY = "Create a modern city with 24 buildings, roads, streetlights and trees."


def _world(prompt: str, seed: int, **changes: dict[str, Any]) -> dict[str, Any]:
    plan = heuristic_blueprint(prompt)
    plan["terrain"]["seed"] = seed
    for part, values in changes.items():
        plan[part].update(values)
    return build_preview(EnvironmentBlueprint.model_validate(plan))


def _of(preview: dict[str, Any], category: str) -> list[dict[str, Any]]:
    return [obj for obj in preview["objects"] if obj["category"] == category]


def _flat(obj: dict[str, Any]) -> tuple[float, float]:
    return obj["position"][0], obj["position"][2]


def _rect(obj: dict[str, Any]) -> layout.Rect:
    return layout.Rect(*_flat(obj), obj["size"][0], obj["size"][2], obj["rotation_y"])


def _road_gap(preview: dict[str, Any], x: float, z: float) -> float:
    return layout.Lanes(preview["roads"]).gap(x, z)


@pytest.mark.parametrize("seed", [3, 11, 723455162])
def test_a_village_gathers_round_its_green(seed: int) -> None:
    preview = _world(VILLAGE, seed)
    homes = _of(preview, "Buildings")
    assert len(homes) == 8
    great = preview["landmark"]
    assert great["object_id"].startswith("tree_") and great["label"].startswith("Great")
    middle = great["position"][0], great["position"][2]
    away = sorted(math.dist(_flat(home), middle) for home in homes)
    assert away[0] > 9  # the green itself stays open
    assert away[-1] < 130  # and the last house is still in the village
    assert len(_of(preview, "Gardens")) >= 24
    assert {path["kind"] for path in preview["paths"]} == {"path", "bed"}
    # A road reaches it.
    assert min(_road_gap(preview, *_flat(home)) for home in homes) < 15
    for fence in _of(preview, "Gardens"):
        assert _road_gap(preview, *_flat(fence)) > 0


def test_gardens_are_left_out_when_asked() -> None:
    preview = _world(VILLAGE + " No fences.", 3)
    assert _of(preview, "Gardens") == [] and len(_of(preview, "Buildings")) == 8


@pytest.mark.parametrize("seed", [3, 11, 42])
def test_a_city_has_blocks_a_centre_and_lower_edges(seed: int) -> None:
    preview = _world(CITY, seed, terrain={"preset": "flat", "relief_m": 6}, water={"sea": False, "lake": False})
    towers = _of(preview, "Buildings")
    assert len(towers) == 24
    # Every building stands square to the same street grid.
    turns = {round(math.remainder(tower["rotation_y"], math.pi / 2), 2) for tower in towers}
    assert len(turns) == 1
    tallest = max(towers, key=lambda tower: tower["size"][1])
    assert preview["landmark"]["object_id"] == tallest["id"]
    ranked = sorted(towers, key=lambda tower: math.dist(_flat(tower), _flat(tallest)))
    inner = [tower["size"][1] for tower in ranked[:8]]
    outer = [tower["size"][1] for tower in ranked[-8:]]
    assert sum(inner) > 1.4 * sum(outer)
    for a in range(len(towers)):
        for b in range(a):
            assert not _rect(towers[a]).overlaps(_rect(towers[b]))


@pytest.mark.parametrize("seed", [3, 11, 42])
def test_woods_grow_in_groves(seed: int) -> None:
    preview = _world("A green valley with a dense pine forest and no buildings or roads.", seed)
    trees = _of(preview, "Vegetation")
    assert len(trees) == 900
    spots = [_flat(tree) for tree in trees]

    def neighbours(at: tuple[float, float]) -> int:
        return sum(math.dist(at, other) < 16 for other in spots) - 1

    crowd = [neighbours(spot) for spot in spots]
    size = preview["terrain"]["size_m"]
    even = len(trees) * math.pi * 16**2 / size**2
    # Far closer together than an even sprinkle, and the closest stand taller than the edge.
    assert sum(crowd) / len(crowd) > 2.5 * even
    order = sorted(range(len(trees)), key=lambda i: crowd[i])
    height = [trees[i]["size"][1] for i in order]
    third = len(height) // 3
    assert sum(height[-third:]) > 1.12 * sum(height[:third])


@pytest.mark.parametrize("seed", [3, 11, 723455162])
def test_a_road_goes_round_the_lake_and_lies_on_the_ground(seed: int) -> None:
    preview = _world(VILLAGE, seed)
    lake = preview["water"]["bodies"][0]
    terrain = preview["terrain"]
    land = Heightfield(terrain["resolution"], terrain["size_m"], terrain["heights"], 0.0, False, 0)
    assert len(preview["roads"]) == 1  # one road that no water cuts in two
    for (ax, ay, az), (bx, by, bz) in pairwise(preview["roads"][0]["points"]):
        assert abs(by - ay) / math.dist((ax, az), (bx, bz)) < 0.35
        ground = land.height_at(ax, az)
        assert -0.2 < ay - ground < 1.6
        if math.dist((ax, az), lake["center"]) < lake["radius_m"]:
            assert ay > lake["level_m"]


def test_every_world_has_a_landmark() -> None:
    for prompt in (VILLAGE, CITY, "A desert canyon.", "Steep mountains with no trees.",
                   "A flat meadow with a few trees.", "A tropical island with palms and no buildings."):
        mark = _world(prompt, 5)["landmark"]
        assert mark["height_m"] > 5 and mark["label"]


def test_streetlights_face_their_road() -> None:
    preview = _world(CITY, 11)
    lamps = [obj for obj in preview["objects"] if obj["kind"] == "streetlight"]
    assert len(lamps) > 5
    for lamp in lamps:
        x, z = _flat(lamp)
        turn = lamp["rotation_y"]
        assert _road_gap(preview, x + math.sin(turn), z + math.cos(turn)) < _road_gap(preview, x, z) - 0.8


def test_cars_come_in_paints_seen_on_a_street() -> None:
    worlds = [_world(CITY + " 12 vehicles.", seed) for seed in (3, 11, 42)]
    cars = [obj["color"] for preview in worlds for obj in preview["objects"] if obj["kind"] == "vehicle"]
    greys = [car for car in cars if max(rgb := bytes.fromhex(car[1:])) - min(rgb) < 24]
    assert len(set(cars)) > 3 and len(greys) >= len(cars) * 0.4


def test_a_steep_road_climbs_evenly_and_not_in_steps():
    hill = Heightfield(65, 192.0, [0.0] * 65 * 65, -100.0, False, 0)
    line = [[x, 0.45 * (x + 80), 0.0] for x in range(-80, 81, 8)]
    layout.grade(hill, [(line, 6.0)], [])
    ups = [hill.height_at(x, 0.0) for x in range(-70, 71)]
    assert all(0.1 < after - before < 0.9 for before, after in pairwise(ups))


@pytest.mark.parametrize("prompt", [
    "A sandy beach with 6 beach houses by the sea, palm trees and a path.",
    "An alpine mountain village with 12 chalets on steep slopes, pine forest and a road.",
    "A desert canyon town with 10 adobe houses, a dusty road and dry trees at dusk.",
    "A modern city with 20 towers in the mountains, roads, streetlights and cars.",
])
def test_floors_lie_on_the_ground_their_plot_was_given(prompt: str) -> None:
    """Not under it, as when a floor was put below the lowest corner and sand covered the doors (#344)."""
    preview = _world(prompt, 41)
    for home in _of(preview, "Buildings"):
        spots = [*_rect(home).corners(), _flat(home)]
        under = [ground(preview["terrain"], x, z)[0] for x, z in spots]
        assert min(under) - 0.01 <= home["position"][1] <= max(under) + 0.01, home["label"]
        # The world's own points are metres apart, so the studio levels the rest (viewport/ground/pads.ts).
        assert max(under) - min(under) < 6, home["label"]


@pytest.mark.parametrize("seed", [3, 11, 42])
@pytest.mark.parametrize("prompt", [
    "A neon cyberpunk city at night with 16 buildings, neon signs, holograms, streetlights and people.",
    CITY + " 14 people, benches and trash bins.",
    VILLAGE + " 12 people and streetlights.",
])
def test_nothing_stands_in_front_of_a_door(prompt: str, seed: int) -> None:
    """Doors open and people walk in, so half a metre on each side of the way in stays free (#345)."""
    preview = _world(prompt, seed)
    homes = [_rect(home) for home in _of(preview, "Buildings")]
    for obj in preview["objects"]:
        if obj["category"] == "Buildings" or obj["kind"] in ("vehicle", "antenna"):
            continue
        # People walk under a tree, and round its trunk.
        thing = layout.Rect(*_flat(obj), 0.6, 0.6, 0) if obj["kind"] == "tree" else _rect(obj)
        for home in homes:
            for away in (0.4, 0.9, 1.4):
                x, z = home.at(0, home.d / 2 + away)
                assert thing.distance(x, z) > 0.5, f"{obj['label']} stands in front of a door"


def test_a_road_that_ends_inside_the_world_ends_in_a_turning_circle() -> None:
    prompt = "Create a 600m modern coastal city at sunset with 12 residential buildings, a river, roads and vehicles."
    seen = 0
    for seed in (137, 274, 411):
        preview = _world(prompt, seed)
        circles = [road for road in preview["roads"] if "turning circle" in road["label"]]
        seen += len(circles)
        # A circle is the end of a road, and not one more of them.
        assert preview["stats"]["road_count"] == len(preview["roads"]) - len(circles)
        for circle in circles:
            points, name = circle["points"], circle["label"].removesuffix(" turning circle")
            road = next(road for road in preview["roads"] if road["label"] == name)
            assert points[0] == points[-1]
            assert points[0] in (road["points"][0], road["points"][-1]), "the road leads into its circle"
            assert max(point[1] for point in points) - min(point[1] for point in points) < 3
            sea = preview["water"]["level_m"] if preview["water"]["visible"] else -math.inf
            assert min(point[1] for point in points) > sea
            for house in (o for o in preview["objects"] if o["kind"] == "building"):
                assert min(math.dist(point[::2], house["position"][::2]) for point in points) > circle["width_m"] / 2
    assert seen >= 3
