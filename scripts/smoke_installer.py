"""Install, open, update and break the Windows setup file the way people do.

    python scripts/smoke_installer.py .runtime/installer/All-Floors-AI-Setup.exe

The first scenarios work in a temporary folder. `--one-click` also opens setup
with no options, as a double-click does. That installs in this Windows user's
own profile and changes its desktop, so only a throwaway PC such as a CI runner
should use it, and it refuses to start when the studio is already installed.
"""

from __future__ import annotations

import argparse
import functools
import hashlib
import http.server
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path

from ci_step import escape
from release import app_version
from smoke_portable import free_port, request

LAUNCHER = "All Floors AI.exe"
SHORTCUT = "All Floors AI.lnk"
SENTINEL = "backend/data/existing-project-test.txt"
OLDER = "v0.5.0-preview.6"
RELEASES = "https://github.com/SamuelPinoP/All-Floors-AI/releases"
OLDER_URL = f"{RELEASES}/download/{OLDER}/All-Floors-AI-Setup.exe"
PICTURES = ("setup-installing", "setup-running", "setup-folder", "setup-no-icon", "setup-problem",
            "update-downloading", "uninstall", "uninstall-worlds")
APP_KEY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AllFloorsAI"

PRESS_BUTTON = """
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$type = [Windows.Automation.AutomationElement]
$condition = [Windows.Automation.PropertyCondition]
$window = $type::RootElement.FindFirst('Children',
    $condition::new($type::NameProperty, $env:TEST_WINDOW))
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


PROVED: list[str] = []


def proved(line: str) -> None:
    PROVED.append(line)
    print(line, flush=True)


def need(condition: object, problem: str) -> None:
    if not condition:
        raise RuntimeError(problem)


def powershell(script: str, *, again: bool = True, **values: object) -> str:
    """Run a script that reads its values from the environment, so no path is ever quoted.

    A rented machine is sometimes so busy that PowerShell doesn't start in a minute. A script that only looks is then
    asked `again`, with more patience. One that does something isn't, because it may have done it already."""
    env = dict(os.environ, **{name: str(value) for name, value in values.items()})
    script = "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " + script
    patiences = (60, 180, 300) if again else (180,)
    for patience in patiences:
        try:
            result = subprocess.run(["powershell.exe", "-NoProfile", "-Command", script],
                                    env=env, capture_output=True, encoding="utf-8", check=False, timeout=patience)
            break
        except subprocess.TimeoutExpired:
            if patience == patiences[-1]:
                raise
            print(f"PowerShell didn't answer within {patience} s. Asking again.", flush=True)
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


def press(window: str, button: str) -> None:
    wait_for(f"The button {button!r}", lambda: powershell(PRESS_BUTTON, again=False, TEST_WINDOW=window, TEST_BUTTON=button), 60)


def installed_app() -> dict | None:
    """What Settings > Apps > Installed apps lists for the studio."""
    listed = powershell("if (Test-Path $env:TEST_KEY) { Get-ItemProperty $env:TEST_KEY | Select-Object DisplayName, "
                        "DisplayVersion, DisplayIcon, EstimatedSize, InstallLocation, UninstallString, "
                        "QuietUninstallString | ConvertTo-Json -Compress }", TEST_KEY=APP_KEY)
    return json.loads(listed) if listed else None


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


