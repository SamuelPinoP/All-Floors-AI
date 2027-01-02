"""Several designs of one enemy: what the sentence said stays, and the rest differs (#483)."""

from __future__ import annotations

import random

import pytest
from app.services import enemy_designs
from app.services.designs import NoDesign
from app.services.enemy_designs import COUNT, Recipe, alike, another, changed, command_of, fresh, read
from app.services.scene_edits import AddObject


def rng():
    return random.Random(7)


def foes(made):
    return [design["thing"]["parts"]["foe"] for design in made]


def ways(made):
    """What each design is, without its color."""
    return {(each["thing"]["prop_kind"], each["thing"]["size"][1], str({name: value for name, value in foe.items()}))
            for each, foe in zip(made, foes(made), strict=True)}


@pytest.mark.parametrize(("message", "stays"), [
    ("Add an enemy", {}),
    ("Create an enemy that flies", {"moves": "fly"}),
    ("I want a monster that throws stones and is weak to fire", {"attacks": [{"how": "throw"}], "weak": ["fire"]}),
    ("make me a blind enemy that hears me", {"notice": 0, "hears": 12}),
    ("Add a golem that charges at me", {"attacks": [{"how": "charge"}]}),
    ("add a wraith", {}),
    ("Please create another enemy with 500 health", {"health": 500}),
    ("give me an enemy that circles me and casts three ice shards", {
        "keeps": 9, "attacks": [{"how": "cast", "element": "ice", "count": 3}]}),
])
def test_four_enemies_that_are_all_what_was_said(message, stays) -> None:
    recipe = read(message)
    assert recipe is not None and not recipe.left_out
    for _ in range(3):
        made = fresh(recipe, rng())
        assert len(made) == COUNT == len(ways(made)) == len({each["name"] for each in made})
        for foe in foes(made):
            assert {name: foe.get(name) for name in stays} == stays
        for design in made:
            AddObject.model_validate(command_of(design, None))
            assert design["differs"].endswith(".") and " m tall. It " in design["differs"]


def test_size_color_and_body_are_what_was_said() -> None:
    made = fresh(read("Add a red golem that is 5 meters tall"), rng())
    assert {each["thing"]["prop_kind"] for each in made} == {"golem"}
    assert {each["thing"]["size"][1] for each in made} == {5.0}
    assert len({each["thing"]["color"] for each in made}) == 1
    small, usual = (fresh(read(f"add a {word}wraith"), rng())[0]["thing"]["size"][1] for word in ("small ", ""))
    assert small == pytest.approx(usual * 0.6, abs=0.02)
    boss = fresh(read("Create a boss"), rng())
    assert min(foe["health"] for foe in foes(boss)) == 900
    # Nobody said which body, so there are several.
    kinds = {(each["thing"]["prop_kind"], each["thing"]["asset"]["params"].get("kind"))
             for each in fresh(read("Add an enemy"), rng())}
    assert len(kinds) == COUNT


@pytest.mark.parametrize("message", [
    "make the golem an enemy", "add a house", "the enemy is too strong",
    "Create an ice spell that hits the enemy",
    "remove the enemy", "add a ghost ship spell on Q", "make the enemy faster",
])
def test_other_sentences_are_not_about_a_new_enemy(message) -> None:
    assert read(message) is None


def test_words_that_mean_nothing_here_are_said() -> None:
    recipe = read("Add an enemy that guards the bridge")
    assert recipe.left_out
    assert recipe.left_out in enemy_designs.offer(recipe, fresh(recipe, rng()))


def test_more_rounds() -> None:
    recipe = read("Add an enemy that flies")
    first = fresh(recipe, rng())
    kept = {"rounds": [{"title": "First designs", "designs": first}]}
    others = another(recipe, kept, None, None, rng=rng())
    assert not {each["name"] for each in others["designs"]} & {each["name"] for each in first}
    for answer in enemy_designs._MOODS:
        more = another(recipe, kept, None, None, answer, rng())
        assert more["title"] == enemy_designs._MOODS[answer] and len(more["designs"]) >= 3
        assert all(foe["moves"] == "fly" for foe in foes(more["designs"]))
    liked = alike(recipe, first[0], rng())
    assert len(liked) == COUNT == len(ways(liked))
    assert all(first[0]["plan"][1:] in each["name"] for each in liked)
    with pytest.raises(NoDesign):
        another(recipe, {"rounds": [None] * 99}, None, None)
    with pytest.raises(NoDesign):
        another(recipe, kept, None, None, "sideways")


def test_every_plan_is_whole_and_known_to_its_answers() -> None:
    for plan in enemy_designs._PLANS:
        made = enemy_designs._design(Recipe(), plan, plan.name)
        assert AddObject.model_validate(command_of(made, None)).parts.foe
        assert set(plan.moods) <= set(enemy_designs._MOODS)
    for mood in enemy_designs._MOODS:
        assert sum(mood in plan.moods for plan in enemy_designs._PLANS) >= 3


def test_a_sentence_changes_all_that_were_shown() -> None:
    recipe = read("Add an enemy")
    kept = {"rounds": [{"title": "First designs", "designs": fresh(recipe, rng())}]}
    sizes = [each["thing"]["size"][1] for each in kept["rounds"][0]["designs"]]
    flying = changed(recipe, kept, "Make them fly")
    assert all(foe["moves"] == "fly" for foe in foes(flying["designs"])) and recipe.foe["moves"] == "fly"
    red = changed(recipe, kept, "make them red and bigger")
    assert len({each["thing"]["color"] for each in red["designs"]}) == 1
    assert all(each["thing"]["size"][1] > size for each, size in zip(red["designs"], sizes, strict=True))
    for message in ("Make it rain", "add a house", "make them sing", "remove them"):
        assert changed(recipe, kept, message) is None
