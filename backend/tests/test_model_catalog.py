"""The check that every 3D model of the app goes through: each thing that can be wrong with one is broken on purpose."""

from __future__ import annotations

import importlib.util
import json
import struct
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("catalog", ROOT / "art" / "catalog.py")
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)
GOOD = catalog.MODELS / "rocks" / "river_stone_a.glb"


def broken(folder: Path, change, raw=None) -> list[str]:
    """What the check says of a good stone after `change` changed the file's description, or `raw` its data."""
    file, data = catalog.read(GOOD)
    change(file)
    data = bytearray(data)
    if raw:
        raw(file, data)
    text = json.dumps(file).encode()
    text += b" " * (-len(text) % 4)
    path = folder / "river_stone_a.glb"
    head = struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data))
    parts = [head, struct.pack("<I4s", len(text), b"JSON"), text, struct.pack("<I4s", len(data), b"BIN\0"), data]
    path.write_bytes(b"".join(parts))
    return catalog.describe(path)[1]


def mesh(file: dict, level: int) -> dict:
    seen = [m for m in file["meshes"] if m["name"].endswith(f"_LOD{level}") and not m["name"].startswith("UCX_")]
    return seen[0]["primitives"][0]


def place(file: dict) -> dict:
    return file["accessors"][mesh(file, 0)["attributes"]["POSITION"]]


def bigger(file: dict) -> None:
    place(file)["max"] = [v * 100 for v in place(file)["max"]]


def higher(file: dict) -> None:
    for end in ("min", "max"):
        place(file)[end][1] += 3


def twice(file: dict) -> None:
    file["accessors"][mesh(file, 0)["indices"]] = file["accessors"][mesh(file, 1)["indices"]]
    mesh(file, 1)["indices"] = mesh(file, 0)["indices"]


def alone(file: dict) -> None:
    for node in file["nodes"]:
        node["name"] = node["name"].replace("UCX_", "Shape_")


def pile(file: dict, data: bytearray) -> None:
    """Every triangle on the same half of the picture."""
    accessor = file["accessors"][mesh(file, 0)["attributes"]["TEXCOORD_0"]]
    view = file["bufferViews"][accessor["bufferView"]]
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    assert accessor["componentType"] == 5126
    for i in range(accessor["count"]):
        u, v = struct.unpack_from("<2f", data, start + i * 8)
        struct.pack_into("<2f", data, start + i * 8, u if u < 0.5 else 1 - u, v)


def test_a_good_model_passes(tmp_path: Path) -> None:
    assert broken(tmp_path, lambda file: None) == []


@pytest.mark.parametrize(("change", "says"), [
    (bigger, "one unit must be one metre"),
    (higher, "must stand on its origin"),
    (lambda file: file["materials"][0].pop("normalTexture"), "needs a base colour, a normal"),
    (lambda file: mesh(file, 0)["attributes"].pop("TEXCOORD_0"), "has no TEXCOORD_0"),
    (twice, "at least a quarter lighter"),
    (alone, "no collision shape"),
    (lambda file: file["asset"].pop("extras"), "doesn't say its licence"),
], ids=["units", "origin", "picture", "no uv", "levels", "collision", "licence"])
def test_it_names_what_is_wrong(tmp_path: Path, change, says: str) -> None:
    assert any(says in line for line in broken(tmp_path, change))


def test_it_finds_a_place_on_a_picture_that_is_used_twice(tmp_path: Path) -> None:
    assert any("more than once" in line for line in broken(tmp_path, lambda file: None, pile))


def test_a_heavy_file_or_a_large_picture_fails(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(catalog, "FILE_LIMIT", 100)
    monkeypatch.setattr(catalog, "PICTURE_LIMIT", 256)
    said = broken(tmp_path, lambda file: None)
    assert any("over the limit of 100" in line for line in said) and any("has a picture of" in line for line in said)


def test_every_model_of_the_app_passes(capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.argv", ["catalog.py", "--check"])
    assert catalog.main() == 0
    said = capsys.readouterr().out
    assert "PROBLEM" not in said and "river_stone_a" in said and "512 1024 1024 px" in said
