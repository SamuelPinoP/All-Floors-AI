"""Clean the demo project list and export every project as a portfolio sample."""

from __future__ import annotations

import json
import re
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000/api"
OUT = Path(__file__).resolve().parents[1] / "portfolio" / "sample_projects"


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    client = httpx.Client(timeout=60)
    projects = client.get(f"{BASE}/projects").json()["projects"]

    for item in projects:
        if item["name"] == "Untitled Environment" and item["object_count"] == 0:
            client.delete(f"{BASE}/projects/{item['id']}")
            print("deleted empty project", item["id"])

    projects = client.get(f"{BASE}/projects").json()["projects"]
    for item in projects:
        if item["name"] == "Neon Harbor" and item["engine"] == "heuristic":
            client.patch(f"{BASE}/projects/{item['id']}", json={"name": "Neon Harbor · Sample"})
        elif item["name"] == "Neon Harbor" and item["engine"] == "llm":
            client.patch(f"{BASE}/projects/{item['id']}", json={"name": "Neon Harbor · AI"})

    projects = client.get(f"{BASE}/projects").json()["projects"]
    for item in projects:
        project = client.get(f"{BASE}/projects/{item['id']}").json()
        path = OUT / f"{slug(item['name'])}.json"
        path.write_text(json.dumps(project, indent=2), encoding="utf-8")
        print(f"exported {item['name']} -> {path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
