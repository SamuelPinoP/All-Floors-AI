"""Sounds that go to another program and come back as a new version (#445, #446)."""

import json
import os
import subprocess
from pathlib import Path

import pytest

from app.services import handover, programs
from app.world_file import read_world, write_world
from tests.conftest import ROOT
from tests.test_own_sounds import ABOUT, edit, wav, world  # noqa: F401


@pytest.fixture
def sent(world):  # noqa: F811
    client, url, file = world
    body = {"project": url.rsplit("/", 1)[1], "of": "door", "label": "Doors", "program": "Audacity",
            "files": [{"name": "door-open-1.wav", "heard": "door-open", "loud": 0.2},
                      {"name": "door-close-1.wav", "heard": "door-close", "loud": 0.1}]}
    made = client.post("/api/further", json=body)
    assert made.status_code == 201, made.text
    place = made.json()["id"]
    for tone, item in enumerate(body["files"], 3):
        assert client.put(f"/api/further/{place}/{item['name']}", content=wav(tone)).status_code == 204
    return client, url, place, Path(made.json()["folder"])


def test_a_sound_goes_out_and_what_changed_is_seen(sent):
    client, url, place, folder = sent
    assert folder.is_relative_to(client.app.state.settings.data_dir)
    told = (folder / handover.README).read_text(encoding="utf-8")
    assert "Audacity" in told and "under the same name" in told
    seen = client.get(f"/api/further/{place}").json()
    assert {item["name"]: item["state"] for item in seen["found"]} == {
        "door-open-1.wav": "same", "door-close-1.wav": "same"}
    (folder / "door-open-1.wav").write_bytes(wav(7))
    (folder / "door-close-1.flac").write_bytes(b"fLaC" + bytes(40))
    (folder / "doors.aup4").write_bytes(b"SQLite format 3\0")
    # A week later the world still knows what is out.
    [seen] = client.get(f"{url}/further").json()["sent"]
    assert {item["name"]: item["state"] for item in seen["found"]} == {
        "door-open-1.wav": "changed", "door-close-1.wav": "same", "door-close-1.flac": "new"}
    assert seen["others"] == ["doors.aup4"] and seen["files"][0]["heard"] == "door-open"
    back = client.get(f"/api/further/{place}/door-open-1.wav")
    assert back.content == wav(7) and back.headers["cache-control"] == "no-store"
    assert client.get("/api/projects/another/further").json() == {"sent": []}


def test_nothing_outside_the_folder_can_be_reached(sent):
    client, _, place, folder = sent
    (folder.parent / "secret.wav").write_bytes(wav(9))
    if hasattr(os, "symlink"):
        (folder / "door-open-2.wav").symlink_to(folder.parent / "secret.wav")
    for name in ("..%2Fsecret.wav", "door-open-2.wav", "..%2F..%2Fprompt2world.db", "nothing.wav"):
        assert client.get(f"/api/further/{place}/{name}").status_code == 404
    for name in ("run.bat", "door-open-1.wav", "..%2Fdoor.wav"):
        assert client.put(f"/api/further/{place}/{name}", content=wav(9)).status_code in (404, 405, 422)
    for wrong in ("door-00000000", "..", "door"):
        assert client.get(f"/api/further/{wrong}").status_code == 404
        assert client.post(f"/api/further/{wrong}/show").status_code in (404, 405)


@pytest.mark.parametrize("files", [[], [{"name": "a.exe"}], [{"name": "../a.wav"}], [{"name": "a.wav"}] * 2])
def test_only_sounds_with_plain_names_go_out(client, files):
    body = {"project": "p", "of": "door", "label": "Doors", "files": files}
    assert client.post("/api/further", json=body).status_code == 422


