"""Hardware telemetry for the visible performance panel.

Values are measured on this machine: NVIDIA VRAM through nvidia-smi, system RAM
through the Windows API, CPU through psutil when available.
"""

from __future__ import annotations

import ctypes
import platform
import shutil
import subprocess
import threading
import time
from typing import Any

# nvidia-smi takes about 0.6 s per call on Windows, so no request waits for it:
# the API returns the latest reading and a worker thread takes the next one.
GPU_MAX_AGE_S = 2.0

_lock = threading.Lock()
_gpu: dict[str, Any] = {"reading": None, "measured_at": 0.0, "refreshing": False}

_MEASURING: dict[str, Any] = {
    "name": "Measuring GPU…",
    "vram_total_mb": None,
    "vram_used_mb": None,
    "utilization_percent": None,
    "available": False,
    "measuring": True,
}


def _run(cmd: list[str], timeout: float = 3.0) -> str:
    try:
        out = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout, check=False
        )
        return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def _measure_gpu() -> dict[str, Any]:
    info: dict[str, Any] = {
        "name": "No NVIDIA GPU detected",
        "vram_total_mb": None,
        "vram_used_mb": None,
        "utilization_percent": None,
        "available": False,
        "measuring": False,
    }
    if shutil.which("nvidia-smi"):
        raw = _run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total,memory.used,utilization.gpu",
                "--format=csv,noheader,nounits",
            ]
        )
        line = raw.splitlines()[0] if raw else ""
        parts = [p.strip() for p in line.split(",")]
        if len(parts) >= 4:
            try:
                info.update(
                    name=parts[0],
                    vram_total_mb=int(float(parts[1])),
                    vram_used_mb=int(float(parts[2])),
                    utilization_percent=int(float(parts[3])),
                    available=True,
                )
            except ValueError:
                pass
    return info


def _refresh_gpu(state: dict[str, Any]) -> None:
    """Take one reading into `state`, the cache this worker was started for.

    Writing to `_gpu` by name would let a slow reading from before a reset land in the
    new cache (#60).
    """
    reading = None
    try:
        reading = _measure_gpu()
    finally:
        with _lock:
            if reading is not None:
                state["reading"] = reading
                state["measured_at"] = time.monotonic()
            state["refreshing"] = False


def start_gpu_refresh() -> bool:
    """Take a new GPU reading in a worker thread, unless one is already being taken."""
    with _lock:
        state = _gpu
        if state["refreshing"]:
            return False
        state["refreshing"] = True
    threading.Thread(target=_refresh_gpu, args=(state,), name="gpu-telemetry", daemon=True).start()
    return True


def gpu_info() -> dict[str, Any]:
    """The latest GPU reading, without waiting for nvidia-smi.

    A reading older than GPU_MAX_AGE_S is returned as it is while a worker thread
    takes a new one. Before the first reading exists, it says "Measuring GPU…".
    """
    with _lock:
        reading = _gpu["reading"]
        age = time.monotonic() - _gpu["measured_at"]
    if reading is None or age > GPU_MAX_AGE_S:
        start_gpu_refresh()
    return dict(reading if reading is not None else _MEASURING)


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def ram_info() -> dict[str, Any]:
    total_mb = used_mb = None
    try:
        status = _MemoryStatusEx()
        status.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            total_mb = round(status.ullTotalPhys / 1024 / 1024)
            used_mb = total_mb - round(status.ullAvailPhys / 1024 / 1024)
    except (AttributeError, OSError):
        pass
    return {"ram_total_mb": total_mb, "ram_used_mb": used_mb}


def cpu_percent() -> float | None:
    try:
        import psutil  # type: ignore

        return psutil.cpu_percent(interval=None)
    except Exception:
        return None


def snapshot() -> dict[str, Any]:
    gpu = gpu_info()
    gpu["cpu_percent"] = cpu_percent()
    gpu["platform"] = f"{platform.system()} {platform.release()}"
    gpu["python"] = platform.python_version()
    gpu.update(ram_info())
    return gpu
