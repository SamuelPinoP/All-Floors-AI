"""What objects do in Play: checked, saved, undone and kept in world files (#198)."""

import json

import pytest
from pydantic import ValidationError

from app.llm.edit_prompts import EDIT_RESPONSE_SCHEMA
from app.services.parts import MAX_RULES, Behaviour, Parts, behaviour
from app.services.pieces import PIECES
from app.world_file import WorldFileError, read_world, write_world

LAMP = {"light": {"on": False}, "rules": [{"when": "near", "within": 6, "do": [{"act": "light_on"}]}]}


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    return client, client.get(f"/api/projects/{project['id']}").json()


def edit(client, project, *commands, status=200):
    response = client.post(f"/api/projects/{project['id']}/edits", json={"commands": list(commands)})
    assert response.status_code == status, response.text
    return response.json()["project"] if status == 200 else response.json()


def of_kind(project, *kinds):
    return next(item for item in project["preview"]["objects"] if item["kind"] in kinds)


def test_parts_are_saved_undone_and_rebuilt(world):
    client, project = world
    house = of_kind(project, "building")["id"]
    made = edit(client, project, {"type": "set_parts", "object_ids": [house], "parts": LAMP})
    find = lambda item: next(obj for obj in item["preview"]["objects"] if obj["id"] == house)  # noqa: E731
    saved = find(made)["parts"]
    assert saved["light"] == {"color": "#ffd49a", "reach": 12, "power": 1, "on": False}
    assert saved["rules"][0]["do"] == [{"act": "light_on", "after": 0}]
    assert find(client.post(f"/api/projects/{project['id']}/rebuild").json())["parts"] == saved
    undone = client.post(f"/api/projects/{project['id']}/edits/history/0")
    assert undone.status_code == 200, undone.text
    assert "parts" not in find(undone.json())
    again = client.post(f"/api/projects/{project['id']}/edits/history/1")
    assert find(again.json())["parts"] == saved
    cleared = edit(client, project, {"type": "set_parts", "object_ids": [house], "parts": None})
    assert "parts" not in find(cleared)


@pytest.mark.parametrize("name", [name for name in Behaviour.__args__ if name != "none"])
def test_every_ready_made_set_fits(world, name):
    client, project = world
    objects = [item for item in project["preview"]["objects"] if item["kind"] == "building"][:2]
    first, second = (item["id"] for item in objects)
    if name == "enemy":  # Only what can walk and strike can be one.
        project = edit(client, project, {"type": "add_asset_instance", "asset_id": "piece_stone_golem",
                                         "position": [0, 0, 0]})
        first = project["preview"]["objects"][-1]["id"]
    made = edit(client, project,
                {"type": "give_behaviour", "behaviour": name, "object_ids": [first], "target": second})
    parts = next(item for item in made["preview"]["objects"] if item["id"] == first)["parts"]
    assert Parts.model_validate(parts).saved() == parts
    assert behaviour("none", [1, 1, 1]) is None


def test_plants_stay_where_they_grow(world):
    client, project = world
    tree = of_kind(project, "tree")
    give = {"type": "give_behaviour", "object_ids": [tree["id"]]}
    assert "can't move" in json.dumps(edit(client, project, give | {"behaviour": "door"}, status=422))
    edit(client, project, give | {"behaviour": "speaks", "text": "I'm a tree."})


def test_a_rule_names_only_what_is_there(world):
    client, project = world
    house = of_kind(project, "building")["id"]
    rules = [{"when": "use", "do": [{"act": "open", "object": "nothing"}]}]
    said = edit(client, project, {"type": "set_parts", "object_ids": [house], "parts": {"rules": rules}}, status=422)
    assert "isn't in this world" in json.dumps(said)


@pytest.mark.parametrize("parts", [
    {"motion": {"way": "slide"}},
    {"motion": {"way": "fly", "by": [1, 0, 0]}},
    {"motion": {"way": "spin", "seconds": 0}},
    {"light": {"color": "red"}},
    {"rules": [{"when": "signal", "do": [{"act": "say", "text": "Hi"}]}]},
    {"rules": [{"when": "near", "do": [{"act": "say"}]}]},
    {"rules": [{"when": "near", "do": []}]},
    {"rules": [{"when": "near", "do": [{"act": "play"}]}]},
    {"rules": [{"when": "near", "do": [{"act": "play", "sound": "https://example.com/a.mp3"}]}]},
    {"sound": {"name": "shouting"}},
    {"rules": [{"when": "near", "do": [{"act": "eval", "text": "alert(1)"}]}]},
    {"rules": [{"when": "start", "do": [{"act": "win"}]}] * (MAX_RULES + 1)},
    {"script": "fetch('https://example.com')"},
])
def test_only_known_parts_are_taken(parts):
    with pytest.raises(ValidationError):
        Parts.model_validate(parts)


