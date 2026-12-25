import base64
from copy import deepcopy

from app.services.foliage import ScatterSettings, foliage_asset, ground, scatter
from app.services.scene_edits import SceneEditBatch, apply_object_commands, apply_scene_edit_log
from app.schemas import EnvironmentBlueprint


def terrain():
    return {"resolution": 3, "size_m": 100, "heights": [5.0] * 9, "water_level_m": 0}


def test_seeded_scatter_respects_masks_slopes_and_buildings():
    settings = ScatterSettings(center=(0, 0), radius=20, count=8, mask="any", seed=42)
    first = scatter(terrain(), [], settings)
    second = scatter(terrain(), [], settings)
    assert len(first) == 8
    assert [{k: v for k, v in o.items() if k != "id"} for o in first] == [
        {k: v for k, v in o.items() if k != "id"} for o in second
    ]
    assert all(o["position"][1] == 5 for o in first)
    assert not scatter(terrain(), [], settings.model_copy(update={"mask": "snow"}))
    building = {"kind": "building", "position": [0, 5, 0], "size": [50, 10, 50]}
    assert not scatter(terrain(), [building], settings)
    steep = {**terrain(), "heights": [float(i * 100) for i in range(9)]}
    assert ground(steep, 0, 0)[1] > 35
    assert not scatter(steep, [], settings)


def test_species_recipes_are_editable_and_have_geometry():
    for species, archetype in [("pine", "pine_tree"), ("broadleaf", "broadleaf_tree"),
                               ("shrub", "shrub"), ("grass", "grass_tuft"), ("moss", "moss_patch")]:
        recipe = foliage_asset({"species": species, "seed": 42, "detail": 12}, [2, 3, 2], "#598342")
        assert recipe["archetype"] == archetype
        assert recipe["triangles"] > 0


def test_foliage_edits_replay_and_erase():
    from app.orchestrator.heuristic import heuristic_blueprint

    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A quiet forest"))
    preview = {"terrain": terrain(), "objects": []}
    batch = SceneEditBatch.model_validate({"commands": [
        {"type": "scatter_foliage", "settings": {"center": [0, 0], "mask": "any", "count": 3}},
        {"type": "set_wind", "wind": {"direction": 90, "strength": 0.8, "speed": 2, "time": 4}},
    ]})
    edited, log, _ = apply_object_commands(blueprint, preview, batch.commands)
    object_id = edited["objects"][0]["id"]
    update = SceneEditBatch.model_validate({"commands": [
        {"type": "update_object", "object_id": object_id, "foliage": {"species": "grass", "seed": 2, "detail": 8}},
        {"type": "erase_foliage", "center": [0, 0], "radius": 30},
    ]})
    final, more, _ = apply_object_commands(blueprint, edited, update.commands)
    assert final["objects"] == []
    assert apply_scene_edit_log(blueprint, deepcopy(preview), log + more)["wind"] == final["wind"]
    assert apply_scene_edit_log(blueprint, deepcopy(preview), log + more)["objects"] == []


def test_scatter_stays_out_of_a_lake_above_the_sea():
    lake = {**terrain(), "masks": {"water": base64.b64encode(bytes([255] * 9)).decode("ascii")}}
    settings = ScatterSettings(center=(0, 0), radius=20, count=8, mask="any", seed=42)
    assert not scatter(lake, [], settings)
