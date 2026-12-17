"""The System panel never waits for a model server that isn't running, or for nvidia-smi (#12)."""

from __future__ import annotations

import asyncio
import socket
import threading
import time
from dataclasses import replace

import pytest

from app import hardware
from app.config import Settings
from app.llm.client import LocalModelManager


def _closed_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture()
def fresh_gpu(monkeypatch: pytest.MonkeyPatch):
    """Start every test with no GPU reading and a fake nvidia-smi that takes 0.4 s."""
    calls: list[float] = []

    def slow_measure() -> dict:
        calls.append(time.monotonic())
        time.sleep(0.4)
        return {
            "name": "Fake GPU",
            "vram_total_mb": 8188,
            "vram_used_mb": 512 + len(calls),
            "utilization_percent": 3,
            "available": True,
            "measuring": False,
        }

    monkeypatch.setattr(hardware, "_measure_gpu", slow_measure)
    monkeypatch.setattr(hardware, "_gpu", {"reading": None, "measured_at": 0.0, "refreshing": False})
    yield calls
    deadline = time.monotonic() + 2
    while hardware._gpu["refreshing"] and time.monotonic() < deadline:
        time.sleep(0.02)


def _wait_for_reading(timeout: float = 2.0) -> None:
    deadline = time.monotonic() + timeout
    while hardware._gpu["refreshing"] and time.monotonic() < deadline:
        time.sleep(0.02)
    assert not hardware._gpu["refreshing"], "the GPU reading never finished"


def test_probe_gives_up_quickly_when_no_model_server_runs(settings: Settings) -> None:
    manager = LocalModelManager(replace(settings, llama_port=_closed_port()))
    started = time.perf_counter()
    ready, model_id = asyncio.run(manager._http_ready())
    elapsed = time.perf_counter() - started
    assert (ready, model_id) == (False, None)
    # Windows retries a refused localhost connection for about 2 s without a short connect
    # timeout, and loading the TLS CA bundle for every client added about 200 ms more.
    assert elapsed < 0.5, f"the probe took {elapsed:.2f} s against a closed port"


def test_first_gpu_reading_does_not_wait_for_nvidia_smi(fresh_gpu: list[float]) -> None:
    started = time.perf_counter()
    first = hardware.gpu_info()
    assert time.perf_counter() - started < 0.2
    assert first["measuring"] is True and first["available"] is False

    _wait_for_reading()
    second = hardware.gpu_info()
    assert second["name"] == "Fake GPU" and second["measuring"] is False
    assert len(fresh_gpu) == 1


def test_stale_gpu_reading_is_returned_at_once_and_refreshed_once(fresh_gpu: list[float]) -> None:
    hardware.gpu_info()
    _wait_for_reading()
    hardware._gpu["measured_at"] = time.monotonic() - hardware.GPU_MAX_AGE_S - 1

    started = time.perf_counter()
    stale = hardware.gpu_info()
    again = hardware.gpu_info()
    assert time.perf_counter() - started < 0.2
    assert stale["vram_used_mb"] == again["vram_used_mb"] == 513
    assert hardware.start_gpu_refresh() is False, "a second nvidia-smi started while one was running"

    _wait_for_reading()
    assert hardware.gpu_info()["vram_used_mb"] == 514
    assert len(fresh_gpu) == 2


def test_a_failed_reading_does_not_block_later_ones(monkeypatch: pytest.MonkeyPatch, fresh_gpu: list[float]) -> None:
    def broken() -> dict:
        raise RuntimeError("nvidia-smi crashed")

    monkeypatch.setattr(hardware, "_measure_gpu", broken)
    monkeypatch.setattr(hardware.threading, "excepthook", lambda args: None)
    hardware.gpu_info()
    _wait_for_reading()
    assert hardware._gpu["reading"] is None
    assert hardware.start_gpu_refresh() is True, "a crashed reading left the refresh flag set"
    _wait_for_reading()


def test_system_endpoint_reads_hardware_off_the_event_loop(client, monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[bool] = []

    def fake_snapshot() -> dict:
        try:
            asyncio.get_running_loop()
            seen.append(True)
        except RuntimeError:
            seen.append(False)
        return {"name": "Fake GPU", "measuring": False}

    monkeypatch.setattr("app.api.snapshot", fake_snapshot)
    response = client.get("/api/system")
    assert response.status_code == 200
    assert response.json()["hardware"]["name"] == "Fake GPU"
    assert seen == [False], "snapshot() ran on the event loop"


def test_a_reading_started_before_a_reset_does_not_land_after_it(monkeypatch: pytest.MonkeyPatch) -> None:
    """A worker finishes into the state it was started for, never into a newer one (#60).

    In the full test run a real nvidia-smi reading, started by an earlier test, landed
    after this file's fixture reset the state, so "Fake GPU" read "NVIDIA GeForce …".
    """
    release = threading.Event()
    finished = threading.Event()

    def old_measure() -> dict:
        release.wait(2)
        return {"name": "Reading from before the reset", "available": True, "measuring": False}

    monkeypatch.setattr(hardware, "_measure_gpu", old_measure)
    monkeypatch.setattr(hardware, "_gpu", {"reading": None, "measured_at": 0.0, "refreshing": False})
    original_refresh = hardware._refresh_gpu

    def tracked_refresh(*args: object) -> None:
        try:
            original_refresh(*args)
        finally:
            finished.set()

    monkeypatch.setattr(hardware, "_refresh_gpu", tracked_refresh)
    assert hardware.start_gpu_refresh()
    fresh = {"reading": None, "measured_at": 0.0, "refreshing": False}
    monkeypatch.setattr(hardware, "_gpu", fresh)
    release.set()
    assert finished.wait(2), "the worker never finished"
    assert fresh == {"reading": None, "measured_at": 0.0, "refreshing": False}