def test_the_folder_opens_and_goes_away(sent, monkeypatch):
    client, _, place, folder = sent
    ran = []
    monkeypatch.setattr(handover.sys, "platform", "linux")
    monkeypatch.setattr(handover.shutil, "which", lambda name: f"/usr/bin/{name}")

    def run(args, **_):
        ran.append(args)
        return subprocess.CompletedProcess(args, 0)

    monkeypatch.setattr(handover.subprocess, "run", run)
    assert client.post(f"/api/further/{place}/show").json() == {"shown": True}
    assert ran == [["/usr/bin/xdg-open", str(folder)]]
    monkeypatch.setattr(handover.shutil, "which", lambda name: None)
    assert client.post(f"/api/further/{place}/show").json() == {"shown": False}
    # Explorer opens it on Windows.
    monkeypatch.setattr(handover.sys, "platform", "win32")
    monkeypatch.setattr(handover.os, "startfile", ran.append, raising=False)
    assert client.post(f"/api/further/{place}/show").json() == {"shown": True}
    assert ran[-1] == folder
    assert client.delete(f"/api/further/{place}").status_code == 204
    assert not folder.exists() and client.get(f"/api/further/{place}").status_code == 404


def test_what_somebody_made_in_the_folder_is_never_deleted(sent):
    client, _, place, folder = sent
    (folder / "door-open-1.wav").write_bytes(wav(7))
    (folder / "doors.aup4").write_bytes(b"SQLite format 3\0")
    assert client.delete(f"/api/further/{place}").status_code == 204
    assert {path.name for path in folder.iterdir()} == {"door-open-1.wav", "doors.aup4"}


def add(client, url, of, tone, **more):
    file = client.post("/api/sounds", content=wav(tone)).json()["file"]
    take = {"file": file, "start": 0, "end": 0.5, "fade_in": 0, "fade_out": 0, **more}
    version = {"name": "Cleaner", "program": "Audacity", "takes": [take], "volume": 1.2}
    made = edit(client, url, {"type": "add_sound_file", "file": file, "about": ABOUT},
                {"type": "add_sound_version", "of": of, "version": version})
    return take, made


def test_an_improved_sound_is_a_new_version_and_the_first_one_stays(world):  # noqa: F811
    client, url, _ = world
    edit(client, url, {"type": "set_sound", "of": "door", "volume": 0.5})
    take, made = add(client, url, "door", 5, heard="door-open")
    assert made.status_code == 200, made.text
    preview = made.json()["project"]["preview"]
    first, better = preview["sound_versions"]["door"]
    assert (first["id"], first["name"], first["volume"], first["takes"]) == ("first", "The studio's own", 0.5, [])
    assert better["made_from"] == "first" and better["program"] == "Audacity" and better["made"]
    assert preview["sound"]["door"] == {"volume": 1.2, "pitch": 1, "takes": [take]}
    # Its volume is changed, the first one is chosen, and then the better one again: each is as it was left.
    edit(client, url, {"type": "set_sound", "of": "door", "volume": 0.9})
    back = edit(client, url, {"type": "use_sound_version", "of": "door", "version": "first"}).json()["project"]
    assert back["preview"]["sound"]["door"] == {"volume": 0.5, "pitch": 1}
    again = edit(client, url, {"type": "use_sound_version", "of": "door", "version": better["id"]}).json()["project"]
    assert again["preview"]["sound"]["door"] == {"volume": 0.9, "pitch": 1, "takes": [take]}
    assert len(again["preview"]["sound_versions"]["door"]) == 2
    # A world that is built again, and one that is saved as a file, keep both.
    rebuilt = client.post(f"{url}/rebuild").json()
    assert rebuilt["preview"]["sound_versions"] == again["preview"]["sound_versions"]
    opened, _ = read_world(write_world(rebuilt, None, client.app.state.settings.sounds_dir))
    assert opened["preview"]["sound_versions"] == again["preview"]["sound_versions"]


def test_a_version_that_is_cut_anew_stays_the_same_version(world):  # noqa: F811
    client, url, _ = world
    take, _ = add(client, url, "bell", 5)
    shorter = {**take, "end": 0.3}
    cut = edit(client, url, {"type": "set_sound", "of": "bell", "takes": [shorter]}).json()["project"]["preview"]
    assert [item["takes"] for item in cut["sound_versions"]["bell"]] == [[], [shorter]]
    back = edit(client, url, {"type": "set_sound", "of": "bell", "takes": []}).json()["project"]["preview"]
    assert [item["takes"] for item in back["sound_versions"]["bell"]] == [[], [shorter]]


