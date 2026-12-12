"""Hardware telemetry for the visible performance panel.

Values are measured on this machine: NVIDIA VRAM through nvidia-smi, system RAM
through the Windows API, CPU through psutil when available.
"""

from __future__ import annotations

import ctypes
import platform
import shutil
import subprocess
import time
from typing import Any

_cache: dict[str, Any] = {"ts": 0.0, "gpu": None}


def _run(cmd: list[str], timeout: float = 3.0) -> str:
    try:
        out = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout, check=False
        )
        return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def gpu_info() -> dict[str, Any]:
    now = time.time()
    if _cache["gpu"] is not None and now - float(_cache["ts"]) < 1.5:
        return dict(_cache["gpu"])
    info: dict[str, Any] = {
        "name": "No NVIDIA GPU detected",
        "vram_total_mb": None,
        "vram_used_mb": None,
        "utilization_percent": None,
        "available": False,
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
    _cache["gpu"] = info
    _cache["ts"] = now
    return dict(info)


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
