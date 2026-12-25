"""Which music plays in a world (#99)."""

from typing import get_args

import pytest

from app.config import ROOT
from app.services.music import Piece, fitting, music_wanted
from app.world_file import read_world, write_world


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    return client, client.get(f"/api/projects/{project['id']}").json()


def music_of(client, project):
    return client.get(f"/api/projects/{project['id']}").json()["preview"].get("music")


def edit(client, project, **command):
    return client.post(f"/api/projects/{project['id']}/edits", json={"commands": [{"type": "set_music", **command}]})


def test_music_is_chosen_undone_and_kept_in_a_world_file(world):
    client, project = world
    assert music_of(client, project) is None
    made = edit(client, project, piece="forest", volume=0.6)
    assert made.status_code == 200, made.text
    assert music_of(client, project) == {"piece": "forest", "volume": 0.6}
    opened, _ = read_world(write_world(made.json()["project"]))
    assert opened["preview"]["music"] == {"piece": "forest", "volume": 0.6}
    # Another piece is as loud as the last one.
    edit(client, project, piece="snow")
    assert music_of(client, project) == {"piece": "snow", "volume": 0.6}
    assert client.post(f"/api/projects/{project['id']}/rebuild").json()["preview"]["music"]["piece"] == "snow"
    edit(client, project, piece=None)
    assert music_of(client, project) is None
    client.post(f"/api/projects/{project['id']}/edits/history/2")
    assert music_of(client, project)["piece"] == "snow"
    assert edit(client, project, piece="polka").status_code == 422


def test_every_piece_is_there():
    folder = ROOT / "frontend" / "public" / "sounds" / "music"
    assert {path.stem for path in folder.glob("*.mp3")} == set(get_args(Piece))


@pytest.mark.parametrize(("text", "piece"), [
    ("Add music", "fitting"), ("Play some calm music", "morning"), ("add mysterious background music", "forest"),
    ("Change the music to something epic", "journey"), ("Play jazz music", "city"), ("make the music cold", "snow"),
    ("Stop the music", None), ("no music", None),
])
def test_the_chat_knows_music(world, text, piece):
    client, project = world
    assert music_wanted(text) == (piece,)
    edit(client, project, piece="morning")
    said = client.post(f"/api/projects/{project['id']}/chat/edits", json={"message": text})
    assert said.status_code == 200, said.text
    now = said.json()["project"]["preview"].get("music")
    assert (now and now["piece"]) == (fitting(project["preview"]) if piece == "fitting" else piece)
    assert "music" in said.json()["reply"]


@pytest.mark.parametrize("text", ["Play music by a famous band", "add a music shop", "Add a door", "play"])
def test_the_chat_does_not_guess(text):
    assert music_wanted(text) is None


def test_the_piece_fits_the_world():
    assert fitting({"theme": "cyberpunk"}) == "city"
    assert fitting({"theme": "natural", "terrain": {"relief_m": 140}}) == "journey"
    assert fitting({"theme": "natural", "objects": [{"kind": "tree"}] * 300}) == "forest"
    assert fitting({"atmosphere": {"settings": {"snow": 0.8}}, "theme": "cyberpunk"}) == "snow"
    assert fitting({}) == "morning"
