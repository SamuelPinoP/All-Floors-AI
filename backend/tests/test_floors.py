"""A master and the maps under it: starting them, bringing them in, and working on after that (#354, #355)."""

import json
import sqlite3

import pytest

from app import world_file
from app.engines.blockout import build_preview
from app.engines.rivers import height_at
from app.schemas import EnvironmentBlueprint
from app.services import floors_chat
from app.services.scene_edits import SceneEditError

GREEN = {
    "name": "Green valley", "theme": "natural",
    "terrain": {"preset": "hills", "size_m": 420, "relief_m": 30, "water_coverage": 0, "seed": 11},
    "buildings": {"count": 0}, "roads": {"network": "none", "main_roads": 0}, "vegetation": {"count": 60},
}
VILLAGE = {
    "name": "Mill village", "theme": "natural",
    "terrain": {"preset": "flat", "size_m": 160, "relief_m": 8, "water_coverage": 0, "seed": 5},
    "buildings": {"count": 5, "style": "residential", "min_height_m": 6, "max_height_m": 9, "footprint_m": 9},
    "roads": {"network": "organic", "main_roads": 1, "width_m": 5}, "vegetation": {"count": 25},
}


@pytest.fixture(autouse=True)
def small_lands(monkeypatch):
    """Worlds on a coarse grid, each made once."""
    made: dict[str, str] = {}

    def build(blueprint):
        key = blueprint.model_dump_json()
        if key not in made:
            made[key] = json.dumps(build_preview(blueprint, resolution=65))
        return json.loads(made[key])

    monkeypatch.setattr("app.services.generation.build_preview", build)
    return build


@pytest.fixture()
def worlds(client, small_lands):
    def make(blueprint, name=None):
        store = client.app.state.store
        blueprint = EnvironmentBlueprint.model_validate(blueprint)
        project = store.create(name)
        return store.save_generation(
            project["id"], name=name or blueprint.name, prompt="", blueprint=blueprint.model_dump(), plan={},
            preview=small_lands(blueprint), validation={}, engine={"kind": "heuristic", "ai": False, "provider": "x"},
        )["id"]
    return make


def get(client, project_id):
    return client.get(f"/api/projects/{project_id}").json()


def maps(client, project_id):
    return client.get(f"/api/projects/{project_id}/maps").json()


def edit(client, project_id, *commands, status=200):
    response = client.post(f"/api/projects/{project_id}/edits", json={"commands": list(commands)})
    assert response.status_code == status, response.text
    return response.json()


def undo_to(client, project_id, cursor):
    response = client.post(f"/api/projects/{project_id}/edits/history/{cursor}")
    assert response.status_code == 200, response.text
    return response.json()


def start(client, master, how, x, z, size=160, status=201, **more):
    response = client.post(f"/api/projects/{master}/maps", json={
        "how": how, "place": {"x": x, "z": z, "size_m": size}, **more})
    assert response.status_code == status, response.text
    return response.json()


def bring(number, **more):
    return {"type": "bring_floor", "floor": number, **more}


def ground(world, x, z):
    terrain = world["preview"]["terrain"]
    return height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], x, z)


def things(world):
    return {obj["id"]: obj for obj in world["preview"]["objects"]}


@pytest.fixture()
def pair(client, worlds):
    """A master with a village under it that isn't in it yet."""
    master, village = worlds(GREEN), worlds(VILLAGE)
    start(client, master, "world", -90, 80, world_id=village)
    return master, village


def test_a_floor_stands_under_its_master_in_the_list(client, pair):
    master, village = pair
    listed = {item["id"]: item for item in client.get("/api/projects").json()["projects"]}
    assert (listed[village]["master_id"], listed[village]["place"]["number"]) == (master, 1)
    assert listed[master]["master_id"] is None
    # Asked from the floor or from the master, it's the same family.
    assert maps(client, village) == maps(client, master)
    # While the master is deleted, the floor stands by itself, and it goes back under it with an undo.
    client.delete(f"/api/projects/{master}")
    assert {item["id"]: item["master_id"] for item in client.get("/api/projects").json()["projects"]}[village] is None
    client.post(f"/api/projects/{master}/restore")
    assert maps(client, master)["floors"][0]["id"] == village


