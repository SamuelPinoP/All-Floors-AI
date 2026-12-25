"""Storms and snow, from the words of a prompt to the sky settings the studio draws."""

import pytest

from app.engines.blockout import build_preview
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.atmosphere import STORM_WIND, AtmosphereTrack
from app.services.chat_edit_fallback import deterministic_edit
from app.services.scene_edits import SceneEditBatch, apply_object_commands, apply_scene_edit_log


@pytest.mark.parametrize("prompt, weather", [
    ("A coast in a thunderstorm", "storm"),
    ("A stormy sea with a lighthouse", "storm"),
    ("A village while it is snowing", "snow"),
    ("A mountain pass in a blizzard", "snow"),
    ("A town on a rainy day", "rain"),
    # Snow on the ground and dust in the air are not snowfall and rain.
    ("A valley under snowy peaks", "clear"),
    ("A desert town in a sandstorm", "foggy"),
])
def test_prompts_choose_the_weather(prompt, weather):
    assert heuristic_blueprint(prompt)["lighting"]["weather"] == weather


@pytest.mark.parametrize("weather, rain, snow", [("storm", 1, 0), ("snow", 0, 0.8), ("rain", 0.8, 0), ("clear", 0, 0)])
def test_choosing_weather_sets_the_sky(weather, rain, snow):
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A valley"))
    original = {"objects": [], "atmosphere": AtmosphereTrack().model_dump(mode="json")}
    batch = SceneEditBatch.model_validate({"commands": [{"type": "set_lighting", "weather": weather}]})
    edited, log, _ = apply_object_commands(blueprint, original, batch.commands)
    settings = edited["atmosphere"]["settings"]
    assert (settings["rain"], settings["snow"]) == (rain, snow)
    # Only a storm changes the wind.
    calm = original["atmosphere"]["settings"]["wind"]["strength"]
    assert settings["wind"]["strength"] == (STORM_WIND if weather == "storm" else calm)
    assert apply_scene_edit_log(blueprint, original, log)["atmosphere"] == edited["atmosphere"]


@pytest.mark.parametrize("message, weather", [("Make it stormy", "storm"), ("Make it snowy", "snow")])
def test_chat_understands_storms_and_snow(message, weather):
    proposal = deterministic_edit(message, {"objects": []}, None)
    assert proposal.commands[0].weather == weather


def test_a_storm_falls_as_rain_in_the_preview():
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A small stormy valley"))
    lighting = build_preview(blueprint)["lighting"]
    assert lighting["weather"] == "storm"
    assert lighting["rain"] is True
