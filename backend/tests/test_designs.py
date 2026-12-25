"""Several designs for one description: made, asked for again, picked, and kept."""

from __future__ import annotations

import asyncio
import random
import sys
from pathlib import Path

import pytest

from app.engines import people
from app.services import designs
from app.services.describe import read_looks
from app.services.designs import CLOTHES, HAIR, Recipe

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.eval_chat import seed_project  # noqa: E402


def recipe(**change) -> Recipe:
    plain = {"command": {}, "age": "adult", "body": "woman", "role": None, "noun": "woman", "words": ""}
    return Recipe(**(plain | change))


def outfit(design) -> str:
    return design["person"]["figure"]["outfit"]


def test_the_words_for_clothes_and_hair_are_ones_that_descriptions_know():
    for name, words in CLOTHES.items():
        found = read_looks(words).figure["outfit"]
        assert name in (found if isinstance(found, tuple) else (found,)), words
    for cuts in HAIR.values():
        assert all(read_looks(words).figure.get("cut") for words in cuts)


@pytest.mark.parametrize("seed", range(6))
def test_four_designs_differ_in_body_clothes_and_hair_and_keep_what_was_said(seed):
    made = designs.fresh(recipe(words="silver hair, green eyes"), people.RURAL, random.Random(seed))
    assert len(made) == 4 and len({design["name"] for design in made}) == 4
    looks = [design["person"] for design in made]
    assert len({look["figure"]["weight"] for look in looks}) == 4
    assert len({outfit(design) for design in made}) == 4
    assert len({look["figure"]["cut"] for look in looks}) >= 3
    assert len({look["face"] for look in looks}) == 4
    assert len({(look["hair"], look["eyes"]) for look in looks}) == 1
    # Some are like people, some like drawings, before anybody is asked which.
    assert sorted(look["figure"]["drawn"] for look in looks) == [0.0, 0.35, 0.7, 1.0]


def test_what_the_words_say_about_clothes_and_body_holds_in_every_design():
    asked = recipe(body="man", role="fisherman", noun="fisherman", words="very thin, a yellow raincoat, a grey beard")
    made = designs.fresh(asked, people.RURAL, random.Random(2))
    assert {outfit(design) for design in made} == {"raincoat"}
    assert {design["person"]["beard"] for design in made} == {"full"}
    assert len({design["person"]["figure"]["weight"] for design in made}) == 1


def test_more_like_one_changes_one_thing_in_each():
    asked = recipe()
    liked = designs.fresh(asked, people.RURAL, random.Random(4))[1]
    clothes, hair, face, colors = designs.alike(asked, liked, people.RURAL, random.Random(5))
    was = liked["person"]
    assert clothes["person"]["face"] == hair["person"]["face"] == colors["person"]["face"] == was["face"]
    assert outfit(clothes) != outfit(liked) and outfit(hair) == outfit(face) == outfit(colors) == outfit(liked)
    assert hair["person"]["figure"]["cut"] != was["figure"]["cut"]
    assert face["person"]["face"] != was["face"]
    assert colors["person"]["jacket"] != was["jacket"]


def test_answers_shape_the_next_ones():
    asked = recipe()
    assert designs.answered(asked, "drawn") == "More drawn"
    assert {d["person"]["figure"]["drawn"] for d in designs.fresh(asked, people.RURAL, random.Random(1))} == {1.0}
    young = designs.fresh(asked, people.RURAL, random.Random(1))
    designs.answered(asked, "older")
    old = designs.fresh(asked, people.RURAL, random.Random(1))
    for a, b in zip(young, old, strict=True):
        assert b["person"]["figure"]["years"] > (a["person"]["figure"]["years"] or 25)
    with pytest.raises(designs.NoDesign):
        designs.answered(asked, "rm -rf")