def test_a_sound_goes_beside_what_a_thing_does(world):
    client, project = world
    house = of_kind(project, "building")
    find = lambda item: next(obj for obj in item["preview"]["objects"] if obj["id"] == house["id"])  # noqa: E731
    give = {"type": "give_behaviour", "object_ids": [house["id"]]}
    door = find(edit(client, project, give | {"behaviour": "door"}))["parts"]
    made = find(edit(client, project, give | {"behaviour": "sounds", "text": "an old engine"}))["parts"]
    assert made["sound"]["name"] == "machine" and made["motion"] == door["motion"] and made["rules"] == door["rules"]
    said = client.post(f"/api/projects/{project['id']}/chat/edits",
                       json={"message": f"Make {house['label']} sound like a fountain"})
    assert said.status_code == 200, said.text
    assert find(said.json()["project"])["parts"]["sound"]["name"] == "fountain"
    assert "sound" in said.json()["reply"]
    # A tree may rustle, though it can't move.
    tree = of_kind(project, "tree")["id"]
    edit(client, project, {"type": "give_behaviour", "object_ids": [tree], "behaviour": "sounds", "text": "leaves"})
    unknown = edit(client, project, give | {"behaviour": "sounds", "text": "a dog"}, status=422)
    assert "I know the sound of" in json.dumps(unknown)


def test_a_world_file_keeps_the_parts(world):
    client, project = world
    house = of_kind(project, "building")["id"]
    made = edit(client, project, {"type": "set_parts", "object_ids": [house], "parts": LAMP})
    opened, _ = read_world(write_world(made))
    assert opened["preview"]["objects"] == made["preview"]["objects"]
    broken = json.loads(json.dumps(made))
    next(obj for obj in broken["preview"]["objects"] if obj["id"] == house)["parts"] = {
        "light": {"reach": "far", "later": 1}}
    with pytest.raises(WorldFileError, match="reach"):
        read_world(write_world(broken))


@pytest.mark.parametrize(("message", "kind", "count"), [
    ("Add a door", "door", 1), ("Add five coins.", "coin", 5), ("place 2 lifts", "platform", 2),
    ("Add a moving platform", "platform", 1), ("Add a finish flag", "flag", 1),
    ('Add a sign that says "Mind the gap"', "signpost", 1), ("add a button", "button", 1),
])
def test_the_chat_adds_things_for_a_game(world, message, kind, count):
    client, project = world
    before = {item["id"] for item in project["preview"]["objects"]}
    said = client.post(f"/api/projects/{project['id']}/chat/edits", json={"message": message})
    assert said.status_code == 200, said.text
    new = [item for item in said.json()["project"]["preview"]["objects"] if item["id"] not in before]
    assert [item.get("prop_kind") for item in new] == [kind] * count
    assert all(item["parts"] for item in new)
    if kind == "signpost":
        assert new[0]["label"] == "Mind the gap" and new[0]["parts"]["rules"][0]["do"][0]["text"] == "Mind the gap"


@pytest.mark.parametrize(("message", "act"), [
    ("Make the old crate open when I come near", "open"), ("Make it a lift", "open"),
    ("make the old crate say Hello, stranger!", "say"), ('Have it say "Hi"', "say"),
    ("Make it the finish", "win"), ("Make the old crate dangerous", "send_player"),
    ("Make it light up when the player comes near", "light_on"),
    ("make the old crate a button that opens the lift", "toggle"),
])
def test_the_chat_says_what_things_do(world, message, act):
    client, project = world
    made = edit(client, project, *({"type": "add_object", "kind": kind, "label": label, "size": [1, 1, 1],
                                    "position": [x, 0, 0], "behaviour": does}
                                   for x, kind, label, does in ((0, "crate", "Old crate", None),
                                                                (9, "platform", "Lift", "lift"))))
    crate = next(item for item in made["preview"]["objects"] if item["label"] == "Old crate")
    said = client.post(f"/api/projects/{project['id']}/chat/edits",
                       json={"message": message, "selected_object_id": crate["id"]}).json()
    parts = next(item for item in said["project"]["preview"]["objects"] if item["id"] == crate["id"])["parts"]
    assert act in {action["act"] for rule in parts["rules"] for action in rule["do"]}


def test_the_chat_can_mean_many_and_take_it_back(world):
    client, project = world
    chat = f"/api/projects/{project['id']}/chat/edits"
    client.post(chat, json={"message": "Add three coins"})
    spun = client.post(chat, json={"message": "Make all the coins move back and forth"}).json()
    coins = [item for item in spun["project"]["preview"]["objects"] if item.get("prop_kind") == "coin"]
    assert len(coins) == 3 and all(item["parts"]["motion"]["way"] == "slide" for item in coins)
    still = client.post(chat, json={"message": "Stop the coins from moving"}).json()["project"]
    assert not any(item.get("parts") for item in still["preview"]["objects"])


def test_a_button_works_the_nearest_thing_that_can_do_something(world):
    client, project = world
    pieces = [{"type": "add_asset_instance", "asset_id": f"piece_{name}", "position": [x, 0, 0]}
              for name, x in (("lift", 30), ("lamp", 6), ("button", 0))]
    made = edit(client, project, *pieces, {"type": "add_object", "kind": "button", "label": "Second",
                                           "position": [1, 0, 0], "size": [0.6, 1, 0.6]})
    by_label = {item["label"]: item for item in made["preview"]["objects"]}
    assert by_label["Second"]["parts"]["rules"][0]["do"][0] == {
        "act": "light_toggle", "object": by_label["Night lamp"]["id"], "after": 0}