def check_folders(installer: Path, root: Path, screenshot: Path | None, pictures: Path) -> None:
    """Install, repair and fail in folders of our own, then open the studio."""
    folder, desktop, start_menu = root / "Installed studio", root / "Desktop", root / "Start Menu"
    options = ("--install-dir", folder, "--desktop-dir", desktop, "--start-menu-dir", start_menu,
               "--no-launch", "--no-register")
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

    for options in (("--pictures", pictures), ("--uninstall", "--pictures", pictures)):
        subprocess.run([str(folder / LAUNCHER), *map(str, options)], check=True, timeout=60)
    check_updates(installer, folder, root)
    check_desktop(folder, root, screenshot)
    check_game(folder, root, pictures)

    # Uninstalling takes the studio and leaves the worlds and anything that isn't the studio's.
    (folder / "my notes.txt").write_text("mine", encoding="utf-8")
    subprocess.run([str(folder / LAUNCHER), "--uninstall", "--quiet"], check=True, timeout=60)
    wait_for("Uninstalling", lambda: not (folder / LAUNCHER).exists() and not (folder / ".runtime").exists(), 60)
    left = sorted(path.name for path in folder.iterdir())
    need(left == ["backend", "my notes.txt"], f"Uninstalling left {left}.")
    need([path.name for path in (folder / "backend").iterdir()] == ["data"] and sentinel.is_file(),
         "Uninstalling did not keep the worlds.")


def check_updates(installer: Path, folder: Path, root: Path) -> None:
    """What the studio does for an update, from a server on this PC: which version is out, and its download."""
    release = root / "release"
    release.mkdir()
    shutil.copy2(installer, release / installer.name)
    checksum = release / f"{installer.name}.sha256"

    class Release(http.server.SimpleHTTPRequestHandler):
        """Like GitHub, the address of the newest release leads to the one with its version."""

        def do_GET(self) -> None:
            if self.path != "/latest":
                return super().do_GET()
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/releases/tag/v9.8.7")
            self.end_headers()

    handler = functools.partial(Release, directory=str(release))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()

        def offered(address: str) -> str:
            result = root / "update-check.txt"
            subprocess.run([str(folder / LAUNCHER), "--check-update", address, "--result", str(result)],
                           check=False, timeout=120)
            return result.read_text(encoding="utf-8-sig")

        local = f"http://127.0.0.1:{server.server_port}/"
        need(offered(local + "latest") == "9.8.7", "The newest version was not read from where its address leads.")
        checksum.write_text(f"{'0' * 64}  {installer.name}\n", encoding="utf-8", newline="\n")
        need("damaged" in offered(local), "A download with the wrong checksum was accepted.")
        need(not (folder / ".runtime" / "updates" / installer.name).exists(), "The damaged download was kept.")
        digest = hashlib.sha256(installer.read_bytes()).hexdigest()
        checksum.write_text(f"{digest}  {installer.name}\n", encoding="utf-8", newline="\n")
        answer = offered(local)
        need("You already have the newest version" in answer, f"The same version was offered as an update: {answer}")
        need("only reads from this PC" in offered("https://example.com/"), "The update check left this PC.")
        server.shutdown()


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


MAKE_GAME = """
import sys
from pathlib import Path
from app.engines.game_export import GameOptions, export_game
from app.sample import build_sample
sample = build_sample()
options = GameOptions(title='Lost: "Valley"?', about="Find your way.", windows=True)
content = export_game(sample | {"id": "p_smoke"}, options, Path(sys.argv[2]), None)
Path(sys.argv[1]).write_bytes(content)
"""


def check_game(folder: Path, root: Path, pictures: Path) -> None:
    """The installed studio makes a Windows game, and the game opens by itself, far from the studio."""
    archive, friend = root / "game.zip", root / "A friend's folder"
    subprocess.run([str(folder / "python" / "python.exe"), "-c", MAKE_GAME, str(archive),
                    str(folder / "frontend" / "dist" / "game")], check=True, timeout=120)
    with zipfile.ZipFile(archive) as game:
        game.extractall(friend)
    program, result = friend / "Lost Valley.exe", root / "game-check.txt"
    need(program.is_file(), f"The game has no program: {[path.name for path in friend.iterdir()]}")
    subprocess.run([str(program), "--check", str(result), "--picture", str((pictures / "game-app.png").resolve())],
                   check=False, timeout=180)
    outcome = result.read_text(encoding="utf-8") if result.is_file() else "no result"
    need(outcome == "ok", f"The game did not start: {outcome}")
    proved(f"Game: made by the installed studio ({archive.stat().st_size / 1e6:.1f} MB) and opened as an app of its own.")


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


