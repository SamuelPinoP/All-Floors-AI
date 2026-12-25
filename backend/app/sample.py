"""Bundled demonstration project.

Seeded once so the viewport is never empty on first launch. It is explicitly
labelled as a curated sample, not AI output.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.engines.blockout import build_preview
from app.orchestrator.planner import build_plan, execute_plan
from app.orchestrator.validation import validate_blueprint
from app.schemas import EngineInfo, EnvironmentBlueprint
from app.store import Store

# The Windows package carries the finished sample, so the first start doesn't have to build
# it. scripts/build_portable.py writes this file with the packaged code. A source checkout
# has none and builds the sample itself.
PREBUILT = Path(__file__).with_name("prebuilt_sample.json")

SAMPLE_PROMPT = (
    "Create an 800m alpine valley on a clear morning with steep snow-capped peaks, a winding river, "
    "a lake, a dense pine forest, a few wooden cabins and a gravel road."
)

SAMPLE_BLUEPRINT: dict[str, Any] = {
    "name": "First Light Valley",
    "summary": "A quiet valley at dawn, with snowy peaks, a pine forest, a lake and a few cabins.",
    "theme": "natural",
    "terrain": {
        "preset": "valley",
        "size_m": 800,
        "relief_m": 260,
        "water_coverage": 0.45,
        "roughness": 0.55,
        "seed": 1828908433,
        "snow": "peaks",
    },
    "buildings": {
        "count": 4,
        "style": "residential",
        "min_height_m": 5,
        "max_height_m": 9,
        "footprint_m": 10,
        "district": "core",
    },
    "roads": {"network": "organic", "width_m": 6, "main_roads": 1, "sidewalks": False},
    "props": [{"kind": "bench", "count": 4}],
    "vegetation": {"species": "pine", "count": 280},
    "water": {"sea": False, "river": True, "river_count": 1, "lake": True},
    "lighting": {"time_of_day": "dawn", "weather": "clear", "fog": 0.2, "neon": False},
    "art_direction": {"palette": "cinematic", "accent_color": "#e9b76b", "secondary_color": "#6f9fb8"},
    "district_focus": "valley",
    "key_landmarks": ["Snowy peaks", "Pine forest", "Valley lake"],
    "assumptions": ["Bundled sample blueprint, not AI-generated."],
}


def build_sample() -> dict[str, Any]:
    blueprint = EnvironmentBlueprint.model_validate(SAMPLE_BLUEPRINT)
    preview = build_preview(blueprint)
    plan = execute_plan(build_plan(blueprint), preview)
    report = validate_blueprint(blueprint, ["Bundled demonstration blueprint."])
    engine = EngineInfo(
        kind="heuristic",
        ai=False,
        name="Curated sample blueprint",
        provider="bundled",
        fallback_reason="This project ships with the app as a sample. It is not AI-generated.",
    )
    return {
        "name": blueprint.name,
        "prompt": SAMPLE_PROMPT,
        "blueprint": blueprint.model_dump(),
        "plan": plan,
        "preview": preview,
        "validation": report.model_dump(),
        "engine": engine.model_dump(),
    }


def write_prebuilt(target: Path = PREBUILT) -> None:
    target.write_text(json.dumps(build_sample(), separators=(",", ":")), encoding="utf-8")


def ensure_sample(store: Store) -> dict[str, Any] | None:
    if store.count() > 0:
        return None
    sample = json.loads(PREBUILT.read_text(encoding="utf-8")) if PREBUILT.is_file() else build_sample()
    project = store.create(name=sample["name"], prompt=sample["prompt"])
    return store.save_generation(project["id"], **sample)
