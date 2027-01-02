"""The scene has what the prompt asks for, and nothing it rules out (#160)."""

from __future__ import annotations

import base64
from collections import Counter
from typing import Any

import pytest

from app.engines.blockout import build_preview
from app.orchestrator import signals
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.request import read_request
from app.orchestrator.validation import validate_blueprint
from app.schemas import EnvironmentBlueprint

ISLAND = ("Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and "
          "no buildings or roads.")
VILLAGE = ("Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, "
           "a lake, benches and a road.")
CANYON = ("Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, "
          "sparse dry vegetation and no buildings or roads.")
ALPINE = ("Generate a remote alpine valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest "
          "and no roads or buildings.")


def _plan(prompt: str) -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))


def _scene(prompt: str) -> tuple[dict[str, Any], Counter[str]]:
    preview = build_preview(_plan(prompt))
    return preview, Counter(obj.get("species") or obj.get("prop_kind") or obj["kind"] for obj in preview["objects"])


def test_an_island_without_buildings_has_none() -> None:
    preview, kinds = _scene(ISLAND)
    assert kinds["building"] == 0
    assert preview["roads"] == []
    assert set(kinds) == {"palm"}


def test_a_forest_of_broadleaf_trees_is_broadleaf_and_benches_are_placed() -> None:
    preview, kinds = _scene(VILLAGE)
    assert kinds["building"] == 8
    assert kinds["broadleaf"] > 100
    assert kinds["pine"] == kinds["palm"] == 0
    assert kinds["bench"] >= 4
    assert len(preview["roads"]) >= 1


def test_sparse_dry_vegetation_is_thin_and_dry() -> None:
    _, kinds = _scene(CANYON)
    assert set(kinds) <= {"shrub", "dead"}
    assert 20 <= sum(kinds.values()) <= 60


def test_snow_capped_peaks_have_snow_on_them_and_none_on_the_valley_floor() -> None:
    preview, kinds = _scene(ALPINE)
    terrain = preview["terrain"]
    snow = base64.b64decode(terrain["masks"]["snow"])
    low, high = terrain["min_height_m"], terrain["max_height_m"]
    top = [snow[i] for i, height in enumerate(terrain["heights"]) if height > low + 0.8 * (high - low)]
    floor = [snow[i] for i, height in enumerate(terrain["heights"]) if height < low + 0.4 * (high - low)]
    assert sum(value > 127 for value in top) > 0.5 * len(top)
    assert max(floor) == 0
    assert kinds["pine"] >= 240


@pytest.mark.parametrize(
    ("prompt", "left_out", "kept"),
    [
        ("a forest with no buildings, a river and palm trees", {"buildings"}, "river"),
        ("a forest with no buildings, palm trees and a lake", {"buildings"}, "palm trees"),
        ("a valley with no buildings and dense forest", {"buildings"}, "dense forest"),
        ("a valley without roads, cars or houses", {"roads", "vehicle", "buildings"}, "valley"),
        ("a valley without roads and buildings", {"roads", "buildings"}, "valley"),
        ("a city with no trees and no cars", {"trees", "vehicle"}, "city"),
        ("a city with no street lights and a river", {"streetlight"}, "river"),
        ("a green valley. No water, please.", {"water", "sea", "river", "lake"}, "valley"),
        ("an uninhabited island", {"buildings", "roads", "vehicle", "streetlight", "people"}, "island"),
        ("a treeless plain", {"trees"}, "plain"),
        ("don't add any roads. Add a lake.", {"roads"}, "lake"),
        ("a neon city by a river", set(), "river"),
    ],
)
def test_no_and_without_leave_out_only_what_they_name(prompt: str, left_out: set[str], kept: str) -> None:
    wish = read_request(prompt)
    assert wish.left_out == left_out
    assert kept in wish.text


@pytest.mark.parametrize(
    ("prompt", "gone"),
    [
        ("A modern city with 10 towers and no roads.", lambda s, k: s["roads"] == []),
        ("A modern city with 10 towers and no trees.", lambda s, k: not s["stats"]["by_category"].get("Vegetation")),
        ("A modern city with 10 towers and no vehicles.", lambda s, k: k["vehicle"] == 0),
        ("A modern city with 10 towers without street lights.", lambda s, k: k["streetlight"] == 0),
        ("A modern city with 10 towers and no props.", lambda s, k: k["streetlight"] == k["vehicle"] == 0),
        ("A green valley and no river or lake.", lambda s, k: not s["rivers"] and not s["water"]["bodies"]),
        ("A green valley with a forest and no water.", lambda s, k: s["water"]["kind"] == "none"),
    ],
)
def test_what_a_prompt_rules_out_is_not_in_the_scene(prompt: str, gone: Any) -> None:
    preview, kinds = _scene(prompt)
    assert gone(preview, kinds)


def test_dense_sparse_and_a_few_change_the_count() -> None:
    counts = [
        _plan(f"A green valley with {amount} trees.").vegetation.count
        for amount in ("a few", "sparse", "some pretty", "dense", "120")
    ]
    assert counts == [8, 45, 8, 900, 120]
    assert _plan("A lake with a few cabins.").buildings.count == 4
    assert _plan("A lake with cabins.").buildings.count == 6
    benches = {p.kind: p.count for p in _plan("A park with a few benches.").props}
    assert benches == {"bench": 3}


def test_what_cannot_be_built_is_reported() -> None:
    plan = _plan("A medieval village with a castle, a stone bridge, horses and no boats.")
    # The one bridge is laid once the land is there (test_wishes.py). Several at once are not.
    assert plan.not_built == ["animals", "castles"]
    assert _plan("A city with many bridges.").not_built == ["bridges"]
    report = validate_blueprint(plan, [])
    check = next(check for check in report.checks if check.id == "not_built")
    assert check.status == "warn"
    assert "castles" in check.detail and "boats" not in check.detail
    assert not any(check.id == "not_built" for check in validate_blueprint(_plan(ISLAND), []).checks)


@pytest.mark.parametrize(
    ("prompt", "read", "value"),
    [
        ("Generate a rolling terrain.", signals.infer_weather, "clear"),  # "rain" is in "terrain"
        ("A forest with falling snowflakes.", signals.infer_preset, "hills"),  # "lake" is in "snowflakes"
        ("A valley with mistletoe.", signals.infer_weather, "clear"),
        ("Green hills with a lake.", signals.infer_preset, "hills"),
        ("A calm lake.", signals.infer_preset, "lake"),
    ],
)
def test_a_word_inside_another_word_is_not_a_wish(prompt: str, read: Any, value: str) -> None:
    assert read(prompt) == value


def test_the_local_models_plan_is_held_to_the_prompt() -> None:
    planned = {
        "name": "Drifted",
        "theme": "coastal",
        "terrain": {"preset": "island", "relief_m": 100},
        "buildings": {"count": 9},
        "roads": {"network": "grid", "main_roads": 4},
        "props": [{"kind": "streetlight", "count": 20}],
        "vegetation": {"species": "pine", "count": 60},
        "water": {"sea": True, "lake": True},
    }
    plan, notes = normalize_blueprint(planned, ISLAND + " Add a few benches, no street lights and no people.")
    assert plan["buildings"]["count"] == 0
    assert plan["roads"] == {"network": "none", "width_m": 12, "main_roads": 0, "sidewalks": True}
    assert plan["vegetation"] == {"species": "palm", "count": 60, "kinds": True}  # the prompt gives no amount
    assert plan["props"] == [{"kind": "bench", "count": 3}]
    assert any("buildings: left out" in note for note in notes)
