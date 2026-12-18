"""Launch the Windows ZIP from a path with spaces and generate a scene."""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

from build_portable import PACKAGE


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(url: str, body: dict | None = None, timeout: float = 10) -> bytes:
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=timeout) as response:
        return response.read()


def run(archive: Path) -> None:
    if os.name != "nt":
        raise RuntimeError("The portable smoke test requires Windows.")
    with tempfile.TemporaryDirectory(prefix="All Floors AI smoke ") as temporary:
        directory = Path(temporary)
        with zipfile.ZipFile(archive) as source:
            source.extractall(directory)
        package = directory / PACKAGE
        for file in ("python/python.exe", "frontend/dist/index.html", "backend/app/main.py",
                     "start.bat", "start.ps1", "Create Start Menu Shortcut.ps1",
                     "Install All Floors AI.bat", "Install All Floors AI.ps1"):
            if not (package / file).is_file():
                raise FileNotFoundError(f"Missing package file: {file}")
        installed = directory / "Installed studio"
        installer = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                     str(package / "Install All Floors AI.ps1"), "-InstallDirectory", str(installed),
                     "-NoLaunch", "-NoShortcut"]
        subprocess.run(installer, check=True, capture_output=True, text=True)
        if subprocess.run(installer, capture_output=True, text=True).returncode == 0:
            raise RuntimeError("The installer unexpectedly overwrote an existing folder.")
        programs = directory / "Programs"
        programs.mkdir()
        shortcut = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                    str(installed / "Create Start Menu Shortcut.ps1"), "-ProgramsDirectory", str(programs)]
        subprocess.run(shortcut, check=True, capture_output=True, text=True)
        subprocess.run(shortcut, check=True, capture_output=True, text=True)
        if not (programs / "All Floors AI.lnk").is_file():
            raise RuntimeError("The installed shortcut was not created.")
        package = installed
        port = free_port()
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, P2W_DATA_DIR=str(directory / "data"), P2W_AUTO_START_MODEL="0",
                   P2W_MODEL_PATH=str(directory / "missing.gguf"),
                   P2W_LLAMA_SERVER=str(directory / "missing.exe"),
                   P2W_FRONTEND_DIST=str(package / "frontend" / "dist"))
        log = directory / "launcher.log"
        with log.open("w", encoding="utf-8") as stream:
            process = subprocess.Popen([
                "cmd.exe", "/c", "start.bat", "-NoBrowser", "-Port", str(port),
            ], cwd=package, env=env, stdout=stream, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 60
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        raise RuntimeError(f"Launcher exited with {process.returncode}.")
                    try:
                        health = json.loads(request(f"{base}/api/health", timeout=2))
                        if health["status"] == "ok":
                            break
                    except (OSError, urllib.error.URLError):
                        pass
                    time.sleep(0.5)
                else:
                    raise TimeoutError("The portable app did not start within 60 seconds.")
                if b"<html" not in request(base).lower():
                    raise RuntimeError("The packaged studio did not return HTML.")
                project = json.loads(request(f"{base}/api/projects", {"name": "Portable smoke"}))
                result = json.loads(request(f"{base}/api/projects/{project['id']}/blueprint", {
                    "prompt": "A forest valley with 6 cabins and a river.",
                }, timeout=120))
                if not result["preview"]["objects"] or result["engine"]["ai"]:
                    raise RuntimeError("Expected a scene from the deterministic planner.")
                print(f"Installed smoke passed: {len(result['preview']['objects'])} objects, NOT AI.")
            except Exception:
                stream.flush()
                print(log.read_text(encoding="utf-8", errors="replace")[-4000:])
                raise
            finally:
                if process.poll() is None:
                    subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                   capture_output=True, check=False)
                process.wait(timeout=20)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    run(parser.parse_args().archive.resolve())


if __name__ == "__main__":
    main()
