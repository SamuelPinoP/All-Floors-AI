"""A land of 2 km is as full of life as one of 800 m, not the same handful of trees spread thin (#358)."""

import math

from app.engines.blockout import build_preview, object_budget
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.request import hold_plan_to, read_request, trees_after
from app.schemas import EnvironmentBlueprint


def trees(prompt):
    return heuristic_blueprint(prompt)["vegetation"]["count"]


def test_a_bigger_land_has_more_trees_in_the_same_number_of_words():
    assert trees("Green hills with a river") == 480
    assert 2000 < trees("Green hills with a river, 2 km across") <= 3000
    assert trees("A dense forest, 2 km across") == 3000
    # What the prompt says outright stays.
    assert trees("Green hills with 12 trees, 2 km across") == 12
    assert trees("Green hills without trees, 2 km across") == 0


def test_a_plan_from_the_model_gets_the_trees_a_big_land_needs():
    plan = heuristic_blueprint("Green hills, 2 km across") | {"vegetation": {"species": "mixed", "count": 300}}
    repairs = hold_plan_to(plan, read_request("Green hills, 2 km across"))
    assert plan["vegetation"]["count"] == 1481 and any("for a land this big" in note for note in repairs)
    small = heuristic_blueprint("Green hills") | {"vegetation": {"species": "mixed", "count": 300}}
    hold_plan_to(small, read_request("Green hills"))
    assert small["vegetation"]["count"] == 300
    normalize_blueprint(plan, "Green hills, 2 km across")


def test_the_woods_lie_all_over_a_big_land():
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("Green hills with a river, 2 km across"))
    preview = build_preview(blueprint)
    assert preview["stats"]["object_count"] <= object_budget(2000) == 3959
    places = [obj["position"] for obj in preview["objects"] if obj["kind"] == "tree"]
    assert len(places) == blueprint.vegetation.count
    quarters = [sum(1 for x, _, z in places if (x > 0) == east and (z > 0) == south)
                for east in (True, False) for south in (True, False)]
    assert min(quarters) > len(places) * 0.1
    assert sum(math.hypot(x, z) > 600 for x, _, z in places) > len(places) * 0.3


def test_a_land_that_gets_another_size_gets_the_trees_for_it():
    assert trees_after(480, "Green hills with a river and woods", 800, 1600) == 1517
    assert trees_after(480, "Green hills with a river and woods", 800, 400) == 120
    assert trees_after(12, "Green hills with 12 trees", 800, 1600) == 12
    assert trees_after(0, "Bare hills without trees", 800, 1600) == 0
