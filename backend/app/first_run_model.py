"""Optional, resumable installation of the studio's existing local model."""

from __future__ import annotations

import hashlib
import os
import shutil
import sys
import tempfile
import threading
import uuid
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.model_transfer import stage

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


def install(
    root: Path,
    report: Callable[[dict], None],
    cancelled: Callable[[], bool],
    transfer=stage,
) -> None:
    runtime = root / ".runtime"
    staging = runtime / "model-setup"

    def fetch(file: File) -> Path:
        target = staging / file.name
        last_bucket = -1

        def progress(value: tuple[int, int | None]) -> None:
            nonlocal last_bucket
            if cancelled():
                raise InterruptedError("Download paused. Run setup again to resume.")
            done, total = value
            bucket = done // (16 * 1024 * 1024)
            if bucket != last_bucket or done == total:
                report({"message": f"Downloading {file.name}", "done": done, "total": total})
                last_bucket = bucket

        transfer(file.url, target, progress)
        if cancelled():
            raise InterruptedError("Download paused. Run setup again to resume.")
        report({"message": f"Checking {file.name}", "done": 0, "total": None})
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
            report({"message": "Preparing the local runtime", "done": 0, "total": None})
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
    report({"message": "Local AI is ready", "done": 1, "total": 1})


def main() -> int:
    stop = threading.Event()

    def watch_input() -> None:
        os.read(sys.stdin.fileno(), 1)
        stop.set()

    threading.Thread(target=watch_input, daemon=True).start()

    def report(event: dict) -> None:
        if "error" in event:
            print("error\t" + event["error"].replace("\n", " "), flush=True)
        else:
            print(f"progress\t{event['done']}\t{event['total'] or 0}\t{event['message']}", flush=True)

    try:
        install(Path.cwd(), report, stop.is_set)
        return 0
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        report({"error": str(error)})
        return 2 if isinstance(error, InterruptedError) else 1


if __name__ == "__main__":
    sys.exit(main())
