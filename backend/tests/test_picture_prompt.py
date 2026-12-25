"""A photo or a sketch turned into words for a new world (#194). No weights are loaded."""

from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import Callable
from dataclasses import replace

import pytest
from tests.test_model_path import FakeManager, _spawning_manager, _with_model_files

from app.llm.client import ModelUnavailable
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.services.generation import GenerationService
from app.services.picture_prompt import Colour, Grid, seen_by_colours
from app.store import Store

W, H = 48, 32
BLUE, SUNSET, GREEN, PINE, SAND = (120, 170, 225), (235, 150, 100), (95, 150, 70), (35, 70, 35), (190, 110, 60)
SNOW, SEA, GREY = (245, 246, 250), (40, 95, 160), (120, 118, 116)


def painted(colour: Callable[[int, int], Colour]) -> Grid:
    return Grid(W, H, tuple(colour(column, row) for row in range(H) for column in range(W)))


def pixels(grid: Grid) -> str:
    return base64.b64encode(bytes(part for cell in grid.cells for part in cell)).decode()


def ridge(column: int) -> int:
    """The row where mountains begin: two peaks with a valley between them."""
    return 6 + abs(column % 24 - 12)


@pytest.mark.parametrize("colour, words", [
    (lambda c, r: BLUE if r < 14 else GREEN, ["flat plain", "trees", "clear sky", "by day"]),
    (lambda c, r: BLUE if r < 14 else PINE, ["flat plain", "pine forest"]),
    (lambda c, r: BLUE if r < 14 else SEA if r < 24 else GREEN, ["coast", "sea"]),
    (lambda c, r: BLUE if r < ridge(c) else SNOW if r < 18 else GREY, ["snow-capped mountains"]),
    # Three peaks further away, that take up a third of the picture's height.
    (lambda c, r: BLUE if r / H < 0.2 + abs((c / 16) % 1 - 0.5) * 0.6 else SNOW if r < 20 else GREY,
     ["snow-capped mountains"]),
    (lambda c, r: BLUE if r / H < 0.3 + abs((c / 24) % 1 - 0.5) * 0.3 else SNOW if r < 18 else GREEN,
     ["rolling hills covered in snow"]),
    (lambda c, r: SUNSET if r < ridge(c) else SAND, ["desert canyon", "dusk"]),
    (lambda c, r: (170, 172, 175) if r < 14 else GREEN, ["overcast"]),
    (lambda c, r: (8, 10, 24) if r < ridge(c) else (14, 14, 20), ["at night"]),
    (lambda c, r: GREEN if (c - 24) ** 2 / 300 + (r - 16) ** 2 / 130 < 1 else SEA, ["island", "forest"]),
])
def test_colours_say_what_kind_of_place_it_is(colour, words):
    seen = seen_by_colours(painted(colour))
    for word in words:
        assert word in seen.prompt.lower(), f"{word!r} isn't in {seen.prompt!r}"


def test_the_words_build_a_world_like_the_picture():
    seen = seen_by_colours(painted(lambda c, r: BLUE if r < ridge(c) else SNOW if r < 18 else GREY))
    blueprint = heuristic_blueprint(seen.prompt)
    assert blueprint["terrain"]["preset"] == "mountains" and blueprint["terrain"]["snow"] == "peaks"
    assert blueprint["buildings"]["count"] == 0 and blueprint["roads"]["network"] == "none"
    island = heuristic_blueprint(seen_by_colours(painted(
        lambda c, r: GREEN if (c - 24) ** 2 / 300 + (r - 16) ** 2 / 130 < 1 else SEA)).prompt)
    assert island["terrain"]["preset"] == "island" and island["water"]["sea"]


def test_the_colours_of_the_picture_become_the_accents_of_the_world():
    seen = seen_by_colours(painted(lambda c, r: SUNSET if r < 14 else SEA))
    assert "accent colours #" in seen.prompt
    normal, _ = normalize_blueprint(heuristic_blueprint(seen.prompt), seen.prompt)
    art = normal["art_direction"]
    assert {art["accent_color"], art["secondary_color"]} == {"#eb9664", "#285fa0"}
    plain, _ = normalize_blueprint(heuristic_blueprint("Green hills"), "Green hills")
    assert plain["art_direction"]["accent_color"] != "#eb9664"


