"""Any creature from a sentence, with its looks and how it fights, and changed the same way (#442)."""

from __future__ import annotations

import random
import re
from pathlib import Path
from typing import get_args

import pytest
from app.engines.creatures import KINDS, Coat, CreatureLook, changed, made, sized
from app.services.creature_edits import creature_changes
from app.services.creature_words import looks, named, without_body
from app.services.enemy_designs import COUNT, alike, command_of, fresh, missing, read
from app.services.enemy_designs import changed as designs_changed
from app.services.parts import Foe
from app.services.scene_edits import AddObject
from test_chat_edits import _prepare_model

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"
# Ten sentences, and what every design of each must be: its kind, its looks, and how it fights.
TEN = [
    ("Add a knight made of rusted iron who is slow but hits hard", "knight", {"coat": "metal", "rust": 1.0}, {}, 1),
    ("Three wolves that circle me", "wolf", {}, {"keeps": 9.0}, 3),
    ("Add a giant black spider with red eyes that jumps at me", "spider", {"eyes": "glow"},
     {"attacks": [{"how": "charge"}]}, 1),
    ("Make a red dragon that flies and breathes fire", "dragon", {},
     {"moves": "fly", "attacks": [{"how": "cast", "element": "fire"}]}, 1),
    ("Add a skeleton archer that keeps its distance", "skeleton", {"weapon": "bow"},
     {"keeps": 9.0, "attacks": [{"how": "throw", "thrown": "arrow"}, {"how": "strike"}]}, 1),
    ("create a green slime that hops after me", "slime", {}, {"moves": "walk"}, 1),
    ("Add a huge walking tree that throws rocks", "treant", {}, {"attacks": [{"how": "throw"}]}, 1),
    ("five bats", "bat", {}, {"moves": "fly"}, 5),
    ("Add a minotaur with a huge axe that charges at me", "minotaur", {"weapon": "axe", "weapon_size": 1.35},
     {"attacks": [{"how": "charge"}]}, 1),
    ("an ice scorpion that is weak to fire", "scorpion", {"eyes": "glow", "coat": "ice"}, {"weak": ["fire"]}, 1),
]


def rng():
    return random.Random(5)


def creature(kind="wolf", name="Wolf", at="w1", **more):
    params, materials = made({"kind": kind} | more)
    return {"id": at, "label": name, "kind": "prop", "prop_kind": "creature", "position": [0, 0, 0],
            "size": list(KINDS[kind].size), "color": materials["body"], "parts": {"foe": dict(KINDS[kind].foe)},
            "asset": {"archetype": "creature", "params": params, "materials": materials}}


def edit(client, project, *commands):
    answer = client.post(f"/api/projects/{project}/edits", json={"commands": list(commands)})
    assert answer.status_code == 200, answer.text
    return answer.json()["project"] if "project" in answer.json() else answer.json()


@pytest.fixture()
def world(client):
    project = client.post("/api/projects", json={"name": "Beasts"}).json()["id"]
    client.post(f"/api/projects/{project}/blueprint", json={"prompt": "A 200 m meadow with 1 cottage."})

    def say(message: str) -> dict:
        answer = client.post(f"/api/projects/{project}/chat/edits", json={"message": message})
        assert answer.status_code == 200, answer.text
        return answer.json()["project"]["chat_messages"][-1]

    def pick(turn: dict, nth: int = 0) -> dict:
        design = turn["designs"]["rounds"][-1]["designs"][nth]
        answer = client.post(f"/api/projects/{project}/designs/{turn['id']}/pick", json={"design": design["id"]})
        assert answer.status_code == 200, answer.text
        return answer.json()

    def beasts() -> list[dict]:
        objects = client.get(f"/api/projects/{project}").json()["preview"]["objects"]
        return [each for each in objects if (each.get("asset") or {}).get("archetype") == "creature"]

    return say, pick, beasts


