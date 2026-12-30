"""Several things in one sentence, an ocean in a world that is there, and bridges (#550)."""

import json
import math
import re
from pathlib import Path

import pytest

from app.engines import bridges, ocean
from app.engines.rivers import height_at
from app.services import bridge_chat, wishes

HORROR = "create an ocean with a bridge that goes to a horror mansion"


def said(client, project_id, message, looking_at=None):
    body = {"message": message} | ({"looking_at": looking_at} if looking_at else {})
    response = client.post(f"/api/projects/{project_id}/chat/stream", json=body)
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")][-1]


@pytest.fixture
def world(client):
    return client.get("/api/projects").json()["projects"][0]["id"]


def edit(client, world, *commands):
    return client.post(f"/api/projects/{world}/edits", json={"commands": list(commands)})


def pick(client, world, result, design=0, **where):
    turn = result["project"]["chat_messages"][-1]
    each = turn["designs"]["rounds"][0]["designs"][design]
    response = client.post(f"/api/projects/{world}/designs/{turn['id']}/pick", json={"design": each["id"], **where})
    assert response.status_code == 200, response.text
    return response.json()


def ground(preview, x, z):
    terrain = preview["terrain"]
    return height_at(terrain["heights"], terrain["resolution"], terrain["size_m"], x, z)


def of_kind(preview, kind):
    return [obj for obj in preview["objects"] if (obj.get("asset") or {}).get("archetype") == kind]


def ends(bridge):
    x, y, z = bridge["position"]
    half, turn = bridge["size"][0] / 2, bridge["rotation_y"]
    dx, dz = math.cos(turn) * half, -math.sin(turn) * half
    return (x - dx, y, z - dz), (x + dx, y + bridge["asset"]["params"]["fall"], z + dz)


@pytest.mark.parametrize(("message", "kinds"), [
    (HORROR, ["ocean", "bridge", "house"]),
    ("Create an ocean", ["ocean"]),
    ("add a big ocean in the north", ["ocean"]),
    ("add an island", ["island"]),
    ("please make an ocean, an island and a rope bridge", ["ocean", "island", "bridge"]),
    ("build a house next to a lake", ["house", "water"]),
    ("create a river with a stone bridge over it", ["water", "bridge"]),
    ("build two houses and a brick wall", ["house", "wall"]),
    ("add a cabin by a pond and a bridge over the pond", ["house", "water", "bridge"]),
    ("create a mansion on an island with a wooden bridge to it", ["house", "island", "bridge"]),
    ("build a stone wall with a gate and a haunted house", ["wall", "house"]),
    ("create an ocean. Add a bridge to it and a small cabin on the island", ["ocean", "bridge", "house"]),
    ("create a waterfall and a wooden cabin beside it", ["water", "house"]),
    ("add three houses near a river", ["house", "water"]),
    ("I want a beach with a white villa", ["ocean", "house"]),
    ("make a sea and a long steel bridge that leads to a small island", ["ocean", "bridge", "island"]),
    ("can you create a lake with a bridge across it and a creepy mansion", ["water", "bridge", "house"]),
    ("dig a canal and build a red bridge over it", ["water", "bridge"]),
    ("create a manor that is next to an ocean", ["house", "ocean"]),
    ("give me a village house, a pond and a stone wall", ["house", "water", "wall"]),
])
def test_twenty_sentences_are_taken_apart(message, kinds):
    wish = wishes.read(message)
    assert (wish and [part.kind for part in wish.parts]) == kinds


@pytest.mark.parametrize("message", [
    "add a white house with a red roof", "create a creepy house with something inside", "add a wall with a door",
    "add a castle next to a lake", "remove the ocean", "make the bridge wider", "add a bridge over the river",
    "don't add an ocean", "build a house by the lake", "create a river", "add four benches", "what is an ocean",
])
def test_one_thing_is_left_to_the_other_rules(message):
    assert wishes.read(message) is None


def test_the_ocean_with_a_bridge_to_a_horror_mansion(client, world):
    before = client.get(f"/api/projects/{world}").json()["preview"]
    result = said(client, world, HORROR)
    preview, kept = result["project"]["preview"], result["project"]["chat_messages"][-1]["designs"]
    level = preview["terrain"]["water_level_m"]
    assert preview["water"]["visible"] and preview["water"]["kind"].startswith("sea")
    [bridge] = of_kind(preview, "bridge")
    # It reaches from dry ground to dry ground, on the ground at both ends, and over water in the middle.
    for x, y, z in ends(bridge):
        assert ground(preview, x, z) == pytest.approx(y, abs=0.05) and y > level + 0.6
    assert ground(preview, bridge["position"][0], bridge["position"][2]) < level - 1
    # Four mansions wait, for the island where the bridge ends.
    assert kept["kind"] == "house" and len(kept["rounds"][0]["designs"]) == 4 and kept["where"] == "on the island"
    assert "ocean" in result["reply"] and "bridge" in result["reply"] and "pick from" in result["reply"]
    assert math.dist(kept["at"], ends(bridge)[1][::2]) < 45
    done = pick(client, world, result, looking_at=[0, 0])["project"]["preview"]
    mansion = done["objects"][-1]
    assert mansion["kind"] == "building" and [mansion["position"][0], mansion["position"][2]] == kept["at"]
    assert mansion["position"][1] > level + 2
    # The ground that the sea doesn't reach is what it was.
    same = sum(abs(a - b) < 0.01 for a, b in
               zip(before["terrain"]["heights"], preview["terrain"]["heights"], strict=True))
    assert same / len(before["terrain"]["heights"]) > 0.4


