"""Measure the real local chat editor on independent, identical scenes.

Run with the backend virtual environment. No model downloads are performed.
The temporary database and any model process started here are closed on exit.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import platform
import sys
import tempfile
import time
from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "backend" / "tests")]

from app.config import default_settings  # noqa: E402
from app.engines.blockout import build_preview  # noqa: E402
from app.llm.client import LocalModelManager  # noqa: E402
from app.orchestrator.planner import build_plan, execute_plan  # noqa: E402
from app.orchestrator.validation import validate_blueprint  # noqa: E402
from app.schemas import EnvironmentBlueprint  # noqa: E402
from app.services.generation import GenerationService  # noqa: E402
from app.services.scene_edits import SceneEditBatch  # noqa: E402
from app.store import Store  # noqa: E402
from neon_harbor import NEON_HARBOR  # noqa: E402

CASES = ROOT / "scripts" / "data" / "chat_cases.json"
OUT = ROOT / "portfolio" / "benchmarks" / "m4-chat.json"


def kind_of(obj: dict[str, Any]) -> str:
    return obj.get("prop_kind") or obj.get("kind", "")


async def chat(generation: Any, project_id: str, message: str, **where: Any) -> dict[str, Any]:
    """What a message comes to once somebody picked the first of the designs, when it was answered with some."""
    result = await generation.chat_edit(project_id, message, **where)
    if "designs" not in result:
        return result
    first = result["designs"]["rounds"][0]["designs"][0]
    return result | await generation.pick_design(project_id, result["project"]["chat_messages"][-1]["id"], first["id"])


def check_result(case: dict[str, Any], before: dict, after: dict) -> list[str]:
    """Return failed assertions. New objects are identified by ID, never by label."""
    old = {obj["id"]: obj for obj in before["preview"]["objects"]}
    new = {obj["id"]: obj for obj in after["preview"]["objects"]}
    added = [obj for key, obj in new.items() if key not in old]
    errors: list[str] = []
    for check in case["assertions"]:
        operation = check["op"]
        if operation == "added":
            matches = [obj for obj in added if kind_of(obj) == check["kind"]]
            if len(matches) != check.get("count", 1):
                errors.append(f"Expected {check.get('count', 1)} new {check['kind']}, got {len(matches)}")
            for obj in matches:
                errors.extend(check_fields(obj, check))
        elif operation == "updated":
            matches = [obj for obj in new.values() if obj["label"] == check["label"]]
            if len(matches) != 1:
                errors.append(f"Expected one object named {check['label']}")
            else:
                errors.extend(check_fields(matches[0], check))
                if old.get(matches[0]["id"]) == matches[0]:
                    errors.append(f"{check['label']} did not change")
        elif operation == "removed":
            remaining = [obj for obj in new.values() if kind_of(obj) == check["kind"]]
            original = [obj for obj in old.values() if kind_of(obj) == check["kind"]]
            if remaining or not original:
                errors.append(f"Expected all existing {check['kind']} objects removed")
        elif operation == "lighting":
            for key, value in check["values"].items():
                if after["blueprint"]["lighting"].get(key) != value:
                    errors.append(f"Lighting {key} did not match {value}")
        elif operation == "person":
            errors.extend(check_person(check, added, new))
        else:
            raise ValueError(f"Unknown assertion {operation}")
    return errors


def check_person(check: dict, added: list[dict], new: dict[str, dict]) -> list[str]:
    """Somebody who was added, or who is known by name: what they do, wear and stand by."""
    fresh = [obj for obj in added if kind_of(obj) == "person"]
    errors = [] if len(fresh) == check.get("added", 0) else [f"Expected {check.get('added', 0)} new people, got {len(fresh)}"]
    found = [obj for obj in new.values() if kind_of(obj) == "person"
             and ("who" not in check or obj["label"] == check["who"])
             and ("role" not in check or obj.get("detail") == check["role"])
             and ("added" not in check or obj in fresh)]
    if not found:
        return [*errors, "Nobody like that is there"]

    def beside(label: str, x: float, z: float) -> bool:
        thing = next(obj for obj in new.values() if obj["label"] == label)
        return math.dist((x, z), (thing["position"][0], thing["position"][2])) < max(thing["size"][0], thing["size"][2]) / 2 + 4

    for obj in found:
        person, name = obj["person"], obj["label"]
        for field, value in check.get("look", {}).items():
            if person.get(field) != value:
                errors.append(f"{name}: {field} is {person.get(field)}, not {value}")
        if "doing" in check and person.get("doing") != check["doing"]:
            errors.append(f"{name}: doing {person.get('doing')}, not {check['doing']}")
        route = person.get("route") or []
        if "stops" in check and (len(route), person.get("route_ends")) != (check["stops"], check["ends"]):
            errors.append(f"{name}: {len(route)} stops and then {person.get('route_ends')}")
        if "near" in check and not beside(check["near"], obj["position"][0], obj["position"][2]):
            errors.append(f"{name} isn't by {check['near']}")
        if "toward" in check and not (route and beside(check["toward"], *route[-1])):
            errors.append(f"{name} doesn't go to {check['toward']}")
    return errors


def check_fields(obj: dict, check: dict) -> list[str]:
    errors = []
    if "height_m" in check:
        height = obj["size"][1]
        if abs(height - check["height_m"]) > check["height_m"] * 0.05:
            errors.append(f"Height {height} m differs from {check['height_m']} m by over 5%")
    if "color" in check and obj.get("color", "").lower() != check["color"].lower():
        errors.append(f"Color {obj.get('color')} differs from {check['color']}")
    return errors


def percentile(values: list[float], fraction: float) -> float | None:
    """Linearly interpolate between sorted observations."""
    if not values:
        return None
    ordered = sorted(values)
    index = (len(ordered) - 1) * fraction
    low = int(index)
    return round(ordered[low] + (ordered[min(low + 1, len(ordered) - 1)] - ordered[low]) * (index - low), 2)


async def seed_project(service: GenerationService, store: Store) -> dict:
    blueprint = json.loads(json.dumps(NEON_HARBOR))
    blueprint.update(name="Chat evaluation scene", theme="modern")
    blueprint["terrain"].update(preset="hills", size_m=200, relief_m=4, water_coverage=0)
    blueprint["buildings"]["count"] = 0
    blueprint["roads"].update(network="none", main_roads=0)
    blueprint["props"] = []
    blueprint["vegetation"]["count"] = 0
    blueprint["water"] = {"sea": False, "river": False, "lake": False}
    parsed = EnvironmentBlueprint.model_validate(blueprint)
    preview = await asyncio.to_thread(build_preview, parsed)
    project = store.create(name=parsed.name)
    store.save_generation(
        project["id"], name=parsed.name, prompt="Evaluation baseline",
        blueprint=parsed.model_dump(), preview=preview,
        plan=execute_plan(build_plan(parsed), preview),
        validation=validate_blueprint(parsed, []).model_dump(),
        engine={"kind": "heuristic", "ai": False},
    )
    commands = [
        {"type": "add_object", "kind": kind, "label": label, "position": [x, 0, 0],
         "size": size, "color": color}
        for kind, label, x, size, color in (
            ("building", "Cedar House", -30, [10, 10, 10], "#d8d6d1"),
            ("tree", "Cedar Tree", 0, [4, 6, 4], "#228b22"),
            ("bench", "Cedar Bench", 30, [2, 1, 1], "#885522"),
        )
    ]
    commands += [
        {"type": "add_object", "kind": "person", "label": label, "position": [x, 0, 12]}
        for label, x in (("Mara", 6), ("Omar", 14))
    ]
    result = await service.apply_edits(project["id"], SceneEditBatch.model_validate({"commands": commands}))
    return result["project"]


def clone_project(store: Store, base: dict) -> dict:
    project = store.create(name=base["name"])
    return store.save_generation(
        project["id"], name=base["name"], prompt=base["prompt"],
        blueprint=base["blueprint"], plan=base["plan"], preview=base["preview"],
        validation=base["validation"], engine=base["engine"],
        scene_edits=base.get("scene_edits") or [],
    )


async def run(cases: list[dict], output: Path, machine: str | None = None) -> None:
    settings = default_settings()
    if not settings.model_configured:
        raise RuntimeError("Install the local model first using the documented setup command.")
    with tempfile.TemporaryDirectory(prefix="p2w-chat-eval-") as temporary:
        directory = Path(temporary)
        settings = replace(settings, data_dir=directory, log_path=directory / "llama.log")
        settings.ensure_dirs()
        store = Store(settings.db_path)
        store.init()
        manager = LocalModelManager(settings)
        service = GenerationService(settings, store, manager)
        results = []
        try:
            status = await manager.ensure_ready()
            base = await seed_project(service, store)
            for case in cases:
                project = clone_project(store, base)
                selected = next((obj["id"] for obj in project["preview"]["objects"]
                                 if obj["label"] == case.get("selected")), None)
                if case.get("selected") and selected is None:
                    raise ValueError(f"Unknown selected object in {case['id']}")
                started = time.perf_counter()
                try:
                    result = await chat(service, project["id"], case["message"], selected_object_id=selected)
                    engine = result["engine"]
                    engine = engine.model_dump() if hasattr(engine, "model_dump") else engine
                    errors = check_result(case, project, result["project"])
                    # A simple direction for people is read without the model on purpose.
                    if not engine.get("ai") and not case.get("simple"):
                        errors.append("Deterministic fallback used")
                    row = {"id": case["id"], "passed": not errors, "errors": errors,
                           "engine": engine.get("kind"), "attempts": engine.get("attempts", 0),
                           "normalizations": engine.get("normalizations") or [],
                           "completion_tokens": engine.get("completion_tokens") or 0,
                           "inference_ms": (engine.get("duration_ms") or 0) if engine.get("ai") else None}
                except Exception as exc:
                    row = {"id": case["id"], "passed": False, "errors": [str(exc)],
                           "engine": "error", "attempts": 0, "completion_tokens": 0, "inference_ms": None}
                row["wall_ms"] = round((time.perf_counter() - started) * 1000)
                results.append(row)
                print(f"{case['id']} {'PASS' if row['passed'] else 'FAIL'} {row['wall_ms']}ms", flush=True)
                store.delete(project["id"])
        finally:
            await manager.shutdown()
    times = [row["wall_ms"] for row in results]
    model_rows = [row for row in results if row["engine"] == "llm"]
    tokens = sum(row["completion_tokens"] for row in model_rows)
    inference_ms = sum(row["inference_ms"] or 0 for row in model_rows)
    report = {
        "date_utc": datetime.now(timezone.utc).date().isoformat(),
        "model": Path(settings.model_path).name, "runtime": "llama.cpp",
        "platform": platform.system() + " " + platform.release(),
        "machine": machine,
        "python": platform.python_version(), "cases": len(results),
        "passed": sum(row["passed"] for row in results),
        "pass_rate": round(sum(row["passed"] for row in results) / len(results) * 100, 2),
        "p50_wall_ms": percentile(times, 0.5), "p95_wall_ms": percentile(times, 0.95),
        "completion_tokens": tokens, "inference_ms": inference_ms,
        "tokens_per_second": round(tokens / inference_ms * 1000, 2) if inference_ms else None,
        "repairs": sum(max(0, row["attempts"] - 1) for row in results),
        "normalizations": sum(bool(row.get("normalizations")) for row in results),
        "fallbacks": sum(row["engine"] == "heuristic" for row in results),
        "errors": sum(row["engine"] == "error" for row in results),
        "results": results,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "results"}, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=CASES)
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--machine", help="Hardware description to record in the report")
    args = parser.parse_args()
    cases = json.loads(args.cases.read_text(encoding="utf-8"))
    if not cases:
        parser.error("The case file must contain at least one case.")
    asyncio.run(run(cases, args.output, args.machine))


if __name__ == "__main__":
    main()