def test_undo_and_taking_a_version_away(world):  # noqa: F811
    client, url, _ = world
    _, made = add(client, url, "bell", 5)
    better = made.json()["project"]["preview"]["sound_versions"]["bell"][1]["id"]
    refused = edit(client, url, {"type": "remove_sound_version", "of": "bell", "version": better})
    assert refused.status_code == 422 and "Choose another one first" in json.dumps(refused.json())
    refused = edit(client, url, {"type": "remove_sound_version", "of": "bell", "version": "first"})
    assert refused.status_code == 422 and "always stays" in json.dumps(refused.json())
    left = edit(client, url, {"type": "use_sound_version", "of": "bell", "version": "first"},
                {"type": "remove_sound_version", "of": "bell", "version": better}).json()["project"]["preview"]
    assert "sound_versions" not in left and "sound" not in left
    client.post(f"{url}/edits/history/1")
    assert len(client.get(url).json()["preview"]["sound_versions"]["bell"]) == 2
    assert edit(client, url, {"type": "use_sound_version", "of": "bell", "version": "v0"}).status_code == 422


def test_music_comes_back_as_a_version_too(world):  # noqa: F811
    client, url, _ = world
    _, refused = add(client, url, "music", 5)
    assert refused.status_code == 422
    edit(client, url, {"type": "set_music", "piece": "forest", "volume": 0.6})
    take, made = add(client, url, "music", 5)
    preview = made.json()["project"]["preview"]
    assert preview["music"] == {"piece": "own", "volume": 1.2, "take": take}
    back = edit(client, url, {"type": "use_sound_version", "of": "music", "version": "first"}).json()["project"]
    assert back["preview"]["music"] == {"piece": "forest", "volume": 0.6}


def test_the_same_file_twice_and_a_file_that_goes(world):  # noqa: F811
    client, url, _ = world
    take, _ = add(client, url, "coin", 5)
    _, twice = add(client, url, "coin", 5)
    assert twice.status_code == 422 and "same as a version" in json.dumps(twice.json())
    gone = edit(client, url, {"type": "remove_sound_file", "file": take["file"]}).json()["project"]["preview"]
    assert "sound_versions" not in gone and "sound" not in gone


@pytest.fixture
def windows(tmp_path, monkeypatch):
    """A PC with Windows on it, two versions of Audacity and REAPER. What is started is written down."""
    ran, place = [], tmp_path / "Program Files"
    for path in ("Audacity/Audacity.exe", "Audacity 4/Audacity4.exe", "REAPER (x64)/reaper.exe"):
        (place / path).parent.mkdir(parents=True)
        (place / path).write_bytes(b"MZ")
    os.utime(place / "Audacity/Audacity.exe", (1, 1))
    monkeypatch.setattr(programs.sys, "platform", "win32")
    monkeypatch.setattr(programs, "_known_to_windows", lambda names: iter(()))
    monkeypatch.setattr(programs, "_places", lambda: [place])
    monkeypatch.setattr(programs.subprocess, "Popen", lambda args, **more: ran.append((args, more["cwd"])))
    return place, ran


def test_a_program_that_is_here_opens_the_files(sent, windows):
    client, _, place, folder = sent
    there, ran = windows
    assert client.get("/api/programs").json() == {"installed": ["audacity", "reaper"]}
    assert client.post(f"/api/further/{place}/start/audacity").json() == {"started": True}
    files = [str(folder / "door-open-1.wav"), str(folder / "door-close-1.wav")]
    assert ran == [([str(there / "Audacity 4/Audacity4.exe"), *files], folder)]
    # REAPER opens one file at a time.
    client.post(f"/api/further/{place}/start/reaper")
    assert ran[1][0] == [str(there / "REAPER (x64)/reaper.exe"), files[0]]


