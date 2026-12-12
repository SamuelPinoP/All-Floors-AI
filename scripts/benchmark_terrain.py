"""Benchmark the Milestone 2 terrain engine on this machine.

Usage:
    .venv/Scripts/python.exe scripts/benchmark_terrain.py --resolutions 97 129 193
    .venv/Scripts/python.exe scripts/benchmark_terrain.py --json portfolio/benchmarks/m2-terrain.json
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.engines.terrain import build_terrain  # noqa: E402
from app.schemas import TerrainSpec, WaterSpec  # noqa: E402

CASES = [
    (
        "Alpine Range",
        TerrainSpec(
            preset="mountains",
            size_m=1200,
            relief_m=380,
            water_coverage=0.12,
            roughness=0.72,
            seed=20261,
        ),
        WaterSpec(river=True),
    ),
    (
        "Desert Canyon",
        TerrainSpec(
            preset="canyon",
            size_m=900,
            relief_m=210,
            water_coverage=0.1,
            roughness=0.55,
            seed=1187,
        ),
        WaterSpec(river=True),
    ),
    (
        "Lake Island",
        TerrainSpec(
            preset="island",
            size_m=900,
            relief_m=140,
            water_coverage=0.52,
            roughness=0.5,
            seed=8821,
        ),
        WaterSpec(sea=True, river=True, lake=True),
    ),
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--resolutions", type=int, nargs="+", default=[97, 129, 193])
    parser.add_argument("--json", type=Path, default=None)
    args = parser.parse_args()

    rows = []
    for name, terrain, water in CASES:
        for resolution in args.resolutions:
            started = time.perf_counter()
            field = build_terrain(terrain, water, resolution=resolution)
            elapsed = int((time.perf_counter() - started) * 1000)
            row = {
                "case": name,
                "preset": terrain.preset,
                "resolution": field.resolution,
                "triangles": (field.resolution - 1) ** 2 * 2,
                "total_ms": elapsed,
                "stages_ms": field.stage_ms,
                "rivers": len(field.rivers),
                "water": field.water_kind,
                "erosion": field.erosion,
                "hydrology": {
                    "max_flow": field.hydrology.get("max_flow"),
                    "river_count": field.hydrology.get("river_count"),
                },
            }
            rows.append(row)
            print(
                f"{name:14s} {field.resolution:3d}^2  {elapsed:5d} ms  "
                f"terrain {field.stage_ms.get('terrain', 0):4d}  "
                f"erosion {field.stage_ms.get('erosion', 0):4d}  "
                f"hydro {field.stage_ms.get('hydrology', 0):4d}  "
                f"analysis {field.stage_ms.get('analysis', 0):4d}  "
                f"{row['triangles']:6d} tris  {row['rivers']} rivers"
            )

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "machine": "Windows 11 · RTX 4070 Laptop 8 GB · 32 GB RAM",
            "engine": "p2w-terrain-v2",
            "python": sys.version.split()[0],
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "rows": rows,
        }
        args.json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"wrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
