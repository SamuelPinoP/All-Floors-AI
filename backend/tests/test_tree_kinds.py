"""Oaks, birches, willows, poplars and apple trees: where they grow, how old they get, how to ask for them (#384)."""

from __future__ import annotations

import math
from collections import Counter
from functools import lru_cache
from typing import Any

import pytest
from app.engines.blockout import build_preview
from app.engines.tree_kinds import KINDS, WET_M, grown_to
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.request import read_request, tree_species
from app.schemas import EnvironmentBlueprint
from app.services import quick_chat
from app.services.foliage import foliage_asset
from app.services.starters import starters

VILLAGE = ("Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, a lake, "
           "a river, benches and a road.")


@lru_cache(maxsize=8)
def _world(prompt: str = VILLAGE, kinds: bool = True) -> dict[str, Any]:
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))
    blueprint.vegetation.kinds = kinds
    return {"preview": build_preview(blueprint), "blueprint": blueprint.model_dump()}


def _trees(world: dict[str, Any]) -> list[dict[str, Any]]:
    return [obj for obj in world["preview"]["objects"] if obj["kind"] == "tree"]


def test_a_leafy_wood_has_every_kind_in_it_and_each_has_its_own_recipe() -> None:
    trees = _trees(_world())
    found = Counter(tree["species"] for tree in trees)
    assert {"broadleaf", *KINDS} <= set(found)
    assert found["birch"] > 20 and found["oak"] > 20
    for tree in trees:
        assert tree["asset"]["archetype"] == f"{tree['species']}_tree"


def test_willows_stand_by_water_and_apple_trees_by_houses() -> None:
    world = _world()
    water = [(point[0], point[2], (river.get("width_m") or river.get("width")) / 2)
             for river in world["preview"]["rivers"] for point in river["points"]]
    lake = world["preview"]["water"]
    for tree in _trees(world):
        x, y, z = tree["position"]
        if tree["species"] == "willow":
            by_river = any(math.dist((x, z), (ax, az)) < half + WET_M + 12 for ax, az, half in water)
            assert by_river or y < lake["level_m"] + 6
        if tree["species"] == "apple":
            homes = [obj["position"] for obj in world["preview"]["objects"] if obj["kind"] == "building"]
            assert min(math.dist((x, z), (home[0], home[2])) for home in homes) < 40


def test_a_plan_from_before_kinds_keeps_its_trees() -> None:
    """A saved plan has no word about kinds, so building it again gives the same wood as before."""
    plan = heuristic_blueprint(VILLAGE)
    del plan["vegetation"]["kinds"]
    assert EnvironmentBlueprint.model_validate(plan).vegetation.kinds is False
    old, new = _trees(_world(kinds=False)), _trees(_world())
    assert {tree["species"] for tree in old} == {"broadleaf"}
    assert [tree["position"] for tree in old] == [tree["position"] for tree in new]


@pytest.mark.parametrize("kind", KINDS)
def test_a_kind_keeps_to_sizes_of_its_age(kind: str) -> None:
    """The studio tells a tree's age from its size (`ageOf` in treeHabits.ts), so no size may fall between two."""
    wide, high = KINDS[kind].grown
    for scale in (0.42, 0.5, 0.59, 0.6, 0.8, 1.0, 1.2, 1.3, 1.45, 2.0):
        for depth in (0.0, 0.5, 1.0):
            width, height = grown_to(kind, scale, depth)
            share = math.sqrt(width * height / (wide * high))
            assert share < 0.56 if scale < 0.6 else share > 1.12 if scale > 1.22 else 0.6 < share < 1.08


@pytest.mark.parametrize(("prompt", "species"), [
    ("A river through an oak forest", "oak"), ("Birches on a hill", "birch"), ("An apple orchard by a farm", "apple"),
    ("A lake with willows", "willow"), ("A road with a row of poplars", "poplar"),
    ("A wood of oaks and birches", "broadleaf"), ("A village with an old oak", "broadleaf"),
    ("A forest of broadleaf trees", "broadleaf"), ("Oaks and maples", "broadleaf"), ("Pines and oaks", "mixed"),
    ("A pine forest", "pine"),
])
def test_a_prompt_names_the_trees_of_its_wood(prompt: str, species: str) -> None:
    assert tree_species(read_request(prompt), "natural") == species


