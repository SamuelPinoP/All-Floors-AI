"""The comparison of local AI models marks right answers as right and wrong ones as wrong.

A small server stands in for llama-server and gives the answers written here, so every case
in hard_cases.json is known to be passable: a model that fails one has really missed something.
"""

from __future__ import annotations

import asyncio
import json
import sys
import threading
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts import compare_models as compare  # noqa: E402

CASES = json.loads(compare.CASES.read_text(encoding="utf-8"))


def part(looks: str, material: str, size: tuple[float, float, float], **more: Any) -> dict[str, Any]:
    return {"looks_like": looks, "material": material, "color": "#8899aa", "opacity": 0.8, "glow": 0.2,
            "light_inside": 1, "count": 1, "size_m": dict(zip(("width", "height", "length"), size, strict=True)),
            "path": "stay", "seconds": 5, "effects": [], **more}


def does(who: str, effect: str, amount: float = 1, seconds: float = 3) -> dict[str, Any]:
    return {"who": who, "effect": effect, "amount": amount, "seconds": seconds}


def spell(*parts: dict[str, Any], key: str = "none", aim: str = "enemy", controls: tuple = ()) -> dict[str, Any]:
    return {"name": "Spell", "key": key, "aim": aim, "parts": list(parts), "controls": list(controls)}


def control(name: str, changes: str) -> dict[str, Any]:
    return {"name": name, "changes": changes, "part": 0, "lowest": 0, "highest": 1, "now": 0.3}


HURT = does("enemies", "damage", 20)
GLASS = part("dark glass field", "glass", (6, 4, 200), color="#10141c", light_inside=0.3)
SPELLS = {
    "spell-ice": spell(
        part("ice shard", "ice", (0.2, 0.2, 1), count=20, path="fly_to_target", effects=[HURT]), key="q"),
    "spell-ship": spell(part("ghost ship", "ghost", (3, 6.1, 12), path="fly_to_target", effects=[HURT])),
    "spell-ship-change": spell(
        part("ghost ship", "ghost", (6, 12.19, 24), count=3, path="fly_to_target", effects=[HURT])),
    "spell-glass": spell(GLASS, aim="look"),
    "spell-glass-as-typed": spell(GLASS, aim="look"),
    "spell-blind": spell({**GLASS, "effects": [does("enemies", "blind")]}, aim="look"),
    "spell-control": spell({**GLASS, "effects": [does("enemies", "blind")]}, aim="look",
                           controls=(control("Darkness intensity", "light_inside"), control("Size", "size_m"))),
    "spell-heal": spell(part("green dome", "energy", (8, 4, 8), path="follow", seconds=6,
                             effects=[does("allies", "heal", 10), does("enemies", "slow", 0.5)]), key="f", aim="self"),
    "spell-spanish": spell(
        part("wall of fire", "fire", (15, 4, 1), seconds=8, effects=[does("enemies", "burn")]), key="t"),
    "spell-two-steps": spell(part("stone wall", "stone", (6, 5, 6), path="rise"),
                             part("meteor", "stone", (3, 3, 3), path="fall", effects=[does("everyone", "stun", 1, 2)])),
}


def add(kind: str, size: list[float], **more: Any) -> dict[str, Any]:
    return {"type": "add_object", "kind": kind, "label": kind.capitalize(), "position": [0, 0, 0], "size": size, **more}


