"""A new world has only the sounds of moving until somebody asks for more (#522)."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from app.engines.blockout import build_preview
from app.orchestrator.heuristic import heuristic_blueprint
from app.orchestrator.normalize import normalize_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.sound_mix import NATURE, asked_for, quiet_but_for, silent, sound_wanted, with_nature, with_sound


def _plan(prompt: str) -> EnvironmentBlueprint:
    return EnvironmentBlueprint.model_validate(normalize_blueprint(heuristic_blueprint(prompt), prompt)[0])


def test_the_studio_lists_the_same_sounds_of_nature():
    studio = Path(__file__).parents[2] / "frontend" / "src" / "sound" / "mix.ts"
    listed = re.search(r"NATURE = \[([^\]]*)\]", studio.read_text(encoding="utf-8"))
    assert listed and re.findall(r"\w+", listed[1]) == list(NATURE)


def test_a_new_world_is_quiet_and_an_older_one_stays_as_it_was():
    plan = _plan("A small village by a lake with trees")
    sound = build_preview(plan)["sound"]
    assert silent(sound) and set(sound) == set(NATURE)
    old = {key: value for key, value in plan.model_dump().items() if key != "heard"}
    assert "sound" not in build_preview(EnvironmentBlueprint.model_validate(old))


@pytest.mark.parametrize(("prompt", "heard"), [
    ("A beach with the sound of waves", ["shore"]), ("A forest with birds singing", ["bird"]),
    ("A windy hill with howling wind", ["wind"]), ("A jungle with nature sounds", list(NATURE)),
    ("A forest where you can hear crickets at night", ["crickets"]),
    ("A windy beach with birds and waves", []), ("A town in the rain, without any sounds of rain", []),
])
def test_a_prompt_that_asks_for_a_sound_gets_it(prompt, heard):
    assert asked_for(prompt) == heard
    assert all(name not in quiet_but_for(asked_for(prompt)) for name in heard)


@pytest.mark.parametrize(("message", "change"), [
    ("add wind", {"of": "wind", "on": True}), ("Please add birds", {"of": "bird", "on": True}),
    ("add nature sounds", {"of": "nature", "on": True}), ("I want to hear the river", {"of": "stream", "on": True}),
    ("add the sound of rain", {"of": "rain", "on": True}), ("turn the birds back on", {"of": "bird", "on": True}),
    ("no more crickets", {"of": "crickets", "volume": 0}),
    ("turn off the sound of the wind", {"of": "wind", "volume": 0}),
])
def test_the_chat_turns_each_one_on_and_off(message, change):
    assert sound_wanted(message) == {"type": "set_sound", **change}


@pytest.mark.parametrize("message", [
    "add rain", "stop the rain", "add a river", "remove the river", "add leaves", "stop the wind",
])
def test_words_about_the_world_are_not_about_its_sounds(message):
    assert sound_wanted(message) is None


def test_one_sound_comes_and_the_others_stay_away():
    sound, _ = with_nature({"sound": quiet_but_for([])}, "bird")
    assert "bird" not in sound and sound["wind"]["volume"] == 0
    assert with_nature({"sound": sound}, "nature")[0] == {}
    # What somebody made quieter stays that way.
    assert with_nature({"sound": {"wind": {"volume": 0.4, "pitch": 1}}}, "nature")[0]["wind"]["volume"] == 0.4


def test_the_slider_of_nature_brings_it_back():
    sound, _ = with_sound({"sound": quiet_but_for([])}, "nature", 0.6, None, None)
    assert sound == {"nature": {"volume": 0.6, "pitch": 1}}
    one, _ = with_sound({"sound": quiet_but_for(["wind"])}, "nature", 0.6, None, None)
    assert one["bird"]["volume"] == 0


def test_the_chat_says_what_it_turned_on(client):
    project = client.get("/api/projects").json()["projects"][0]["id"]
    for message, reply in (("Add birds", "Turned the birds on."), ("Turn off the birds", "Turned the birds off."),
                           ("Add nature sounds", "Turned the sounds of nature on."),
                           ("Turn off the birds", "Turned the birds off.")):
        said = client.post(f"/api/projects/{project}/chat/edits", json={"message": message})
        assert said.json()["reply"] == reply
    assert client.get(f"/api/projects/{project}").json()["preview"]["sound"] == {"bird": {"volume": 0, "pitch": 1}}
