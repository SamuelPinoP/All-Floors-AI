"""Build a single Windows EXE from an extracted portable All Floors AI package."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "packaging" / "windows" / "installer"
SETUP = "All-Floors-AI-Setup.exe"
LAUNCHER = "All Floors AI.exe"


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
    csc: Path, source: str, output: Path, resources: tuple[str, ...] = (), extra_sources: tuple[str, ...] = ()
) -> None:
    subprocess.run([
        str(csc), "/nologo", "/target:winexe", "/optimize+", f"/out:{output}",
        f"/win32icon:{SOURCE / 'tower.ico'}", "/reference:System.Windows.Forms.dll",
        "/reference:System.Drawing.dll", "/reference:System.IO.Compression.dll",
        "/reference:System.IO.Compression.FileSystem.dll", "/reference:Microsoft.CSharp.dll",
        *resources, str(SOURCE / source), *(str(SOURCE / name) for name in extra_sources),
    ], check=True)


def build(package: Path, output: Path) -> Path:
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
        launcher = staging / LAUNCHER
        compile_exe(csc, "Launcher.cs", launcher)
        payload = staging / "payload" / "All-Floors-AI"
        shutil.copytree(package, payload)
        shutil.copy2(launcher, payload / LAUNCHER)
        archive = Path(shutil.make_archive(str(staging / "payload"), "zip", staging / "payload"))
        setup = staging / SETUP
        compile_exe(csc, "Installer.cs", setup, (
            f"/resource:{archive},AllFloorsPayload.zip",
            f"/resource:{launcher},AllFloorsLauncher.exe",
        ), ("SetupWizard.cs",))
        shutil.move(str(setup), target)
    return target


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="Extracted All-Floors-AI portable folder.")
    parser.add_argument("--output", type=Path, default=ROOT / ".runtime" / "installer")
    args = parser.parse_args()
    print(f"Windows installer: {build(args.package.resolve(), args.output.resolve())}")


if __name__ == "__main__":
    main()
