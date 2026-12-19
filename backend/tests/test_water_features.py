import json
import struct

import pytest
from pydantic import ValidationError

from app.engines.play_export import export_glb
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.scene_edits import SceneEditBatch, apply_object_commands, apply_scene_edit_log
from app.services.water_features import WaterFeature, water_geometry


def test_water_geometry_and_validation():
    for kind in ("surface", "river", "waterfall"):
        feature = WaterFeature(kind=kind, points=[(0, 5, 0), (8, 2, 1)])
        vertices, faces = water_geometry(feature.model_dump())
        assert len(vertices) % 3 == len(faces) % 3 == 0
        assert max(faces) < len(vertices) // 3
        assert min(vertices[1::3]) < 5
    with pytest.raises(ValidationError):
        WaterFeature(kind="surface", points=[(0, 0, 0), (0, 1, 0)])
    with pytest.raises(ValidationError):
        WaterFeature(points=[(0, 0, 0), (0, 0, 0)])


def test_water_overrides_replay_and_export():
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A river valley"))
    original = {"terrain": {"resolution": 3, "size_m": 100, "heights": [5.0] * 9},
                "objects": [], "rivers": [{"id": "river_1"}]}
    batch = SceneEditBatch.model_validate({"commands": [
        {"type": "upsert_water", "feature": {"id": "river_1", "label": "Cascade", "kind": "waterfall",
                                             "points": [[0, 10, 0], [3, 5, 0]]}},
        {"type": "upsert_water", "feature": {"label": "Pool", "kind": "surface",
                                             "points": [[0, 5, 0], [5, 5, 0]]}},
    ]})
    edited, log, _ = apply_object_commands(blueprint, original, batch.commands)
    replay = apply_scene_edit_log(blueprint, original, log)
    assert replay["water_features"] == edited["water_features"]
    edited["rivers"] = []
    glb = export_glb({"preview": edited})
    length = struct.unpack_from("<I", glb, 12)[0]
    document = json.loads(glb[20:20 + length])
    assert {"Cascade", "Pool"} <= {node["name"] for node in document["nodes"]}
    remove = SceneEditBatch.model_validate({"commands": [{"type": "remove_water", "feature_id": "river_1"}]})
    removed, more, _ = apply_object_commands(blueprint, replay, remove.commands)
    assert removed["hidden_water_ids"] == ["river_1"]
    assert apply_scene_edit_log(blueprint, original, log + more)["water_features"] == removed["water_features"]
