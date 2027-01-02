"""Roads can be walked: none climbs too fast, on any kind of land, and each still leads somewhere (#486)."""

from __future__ import annotations

import base64
import json
import math
import sys
from array import array
from itertools import combinations, pairwise
from pathlib import Path
from typing import Any

import pytest

from app.engines import layout
from app.engines.blockout import build_preview
from app.engines.terrain import Heightfield
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import walk_worlds  # noqa: E402

LANDS = {
    "mountains": "An alpine mountain range with a village and a road",
    "canyon": "A desert canyon with a road along its wall",
    "hills": "A village in green hills with a road",
    "valley": "A river valley with a small town and roads",
    "plateau": "A high plateau with a village and a road",
    "island": "A tropical island with a few houses and a road",
    "mountainous_island": "A mountainous island with a harbor village and a road",
    "coastal": "A rocky coast with a fishing village and a road",
    "lake": "A lake with cottages and a road",
    "flat": "A flat plain with a farm and a road",
}


def _climb(points: list[list[float]]) -> float:
    return max(abs(b[1] - a[1]) / math.dist((a[0], a[2]), (b[0], b[2])) for a, b in pairwise(points))


def _ways(preview: dict[str, Any]) -> list[dict[str, Any]]:
    return [road for road in preview["roads"] if "turning circle" not in road["label"]]


@pytest.mark.parametrize(
    ("preset", "seed"), [*((preset, 7) for preset in LANDS), ("mountains", 2), ("plateau", 3), ("valley", 2)])
def test_no_road_climbs_more_than_somebody_walks(preset: str, seed: int) -> None:
    bp = EnvironmentBlueprint.model_validate(heuristic_blueprint(LANDS[preset]))
    bp.terrain.preset, bp.terrain.seed = preset, seed  # type: ignore[assignment]
    preview = build_preview(bp)
    assert preview["roads"]
    for road in preview["roads"]:
        assert _climb(road["points"]) <= layout.STEEPEST, road["label"]
    # A village still has its road.
    homes = [obj for obj in preview["objects"] if obj["kind"] == "building"]
    lanes = layout.Lanes(preview["roads"])
    assert not homes or min(lanes.gap(obj["position"][0], obj["position"][2]) for obj in homes) < 20


@pytest.mark.parametrize(("preset", "seed"), [("mountains", 2), ("mountains", 4), ("mountains", 6), ("plateau", 2)])
def test_a_road_winds_where_the_straight_way_is_too_steep(preset: str, seed: int) -> None:
    roads = _ways(walk_worlds.build("A road", preset, seed))
    main = [(x, z) for x, _, z in roads[0]["points"]]
    heights = [y for _, y, _ in roads[0]["points"]]
    length = sum(math.dist(a, b) for a, b in pairwise(main))
    assert max(heights) - min(heights) > 30
    assert length > 1.4 * math.dist(main[0], main[-1])
    # It has room to turn: nowhere does it double back within its own width.
    assert max(layout.turns_of(main)) < 1.35


@pytest.mark.parametrize(("preset", "seed"), [("mountains", 1), ("mountains", 5), ("plateau", 1), ("canyon", 5)])
def test_every_road_leads_from_a_road_or_a_settlement_to_the_edge_of_the_land(preset: str, seed: int) -> None:
    preview = walk_worlds.build("A road", preset, seed)
    half, roads = preview["terrain"]["size_m"] / 2, _ways(preview)
    circles = [road for road in preview["roads"] if road not in roads]
    assert len(roads) == 2
    for road in roads:
        others = layout.Lanes([other for other in roads if other is not road])
        ends = [road["points"][0], road["points"][-1]]
        assert any(max(abs(x), abs(z)) > half - 1 for x, _, z in ends), "it leads out of the world"
        for x, _, z in ends:
            assert (max(abs(x), abs(z)) > half - 1 or others.gap(x, z) < 0
                    or any(min(math.dist((x, z), (p[0], p[2])) for p in circle["points"]) < 8 for circle in circles))


def test_two_roads_never_lie_on_top_of_each_other() -> None:
    for seed in (1, 2, 4, 5):
        for one, other in combinations(_ways(walk_worlds.build("A road", "mountains", seed)), 2):
            lanes = layout.Lanes([one])
            shared = sum(lanes.gap(x, z) < 0 for x, _, z in other["points"])
            assert shared <= 3, f"{other['label']} runs along {one['label']} in world {seed}"


def test_a_cutting_takes_what_is_too_steep_and_keeps_the_rest() -> None:
    # Level, then 6 m up within 8 m, then level again.
    step = Heightfield(65, 192.0, [0.0 if i % 65 < 32 else 6.0 for i in range(65 * 65)], -100.0, False, 0)
    line = [(float(x), 0.0) for x in range(-80, 81, 8)]
    heights = layout.level_profile(step, line)
    assert max(abs(b - a) / 8 for a, b in pairwise(heights)) <= layout.STEEPEST
    assert heights[0] == pytest.approx(layout.ROAD_LIFT_M) and heights[-1] == pytest.approx(6 + layout.ROAD_LIFT_M)
    # Half of the rest is cut away above, and half of it piled up below.
    assert layout.digging(step, line) == pytest.approx((6 - 8 * layout.CLIMB) / 2)


def test_a_side_road_begins_as_high_as_the_road_it_leaves() -> None:
    slope = Heightfield(65, 192.0, [(i % 65) * 3.0 * 0.25 for i in range(65 * 65)], -100.0, False, 0)
    main = {"points": [[float(x), 20.0, 0.0] for x in range(-80, 81, 8)], "width_m": 6.0}
    side = layout.level_profile(slope, [(0.0, float(z)) for z in range(0, 81, 8)], layout.Lanes([main]))
    assert side[0] == pytest.approx(20.0, abs=0.05)
    assert max(abs(b - a) / 8 for a, b in pairwise(side)) <= layout.STEEPEST


def test_the_worlds_that_the_studio_walks_are_what_the_backend_makes() -> None:
    saved = json.loads(walk_worlds.SAVED.read_text(encoding="utf-8"))
    assert set(saved) == set(walk_worlds.WORLDS)
    for name, world in walk_worlds.WORLDS.items():
        now = walk_worlds.packed(walk_worlds.build(*world))
        fix = "run scripts/walk_worlds.py on Linux"
        assert [road["label"] for road in now["roads"]] == [road["label"] for road in saved[name]["roads"]], fix
        ours, theirs = (array("h", base64.b64decode(each["heights_cm"])) for each in (now, saved[name]))
        assert len(ours) == len(theirs), fix
        # Windows rounds the last digit of a sine differently, and rain that washes the land away turns that into
        # decimetres. So places can only be compared on the system they were saved on.
        if sys.platform != "linux":
            continue
        for one, other in zip(now["roads"], saved[name]["roads"], strict=True):
            assert one["points"] == [pytest.approx(point, abs=0.1) for point in other["points"]], fix
        assert max(abs(a - b) for a, b in zip(ours, theirs, strict=True)) <= 10, fix
