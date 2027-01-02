"""Enemies made of anything: their parts, the sentences that make them and what the chat says about them (#441)."""

from __future__ import annotations

import pytest
from app.engines.game_export import sounds_in
from app.services.chat_edit_fallback import deterministic_edit
from app.services.enemy_words import changed, enemy_added, enemy_wanted, foe_in_words, foe_of
from app.services.pieces import PIECES
from app.services.parts import Parts, behaviour, read_parts
from app.services.scene_edits import SceneEditError, _fitting_parts
from pydantic import ValidationError

CHEST = {"id": "chest", "kind": "crate", "label": "Chest", "position": [4, 0, 4], "size": [1, 1, 1], "rotation_y": 0}
MARA = {"id": "mara", "kind": "person", "label": "Mara", "position": [8, 0, 4], "size": [0.5, 1.7, 0.4],
        "rotation_y": 0}
GOLEM = {"id": "golem", "kind": "prop", "prop_kind": "golem", "label": "Stone golem", "position": [0, 0, 4],
         "size": [3.4, 3.6, 1.6], "rotation_y": 0, "parts": {"foe": {"health": 300, "attacks": [{"how": "strike"}]}}}


def world(*objects):
    return {"preview": {"objects": [dict(each) for each in objects]}}


def asked(message, *objects, selected=None):
    made = deterministic_edit(message, world(*objects), selected, sure=True)
    return made and [command.model_dump(mode="json", exclude_none=True) for command in made.commands]


def foe(message, *objects, selected=None):
    (change,) = asked(message, *objects, selected=selected)
    return change["parts"]["foe"]


def test_an_attack_only_has_what_it_can_use() -> None:
    attacks = [{"how": "throw"}, {"how": "cast", "element": "ice", "moves": "lob", "count": 3}]
    made = Parts.model_validate({"foe": {
        "moves": "fly", "hears": 12, "weak": ["fire"], "tough": ["ice"], "attacks": attacks}})
    assert made.saved()["foe"]["attacks"] == attacks
    for wrong in ({"attacks": [{"how": "throw", "element": "ice"}]}, {"attacks": []},
                  {"weak": ["ice"], "tough": ["ice"]}, {"moves": "swim"},
                  {"attacks": [{"how": "cast", "element": "dark"}]}, {"hears": -1}):
        with pytest.raises(ValidationError):
            Parts.model_validate({"foe": wrong})
    # A newer version may say more about an attack than this one knows.
    assert read_parts({"foe": {"attacks": [{"how": "charge", "horns": 2}], "eyes": 3}}).foe.attacks[0].how == "charge"
    # An enemy from before keeps its part as it was.
    assert Parts.model_validate({"foe": {}}).saved() == {
        "foe": {"health": 300, "speed": 1.7, "strength": 18, "notice": 22}}


@pytest.mark.parametrize(("message", "has"), [
    ("Make the chest an enemy", {}),
    ("Turn the chest into a monster", {}),
    ("Make the chest attack me", {}),
    ("The chest should hunt me", {}),
    ("Make the chest an enemy that flies and throws stones", {"moves": "fly", "attacks": [{"how": "throw"}]}),
    ("Make the chest a floating enemy that casts three fireballs one after the other",
     {"moves": "float", "attacks": [{"how": "cast", "element": "fire", "moves": "stream", "count": 3}]}),
    ("Make the chest an enemy with 80 health that charges at me and is weak to ice",
     {"health": 80, "attacks": [{"how": "charge"}], "weak": ["ice"]}),
    ("Make the chest a blind enemy that hears me from 20 meters", {"notice": 0, "hears": 20}),
    ("make the chest a crawling monster that can't hear and is immune to fire and lightning",
     {"moves": "crawl", "hears": 0, "tough": ["fire", "lightning"]}),
])
def test_a_thing_becomes_an_enemy(message, has) -> None:
    made = foe(message, CHEST, GOLEM)
    assert {name: made.get(name) for name in has} == has
    assert made["health"] == has.get("health", 300)


def test_a_person_can_be_one_and_it_is_who_is_chosen() -> None:
    (change,) = asked("Make Mara attack me", {**MARA, "parts": {"ally": {"stays": "follow"}}})
    assert change["object_ids"] == ["mara"] and "foe" in change["parts"] and "ally" not in change["parts"]
    (change,) = asked("Make it an enemy", CHEST, MARA, selected="chest")
    assert change["object_ids"] == ["chest"]
    # What used to open or roll comes for the player now.
    (change,) = asked("make the chest an enemy", {**CHEST, "parts": {
        "body": {"weight": 40}, "sound": {"name": "fire"}}})
    assert set(change["parts"]) - {"rules"} == {"foe", "sound"}


def test_an_enemy_changes_and_a_thing_that_is_none_does_not() -> None:
    assert foe("Make the stone golem fly", GOLEM)["moves"] == "fly"
    assert foe("the stone golem is weak to fire", GOLEM)["weak"] == ["fire"]
    assert foe("Make the stone golem stronger", GOLEM)["strength"] == pytest.approx(28.8)
    assert foe("Make the stone golem throw stones", GOLEM)["attacks"] == [{"how": "throw"}]
    assert foe("Make the stone golem also throw stones", GOLEM)["attacks"] == [{"how": "throw"}, {"how": "strike"}]
    for message in ("Make the chest fly", "the chest is weak to fire", "Make the chest stronger", "Make the chest red"):
        assert asked(message, CHEST) is None
    # Words that nobody here understood go on to the AI.
    assert asked("Make the chest an enemy that sings opera", CHEST) is None