def test_the_studio_models_the_kinds_that_the_chat_knows() -> None:
    """`kinds.ts` has a body for each of them, built the way this side thinks."""
    source = (FRONTEND / "viewport" / "creatures" / "kinds.ts").read_text(encoding="utf-8")
    table = source[source.index("export const KINDS"):]
    table = table[:table.index("\n}")]
    bodies = dict(re.findall(r"^  (\w+): (\w+)\(", table, re.M))
    assert set(bodies) == set(KINDS)
    forms = {"man": "biped", "four": "beast"}
    for name, maker in bodies.items():
        if maker in forms:
            assert KINDS[name].form == forms[maker], name
    coats = (FRONTEND / "viewport" / "creatures" / "coat.ts").read_text(encoding="utf-8")
    assert re.findall(r'"(\w+)"', re.search(r"SKINS = \[(.+?)\]", coats)[1]) == list(get_args(Coat))
    recordings = (FRONTEND / "sound" / "recordings.ts").read_text(encoding="utf-8")
    throats = set(re.findall(r'"(\w+)"', re.search(r"THROATS = \[(.+?)\]", recordings)[1]))
    assert {kind.foe["voice"] for kind in KINDS.values()} <= throats | {"stone"}


@pytest.mark.parametrize("name", KINDS)
def test_every_kind_has_words_of_its_own_and_fights(name) -> None:
    kind = KINDS[name]
    assert named(f"a hostile {kind.name}").kind == name
    Foe.model_validate(kind.foe)
    assert all(0.1 < side < 12 for side in kind.size)
    assert sized(name, kind.size[1] * 2)[0] == pytest.approx(kind.size[0] * 2, abs=0.02)


@pytest.mark.parametrize(("message", "kind", "look", "fights", "count"), TEN)
def test_ten_sentences_give_ten_enemies(message, kind, look, fights, count) -> None:
    recipe = read(message)
    assert recipe is not None and not recipe.left_out
    for _ in range(3):
        designs = fresh(recipe, rng())
        assert len(designs) == COUNT == len({each["name"] for each in designs})
        for design in designs:
            thing = design["thing"]
            assert thing["asset"]["params"]["kind"] == kind and design.get("count", 1) == count
            assert {part: thing["asset"]["params"].get(part) for part in look} == look
            assert {part: thing["parts"]["foe"].get(part) for part in fights} == fights
            command = AddObject.model_validate(command_of(design, None))
            assert command.creature.kind == kind and command.parts.foe is not None
        # They differ in more than their colors.
        shapes = {str((each["thing"]["asset"]["params"] | {"seed": 0}, each["thing"]["size"],
                       each["thing"]["parts"]["foe"])) for each in designs}
        assert len(shapes) == COUNT


def test_what_was_said_about_the_ten_is_so() -> None:
    knight, spider, dragon = (fresh(read(TEN[nth][0]), rng())[0]["thing"] for nth in (0, 2, 3))
    usual = KINDS["knight"].foe
    assert knight["parts"]["foe"]["speed"] < usual["speed"] and knight["parts"]["foe"]["strength"] > usual["strength"]
    assert spider["size"][1] > KINDS["spider"].size[1] * 1.5 and spider["asset"]["materials"]["glow"] == "#ff3a26"
    red = int(dragon["color"][1:3], 16)
    assert red > 2 * int(dragon["color"][3:5], 16)


@pytest.mark.parametrize(("words", "look", "color"), [
    ("with curved horns and bat wings", {"horns": "curved", "wings": "skin"}, None),
    ("white, with black stripes and blue eyes", {"pattern": "stripes", "marks": "#1f1e21", "iris": "#4ba8ff",
                                                "eyes": "glow"}, "#e9e7e1"),
    ("without horns or a tail", {"horns": "none"}, None),
    ("made of stone", {"coat": "stone"}, "#85878a"),
    ("made of ice", {"coat": "ice"}, "#a7c4da"),
    ("in golden armor, with a red cloak and a big hammer",
     {"weapon": "hammer", "weapon_size": 1.35, "armor": 1.0, "metal": "#b38a35", "cloth": "#8f2a1f"}, None),
    # The horns are black, and not all of it.
    ("with huge black horns", {"horns": "curved", "horn_size": 1.6, "horn_color": "#1f1e21"}, None),
    ("fat, with long legs", {"bulk": 1.35, "legs": 1.3}, None),
])
def test_looks_are_read_out_of_words(words, look, color) -> None:
    seen = looks(words, "biped")
    assert seen.look == look and seen.color == color
    CreatureLook.model_validate({"kind": "orc"} | seen.look)


