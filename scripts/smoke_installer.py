"""Install, open, update and break the Windows setup file the way people do.

    python scripts/smoke_installer.py .runtime/installer/All-Floors-AI-Setup.exe

The first scenarios work in a temporary folder. `--one-click` also opens setup
with no options, as a double-click does. That installs in this Windows user's
own profile and changes its desktop, so only a throwaway PC such as a CI runner
should use it, and it refuses to start when the studio is already installed.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
from collections.abc import Callable
from pathlib import Path

from release import app_version
from smoke_portable import free_port, request

LAUNCHER = "All Floors AI.exe"
SHORTCUT = "All Floors AI.lnk"
SENTINEL = "backend/data/existing-project-test.txt"
OLDER = "v0.5.0-preview.6"
OLDER_URL = f"https://github.com/SamuelPinoP/All-Floors-AI/releases/download/{OLDER}/All-Floors-AI-Setup.exe"
SETUP_PICTURES = ("installing", "running", "folder", "no-icon", "problem")

PRESS_BUTTON = """
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$type = [Windows.Automation.AutomationElement]
$condition = [Windows.Automation.PropertyCondition]
$window = $type::RootElement.FindFirst('Children',
    $condition::new($type::ProcessIdProperty, [int]$env:TEST_PROCESS))
if ($window) {
    $button = $window.FindFirst('Descendants', $condition::new($type::NameProperty, $env:TEST_BUTTON))
}
if ($button) {
    $post = '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, int m, IntPtr a, IntPtr b);'
    $user32 = Add-Type -MemberDefinition $post -Name User32 -Namespace Smoke -PassThru
    $clicked = 0x00F5
    [void]$user32::PostMessage([IntPtr]$button.Current.NativeWindowHandle, $clicked, [IntPtr]::Zero, [IntPtr]::Zero)
    'pressed'
}
"""


def need(condition: object, problem: str) -> None:
    if not condition:
        raise RuntimeError(problem)


def powershell(script: str, **values: object) -> str:
    """Run a script that reads its values from the environment, so no path is ever quoted."""
    env = dict(os.environ, **{name: str(value) for name, value in values.items()})
    script = "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " + script
    result = subprocess.run(["powershell.exe", "-NoProfile", "-Command", script],
                            env=env, capture_output=True, encoding="utf-8", check=False, timeout=60)
    need(result.returncode == 0, f"PowerShell failed: {result.stderr.strip()}")
    return result.stdout.lstrip("\ufeff").strip()


def product_version(file: Path) -> str:
    """The version Windows shows in the file's properties."""
    return powershell("(Get-Item -LiteralPath $env:TEST_FILE).VersionInfo.ProductVersion", TEST_FILE=file)


def check_shortcut(shortcut: Path, launcher: Path) -> None:
    need(shortcut.is_file(), f"The shortcut is missing: {shortcut}")
    link = json.loads(powershell(
        "$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:TEST_FILE); "
        "@{ target = $link.TargetPath; icon = $link.IconLocation } | ConvertTo-Json -Compress", TEST_FILE=shortcut))
    icon, _, index = link["icon"].rpartition(",")
    need(Path(link["target"]).resolve() == launcher.resolve() and Path(icon).resolve() == launcher.resolve()
         and index.strip() == "0", f"Unexpected shortcut target or icon: {link}")


def setup(installer: Path, *options: object, expect: int = 0) -> None:
    result = subprocess.run([str(installer), *map(str, options)], timeout=180, check=False)
    need(result.returncode == expect, f"Setup returned {result.returncode} instead of {expect} for {options}.")


def studio_processes(folder: Path) -> list[int]:
    found = powershell(
        "$prefix = $env:TEST_FILE + '\\'; Get-Process | Where-Object { $_.Path -and "
        "$_.Path.StartsWith($prefix, 'OrdinalIgnoreCase') } | ForEach-Object { $_.Id }", TEST_FILE=folder.resolve())
    return [int(line) for line in found.split()]


def studio_window(folder: Path) -> int:
    """The process id of the studio once it shows a window, or 0."""
    return int(powershell(
        "$p = Get-Process -Name 'All Floors AI' -ErrorAction SilentlyContinue | Where-Object { "
        "$_.Path -eq $env:TEST_FILE -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1; "
        "if ($p) { $p.Id } else { 0 }", TEST_FILE=(folder / LAUNCHER).resolve()))


def end_studio(folder: Path) -> None:
    for process in studio_processes(folder):
        subprocess.run(["taskkill", "/PID", str(process), "/T", "/F"], capture_output=True, check=False)


