"""Rebuild the M2 sample projects from their saved blueprints and re-export.

Use this after a terrain engine change. The blueprint and engine history stay
unchanged; only the deterministic preview and the terrain ZIP are refreshed.
"""

from __future__ import annotations

import json
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000/api"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "portfolio" / "sample_projects"
SAMPLES = ("m2-alpine-range", "m2-desert-canyon", "m2-lake-island")


def main() -> int:
    client = httpx.Client(timeout=120)
    for sample in SAMPLES:
        path = OUT / f"{sample}.json"
        if not path.is_file():
            print(f"[skip] {path.name} is missing")
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        response = client.post(f"{BASE}/projects/{data['id']}/rebuild")
        if response.status_code != 200:
            print(f"[fail] {sample}: HTTP {response.status_code} {response.text[:300]}")
            return 1
        project = response.json()
        terrain = project["preview"]["terrain"]
        print(
            f"[ok] {project['name']} · {terrain['preset']} · "
            f"snow {terrain['hydrology']['mask_summary']['snow_fraction']:.3f} · "
            f"grass {terrain['hydrology']['mask_summary']['grass_fraction']:.3f} · "
            f"{len(project['preview']['rivers'])} rivers · "
            f"{project['preview']['total_ms']} ms"
        )
        path.write_text(json.dumps(project, indent=2), encoding="utf-8")
        exported = client.get(f"{BASE}/projects/{data['id']}/terrain/export")
        if exported.status_code != 200:
            print(f"[fail] export: HTTP {exported.status_code} {exported.text[:300]}")
            return 1
        (OUT / f"{sample}-terrain.zip").write_bytes(exported.content)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
