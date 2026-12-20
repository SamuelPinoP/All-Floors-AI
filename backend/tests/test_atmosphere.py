import pytest
from pydantic import ValidationError

from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.atmosphere import AtmosphereSettings, AtmosphereTrack
from app.services.chat_edit_fallback import deterministic_edit
from app.services.scene_edits import SceneEditBatch, apply_object_commands, apply_scene_edit_log


def test_atmosphere_tracks_validate_keyframe_order():
    settings = AtmosphereSettings()
    with pytest.raises(ValidationError):
        AtmosphereTrack(keyframes=[{"time": 0.8, "settings": settings}, {"time": 0.2, "settings": settings}])
    with pytest.raises(ValidationError):
        AtmosphereTrack(keyframes=[{"time": 0.5, "settings": settings}] * 2)


def test_presets_and_tracks_replay_and_chat():
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A pine valley"))
    original = {"objects": []}
    batch = SceneEditBatch.model_validate({"commands": [
        {"type": "apply_atmosphere_preset", "name": "Rainy forest"},
        {"type": "save_atmosphere_preset", "name": "My rain", "settings": {"rain": 0.9}},
        {"type": "apply_atmosphere_preset", "name": "My rain"},
        {"type": "set_wind", "wind": {"direction": 90, "strength": 1}},
    ]})
    edited, log, _ = apply_object_commands(blueprint, original, batch.commands)
    replay = apply_scene_edit_log(blueprint, original, log)
    assert replay["atmosphere"] == edited["atmosphere"]
    assert replay["atmosphere_presets"] == edited["atmosphere_presets"]
    assert replay["atmosphere"]["settings"]["wind"]["direction"] == 90
    proposal = deterministic_edit("Apply the Rainy forest preset", {}, None)
    assert proposal.commands[0].name == "Rainy forest"


def test_legacy_lighting_updates_atmosphere():
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A valley"))
    original = {"objects": [], "atmosphere": AtmosphereTrack().model_dump(mode="json")}
    batch = SceneEditBatch.model_validate({
        "commands": [{"type": "set_lighting", "time_of_day": "night", "weather": "rain"}]
    })
    edited, log, _ = apply_object_commands(blueprint, original, batch.commands)
    assert edited["atmosphere"]["settings"]["hour"] == 0
    assert edited["atmosphere"]["settings"]["rain"] == 0.8
    assert apply_scene_edit_log(blueprint, original, log)["atmosphere"] == edited["atmosphere"]