def wait_for(what: str, check: Callable[[], object], seconds: float) -> object:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.25)
    raise TimeoutError(f"{what} did not happen within {seconds:.0f} seconds.")


def check_installed(installer: Path, folder: Path, desktop: Path, start_menu: Path) -> None:
    launcher = folder / LAUNCHER
    need(launcher.is_file(), "The installed studio is missing.")
    check_shortcut(desktop / SHORTCUT, launcher)
    check_shortcut(start_menu / SHORTCUT, launcher)
    expected = app_version(folder)
    for file in (installer, launcher):
        need(product_version(file) == expected, f"{file.name} says {product_version(file)}, the app {expected}.")
    left = [path.name for path in folder.parent.glob(".all-floors-install-*")]
    need(not left, f"Setup left temporary folders behind: {left}")


def check_folders(installer: Path, root: Path, screenshot: Path | None) -> None:
    """Install, repair and fail in folders of our own, then open the studio."""
    folder, desktop, start_menu = root / "Installed studio", root / "Desktop", root / "Start Menu"
    options = ("--install-dir", folder, "--desktop-dir", desktop, "--start-menu-dir", start_menu, "--no-launch")
    setup(installer, *options)
    check_installed(installer, folder, desktop, start_menu)
    notice = (folder / "licenses" / "webview2" / "WebView2-notice.txt").read_text(encoding="utf-8")
    for required in ("Microsoft Defender SmartScreen", "sends user information to Microsoft",
                     "https://privacy.microsoft.com/privacystatement",
                     "https://learn.microsoft.com/en-us/microsoft-edge/privacy-whitepaper#smartscreen"):
        need(required in notice, f"The installed WebView2 notice is missing: {required}")

    # A second installation repairs what is broken, drops what the new version no
    # longer has and keeps the worlds.
    sentinel = folder / SENTINEL
    sentinel.parent.mkdir(parents=True, exist_ok=True)
    sentinel.write_text("preserve", encoding="utf-8")
    (folder / LAUNCHER).unlink()
    stale = folder / "frontend" / "dist" / "assets" / "from-an-older-version.js"
    stale.write_text("old", encoding="utf-8")
    setup(installer, *options)
    check_installed(installer, folder, desktop, start_menu)
    need(not stale.exists(), "A file from the older version is still there.")

    # A file in use stops the update, and the studio that was there still works.
    marker = folder / "python" / "from-the-installed-version.txt"
    marker.write_text("installed", encoding="utf-8")
    with (folder / "frontend" / "dist" / "index.html").open("rb"):
        setup(installer, *options, expect=1)
    need(marker.is_file() and (folder / "backend" / "app" / "main.py").is_file(), "A failed update changed the studio.")
    need(sentinel.read_text(encoding="utf-8") == "preserve", "The worlds did not survive.")

    # Setup never empties a folder that belongs to something else.
    documents = root / "Documents"
    documents.mkdir()
    (documents / "letter.txt").write_text("mine", encoding="utf-8")
    setup(installer, "--install-dir", documents, *options[2:])
    need((documents / "letter.txt").is_file() and (documents / "All Floors AI" / LAUNCHER).is_file(),
         "Setup did not make its own folder inside a used one.")

    check_desktop(folder, root, screenshot)


def check_desktop(folder: Path, root: Path, screenshot: Path | None) -> None:
    """The studio window draws the studio and stops its service when it closes."""
    port = free_port()
    env = dict(os.environ, P2W_DATA_DIR=str(root / "test-data"), P2W_AUTO_START_MODEL="0",
               P2W_MODEL_PATH=str(root / "missing.gguf"), P2W_LLAMA_SERVER=str(root / "missing.exe"))
    result = root / "desktop-check.txt"
    command = [str(folder / LAUNCHER), "--check-desktop", "--port", str(port), "--result", str(result)]
    if screenshot is not None:
        command.extend(["--screenshot", str(screenshot.resolve())])
    subprocess.run(command, env=env, check=False, timeout=120)
    outcome = result.read_text(encoding="utf-8") if result.is_file() else "no result"
    need(outcome == "ok", f"The desktop window did not render the studio: {outcome}")
    try:
        request(f"http://127.0.0.1:{port}/api/health", timeout=2)
    except OSError:
        return
    raise RuntimeError("The desktop window left its service running.")