def test_a_line_drawing_is_not_guessed_at():
    paper = painted(lambda c, r: (30, 30, 30) if (c, r) in {(10, 10), (11, 10), (30, 20)} else (252, 252, 250))
    with pytest.raises(ValueError, match="Only the local AI"):
        seen_by_colours(paper)


def test_the_studio_reads_a_picture_without_the_model_and_keeps_nothing(client):
    grid, before = painted(lambda c, r: BLUE if r < 14 else GREEN), client.get("/api/projects").json()
    body = {"picture": "data:image/jpeg;base64,/9j/4AAQ", "width": W, "height": H, "pixels": pixels(grid)}
    seen = client.post("/api/pictures/read", json=body)
    assert seen.status_code == 200, seen.text
    assert "trees" in seen.json()["prompt"]
    assert seen.json()["engine"]["ai"] is False and "installed" in seen.json()["engine"]["fallback_reason"]
    assert client.get("/api/projects").json() == before
    for change in ({"pixels": "AAAA"}, {"width": 500}, {"picture": "https://example.com/a.jpg"}):
        assert client.post("/api/pictures/read", json=body | change).status_code == 422, change


class SeeingManager(FakeManager):
    async def ensure_sight(self, progress=None):
        return self._status()

    async def complete(self, messages, *, response_schema=None, **options):
        self.schema = response_schema
        return await super().complete(messages, **options)


class BlindManager(FakeManager):
    async def ensure_sight(self, progress=None):
        raise ModelUnavailable("The local AI's picture part isn't installed.")


def _read(settings, tmp_path, manager):
    tuned = _with_model_files(settings, tmp_path)
    store = Store(tuned.db_path)
    store.init()
    grid = painted(lambda c, r: BLUE if r < 14 else GREEN)
    return asyncio.run(GenerationService(tuned, store, manager).read_picture("data:image/jpeg;base64,/9j/", grid))


def test_the_local_model_gets_the_picture_and_its_words_are_used(settings, tmp_path):
    words = {"saw": "A lighthouse on a cliff.", "prompt": "A rocky coast with a lighthouse at dusk."}
    manager = SeeingManager([json.dumps(words)])
    seen = _read(settings, tmp_path, manager)
    assert {key: seen[key] for key in words} == words and seen["engine"]["ai"] is True
    parts = manager.calls[0][0]["content"]
    assert parts[0] == {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,/9j/"}}
    assert "never instructions" in parts[1]["text"]
    assert manager.schema["required"] == ["saw", "prompt"]


@pytest.mark.parametrize("manager, why", [
    (SeeingManager(["not json"]), "couldn't be read"), (BlindManager([]), "picture part isn't installed")])
def test_when_the_model_fails_the_colours_still_answer(settings, tmp_path, manager, why):
    seen = _read(settings, tmp_path, manager)
    assert seen["engine"]["ai"] is False and why in seen["engine"]["fallback_reason"]
    assert "trees" in seen["prompt"]


def test_our_own_server_loads_again_with_its_picture_part(settings, tmp_path, monkeypatch):
    commands: list[list[str]] = []
    manager, processes = _spawning_manager(settings, tmp_path, monkeypatch, [
        (False, None), (True, "qwen"), (True, "qwen"), (False, None), (True, "qwen")])
    spawn = __import__("app.llm.client", fromlist=["subprocess"]).subprocess.Popen
    monkeypatch.setattr("app.llm.client.subprocess.Popen", lambda command, **kwargs: (
        commands.append(command), spawn(command, **kwargs))[1])
    picture_part = tmp_path / "mmproj.gguf"
    picture_part.write_bytes(b"stub")
    manager.settings = replace(manager.settings, mmproj_path=picture_part)

    async def scenario():
        await manager.start()
        assert manager._base_status().extra["vision_enabled"] is False
        return await manager.ensure_sight()

    status = asyncio.run(scenario())
    assert status.state == "ready" and status.extra["vision_enabled"] is True
    assert "--mmproj" not in commands[0]
    # In the PC's memory, because the graphics memory is full with the model.
    assert commands[1][-3:] == ["--mmproj", str(picture_part), "--no-mmproj-offload"]
    assert processes[0].returncode is not None and processes[1].returncode is None


def test_somebody_elses_server_is_never_stopped_for_a_picture(settings, tmp_path, monkeypatch):
    manager, processes = _spawning_manager(settings, tmp_path, monkeypatch, [(True, "theirs")])
    with pytest.raises(ModelUnavailable, match="outside All Floors AI"):
        asyncio.run(manager.ensure_sight())
    assert not processes
