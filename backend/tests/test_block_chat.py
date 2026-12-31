"""Offices, high towers and blocks of flats from the chat: what a sentence asks for, and the designs that come of it."""

import random

import pytest

from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services import block_chat, houses, wishes
from tests.test_houses import built, last, picked, said, world  # noqa: F401

TOWN = EnvironmentBlueprint.model_validate(heuristic_blueprint("a small town"))


def asked(message):
    return block_chat.read(message, {})


@pytest.mark.parametrize(("message", "noun"), [
    ("add an office", "office"), ("build an office tower", "office"),
    ("Can you create a big office building?", "office"),
    ("add a skyscraper", "skyscraper"), ("make a tower with 20 floors", "skyscraper"),
    ("add a high-rise", "skyscraper"),
    ("put a tall glass tower near the lake", "skyscraper"), ("add an apartment building", "flats"),
    ("add a block of flats", "flats"), ("I want an old apartment building made of red brick", "flats"),
    ("add some apartments", "flats"),
])
def test_what_a_sentence_asks_for(message, noun):
    recipe = asked(message)
    assert (recipe.noun, recipe.left_out) == (noun, "")
    # No other rule takes it for something else.
    assert houses.read(message, {}) is None


@pytest.mark.parametrize("message", [
    "add an office chair", "add a flat stone", "build a tower bridge", "build an old stone tower", "add a house",
    "make the office red", "make tower red", "remove the skyscraper", "add an office desk", "add a tower of crates",
    "don't add a skyscraper", "how high is the tower", "build a house with a tower", "add a clock tower",
])
def test_other_sentences_are_left_to_others(message):
    assert asked(message) is None


def test_words_about_it_are_kept():
    office = asked("Please build a white office tower with 12 floors and glass walls by the river")
    assert (office.floors, office.glass, office.where) == (12, True, "by the river")
    assert office.color == houses._COLORS["white"]
    flats = asked("add three small brick apartment buildings with an elevator and a roof terrace")
    assert (flats.count, flats.size, flats.walls, flats.lift, flats.left_out) == (3, "small", "brick", True, "")
    assert asked("add a 100 m tall skyscraper").height == 100
    assert asked("build a 20-story office tower").floors == 20
    assert asked("add an office 30 by 20 m").footprint == (30, 20)
    assert asked("add an office with a helipad").left_out == "a helipad"
    # It can't look haunted, and the answer says so.
    assert asked("add a creepy abandoned office building").left_out == "creepy"


@pytest.mark.parametrize("message", ["add an office", "add a skyscraper", "add a block of flats"])
def test_four_designs_differ_and_others_follow(message):
    recipe = asked(message)
    first, second = block_chat.make(recipe, TOWN), block_chat.make(recipe, TOWN)
    assert len({design["name"] for design in first}) == block_chat.COUNT
    assert len({(*design["command"]["size"], design["command"]["color"]) for design in first}) == block_chat.COUNT
    assert len({design["name"] for design in [*first, *second]}) == 6
    versions = block_chat.make(recipe, TOWN, first[1])
    height, floors = first[1]["command"]["size"][1], first[1]["command"]["floors"]
    higher, lower, wider, _ = (design["command"] for design in versions)
    assert higher["size"][1] > height > lower["size"][1] and higher["floors"] > floors >= lower["floors"]
    assert wider["size"][0] > first[1]["command"]["size"][0]


def test_what_was_said_holds_in_every_design():
    for design in block_chat.make(asked("add a red block of flats with 6 floors"), TOWN):
        assert design["command"]["floors"] == 6 and "6 floors" in design["differs"]
        assert design["thing"]["color"] == houses._COLORS["red"]
    assert {design["command"]["size"][1] for design in block_chat.make(asked("add a 90 m tall tower"), TOWN)} == {90}
    # A lift goes to a roof that somebody can stand on, above what they climb.
    for design in block_chat.make(asked("add a block of flats with a lift"), TOWN):
        assert design["command"]["floors"] > block_chat.CLIMBED and design["command"]["roof"] == "flat"
        assert "and a lift" in design["differs"]
    styles = [design["command"]["style"] for design in block_chat.make(asked("add a glass office"), TOWN)]
    assert styles[:3] == ["futuristic"] * 3


def test_any_words_give_sizes_that_can_be_built():
    rng = random.Random(4)
    for _ in range(60):
        size, noun = rng.choice(["", "small ", "big ", "huge ", "slim "]), rng.choice(
            ["office", "skyscraper", "block of flats", "apartment building"])
        floors = rng.choice(["", f" with {rng.randint(1, 90)} floors", f" 12 by {rng.randint(8, 60)} m"])
        for design in block_chat.make(asked(f"add a {size}{noun}{floors}"), TOWN):
            width, height, depth = design["thing"]["size"]
            assert 11 <= depth <= 46 and 11 <= width <= 46 and 9 <= height <= 260
            assert height / design["command"]["floors"] >= 2.9


def test_the_chat_offers_them_and_a_pick_is_built(client, world):  # noqa: F811
    result = said(client, world, "add an office building")
    turn = last(result)
    assert not result["changes"] and turn["designs"]["kind"] == "block"
    assert "4 office buildings to pick from" in turn["reply"] and "A lift in the lobby" in turn["reply"]
    design = turn["designs"]["rounds"][0]["designs"][1]
    [office] = built(picked(client, world, turn, design, at=[50, -60]))
    assert office["asset"]["params"]["style"] == "stepped" and office["color"] == design["command"]["color"]
    more = client.post(f"/api/projects/{world}/designs/{turn['id']}/more", json={"like": design["id"]}).json()
    assert len(more["project"]["chat_messages"][-1]["designs"]["rounds"]) == 2


def test_several_are_built_at_once(client, world):  # noqa: F811
    result = said(client, world, "add two apartment buildings")
    assert len(built(result)) == 2 and last(result)["reply"].startswith("Built 2 blocks of flats. Stairs go up")


def test_one_in_a_longer_sentence():
    parts = wishes.read("build an office building next to a lake").parts
    assert [part.kind for part in parts] == ["block", "water"]
    # A room or a corner of a house isn't a building of its own.
    assert wishes.read("build a house with an office") is None