# What a perfect model answers. "ID of ..." is filled in from the scene that it was given.
CHAT: dict[str, list[dict[str, Any]]] = {
    "ask-01": [add("bench", [2, 1, 0.7])] * 3,
    "ask-02": [{"type": "add_object", "kind": "building", "label": "Modern building", "position": [0, 0, 0],
                "height": "10 feet", "footprint": "10 by 10 m", "style": "modern", "color": "#ffffff"}],
    "ask-03": [{"type": "set_lighting", "time_of_day": "night", "weather": "storm"}],
    "ask-04": [{"type": "update_object", "object_id": "ID of Cedar House", "height": "20 m", "color": "#ff0000"}],
    "ask-05": [{"type": "delete_objects", "object_ids": ["ID of Cedar Bench"]}],
    "ask-06": [add("platform", [3, 0.3, 3], behaviour="lift")],
    "ask-07": [add("tree", [2, 6, 2], species="pine")] * 2 + [add("bench", [2, 1, 0.7], color="#ffffff")],
    "ask-08": [{"type": "set_lighting", "time_of_day": "night", "weather": "rain"}],
    "ask-09": [add("coin", [0.6, 0.6, 0.1])] * 5 + [add("flag", [0.6, 3, 0.6])],
    "ask-10": [{"type": "delete_objects", "object_ids": ["ID of Cedar House"]},
               {"type": "add_object", "kind": "building", "label": "Glass building", "position": [-30, 0, 0],
                "height": "30 m", "footprint": "10 by 10 m", "wall_material": "glass"}],
    "ask-11": [{"type": "add_person", "who": "guard", "near": "the Cedar House", "doing": "walk",
                "visit": ["the Cedar Bench"], "ends": "back"}],
    "ask-12": [{"type": "update_object", "object_id": "ID of Cedar House", "wall_material": "brick"}],
    "ask-13": [{"type": "set_spell",
                "spell": {"element": "fire", "key": "r", "count": 10, "way": "fall", "cooldown": 5}}],
    "ask-14": [{"type": "set_spell", "spell": {"element": "ice", "key": "q", "count": 20, "aim": "enemy"}}],
}


def world(**more: Any) -> dict[str, Any]:
    made: dict[str, Any] = {
        "name": "World", "summary": "A place.", "theme": "natural",
        "terrain": {"preset": "coastal", "size_m": 600, "relief_m": 30, "water_coverage": 0.3, "roughness": 0.4,
                    "seed": 1},
        "buildings": {"count": 10, "style": "residential", "min_height_m": 5, "max_height_m": 9, "footprint_m": 9,
                      "district": "waterfront"},
        "roads": {"network": "organic", "width_m": 6, "main_roads": 1, "sidewalks": False},
        "props": [{"kind": "bench", "count": 4}], "vegetation": {"species": "pine", "count": 90},
        "people": {"count": 8},
        "water": {"sea": True, "river": False, "lake": False},
        "lighting": {"time_of_day": "dusk", "weather": "snow", "fog": 0.2, "neon": False},
        "art_direction": {"palette": "cinematic", "accent_color": "#88aabb", "secondary_color": "#ccaa88"},
        "district_focus": "harbour", "key_landmarks": [], "assumptions": []}
    for name, value in more.items():
        made[name] = {**made[name], **value} if isinstance(value, dict) else value
    return made


WORLDS = {
    "world-01": world(terrain={"snow": "covered"}),
    "world-02": world(theme="modern", terrain={"preset": "flat"}, buildings={"count": 20, "max_height_m": 90},
                      water={"sea": False, "river": True}, lighting={"time_of_day": "night", "weather": "rain"}),
    "world-03": world(terrain={"preset": "canyon"}, buildings={"count": 0}, props=[], people={"count": 0},
                      roads={"network": "none", "main_roads": 0}, vegetation={"species": "dry"},
                      water={"sea": False}, lighting={"time_of_day": "day", "weather": "clear"}),
    "world-04": world(theme="fantasy", terrain={"preset": "hills"}, vegetation={"species": "mixed", "count": 500},
                      water={"sea": False}, lighting={"time_of_day": "dawn", "weather": "foggy"}),
}


def answer_for(asked: str) -> dict[str, Any]:
    """The written answer to a request, found by the words that the model was given."""
    for group, answers in (("chat", CHAT), ("spells", SPELLS), ("worlds", WORLDS)):
        for case in sorted(CASES[group], key=lambda case: -len(case["message"])):
            here = {"chat": f"User edit request:\n{case['message']}\n", "spells": case["message"],
                    "worlds": f"Environment request:\n{case['message']}\n"}[group]
            if here not in asked or (group == "spells" and asked.startswith(("User edit", "Environment"))):
                continue
            text = json.dumps({"commands": answers[case["id"]]} if group == "chat" else answers[case["id"]])
            if group == "chat":
                scene = json.loads(asked.split("(JSON data):\n")[1].split("\n\n")[0])
                for obj in scene["objects"]:
                    text = text.replace(f"ID of {obj['label']}", obj["id"])
            return json.loads(text)
    raise AssertionError(f"no answer for {asked[:200]}")


