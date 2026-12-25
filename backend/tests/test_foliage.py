import base64
from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.services.foliage import ScatterSettings, foliage_asset, ground, scatter
from app.services.scene_edits import ScatterFoliage, SceneEditBatch, apply_object_commands, apply_scene_edit_log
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


def test_a_brush_stroke_is_one_change_and_skips_ground_that_does_not_fit(client):
    project = client.post("/api/projects", json={"name": "Meadow"}).json()
    path = f"/api/projects/{project['id']}"
    world = client.post(f"{path}/blueprint", json={"prompt": "A 200 m meadow at noon with 2 cottages."}).json()
    settings = {"species": "shrub", "center": [-60, -60], "radius": 8, "count": 4,
                "height": 1, "width": 1, "mask": "any"}

    # The last touch is outside the terrain, so nothing can grow there.
    stroke = {"type": "scatter_foliage", "settings": settings, "path": [[-45, -60], [-30, -60], [500, 500]]}
    planted = client.post(f"{path}/edits", json={"commands": [stroke]})
    assert planted.status_code == 200, planted.text
    ids = planted.json()["changes"][0]["object_ids"]
    assert 8 <= len(ids) <= 12
    objects = {item["id"]: item for item in planted.json()["project"]["preview"]["objects"]}
    assert len({tuple(objects[item]["position"]) for item in ids}) == len(ids)
    assert max(objects[item]["position"][0] for item in ids) > -40

    erase = {"type": "erase_foliage", "center": [-60, -60], "radius": 9, "path": [[-45, -60], [-30, -60]]}
    erased = client.post(f"{path}/edits", json={"commands": [erase]}).json()
    assert set(ids) <= set(erased["changes"][0]["object_ids"])

    undone = client.post(f"{path}/edits/history/1").json()
    assert set(ids) <= {item["id"] for item in undone["preview"]["objects"]}
    assert client.post(f"{path}/edits/history/0").json()["preview"]["objects"] == world["preview"]["objects"]


def test_a_brush_stroke_has_a_limit():
    with pytest.raises(ValidationError):
        ScatterFoliage(type="scatter_foliage", settings={"center": [0, 0]}, path=[[0, 0]] * 41)


def test_a_meadow_can_be_planted_by_hand(client):
    project = client.post("/api/projects", json={"name": "Meadow"}).json()
    path = f"/api/projects/{project['id']}"
    client.post(f"{path}/blueprint", json={"prompt": "A 400 m meadow at noon with 2 cottages."})
    settings = {"species": "grass", "radius": 14, "count": 40, "height": 0.6, "width": 0.4, "mask": "any"}
    for row in range(3):
        stroke = {"type": "scatter_foliage", "settings": {**settings, "center": [-150, row * 40 - 40]},
                  "path": [[x, row * 40 - 40] for x in range(-120, 60, 30)]}
        planted = client.post(f"{path}/edits", json={"commands": [stroke]})
        assert planted.status_code == 200, planted.text
    assert planted.json()["project"]["preview"]["stats"]["object_count"] > 600
