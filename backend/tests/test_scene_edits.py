from __future__ import annotations

import copy

import pytest
from pydantic import ValidationError

from app.services.scene_edits import (
    MAX_COMMANDS_PER_BATCH,
    MAX_PERSISTED_OBJECT_EDITS,
    MAX_SCENE_OBJECTS,
    MAX_SELECTED_OBJECTS,
    SceneEditBatch,
    SceneEditError,
    normalize_edit_units,
)


def _sample(client):
    project_id = client.get("/api/projects").json()["projects"][0]["id"]
    return client.get(f"/api/projects/{project_id}").json()


def _edit(client, project_id, *commands):
    return client.post(
        f"/api/projects/{project_id}/edits", json={"commands": list(commands)}
    )


def _building(project):
    return next(obj for obj in project["preview"]["objects"] if obj["kind"] == "building")


def test_prop_height_and_footprint_do_not_add_building_floors():
    batch = SceneEditBatch.model_validate({"commands": [{
        "type": "add_object", "kind": "bench", "label": "Bench",
        "position": [0, 0, 0], "height": "1.2 m", "footprint": "2 by 0.7 m",
    }]})
    command = normalize_edit_units(batch, story_height_m=3).commands[0]
    assert command.size == (2, 1.2, 0.7)
    assert command.floors is None


def test_add_object_creates_a_detailed_asset(client):
    project = _sample(client)
    response = _edit(
        client,
        project["id"],
        {
            "type": "add_object",
            "kind": "building",
            "label": "White studio",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
            "color": "#ffffff",
        },
    )

    assert response.status_code == 200
    data = response.json()
    edited = data["project"]
    created = next(obj for obj in edited["preview"]["objects"] if obj["label"] == "White studio")
    assert created["id"].startswith("edit_")
    assert created["asset"]["archetype"]
    assert created["asset"]["materials"]["body"] == "#ffffff"
    assert data["changes"] == [
        {"type": "add_object", "object_id": created["id"], "label": "White studio"}
    ]
    assert edited["preview"]["stats"]["object_count"] == project["preview"]["stats"]["object_count"] + 1


def test_parametric_building_command_and_updates_survive_rebuild(client):
    project = _sample(client)
    added = _edit(
        client,
        project["id"],
        {
            "type": "add_object",
            "kind": "building",
            "label": "Classic brick house",
            "position": [0, 0, 0],
            "floors": 3,
            "footprint": "20 by 30 ft",
            "style": "classic",
            "wall_material": "brick",
            "window_grid": [3, 2],
            "roof": "gable",
            "door": True,
            "color": "#ffffff",
        },
    )
    assert added.status_code == 200
    project_data = added.json()["project"]
    house = next(obj for obj in project_data["preview"]["objects"] if obj["label"] == "Classic brick house")
    assert house["size"] == [6.096, 9, 9.144]
    assert house["asset"]["archetype"] == "parametric_building"
    assert house["asset"]["materials"]["body"] == "#ffffff"
    assert house["asset"]["params"] == {
        "detail_version": 3,
        "style": "classic",
        "floors": 3,
        "window_columns": 3,
        "window_rows": 2,
        "wall_material": "brick",
        "roof": "gable",
        "door": True,
        "seed": house["asset"]["params"]["seed"],
    }

    updated = _edit(
        client,
        project["id"],
        {
            "type": "update_object",
            "object_id": house["id"],
            "floors": 4,
            "style": "futuristic",
            "wall_material": "glass",
            "window_grid": [4, 4],
            "roof": "hip",
            "door": False,
            "color": "#f2f5ff",
        },
    )
    assert updated.status_code == 200
    changed = next(obj for obj in updated.json()["project"]["preview"]["objects"] if obj["id"] == house["id"])
    assert changed["size"] == [6.096, 12, 9.144]
    assert changed["asset"]["params"]["style"] == "futuristic"
    assert changed["asset"]["params"]["wall_material"] == "glass"
    assert changed["asset"]["params"]["window_columns"] == 4
    assert changed["asset"]["params"]["roof"] == "hip"
    assert changed["asset"]["params"]["door"] is False
    assert changed["asset"]["materials"]["body"] == "#f2f5ff"

    rebuilt = client.post(f"/api/projects/{project['id']}/rebuild")
    assert rebuilt.status_code == 200
    recreated = next(obj for obj in rebuilt.json()["preview"]["objects"] if obj["id"] == house["id"])
    assert recreated["size"] == changed["size"]
    assert recreated["asset"]["params"] == changed["asset"]["params"]


