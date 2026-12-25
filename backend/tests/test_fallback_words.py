"""Without the model, natural ways of asking for buildings and props still work (#55)."""

from __future__ import annotations

from collections import Counter

import pytest

from app.engines.blockout import build_preview
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.validation import validate_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.generation import add_placement_checks

ALPINE = (
    "Create a 600m alpine valley with a glacial lake, a winding river, 6 timber cabins, "
    "a research station, dense pine forest and 10 streetlights along a gravel road."
)


def _blueprint(prompt: str) -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))


@pytest.mark.parametrize(
    ("prompt", "count"),
    [
        (ALPINE, 7),  # 6 cabins and a research station
        ("A small fishing village with 8 cottages, a lighthouse and a harbor.", 9),
        ("A desert outpost with 3 warehouses, 2 hangars and an antenna.", 5),
        ("A quiet lakeside with four log cabins and a boat shed.", 5),
        ("Create an 800m cyberpunk city at night with 12 futuristic buildings and a river.", 12),
        ("A dense skyline of 18 towers beside the sea.", 18),
        ("A cyberpunk megacity with a gas station.", 18),  # one named building doesn't shrink the city
        ("A misty pine forest with a river and no buildings.", 0),
    ],
)
def test_the_planner_counts_the_buildings_a_prompt_names(prompt: str, count: int) -> None:
    assert _blueprint(prompt).buildings.count == count


def test_a_number_wins_over_the_village_default() -> None:
    assert _blueprint("A village with 3 cottages by a river.").buildings.count == 3
    assert _blueprint("A village by a river.").buildings.count == 10


def test_a_plural_without_a_number_is_not_a_single_building() -> None:
    # "a lake with cabins" asks for a few, not for one and not for none (#160).
    assert _blueprint("Create a lake with cabins and pine trees.").buildings.count == 6


def test_homes_are_small_residential_buildings() -> None:
    cabins = _blueprint(ALPINE).buildings
    assert cabins.style == "residential"
    assert cabins.max_height_m <= 12
    city = _blueprint("A cyberpunk city with 12 apartment towers and 2 houses.").buildings
    assert city.style == "cyberpunk"


def test_the_alpine_valley_gets_its_cabins_roads_and_streetlights() -> None:
    blueprint = _blueprint(ALPINE)
    preview = build_preview(blueprint)
    kinds = Counter(obj["kind"] for obj in preview["objects"])
    assert preview["stats"]["road_count"] > 0, "the trail was laid across the flooded valley floor"
    assert kinds["building"] == 7
    assert kinds["streetlight"] == 10
    report = add_placement_checks(validate_blueprint(blueprint, []), blueprint, preview)
    placement = {check.id: check for check in report.checks if check.id.startswith("placement")}
    assert placement["placement_props"].detail == "14 of 14 props placed."
    assert [check.detail for check in placement.values() if check.status != "pass"] == []


def test_props_that_cannot_be_placed_are_reported_not_dropped() -> None:
    blueprint = _blueprint(ALPINE)
    preview = build_preview(blueprint)
    preview["objects"] = [obj for obj in preview["objects"] if obj["kind"] != "streetlight"]
    preview["stats"]["road_count"] = 0
    report = add_placement_checks(validate_blueprint(blueprint, []), blueprint, preview)
    checks = {check.id: check for check in report.checks}
    assert checks["placement_roads"].status == "warn"
    assert checks["placement_streetlight"].status == "warn"
    assert checks["placement_streetlight"].detail.startswith("0 of 10 streetlights placed. They line roads")


def test_generic_props_are_counted_by_the_kind_that_was_asked_for() -> None:
    blueprint = _blueprint(
        "Create an 800m cyberpunk city at night with 12 buildings, 6 neon signs and 4 vending machines."
    )
    preview = build_preview(blueprint)
    preview["objects"] = [obj for obj in preview["objects"] if obj.get("prop_kind") != "neon_sign"]
    report = add_placement_checks(validate_blueprint(blueprint, []), blueprint, preview)
    checks = {check.id: check for check in report.checks}
    assert checks["placement_neon_sign"].status == "warn"
    assert checks["placement_neon_sign"].detail.startswith("0 of 6 neon signs placed.")
    # Vending machines are drawn as a generic "prop"; they count as the kind that was asked for.
    assert "placement_vending_machine" not in checks
