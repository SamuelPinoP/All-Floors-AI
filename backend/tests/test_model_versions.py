"""An improved model stands beside the first as a version of its own (#449)."""

import math

import pytest

from app.services.own_models import models_in
from app.world_file import read_world, write_world
from test_own_models import glb, with_model  # noqa: F401


def back(client, url, thing, raw, **said):
    return client.post(f"{url}/objects/{thing['id']}/model", content=raw,
                       params={"version": "Sculpted", "program": "Blender"} | said)


def edit(client, url, **command):
    return client.post(f"{url}/edits", json={"commands": [command]})


def last(answer):
    assert answer.status_code == 200, answer.text
    return answer.json()["project"]["preview"]["objects"][-1]


def test_an_improved_model_is_a_new_version_and_the_first_one_stays(with_model) -> None:  # noqa: F811
    client, project, _ = with_model
    url, lamp = f"/api/projects/{project['id']}", project["preview"]["objects"][-1]
    better = last(back(client, url, lamp, glb(node={"scale": [1, 3, 1]})))
    first, new = better["versions"]
    assert better["version"] == new["id"] and (new["name"], new["program"]) == ("Sculpted", "Blender")
    assert first["name"] == "Your model" and first["look"]["asset"] == lamp["asset"] != better["asset"]
    assert better["label"] == lamp["label"]
    again = last(edit(client, url, type="use_model_version", object_ids=[lamp["id"]], version="first"))
    assert {name: again[name] for name in lamp} == lamp and again["version"] == "first"
    # Undo shows the better one again, and both models go into a world file.
    undone = client.post(f"{url}/edits/history/{len(client.get(url).json()['edit_history']['entries']) - 1}").json()
    assert undone["preview"]["objects"][-1] == better
    assert len(models_in(undone)) == 2
    opened, _ = read_world(write_world(undone))
    assert opened["preview"]["objects"][-1]["versions"] == better["versions"]


def test_a_version_keeps_the_place_the_turn_and_the_size_that_the_object_has_now(with_model) -> None:  # noqa: F811
    client, project, _ = with_model
    url, lamp = f"/api/projects/{project['id']}", project["preview"]["objects"][-1]
    # This one was moved half a metre to its side in the other program.
    better = last(back(client, url, lamp, glb(node={"translation": [0.5, 0, 0]}), exact=True))
    assert better["position"][0] == pytest.approx(lamp["position"][0] + 0.5)
    edit(client, url, type="update_object", object_id=lamp["id"], rotation_y=math.pi / 2,
         size=[value * 2 for value in better["size"]])
    first = last(edit(client, url, type="use_model_version", object_ids=[lamp["id"]], version="first"))
    assert first["size"] == pytest.approx([value * 2 for value in lamp["size"]])
    assert first["rotation_y"] == pytest.approx(math.pi / 2)
    assert first["position"][2] == pytest.approx(better["position"][2] + 1)


def test_the_first_version_and_the_one_that_stands_there_stay(with_model) -> None:  # noqa: F811
    client, project, _ = with_model
    url, lamp = f"/api/projects/{project['id']}", project["preview"]["objects"][-1]
    better = last(back(client, url, lamp, glb(node={"scale": [1, 3, 1]})))
    take = {"type": "remove_model_version", "object_ids": [lamp["id"]]}
    assert "always stays" in edit(client, url, **take, version="first").text
    assert "stands there" in edit(client, url, **take, version=better["version"]).text
    assert "no longer in the list" in edit(client, url, **take, version="v0").text
    edit(client, url, type="use_model_version", object_ids=[lamp["id"]], version="first")
    alone = last(edit(client, url, **take, version=better["version"]))
    assert "versions" not in alone and "version" not in alone