def test_an_ocean_can_be_undone_redone_and_made_again(client, world):
    before = client.get(f"/api/projects/{world}").json()
    after = said(client, world, HORROR)["project"]
    cursor = after["edit_history"]["cursor"]
    back = client.post(f"/api/projects/{world}/edits/history/{cursor - 1}")
    assert back.status_code == 200, back.text
    assert back.json()["preview"]["terrain"]["heights"] == before["preview"]["terrain"]["heights"]
    assert back.json()["preview"]["terrain"]["masks"] == before["preview"]["terrain"]["masks"]
    assert len(back.json()["preview"]["objects"]) == len(before["preview"]["objects"])
    again = client.post(f"/api/projects/{world}/edits/history/{cursor}").json()
    assert again["preview"]["terrain"]["heights"] == after["preview"]["terrain"]["heights"]
    assert [obj["id"] for obj in again["preview"]["objects"]] == [obj["id"] for obj in after["preview"]["objects"]]
    rebuilt = client.post(f"/api/projects/{world}/rebuild").json()
    assert rebuilt["preview"]["terrain"]["heights"] == after["preview"]["terrain"]["heights"]


def test_an_ocean_changes_by_hand_and_the_bridge_and_what_is_on_the_island_go_along(client, world):
    first = said(client, world, HORROR)
    placed = pick(client, world, first, looking_at=[0, 0])["project"]["preview"]["objects"][-1]
    side = next(name for name in ocean.SIDES if name != first["project"]["scene_edits"][0]["ocean"]["side"])
    moved = edit(client, world, {"type": "set_ocean", "side": side, "share": 0.4, "island_m": 30})
    assert moved.status_code == 200, moved.text
    project = moved.json()["project"]
    preview, made = project["preview"], [e for e in project["scene_edits"] if e["type"] == "set_ocean"][-1]["ocean"]
    assert (made["side"], made["share"], made["island"]["radius_m"]) == (side, 0.4, 30)
    house = next(obj for obj in preview["objects"] if obj["id"] == placed["id"])
    assert math.dist((house["position"][0], house["position"][2]), made["island"]["at"]) < 1
    assert house["position"][1] == pytest.approx(ground(preview, house["position"][0], house["position"][2]), abs=0.1)
    [bridge] = of_kind(preview, "bridge")
    for x, y, z in ends(bridge):
        assert ground(preview, x, z) == pytest.approx(y, abs=0.05)
    gone = edit(client, world, {"type": "set_ocean", "remove": True}).json()["project"]
    assert not str(gone["preview"]["water"]["kind"]).startswith("sea")
    assert edit(client, world, {"type": "set_ocean", "remove": True}).status_code == 422


def test_a_bridge_alone_shows_designs_and_lies_from_bank_to_bank(client, world):
    said(client, world, "create a river", [40, 40])
    result = said(client, world, "add a stone bridge over the river", [40, 40])
    kept = result["project"]["chat_messages"][-1]["designs"]
    assert kept["kind"] == "bridge" and kept["where"] == "over the river" and not of_kind(
        result["project"]["preview"], "bridge")
    assert kept["rounds"][0]["designs"][0]["command"]["bridge"]["material"] == "stone"
    preview = pick(client, world, result)["project"]["preview"]
    [bridge] = of_kind(preview, "bridge")
    waters = bridges.Waters(preview)
    assert waters.over(bridge["position"][0], bridge["position"][2])
    assert not any(waters.over(x, z) for x, _, z in ends(bridge))
    # Another pick takes its place, and stays where it lies.
    swapped = of_kind(pick(client, world, result, 3)["project"]["preview"], "bridge")
    assert len(swapped) == 1 and swapped[0]["position"] == bridge["position"]