def test_edit_commands_convert_unit_phrases_and_rectangular_footprints(client):
    project = _sample(client)
    added = _edit(
        client,
        project["id"],
        {
            "type": "add_object",
            "kind": "building",
            "label": "Ten foot tower",
            "position": [0, 0, 0],
            "size": [8, "10 feet tall", 8],
        },
        {
            "type": "add_object",
            "kind": "building",
            "label": "Rectangular tower",
            "position": [50, 0, 50],
            "height": "3 stories",
            "footprint": "20 by 30 ft",
        },
    )
    assert added.status_code == 200
    objects = added.json()["project"]["preview"]["objects"]
    ten_foot = next(obj for obj in objects if obj["label"] == "Ten foot tower")
    rectangular = next(obj for obj in objects if obj["label"] == "Rectangular tower")
    assert ten_foot["size"] == [8, 3.048, 8]
    assert rectangular["size"] == [6.096, 9, 9.144]

    updated = _edit(
        client,
        project["id"],
        {
            "type": "update_object",
            "object_id": rectangular["id"],
            "height": "2 floors",
            "footprint": "10 m by 12 m",
        },
        {"type": "set_terrain", "size_m": "0.5 km", "relief_m": "30 m"},
    )
    assert updated.status_code == 200
    changed = next(
        obj for obj in updated.json()["project"]["preview"]["objects"]
        if obj["id"] == rectangular["id"]
    )
    assert changed["size"] == [10, 6, 12]
    assert updated.json()["project"]["blueprint"]["terrain"]["size_m"] == 500
    assert updated.json()["project"]["blueprint"]["terrain"]["relief_m"] == 30


def test_a_house_keeps_its_paint_when_it_gets_another_floor_or_version(client):
    project = client.post("/api/projects", json={"name": "Village"}).json()
    url = f"/api/projects/{project['id']}/blueprint"
    built = client.post(url, json={"prompt": "A small village with 8 cottages and a road."}).json()
    house = next(obj for obj in built["preview"]["objects"] if obj["kind"] == "building")
    width, height, depth = house["size"]
    changed = _edit(client, project["id"], {
        "type": "update_object", "object_id": house["id"], "floors": 4, "height": height + 6,
        "roof": "hip", "seed": 77,
    })
    assert changed.status_code == 200, changed.text
    after = next(obj for obj in changed.json()["project"]["preview"]["objects"] if obj["id"] == house["id"])
    assert after["asset"]["materials"] == house["asset"]["materials"]
    params = after["asset"]["params"]
    assert (params["floors"], params["roof"], params["seed"]) == (4, "hip", 77)
    assert after["size"] == [width, height + 6, depth]


def test_update_and_move_object_commands_change_the_saved_object(client):
    project = _sample(client)
    target = _building(project)
    updated = _edit(
        client,
        project["id"],
        {
            "type": "update_object",
            "object_id": target["id"],
            "label": "Updated tower",
            "size": [20, 100, 20],
            "color": "#ffffff",
        },
        {
            "type": "move_object",
            "object_id": target["id"],
            "position": [100, 0, 100],
            "rotation_y": 1.25,
        },
    )

    assert updated.status_code == 200
    obj = next(
        obj for obj in updated.json()["project"]["preview"]["objects"] if obj["id"] == target["id"]
    )
    assert obj["label"] == "Updated tower"
    assert obj["position"] == [100, 0, 100]
    assert obj["rotation_y"] == 1.25
    assert obj["size"] == [20, 100, 20]
    assert obj["color"] == "#ffffff"
    assert obj["asset"]["materials"]["body"] == "#ffffff"

    rebuilt = client.post(f"/api/projects/{project['id']}/rebuild")
    assert rebuilt.status_code == 200
    recreated = next(
        obj for obj in rebuilt.json()["preview"]["objects"] if obj["id"] == target["id"]
    )
    assert recreated["label"] == "Updated tower"
    assert recreated["position"] == [100, 0, 100]
    assert recreated["rotation_y"] == 1.25
    assert recreated["size"] == [20, 100, 20]


