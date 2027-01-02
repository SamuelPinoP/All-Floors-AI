"""How loud and how high the sounds of a world are (#98)."""

import pytest
from pydantic import ValidationError

from app.services.scene_edits import SetSound
from app.services.sound_mix import left_out, sound_wanted, with_sound
from app.world_file import read_world, write_world


@pytest.fixture
def world(client):
    project = client.get("/api/projects").json()["projects"][0]
    return client, f"/api/projects/{project['id']}"


def edit(client, url, **command):
    return client.post(f"{url}/edits", json={"commands": [{"type": "set_sound", **command}]})


def test_steps_are_turned_down_undone_and_kept_in_a_world_file(world):
    client, url = world
    made = edit(client, url, of="steps", volume=0.4)
    assert made.status_code == 200, made.text
    assert made.json()["project"]["preview"]["sound"] == {"steps": {"volume": 0.4, "pitch": 1}}
    opened, _ = read_world(write_world(made.json()["project"]))
    assert opened["preview"]["sound"] == {"steps": {"volume": 0.4, "pitch": 1}}
    # A single sound keeps what was said about its volume when its pitch changes.
    edit(client, url, of="door", volume=0.5)
    now = edit(client, url, of="door", pitch=0.8).json()["project"]["preview"]["sound"]
    assert now["door"] == {"volume": 0.5, "pitch": 0.8}
    assert client.post(f"{url}/rebuild").json()["preview"]["sound"] == now
    client.post(f"{url}/edits/history/1")
    assert client.get(url).json()["preview"]["sound"] == {"steps": {"volume": 0.4, "pitch": 1}}
    # Back to how it came, nothing is left to remember.
    assert "sound" not in edit(client, url, of="steps", volume=1).json()["project"]["preview"]


def test_music_is_turned_down_where_there_is_some(world):
    client, url = world
    missing = edit(client, url, of="music", by=0.5)
    assert missing.status_code == 422 and "no music yet" in missing.text
    client.post(f"{url}/edits", json={"commands": [{"type": "set_music", "piece": "snow"}]})
    assert edit(client, url, of="music", by=0.5).json()["project"]["preview"]["music"]["volume"] == 0.5
    now = edit(client, url, of="everything", by=0.5).json()["project"]["preview"]
    assert now["music"]["volume"] == 0.25
    assert {name: own["volume"] for name, own in now["sound"].items()} == dict.fromkeys(
        ("steps", "nature", "things", "fights"), 0.5)


@pytest.mark.parametrize("command", [{"of": "steps"}, {"of": "polka", "volume": 1}, {"of": "steps", "volume": 9},
                                     {"of": "music", "pitch": 2}])
def test_what_makes_no_sense_changes_nothing(world, command):
    client, url = world
    assert edit(client, url, **command).status_code == 422
    assert "sound" not in client.get(url).json()["preview"]


def test_no_change_leaves_the_loudest():
    preview = {"sound": {"steps": {"volume": 1.8, "pitch": 1}}}
    assert with_sound(preview, "steps", None, 4, None)[0]["steps"]["volume"] == 2


def test_a_little_quieter_is_always_quieter():
    volume = 0.2
    for expected in (0.15, 0.1, 0.05, 0):
        volume = with_sound({"sound": {"steps": {"volume": volume}}}, "steps", None, 0.85, None)[0]["steps"]["volume"]
        assert volume == expected


@pytest.mark.parametrize(("text", "of", "change"), [
    ("Make the steps quieter", "steps", {"by": 0.7}), ("make the footsteps much quieter", "steps", {"by": 0.49}),
    ("Turn down the footsteps", "steps", {"by": 0.7}), ("turn the steps down a little", "steps", {"by": 0.85}),
    ("The steps are too loud", "steps", {"by": 0.6}),
    ("I think the volume of the steps is too high", "steps", {"by": 0.6}),
    ("Mute the crickets", "crickets", {"volume": 0}),
    ("Lower the volume of the steps", "steps", {"by": 0.7}), ("Lower the music", "music", {"by": 0.7}),
    ("make the music quieter", "music", {"by": 0.7}), ("mute the birds", "bird", {"volume": 0}),
    ("Set the music to 30%", "music", {"volume": 0.3}),
    ("set the volume of the rain to 150 percent", "rain", {"volume": 1.5}),
    ("make the steps on grass louder", "step-grass", {"by": 1.35}), ("Turn the sound down", "everything", {"by": 0.7}),
    ("The lightning is too loud", "lightning", {"by": 0.6}), ("make fireballs quieter", "fireball", {"by": 0.7}),
    ("I can't hear the river", "stream", {"by": 1.6}), ("please make the wind softer", "wind", {"by": 0.7}),
])
def test_the_chat_knows_what_is_too_loud(text, of, change):
    assert sound_wanted(text) == {"type": "set_sound", "of": of, **change}


@pytest.mark.parametrize("text", [
    "Lower the wind", "turn down the rain", "raise the steps", "make the house louder", "make the river wider",
    "Add steps to the house", "make it quieter here", "lower the land to 20%", "turn off the lights",
    "Play quiet music",
])
def test_the_chat_does_not_guess(text):
    assert sound_wanted(text) is None


def test_the_answer_says_how_loud_it_is_now(world):
    client, url = world
    say = lambda text: client.post(f"{url}/chat/edits", json={"message": text}).json()["reply"]  # noqa: E731
    assert say("Make the steps quieter") == "Set the steps to 70%."
    assert say("Make the steps quieter") == "Set the steps to 50%."
    assert say("Mute the birds") == "Turned the birds off."


@pytest.mark.parametrize(("sentence", "of", "chosen"), [
    ("Use the boots for running", "run", "boots"), ("change the running sound to bare feet", "run", "barefoot"),
    ("run in sneakers", "run", "trainers"), ("Use the gusty wind sound", "wind", "gusts"),
    ("change the wind sound to open land", "wind", "open"), ("use the soft water sounds", "swim", "soft"),
])
def test_the_chat_chooses_a_set_of_a_sound(sentence, of, chosen):
    assert sound_wanted(sentence) == {"type": "set_sound", "of": of, "set": chosen}


@pytest.mark.parametrize("sentence", ["give me a soft wind", "I want a gentle wind", "add boots", "run"])
def test_a_soft_wind_is_weather(sentence):
    assert sound_wanted(sentence) is None


def test_each_sound_has_sets_of_its_own_and_the_first_is_not_kept():
    sound, _ = with_sound({}, "wind", None, None, None, chosen="gusts")
    assert sound == {"wind": {"volume": 1, "pitch": 1, "set": "gusts"}}
    assert with_sound({"sound": sound}, "wind", None, None, None, chosen="breeze")[0] == {}
    for of, wrong in (("wind", "boots"), ("run", "soft"), ("bird", "breeze"), ("steps", "boots")):
        with pytest.raises(ValidationError):
            SetSound(type="set_sound", of=of, set=wrong)
    assert SetSound(type="set_sound", of="run", set="barefoot").set == "barefoot"


def test_a_game_takes_the_chosen_sets_only():
    assert left_out({"run": {"set": "boots"}}) == {
        "run-trainers.mp3", "run-barefoot.mp3", "wind-open.mp3", "wind-gusts.mp3", "water-soft.mp3", "water-deep.mp3"}
