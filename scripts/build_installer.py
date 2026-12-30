"""Build a single Windows EXE from an extracted portable All Floors AI package."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from release import app_version, file_version

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "packaging" / "windows" / "installer"
GAME_SOURCE = ROOT / "packaging" / "windows" / "game"
SETUP = "All-Floors-AI-Setup.exe"
LAUNCHER = "All Floors AI.exe"
WEBVIEW_VERSION = "1.0.4402.50"
WEBVIEW_URL = ("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/"
               f"{WEBVIEW_VERSION}/microsoft.web.webview2.{WEBVIEW_VERSION}.nupkg")


def compiler() -> Path:
    if os.name != "nt":
        raise RuntimeError("The installer must be built on Windows.")
    framework = Path(os.environ["WINDIR"]) / "Microsoft.NET"
    for architecture in ("Framework64", "Framework"):
        candidate = framework / architecture / "v4.0.30319" / "csc.exe"
        if candidate.is_file():
            return candidate
    raise FileNotFoundError("Windows .NET Framework 4 C# compiler was not found.")


def compile_exe(
    csc: Path, source: str, output: Path, version: Path, resources: tuple[str, ...] = (),
    extra_sources: tuple[str, ...] = (), references: tuple[Path, ...] = (),
) -> None:
    subprocess.run([
        str(csc), "/nologo", "/target:winexe", "/optimize+", f"/out:{output}",
        f"/win32icon:{SOURCE / 'tower.ico'}", "/reference:System.Windows.Forms.dll",
        "/reference:System.Drawing.dll", "/reference:System.IO.Compression.dll",
        "/reference:System.Net.Http.dll",
        "/reference:System.IO.Compression.FileSystem.dll", "/reference:Microsoft.CSharp.dll",
        *(f"/reference:{path}" for path in references),
        *resources, str(version), str(SOURCE / source), *(str(SOURCE / name) for name in extra_sources),
    ], check=True)


def version_source(version: str, staging: Path) -> Path:
    """Stamp the app's version on both EXE files, where Windows shows it."""
    source = staging / "Version.cs"
    source.write_text(
        "using System.Reflection;\n"
        f'[assembly: AssemblyVersion("{file_version(version)}")]\n'
        f'[assembly: AssemblyFileVersion("{file_version(version)}")]\n'
        f'[assembly: AssemblyInformationalVersion("{version}")]\n'
        # Without it, .NET runs the programs with the rules of its 2010 version: no TLS 1.2 by default.
        '[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]\n', encoding="utf-8")
    return source


def webview_sdk(staging: Path, supplied: Path | None) -> Path:
    if supplied is not None:
        return supplied
    archive = staging / "webview2.nupkg"
    with urllib.request.urlopen(WEBVIEW_URL, timeout=90) as response, archive.open("wb") as target:
        shutil.copyfileobj(response, target)
    directory = staging / "webview2"
    with zipfile.ZipFile(archive) as source:
        source.extractall(directory)
    return directory


def libraries(sdk: Path) -> tuple[Path, ...]:
    return tuple(sdk / "lib" / "net462" / name for name in (
        "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
    ))


def build_game_app(csc: Path, sdk: Path, target: Path) -> None:
    """The window for games that are exported as a Windows app. The studio copies it into each one."""
    target.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        str(csc), "/nologo", "/target:winexe", "/optimize+", f"/out:{target / 'Game.exe'}",
        f"/win32icon:{SOURCE / 'tower.ico'}", f"/win32manifest:{GAME_SOURCE / 'game.manifest'}",
        "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll",
        # Inside the program too, so that a player sees one file.
        *(option for path in libraries(sdk) for option in (f"/reference:{path}", f"/resource:{path},{path.name}")),
        str(GAME_SOURCE / "GameWindow.cs"),
    ], check=True)
    shutil.copy2(sdk / "runtimes" / "win-x64" / "native" / "WebView2Loader.dll", target)
    shutil.copy2(sdk / "LICENSE.txt", target / "WebView2 LICENSE.txt")
    shutil.copy2(GAME_SOURCE / "WebView2-notice.txt", target / "WebView2 notice.txt")


def build(package: Path, output: Path, sdk: Path | None = None) -> Path:
    csc = compiler()
    for required in ("start.bat", "start.ps1", "python/python.exe", "frontend/dist/index.html"):
        if not (package / required).is_file():
            raise FileNotFoundError(f"Portable package is missing {required}.")
    output.mkdir(parents=True, exist_ok=True)
    target = output / SETUP
    if target.exists():
        raise FileExistsError("The installer already exists. Choose a new output directory.")
    with tempfile.TemporaryDirectory(prefix="all-floors-installer-", dir=output) as temporary:
        staging = Path(temporary)
        sdk = webview_sdk(staging, sdk)
        version = version_source(app_version(package), staging)
        references = libraries(sdk)
        launcher = staging / LAUNCHER
        tower = f"/resource:{SOURCE / 'tower.png'},tower.png"
        compile_exe(csc, "Launcher.cs", launcher, version, (
            tower, f"/win32manifest:{SOURCE / 'studio.manifest'}",
        ), references=references, extra_sources=(
            "StudioWindow.cs", "StudioChrome.cs", "StudioDialog.cs",
            "InstalledStudio.cs", "UninstallWindow.cs", "Updater.cs", "SelfUpdate.cs"))
        payload = staging / "payload" / "All-Floors-AI"
        shutil.copytree(package, payload)
        shutil.copy2(launcher, payload / LAUNCHER)
        build_game_app(csc, sdk, payload / "frontend" / "dist" / "game-windows")
        for reference in references:
            shutil.copy2(reference, payload / reference.name)
        shutil.copy2(sdk / "runtimes" / "win-x64" / "native" / "WebView2Loader.dll", payload)
        notices = payload / "licenses" / "webview2"
        notices.mkdir(parents=True, exist_ok=True)
        shutil.copy2(sdk / "LICENSE.txt", notices / "LICENSE.txt")
        shutil.copy2(SOURCE / "WebView2-notice.txt", notices / "WebView2-notice.txt")
        archive = Path(shutil.make_archive(str(staging / "payload"), "zip", staging / "payload"))
        setup = staging / SETUP
        compile_exe(csc, "Installer.cs", setup, version, (
            f"/resource:{archive},AllFloorsPayload.zip",
            tower,
            f"/win32manifest:{SOURCE / 'setup.manifest'}",
        ), ("InstallEngine.cs", "InstalledStudio.cs", "StudioDialog.cs", "SetupWindow.cs"))
        shutil.move(str(setup), target)
    return target


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, nargs="?", help="Extracted All-Floors-AI portable folder.")
    parser.add_argument("--game-app", action="store_true",
                        help="Only build the window for exported games, into this checkout's studio build.")
    parser.add_argument("--output", type=Path, default=ROOT / ".runtime" / "installer")
    parser.add_argument("--webview2-sdk", type=Path, help="Use an extracted copy of the pinned WebView2 SDK.")
    args = parser.parse_args()
    if args.game_app:
        target = ROOT / "frontend" / "dist" / "game-windows"
        with tempfile.TemporaryDirectory(prefix="all-floors-game-app-") as temporary:
            build_game_app(compiler(), webview_sdk(Path(temporary), args.webview2_sdk), target)
        print(f"Window for exported games: {target}")
        return
    if args.package is None:
        parser.error("Name the extracted portable folder.")
    print(f"Windows installer: {build(args.package.resolve(), args.output.resolve(), args.webview2_sdk)}")


if __name__ == "__main__":
    main()
