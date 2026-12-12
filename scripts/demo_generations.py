"""Generate the portfolio sample projects through the real local model.

Requires the backend on 127.0.0.1:8000 and the local model installed.
Writes project exports to portfolio/sample_projects/.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000/api"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "portfolio" / "sample_projects"

PROMPTS = [
    (
        "ai-neon-waterfront",
        "Create an 800m × 800m cyberpunk city at night with an interconnected road network, "
        "12 futuristic buildings, a river, neon signs, vehicles, streetlights and vending machines.",
    ),
    (
        "ai-canyon-outpost",
        "Generate a desert canyon outpost at dusk with a winding access road, six industrial "
        "buildings, antenna towers, crates and a few vehicles.",
    ),
]


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    client = httpx.Client(timeout=300)
    for slug, prompt in PROMPTS:
        project = client.post(f"{BASE}/projects", json={"name": "Generating…"}).json()
        started = time.perf_counter()
        response = client.post(f"{BASE}/projects/{project['id']}/blueprint", json={"prompt": prompt})
        elapsed = time.perf_counter() - started
        if response.status_code != 200:
            print(f"[fail] {slug}: HTTP {response.status_code} {response.text[:300]}")
            return 1
        data = response.json()
        engine = data["engine"]
        stats = data["preview"]["stats"]
        print(
            f"[ok] {data['name']} ({slug}) · {elapsed:.1f}s wall · "
            f"{engine['kind']} · {engine.get('completion_tokens')} tokens · "
            f"{engine.get('tokens_per_second')} tok/s · {stats['object_count']} objects · "
            f"buildings {stats['by_category'].get('Buildings', 0)}/{data['blueprint']['buildings']['count']}"
        )
        (OUT / f"{slug}.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
