"""Install and launch the Windows EXE in a temporary folder."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import tempfile
import time
import urllib.error
from pathlib import Path

from smoke_portable import free_port, request


def run(installer: Path) -> None:
    if os.name != "nt":
        raise RuntimeError("The installer smoke test requires Windows.")
    subprocess.run([str(installer), "--check-wizard"], check=True, timeout=30)
    with tempfile.TemporaryDirectory(prefix="All Floors AI installer ") as temporary:
        root = Path(temporary)
        installed = root / "Installed studio"
        desktop = root / "Desktop"
        command = [str(installer), "--install-dir", str(installed), "--desktop-dir", str(desktop), "--no-launch"]
        subprocess.run(command, check=True, timeout=120)
        launcher = installed / "All Floors AI.exe"
        shortcut = desktop / "All Floors AI.lnk"
        if not launcher.is_file() or not shortcut.is_file():
            raise RuntimeError("The installed launcher or desktop shortcut is missing.")

        env = dict(os.environ, TEST_SHORTCUT=str(shortcut), TEST_LAUNCHER=str(launcher))
        check = (
            "[Console]::OutputEncoding = [Text.Encoding]::UTF8; "
            "$shell = New-Object -ComObject WScript.Shell; "
            "$link = $shell.CreateShortcut($env:TEST_SHORTCUT); "
            "@{ target = $link.TargetPath; icon = $link.IconLocation } | ConvertTo-Json -Compress"
        )
        result = subprocess.run(["powershell.exe", "-NoProfile", "-Command", check], env=env,
                                check=True, capture_output=True, encoding="utf-8")
        link = json.loads(result.stdout.lstrip("\ufeff"))
        icon_path, _, icon_index = link["icon"].strip().strip('"').rpartition(",")
        if (Path(link["target"]).resolve() != launcher.resolve()
                or Path(icon_path.strip().strip('"')).resolve() != launcher.resolve()
                or icon_index.strip() != "0"):
            raise RuntimeError(f"Unexpected desktop shortcut target or icon: {link}")
        sentinel = installed / "backend" / "data" / "existing-project-test.txt"
        sentinel.parent.mkdir(parents=True, exist_ok=True)
        sentinel.write_text("preserve", encoding="utf-8")
        launcher.rename(installed / "previous-launcher.exe")
        subprocess.run(command, check=True, timeout=120)
        if sentinel.read_text(encoding="utf-8") != "preserve" or not launcher.is_file():
            raise RuntimeError("Reinstall did not preserve the existing studio.")

        port = free_port()
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, P2W_DATA_DIR=str(root / "test-data"), P2W_AUTO_START_MODEL="0",
                   P2W_MODEL_PATH=str(root / "missing.gguf"), P2W_LLAMA_SERVER=str(root / "missing.exe"))
        process = subprocess.Popen([str(launcher), "--no-browser", "--port", str(port)], env=env)
        try:
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(f"Launcher exited with {process.returncode}.")
                try:
                    if json.loads(request(f"{base}/api/health", timeout=2))["status"] == "ok":
                        break
                except (OSError, urllib.error.URLError):
                    pass
                time.sleep(0.5)
            else:
                raise TimeoutError("The installed studio did not start.")
            if b"<html" not in request(base).lower():
                raise RuntimeError("The installed studio did not serve its page.")
            print("Installer smoke passed: desktop shortcut, existing data preserved, launcher and studio.")
        finally:
            if process.poll() is None:
                subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], capture_output=True, check=False)
            process.wait(timeout=20)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installer", type=Path)
    run(parser.parse_args().installer.resolve())


if __name__ == "__main__":
    main()