@pytest.mark.parametrize("message", ["Stop the chest from attacking me", "Make the chest friendly",
                                     "The chest is no longer an enemy", "make the chest stop chasing me"])
def test_an_enemy_lets_the_player_be(message) -> None:
    (change,) = asked(message, {**CHEST, "parts": {"foe": {}, "sound": {"name": "fire"}}})
    assert set(change["parts"]) - {"rules"} == {"sound"}
    assert asked(message, CHEST) is None


@pytest.mark.parametrize(("message", "count", "kind", "has"), [
    ("Add an enemy that flies and throws stones", 1, "golem", {"moves": "fly", "attacks": [{"how": "throw"}]}),
    ("add two blind monsters that hear me", 2, "golem", {"notice": 0, "hears": 12}),
    ("Add three crates that attack me", 3, "crate", {}),
    ("create a car that charges at me", 1, "vehicle", {"attacks": [{"how": "charge"}]}),
])
def test_new_enemies_come_with_what_they_do(message, count, kind, has) -> None:
    made = asked(message)
    assert len(made) == count and {each["kind"] for each in made} == {kind}
    part = behaviour(made[0]["behaviour"], [1, 1, 1], text=made[0]["text"]).saved()["foe"]
    assert {name: part.get(name) for name in has} == has


def test_ordinary_sentences_stay_what_they_were() -> None:
    for message in ("add an enemy", "add a door that opens", "add a flying car", "add a bench with a lamp"):
        assert enemy_added(message) is None
    for message in ("make the house bigger", "make it rain", "the river is deep",
                    "Make Mara walk to the gate and wave"):
        wanted = enemy_wanted(message)
        assert wanted is None or wanted.becomes is False and wanted.left


def test_a_wraith_keeps_away_and_throws_cold_fire() -> None:
    (made,) = asked("Add a wraith") or [None]
    assert made["asset_id"] == "piece_wraith"
    usual = behaviour("enemy", [1.5, 2.75, 1.4], kind="wraith").saved()["foe"]
    assert usual["moves"] == "float" and usual["keeps"] == 9 and usual["attacks"][0]["color"] == "#63d2ff"
    assert PIECES["piece_wraith"]["parts"]["foe"] == usual
    # What somebody says about it wins, and the rest stays as a wraith has it.
    (made,) = asked("add a wraith that casts ice and keeps 15 meters away")
    part = behaviour(made["behaviour"], [1.5, 2.75, 1.4], text=made["text"], kind=made["kind"]).saved()["foe"]
    assert part["attacks"] == [{"how": "cast", "element": "ice"}] and part["keeps"] == 15 and part["moves"] == "float"
    assert foe("Make the chest an enemy that circles me and throws stones", CHEST)["keeps"] == 9
    assert foe_in_words(usual) == "floats, casts fire, circles you and hardly feels ice"


@pytest.mark.parametrize(("message", "change", "glow"), [
    ("Give the golem a deeper voice", {"pitch": 0.8}, None),
    ("Make the golem's voice much higher", {"pitch": 1.7}, None),
    ("Make the golem silent", {"voice": "none"}, None),
    ("Make the golem sound like breaking glass", {"voice": "glass"}, None),
    ("Make the golem glow blue", {}, "#5aa8ff"),
    ("Make the golem's cracks purple", {}, "#b56bff"),
])
def test_an_enemy_sounds_and_glows_as_somebody_says(message, change, glow) -> None:
    wanted = enemy_wanted(message)
    assert wanted and (wanted.target, wanted.change, wanted.glow, wanted.left) == ("the golem", change, glow, "")
    assert enemy_wanted("Make the radio quiet") is not None  # Whether the radio is an enemy is for whoever asks.


def test_trees_and_houses_stay_where_they_are() -> None:
    parts = Parts.model_validate({"foe": {}})
    for kind in ("tree", "building", "wall", "bridge"):
        with pytest.raises(SceneEditError, match="can't be an enemy"):
            _fitting_parts({**CHEST, "kind": kind}, [], parts)
    for obj in (CHEST, MARA, GOLEM):
        assert "foe" in _fitting_parts(obj, [], parts)


def test_the_answer_says_what_it_does_now() -> None:
    said = foe_in_words(foe_of("flies, throws stones and casts ice, is weak to fire"))
    assert said == "flies, casts ice, throws stones and is weak to fire"
    assert foe_in_words({}) == "walks and strikes"
    both = changed({"weak": ["fire", "ice"]}, {"tough": ["ice"]})
    assert both == {"weak": ["fire"], "tough": ["ice"]}


def test_a_game_takes_the_sounds_of_spells_that_only_enemies_cast(tmp_path) -> None:
    for name in ("ice-hit-1.mp3", "fire-cast.mp3", "golem-slam-1.mp3", "step-grass-1.mp3"):
        (tmp_path / name).write_bytes(b"x")
    casts, strikes = ({"objects": [{"parts": {"foe": {"attacks": [{"how": how}]}}}]} for how in ("cast", "strike"))
    assert len(sounds_in(casts, tmp_path)) == 4
    assert sorted(sounds_in(strikes, tmp_path)) == ["golem-slam-1.mp3", "step-grass-1.mp3"]
