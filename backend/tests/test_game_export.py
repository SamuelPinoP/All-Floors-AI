import base64
import io
import json
import zipfile

import pytest

from app.engines.game_export import NO_PICTURE, GameOptions, export_game, game_file, program_name, sounds_in

HEAD = "window.ALL_FLOORS_GAME = "


@pytest.fixture()
def player(settings):
    folder = settings.frontend_dist / "game"
    folder.mkdir(parents=True)
    (folder / "page.html").write_text("<title>{{title}}</title><meta content=\"{{description}}\">", encoding="utf-8")
    for name in ("game.js", "game.css", "LICENSES.txt", "physics.js", "PHYSICS LICENSE.txt"):
        (folder / name).write_text(name, encoding="utf-8")
    people = settings.frontend_dist / "people"
    people.mkdir()
    for name in ("body.bin", "hair-bun.bin", "hair-bun.webp", "LICENSE.txt"):
        (people / name).write_text(name, encoding="utf-8")
    for name in ("rocks/river_stone_a.glb", "props/bench.glb"):
        path = settings.frontend_dist / "models" / name
        path.parent.mkdir(parents=True)
        path.write_text(name, encoding="utf-8")
    sounds = settings.frontend_dist / "sounds"
    (sounds / "music").mkdir(parents=True)
    for name in ("step-grass.mp3", "wind.mp3", "LICENSE.txt", "music/morning.mp3", "music/city.mp3"):
        (sounds / name).write_text(name, encoding="utf-8")
    return folder


def shelf_in(files: dict[str, bytes], what: str) -> dict[str, str]:
    script, head = files[f"{what}.js"].decode("ascii"), f"window.ALL_FLOORS_{what.upper()} = "
    assert script.startswith(head) and script.endswith(";\n")
    return {name: base64.b64decode(value).decode() for name, value in json.loads(script[len(head):-2]).items()}


def people_in(files: dict[str, bytes]) -> dict[str, str]:
    return shelf_in(files, "people")


