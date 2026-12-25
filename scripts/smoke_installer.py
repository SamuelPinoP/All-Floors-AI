"""Install and launch the Windows EXE in a temporary folder."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

from release import app_version
from smoke_portable import free_port, request


def product_version(file: Path) -> str:
    """The version Windows shows in the file's properties."""
    show = "(Get-Item -LiteralPath $env:TEST_FILE).VersionInfo.ProductVersion"
    return subprocess.run(
        ["powershell.exe", "-NoProfile", "-Command", show],
        env=dict(os.environ, TEST_FILE=str(file)), check=True, capture_output=True, text=True).stdout.strip()


def run(installer: Path, screenshot: Path | None = None) -> None:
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
        for file in (installer, launcher):
            stamped, expected = product_version(file), app_version(installed)
            if stamped != expected:
                raise RuntimeError(f"{file.name} says version {stamped}, the app {expected}.")
        notice = (installed / "licenses" / "webview2" / "WebView2-notice.txt").read_text(encoding="utf-8")
        for required in ("Microsoft Defender SmartScreen", "sends user information to Microsoft",
                         "https://privacy.microsoft.com/privacystatement",
                         "https://learn.microsoft.com/en-us/microsoft-edge/privacy-whitepaper#smartscreen"):
            if required not in notice:
                raise RuntimeError(f"The installed WebView2 notice is missing: {required}")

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
        result_file = root / "desktop-check.txt"
        check_command = [str(launcher), "--check-desktop", "--port", str(port), "--result", str(result_file)]
        if screenshot is not None:
            check_command.extend(["--screenshot", str(screenshot.resolve())])
        subprocess.run(check_command,
                       env=env, check=True, timeout=120)
        if not result_file.is_file() or result_file.read_text(encoding="utf-8") != "ok":
            raise RuntimeError("The desktop window did not render the studio.")
        try:
            request(f"{base}/api/health", timeout=2)
        except OSError:
            pass
        else:
            raise RuntimeError("The desktop window left its backend running.")
        print("Installer smoke passed: shortcut, preserved data, desktop rendering and shutdown.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installer", type=Path)
    parser.add_argument("--screenshot", type=Path, help="Save the rendered desktop studio as a PNG.")
    args = parser.parse_args()
    run(args.installer.resolve(), args.screenshot)


if __name__ == "__main__":
    main()
