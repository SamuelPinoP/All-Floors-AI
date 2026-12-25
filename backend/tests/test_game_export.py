import base64
import io
import json
import zipfile

import pytest

from app.engines.game_export import NO_PICTURE, GameOptions, export_game, game_file

HEAD = "window.ALL_FLOORS_GAME = "


@pytest.fixture()
def player(settings):
    folder = settings.frontend_dist / "game"
    folder.mkdir(parents=True)
    (folder / "page.html").write_text("<title>{{title}}</title><meta content=\"{{description}}\">", encoding="utf-8")
    for name in ("game.js", "game.css", "LICENSES.txt"):
        (folder / name).write_text(name, encoding="utf-8")
    people = settings.frontend_dist / "people"
    people.mkdir()
    for name in ("body.bin", "hair-bun.bin", "hair-bun.webp", "LICENSE.txt"):
        (people / name).write_text(name, encoding="utf-8")
    return folder


def people_in(files: dict[str, bytes]) -> dict[str, str]:
    script = files["people.js"].decode("ascii")
    assert script.startswith("window.ALL_FLOORS_PEOPLE = ") and script.endswith(";\n")
    return {name: base64.b64decode(value).decode() for name, value in json.loads(script[27:-2]).items()}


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
    assert set(files) == {"index.html", "game.js", "game.css", "LICENSES.txt", "world.js", "people.js",
                          "PEOPLE LICENSE.txt", "picture.jpg", "READ ME.txt"}
    # Nobody said who is in it, so everybody goes along.
    assert people_in(files) == {name: name for name in ("body.bin", "hair-bun.bin", "hair-bun.webp")}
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
    assert set(game) == {"format", "version", "id", "title", "author", "about", "goal", "preview"}
    text = json.dumps(game)
    assert world["prompt"] not in text
    for word in ("stage_ms", "erosion", "generator", "chat"):
        assert f'"{word}"' not in text


def test_a_game_takes_only_the_people_it_shows(client, player):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    ask = lambda *people: client.post(  # noqa: E731
        f"/api/projects/{project}/export/game", json={"title": "Valley", "people": people})
    assert set(people_in(unpacked(ask("body.bin").content))) == {"body.bin"}
    assert ask("../game/game.js").status_code == 422
    missing = ask("body.bin", "hair-mohawk.bin")
    assert missing.status_code == 503 and "Run setup again" in missing.json()["detail"]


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