def test_a_description_is_answered_with_designs_and_the_picked_one_can_be_undone(client):
    state = client.app.state
    base = asyncio.run(seed_project(state.generation, state.store))["id"]

    def everyone(project) -> list[str]:
        return [obj["label"] for obj in project["preview"]["objects"] if obj["kind"] == "person"]

    before = everyone(state.store.get(base))
    said = asyncio.run(state.generation.chat_edit(base, "Make an old fisherman with a yellow raincoat and a crown"))
    assert "4 designs to pick from, for a fisherman" in said["reply"] and "crown" in said["reply"]
    assert everyone(said["project"]) == before and said["changes"] == []
    turn = said["project"]["chat_messages"][-1]
    url = f"/api/projects/{base}/designs/{turn['id']}"

    def another(wish) -> dict:
        return client.post(f"{url}/more", json=wish).json()["project"]["chat_messages"][-1]["designs"]

    more = another({"answer": "between"})
    liked = more["rounds"][1]["designs"][2]
    assert more["question"] == designs.CHANGE
    assert {design["person"]["figure"]["drawn"] for design in more["rounds"][1]["designs"]} == {0.5}
    more = another({"like": liked["id"]})
    assert [len(each["designs"]) for each in more["rounds"]] == [4, 4, 4]

    first = more["rounds"][0]["designs"][3]
    picked = client.post(f"{url}/pick", json={"design": first["id"]}).json()["project"]
    [new] = [obj for obj in picked["preview"]["objects"] if obj["kind"] == "person" and obj["label"] not in before]
    assert new["person"]["figure"] == first["person"]["figure"]
    assert new["person"]["described"].startswith("old fisherman")
    turn = picked["chat_messages"][-1]
    assert turn["reply"].startswith("Added a fisherman") and turn["edited_at"]
    assert turn["designs"]["picked"] == [first["id"]]
    # One that wasn't picked is still there, and stands beside the first with a name of its own.
    again = client.post(f"{url}/pick", json={"design": liked["id"]}).json()["project"]
    assert len(set(everyone(again))) == len(before) + 2
    cursor = again["edit_history"]["cursor"]
    undone = client.post(f"/api/projects/{base}/edits/history/{cursor - 1}").json()
    assert len(everyone(undone.get("project", undone))) == len(before) + 1

    assert client.post(f"{url}/pick", json={"design": "nobody"}).status_code == 422
    assert client.post(f"/api/projects/{base}/designs/none/more", json={}).status_code == 422
    assert client.post(f"/api/projects/none/designs/{turn['id']}/more", json={}).status_code == 404


def test_a_different_one_takes_the_same_place(client):
    state = client.app.state
    base = asyncio.run(seed_project(state.generation, state.store))["id"]
    mara = next(obj for obj in state.store.get(base)["preview"]["objects"] if obj["kind"] == "person")
    said = asyncio.run(state.generation.chat_edit(base, "Make a different one", selected_object_id=mara["id"]))
    turn = said["project"]["chat_messages"][-1]
    chosen = turn["designs"]["rounds"][0]["designs"][0]
    url = f"/api/projects/{base}/designs/{turn['id']}/pick"
    after = client.post(url, json={"design": chosen["id"]}).json()["project"]
    now = next(obj for obj in after["preview"]["objects"] if obj["id"] == mara["id"])
    assert now["position"] == mara["position"]
    assert now["person"]["face"] == chosen["person"]["face"] != mara["person"]["face"]


def shown(*names: str) -> dict:
    made = [{"id": name.split()[0].lower(), "name": name} for name in names]
    return {"rounds": [{"title": "First designs", "designs": made}]}


@pytest.mark.parametrize(
    ("message", "wish"),
    [
        ("The second one", {"pick": "broad"}),
        ("I'll take number 3, please", {"pick": "small"}),
        ("pick the lean one", {"pick": "lean"}),
        ("the last one", {"pick": "small"}),
        ("4", None),
        ("Others", {}),
        ("show me some others", {}),
        ("more like the broad one", {"like": "broad"}),
        ("More like 1", {"like": "lean"}),
        ("Make them more realistic", {"answer": "real"}),
        ("more animated", {"answer": "drawn"}),
        ("in between", {"answer": "between"}),
        ("older ones", {"answer": "older"}),
        # These are about the world.
        ("make him older", None),
        ("Add three streetlights", None),
        ("add the fisherman to the boat", None),
        ("Make a tall woman", None),
        ("more trees", None),
    ],
)
def test_an_answer_in_the_chat_is_told_from_other_messages(message, wish):
    kept = shown("Lean fisherman", "Broad fisherman", "Small fisherman")
    assert designs.read(message, kept) == (None if wish is None else designs.Wish(**wish))


def test_designs_can_be_asked_for_and_picked_in_the_chat(client):
    state = client.app.state
    base = asyncio.run(seed_project(state.generation, state.store))["id"]

    def say(message: str) -> dict:
        return asyncio.run(state.generation.chat_edit(base, message))

    say("Make a tall woman in a long coat")
    more = say("more realistic")
    assert more["reply"] == "Here are 4 more: more realistic." and more["changes"] == []
    assert [each["title"] for each in more["designs"]["rounds"]] == ["First designs", "More realistic"]
    third = more["designs"]["rounds"][1]["designs"][2]
    picked = say("The third one")
    turns = picked["project"]["chat_messages"]
    [new] = [obj for obj in picked["project"]["preview"]["objects"] if obj["id"] == picked["changes"][0]["object_id"]]
    assert new["person"]["face"] == third["person"]["face"] and "designs" not in turns[-1]
    assert turns[-2]["designs"]["picked"] == [third["id"]]
