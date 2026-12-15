"""Generate Milestone 3 detailed-asset samples through the local model.

Requires the backend on 127.0.0.1:8000 and the local Qwen3-VL model files.
Writes each project JSON plus three per-object OBJ/MTL export ZIPs to
portfolio/sample_projects/. The prompts ask for cities, vegetation and props so
the asset catalog is exercised across all three asset groups.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000/api"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "portfolio" / "sample_projects"

CASES = [
    (
        "m3-neon-vertigo",
        (
            "Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline "
            "of 18 towers of different heights, a river through the district, magenta and cyan "
            "neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few "
            "planters. Use a neon palette, a vivid night skyline and no uniform building blocks."
        ),
    ),
    (
        "m3-alpine-observatory",
        (
            "Generate a remote alpine research valley at dawn with steep snow-capped peaks, a "
            "clear river, a dense pine forest, one small research pavilion with antennas, wooden "
            "crates and no roads or vehicles. Use a cinematic palette with cool glacier accents."
        ),
    ),
    (
        "m3-harbor-terraces",
        (
            "Generate a Mediterranean harbor town on a clear late afternoon on lush green "
            "coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, "
            "a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few "
            "vehicles and a turquoise bay. Use a natural palette with white walls and turquoise "
            "accents."
        ),
    ),
]

def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1] if len(sys.argv) > 1 else None
    client = httpx.Client(timeout=400)
    for sample, prompt in CASES:
        if only and only not in sample:
            continue
        project = client.post(f"{BASE}/projects", json={"name": f"M3 {sample}"}).json()
        started = time.perf_counter()
        response = client.post(
            f"{BASE}/projects/{project['id']}/blueprint", json={"prompt": prompt}
        )
        elapsed = time.perf_counter() - started
        if response.status_code != 200:
            print(f"[fail] {sample}: HTTP {response.status_code} {response.text[:300]}")
            return 1
        data = response.json()
        engine = data["engine"]
        preview = data["preview"]
        stats = preview["stats"]
        assets = preview["assets"]
        print(
            f"[ok] {data['name']} ({sample}) · {elapsed:.1f}s wall · {engine['kind']} · "
            f"{engine.get('completion_tokens')} tokens · {engine.get('tokens_per_second')} tok/s · "
            f"preset {preview['terrain']['preset']} · {stats['object_count']} objects · "
            f"{assets['used_archetypes']} asset types · {assets['triangles']} exact export tris · "
            f"assets stage {preview['stage_ms'].get('assets', 0)} ms"
        )
        (OUT / f"{sample}.json").write_text(json.dumps(data, indent=2), encoding="utf-8")

        # Remove an older run of the same prompt so the project rail stays clean.
        for item in client.get(f"{BASE}/projects").json()["projects"]:
            if item.get("prompt") == prompt and item["id"] != project["id"]:
                client.delete(f"{BASE}/projects/{item['id']}")

        examples: list[dict] = []
        for group in ("building", "vegetation", "prop"):
            found = next(
                (obj for obj in preview["objects"] if obj.get("asset", {}).get("group") == group),
                None,
            )
            if found:
                examples.append(found)
        for obj in examples[:3]:
            exported = client.get(
                f"{BASE}/projects/{project['id']}/objects/{obj['id']}/asset"
            )
            if exported.status_code != 200:
                print(
                    f"[fail] asset export {obj['id']}: HTTP {exported.status_code} "
                    f"{exported.text[:200]}"
                )
                return 1
            suffix = obj["asset"]["archetype"]
            path = OUT / f"{sample}-asset-{suffix}.zip"
            path.write_bytes(exported.content)
            print(f"     saved {path.name} ({obj['label']})")
        print(f"     saved {sample}.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
