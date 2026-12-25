"""Tests for the report of scripts/benchmark_viewport.py (#159). The numbers come from
a real graphics card, so a test only checks what the report says about them."""

from __future__ import annotations

import importlib.util
from pathlib import Path

_path = Path(__file__).resolve().parents[2] / "scripts" / "benchmark_viewport.py"
_spec = importlib.util.spec_from_file_location("benchmark_viewport", _path)
benchmark = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(benchmark)


def _run(world: str, fps: float, level: str = "high", card: str = "NVIDIA GeForce RTX 4070",
         gpu: float | None = 9.5) -> dict:
    return {"world": world, "level": level, "fps": fps, "slowest": fps / 2, "gpu": gpu, "gpuSlow": gpu, "frames": 700,
            "triangles": 1_234_567, "calls": 210, "width": 1920, "height": 1080, "card": card}


def _report(*runs: dict) -> str:
    return benchmark.report(list(runs), "2026-12-25", "abc1234", "Windows 11")


def test_the_budget_is_about_high_only() -> None:
    runs = _run("coastal", 88.0), _run("neon", 59.94), _run("neon", 31.0, "ultra")
    assert "All 2 worlds are within the budget" in _report(*runs)
    assert "Over the budget on High: neon." in _report(_run("coastal", 88.0), _run("neon", 44.0))
    assert "The budget was not tested" in _report(_run("neon", 90.0, "medium"))


def test_every_run_gets_a_row_with_its_real_numbers() -> None:
    page = _report(_run("coastal", 88.0), _run("neon", 61.2, gpu=None))
    assert "| coastal | high | 88.0 | 44.0 | 9.5 | 9.5 | 1,234,567 | 210 |" in page
    assert "| neon | high | 61.2 | 30.6 | not told | not told |" in page
    assert "`abc1234`" in page and "RTX 4070" in page


def test_a_processor_is_never_passed_off_as_a_graphics_card() -> None:
    warning = "A processor drew these"
    assert warning in _report(_run("neon", 3.0, card="ANGLE (Google, Vulkan (SwiftShader Device))"))
    assert warning not in _report(_run("neon", 90.0))