def test_bringing_a_floor_in_is_one_step_that_can_be_undone(client, pair):
    master, village = pair
    before = get(client, master)
    assert maps(client, master)["floors"][0]["state"] == "new"
    joined = edit(client, master, bring(1))["project"]
    houses = [obj for obj in joined["preview"]["objects"] if obj["kind"] == "building"]
    assert len(houses) == len([obj for obj in get(client, village)["preview"]["objects"] if obj["kind"] == "building"])
    assert all(obj["id"].startswith("f1_") for obj in houses)
    assert joined["preview"]["floors"][0]["name"] == "Mill village"
    assert maps(client, master)["floors"][0]["state"] == "in"
    # Nothing to do a second time.
    assert "already" in edit(client, master, bring(1), status=422)["detail"]
    undone = undo_to(client, master, 0)
    assert undone["preview"]["objects"] == before["preview"]["objects"]
    assert undone["preview"]["terrain"] == before["preview"]["terrain"]
    assert maps(client, master)["floors"][0]["state"] == "new"
    again = undo_to(client, master, 1)
    assert again["preview"]["objects"] == joined["preview"]["objects"]
    assert again["preview"]["terrain"] == joined["preview"]["terrain"]


def test_a_floor_comes_in_again_without_losing_what_was_changed_in_the_master(client, pair):
    master, village = pair
    joined = edit(client, master, bring(1))["project"]
    houses = [obj["id"] for obj in joined["preview"]["objects"] if obj["kind"] == "building"]
    mine, both = houses[0], houses[1]
    edit(client, master, {"type": "update_object", "object_id": mine, "color": "#aa3311"},
         {"type": "update_object", "object_id": both, "color": "#112233"},
         {"type": "add_object", "kind": "bench", "label": "My bench", "size": [2, 1, 1],
          "position": [150, ground(joined, 150, -150), -150]})
    # Work goes on in the floor: one of the same houses, another one, and something new.
    edit(client, village, {"type": "update_object", "object_id": both.removeprefix("f1_"), "color": "#ffffff"},
         {"type": "update_object", "object_id": houses[2].removeprefix("f1_"), "color": "#445566"},
         {"type": "delete_objects", "object_ids": [houses[3].removeprefix("f1_")]},
         {"type": "add_object", "kind": "crate", "label": "New crate", "position": [0, 0, 0], "size": [1, 1, 1]})
    assert maps(client, master)["floors"][0]["state"] == "changed"
    result = edit(client, master, bring(1))
    now, change = things(result["project"]), result["changes"][0]
    assert (change["added"], change["changed"], change["removed"], change["kept"]) == (1, 2, 1, [both])
    assert now[mine]["color"] == "#aa3311" and now[both]["color"] == "#112233"
    assert now[houses[2]]["color"] == "#445566" and houses[3] not in now
    assert any(obj["label"] == "New crate" for obj in now.values())
    assert any(obj["label"] == "My bench" for obj in now.values())
    assert maps(client, master)["floors"][0]["state"] == "in"
    # The floor's own version, when that is what they want.
    theirs = things(edit(client, master, bring(1, theirs=True))["project"])
    assert theirs[both]["color"] == "#ffffff" and theirs[mine]["color"] != "#aa3311"
    assert any(obj["label"] == "My bench" for obj in theirs.values())
    # And back again, one step at a time.
    assert things(undo_to(client, master, 3))[both]["color"] == "#112233"
    assert mine in things(undo_to(client, master, 1)) and houses[3] in things(get(client, master))


