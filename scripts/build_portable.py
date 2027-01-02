"""Build the portable Windows x64 package using Python 3.14 and Node.js."""

from __future__ import annotations

import argparse
import platform
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON_VERSION = "3.14.11"
PYTHON_ARCHIVE = f"python-{PYTHON_VERSION}-embed-amd64.zip"
PYTHON_URL = f"https://www.python.org/ftp/python/{PYTHON_VERSION}/{PYTHON_ARCHIVE}"
PACKAGE = "All-Floors-AI"
ARCHIVE = "All-Floors-AI-windows-x64.zip"
# The packages in the studio's own files: everything in frontend/package-lock.json that isn't only for building.
FRONTEND_LICENSES = ("react", "react-dom", "three", "scheduler", "@dimforge/rapier3d-deterministic-compat")


def unpack_python(archive: Path, destination: Path) -> None:
    destination.mkdir(parents=True)
    with zipfile.ZipFile(archive) as source:
        source.extractall(destination)
    paths = list(destination.glob("python*._pth"))
    if len(paths) != 1 or not (destination / "python.exe").is_file():
        raise ValueError("The archive does not contain the expected embedded Python layout.")
    with paths[0].open("a", encoding="utf-8") as path_file:
        path_file.write("\nLib\\site-packages\n..\\backend\n")


def copy_application(root: Path, destination: Path) -> None:
    shutil.copytree(
        root / "backend" / "app", destination / "backend" / "app",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
    )
    shutil.copytree(root / "frontend" / "dist", destination / "frontend" / "dist")
    for name in ("start.ps1", "start.bat", "LICENSE"):
        shutil.copy2(root / name, destination / name)
    for source in (root / "packaging" / "windows").iterdir():
        if source.is_file():
            shutil.copy2(source, destination / source.name)
    for name in FRONTEND_LICENSES:
        source = root / "frontend" / "node_modules" / name
        notices = [file for file in source.iterdir() if file.is_file() and file.name.lower().startswith("license")]
        if not notices:
            raise ValueError(f"Missing frontend license notice for {name}.")
        target = destination / "licenses" / "frontend" / name
        target.mkdir(parents=True)
        for notice in notices:
            shutil.copy2(notice, target / notice.name)


def prepare_first_start(package: Path) -> None:
    """Do the slow work of a first start here: build the sample world and compile the Python files."""
    python = package / "python" / "python.exe"
    subprocess.run([str(python), "-c", "from app.sample import write_prebuilt; write_prebuilt()"], check=True)
    # Setup writes every file anew, so the compiled files must not depend on file dates.
    folders = (package / "python" / "Lib" / "site-packages", package / "backend" / "app")
    subprocess.run([str(python), "-m", "compileall", "-q", "--invalidation-mode", "unchecked-hash",
                    *map(str, folders)], check=True)


def build(output: Path, python_archive: Path | None, skip_studio_build: bool) -> None:
    if sys.platform != "win32" or sys.version_info[:2] != (3, 14) or struct.calcsize("P") != 8:
        raise RuntimeError("Build on Windows x64 with 64-bit Python 3.14.")
    if platform.machine().upper() not in ("AMD64", "X86_64"):
        raise RuntimeError("Build on Windows x64.")
    output.mkdir(parents=True, exist_ok=True)
    folder, archive = output / PACKAGE, output / ARCHIVE
    if folder.exists() or archive.exists():
        raise FileExistsError("The output already exists. Choose a new --output directory.")
    if not skip_studio_build:
        subprocess.run(["npm.cmd", "--prefix", str(ROOT / "frontend"), "ci"], check=True)
        subprocess.run(["npm.cmd", "--prefix", str(ROOT / "frontend"), "run", "build"], check=True)
    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        raise FileNotFoundError("Build the studio before packaging.")
    with tempfile.TemporaryDirectory(prefix="p2w-package-", dir=output) as temporary:
        staging = Path(temporary)
        source = python_archive
        if source is None:
            source = staging / PYTHON_ARCHIVE
            with urllib.request.urlopen(PYTHON_URL, timeout=60) as response, source.open("wb") as target:
                shutil.copyfileobj(response, target)
        package = staging / PACKAGE
        unpack_python(source, package / "python")
        packages = package / "python" / "Lib" / "site-packages"
        subprocess.run([
            sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
            "--only-binary=:all:", "--no-compile", "--target", str(packages),
            # Exact versions with checksums, so two builds of one version are the same.
            "--require-hashes", "-r", str(ROOT / "backend" / "requirements.lock.txt"),
        ], check=True)
        for name in ("Scripts", "bin"):
            scripts = packages / name
            if scripts.exists():
                shutil.rmtree(scripts)
        copy_application(ROOT, package)
        prepare_first_start(package)
        zipped = Path(shutil.make_archive(str(staging / "package"), "zip", staging, PACKAGE))
        shutil.move(str(package), folder)
        shutil.move(str(zipped), archive)
    print(f"Portable folder: {folder}")
    print(f"Download archive: {archive}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".runtime" / "portable")
    parser.add_argument("--python-archive", type=Path, help="Use an already downloaded CPython archive.")
    parser.add_argument("--skip-studio-build", action="store_true", help="Use the existing frontend build and packages.")
    args = parser.parse_args()
    build(args.output.resolve(), args.python_archive, args.skip_studio_build)


if __name__ == "__main__":
    main()
