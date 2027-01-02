"""Exercise portable layout assembly without downloading a runtime."""

import importlib.util
import json
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("build_portable", ROOT / "scripts" / "build_portable.py")
portable = importlib.util.module_from_spec(spec)
spec.loader.exec_module(portable)


def test_embedded_python_paths_are_relative_to_the_package(tmp_path: Path) -> None:
    archive = tmp_path / "python.zip"
    with zipfile.ZipFile(archive, "w") as source:
        source.writestr("python.exe", b"fixture")
        source.writestr("python314._pth", "python314.zip\n.\n#import site\n")
    destination = tmp_path / "folder with spaces" / "python"
    portable.unpack_python(archive, destination)
    paths = (destination / "python314._pth").read_text(encoding="utf-8").splitlines()
    assert "Lib\\site-packages" in paths
    assert "..\\backend" in paths


def test_an_incomplete_python_archive_is_rejected(tmp_path: Path) -> None:
    archive = tmp_path / "python.zip"
    with zipfile.ZipFile(archive, "w") as source:
        source.writestr("python.exe", b"fixture")
    with pytest.raises(ValueError, match="embedded Python layout"):
        portable.unpack_python(archive, tmp_path / "python")


def test_application_copy_omits_caches_and_project_data(tmp_path: Path) -> None:
    root, destination = tmp_path / "source", tmp_path / "portable"
    for name in ("backend/app/main.py", "backend/app/__pycache__/main.pyc",
                 "backend/data/prompt2world.db", "frontend/dist/index.html",
                 "packaging/windows/README.txt", "start.ps1", "start.bat", "LICENSE"):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("fixture", encoding="utf-8")
    for name in portable.FRONTEND_LICENSES:
        notice = root / "frontend" / "node_modules" / name / "LICENSE"
        notice.parent.mkdir(parents=True)
        notice.write_text("notice", encoding="utf-8")
    destination.mkdir()
    portable.copy_application(root, destination)
    assert (destination / "backend/app/main.py").is_file()
    assert (destination / "frontend/dist/index.html").is_file()
    assert (destination / "licenses/frontend/three/LICENSE").is_file()
    assert not (destination / "backend/data").exists()
    assert not (destination / "backend/app/__pycache__").exists()


def test_license_notices_match_the_packages_the_studio_ships() -> None:
    # Every package that isn't only for building is in the studio's files, so its notice goes along.
    # React 19 dropped two that React 18 needed, and the list still named them (#491).
    lock = json.loads((ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    shipped = {name.split("node_modules/")[-1] for name, package in lock["packages"].items()
               if name and not package.get("dev") and not package.get("devOptional")}
    assert set(portable.FRONTEND_LICENSES) == shipped
