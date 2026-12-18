from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.eval_chat import CASES, check_result, percentile  # noqa: E402


def test_case_file_has_at_least_fifty_unique_commands_and_valid_assertions():
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    assert len(cases) >= 50
    assert len({case["id"] for case in cases}) == len(cases)
    assert len({case["message"] for case in cases}) == len(cases)
    for case in cases:
        assert case["assertions"]
        assert all(check["op"] in {"added", "updated", "removed", "lighting"}
                   for check in case["assertions"])


def test_evaluation_checks_new_objects_height_color_and_count():
    before = {"preview": {"objects": [{"id": "old", "kind": "tree"}]}}
    after = {"preview": {"objects": [
        *before["preview"]["objects"],
        {"id": "new", "kind": "building", "size": [8, 10.4, 8], "color": "#ffffff"},
    ]}}
    case = {"assertions": [{"op": "added", "kind": "building", "height_m": 10, "color": "#ffffff"}]}
    assert check_result(case, before, after) == []
    after["preview"]["objects"][1]["size"][1] = 11
    after["preview"]["objects"][1]["color"] = "#000000"
    assert len(check_result(case, before, after)) == 2
    case["assertions"][0]["count"] = 2
    assert len(check_result(case, before, after)) == 3


def test_evaluation_checks_updates_removals_and_lighting():
    before = {"preview": {"objects": [{"id": "a", "kind": "tree", "label": "Tree", "size": [1, 2, 1]}]}}
    updated = {"preview": {"objects": [{"id": "a", "kind": "tree", "label": "Tree", "size": [1, 4, 1]}]},
               "blueprint": {"lighting": {"time_of_day": "night"}}}
    assert check_result({"assertions": [{"op": "updated", "label": "Tree", "height_m": 4},
                                        {"op": "lighting", "values": {"time_of_day": "night"}}]},
                        before, updated) == []
    assert check_result({"assertions": [{"op": "removed", "kind": "tree"}]},
                        before, {"preview": {"objects": []}}) == []
    assert check_result({"assertions": [{"op": "updated", "label": "Tree"}]}, before, before)


def test_percentiles_interpolate_and_handle_empty_values():
    assert percentile([], 0.5) is None
    assert percentile([10, 20, 30, 40], 0.5) == 25
    assert percentile([10, 20, 30, 40], 0.95) == 38.5
