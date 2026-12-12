import json

from app.engines.blockout import MAX_OBJECTS, build_preview
from app.sample import SAMPLE_BLUEPRINT
from app.schemas import EnvironmentBlueprint


def _sample() -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(SAMPLE_BLUEPRINT)


def test_preview_shape_and_budget():
    preview = build_preview(_sample())
    terrain = preview["terrain"]
    assert len(terrain["heights"]) == terrain["resolution"] ** 2
    assert terrain["engine"] == "p2w-terrain-v2"
    assert set(terrain["masks"]) == {"water", "sand", "grass", "rock", "snow"}
    assert preview["stats"]["object_count"] <= MAX_OBJECTS
    assert preview["stats"]["terrain_triangles"] == (terrain["resolution"] - 1) ** 2 * 2
    assert preview["stats"]["terrain_engine"] == "p2w-terrain-v2"
    assert preview["stats"]["terrain_resolution"] == terrain["resolution"]
    assert preview["objects"]
    assert preview["theme"] == "cyberpunk"
    assert preview["lighting"]["neon"] is True
    assert preview["rivers"], "the sample requests a river"
    assert preview["water"]["bodies"] == []
    assert preview["terrain"]["erosion"]["hydraulic_droplets"] > 0
    assert preview["terrain"]["hydrology"]["method"] == "priority-flood + D8"


def test_objects_have_unique_ids_and_valid_shapes():
    preview = build_preview(_sample())
    ids = [obj["id"] for obj in preview["objects"]]
    assert len(ids) == len(set(ids))
    kinds = {"building", "tree", "streetlight", "vehicle", "sign", "prop"}
    for obj in preview["objects"]:
        assert obj["kind"] in kinds
        assert len(obj["position"]) == 3
        assert len(obj["size"]) == 3
        assert obj["size"][1] > 0
        assert obj["label"]


def test_buildings_are_on_land():
    preview = build_preview(_sample())
    water_level = preview["water"]["level_m"]
    for obj in preview["objects"]:
        if obj["kind"] == "building":
            assert obj["position"][1] > water_level - 1.0


def test_preview_is_deterministic():
    first = build_preview(_sample())
    second = build_preview(_sample())
    assert json.dumps(first["objects"], sort_keys=True) == json.dumps(second["objects"], sort_keys=True)
    assert first["terrain"]["heights"] == second["terrain"]["heights"]


def test_different_seed_changes_layout():
    payload = json.loads(json.dumps(SAMPLE_BLUEPRINT))
    payload["terrain"]["seed"] = 999
    other = EnvironmentBlueprint.model_validate(payload)
    first = build_preview(_sample())
    second = build_preview(other)
    assert first["terrain"]["heights"] != second["terrain"]["heights"]


def test_dry_scene_has_no_water_plane():
    bp = EnvironmentBlueprint.model_validate(
        {
            "name": "Dry Canyon",
            "theme": "natural",
            "terrain": {"preset": "canyon", "size_m": 500, "relief_m": 160, "seed": 11},
            "buildings": {"count": 0},
            "roads": {"network": "none", "main_roads": 0},
            "vegetation": {"count": 20},
            "water": {"sea": False, "river": False, "lake": False},
        }
    )
    preview = build_preview(bp)
    assert preview["water"]["visible"] is False
    assert preview["rivers"] == []
    assert preview["stats"]["object_count"] <= 20
