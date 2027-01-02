"""Reading how somebody should look from ordinary words, and changing them afterwards."""

from __future__ import annotations

import asyncio
import random
import re
import sys
from pathlib import Path
from typing import get_args

import pytest

from app.engines import figure as figures
from app.engines import people
from app.services import people_chat
from app.services.describe import now, read_looks, wear
from app.services.people_chat import CannotDirect

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.eval_chat import chat, seed_project  # noqa: E402

STUDIO = (ROOT / "frontend" / "src" / "viewport" / "people" / "figure.ts").read_text(encoding="utf-8")


def somebody(**change) -> people.Person:
    look, _ = people.new_person(random.Random(7), people.RURAL, "adult", "man")
    plain = {"build": 1.0, "top": "tee", "hat": "none", "beard": "none", "face": 4211}
    return people.Person.model_validate(look.model_dump() | plain | change)


@pytest.mark.parametrize(
    ("ours", "list_"),
    [
        (figures.Cut, "CUTS"),
        (figures.Outfit, "OUTFITS"),
        (figures.Footwear, "FOOTWEAR"),
        (figures.Glasses, "GLASSES"),
    ],
)
def test_the_studio_offers_what_can_be_saved(ours, list_):
    offered = STUDIO[STUDIO.index(f"export const {list_}") :]
    assert set(re.findall(r'value: "([\w-]+)"', offered[: offered.index("];")])) == set(get_args(ours))


def test_the_studio_shapes_the_same_parts():
    traits = STUDIO[STUDIO.index("export const FEATURES = {") : STUDIO.index("} as const satisfies")]
    assert re.findall(r"^  (\w+): \{ label", traits, re.M) == list(get_args(figures.Feature))


def test_the_dice_are_those_of_the_studio():
    """The same numbers as in figure.test.ts, so that "a bigger nose" starts from the nose somebody has."""
    has = now(somebody(), "4211")
    assert [round(has[name], 6) for name in ("fullness", "chinWidth", "noseLength")] == [-0.320242, 0.362579, 0.269017]
    assert [round(has[name], 4) for name in ("weight", "muscle", "years")] == [0.1046, 0.0878, 25]


LOOKS = {
    "an old man with a grey beard and a yellow jacket": {
        "beard": "full", "years": 72, "outfit": "jacket", "jacket": "#dcb63f",
    },
    "a tall skinny teenager with curly black hair, round glasses and a green t-shirt": {
        "years": 16, "weight": -0.75, "hairstyle": "curly", "glasses": "round", "outfit": "tee", "jacket": "#4d7a4f",
    },
    "pale, with freckles, a scar on the cheek and red lipstick": {"scar": "cheek", "freckles": 0.95},
    "in his fifties, muscular, bald, a broken nose and stubble": {
        "years": 55, "hairstyle": "bald", "noseHump": 0.8, "stubble": 0.9,
    },
    "a long white beard and black hair": {"beardLength": 0.7, "beardColor": "#f2f0e8"},
    "a double chin, big ears and a wide jaw": {"doubleChin": 0.95, "jaw": 0.8, "earSize": 0.6},
    "a long brown coat and a white shirt": {"outfit": "long-coat", "jacket": "#7a5236", "shirt": "#f2f0e8"},
    "a raincoat with a hood": {"outfit": "raincoat", "top": "coat"},
    "a black suit and sunglasses": {"outfit": "black-suit", "glasses": "sun", "footwear": None},
}  # fmt: skip


@pytest.mark.parametrize(("words", "wanted"), LOOKS.items())
def test_words_become_a_look(words, wanted):
    look, _ = wear(somebody(), 1.78, read_looks(words), "4211")
    marks = (look.figure.marks or figures.Marks()).model_dump()
    flat = look.model_dump() | look.figure.model_dump() | look.figure.shape | marks
    assert {name: flat.get(name) for name in wanted} == wanted
    assert not read_looks(words).left


def test_changes_are_steps_from_how_somebody_is():
    look, height = wear(somebody(), 1.78, read_looks("older, taller and with a bigger nose"), "4211")
    before = now(somebody(), "4211")
    assert look.figure.years > before["years"] and height > 1.8
    assert look.figure.shape["noseLength"] > before["noseLength"]
    # "His jacket green" is about the jacket that is on already, and a green suit is another one.
    suit = wear(somebody(), 1.78, read_looks("a grey suit"), "4211")[0]
    dyed = wear(suit, 1.78, read_looks("jacket green", worn=True), "4211")[0]
    assert dyed.figure.outfit == suit.figure.outfit and dyed.jacket == "#4d7a4f" and dyed.shirt == suit.shirt