def test_a_spell_made_on_a_floor_comes_into_the_master_and_a_changed_one_stays(client, pair):
    master, floor = pair
    edit(client, master, {"type": "set_spell", "spell": {"id": "bolt", "element": "lightning", "key": "q"}})
    made = edit(client, floor, {"type": "set_spell", "spell": {"id": "ice", "element": "ice", "key": "q", "count": 20}})

    def spells():
        return {spell["id"]: (spell["key"], spell["count"]) for spell in get(client, master)["preview"]["spells"]}

    edit(client, master, bring(1))
    assert spells() == {"bolt": ("q", 3), "f1_ice": ("r", 20)}  # Q is the master's own
    edit(client, master, {"type": "set_spell", "spell": {"id": "f1_ice", "element": "ice", "key": "f", "count": 30}})
    fire = {"id": "fire", "element": "fire", "key": "c", "count": 5}
    edit(client, floor, {"type": "set_spell", "spell": fire})
    done = edit(client, master, bring(1))["project"]
    assert spells() == {"bolt": ("q", 3), "f1_ice": ("f", 30), "f1_fire": ("c", 5)}
    undo_to(client, master, done["edit_history"]["cursor"] - 1)
    assert spells() == {"bolt": ("q", 3), "f1_ice": ("f", 30)}
    edit(client, master, {"type": "take_out_floor", "floor": 1})
    assert spells() == {"bolt": ("q", 3)}
    assert made["project"]["preview"]["spells"][0]["id"] == "ice"


def test_a_floor_that_moves_takes_along_what_was_put_on_it(client, pair):
    master, village = pair
    joined = edit(client, master, bring(1))["project"]
    y = ground(joined, -90, 80)
    added = edit(client, master, {"type": "add_object", "kind": "crate", "label": "Box", "position": [-90, y, 80],
                                  "size": [1, 1, 1]})
    box = added["changes"][0]["object_id"]
    moved = client.put(f"/api/projects/{village}/place", json={"x": 90, "z": -80, "size_m": 160, "turn": 1})
    assert moved.status_code == 200 and maps(client, master)["floors"][0]["state"] == "changed"
    result = edit(client, master, bring(1))
    assert result["changes"][0]["moved"]
    world = result["project"]
    x, y, z = things(world)[box]["position"]
    assert (x, z) == (90, -80) and abs(y - ground(world, x, z)) < 0.05
    # The land it lay on before is the master's own again.
    first = undo_to(client, master, 0)
    assert abs(ground(first, -90, 80) - ground(world, -90, 80)) < 0.02


def test_taking_a_floor_out_brings_the_land_back(client, pair):
    master, _ = pair
    before = get(client, master)
    joined = edit(client, master, bring(1))["project"]
    house = next(obj["id"] for obj in joined["preview"]["objects"] if obj["kind"] == "building")
    edit(client, master, {"type": "update_object", "object_id": house, "color": "#aa3311"})
    out = edit(client, master, {"type": "take_out_floor", "floor": 1})["project"]
    assert out["preview"]["objects"] == before["preview"]["objects"]
    assert "floors" not in out["preview"]
    assert maps(client, master)["floors"][0]["state"] == "new"
    # What was changed on it went with it.
    assert things(edit(client, master, bring(1))["project"])[house]["color"] != "#aa3311"