def test_nothing_but_the_programs_of_the_list_can_be_started(sent, windows, monkeypatch):
    client, _, place, _ = sent
    there, ran = windows
    (there / "evil.exe").write_bytes(b"MZ")
    for name in ("rx", "evil", "evil.exe", "live", "..%2Fevil.exe", str(there / "evil.exe").replace("/", "%2F")):
        answer = client.post(f"/api/further/{place}/start/{name}")
        assert answer.status_code in (404, 405) or answer.json() == {"started": False}
    assert client.post("/api/further/door-00000000/start/audacity").status_code == 404
    monkeypatch.setattr(programs.sys, "platform", "linux")
    assert client.get("/api/programs").json() == {"installed": []}
    assert ran == []


def test_a_program_that_windows_knows_counts_first(windows, tmp_path, monkeypatch):
    told = tmp_path / "Tools" / "reaper.exe"
    told.parent.mkdir()
    told.write_bytes(b"MZ")
    monkeypatch.setattr(programs, "_known_to_windows", lambda names: iter([tmp_path / "gone.exe", told]))
    assert programs.find("reaper") == told


def test_the_programs_are_in_the_list_that_the_studio_shows():
    listed = json.loads((ROOT / "frontend/src/studios/studios.json").read_text(encoding="utf-8"))
    assert set(programs.PROGRAMS) <= {item["id"] for item in listed}


def test_a_model_goes_out_and_is_seen_when_it_changed(world):  # noqa: F811
    client, url, folder = world
    new = {"project": url.rpartition("/")[2], "of": "model", "thing": "lamp-1", "label": "Lamp", "program": "Blender",
           "files": [{"name": "lamp.glb"}]}
    made = client.post("/api/further", json=new).json()
    place, raw = f"/api/further/{made['id']}", b"glTF" + bytes(20)
    assert client.put(f"{place}/lamp.glb", content=b"RIFF" + bytes(20)).status_code == 422
    assert client.put(f"{place}/lamp.glb", content=raw).status_code == 204
    there = Path(made["folder"])
    assert "Export it as GLB" in (there / "Read me.txt").read_text(encoding="utf-8")
    assert client.get(place).json()["found"][0]["state"] == "same"
    (there / "lamp.glb").write_bytes(raw + b"more")
    (there / "lamp.blend").write_bytes(b"BLENDER")
    now = client.get(place).json()
    assert (now["thing"], now["found"][0]["state"], now["others"]) == ("lamp-1", "changed", ["lamp.blend"])
    assert client.get(f"{place}/lamp.glb").content == raw + b"more"


@pytest.fixture
def lamp(world):  # noqa: F811
    client, url, _ = world
    new = {"project": url.rpartition("/")[2], "of": "model", "thing": "lamp-1", "label": "Lamp", "program": "Blender",
           "files": [{"name": "lamp.glb"}]}
    place = client.post("/api/further", json=new).json()["id"]
    assert client.put(f"/api/further/{place}/lamp.glb", content=b"glTF" + b"1" * 20).status_code == 204
    return client, place, Path(client.get(f"/api/further/{place}").json()["folder"])


def test_blender_opens_a_model_with_the_studios_own_file(lamp, windows):
    client, place, folder = lamp
    there, ran = windows
    blender = there / "Blender Foundation/Blender 5.3/blender.exe"
    blender.parent.mkdir(parents=True)
    blender.write_bytes(b"MZ")
    (folder / "lamp.blend").write_bytes(b"BLENDER")
    # Somebody's own project is pointed out, since the studio can't show it.
    assert client.get(f"/api/further/{place}").json()["others"] == ["lamp.blend"]
    assert client.post(f"/api/further/{place}/start/blender").json() == {"started": True}
    [(command, where)] = ran
    assert command[0] == str(blender) and command[1] == "--python" and command[3:] == ["--", str(folder / "lamp.glb")]
    assert Path(command[2]).read_text(encoding="utf-8").startswith('"""What Blender does') and where == folder
    # The project that this makes writes the model itself whenever it is saved.
    (folder / "lamp.blend1").write_bytes(b"BLENDER")
    assert client.get(f"/api/further/{place}").json()["others"] == []