def test_nothing_is_dropped_without_a_word():
    wish = read_looks("a woman in armour with a sword, a hood and a blorpy face")
    assert {"armour", "a sword", "a hood"} <= set(wish.missing)
    assert wish.left == "blorpy"
    with pytest.raises(CannotDirect, match="can't make a crown yet"):
        people_chat.dress(somebody(), "a crown")


@pytest.fixture()
def say(client):
    state = client.app.state
    base = asyncio.run(seed_project(state.generation, state.store))

    def speak(words: str, selected: str | None = None):
        result = asyncio.run(chat(state.generation, base["id"], words, selected_object_id=selected))
        everyone = {obj["id"]: obj for obj in result["project"]["preview"]["objects"] if obj["kind"] == "person"}
        ids = [change["object_id"] for change in result["changes"]]
        return result["reply"], everyone.get(ids[0]) if ids else None

    speak.state, speak.id = state, base["id"]
    return speak


def test_somebody_is_made_from_a_description_and_changed_in_words(say):
    reply, made = say("Create an old fisherman with a grey beard and a yellow raincoat by the house")
    look = made["person"]
    assert look["body"] == "man" and look["beard"] == "full" and look["figure"]["years"] == 72
    assert look["described"] == "old fisherman with a grey beard and a yellow raincoat"
    assert reply == "Added a fisherman by the house: grey beard and yellow raincoat."
    assert (look["top"], look["figure"]["outfit"], look["jacket"]) == ("coat", "raincoat", "#dcb63f")

    _, older = say("Make him older and give him a bigger nose", made["id"])
    assert older["id"] == made["id"] and older["person"]["figure"]["years"] > 72
    # Bigger than the one this face has by itself, which the dice may have made small.
    own = now(people.Person.model_validate(look), str(look["face"]))["noseLength"]
    assert older["person"]["face"] == look["face"] and older["person"]["figure"]["shape"]["noseLength"] > own + 0.2

    _, shaved = say("remove the beard", made["id"])
    assert shaved["person"]["beard"] == "none"

    reply, other = say("Make a different one", made["id"])
    assert reply.startswith("Fisherman is somebody else now")
    assert other["id"] == made["id"] and other["person"]["face"] != look["face"]
    assert other["person"]["beard"] == "full" and other["person"]["described"] == look["described"]


def test_a_change_can_be_taken_back_and_is_saved(say, client):
    _, made = say("Make a young woman with long red hair and freckles by the house")
    say("give her blue skin and pointed ears", made["id"])
    saved = say.state.store.get(say.id)["preview"]["objects"]
    now_ = next(obj for obj in saved if obj["id"] == made["id"])
    assert now_["person"]["figure"]["shape"]["earPoint"] == 1
    steps = client.get(f"/api/projects/{say.id}").json()["edit_history"]["cursor"]
    undone = client.post(f"/api/projects/{say.id}/edits/history/{steps - 1}").json()
    before = next(obj for obj in undone["preview"]["objects"] if obj["id"] == made["id"])
    assert before["person"] == made["person"]


@pytest.mark.parametrize(
    ("words", "reply"),
    [
        ("make a dog", 'Say "add a dog that attacks me"'),
        ("create a mermaid", "I have no body for a mermaid yet"),
        ("a knight in shining armour", "can't make armour yet"),
        ("add a pirate with an eye patch and a hook", "can't make an eye patch and a hook yet"),
    ],
)
def test_what_cannot_be_made_is_said(say, words, reply):
    assert reply in say(words)[0]


def test_a_black_blacksmith_is_not_dressed_in_black(say):
    reply, made = say("Create a muscular black blacksmith with a scar on his cheek")
    assert "black skin" in reply and "understand" not in reply
    assert (made["person"]["skin"], made["person"]["beard"]) == (read_looks("black skin").change["skin"], "none")


def test_sentences_about_other_things_are_left_alone(say):
    for words in ("make the house taller", "Add a lighthouse", "make a sound of a man walking", "Add a man's statue"):
        project = say.state.store.get(say.id)
        assert people_chat.read(words, project, None, strict=False) is None, words
