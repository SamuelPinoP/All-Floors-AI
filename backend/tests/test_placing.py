"""Things that chat adds stand where a person would put them."""

from __future__ import annotations

import math

import pytest

from app.engines.blockout import PROP_DIMS, build_preview
from app.engines.layout import Lanes, Rect
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.foliage import ground
from app.services.placing import Asked, settle
from app.services.scene_edits import AddObject, DuplicateObject, MoveObject


@pytest.fixture(scope="module")
def village():
    blueprint = heuristic_blueprint(
        "A small village in the hills with cottages, a road, trees and streetlights by a lake.")
    return build_preview(EnvironmentBlueprint.model_validate(blueprint))


def add(kind: str, count: int = 1, position=(0, 0, 0), size=None) -> list[AddObject]:
    size = size or PROP_DIMS.get(kind, (10, 9, 10))
    return [AddObject(type="add_object", kind=kind, label=kind, position=position, size=size)] * count


def middle(village) -> tuple[float, float]:
    house = next(obj for obj in village["objects"] if obj["kind"] == "building")
    return house["position"][0], house["position"][2]


def rect(command) -> Rect:
    # Crowns may touch, trunks may not.
    share = 0.35 if command.kind == "tree" else 1.0
    return Rect(command.position[0], command.position[2], command.size[0] * share, command.size[2] * share,
                command.rotation_y)


def assert_dry_and_free(village, commands) -> None:
    terrain = village["terrain"]
    standing = [Rect(obj["position"][0], obj["position"][2], obj["size"][0], obj["size"][2], obj["rotation_y"])
                for obj in village["objects"] if obj["kind"] != "tree"]
    for command in commands:
        mine = rect(command)
        for x, z in [(mine.x, mine.z), *mine.corners()]:
            assert ground(terrain, x, z)[0] > terrain["water_level_m"], "it stands in water"
        assert command.position[1] == pytest.approx(ground(terrain, mine.x, mine.z)[0], abs=0.02)
        assert not any(mine.overlaps(other) for other in standing), "it stands inside something"
        standing.append(mine)


def test_streetlights_line_the_road_and_face_it(village) -> None:
    near = middle(village)
    lamps = settle(village, {}, add("streetlight", 3), Asked("Add three streetlights.", None, near))
    assert_dry_and_free(village, lamps)
    lanes = Lanes(village["roads"])
    old = [(obj["position"][0], obj["position"][2]) for obj in village["objects"] if obj["kind"] == "streetlight"]
    for lamp in lamps:
        x, _, z = lamp.position
        gap = lanes.gap(x, z)
        assert 0.9 < gap < 2.5
        assert lanes.gap(x + math.sin(lamp.rotation_y) * 1.5, z + math.cos(lamp.rotation_y) * 1.5) < gap - 1
        assert all(math.dist((x, z), other) >= 7.9 for other in old), "another lamp is right there"
        old.append((x, z))


def test_cars_are_on_the_road_and_trees_are_scattered(village) -> None:
    near, lanes = middle(village), Lanes(village["roads"])
    cars = settle(village, {}, add("vehicle", 2), Asked("Add two cars", None, near))
    assert_dry_and_free(village, cars)
    assert all(lanes.gap(car.position[0], car.position[2]) < -1 for car in cars)
    trees = settle(village, {}, add("tree", 6, size=(5, 12, 5)), Asked("Add six pines", None, near))
    assert_dry_and_free(village, trees)
    assert all(lanes.gap(tree.position[0], tree.position[2]) > 2 for tree in trees)
    assert len({round(tree.position[2]) for tree in trees}) > 3, "they stand in a row"


def test_a_building_fronts_the_street_near_the_view(village) -> None:
    near, lanes = middle(village), Lanes(village["roads"])
    [house] = settle(village, {}, add("building"), Asked("Add a modern building with white walls", None, near))
    assert_dry_and_free(village, [house])
    assert math.dist((house.position[0], house.position[2]), near) < 90
    assert lanes.gap(house.position[0], house.position[2]) > 5


def test_a_place_that_was_asked_for_is_kept(village) -> None:
    x, z = next((obj["position"][0], obj["position"][2]) for obj in village["objects"] if obj["kind"] == "building")
    [bench] = settle(village, {}, add("bench", position=(x, 0, z)), Asked("Put a bench next to Residence 01"))
    assert_dry_and_free(village, [bench])
    assert math.dist((bench.position[0], bench.position[2]), (x, z)) < 16
    [free] = settle(village, {}, add("bench", position=bench.position), Asked("Put a bench at that spot"))
    assert free.position == pytest.approx(bench.position, abs=0.02)


def test_the_middle_of_the_world_means_the_ai_did_not_know(village) -> None:
    near = middle(village)
    [bench] = settle(village, {}, add("bench"), Asked("Put a bench by the lake", None, near))
    assert math.dist((bench.position[0], bench.position[2]), near) < 60


def test_what_goes_on_a_roof_stays_up(village) -> None:
    house = next(obj for obj in village["objects"] if obj["kind"] == "building")
    x, y, z = house["position"]
    top = (x, y + house["size"][1], z)
    [antenna] = settle(village, {}, add("antenna", position=top), Asked("Put an antenna on the roof of Residence 01"))
    assert antenna.position == top


def test_copies_and_moves_follow_the_ground(village) -> None:
    house = next(obj for obj in village["objects"] if obj["kind"] == "building")
    x, y, z = house["position"]
    copy, move = settle(village, {}, [
        DuplicateObject(type="duplicate_object", object_id=house["id"], position=(x + 2, y, z)),
        MoveObject(type="move_object", object_id=house["id"], position=(x + 25, y, z)),
    ], Asked("Copy the house"))
    size = house["size"]
    mine = Rect(copy.position[0], copy.position[2], size[0], size[2], house["rotation_y"])
    assert not mine.overlaps(Rect(x, z, size[0], size[2], house["rotation_y"]))
    terrain = village["terrain"]
    assert move.position[1] - ground(terrain, x + 25, z)[0] == pytest.approx(y - ground(terrain, x, z)[0], abs=0.02)


def test_people_stand_near_each_other_on_free_ground(village) -> None:
    near = middle(village)
    asked = [AddObject(type="add_object", kind="person", label="Person", position=(0, 0, 0))] * 4
    people = settle(village, {}, asked, Asked("Add four people", None, near))
    spots = [(person.position[0], person.position[2]) for person in people]
    assert len(set(spots)) == 4
    assert all(math.dist(a, b) > 0.8 for i, a in enumerate(spots) for b in spots[:i])
    assert max(math.dist(spots[0], spot) for spot in spots) < 25
