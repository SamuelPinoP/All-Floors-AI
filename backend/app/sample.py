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
    "Create an 800m × 800m cyberpunk city at night. Generate an interconnected road network, "
    "a central plaza, 12 futuristic buildings, a river, neon signs, vehicles, streetlights, "
    "vending machines and vegetation. Use a cinematic neon look and keep every object independently editable."
)

SAMPLE_BLUEPRINT: dict[str, Any] = {
    "name": "Neon Harbor",
    "summary": "A cyberpunk river district at night, cut by neon-lit streets and a dark harbor.",
    "theme": "cyberpunk",
    "terrain": {
        "preset": "coastal",
        "size_m": 800,
        "relief_m": 64,
        "water_coverage": 0.45,
        "roughness": 0.5,
        "seed": 20261,
    },
    "buildings": {
        "count": 14,
        "style": "cyberpunk",
        "min_height_m": 42,
        "max_height_m": 118,
        "footprint_m": 24,
        "district": "core",
    },
    "roads": {"network": "grid", "width_m": 14, "main_roads": 4, "sidewalks": True},
    "props": [
        {"kind": "streetlight", "count": 40},
        {"kind": "vehicle", "count": 12},
        {"kind": "neon_sign", "count": 12},
        {"kind": "vending_machine", "count": 6},
        {"kind": "bench", "count": 6},
    ],
    "vegetation": {"species": "mixed", "count": 60},
    "water": {"sea": True, "river": True, "lake": False},
    "lighting": {"time_of_day": "night", "weather": "clear", "fog": 0.45, "neon": True},
    "art_direction": {"palette": "neon", "accent_color": "#ff4fd8", "secondary_color": "#4ff0ff"},
    "district_focus": "waterfront",
    "key_landmarks": ["Central plaza", "Neon skyline", "River promenade"],
    "assumptions": [
        "Bundled sample blueprint, not AI-generated.",
        "M2 terrain engine with erosion and hydrology; M3 detailed procedural assets; PBR materials are planned.",
    ],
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