def unpacked(content: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def world_in(files: dict[str, bytes]) -> dict:
    script = files["world.js"].decode("ascii")
    assert script.startswith(HEAD) and script.endswith(";\n")
    return json.loads(script[len(HEAD):-2])


def test_a_game_holds_a_page_the_player_and_the_world(client, player):
    project = client.get("/api/projects").json()["projects"][0]
    world = client.get(f"/api/projects/{project['id']}").json()
    goal = next(item for item in world["preview"]["objects"] if item["kind"] == "building")
    made = client.post(f"/api/projects/{project['id']}/export/game", json={
        "title": "  Lost & Found ", "author": "Ana", "about": "Find the cabin.", "goal": goal["id"]})
    assert made.status_code == 200, made.text
    files = unpacked(made.content)
    assert set(files) == {"index.html", "game.js", "game.css", "LICENSES.txt", "world.js", "people.js", "models.js",
                          "sounds.js", "PEOPLE LICENSE.txt", "picture.jpg", "READ ME.txt"}
    # Nobody said who is in it, so everybody goes along.
    assert people_in(files) == {name: name for name in ("body.bin", "hair-bun.bin", "hair-bun.webp")}
    assert shelf_in(files, "models") == {name: name for name in ("props/bench.glb", "rocks/river_stone_a.glb")}
    assert shelf_in(files, "sounds") == {name: name for name in ("step-grass.mp3", "wind.mp3")}
    assert files["picture.jpg"] == NO_PICTURE
    assert b"<title>Lost &amp; Found</title>" in files["index.html"] and b"{{" not in files["index.html"]
    assert b"double-click index.html" in files["READ ME.txt"]
    game = world_in(files)
    assert (game["format"], game["version"], game["title"], game["author"], game["goal"]) == (
        "all-floors-game", 1, "Lost & Found", "Ana", goal["id"])
    assert game["preview"]["terrain"]["heights"] == world["preview"]["terrain"]["heights"]
    assert len(game["preview"]["objects"]) == len(world["preview"]["objects"])


def test_a_game_tells_nobody_how_its_world_was_made(client):
    project = client.get("/api/projects").json()["projects"][0]
    world = client.get(f"/api/projects/{project['id']}").json()
    game = game_file(world, GameOptions(title="Valley"))
    assert set(game) == {"format", "version", "id", "title", "author", "about", "goal", "collect", "preview"}
    text = json.dumps(game)
    assert world["prompt"] not in text
    for word in ("stage_ms", "erosion", "generator", "chat"):
        assert f'"{word}"' not in text


def test_physics_only_goes_into_games_where_something_falls(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    client.post(f"/api/projects/{project}/edits", json={"commands": [
        {"type": "add_asset_instance", "asset_id": "piece_ball", "position": [0, 0, 0]}]})
    files = unpacked(client.post(f"/api/projects/{project}/export/game", json={"title": "Valley"}).content)
    assert {"physics.js", "PHYSICS LICENSE.txt"} <= set(files)
    assert world_in(files)["preview"]["objects"][-1]["parts"]["body"]["shape"] == "ball"


def test_a_game_takes_only_the_music_that_plays(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    edit = {"commands": [{"type": "set_music", "piece": "city", "volume": 0.5}]}
    assert client.post(f"/api/projects/{project}/edits", json=edit).status_code == 200
    files = unpacked(client.post(f"/api/projects/{project}/export/game", json={"title": "Valley"}).content)
    assert set(shelf_in(files, "sounds")) == {"step-grass.mp3", "wind.mp3", "music/city.mp3"}
    assert world_in(files)["preview"]["music"] == {"piece": "city", "volume": 0.5}


@pytest.mark.parametrize(("spells", "foe", "more"), [
    (False, False, set()), (True, False, {"ice-hit.mp3", "fire-burn.mp3", "bolt-hit.mp3"}),
    (False, True, {"golem-step.mp3"}),
])
def test_only_a_game_with_a_fight_takes_the_sounds_of_one(tmp_path, spells, foe, more):
    for name in ("fire.mp3", "wind.mp3", "ice-hit.mp3", "fire-burn.mp3", "bolt-hit.mp3", "golem-step.mp3"):
        (tmp_path / name).touch()
    preview = {"objects": [{"parts": {"foe": {}} if foe else None}, {}], "spells": [{"id": "s"}] if spells else []}
    assert set(sounds_in(preview, tmp_path)) == {"fire.mp3", "wind.mp3"} | more


def test_a_game_takes_only_the_people_it_shows(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    ask = lambda *people: client.post(  # noqa: E731
        f"/api/projects/{project}/export/game", json={"title": "Valley", "people": people})
    assert set(people_in(unpacked(ask("body.bin").content))) == {"body.bin"}
    assert ask("../game/game.js").status_code == 422
    missing = ask("body.bin", "hair-mohawk.bin")
    assert missing.status_code == 503 and "Run setup again" in missing.json()["detail"]


def test_a_game_takes_only_the_models_it_shows(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    ask = lambda *models: client.post(  # noqa: E731
        f"/api/projects/{project}/export/game", json={"title": "Valley", "models": models})
    assert shelf_in(unpacked(ask("props/bench.glb").content), "models") == {"props/bench.glb": "props/bench.glb"}
    assert shelf_in(unpacked(ask().content), "models") == {}
    for wrong in ("../game/game.js", "props/../../game/game.js", "people/body.bin"):
        assert ask(wrong).status_code == 422
    assert ask("props/ship.glb").status_code == 503


def test_the_studios_picture_of_the_world_goes_along(client, player):
    project = client.get("/api/projects").json()["projects"][0]
    picture = b"\xff\xd8\xff\xe0 a picture"
    client.put(f"/api/projects/{project['id']}/picture", content=picture)
    made = client.post(f"/api/projects/{project['id']}/export/game", json={"title": "Valley"})
    assert unpacked(made.content)["picture.jpg"] == picture


def test_a_page_can_only_hold_words_from_the_title(player, settings):
    project = {"id": "p", "preview": {"terrain": {"resolution": 3, "heights": [0] * 9}, "objects": []}}
    options = GameOptions(title="</title><script>x</script>", about='"><b>')
    page = unpacked(export_game(project, options, player, None))["index.html"]
    assert b"<script>" not in page and b"<b>" not in page


def test_a_game_that_cannot_be_made_says_why(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    path = f"/api/projects/{project}/export/game"
    gone = client.post(path, json={"title": "Valley", "goal": "nothing"})
    assert gone.status_code == 400 and "isn't in this world" in gone.json()["detail"]
    assert client.post(path, json={"title": "   "}).status_code == 422
    assert client.post("/api/projects/missing/export/game", json={"title": "x"}).status_code == 404
    empty = client.post("/api/projects", json={"name": "Empty"}).json()["id"]
    assert client.post(f"/api/projects/{empty}/export/game", json={"title": "x"}).status_code == 400
    (player / "game.js").unlink()
    assert client.post(path, json={"title": "Valley"}).status_code == 503


def test_a_windows_app_is_one_program_beside_its_game(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    ask = {"title": 'Lost: "Valley"?', "windows": True}
    assert client.get("/api/games").json() == {"browser": True, "windows": False}
    refused = client.post(f"/api/projects/{project}/export/game", json=ask)
    assert refused.status_code == 503 and "installed studio" in refused.json()["detail"]
    window = player.parent / "game-windows"
    window.mkdir()
    for name in ("Game.exe", "WebView2Loader.dll", "WebView2 LICENSE.txt", "WebView2 notice.txt"):
        (window / name).write_text(name, encoding="utf-8")
    assert client.get("/api/games").json()["windows"] is True
    files = unpacked(client.post(f"/api/projects/{project}/export/game", json=ask).content)
    assert {name for name in files if "/" not in name} == {"Lost Valley.exe", "READ ME.txt"}
    assert {"game/index.html", "game/world.js", "game/windows/WebView2Loader.dll"} <= set(files)
    assert files["game/windows/game.txt"].decode().splitlines() == [project, 'Lost: "Valley"?']
    assert b'"Lost Valley.exe"' in files["READ ME.txt"] and b"isn't signed" in files["READ ME.txt"]


@pytest.mark.parametrize(("title", "file"), [
    ("Valley", "Valley.exe"), ("a/b\\c", "a b c.exe"), ("...", "Game.exe"), ("Con", "Game Con.exe"),
    ("El baile de las sombras", "El baile de las sombras.exe"), ("End.", "End.exe"),
])
def test_a_title_becomes_a_file_name_that_windows_takes(title, file):
    assert program_name(title) == file


def test_a_game_of_a_master_knows_the_land_of_its_floors(client, player):
    """The player draws each floor with its own ground, so the game has to say where they lie."""
    project = client.get("/api/projects").json()["projects"][0]["id"]
    world = client.get(f"/api/projects/{project}").json()
    floor = {"number": 1, "name": "Canyon", "x": 0, "z": 0, "size_m": 200, "turn": 0, "theme": "natural",
             "preset": "canyon", "seed": 4, "relief_m": 40}
    world["preview"]["floors"] = [floor]
    store = client.app.state.store
    joined = store.add(world | {"base": None})["id"]
    game = world_in(unpacked(client.post(f"/api/projects/{joined}/export/game", json={"title": "Two lands"}).content))
    assert game["preview"]["floors"] == [floor]
