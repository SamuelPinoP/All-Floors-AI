"""Create one project with two recorded generations, for the History tab demo."""

from __future__ import annotations

import httpx

BASE = "http://127.0.0.1:8000/api"
PROMPTS = [
    "Generate a misty pine island with a river, a lake, 6 buildings and 120 trees.",
    "Create a small desert outpost at dusk with 4 industrial buildings, a road and 30 crates.",
]


def main() -> int:
    client = httpx.Client(timeout=300)
    project = client.post(f"{BASE}/projects", json={"name": "History Demo"}).json()
    for prompt in PROMPTS:
        response = client.post(f"{BASE}/projects/{project['id']}/blueprint", json={"prompt": prompt})
        response.raise_for_status()
        data = response.json()
        print(f"[ok] {data['name']} · {data['engine']['kind']} · history {len(data['history'])}")
    final = client.get(f"{BASE}/projects/{project['id']}").json()
    for entry in final["history"]:
        print(f"  - {entry['name']} · {entry['engine']} · {entry['objects']} objects · {entry['prompt'][:60]}")
    print("project", final["id"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