@pytest.mark.parametrize("message", [
    "the wolf statue", "add a dragon kite", "add a dog", "make the wolf bigger", "add a bear cave", "add a knight",
    "add bird sounds", "remove the wolf", "Add a spider web",
])
def test_other_sentences_add_no_creature(message) -> None:
    assert read(message) is None


def test_what_has_no_body_is_said_with_ways_to_get_one(world) -> None:
    say, _, beasts = world
    for message in ("add a kraken", "Add an octopus that attacks me", "create a giant shark enemy"):
        assert read(message) is None and missing(message)
        reply = say(message)["reply"]
        assert "I have no body for" in reply and "under Add" in reply
    assert "no body for a unicorn yet" in say("make a unicorn")["reply"]
    assert not beasts()
    assert without_body("a fish pond") and missing("add a fish pond") is None


def test_several_come_as_a_group_and_another_design_takes_their_place(world) -> None:
    say, pick, beasts = world
    turn = say("three wolves that circle me")
    assert "3 of them" in turn["reply"] and not beasts()
    pick(turn)
    pack = beasts()
    assert [each["label"] for each in pack] == ["Wolf"] * 3
    spots = [(each["position"][0], each["position"][2]) for each in pack]
    assert min(abs(a - c) + abs(b - d) for i, (a, b) in enumerate(spots) for c, d in spots[i + 1:]) > 0.8
    assert {each["parts"]["foe"]["keeps"] for each in pack} == {9.0}
    pick(turn, 1)
    assert len(beasts()) == 3 and beasts()[0]["label"] != "Wolf"


@pytest.mark.parametrize("with_ai", [False, True])
def test_the_ten_come_the_same_with_and_without_the_local_ai(client, tmp_path, world, with_ai) -> None:
    say, pick, beasts = world
    model = _prepare_model(client, tmp_path, []) if with_ai else None
    for message, kind, look, _, many in TEN:
        before = {each["id"] for each in beasts()}
        turn = say(message)
        assert len(turn["designs"]["rounds"][-1]["designs"]) == 4, message
        pick(turn)
        new = [each for each in beasts() if each["id"] not in before]
        assert len(new) == many, message
        for each in new:
            params = each["asset"]["params"]
            assert params["kind"] == kind and {name: params.get(name) for name in look} == look, message
    # The sentence itself says all of it, so the AI has nothing to guess.
    assert model is None or not model.messages


def test_what_it_holds_gets_larger_and_goes(world) -> None:
    say, pick, beasts = world
    pick(say("add an ogre that attacks me with a huge axe"))
    look = lambda: {name: beasts()[0]["asset"]["params"].get(name) for name in ("weapon", "weapon_size", "coat")}  # noqa: E731
    assert look() == {"weapon": "axe", "weapon_size": 1.35, "coat": None}
    say("give it a small sword")
    assert look()["weapon"] == "sword" and look()["weapon_size"] == 0.75
    say("make its sword bigger")
    assert look()["weapon_size"] == 1.35
    say("make it out of ice")
    assert look()["coat"] == "ice"
    say("take away its sword")
    assert look()["weapon"] == "none"


