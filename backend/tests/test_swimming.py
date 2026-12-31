"""How people swim in a world, by hand and in the chat (#556), and the sounds they make in it (#533)."""

import pytest

from app.services.sound_mix import sound_wanted
from app.services.swimming import said, swimming_wanted
from app.world_file import read_world, write_world


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    return client, f"/api/projects/{project['id']}"


def edit(client, url, **command):
    return client.post(f"{url}/edits", json={"commands": [command]})


def test_swimming_is_changed_undone_and_kept_in_a_world_file(world):
    client, url = world
    made = edit(client, url, type="set_swimming", speed=1.5, depth=8)
    assert made.status_code == 200, made.text
    swims = {"speed": 1.5, "depth": 8, "breath": 45}
    assert made.json()["project"]["preview"]["swimming"] == swims
    opened, _ = read_world(write_world(made.json()["project"]))
    assert opened["preview"]["swimming"] == swims
    # What isn't said stays, and the history brings each step back.
    longer = edit(client, url, type="set_swimming", breath=90).json()["project"]["preview"]["swimming"]
    assert longer == {**swims, "breath": 90}
    assert client.post(f"{url}/rebuild").json()["preview"]["swimming"] == longer
    undone = client.post(f"{url}/edit-history/undo")
    assert undone.status_code == 200, undone.text
    assert undone.json()["preview"]["swimming"] == swims
    # Back at what it was, a world says nothing about it.
    usual = edit(client, url, type="set_swimming", speed=1, depth=100, breath=45).json()["project"]["preview"]
    assert "swimming" not in usual


@pytest.mark.parametrize(("text", "wanted"), [
    ("Make swimming faster", {"by": 1.4}),
    ("make me swim much slower", {"by": 0.49}),
    ("swim twice as fast", {"by": 2}),
    ("Set the swimming speed to 150%", {"speed": 1.5}),
    ("let people dive 10 m deep", {"depth": 10}),
    ("Let the player dive to the bottom.", {"depth": 100}),
    ("don't let people dive", {"depth": 0}),
    ("no diving", {"depth": 0}),
    ("let me hold my breath for 2 minutes", {"breath": 120}),
])
def test_the_chat_understands_how_people_should_swim(text, wanted):
    assert swimming_wanted(text) == {"type": "set_swimming", **wanted}


@pytest.mark.parametrize("text", [
    "Add a swimming pool", "Make the river deeper", "Make the lake 10 m deep", "make the car faster", "add a diver"])
def test_other_wishes_about_water_stay_what_they_are(text):
    assert swimming_wanted(text) is None


def test_the_chat_says_what_it_changed():
    change = {"swimming": {"speed": 1.5, "depth": 8, "breath": 45}}
    assert said({**change, "asked": ["speed"]}) == "set swimming to 150% of its usual speed"
    assert said({**change, "asked": ["depth"]}) == "let people dive down to 8 m"
    assert said({"swimming": {"depth": 0}, "asked": ["depth"]}) == "turned diving off"
    assert said({"swimming": None, "asked": ["depth", "breath"]}) == (
        "let people dive to the bottom and made a breath last 45 seconds")


def test_a_world_chooses_a_set_of_water_sounds(world):
    client, url = world
    made = edit(client, url, type="set_sound", of="swim", set="deep")
    assert made.status_code == 200, made.text
    assert made.json()["project"]["preview"]["sound"]["swim"] == {"volume": 1, "pitch": 1, "set": "deep"}
    opened, _ = read_world(write_world(made.json()["project"]))
    assert opened["preview"]["sound"]["swim"]["set"] == "deep"
    # It stays when only the volume changes, and the first set is the one without a name.
    quieter = edit(client, url, type="set_sound", of="swim", volume=0.5).json()["project"]["preview"]["sound"]["swim"]
    assert quieter == {"volume": 0.5, "pitch": 1, "set": "deep"}
    clear = edit(client, url, type="set_sound", of="swim", set="clear").json()["project"]["preview"]["sound"]["swim"]
    assert "set" not in clear
    assert edit(client, url, type="set_sound", of="wind", set="deep").status_code == 422


def test_the_chat_understands_water_sounds():
    assert sound_wanted("Use the soft water sounds") == {"type": "set_sound", "of": "swim", "set": "soft"}
    assert sound_wanted("switch the swimming sounds to deep") == {"type": "set_sound", "of": "swim", "set": "deep"}
    assert sound_wanted("make the splashes quieter") == {"type": "set_sound", "of": "swim", "by": 0.7}
