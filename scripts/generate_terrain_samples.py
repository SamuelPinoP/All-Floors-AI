"""Generate the three Milestone 2 terrain samples through the local model.

Requires the backend on 127.0.0.1:8000. Writes project JSON and the terrain ZIP
to portfolio/sample_projects/. The prompts force three different landforms.
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000/api"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "portfolio" / "sample_projects"

CASES = [
    (
        "m2-alpine-range",
        "Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, "
        "deep eroded valleys, a winding river and no buildings or roads.",
    ),
    (
        "m2-desert-canyon",
        "Generate a wide desert canyon at dusk with layered rock walls, a meandering river "
        "on the canyon floor, sparse dry vegetation and no buildings or roads.",
    ),
    (
        "m2-lake-island",
        "Generate a tropical island with a central freshwater lake, a river, sandy beaches, "
        "palm trees and no buildings or roads.",
    ),
]


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    client = httpx.Client(timeout=300)
    for sample, prompt in CASES:
        project = client.post(f"{BASE}/projects", json={"name": f"M2 {sample}"}).json()
        started = time.perf_counter()
        response = client.post(f"{BASE}/projects/{project['id']}/blueprint", json={"prompt": prompt})
        elapsed = time.perf_counter() - started
        if response.status_code != 200:
            print(f"[fail] {sample}: HTTP {response.status_code} {response.text[:300]}")
            return 1
        data = response.json()
        engine = data["engine"]
        terrain = data["preview"]["terrain"]
        stats = data["preview"]["stats"]
        print(
            f"[ok] {data['name']} ({sample}) · {elapsed:.1f}s wall · {engine['kind']} · "
            f"{engine.get('completion_tokens')} tokens · {engine.get('tokens_per_second')} tok/s · "
            f"preset {terrain['preset']} · {terrain['resolution']}² · "
            f"{stats['terrain_triangles']} tris · {len(data['preview']['rivers'])} rivers · "
            f"{stats['object_count']} objects"
        )
        (OUT / f"{sample}.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
        exported = client.get(f"{BASE}/projects/{project['id']}/terrain/export")
        if exported.status_code != 200:
            print(f"[fail] terrain export: HTTP {exported.status_code} {exported.text[:300]}")
            return 1
        (OUT / f"{sample}-terrain.zip").write_bytes(exported.content)
        print(f"     saved {sample}.json and {sample}-terrain.zip")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