def test_two_floors_side_by_side_and_one_from_the_land(client, pair):
    master, _ = pair
    assert "cover each other" in start(client, master, "land", 0, 80, status=422)["detail"]
    assert "past the edge" in start(client, master, "land", 160, 80, status=422)["detail"]
    floor = start(client, master, "land", 90, -90)
    assert floor["name"] == "Floor 2" and floor["place"]["number"] == 2
    here = get(client, master)
    # It starts as the land that is there, with what stands on it.
    for x, z in ((0, 0), (40, -30), (-70, 60)):
        assert abs(ground(floor, x, z) - ground(here, 90 + x, -90 + z)) < 0.2
    inside = [obj for obj in here["preview"]["objects"]
              if abs(obj["position"][0] - 90) < 78 and abs(obj["position"][2] + 90) < 78]
    assert len(floor["preview"]["objects"]) >= len(inside)
    # Untouched, it changes nothing that anyone could see.
    joined = edit(client, master, bring(2))["project"]
    for x, z in ((90, -90), (20, -90), (90, -160), (12, -20)):
        assert abs(ground(joined, x, z) - ground(here, x, z)) < 0.4
    both = edit(client, master, bring(1))["project"]
    assert [item["number"] for item in both["preview"]["floors"]] == [1, 2]
    # It can be worked on, and made again from its own beginning.
    edit(client, floor["id"], {"type": "add_object", "kind": "bench", "label": "Bench", "position": [0, 0, 0],
                               "size": [2, 1, 1]})
    assert client.post(f"/api/projects/{floor['id']}/rebuild").status_code == 200
    assert len(undo_to(client, floor["id"], 0)["preview"]["objects"]) == len(floor["preview"]["objects"])


def test_an_empty_floor_gets_its_world_from_words_at_the_size_of_its_place(client, pair):
    master, _ = pair
    floor = start(client, master, "words", 90, -90, 180, name="Snowy hills")
    assert floor["preview"] is None and maps(client, master)["floors"][1]["state"] == "empty"
    assert "still empty" in edit(client, master, bring(2), status=422)["detail"]
    made = client.post(f"/api/projects/{floor['id']}/blueprint", json={"prompt": "Snowy hills with pines, 2 km wide"})
    assert made.status_code == 200, made.text
    assert made.json()["preview"]["terrain"]["size_m"] == 180
    assert made.json()["place"]["number"] == 2
    assert "keeps its size" in edit(client, floor["id"], {"type": "set_terrain", "size_m": 400}, status=422)["detail"]
    assert "wouldn't fit" in edit(client, master, {"type": "set_terrain", "size_m": 200}, status=422)["detail"]


def test_who_can_be_under_whom(client, pair, worlds):
    master, village = pair
    other = worlds(GREEN, "Another")
    assert "can't hold maps" in start(client, village, "land", 0, 0, 100, status=422)["detail"]
    assert "under another world already" in start(client, other, "world", 0, 0, world_id=village, status=422)["detail"]
    assert "maps of its own" in start(client, other, "world", 0, 0, world_id=master, status=422)["detail"]
    # A map can leave. What it brought in stays, and can still be taken out.
    edit(client, master, bring(1))
    assert client.delete(f"/api/projects/{village}/place").json()["master_id"] is None
    assert maps(client, master)["floors"][0]["state"] == "kept"
    edit(client, master, {"type": "take_out_floor", "floor": 1})
    assert maps(client, master)["floors"] == []


def test_a_copy_of_a_master_has_maps_of_its_own(client, pair):
    master, village = pair
    edit(client, master, bring(1))
    copy = client.post(f"/api/projects/{master}/duplicate").json()
    floors = maps(client, copy["id"])["floors"]
    assert len(floors) == 1 and floors[0]["id"] != village and floors[0]["state"] == "in"
    edit(client, floors[0]["id"], {"type": "set_wind", "wind": {"direction": 10, "strength": 1, "speed": 1, "time": 0}})
    assert maps(client, copy["id"])["floors"][0]["state"] == "in"  # Wind belongs to the master's sky.
    single = client.post(f"/api/projects/{village}/duplicate").json()
    assert single["master_id"] is None


def test_versions_that_nothing_needs_go_at_the_next_start(client, pair):
    master, village = pair
    store = client.app.state.store
    edit(client, master, bring(1))
    edit(client, village, {"type": "add_object", "kind": "crate", "label": "Crate", "position": [0, 0, 0],
                           "size": [1, 1, 1]})
    edit(client, master, bring(1))
    store.init()
    with store._connect() as con:
        assert con.execute("SELECT COUNT(*) FROM floor_versions").fetchone()[0] == 2  # Both can be undone to.
    undo_to(client, master, 1)
    edit(client, master, {"type": "set_lighting", "fog": 0.4})
    store.init()
    with store._connect() as con:
        assert con.execute("SELECT COUNT(*) FROM floor_versions").fetchone()[0] == 1
    assert client.post(f"/api/projects/{master}/rebuild").status_code == 200


