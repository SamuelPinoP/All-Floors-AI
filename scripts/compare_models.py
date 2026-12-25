"""Compare local AI models on the requests that people really type.

One run tries one model and writes its answers and marks to a file. A second call
puts several of those files into one table:

    python scripts/compare_models.py --model .runtime/models/some.gguf --name "Some model"
    python scripts/compare_models.py --table .runtime/compare

Three sets of requests are in scripts/data/hard_cases.json: changes said in the chat,
spells in one's own words, and new worlds. A request passes only when everything that
was asked for is in the answer. How the answer sounds counts for nothing.

The chat and the worlds go through the studio's own prompts, checks and engine, with its
fixed readers for spells and people switched off, so that the model has to understand
them. The spells use a small format of their own (SPELL_SCHEMA), because the studio can't
hold such spells yet. No model is downloaded here, and nothing leaves this PC.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import os
import platform
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "backend" / "tests"), str(ROOT / "scripts")]

import eval_chat  # noqa: E402
from app.config import default_settings  # noqa: E402
from app.llm.client import LocalModelManager  # noqa: E402
from app.llm.prompts import messages_for  # noqa: E402
from app.orchestrator.normalize import normalize_blueprint  # noqa: E402
from app.schemas import EnvironmentBlueprint  # noqa: E402
from app.services import people_chat, spell_chat  # noqa: E402
from app.services.generation import GenerationService, _extract_json  # noqa: E402
from app.store import Store  # noqa: E402

CASES = ROOT / "scripts" / "data" / "hard_cases.json"
OUT = ROOT / ".runtime" / "compare"
PORT = 8093

WHO = ["enemies", "allies", "player", "everyone"]
EFFECTS = ["damage", "burn", "freeze", "slow", "stun", "blind", "push", "heal", "protect"]
CHANGES = ["size_m", "count", "light_inside", "opacity", "glow", "seconds", "amount", "speed_m_s"]


def _object(**fields: Any) -> dict[str, Any]:
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


_NUMBER, _TEXT = {"type": "number"}, {"type": "string"}
SPELL_SCHEMA = _object(
    name=_TEXT,
    key={"type": "string", "enum": [*"qrfcxzgtyuiopbnmhjkl123456789", "none"]},
    aim={"type": "string", "enum": ["enemy", "look", "self"]},
    parts={"type": "array", "minItems": 1, "maxItems": 4, "items": _object(
        looks_like=_TEXT,
        material={"type": "string", "enum": ["ice", "fire", "glass", "ghost", "smoke", "stone", "metal", "water",
                                             "wood", "light", "energy"]},
        color=_TEXT,
        opacity=_NUMBER,
        glow=_NUMBER,
        light_inside=_NUMBER,
        count={"type": "integer"},
        size_m=_object(width=_NUMBER, height=_NUMBER, length=_NUMBER),
        path={"type": "string", "enum": ["fly_to_target", "fall", "rise", "stay", "follow"]},
        seconds=_NUMBER,
        effects={"type": "array", "maxItems": 4, "items": _object(
            who={"type": "string", "enum": WHO}, effect={"type": "string", "enum": EFFECTS},
            amount=_NUMBER, seconds=_NUMBER)},
    )},
    controls={"type": "array", "maxItems": 6, "items": _object(
        name=_TEXT, changes={"type": "string", "enum": CHANGES}, part={"type": "integer"},
        lowest=_NUMBER, highest=_NUMBER, now=_NUMBER)},
)

SPELL_PROMPT = """You turn what a game developer says about a spell into one JSON object. Reply with JSON only.
Write down what was asked for, exactly. Choose a sensible value for whatever wasn't said.
- key: the key that casts it in lower case, or "none" when nobody named one.
- aim: "enemy" for a spell that goes to an enemy, "look" for where the player looks, "self" for around the player.
- parts: what appears, in order. looks_like says in a few English words what a player sees, such as "ghost ship".
  size_m is in metres: width from side to side, height from the ground up, length the long way. 1 foot is 0.3048 metres.
  opacity and glow go from 0 to 1. light_inside is how much daylight there is inside the part: 1 is all of it, 0 none.
  count is how many of them one cast makes. seconds is how long the part stays.
  path: "fly_to_target", "fall" from the sky, "rise" from the ground, "stay" in its place or "follow" the player.
  effects: who feels what. Use "enemies" when allies aren't touched, and "everyone" only when that was said.
  amount is health for damage and heal, and from 0 to 1 for the others.
