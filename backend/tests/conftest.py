from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

# Importing app.main opens the app's own database. Point it at a folder of this
# process, so tests never touch your projects or another test process's file.
_data_dir = tempfile.TemporaryDirectory(prefix="p2w-tests-", ignore_cleanup_errors=True)
os.environ["P2W_DATA_DIR"] = _data_dir.name

from app.config import Settings  # noqa: E402
from app import sample  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _build_the_sample_world_once():
    """Every app start seeds the bundled sample, always from the same blueprint.

    The builder is deterministic (test_blockout proves it), so one test run
    builds that world once and hands each app its own copy.
    """
    build = sample.build_preview
    built: dict[str, str] = {}

    def build_once(blueprint):
        key = blueprint.model_dump_json()
        if key not in built:
            built[key] = json.dumps(build(blueprint))
        return json.loads(built[key])

    sample.build_preview = build_once
    yield
    sample.build_preview = build


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        llama_server=tmp_path / "llama-server.exe",
        model_path=tmp_path / "model.gguf",
        mmproj_path=tmp_path / "mmproj.gguf",
        llama_port=18080,
        llama_ctx=8192,
        llm_timeout_s=30,
        auto_start_model=False,
        allow_heuristic_fallback=True,
        log_path=tmp_path / "logs" / "llama.log",
        # Starlette's TestClient sends "Host: testserver".
        allowed_hosts=("127.0.0.1", "localhost", "::1", "testserver"),
    )


@pytest.fixture()
def client(settings: Settings):
    with TestClient(create_app(settings)) as test_client:
        yield test_client
