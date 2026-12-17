from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        llama_server=tmp_path / "llama-server.exe",
        model_path=tmp_path / "model.gguf",
        mmproj_path=tmp_path / "mmproj.gguf",
        llama_port=18080,
        llama_ctx=4096,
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