def say(client, project_id, message):
    response = client.post(f"/api/projects/{project_id}/chat/edits", json={"message": message})
    assert response.status_code == 200, response.text
    return response.json()


def test_a_sentence_brings_a_floor_in_and_takes_it_out(client, pair):
    master, village = pair
    said = say(client, master, "Bring floor 1 into the master")
    assert said["reply"].startswith("Mill village is in the master now, with ")
    assert said["edited_at"] and maps(client, master)["floors"][0]["state"] == "in"
    assert say(client, master, "bring everything in")["reply"] == "Every floor is in the master already, just as it is."
    # On the floor, the same words change the master, and the person stays on the floor.
    edit(client, village, {"type": "add_object", "kind": "bench", "label": "Mill bench", "position": [3, 0, 3],
                           "size": [2, 1, 0.7]})
    said = say(client, village, "update this floor in the master")
    assert said["reply"] == "Mill village is up to date in the master: 1 new."
    assert (said["project"]["id"], said["changes"], said["edited_at"]) == (village, [], None)
    assert "Mill bench" in {obj["label"] for obj in get(client, master)["preview"]["objects"]}
    said = say(client, master, "Take the mill village out of the master.")
    assert "is out of the master" in said["reply"] and maps(client, master)["floors"][0]["state"] == "new"
    assert say(client, master, "Bring floor 7 into the master")["reply"] == "There is no floor 7 under Green valley."


@pytest.mark.parametrize(("words", "commands"), [
    ("bring floor 1 into the master", ["+1"]), ("Please bring floor two into Green Country", ["+2"]),
    ("Can you bring the canyon into the big map?", ["+2"]), ("merge floor 1 and floor 2", ["+1", "+2"]),
    ("Merge floors 1 and 2 into the master terrain", ["+1", "+2"]), ("merge both maps into one", None),
    ("bring all the floors into the master", ["+1", "+2"]), ("bring in Mill Village", ["+1"]),
    ("combine Mill Village with Red Canyon", None), ("add Red Canyon to the master", ["+2"]),
    ("update the master with floor 2", ["+2"]), ("take floor 1 out", ["-1"]),
    ("remove Red Canyon from the master", ["-2"]), ("bring a bench in", None), ("add two trees", None),
    ("put a village by the lake", None), ("take the bench out", None), ("make the village bigger", None),
])
def test_what_a_sentence_means(words, commands):
    family = {"master": {"id": "m", "name": "Green Country"}, "floors": [
        {"id": "a", "number": 1, "name": "Mill Village", "state": "changed"},
        {"id": "b", "number": 2, "name": "Red Canyon", "state": "changed"}]}
    found = floors_chat.read(words, family, "m")
    signs = {"bring_floor": "+", "take_out_floor": "-"}
    assert (found and [signs[item["type"]] + str(item["floor"]) for item in found]) == commands


def together(client, *worlds, size=600, words="Green hills with a river", name="Two lands"):
    lying = [{"id": name, "x": x, "z": z} for name, x, z in worlds]
    response = client.post("/api/worlds/together/stream",
                           json={"name": name, "words": words, "size_m": size, "worlds": lying})
    if response.is_error:
        return {"event": "error", "message": response.text}
    return json.loads(response.text.strip().split("data: ")[-1])