def test_every_piece_can_be_seen_and_placed(world):
    client, project = world
    pieces = [item for item in client.get("/api/starters").json()["starters"]
              if item["group"] in ("For games", "Creatures", "Made of iron")]
    assert {item["id"] for item in pieces} == set(PIECES)
    # One message takes 50 commands.
    for some in (pieces[:40], pieces[40:]):
        made = edit(client, project, *({"type": "add_asset_instance", "asset_id": item["id"], "position": [0, 0, 0]}
                                       for item in some))
    rebuilt = client.post(f"/api/projects/{project['id']}/rebuild").json()
    keep = lambda item: {obj["id"]: obj.get("parts") for obj in item["preview"]["objects"]}  # noqa: E731
    assert keep(rebuilt) == keep(made)


def test_the_local_model_only_picks_ready_made_behaviours():
    schema = json.dumps(EDIT_RESPONSE_SCHEMA)
    assert "give_behaviour" in schema and "set_parts" not in schema


def test_things_copied_together_work_together(world):
    client, project = world
    made = edit(client, project,
                {"type": "add_asset_instance", "asset_id": "piece_door", "position": [0, 0, 0]},
                {"type": "add_asset_instance", "asset_id": "piece_button", "position": [3, 0, 0]})
    door, button = (item["id"] for item in made["preview"]["objects"][-2:])
    target = lambda item: item["parts"]["rules"][0]["do"][0]["object"]  # noqa: E731
    copied = edit(client, project, *({"type": "duplicate_object", "object_id": item, "position": [x, 0, 9]}
                                     for x, item in ((0, door), (3, button))))
    new_door, new_button = copied["preview"]["objects"][-2:]
    assert target(new_button) == new_door["id"]
    # A copy by itself goes on working the same door. In another world there is none.
    alone = edit(client, project, {"type": "duplicate_object", "object_id": button, "position": [6, 0, 9]})
    assert target(alone["preview"]["objects"][-1]) == door
    other = client.post("/api/projects", json={"name": "Another"}).json()["id"]
    client.post(f"/api/projects/{other}/blueprint", json={"prompt": "A 200 m meadow with 2 cottages."})
    pasted = edit(client, {"id": other}, {"type": "duplicate_object", "object_id": button, "position": [0, 0, 0],
                                          "from_project": project["id"]})
    assert "parts" not in pasted["preview"]["objects"][-1]
    rebuilt = client.post(f"/api/projects/{project['id']}/rebuild").json()
    assert target(rebuilt["preview"]["objects"][-2]) == new_door["id"]


def test_something_that_falls_does_not_move_by_itself():
    with pytest.raises(ValueError, match="not both"):
        Parts.model_validate({"motion": {"way": "spin"}, "body": {}})
    light, car = (behaviour("loose", size, kind=kind).body.weight for size, kind in (([1, 1, 1], "crate"),
                                                                                     ([1.9, 1.5, 4.4], "vehicle")))
    assert light == 16 and 1000 < car < 1500
    assert behaviour("loose", [0.7, 0.7, 0.7], kind="ball").body.shape == "ball"


@pytest.mark.parametrize(("message", "count", "piece"), [
    ("Add a stack of 50 crates", 50, "crate"), ("build a pyramid of ten barrels", 10, "barrel"),
    ("Put a tower of boxes", 10, "crate"), ("Add three crates I can push", 3, "crate"),
    ("add a ball to kick around", 1, "ball"), ("Place two loose barrels", 2, "barrel"), ("Add a ball", 1, "ball"),
])
def test_the_chat_adds_things_to_knock_over(world, message, count, piece):
    client, project = world
    before = len(project["preview"]["objects"])
    said = client.post(f"/api/projects/{project['id']}/chat/edits", json={"message": message}).json()
    new = said["project"]["preview"]["objects"][before:]
    assert len(new) == count and {item["prop_kind"] for item in new} == {piece}
    assert all(item["parts"]["body"]["weight"] > 0 for item in new)
    # Everything lies on the ground or right on top of something else.
    low, high = min(item["position"][1] for item in new), new[0]["size"][1]
    if "of" in message:
        assert all(round((item["position"][1] - low) / high, 2).is_integer() for item in new)


@pytest.mark.parametrize("message", ["Make the old crate fall over", "Let me push the old crate around",
                                     "make the old crate something I can push", "Make it loose"])
def test_the_chat_gives_things_weight(world, message):
    client, project = world
    made = edit(client, project, {"type": "add_object", "kind": "crate", "label": "Old crate", "size": [1, 1, 1],
                                  "position": [0, 0, 0]})
    crate = made["preview"]["objects"][-1]["id"]
    said = client.post(f"/api/projects/{project['id']}/chat/edits",
                       json={"message": message, "selected_object_id": crate}).json()
    assert said["project"]["preview"]["objects"][-1]["parts"]["body"]["weight"] == 16