def test_a_bridge_from_the_library_goes_across_the_water_it_is_put_on(client, world):
    preview = said(client, world, "create a river", [40, 40])["project"]["preview"]
    line = preview["water_features"][-1]["points"]
    x, y, z = line[len(line) // 2]
    result = edit(client, world, {"type": "add_asset_instance", "asset_id": "starter_stone_bridge",
                                  "position": [x, y, z], "rotation_y": 0})
    assert result.status_code == 200, result.text
    preview = result.json()["project"]["preview"]
    [bridge] = of_kind(preview, "bridge")
    waters = bridges.Waters(preview)
    assert not any(waters.over(x, z) for x, _, z in ends(bridge))
    # Moved by hand, both its ends stay on the ground.
    to = [bridge["position"][0] + 30, 0, bridge["position"][2] + 12]
    [bridge] = of_kind(edit(client, world, {"type": "update_object", "object_id": bridge["id"], "position": to,
                                            "rotation_y": 1.0}).json()["project"]["preview"], "bridge")
    for x, y, z in ends(bridge):
        assert ground(preview, x, z) == pytest.approx(y, abs=0.06)


def test_a_house_and_a_lake_beside_each_other(client, world):
    result = said(client, world, "create a pond and a small wooden cabin beside it", [30, 30])
    project = result["project"]
    kept = project["chat_messages"][-1]["designs"]
    assert project["preview"]["water_features"] and kept["where"] == "beside the water"
    waters = bridges.Waters(project["preview"])
    assert not waters.over(*kept["at"], 0.2) and math.dist(kept["at"], (30, 30)) < 90


def test_a_pond_that_is_there_is_meant_and_no_other_is_made(client, world):
    result = said(client, world, "build a small wooden cabin next to a lake", [30, 30])
    assert not result["changes"]
    assert result["project"]["chat_messages"][-1]["designs"]["where"] == "beside the water"


def test_what_cannot_be_made_is_named(client, world):
    result = said(client, world, "make a lake with an island")
    assert "an island in a lake" in result["reply"]
    result = said(client, world, HORROR + " with a dragon")
    assert "dragon" in result["reply"]
    result = said(client, world, "create an ocean")
    assert result["reply"] == wishes.HAS_IT and not result["changes"]


def test_the_studio_and_the_server_know_the_same_bridges():
    text = (Path(__file__).parents[2] / "frontend/src/viewport/pieces/bridges.ts").read_text(encoding="utf-8")
    known = re.findall(r'(\w+): \{ label: "\w+", color: "(#\w+)", wide: ([\d.]+) \}', text)
    assert {name: (color, float(wide)) for name, color, wide in known} == {
        name: (color, wide) for name, (_, color, wide) in bridges.KINDS.items()}
    assert f"DECK = {bridges.DECK}, RAIL = {bridges.RAIL}" in text


def test_a_bridge_says_what_it_understood():
    bridge = bridge_chat.read("create a wide stone bridge 20 m long over the river with lanterns", {})
    assert (bridge.material, bridge.long, bridge.way, bridge.where, bridge.left_out) == (
        "stone", 20, "over", "the river", "lanterns")
    assert bridge_chat.read("add a bridge from the house to the island", {}).way == "from"
    assert bridge_chat.read("make the bridge wider", {}) is None


def test_the_sea_the_island_and_the_bridge_change_in_words(client, world):
    said(client, world, "create an ocean in the west with a bridge to an island")
    project = client.get(f"/api/projects/{world}").json()
    result = pick(client, world, {"project": project})
    [bridge] = of_kind(result["project"]["preview"], "bridge")
    for words, answer in (
            ("make the bridge of steel", "made of steel"), ("make the bridge wider", "wide now"),
            ("paint the bridge red", "painted"), ("make the ocean bigger", "% of the world now"),
            ("make the island 60 m wide", "The island is 60 m wide now."),
            ("move the ocean to the east", "The ocean is on the east side now.")):
        result = said(client, world, words)
        assert answer in result["reply"], words
        assert result["changes"], words
    preview = result["project"]["preview"]
    [after] = of_kind(preview, "bridge")
    assert after["id"] == bridge["id"] and after["asset"]["params"]["material"] == "steel"
    assert after["size"][2] == pytest.approx(bridge["size"][2] * 1.5, abs=0.02)
    for x, y, z in ends(after):
        assert ground(preview, x, z) == pytest.approx(y, abs=0.05)
    assert after["position"][0] > 0 > bridge["position"][0]
    result = said(client, world, "remove the ocean")
    assert "is back" in result["reply"] and not str(result["project"]["preview"]["water"]["kind"]).startswith("sea")


@pytest.mark.parametrize(("prompt", "said_later"), [
    (HORROR.removeprefix("create "), HORROR),
    ("A village by the sea with a stone bridge over the river, at dawn", "add a stone bridge over the river"),
    ("A quiet village on green hills by day", None), ("a city with many bridges", None),
])
def test_a_new_world_gets_its_bridge_once_the_land_is_there(prompt, said_later):
    assert wishes.for_a_new_world(prompt) == said_later


def test_the_start_page_makes_the_ocean_the_bridge_and_the_mansion(client):
    world = client.post("/api/projects", json={"name": "Horror"}).json()["id"]
    made = client.post(f"/api/projects/{world}/blueprint", json={"prompt": HORROR})
    assert made.status_code == 200, made.text
    project = made.json()
    assert project["preview"]["water"]["kind"].startswith("sea") and project["preview"]["ocean"]["island"]
    [bridge] = of_kind(project["preview"], "bridge")
    level = project["preview"]["terrain"]["water_level_m"]
    assert all(y > level + 0.3 for _, y, _ in ends(bridge))
    assert ground(project["preview"], bridge["position"][0], bridge["position"][2]) < level
    assert project["chat_messages"][-1]["designs"]["where"] == "on the island"
    assert "bridges" not in project["blueprint"]["not_built"]