- controls: every value that the developer asks to be able to change, with the name they gave it. part counts from 0.
Speech recognition may have written a wrong word. Take what makes sense, such as metres for a length.
"""


# --- Marking ---------------------------------------------------------------------------------------------


def near(value: Any, wanted: float, slack: float = 0.05) -> bool:
    return isinstance(value, (int, float)) and abs(value - wanted) <= abs(wanted) * slack


def _part_faults(part: dict[str, Any], check: dict[str, Any]) -> list[str]:
    """What keeps one part of a spell from being the one that was asked for."""
    size, faults = part.get("size_m") or {}, []
    for word, side in (("tall_m", "height"), ("wide_m", "width")):
        if word in check and not near(size.get(side), check[word]):
            faults.append(f"{side} is {size.get(side)}, not {check[word]}")
    # The long way may be called width or length: both are flat on the ground.
    if "long_m" in check and not any(near(size.get(side), check["long_m"]) for side in ("length", "width")):
        faults.append(f"it isn't {check['long_m']} m long ({size.get('length')} by {size.get('width')})")
    for word in ("count", "seconds"):
        if word in check and not near(part.get(word), check[word], 0.01):
            faults.append(f"{word} is {part.get(word)}, not {check[word]}")
    for word in ("material", "path"):
        if word in check and part.get(word) not in check[word]:
            faults.append(f"{word} is {part.get(word)}")
    light = part.get("light_inside")
    if check.get("dim") and not (isinstance(light, (int, float)) and 0 <= light <= 0.7):
        faults.append(f"it isn't darker inside ({light})")
    if check.get("dark") and not is_dark(str(part.get("color") or "")):
        faults.append(f"its colour {part.get('color')} isn't dark")
    return faults


def is_dark(color: str) -> bool:
    if found := re.fullmatch(r"#?([0-9a-f]{6})", color.strip().casefold()):
        red, green, blue = (int(found[1][at:at + 2], 16) for at in (0, 2, 4))
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 110
    return bool(re.search(r"dark|black|smoke|obsidian|midnight|charcoal", color, re.I))


def check_spell(case: dict[str, Any], spell: dict[str, Any]) -> list[str]:
    """What is missing or wrong in a spell, one line for each."""
    parts = [part for part in spell.get("parts") or [] if isinstance(part, dict)]
    effects = [effect for part in parts for effect in part.get("effects") or []]
    errors: list[str] = []
    for check in case["assertions"]:
        kind = check["op"]
        if kind in ("key", "aim"):
            if str(spell.get(kind)).casefold() != check["is"]:
                errors.append(f"{kind} is {spell.get(kind)}, not {check['is']}")
        elif kind == "part":
            alike = [part for part in parts if re.search(
                check["looks"], f"{part.get('looks_like')} {part.get('material')} {spell.get('name')}", re.I)]
            faults = min((_part_faults(part, check) for part in alike), key=len, default=[f"no {check['looks']}"])
            errors.extend(faults)
        elif kind == "effect":
            right = [effect for effect in effects if effect.get("effect") == check["effect"]
                     and effect.get("who") in check["who"].split("|")
                     and all(near(effect.get(word), check[word], 0.01)
                             for word in ("amount", "seconds") if word in check)]
            if not right:
                errors.append(f"{check['who']} don't get {check['effect']} as asked")
        elif kind == "spared":
            if any(effect.get("effect") == check["effect"] and effect.get("who") != "enemies" for effect in effects):
                errors.append(f"others than enemies get {check['effect']}")
        elif kind == "control":
            if not any(check["name"] in str(control.get("name")).casefold()
                       and control.get("changes") in check["changes"] for control in spell.get("controls") or []):
                errors.append(f"nothing to change {check['name'] or check['changes'][0]} with")
        else:
            raise ValueError(f"Unknown assertion {kind}")
    return errors


def check_world(case: dict[str, Any], blueprint: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    for check in case["assertions"]:
        if check["op"] == "no_prop":
            if any(prop["kind"] == check["kind"] and prop["count"] for prop in blueprint["props"]):
                errors.append(f"there are {check['kind']}s")
            continue
        value: Any = blueprint
        for word in check["path"].split("."):
            value = value[word]
        if check["op"] == "between":
            right = check["low"] <= value <= check["high"]
        else:
            right = value in check["in"] if "in" in check else value == check["is"]
        if not right:
            errors.append(f"{check['path']} is {value}")
    return errors


HERE = {"kept", "gone", "present", "spell"}


def check_chat(case: dict[str, Any], before: dict[str, Any], after: dict[str, Any]) -> list[str]:
    """The checks of the usual evaluation, and what must stay as it was, go away or be cast."""
    old = {obj["label"]: obj for obj in before["preview"]["objects"]}
    new = {obj["label"]: obj for obj in after["preview"]["objects"]}
    known = {obj["id"] for obj in before["preview"]["objects"]}
    added = [obj for obj in after["preview"]["objects"] if obj["id"] not in known]
    errors = eval_chat.check_result(
        {"assertions": [check for check in case["assertions"] if check["op"] not in HERE]}, before, after)
    for check in case["assertions"]:
        kind, label = check["op"], check.get("label")
        if kind == "kept" and new.get(label) != old[label]:
            errors.append(f"{label} was changed too")
        elif kind == "gone" and label in new and new[label]["id"] == old[label]["id"]:
            errors.append(f"{label} is still there")
        elif kind == "present" and label not in new:
            errors.append(f"{label} is gone")
        elif kind == "spell":
            spells = after["preview"].get("spells") or [{}]
            errors.extend(f"spell: {word} is {spells[-1].get(word)}, not {value}"
                          for word, value in check["values"].items() if spells[-1].get(word) != value)
        elif kind == "added" and "wall_material" in check:
            made = [(obj.get("asset") or {}).get("params", {}).get("wall_material") for obj in added]
            if check["wall_material"] not in made:
                errors.append(f"walls are {made}")
        elif kind == "added" and "behaviour" in check:
            if not any((obj.get("parts") or {}).get("motion") for obj in added):
                errors.append(f"it doesn't move like a {check['behaviour']}")
    return errors


# --- Running ---------------------------------------------------------------------------------------------


def graphics_memory_mb() -> int | None:
    try:
        said = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                              capture_output=True, text=True, timeout=10, check=True)
        return int(said.stdout.split()[0])
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        return None


def post(path: str, body: dict[str, Any] | None = None, timeout: float = 900) -> Any:
    request = urllib.request.Request(  # noqa: S310 - always this PC
        f"http://127.0.0.1:{PORT}{path}", None if body is None else json.dumps(body).encode(),
        {"Content-Type": "application/json"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=timeout) as answer:
        return json.load(answer)


class Server:
    """llama-server with one model, stopped again whatever happens."""

    def __init__(self, program: Path, model: Path, extra: list[str], log: Path):
        self.command = [str(program), "-m", str(model), "-c", "8192", "-ngl", "99", "--parallel", "1",
                        "--host", "127.0.0.1", "--port", str(PORT), "--jinja", *extra]
        self.program, self.log = program, log

    def __enter__(self) -> Server:
        self.log.parent.mkdir(parents=True, exist_ok=True)
        self.before = graphics_memory_mb()
        self.file = open(self.log, "wb")
        started = time.perf_counter()
        self.process = subprocess.Popen(self.command, cwd=self.program.parent, stdout=self.file, stderr=self.file)  # noqa: S603
        try:
            while time.perf_counter() - started < 600:
                if self.process.poll() is not None:
                    raise RuntimeError(f"llama-server stopped while loading. Read {self.log}.")
                try:
                    post("/health", timeout=2)
                    self.load_s = round(time.perf_counter() - started, 1)
                    return self
                except (urllib.error.URLError, OSError):
                    time.sleep(0.5)
            raise RuntimeError("llama-server didn't answer within 10 minutes.")
        except BaseException:
            self.__exit__()
            raise

    def __exit__(self, *_: object) -> None:
        self.process.terminate()
        try:
            self.process.wait(15)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.file.close()


def ask(messages: list[dict[str, str]], schema: dict[str, Any] | None, most: int) -> tuple[str, dict[str, Any]]:
    form = {"type": "json_object", **({"schema": schema} if schema else {})}
    answer = post("/v1/chat/completions", {"messages": messages, "temperature": 0.1, "top_p": 0.9, "seed": 7,
                                           "max_tokens": most, "response_format": form, "cache_prompt": True})
    return answer["choices"][0]["message"].get("content") or "", answer.get("timings") or {}


def try_spells(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows, made = [], {}
    for case in cases:
        said = case["message"]
        if earlier := made.get(case.get("before")):
            said = f"The spell so far:\n{json.dumps(earlier)}\n\nChange it: {said}"
        rows.append(one(case, lambda said=said: ask(
            [{"role": "system", "content": SPELL_PROMPT}, {"role": "user", "content": said}], SPELL_SCHEMA, 1400),
            lambda text, case=case: check_spell(case, made.setdefault(case["id"], json.loads(text)))))
    return rows


def try_worlds(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    def mark(case: dict[str, Any], text: str) -> list[str]:
        ready, _ = normalize_blueprint(_extract_json(text), case["message"])
        return check_world(case, EnvironmentBlueprint.model_validate(ready).model_dump())

    return [one(case, lambda case=case: ask(messages_for(case["message"]), None, 1800),
                lambda text, case=case: mark(case, text)) for case in cases]


def one(case: dict[str, Any], run: Any, mark: Any) -> dict[str, Any]:
    started, text, timings = time.perf_counter(), "", {}
    try:
        text, timings = run()
        errors = mark(text)
    except Exception as exc:  # noqa: BLE001 - a broken answer is a result here
        errors = [f"{type(exc).__name__}: {exc}"[:300]]
    return finish({"id": case["id"], "message": case["message"], "passed": not errors, "errors": errors, "answer": text,
                   "seconds": round(time.perf_counter() - started, 2),
                   "tokens_per_second": round(timings.get("predicted_per_second") or 0, 1) or None,
                   "tokens": timings.get("predicted_n")})


def finish(row: dict[str, Any]) -> dict[str, Any]:
    mark, why = "pass" if row["passed"] else "FAIL", "; ".join(row["errors"])[:150]
    print(f"{row['id']:22} {mark} {row['seconds']:7.1f} s  {why}", flush=True)
    return row


async def try_chat(cases: list[dict[str, Any]], directory: Path) -> list[dict[str, Any]]:
    # The studio reads these two kinds of sentence itself. Here the model has to.
    spell_chat.read = lambda *_: None  # type: ignore[assignment]
    people_chat.read = lambda *_: None  # type: ignore[assignment]
    here = Path(__file__)  # Any file will do: the server on this port is already running.
    settings = replace(default_settings(), data_dir=directory, log_path=directory / "app.log", llama_port=PORT,
                       llama_server=here, model_path=here, llm_timeout_s=900)
    settings.ensure_dirs()
    store = Store(settings.db_path)
    store.init()
    service = GenerationService(settings, store, LocalModelManager(settings))
    base = await eval_chat.seed_project(service, store)
    rows = []
    for case in cases:
        project = eval_chat.clone_project(store, base)
        chosen = next((obj["id"] for obj in project["preview"]["objects"]
                       if obj["label"] == case.get("selected")), None)
        started, engine, answer = time.perf_counter(), {}, ""
        try:
            result = await service.chat_edit(project["id"], case["message"], selected_object_id=chosen)
            engine = result["engine"] if isinstance(result["engine"], dict) else result["engine"].model_dump()
            answer = str(result.get("reply") or "")
            errors = check_chat(case, project, result["project"])
            if not engine.get("ai"):
                errors.append("the model's answer couldn't be used")
        except Exception as exc:  # noqa: BLE001 - a broken answer is a result here
            errors = [f"{type(exc).__name__}: {exc}"[:300]]
        rows.append(finish({"id": case["id"], "message": case["message"], "passed": not errors, "errors": errors,
                            "answer": answer, "seconds": round(time.perf_counter() - started, 2),
                            "tokens_per_second": None, "tokens": engine.get("completion_tokens"),
                            "attempts": engine.get("attempts")}))
    return rows


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        while block := file.read(1 << 22):
            digest.update(block)
    return digest.hexdigest()


def table(folder: Path) -> str:
    """One row for each model, best first."""
    lines = ["| Model | Chat | Spells | Worlds | All | Half of the answers within | Tokens a second "
             "| Graphics memory | Load |", "|---|---|---|---|---|---|---|---|---|"]
    reports = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(folder.glob("*.json"))]
    for report in sorted(reports, key=lambda report: -report["passed"]):
        rows = [row for group in report["results"].values() for row in group]
        marks = [f"{sum(row['passed'] for row in report['results'][name])}/{len(report['results'][name])}"
                 for name in ("chat", "spells", "worlds")]
        speeds = sorted(row["tokens_per_second"] for row in rows if row["tokens_per_second"])
        memory = f"{report['graphics_memory_mb'] / 1024:.1f} GB" if report["graphics_memory_mb"] else "not measured"
        lines.append(f"| {report['name']} | {' | '.join(marks)} | {report['passed']}/{len(rows)} "
                     f"| {eval_chat.percentile([row['seconds'] for row in rows], 0.5):.1f} s "
                     f"| {speeds[len(speeds) // 2] if speeds else 'not measured'} | {memory} | {report['load_s']} s |")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=Path, help="a GGUF file")
    parser.add_argument("--name", help="what to call it in the table")
    parser.add_argument("--server", type=Path, default=default_settings().llama_server, help="the llama-server program")
    parser.add_argument("--extra", default="", help='more settings for llama-server, such as "--n-cpu-moe 40"')
    parser.add_argument("--no-thinking", action="store_true", help="for models that think out loud unless told not to")
    parser.add_argument("--only", help="run only cases whose name starts with this")
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--table", type=Path, metavar="FOLDER", help="show the results that are already there")
    args = parser.parse_args()
    if args.table:
        print(table(args.table))
        return
    if not args.model or not args.model.is_file() or not args.server.is_file():
        parser.error("Give a model file with --model, and the llama-server program with --server.")
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    if args.only:
        cases = {name: [case for case in group if case["id"].startswith(args.only)] for name, group in cases.items()}
    extra = args.extra.split()
    if args.no_thinking:
        extra += ["--reasoning", "off"]
    name = args.name or args.model.stem
    slug = re.sub(r"[^a-z0-9.]+", "-", name.casefold()).strip("-")
    with tempfile.TemporaryDirectory(prefix="p2w-compare-") as temporary, \
            Server(args.server.resolve(), args.model.resolve(), extra, args.output / f"{slug}.log") as server:
        results = {"chat": asyncio.run(try_chat(cases["chat"], Path(temporary))),
                   "spells": try_spells(cases["spells"]), "worlds": try_worlds(cases["worlds"])}
        used = graphics_memory_mb()
        load_s = server.load_s
        memory = used - server.before if used is not None and server.before is not None else None
    passed = sum(row["passed"] for group in results.values() for row in group)
    report = {"name": name, "file": args.model.name, "sha256": sha256(args.model), "bytes": args.model.stat().st_size,
              "settings": extra, "date_utc": datetime.now(timezone.utc).isoformat(timespec="minutes"),
              "machine": f"{platform.system()} {platform.release()}, {os.cpu_count()} processors",
              "graphics_memory_mb": memory, "load_s": load_s, "passed": passed, "results": results}
    assert all(math.isfinite(row["seconds"]) for group in results.values() for row in group)
    path = args.output / f"{slug}.json"
    path.write_text(json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\n{table(args.output)}\n\nAnswers: {path}")


if __name__ == "__main__":
    main()