def saved_worlds(folder: Path, add: str | None = None) -> list[str]:
    """Start the installed service, optionally save a world, and list the worlds."""
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    env = {name: value for name, value in os.environ.items() if not name.startswith("P2W_")}
    process = subprocess.Popen(
        [str(folder / "python" / "python.exe"), "-m", "uvicorn", "app.main:app", "--app-dir", str(folder / "backend"),
         "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        env=dict(env, P2W_AUTO_START_MODEL="0"), cwd=folder)
    try:
        def ready() -> bool:
            need(process.poll() is None, "The installed service stopped.")
            try:
                return bool(request(f"{base}/api/health", timeout=2))
            except OSError:
                return False
        wait_for("Starting the installed service", ready, 60)
        if add:
            request(f"{base}/api/projects", {"name": add})
        return [project["name"] for project in json.loads(request(f"{base}/api/projects"))["projects"]]
    finally:
        process.kill()
        process.wait(timeout=20)


def double_click(installer: Path, folder: Path, press: str | None = None) -> float:
    """Open setup with no options and return the seconds until the studio shows its window."""
    started = time.monotonic()
    before = studio_window(folder)
    process = subprocess.Popen([str(installer)])
    try:
        if press:
            wait_for(f"The button {press!r}", lambda: powershell(
                PRESS_BUTTON, TEST_PROCESS=process.pid, TEST_BUTTON=press), 30)
        wait_for("Opening the studio after setup", lambda: studio_window(folder) not in (0, before), 120)
        elapsed = time.monotonic() - started
        need(process.wait(timeout=30) == 0, "Setup did not end well.")
        return elapsed
    finally:
        if process.poll() is None:
            process.kill()


def check_one_click(installer: Path, root: Path) -> None:
    """What a person does: open the file, once on a clean PC and once over an older version."""
    folder = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "All Floors AI"
    desktop, start_menu = (Path(path) for path in powershell(
        "[Environment]::GetFolderPath('DesktopDirectory'); [Environment]::GetFolderPath('Programs')").splitlines())
    need(not folder.exists() and not (desktop / SHORTCUT).exists(), "The studio is already installed for this user.")
    try:
        seconds = double_click(installer, folder)
        check_installed(installer, folder, desktop, start_menu)
        print(f"One click on a clean profile: the studio opened after {seconds:.1f} s, with both icons.")

        seconds = double_click(installer, folder, press="Close and update")
        check_installed(installer, folder, desktop, start_menu)
        print(f"With the studio open: closed, updated and opened again after {seconds:.1f} s.")
        end_studio(folder)
        wait_for("Closing the studio", lambda: not studio_processes(folder), 30)
        shutil.rmtree(folder)

        older = root / "older-setup.exe"
        with urllib.request.urlopen(OLDER_URL, timeout=120) as source, older.open("wb") as copy:
            shutil.copyfileobj(source, copy)
        elsewhere = root / "Another copy"
        setup(older, "--install-dir", elsewhere, "--desktop-dir", root / "Old desktop", "--no-launch")
        setup(older, "--install-dir", folder, "--desktop-dir", root / "Other desktop", "--no-launch")
        shutil.copy2(root / "Old desktop" / SHORTCUT, desktop / SHORTCUT)
        need("Saved before the update" in saved_worlds(folder, add="Saved before the update"), "No world was saved.")
        seconds = double_click(installer, folder)
        check_installed(installer, folder, desktop, start_menu)
        end_studio(folder)
        wait_for("Closing the studio", lambda: not studio_processes(folder), 30)
        need("Saved before the update" in saved_worlds(folder), "The world saved in the older version is gone.")
        print(f"Over {OLDER}: the studio opened after {seconds:.1f} s, with its world and the icon it replaced.")
    finally:
        end_studio(folder)


def run(installer: Path, screenshot: Path | None = None, pictures: Path | None = None, one_click: bool = False) -> None:
    need(os.name == "nt", "The installer smoke test requires Windows.")
    with tempfile.TemporaryDirectory(prefix="All Floors AI installer ", ignore_cleanup_errors=True) as temporary:
        root = Path(temporary)
        pictures = pictures or root / "pictures"
        setup(installer, "--pictures", pictures)
        for name in SETUP_PICTURES:
            need((pictures / f"setup-{name}.png").is_file(), f"Setup did not draw its {name} state.")
        check_folders(installer, root, screenshot)
        print("Folders: installed, repaired, survived a failed update, drew the studio and stopped its service.")
        if one_click:
            check_one_click(installer, root)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("installer", type=Path)
    parser.add_argument("--screenshot", type=Path, help="Save the rendered desktop studio as a PNG.")
    parser.add_argument("--pictures", type=Path, help="Save a picture of each state of the setup window.")
    parser.add_argument("--one-click", action="store_true", help="Also install in this Windows user's own profile.")
    args = parser.parse_args()
    run(args.installer.resolve(), args.screenshot, args.pictures and args.pictures.resolve(), args.one_click)


if __name__ == "__main__":
    main()
