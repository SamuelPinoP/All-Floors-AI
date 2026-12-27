"""Taking a sound to another program, and choosing between its versions, in words (#456)."""

import json
from pathlib import Path

import pytest

from app.services.further_chat import _PROGRAMS, Wish, read
from test_handover import add, world  # noqa: F401

STUDIOS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "studios" / "studios.json"


@pytest.mark.parametrize(("text", "wish"), [
    ("Improve the footsteps", Wish("step-grass")),
    ("Can you take the music further?", Wish("music")),
    ("Open the door sound in Audacity", Wish("door", "audacity")),
    ("open the sound of the door in REAPER.", Wish("door", "reaper")),
    ("Clean up the rain sound in iZotope RX 11", Wish("rain", "rx")),
    ("Send the steps on snow to another studio", Wish("step-snow")),
    ("Improve the sound of the bell", Wish("bell")),
    ("Use the first version of the bell again", Wish("bell", version="first")),
    ("use the improved music", Wish("music", version="newest")),
])
def test_sentences_about_taking_a_sound_further(text, wish):
    assert read(text) == wish


@pytest.mark.parametrize("text", [
    "Improve the trees", "improve the door", "Improve the water", "improve the steps", "take the wind further",
    "Make the steps quieter", "Open the castle in Blender", "use the old door", "Improve the fire spells",
    "Add music", "clean the river",
])
def test_how_a_thing_looks_is_another_matter(text):
    assert read(text) is None


def test_the_named_programs_are_in_the_studios_list():
    listed = {studio["id"] for studio in json.loads(STUDIOS.read_text(encoding="utf-8"))}
    assert set(_PROGRAMS) <= listed


def test_the_answer_offers_the_way_there_and_stays_in_the_chat(world):  # noqa: F811
    client, url, _ = world
    before = client.get(url).json()["preview"]
    made = client.post(f"{url}/chat/edits", json={"message": "Open the door sound in Audacity"}).json()
    assert made["further"] == {"of": "door", "program": "audacity"} and made["changes"] == []
    saved = client.get(url).json()
    assert saved["chat_messages"][-1]["further"] == made["further"] and saved["preview"] == before
    steps = client.post(f"{url}/chat/edits", json={"message": "Improve the footsteps"}).json()
    assert "steps on grass" in steps["reply"] and "own steps" in steps["reply"]
    # There's nothing to take anywhere in a world without music.
    silent = client.post(f"{url}/chat/edits", json={"message": "Take the music further"}).json()
    assert "no music yet" in silent["reply"] and "further" not in silent


def test_a_version_is_chosen_in_words_and_undone(world):  # noqa: F811
    client, url, _ = world
    say = lambda text: client.post(f"{url}/chat/edits", json={"message": text}).json()  # noqa: E731
    assert "only one version" in say("Use the first version of the door")["reply"]
    add(client, url, "door", 5, heard="door-open")
    better = client.get(url).json()["preview"]["sound"]
    said = say("Use the first version of the door")
    assert said["changes"] and "further" not in said
    assert client.get(url).json()["preview"].get("sound") != better
    say("Use the improved version of the door")
    assert client.get(url).json()["preview"]["sound"] == better
