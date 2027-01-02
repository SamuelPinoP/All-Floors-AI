"""The worlds whose roads frontend/src/viewport/walkRoads.test.ts walks from end to end.

The backend lays the roads and Play's own movement code is in the studio, so the test needs worlds that were saved.
backend/tests/test_walkable_roads.py fails when they are no longer what the backend makes.

Usage: python scripts/walk_worlds.py   (writes them again; do it on Linux, where the test compares every place)
"""

from __future__ import annotations

import base64
import json
import sys
from array import array
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.engines.blockout import build_preview
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint

SAVED = ROOT / "frontend" / "src" / "viewport" / "walkWorlds.json"
WORLDS = {
    "a mountain": ("An alpine mountain range with a road", "mountains", 4),
    "a canyon": ("A desert canyon with a road", "canyon", 5),
}


def build(prompt: str, preset: str, seed: int, size: int = 300) -> dict[str, Any]:
    """A steep little world with two roads and no buildings."""
    bp = EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))
    bp.terrain.preset, bp.terrain.seed = preset, seed  # type: ignore[assignment]
    bp.terrain.size_m, bp.terrain.relief_m = size, 110
    bp.roads.network, bp.roads.main_roads = "organic", 2
    bp.buildings.count = 0
    return build_preview(bp)


def packed(preview: dict[str, Any]) -> dict[str, Any]:
    """What a walk needs of a world. The heights are whole centimetres, two bytes each, lowest byte first."""
    terrain = preview["terrain"]
    heights = array("h", [round(height * 100) for height in terrain["heights"]])
    if sys.byteorder == "big":
        heights.byteswap()
    return {
        "size_m": terrain["size_m"],
        "resolution": terrain["resolution"],
        "heights_cm": base64.b64encode(heights.tobytes()).decode(),
        "roads": preview["roads"],
    }


def main() -> None:
    worlds = {name: packed(build(*world)) for name, world in WORLDS.items()}
    SAVED.write_text(json.dumps(worlds, separators=(",", ":")).replace('},"', '},\n"') + "\n", encoding="utf-8")
    print(f"Wrote {SAVED.relative_to(ROOT)}: {SAVED.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
