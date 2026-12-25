"""Optional, resumable installation of the studio's existing local model."""

from __future__ import annotations

import hashlib
import logging
import shutil
import tempfile
import threading
import urllib.error
import uuid
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.config import ROOT, Settings
from app.model_transfer import stage

log = logging.getLogger("prompt2world.setup")

LLAMA = "https://github.com/ggml-org/llama.cpp/releases/download/b13171"
MODEL = "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/f982a07559d4a2f6c8744d840bf6fccab30eea96"


@dataclass(frozen=True)
class File:
    name: str
    url: str
    digest: str


ARCHIVES = (
    File("llama.zip", f"{LLAMA}/llama-b13171-bin-win-cuda-12.4-x64.zip",
         "eeb76673d161f9711eccc069628d922ed2e21447f9204908a8b51c48bf07207b"),
    File("cudart.zip", f"{LLAMA}/cudart-llama-bin-win-cuda-12.4-x64.zip",
         "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6"),
)
MODELS = (
    File("Qwen3VL-8B-Instruct-Q4_K_M.gguf", f"{MODEL}/Qwen3VL-8B-Instruct-Q4_K_M.gguf",
         "67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2"),
    File("mmproj-Qwen3VL-8B-Instruct-F16.gguf", f"{MODEL}/mmproj-Qwen3VL-8B-Instruct-F16.gguf",
         "ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38"),
)
STEPS = len(ARCHIVES) + len(MODELS)
SPACE_GB = 10


def install(
    root: Path,
    report: Callable[[dict], None],
    cancelled: Callable[[], bool],
    transfer=stage,
) -> None:
    runtime = root / ".runtime"
    staging = runtime / "model-setup"

    def fetch(file: File) -> Path:
        step = [entry.name for entry in (*ARCHIVES, *MODELS)].index(file.name) + 1
        target = staging / file.name
        last_bucket = -1

        def progress(value: tuple[int, int | None]) -> None:
            nonlocal last_bucket
            if cancelled():
                raise InterruptedError("Download paused. Run setup again to resume.")
            done, total = value
            bucket = done // (16 * 1024 * 1024)
            if bucket != last_bucket or done == total:
                report({"message": "Downloading local AI", "done": done, "total": total, "step": step})
                last_bucket = bucket

        transfer(file.url, target, progress)
        if cancelled():
            raise InterruptedError("Download paused. Run setup again to resume.")
        report({"message": "Checking the download", "done": 0, "total": None, "step": step})
        with target.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        if digest != file.digest:
            target.rename(target.with_name(target.name + ".incomplete-" + uuid.uuid4().hex))
            raise ValueError(f"{file.name} did not match the expected checksum. Run setup again to download it anew.")
        return target

    llama = runtime / "llama"
    if not (llama / "llama-server.exe").is_file():
        if llama.exists() and any(llama.iterdir()):
            raise OSError("The local runtime folder already contains files. Existing files were preserved.")
        archives = [fetch(file) for file in ARCHIVES]
        staging.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="runtime-", dir=staging) as temporary:
            unpacked = Path(temporary)
            report({"message": "Unpacking local AI", "done": 0, "total": None, "step": len(ARCHIVES)})
            for archive in archives:
                with zipfile.ZipFile(archive) as source:
                    source.extractall(unpacked)
            servers = list(unpacked.rglob("llama-server.exe"))
            if len(servers) != 1:
                raise ValueError("The runtime archive did not contain one studio model server.")
            server_dir = servers[0].parent
            shutil.copytree(server_dir, llama, dirs_exist_ok=True)
            if server_dir != unpacked:
                for item in unpacked.iterdir():
                    if item.is_file():
                        shutil.copy2(item, llama / item.name)
    for file in MODELS:
        destination = runtime / "models" / file.name
        if destination.is_file():
            continue
        source = fetch(file)
        destination.parent.mkdir(parents=True, exist_ok=True)
        source.rename(destination)
    report({"message": "Local AI is ready", "done": 1, "total": 1, "step": STEPS})


class LocalAiSetup:
    """One download at a time, in its own thread, that the studio can start, pause and watch."""

    def __init__(self, settings: Settings, run: Callable[..., None] = install) -> None:
        self.settings = settings
        self._run = run
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._state = "idle"
        self._event: dict = {"message": "", "done": 0, "total": None, "step": 0}

    def status(self) -> dict:
        with self._lock:
            started = (ROOT / ".runtime" / "model-setup").is_dir()
            state = "installed" if self.settings.model_configured else self._state
            if state == "idle" and started:
                state = "paused"
            return {"state": state, "steps": STEPS, "space_gb": SPACE_GB, **self._event}

    def start(self) -> dict:
        with self._lock:
            if not self.settings.model_configured and (self._thread is None or not self._thread.is_alive()):
                self._stop.clear()
                self._state = "downloading"
                self._event = {"message": "Starting the download", "done": 0, "total": None, "step": 0}
                self._thread = threading.Thread(target=self._work, name="local-ai-setup", daemon=True)
                self._thread.start()
        return self.status()

    def pause(self, wait_s: float = 0) -> dict:
        """Partial files stay, so the next start continues where this one stopped."""
        self._stop.set()
        with self._lock:
            thread = self._thread
            if self._state == "downloading":
                self._state = "pausing"
        if thread is not None and wait_s:
            thread.join(wait_s)
        return self.status()

    def _report(self, event: dict) -> None:
        with self._lock:
            self._event = {"step": self._event["step"], **event}

    def _work(self) -> None:
        try:
            free = shutil.disk_usage(ROOT).free
            if free < SPACE_GB * 1024**3 and not (ROOT / ".runtime" / "model-setup").is_dir():
                raise OSError(f"Local AI needs {SPACE_GB} GB, and this drive has {free // 1024**3} GB free.")
            self._run(ROOT, self._report, self._stop.is_set)
            state, message = "installed", "Local AI is ready"
        except InterruptedError:
            state, message = "paused", ""
        except urllib.error.URLError:
            state, message = "failed", "The download stopped. Check your connection and resume it."
        except (OSError, ValueError, zipfile.BadZipFile) as error:
            log.warning("Local AI setup failed: %s", error)
            state, message = "failed", str(error)
        with self._lock:
            self._state = state
            self._event = {**self._event, "message": message}