def test_delete_objects_accepts_ids_and_kind_area_selectors(client):
    project = _sample(client)
    original_buildings = [obj for obj in project["preview"]["objects"] if obj["kind"] == "building"]
    by_id = _edit(
        client,
        project["id"],
        {"type": "delete_objects", "object_ids": [original_buildings[0]["id"]]},
    )
    assert by_id.status_code == 200
    remaining = [obj for obj in by_id.json()["project"]["preview"]["objects"] if obj["kind"] == "building"]
    assert len(remaining) == len(original_buildings) - 1

    by_selector = _edit(
        client,
        project["id"],
        {
            "type": "delete_objects",
            "kind": "building",
            "area": {"minimum": [-2000, -500, -2000], "maximum": [2000, 1000, 2000]},
        },
    )
    assert by_selector.status_code == 200
    assert not any(
        obj["kind"] == "building"
        for obj in by_selector.json()["project"]["preview"]["objects"]
    )


def test_lighting_terrain_and_object_edits_survive_rebuild(client):
    project = _sample(client)
    response = _edit(
        client,
        project["id"],
        {
            "type": "set_terrain",
            "preset": "valley",
            "size_m": 600,
            "relief_m": 80,
            "roughness": 0.3,
        },
        {"type": "set_lighting", "time_of_day": "day", "weather": "overcast", "fog": 0.2, "neon": False},
        {
            "type": "add_object",
            "kind": "building",
            "label": "Keepsake building",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
        },
    )
    assert response.status_code == 200
    edited = response.json()["project"]
    created = next(
        obj for obj in edited["preview"]["objects"] if obj["label"] == "Keepsake building"
    )
    assert edited["blueprint"]["terrain"]["size_m"] == 600
    assert edited["preview"]["lighting"]["time_of_day"] == "day"
    assert edited["preview"]["lighting"]["neon"] is False

    rebuilt = client.post(f"/api/projects/{project['id']}/rebuild")
    assert rebuilt.status_code == 200
    rebuilt_project = rebuilt.json()
    recreated = next(
        obj for obj in rebuilt_project["preview"]["objects"] if obj["id"] == created["id"]
    )
    assert recreated["label"] == "Keepsake building"
    assert rebuilt_project["blueprint"]["terrain"]["size_m"] == 600
    assert rebuilt_project["preview"]["lighting"]["time_of_day"] == "day"


def test_edit_batch_is_atomic_when_a_later_command_fails(client):
    project = _sample(client)
    before = client.get(f"/api/projects/{project['id']}").json()
    response = _edit(
        client,
        project["id"],
        {
            "type": "add_object",
            "kind": "building",
            "label": "Must not be saved",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
        },
        {"type": "move_object", "object_id": "missing-object", "position": [10, 0, 10]},
    )

    assert response.status_code == 422
    assert "not found" in response.json()["detail"]
    after = client.get(f"/api/projects/{project['id']}").json()
    assert after["preview"] == before["preview"]
    assert after["blueprint"] == before["blueprint"]
    assert after["scene_edits"] == before["scene_edits"]


def test_command_schema_limits_return_422_without_saving(client):
    project = _sample(client)
    invalid_batches = [
        [
            {"type": "set_lighting", "fog": 0.2}
            for _ in range(MAX_COMMANDS_PER_BATCH + 1)
        ],
        [{"type": "delete_objects", "object_ids": [f"obj-{index}" for index in range(MAX_SELECTED_OBJECTS + 1)]}],
        [
            {
                "type": "add_object",
                "kind": "building",
                "label": "Too wide",
                "position": [0, 0, 0],
                "size": [261, 10, 8],
            }
        ],
        [{"type": "set_terrain", "size_m": 50}],
        [
            {
                "type": "add_object",
                "kind": "building",
                "label": "Unknown units",
                "position": [0, 0, 0],
                "size": [8, "10 yards", 8],
            }
        ],
    ]
    before = client.get(f"/api/projects/{project['id']}").json()

    for commands in invalid_batches:
        response = _edit(client, project["id"], *commands)
        assert response.status_code == 422
        assert response.json().get("detail")
        after = client.get(f"/api/projects/{project['id']}").json()
        assert after["preview"] == before["preview"]
        assert after["blueprint"] == before["blueprint"]


def test_scene_object_budget_returns_422_without_saving(client):
    project = _sample(client)
    preview = copy.deepcopy(project["preview"])
    template = copy.deepcopy(next(obj for obj in preview["objects"] if obj["kind"] == "building"))
    preview["objects"] = [
        {
            **copy.deepcopy(template),
            "id": f"budget-{index}",
            "kind": "building",
            "category": "Buildings",
        }
        for index in range(MAX_SCENE_OBJECTS)
    ]
    store = client.app.state.store
    store.save_generation(
        project["id"],
        name=project["name"],
        prompt=project["prompt"],
        blueprint=project["blueprint"],
        plan=project["plan"],
        preview=preview,
        validation=project["validation"],
        engine=project["engine"],
        record_history=False,
    )
    before = client.get(f"/api/projects/{project['id']}").json()
    response = _edit(
        client,
        project["id"],
        {
            "type": "add_object",
            "kind": "building",
            "label": "Over budget",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
        },
    )

    assert response.status_code == 422
    assert str(MAX_SCENE_OBJECTS) in response.json()["detail"]
    after = client.get(f"/api/projects/{project['id']}").json()
    assert after["preview"] == before["preview"]


