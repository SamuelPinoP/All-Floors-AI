from app.orchestrator.planner import build_plan, execute_plan
from app.schemas import EnvironmentBlueprint


def _blueprint() -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(
        {
            "name": "Plan Test",
            "theme": "modern",
            "terrain": {"preset": "island", "size_m": 600, "relief_m": 90, "water_coverage": 0.5, "seed": 7},
            "buildings": {"count": 12, "style": "futuristic", "min_height_m": 20, "max_height_m": 80},
            "roads": {"network": "grid", "width_m": 12, "main_roads": 4},
            "props": [{"kind": "streetlight", "count": 20}],
            "vegetation": {"species": "mixed", "count": 80},
            "water": {"sea": True},
            "lighting": {"time_of_day": "day"},
        }
    )


def test_plan_has_registered_operations_and_valid_dependencies():
    plan = build_plan(_blueprint())
    tasks = plan["tasks"]
    ids = {task["id"] for task in tasks}
    assert plan["summary"]["tasks"] == len(tasks)
    assert plan["summary"]["implemented"] == 11
    assert plan["summary"]["deferred"] == 1
    assert plan["summary"]["requested_objects"] == 12 + 20 + 80

    order = {task["id"]: index for index, task in enumerate(tasks)}
    for task in tasks:
        for dependency in task["depends_on"]:
            assert dependency in ids
            assert order[dependency] < order[task["id"]], "dependencies must come first"

    assert all(task["status"] == "deferred" for task in tasks if not task["implemented"])
    assert all(task["status"] == "planned" for task in tasks if task["implemented"])


def test_execute_marks_only_implemented_tasks_done():
    plan = build_plan(_blueprint())
    stage_ms = {
        "terrain": 40,
        "erosion": 7,
        "hydrology": 2,
        "roads": 3,
        "buildings": 9,
        "props": 1,
        "vegetation": 2,
        "people": 1,
        "lighting": 0,
        "assemble": 1,
        "assets": 4,
    }
    executed = execute_plan(plan, {"stage_ms": stage_ms})
    assert executed["summary"]["executed"] == 11
    assert executed["summary"]["deferred"] == 1
    terrain = next(task for task in executed["tasks"] if task["op"] == "terrain.heightfield")
    assert terrain["status"] == "done"
    assert terrain["duration_ms"] == 40
    erosion = next(task for task in executed["tasks"] if task["op"] == "terrain.erosion")
    assert erosion["status"] == "done"
    assert erosion["duration_ms"] == 7
    assets = next(task for task in executed["tasks"] if task["op"] == "assets.detailed_mesh")
    assert assets["status"] == "done"
    assert assets["duration_ms"] == 4