def test_two_saved_worlds_become_one(client, worlds):
    village, meadow = worlds(VILLAGE), worlds(GREEN | {"terrain": GREEN["terrain"] | {"size_m": 200}}, "Meadow")
    before = [get(client, item)["preview"] for item in (village, meadow)]
    done = together(client, (village, -120, 0), (meadow, 110, 0))
    assert done["event"] == "result"
    master = done["project"]
    assert (master["name"], master["preview"]["terrain"]["size_m"]) == ("Two lands", 600)
    assert [floor["name"] for floor in master["preview"]["floors"]] == ["Mill village", "Meadow"]
    assert {floor["state"] for floor in maps(client, master["id"])["floors"]} == {"in"}
    assert [get(client, item)["preview"] for item in (village, meadow)] == before
    # A world that lies in a master already can't go into another one.
    assert "under another world already" in together(client, (village, -120, 0), (meadow, 110, 0))["message"]


def test_nothing_half_done_stays_when_two_worlds_do_not_fit(client, worlds, monkeypatch):
    village, meadow = worlds(VILLAGE), worlds(GREEN | {"terrain": GREEN["terrain"] | {"size_m": 200}}, "Meadow")
    count = len(client.get("/api/projects").json()["projects"])
    assert "cover each other" in together(client, (village, 0, 0), (meadow, 110, 0))["message"]
    assert "doesn't fit there" in together(client, (village, -300, 0), (meadow, 110, 0))["message"]

    def broken(*_):
        raise SceneEditError("The lands don't meet.")

    monkeypatch.setattr("app.services.floors.join", broken)
    failed = together(client, (village, -120, 0), (meadow, 110, 0))
    assert failed == {"event": "error", "message": "The lands don't meet."}
    left = client.get("/api/projects").json()["projects"]
    assert len(left) == count and all(item["master_id"] is None for item in left)


def test_a_world_file_holds_a_master_with_its_floors(client, pair):
    master, village = pair
    start(client, master, "land", 110, -100, name="Old woods")
    edit(client, master, bring(1), bring(2))
    house = next(item for item in things(get(client, master)).values() if item["kind"] == "building")
    edit(client, master, {"type": "update_object", "object_id": house["id"], "color": "#ff0000"})
    # The village goes on, so the version in the master is an older one.
    edit(client, village, {"type": "add_object", "kind": "bench", "label": "Mill bench", "position": [3, 0, 3],
                           "size": [2, 1, 0.7]})
    before = get(client, master)
    file = client.get(f"/api/projects/{master}/world")
    assert file.status_code == 200
    # On another PC nothing of it is known.
    with sqlite3.connect(client.app.state.store.db_path) as con:
        con.execute("DELETE FROM floor_versions")
    opened = client.post("/api/worlds", content=file.content)
    assert opened.status_code == 201, opened.text
    copy = opened.json()
    assert copy["preview"]["objects"] == before["preview"]["objects"]
    assert copy["preview"]["terrain"]["heights"] == before["preview"]["terrain"]["heights"]
    family = maps(client, copy["id"])["floors"]
    assert [(item["name"], item["state"]) for item in family] == [("Mill village", "changed"), ("Old woods", "in")]
    assert village not in {item["id"] for item in family}
    # Undo, redo and going on work as they did.
    undo_to(client, copy["id"], 1)
    again = undo_to(client, copy["id"], 2)
    assert things(again)[house["id"]]["color"] == "#ff0000"
    updated = edit(client, copy["id"], bring(1))["project"]
    assert "Mill bench" in {obj["label"] for obj in updated["preview"]["objects"]}
    assert things(updated)[house["id"]]["color"] == "#ff0000"


def test_a_master_whose_floors_are_missing_from_the_file_still_opens(client, pair):
    master, _village = pair
    edit(client, master, bring(1))
    alone = world_file.write_world(get(client, master))
    copy = client.post("/api/worlds", content=alone).json()
    assert len(copy["preview"]["objects"]) == len(get(client, master)["preview"]["objects"])
    assert copy["scene_edits"] == [] and maps(client, copy["id"])["floors"] == []
    edit(client, copy["id"], {"type": "add_object", "kind": "bench", "label": "Bench", "position": [3, 0, 3],
                              "size": [2, 1, 0.7]})