def studio_log(folder: Path) -> str:
    log = folder / ".runtime" / "logs" / "studio-desktop.log"
    return log.read_text(encoding="utf-8", errors="replace") if log.is_file() else ""


def starts(folder: Path) -> list[str]:
    """Milliseconds from opening to a usable studio, for every start in the studio's log."""
    return re.findall(r"^Studio ready after (\d+) ms", studio_log(folder), re.M)


def double_click(installer: Path, folder: Path, button: str | None = None, options: tuple[str, ...] = ()) -> str:
    """Open setup's window, wait until the studio shows its world and say how long both took."""
    earlier = starts(folder)
    started = time.monotonic()
    before = studio_window(folder)
    process = subprocess.Popen([str(installer), *options])
    try:
        if button:
            press("All Floors AI Setup", button)
        wait_for("Opening the studio after setup", lambda: studio_window(folder) not in (0, before), 120)
        elapsed = time.monotonic() - started
        wait_for("Showing the first world without a question", lambda: len(starts(folder)) > len(earlier), 90)
        need(process.wait(timeout=30) == 0, "Setup did not end well.")
        steps = re.findall(r"^(Service|Window|Page) ready after (\d+) ms", studio_log(folder), re.M)[-3:]
        spent = ", ".join(f"{name.lower()} {int(ms) / 1000:.1f}" for name, ms in steps)
        return f"{elapsed:.1f} s, ready to use {int(starts(folder)[-1]) / 1000:.1f} s later ({spent})"
    finally:
        if process.poll() is None:
            process.kill()


def check_self_update(folder: Path) -> None:
    """The installed studio, opened as a person does, finds the newest version on GitHub and becomes it."""
    with urllib.request.urlopen(f"{RELEASES}/latest", timeout=30) as page:
        newest = page.url.rpartition("/v")[2]
    before = app_version(folder)
    if [int(part) for part in newest.split(".")] <= [int(part) for part in before.split("-")[0].split(".")]:
        proved(f"Updating by itself: not tried, because {before} is newer than anything published.")
        return
    started = time.monotonic()
    env = {name: value for name, value in os.environ.items() if name != "P2W_UPDATES"}
    subprocess.Popen([str(folder / LAUNCHER)], env=env)

    def became_it() -> bool:
        try:
            return app_version(folder) == newest and product_version(folder / LAUNCHER) == newest and studio_window(folder) != 0
        except (OSError, ValueError, SyntaxError, subprocess.CalledProcessError):
            return False  # Setup is putting the files in their place.

    wait_for("The update by itself", became_it, 300)
    took = time.monotonic() - started
    app = installed_app()
    need(app and app["DisplayVersion"] == newest, f"After the update Installed apps shows {app}.")
    proved(f"Updating by itself: opened as {before}, it became {newest} and was open again after {took:.0f} s, without a press.")
    end_studio(folder)
    wait_for("Closing the studio", lambda: not studio_processes(folder), 30)


