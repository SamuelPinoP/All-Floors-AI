"""Sounds and music that somebody brings as files (#403)."""

import io
import json
import re
import wave
import zipfile

import pytest

from app.engines.game_export import GameOptions, export_game
from app.services import own_sounds
from app.world_file import WorldFileError, read_world, take_sounds, write_world


def wav(tone: int = 1) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(8000)
        file.writeframes(bytes([0, tone]) * 4000)
    return out.getvalue()


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    file = client.post("/api/sounds", content=wav()).json()["file"]
    return client, f"/api/projects/{project['id']}", file


def edit(client, url, *commands):
    return client.post(f"{url}/edits", json={"commands": list(commands)})


ABOUT = {"name": "My boots", "seconds": 0.5, "license": "CC0", "source": "Recorded at home"}


def test_a_file_becomes_the_steps_and_goes_back(world):
    client, url, file = world
    assert re.fullmatch(r"s[0-9a-f]{24}\.wav", file)
    heard = client.get(f"/api/sounds/{file}")
    assert heard.content == wav() and heard.headers["content-type"] == "audio/wav"
    take = {"file": file, "start": 0.1, "end": 0.4, "fade_in": 0.01, "fade_out": 0.05}
    made = edit(client, url, {"type": "add_sound_file", "file": file, "about": ABOUT},
                {"type": "set_sound", "of": "step-grass", "takes": [take]})
    assert made.status_code == 200, made.text
    preview = made.json()["project"]["preview"]
    assert preview["sound"]["step-grass"] == {"volume": 1, "pitch": 1, "takes": [take]}
    assert preview["sound_files"][file]["name"] == "My boots"
    # Its volume can be changed without losing it, and it comes along when the world is built again.
    edit(client, url, {"type": "set_sound", "of": "step-grass", "volume": 0.5})
    assert client.post(f"{url}/rebuild").json()["preview"]["sound"]["step-grass"]["takes"] == [take]
    back = edit(client, url, {"type": "set_sound", "of": "step-grass", "volume": 1, "takes": []}).json()["project"]
    assert "sound" not in back["preview"] and file in back["preview"]["sound_files"]
    # Nothing is lost: undo brings it back.
    client.post(f"{url}/edits/history/2")
    assert client.get(url).json()["preview"]["sound"]["step-grass"]["takes"] == [take]


def test_a_file_becomes_the_music_and_leaves_with_it(world):
    client, url, file = world
    take = {"file": file, "start": 0, "end": 0.5, "fade_in": 0, "fade_out": 0}
    edit(client, url, {"type": "add_sound_file", "file": file, "about": ABOUT},
         {"type": "set_music", "piece": "own", "take": take})
    quiet = edit(client, url, {"type": "set_sound", "of": "music", "volume": 0.4}).json()["project"]["preview"]
    assert quiet["music"] == {"piece": "own", "volume": 0.4, "take": take}
    gone = edit(client, url, {"type": "remove_sound_file", "file": file}).json()["project"]["preview"]
    assert "music" not in gone and "sound_files" not in gone
    assert edit(client, url, {"type": "remove_sound_file", "file": file}).status_code == 422


def test_a_world_file_and_a_game_take_it_along(world, tmp_path, monkeypatch):
    client, url, file = world
    folder = client.app.state.settings.sounds_dir
    take = {"file": file, "start": 0, "end": 0.5}
    project = edit(client, url, {"type": "add_sound_file", "file": file, "about": ABOUT},
                   {"type": "set_sound", "of": "door", "takes": [take]}).json()["project"]
    packed = write_world(project, sounds=folder)
    with zipfile.ZipFile(io.BytesIO(packed)) as archive:
        assert archive.read(f"sounds/{file}") == wav()
        assert json.loads(archive.read("world.json"))["sounds"][0]["file"] == f"sounds/{file}"
    opened, _ = read_world(packed)
    assert opened["preview"]["sound_files"] == project["preview"]["sound_files"]
    take_sounds(packed, opened, tmp_path / "elsewhere")
    assert (tmp_path / "elsewhere" / file).read_bytes() == wav()

    changed = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(packed)) as old, zipfile.ZipFile(changed, "w") as new:
        for item in old.namelist():
            new.writestr(item, wav(9) if item.startswith("sounds/") else old.read(item))
    with pytest.raises(WorldFileError, match="isn't the one"):
        take_sounds(changed.getvalue(), opened, tmp_path / "third")

    player = tmp_path / "dist" / "game"
    for name in ("page.html", "game.js", "game.css", "LICENSES.txt"):
        (player / name).parent.mkdir(parents=True, exist_ok=True)
        (player / name).write_text("x")
    for name in ("people", "models", "sounds"):
        (player.parent / name).mkdir()
        (player.parent / name / "LICENSE.txt").write_text("CC0")
    game = export_game(project, GameOptions(title="Doors", own_sounds=folder), player, None)
    with zipfile.ZipFile(io.BytesIO(game)) as archive:
        assert f'"own/{file}":' in archive.read("sounds.js").decode()


@pytest.mark.parametrize("raw", [b"", b"MZ\x90\x00 a program", b"RIFF1234WEBPVP8 ", b"{}"])
def test_what_is_no_sound_is_turned_away(client, raw):
    answer = client.post("/api/sounds", content=raw)
    assert answer.status_code == 415 and "WAV" in answer.json()["detail"]


def test_a_large_file_and_a_strange_name_are_turned_away(client, monkeypatch):
    monkeypatch.setattr(own_sounds, "MAX_BYTES", 100)
    assert client.post("/api/sounds", content=wav()).status_code == 413
    for name in ("s1.wav", "..%2Fprompt2world.db", "s" + "0" * 24 + ".exe"):
        assert client.get(f"/api/sounds/{name}").status_code == 404


@pytest.mark.parametrize(("start", "kind"), [
    (b"OggS\x00\x02", "ogg"), (b"fLaC\x00\x00", "flac"), (b"ID3\x04\x00", "mp3"), (b"\xff\xfb\x90\x00", "mp3"),
    (b"\x00\x00\x00 ftypM4A ", "m4a"), (b"\xff\xd8\xff\xe0", None),
])
def test_a_file_is_known_by_what_is_in_it(start, kind):
    assert own_sounds.kind_of(start) == kind


@pytest.mark.parametrize("command", [
    {"type": "set_sound", "of": "steps", "takes": []},
    {"type": "set_sound", "of": "door", "takes": [{"file": "../../secret.wav", "end": 1}]},
    {"type": "set_sound", "of": "door", "takes": [{"file": "s" + "0" * 24 + ".wav", "start": 2, "end": 1}]},
    {"type": "set_music", "piece": "own"},
])
def test_what_makes_no_sense_changes_nothing(world, command):
    client, url, _ = world
    assert edit(client, url, command).status_code == 422