def test_saved_object_edit_limit_returns_422_without_saving(client):
    project = _sample(client)
    store = client.app.state.store
    saved_edits = [{"type": "delete_objects", "object_ids": []} for _ in range(MAX_PERSISTED_OBJECT_EDITS)]
    store.save_generation(
        project["id"],
        name=project["name"],
        prompt=project["prompt"],
        blueprint=project["blueprint"],
        plan=project["plan"],
        preview=project["preview"],
        validation=project["validation"],
        engine=project["engine"],
        record_history=False,
        scene_edits=saved_edits,
    )
    before = client.get(f"/api/projects/{project['id']}").json()
    target = _building(project)
    response = _edit(
        client,
        project["id"],
        {"type": "move_object", "object_id": target["id"], "position": [100, 0, 100]},
    )

    assert response.status_code == 422
    assert str(MAX_PERSISTED_OBJECT_EDITS) in response.json()["detail"]
    after = client.get(f"/api/projects/{project['id']}").json()
    assert after["preview"] == before["preview"]
    assert after["scene_edits"] == before["scene_edits"]


@pytest.mark.parametrize(
    "command",
    [
        {"type": "add_object", "kind": "building", "label": "Tower", "position": [2001, 0, 0], "size": [8, 10, 8]},
        {"type": "add_object", "kind": "building", "label": "Tower", "position": [0, -2001, 0], "size": [8, 10, 8]},
        {"type": "add_object", "kind": "building", "label": "Tower", "position": [0, 0, 0], "size": [0, 10, 8]},
        {"type": "add_object", "kind": "building", "label": "Tower", "position": [0, 0, 0], "size": [8, 261, 8]},
        {
            "type": "add_object",
            "kind": "building",
            "label": "Tower",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
            "rotation_y": 7,
        },
        {"type": "add_object", "kind": "building", "label": " ", "position": [0, 0, 0], "size": [8, 10, 8]},
        {"type": "add_object", "kind": "building", "label": "T" * 81, "position": [0, 0, 0], "size": [8, 10, 8]},
        {
            "type": "add_object",
            "kind": "building",
            "label": "Tree",
            "position": [0, 0, 0],
            "size": [8, 10, 8],
            "species": "pine",
        },
        {"type": "update_object", "object_id": " ", "label": "Tower"},
        {"type": "update_object", "object_id": "x" * 81, "label": "Tower"},
        {"type": "update_object", "object_id": "tower"},
        {"type": "delete_objects"},
        {"type": "delete_objects", "object_ids": ["same", "same"]},
        {"type": "delete_objects", "object_ids": ["one"], "kind": "building"},
        {"type": "delete_objects", "kind": "building", "area": {"minimum": [1, 0, 0], "maximum": [0, 0, 0]}},
        {"type": "set_lighting"},
        {"type": "set_lighting", "fog": -0.01},
        {"type": "set_lighting", "fog": 1.01},
        {"type": "set_terrain"},
        {"type": "set_terrain", "size_m": 99},
        {"type": "set_terrain", "size_m": 2001},
        {"type": "set_terrain", "relief_m": 3},
        {"type": "set_terrain", "relief_m": 451},
        {"type": "set_terrain", "water_coverage": 1.01},
        {"type": "set_terrain", "roughness": -0.01},
    ],
)
def test_command_fields_reject_values_outside_their_limits(command):
    with pytest.raises((SceneEditError, ValidationError)):
        batch = SceneEditBatch.model_validate({"commands": [command]})
        normalize_edit_units(batch, story_height_m=3.0)


def test_edit_unit_normalization_uses_the_configured_story_height():
    batch = SceneEditBatch.model_validate(
        {
            "commands": [
                {
                    "type": "add_object",
                    "kind": "building",
                    "label": "Story scale",
                    "position": [0, 0, 0],
                    "height": "3 stories",
                    "footprint": "20 by 30 ft",
                }
            ]
        }
    )
    normalized = normalize_edit_units(batch, story_height_m=2.5)
    assert normalized.commands[0].size == pytest.approx((6.096, 7.5, 9.144))