def check_one_click(installer: Path, root: Path) -> None:
    """What a person does: open the file, once on a clean PC and once over an older version."""
    folder = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "All Floors AI"
    desktop, start_menu = (Path(path) for path in powershell(
        "[Environment]::GetFolderPath('DesktopDirectory'); [Environment]::GetFolderPath('Programs')").splitlines())
    need(not folder.exists() and not (desktop / SHORTCUT).exists(), "The studio is already installed for this user.")
    try:
        took = double_click(installer, folder)
        check_installed(installer, folder, desktop, start_menu)
        app = installed_app()
        need(app and app["DisplayName"] == "All Floors AI" and app["DisplayVersion"] == app_version(folder)
             and app["EstimatedSize"] > 1024 and Path(app["InstallLocation"]) == folder
             and app["UninstallString"] == f'"{folder / LAUNCHER}" --uninstall', f"Installed apps shows {app}.")
        proved(f"One click on a clean profile: the studio opened after {took}, with both icons. "
              f"Installed apps lists version {app['DisplayVersion']}, {app['EstimatedSize'] / 1024:.0f} MB.")

        took = double_click(installer, folder, "Close and update")
        check_installed(installer, folder, desktop, start_menu)
        proved(f"With the studio open: closed, updated and opened again after {took}.")

        took = double_click(installer, folder, options=("--update", "--install-dir", str(folder)))
        proved(f"From the studio's Update button: updated without a question after {took}.")
        end_studio(folder)
        wait_for("Closing the studio", lambda: not studio_processes(folder), 30)
        check_self_update(folder)
        shutil.rmtree(folder)

        older = root / "older-setup.exe"
        with urllib.request.urlopen(OLDER_URL, timeout=120) as source, older.open("wb") as copy:
            shutil.copyfileobj(source, copy)
        elsewhere = root / "Another copy"
        setup(older, "--install-dir", elsewhere, "--desktop-dir", root / "Old desktop", "--no-launch")
        setup(older, "--install-dir", folder, "--desktop-dir", root / "Other desktop", "--no-launch")
        shutil.copy2(root / "Old desktop" / SHORTCUT, desktop / SHORTCUT)
        need("Saved before the update" in saved_worlds(folder, add="Saved before the update"), "No world was saved.")
        took = double_click(installer, folder)
        check_installed(installer, folder, desktop, start_menu)
        end_studio(folder)
        wait_for("Closing the studio", lambda: not studio_processes(folder), 30)
        need("Saved before the update" in saved_worlds(folder), "The world saved in the older version is gone.")

        # Settings > Apps > Uninstall, keeping the worlds, then a new installation that finds them.
        subprocess.run(installed_app()["UninstallString"], check=True, timeout=60)
        press("Uninstall All Floors AI", "Remove, keep my worlds")
        press("Uninstall All Floors AI", "Close")
        need(installed_app() is None and not (desktop / SHORTCUT).exists() and not (start_menu / SHORTCUT).exists(),
             "Uninstalling left an icon or the entry in Installed apps.")
        need([path.name for path in folder.iterdir()] == ["backend"], "Uninstalling left more than the worlds.")
        double_click(installer, folder)
        end_studio(folder)
        wait_for("Closing the studio", lambda: not studio_processes(folder), 30)
        need("Saved before the update" in saved_worlds(folder), "A new installation did not find the kept worlds.")
        proved(f"Over {OLDER}: the studio opened after {took}, with its world and the icon it replaced. "
              "Uninstalling kept the world, and installing again found it.")
    finally:
        end_studio(folder)


def run(installer: Path, screenshot: Path | None = None, pictures: Path | None = None, one_click: bool = False) -> None:
    # What is tested is this setup file, not the version that is out.
    os.environ["P2W_UPDATES"] = "off"
    need(os.name == "nt", "The installer smoke test requires Windows.")
    with tempfile.TemporaryDirectory(prefix="All Floors AI installer ", ignore_cleanup_errors=True) as temporary:
        root = Path(temporary)
        pictures = pictures or root / "pictures"
        setup(installer, "--pictures", pictures)
        check_folders(installer, root, screenshot, pictures)
        for name in PICTURES:
            need((pictures / f"{name}.png").is_file(), f"The window did not draw its {name} state.")
        proved("Folders: installed, repaired, survived a failed update, drew the studio and stopped its service.")
        if one_click:
            check_one_click(installer, root)
        if os.environ.get("GITHUB_ACTIONS"):
            # On the check itself, so the times can be read without opening the log.
            print("::notice title=Installed on Windows::" + escape("\n".join(PROVED)))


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
