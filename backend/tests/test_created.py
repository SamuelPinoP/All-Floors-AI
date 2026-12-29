"""Things that people made or brought in, offered in every world."""

import pytest


@pytest.fixture
def worlds(client):
    """Two worlds: one to make things in, and another one."""
    first = client.get("/api/projects").json()["projects"][0]["id"]
    return first, client.post(f"/api/projects/{first}/duplicate").json()["id"]


@pytest.fixture
def do(client):
    def edit(world, *commands):
        response = client.post(f"/api/projects/{world}/edits", json={"commands": list(commands)})
        assert response.status_code == 200, response.text
        return response.json()

    return edit


def wall(label="Garden wall", **more):
    return {"type": "add_object", "kind": "wall", "label": label, "position": [5, 0, 5], "size": [6, 2, 0.4],
            "color": "#a05a44", "wall": {"material": "brick"}, **more}


def listed(client):
    return client.get("/api/created").json()["created"]


def test_what_was_made_in_one_world_can_be_put_into_another(client, worlds, do):
    first, second = worlds
    assert listed(client) == []
    do(first, wall())
    do(first, {"type": "add_object", "kind": "person", "label": "Mara", "position": [0, 0, 0]})
    [person, made] = listed(client)
    assert (person["kind"], made["label"], made["size"]) == ("person", "Garden wall", [6, 2, 0.4])
    result = do(second, {"type": "add_asset_instance", "asset_id": made["id"], "position": [9, 0, 9]},
                {"type": "add_asset_instance", "asset_id": person["id"], "position": [12, 0, 9]})
    new = [change["object_id"] for change in result["changes"]]
    stands = {obj["id"]: obj for obj in result["project"]["preview"]["objects"]}
    assert stands[new[0]]["asset"] == made["recipe"] and stands[new[0]]["prop_kind"] == "wall"
    assert stands[new[1]]["person"] == person["person"]
    # A second one of the same is nothing new.
    assert len(listed(client)) == 2


def test_the_newest_look_is_kept_and_many_alike_are_one(client, worlds, do):
    first, _ = worlds
    result = do(first, wall(), wall(), wall())
    assert len(listed(client)) == 1
    wanted = result["changes"][0]["object_id"]
    do(first, {"type": "update_object", "object_id": wanted, "size": [6, 5, 0.4]})
    assert [entry["size"][1] for entry in listed(client)] == [5]


def test_it_can_be_renamed_and_taken_out_without_harm(client, worlds, do):
    first, second = worlds
    do(first, wall())
    [made] = listed(client)
    [change] = do(second, {"type": "add_asset_instance", "asset_id": made["id"], "position": [9, 0, 9]})["changes"]
    copy = change["object_id"]
    assert client.patch(f"/api/created/{made['id']}", json={"name": "My wall"}).status_code == 204
    assert listed(client)[0]["label"] == "My wall"
    assert client.patch(f"/api/created/{made['id']}", json={"name": " "}).status_code == 422
    assert client.delete(f"/api/created/{made['id']}").status_code == 204
    assert listed(client) == []
    assert client.delete(f"/api/created/{made['id']}").status_code == 404
    for world, name in ((first, "Garden wall"), (second, None)):
        objects = client.get(f"/api/projects/{world}").json()["preview"]["objects"]
        assert any(obj["id"] == copy if name is None else obj["label"] == name for obj in objects)


def test_things_from_before_there_was_a_list_are_found(client, worlds, do):
    first, _ = worlds
    do(first, wall())
    store = client.app.state.store
    with store._connect() as con:
        con.execute("DELETE FROM created")
    assert [entry["label"] for entry in listed(client)] == ["Garden wall"]
    # A world that is deleted leaves what was made in it.
    client.delete(f"/api/projects/{first}")
    assert [entry["label"] for entry in listed(client)] == ["Garden wall"]


def test_a_model_of_ones_own_is_in_every_world(client, worlds):
    first, _ = worlds
    text = "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\nf 1 2 4\nf 1 3 4\nf 2 3 4\n"
    client.post(f"/api/projects/{first}/assets/import", json={"name": "Tent", "license": "Mine", "text": text})
    assert [entry["label"] for entry in listed(client)] == ["Tent"]
