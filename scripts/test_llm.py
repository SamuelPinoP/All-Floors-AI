"""Manual local-model check: one blueprint, printed with real timings.

Usage:
  .venv/Scripts/python.exe scripts/test_llm.py "Generate a misty pine island"
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import default_settings  # noqa: E402
from app.llm.prompts import messages_for  # noqa: E402
from app.orchestrator.normalize import normalize_blueprint  # noqa: E402
from app.orchestrator.signals import seed_from_prompt  # noqa: E402
from app.schemas import EnvironmentBlueprint  # noqa: E402


def main() -> int:
    prompt = " ".join(sys.argv[1:]) or (
        "Generate a mountainous island with a central lake, three rivers, "
        "dense forests and a small coastal village."
    )
    settings = default_settings(ROOT)
    payload = {
        "model": "local",
        "messages": messages_for(prompt),
        "temperature": 0.2,
        "top_p": 0.9,
        "max_tokens": 2000,
        "seed": seed_from_prompt(prompt),
        "response_format": {"type": "json_object"},
        "stream": False,
    }
    started = time.perf_counter()
    response = httpx.post(
        f"{settings.llama_url}/v1/chat/completions", json=payload, timeout=300
    )
    elapsed = time.perf_counter() - started
    if response.status_code != 200:
        print("HTTP", response.status_code, response.text[:800])
        return 1
    data = response.json()
    text = data["choices"][0]["message"]["content"]
    usage = data.get("usage", {})
    print(f"duration: {elapsed:.2f}s  usage: {usage}  finish: {data['choices'][0].get('finish_reason')}")
    print("--- raw output (first 1200 chars) ---")
    print(text[:1200])
    raw = json.loads(text[text.find("{") : text.rfind("}") + 1])
    normalized, repairs = normalize_blueprint(raw, prompt)
    blueprint = EnvironmentBlueprint.model_validate(normalized)
    print("--- validated blueprint ---")
    print(json.dumps(blueprint.model_dump(), indent=2))
    print("repairs:", repairs)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