@pytest.fixture
def model(monkeypatch):
    """A server that answers like llama-server, with a perfect model behind it."""
    class Handler(BaseHTTPRequestHandler):
        def reply(self, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            self.reply({"data": [{"id": "stand-in"}], "status": "ok"})

        def do_POST(self) -> None:
            asked = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["messages"][-1]["content"]
            self.reply({"choices": [{"message": {"content": json.dumps(answer_for(asked))}, "finish_reason": "stop"}],
                        "usage": {"completion_tokens": 50}, "timings": {"predicted_per_second": 40, "predicted_n": 50}})

        def log_message(self, *_: Any) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    monkeypatch.setattr(compare, "PORT", server.server_port)
    # try_chat switches these off for good, which is right in a script and wrong between tests.
    monkeypatch.setattr(compare.spell_chat, "read", compare.spell_chat.read)
    monkeypatch.setattr(compare.people_chat, "read", compare.people_chat.read)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def faults(rows: list[dict[str, Any]]) -> dict[str, list[str]]:
    return {row["id"]: row["errors"] for row in rows if not row["passed"]}


def test_a_perfect_model_passes_every_case(model, tmp_path):
    assert faults(asyncio.run(compare.try_chat(CASES["chat"], tmp_path))) == {}
    assert faults(compare.try_spells(CASES["spells"])) == {}
    assert faults(compare.try_worlds(CASES["worlds"])) == {}


def test_every_case_has_an_answer_and_ids_are_unique():
    for group, answers in (("chat", CHAT), ("spells", SPELLS), ("worlds", WORLDS)):
        assert [case["id"] for case in CASES[group]] == list(answers)


@pytest.mark.parametrize(("name", "change", "said"), [
    ("spell-ship", lambda made: made["parts"][0]["size_m"].update(height=20), "height is 20"),
    ("spell-ice", lambda made: made["parts"][0].update(count=12), "count is 12"),
    ("spell-ice", lambda made: made.update(key="none"), "key is none"),
    ("spell-glass", lambda made: made["parts"][0].update(light_inside=1), "darker inside"),
    ("spell-glass", lambda made: made["parts"][0].update(color="#ffffff"), "isn't dark"),
    ("spell-blind", lambda made: made["parts"][0]["effects"][0].update(who="everyone"), "others than enemies"),
    ("spell-control", lambda made: made["controls"].pop(0), "nothing to change darkness"),
    ("spell-two-steps", lambda made: made["parts"].pop(), "no meteor"),
])
def test_a_wrong_spell_is_marked_wrong(name, change, said):
    case = next(case for case in CASES["spells"] if case["id"] == name)
    made = deepcopy(SPELLS[name])
    assert compare.check_spell(case, made) == []
    change(made)
    assert said in "; ".join(compare.check_spell(case, made))


def test_the_table_puts_the_best_model_first(tmp_path):
    row = {"passed": True, "seconds": 2.0, "tokens_per_second": 40}
    for name, passed in (("Small", 1), ("Large", 3)):
        rows = [{**row, "passed": number < passed} for number in range(3)]
        (tmp_path / f"{name}.json").write_text(json.dumps({
            "name": name, "passed": passed, "graphics_memory_mb": 6400, "load_s": 4,
            "results": {"chat": rows[:1], "spells": rows[1:2], "worlds": rows[2:]}}), encoding="utf-8")
    lines = compare.table(tmp_path).splitlines()
    assert lines[2].startswith("| Large | 1/1 | 1/1 | 1/1 | 3/3 | 2.0 s | 40 | 6.2 GB | 4 s")
    assert lines[3].startswith("| Small | 1/1 | 0/1 | 0/1 | 1/3")
