import math
import random

import pytest
from pydantic import ValidationError

from app.engines import layout, people
from app.engines.blockout import build_preview
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.scene_edits import SceneEditBatch, SceneEditError, apply_object_commands, normalize_edit_units

VILLAGE = "Create a small village in green hills on a clear day with 8 cottages, a lake and a road."


def _plan(prompt: str) -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))


@pytest.fixture(scope="module")
def village():
    plan = _plan(VILLAGE)
    return plan, build_preview(plan, resolution=65)


def _people(preview):
    return [obj for obj in preview["objects"] if obj["kind"] == "person"]


@pytest.mark.parametrize(
    ("prompt", "count"),
    [
        (VILLAGE, 12),
        (VILLAGE + " No people.", 0),
        ("An abandoned village with 8 cottages.", 0),
        ("A village with 8 cottages and 20 people.", 20),
        ("A village with 8 cottages and a guard.", 12),
        ("A busy market town with crowds of people.", 40),
        ("A desert canyon with a river.", 0),
        ("A mountain meadow with a few hikers.", 5),
    ],
)
def test_a_prompt_decides_how_many_people_there_are(prompt: str, count: int) -> None:
    assert _plan(prompt).people.count == count


def test_the_model_plans_people_and_the_prompt_wins() -> None:
    raw = {"theme": "natural", "buildings": {"count": 8, "style": "residential"}, "people": {"count": 12}}
    assert normalize_blueprint(raw, VILLAGE)[0]["people"] == {"count": 12}
    assert normalize_blueprint(raw, VILLAGE + " No villagers.")[0]["people"] == {"count": 0}
    assert normalize_blueprint(raw, "A village with 25 villagers.")[0]["people"] == {"count": 25}
    assert normalize_blueprint({"theme": "natural"}, VILLAGE)[0]["people"]["count"] > 0


def test_villagers_stand_on_open_ground_and_no_two_look_the_same(village) -> None:
    plan, preview = village
    folk = _people(preview)
    assert len(folk) == plan.people.count
    looks = {
        (p["person"]["body"], p["person"]["hairstyle"], p["person"]["hat"], p["person"]["top"], p["color"])
        for p in folk
    }
    assert len(looks) == len(folk) and len({p["label"] for p in folk}) == len(folk)
    lanes = layout.Lanes(preview["roads"])
    solid = [obj for obj in preview["objects"] if obj["kind"] not in ("person", "tree")]
    for one in folk:
        people.Person.model_validate(one["person"])
        x, _, z = one["position"]
        assert 1.0 <= one["size"][1] <= 1.95
        assert people.on_foot(lanes.gap(x, z))
        for obj in solid:
            rect = layout.Rect(
                obj["position"][0], obj["position"][2], obj["size"][0], obj["size"][2], obj["rotation_y"]
            )
            assert rect.distance(x, z) > 0.3
    for i, one in enumerate(folk):
        for other in folk[i + 1 :]:
            assert math.dist(one["position"][::2], other["position"][::2]) > 0.9


def test_worlds_saved_before_people_stay_as_they_were(village) -> None:
    plan, preview = village
    old = plan.model_dump()
    del old["people"]
    again = build_preview(EnvironmentBlueprint.model_validate(old), resolution=65)
    assert not _people(again)
    assert again["objects"] == [obj for obj in preview["objects"] if obj["kind"] != "person"]


def test_clothes_suit_the_place() -> None:
    cold = people.wardrobe(_plan("A snowy village with 8 cabins."))
    tops = {people.new_person(random.Random(seed), cold)[0].top for seed in range(40)}
    assert tops <= {"coat", "jacket"}
    children = [people.new_person(random.Random(seed), cold, age="child") for seed in range(40)]
    assert all(person.beard == "none" and height < 1.5 for person, height in children)


def _edit(village, *commands, preview=None):
    plan, first = village
    batch = normalize_edit_units(SceneEditBatch.model_validate({"commands": list(commands)}), 3.0)
    return apply_object_commands(plan, preview or first, batch.commands)


def test_a_person_can_be_added_recoloured_dressed_resized_and_copied(village) -> None:
    preview, _, changes = _edit(
        village, {"type": "add_object", "kind": "person", "label": "Person", "position": [0, 0, 0]}
    )
    new = preview["objects"][-1]
    assert new["kind"] == "person" and new["label"] not in ("Person", *(p["label"] for p in _people(village[1])))
    ref = {"type": "update_object", "object_id": changes[0]["object_id"]}
    preview, *_ = _edit(village, {**ref, "color": "#112233"}, preview=preview)
    assert preview["objects"][-1]["person"]["jacket"] == preview["objects"][-1]["color"] == "#112233"
    look = {**new["person"], "top": "coat", "jacket": "#445566"}
    preview, *_ = _edit(village, {**ref, "person": look}, {**ref, "height": 2}, preview=preview)
    dressed = preview["objects"][-1]
    assert dressed["person"]["top"] == "coat" and dressed["color"] == "#445566" and dressed["size"] == [0.64, 2.0, 0.44]
    preview, *_ = _edit(
        village, {"type": "duplicate_object", "object_id": new["id"], "position": [3, 0, 0]}, preview=preview
    )
    twin = preview["objects"][-1]
    # A copy wears the same clothes and is somebody else.
    assert twin["person"] | {"face": 0} == dressed["person"] | {"face": 0}
    assert twin["person"]["face"] != dressed["person"]["face"] and twin["label"] != new["label"]
    with pytest.raises(SceneEditError, match="0.5 to 3"):
        _edit(village, {**ref, "height": 9}, preview=preview)
    with pytest.raises(SceneEditError, match="clothes"):
        _edit(
            village,
            {"type": "update_object", "object_id": preview["objects"][0]["id"], "person": look},
            preview=preview,
        )


def test_a_route_is_saved_with_the_person_and_wild_numbers_are_refused(village) -> None:
    _, preview = village
    look = next(obj["person"] for obj in preview["objects"] if obj["kind"] == "person")
    walker = people.Person.model_validate(look | {"doing": "walk", "route": [[1, 2], [3.5, 4]], "route_ends": "round"})
    assert walker.model_dump(mode="json")["route"] == [[1.0, 2.0], [3.5, 4.0]]
    for route in ([[1, float("inf")]], [[1, 2, 3]], [[0, 0]] * 25):
        with pytest.raises(ValidationError):
            people.Person.model_validate(look | {"route": route})


def test_some_villagers_stroll(village) -> None:
    _, preview = village
    doing = [obj["person"]["doing"] for obj in preview["objects"] if obj["kind"] == "person"]
    assert "stroll" in doing


@pytest.mark.parametrize("seed", [3, 77, 1234])
def test_nobody_in_a_village_dresses_like_somebody_else(seed):
    plan = _plan(VILLAGE)
    plan.terrain.seed = seed
    worn = [
        (p["person"]["body"], p["person"]["top"], p["person"]["jacket"])
        for p in _people(build_preview(plan, resolution=65))
    ]
    assert len(worn) == 12 and len(set(worn)) == 12