def test_new_worlds_get_kinds_whoever_plans_them() -> None:
    plan, _ = normalize_blueprint({"vegetation": {"species": "oak forest", "count": 50}}, "green hills with trees")
    assert plan["vegetation"] == {"species": "oak", "count": 50, "kinds": True}
    assert heuristic_blueprint("green hills")["vegetation"]["kinds"] is True


def _asked(message: str) -> list[dict[str, Any]]:
    quick = quick_chat.read(message, _world(), None, (75.0, 45.0), (100.0, 90.0))
    assert quick is not None, message
    return quick.commands


def test_an_old_oak_by_the_lake_and_a_row_of_birches() -> None:
    oak, *birches = _asked("Add an old oak by the lake and a row of birches")
    assert oak["species"] == "oak" and oak["size"] == (17, 13, 17) and oak["label"] == "Old oak"
    assert [tree["species"] for tree in birches] == ["birch"] * 6
    spots = [(tree["position"][0], tree["position"][2]) for tree in birches]
    steps = [math.dist(a, b) for a, b in zip(spots, spots[1:], strict=False)]
    assert min(steps) > 5 and max(steps) < 15
    # One straight line: from end to end is as far as from tree to tree.
    assert math.dist(spots[0], spots[-1]) == pytest.approx(sum(steps), rel=0.02)


def test_a_row_follows_the_road() -> None:
    poplars = _asked("plant a row of eight poplars along the road")
    roads = [[(point[0], point[2]) for point in road["points"]] for road in _world()["preview"]["roads"]]
    widths = [road["width_m"] for road in _world()["preview"]["roads"]]
    assert len(poplars) == 8
    near = 0
    for tree in poplars:
        spot = (tree["position"][0], tree["position"][2])
        near += any(min(math.dist(spot, point) for point in road) < width / 2 + 9
                    for road, width in zip(roads, widths, strict=True))
    assert near >= 6


def test_an_orchard_stands_in_rows() -> None:
    trees = _asked("add an apple orchard")
    assert len(trees) == 12 and {tree["species"] for tree in trees} == {"apple"}
    spots = [(tree["position"][0], tree["position"][2]) for tree in trees]
    assert min(math.dist(a, b) for i, a in enumerate(spots) for b in spots[i + 1:]) > 4


@pytest.mark.parametrize(("message", "species", "size"), [
    ("add a birch", "birch", (6.2, 14, 6.2)), ("plant two young willows here", "willow", (3.6, 4.4, 3.6)),
    ("add an apple tree", "apple", (5.8, 5, 5.8)), ("add a weeping willow by the lake", "willow", (12, 10.5, 12)),
    ("add an old tree", "broadleaf", (9.1, 13, 9.1)),
])
def test_a_tree_is_asked_for_by_its_name_and_age(message: str, species: str, size: tuple[float, ...]) -> None:
    for tree in _asked(message):
        assert tree["species"] == species
        assert tree["size"] == pytest.approx(size)


def test_words_that_only_fit_trees_are_left_to_the_local_ai() -> None:
    assert quick_chat.read("add an old car", _world(), None, (75.0, 45.0)) is None
    assert quick_chat.read("add a row of benches", _world(), None, (75.0, 45.0)) is None


def test_the_add_panel_has_every_kind() -> None:
    made = starters()
    for kind in KINDS:
        entry = made[f"starter_{kind}"]
        assert entry["group"] == "Trees and plants" and entry["recipe"]["archetype"] == f"{kind}_tree"
    assert made["starter_old_oak"]["size"] == [17, 13, 17]


@pytest.mark.parametrize("kind", KINDS)
def test_the_brush_plants_every_kind(kind: str) -> None:
    recipe = foliage_asset({"species": kind, "seed": 3, "detail": 12}, [4, 6, 4], "#598342")
    assert recipe["archetype"] == f"{kind}_tree" and recipe["triangles"] > 50