def test_a_creature_changes_by_the_chat(world) -> None:
    say, pick, beasts = world
    pick(say("three wolves"))
    assert say("give them curved horns")["reply"] == "Changed how 3 wolves look."
    assert {each["asset"]["params"]["horns"] for each in beasts()} == {"curved"}
    say("make the wolves' eyes glow red")
    assert {each["asset"]["materials"]["glow"] for each in beasts()} == {"#ff3a26"}
    before = beasts()[0]
    say("make them twice as big and faster")
    after = beasts()[0]
    assert after["size"][1] == pytest.approx(before["size"][1] * 2, abs=0.02)
    assert after["parts"]["foe"]["speed"] > before["parts"]["foe"]["speed"]
    say("make the wolves hit harder")
    assert beasts()[0]["parts"]["foe"]["strength"] > after["parts"]["foe"]["strength"]
    assert say("turn the wolves into bears")["reply"] == "Turned them into bears."
    bear = beasts()[0]
    assert bear["asset"]["params"]["kind"] == "bear" and bear["label"] == "Bear"
    assert bear["asset"]["params"]["horns"] == "curved"
    # It fights like a bear now, apart from what somebody changed.
    assert bear["parts"]["foe"]["health"] == KINDS["bear"].foe["health"]
    assert bear["parts"]["foe"]["speed"] > after["parts"]["foe"]["speed"] * 0.99
    say("remove the bears' horns")
    assert beasts()[0]["asset"]["params"]["horns"] == "none"
    say("make the biggest bear white")
    assert sum(each["color"] == "#e9e7e1" for each in beasts()) == 1


@pytest.mark.parametrize(("message", "change"), [
    ("give the wolf wings", {"wings": "skin"}), ("remove the wolf's tail", {"tail": 0.0}),
    ("make the wolf's fur longer", {"hair": 1.7}), ("make it fat", {"bulk": 1.35}),
    ("put spikes on the wolf", {"spikes": "spikes"}), ("the wolf should have antlers", {"horns": "antlers"}),
])
def test_a_change_names_only_what_it_is_about(message, change) -> None:
    batch = creature_changes(message, [creature()], "w1")
    [command] = batch.commands
    assert command.type == "update_object" and command.size is None and command.color is None
    assert command.creature.model_dump(exclude_none=True) == change


@pytest.mark.parametrize("message", [
    "make the wolf a house", "give the wolf a name", "make the house red", "give the wolf a laser gun",
    "the wolf is nice", "make the wolf open when I come near", "add a wolf",
])
def test_a_change_with_more_in_it_is_left_to_the_others(message) -> None:
    assert creature_changes(message, [creature()], "w1") is None


def test_another_kind_keeps_what_was_chosen_and_brings_its_colors() -> None:
    wolf = creature(horns="ram")["asset"]
    changed(wolf, {"kind": "bear"})
    assert wolf["params"] == {"kind": "bear", "horns": "ram"}
    assert wolf["materials"]["body"] == KINDS["bear"].colors[0]
    white = creature()["asset"]
    white["materials"]["body"] = "#ffffff"
    changed(white, {"kind": "bear"})
    assert white["materials"]["body"] == "#ffffff"


def test_designs_change_and_others_like_one_follow_it() -> None:
    recipe = read("add an orc")
    kept = {"kind": "enemy", "rounds": [{"title": "First designs", "designs": fresh(recipe, rng())}]}
    armed = designs_changed(recipe, kept, "give them axes and make them red")
    if armed is None:
        armed = designs_changed(recipe, kept, "give them axes")
    assert {each["thing"]["asset"]["params"]["weapon"] for each in armed["designs"]} == {"axe"}
    liked = armed["designs"][0]
    for other in alike(recipe, liked, rng()):
        params = other["thing"]["asset"]["params"]
        assert params["kind"] == "orc"
        AddObject.model_validate(command_of(other, None))


def test_an_enemy_without_a_name_comes_in_several_bodies_that_can_do_it() -> None:
    def bodies(message: str) -> set[str]:
        out = set()
        for seed in range(8):
            out |= {each["thing"]["asset"]["params"].get("kind", each["thing"]["prop_kind"])
                    for each in fresh(read(message), random.Random(seed))}
        return out

    assert len(bodies("Add a monster")) > 10
    assert all(kind in ("wraith", "demon") or KINDS[kind].foe.get("moves") == "fly"
               for kind in bodies("Add a monster that flies"))
    assert all(kind in ("golem", "wraith") or KINDS[kind].form == "biped"
               for kind in bodies("create an enemy that throws rocks"))
    winged = fresh(read("Create an enemy with wings that breathes fire"), rng())
    assert all(each["thing"]["asset"]["params"]["wings"] == "skin" for each in winged)
    assert read("Add five monsters that fly").count == 5
