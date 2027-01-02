"""Check every model file and list them for the studio in frontend/src/viewport/models/catalog.json.

    python art/catalog.py           write the list
    python art/catalog.py --check   fail if the list is old or a model breaks a rule

Needs nothing but Python, so it also runs in CI.
"""

from __future__ import annotations

import json
import math
import struct
import sys
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "frontend"
MODELS, LIST = ROOT / "public" / "models", ROOT / "src" / "viewport" / "models" / "catalog.json"
#: The most a file may weigh, in KB, and all of them together.
FILE_LIMIT, TOTAL_LIMIT = 3200, 60_000
#: Models that use a place on their pictures more than once on purpose, and why.
SHARED = {"stone_golem": "its right side is the left one's mirror image"}
#: How finely the check looks for places on a picture that are used twice, and how much of a model may be. A few
#: slivers along the edges of a cut do no harm.
GRID, OVERLAP_LIMIT = 256, 0.01
#: The largest picture a model may bring, in pixels.
PICTURE_LIMIT = 2048
#: The pieces a car must be made of, so that a game can open, turn and steer them.
CAR_PIECES = ("Body", "Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR", "Door_FL", "Door_FR", "Bonnet", "Boot", "SteeringWheel")


def read(path: Path) -> tuple[dict, bytes]:
    raw = path.read_bytes()
    if raw[:4] != b"glTF":
        raise ValueError("isn't a binary glTF file")
    size = struct.unpack("<I", raw[12:16])[0]
    return json.loads(raw[20 : 20 + size]), raw[28 + size :]


def vectors(file: dict, data: bytes, index: int) -> Iterator[tuple[float, float, float]]:
    """The places or directions that an accessor holds."""
    accessor = file["accessors"][index]
    start = file["bufferViews"][accessor["bufferView"]].get("byteOffset", 0) + accessor.get("byteOffset", 0)
    return struct.iter_unpack("<3f", data[start : start + accessor["count"] * 12])


def numbers(file: dict, data: bytes, index: int) -> list[tuple]:
    """What an accessor holds, whichever way it was packed."""
    accessor = file["accessors"][index]
    view, wide = file["bufferViews"][accessor["bufferView"]], {"SCALAR": 1, "VEC2": 2}[accessor["type"]]
    letter, bytes_each = {5121: ("B", 1), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}[accessor["componentType"]]
    start, step = view.get("byteOffset", 0) + accessor.get("byteOffset", 0), view.get("byteStride", wide * bytes_each)
    whole = {5121: 255, 5123: 65535}[accessor["componentType"]] if accessor.get("normalized") else 1
    rows = (struct.unpack_from(f"<{wide}{letter}", data, start + i * step) for i in range(accessor["count"]))
    return [tuple(v / whole for v in row) for row in rows] if whole > 1 else list(rows)


def overlap(file: dict, data: bytes, primitives: list[dict]) -> float:
    """How much of what a model uses of its pictures is used by more than one of its triangles."""
    used = bytearray(GRID * GRID)
    for primitive in primitives:
        spots = [(u * GRID, v * GRID) for u, v in numbers(file, data, primitive["attributes"]["TEXCOORD_0"])]
        corners = [row[0] for row in numbers(file, data, primitive["indices"])]
        for k in range(0, len(corners) - 2, 3):
            a, b, c = (spots[i] for i in corners[k : k + 3])
            for y in range(max(0, round(min(a[1], b[1], c[1]))), min(GRID, round(max(a[1], b[1], c[1])) + 1)):
                middle = y + 0.5
                # Where the middle of this row goes in and out of the triangle. A corner belongs to one side only.
                ends = [p[0] + (middle - p[1]) * (q[0] - p[0]) / (q[1] - p[1]) for p, q in ((a, b), (b, c), (c, a)) if (p[1] <= middle) != (q[1] <= middle)]
                if ends:
                    for at in range(y * GRID + max(0, math.ceil(min(ends) - 0.5)), y * GRID + min(GRID, math.ceil(max(ends) - 0.5))):
                        used[at] = min(2, used[at] + 1)
    return used.count(2) / max(1, GRID * GRID - used.count(0))


def pictures(file: dict, data: bytes) -> list[tuple[int, int]]:
    """How wide and high each picture in a model is."""
    sizes = []
    for image in file.get("images", []):
        view = file["bufferViews"][image["bufferView"]]
        raw = data[view.get("byteOffset", 0) :][: view["byteLength"]]
        if raw[:8] == b"\x89PNG\r\n\x1a\n":
            sizes.append(struct.unpack(">II", raw[16:24]))
            continue
        # A JPEG is a row of blocks, and the one that starts the picture holds its size.
        at = 2
        while raw[:2] == b"\xff\xd8" and at + 9 < len(raw):
            if 0xC0 <= raw[at + 1] <= 0xCF and raw[at + 1] not in (0xC4, 0xC8, 0xCC):
                high, wide = struct.unpack(">HH", raw[at + 5 : at + 9])
                sizes.append((wide, high))
                break
            at += 2 + struct.unpack(">H", raw[at + 2 : at + 4])[0]
        else:
            sizes.append((0, 0))
    return sizes


def describe_car(file: dict, data: bytes) -> tuple[dict, list[str]]:
    """A car: a node for each detail level, and in it a node for each piece that moves."""
    nodes, accessors, wrong = file["nodes"], file["accessors"], []
    levels = sorted((node for node in nodes if node["name"].rsplit("_", 1)[1].startswith("LOD") and node["name"].startswith("SM_")), key=lambda node: node["name"])
    triangles, low, high = [], [9e9] * 3, [-9e9] * 3
    for i, level in enumerate(levels):
        pieces, total = [nodes[k] for k in level["children"]], 0
        if i == 0:
            missing = [name for name in CAR_PIECES if f"{name}_LOD0" not in {piece["name"] for piece in pieces}]
            if missing:
                wrong.append(f"has no {', '.join(missing)}")
        for piece in pieces:
            at, turned = piece.get("translation", [0, 0, 0]), "rotation" in piece  # only half a turn about y is used
            for primitive in file["meshes"][piece["mesh"]]["primitives"]:
                total += accessors[primitive["indices"]]["count"] // 3
                if "TEXCOORD_0" not in primitive["attributes"]:
                    wrong.append(f"has no TEXCOORD_0 in {piece['name']}")
                place = accessors[primitive["attributes"]["POSITION"]]
                a, b = place["min"], place["max"]
                if turned:
                    a, b = [-b[0], a[1], -b[2]], [-a[0], b[1], -a[2]]
                if i == 0:
                    low, high = [min(v, x + t) for v, x, t in zip(low, a, at)], [max(v, x + t) for v, x, t in zip(high, b, at)]
                if any(abs(math.hypot(*normal) - 1) > 0.001 for normal in vectors(file, data, primitive["attributes"]["NORMAL"])):
                    wrong.append(f"has normals in {piece['name']} that aren't one long")
        triangles.append(total)
    if [material["name"] for material in file["materials"]] != ["M_Car_Paint", "M_Car_Trim", "M_Car_Glass"]:
        wrong.append("needs the materials M_Car_Paint, M_Car_Trim and M_Car_Glass")
    return {"size": [round(b - a, 3) for a, b in zip(low, high)], "low": round(low[1], 3), "triangles": triangles}, wrong


def describe(path: Path) -> tuple[dict, list[str]]:
    """What a model is, and what is wrong with it."""
    file, data = read(path)
    if path.parent.name == "cars":
        item, wrong = describe_car(file, data)
        return checked(path, file, data, item, wrong)
    wrong: list[str] = []
    meshes = {file["meshes"][node["mesh"]]["name"]: file["meshes"][node["mesh"]]["primitives"] for node in file["nodes"] if "mesh" in node}
    accessors = file["accessors"]
    levels = sorted(name for name in meshes if "_LOD" in name and not name.startswith("UCX_"))
    triangles = [sum(accessors[p["indices"]]["count"] for p in meshes[name]) // 3 for name in levels]
    if any(int(name.rsplit("_LOD", 1)[1]) != i for i, name in enumerate(levels)):
        wrong.append("skips a detail level")
    low, high = [9e9] * 3, [-9e9] * 3
    for primitive in meshes[levels[0]] if levels else []:
        place = accessors[primitive["attributes"]["POSITION"]]
        low, high = [min(a, b) for a, b in zip(low, place["min"])], [max(a, b) for a, b in zip(high, place["max"])]
        missing = {"NORMAL", "TEXCOORD_0"} - set(primitive["attributes"])
        if missing:
            wrong.append(f"has no {' or '.join(sorted(missing))}")
        material = file["materials"][primitive["material"]] if "material" in primitive else {}
        if not material.get("normalTexture") or not material.get("occlusionTexture") or not material.get("pbrMetallicRoughness", {}).get("baseColorTexture"):
            wrong.append("needs a base colour, a normal and an occlusion, roughness and metalness picture")
    flat = [primitive for primitive in meshes[levels[0]] if "TEXCOORD_0" in primitive["attributes"]] if levels else []
    twice = overlap(file, data, flat)
    if twice > OVERLAP_LIMIT and path.stem not in SHARED:
        wrong.append(f"uses {twice:.0%} of its places on the pictures more than once, so dirt and shade land where they don't belong")
    for name in levels:
        crooked = sum(abs(math.hypot(*normal) - 1) > 0.001 for primitive in meshes[name] if "NORMAL" in primitive["attributes"]
                      for normal in vectors(file, data, primitive["attributes"]["NORMAL"]))
        if crooked:
            wrong.append(f"has {crooked} normals in {name} that aren't one long, which game engines refuse or draw black")
    return checked(path, file, data, {"size": [round(b - a, 3) for a, b in zip(low, high)], "low": round(low[1], 3), "triangles": triangles}, wrong)


def checked(path: Path, file: dict, data: bytes, item: dict, wrong: list[str]) -> tuple[dict, list[str]]:
    """What every kind of model must keep to."""
    size, low, triangles = item["size"], item["low"], item["triangles"]
    if low > 0.02 or low + size[1] < 0.02:
        wrong.append(f"must stand on its origin; it goes from {low:.2f} to {low + size[1]:.2f} m")
    if len(triangles) < 3:
        wrong.append("needs detail levels _LOD0, _LOD1 and _LOD2")
    if any(b > a * 0.75 for a, b in zip(triangles, triangles[1:])):
        wrong.append(f"each detail level must be at least a quarter lighter than the one before: {triangles}")
    if not any(node["name"].startswith("UCX_") for node in file["nodes"]):
        wrong.append("has no collision shape (UCX_...)")
    if not 0.05 < max(size) < 40:
        wrong.append(f"is {max(size)} m large; one unit must be one metre")
    if file["asset"].get("extras", {}).get("license") not in ("CC0-1.0", "MIT"):
        wrong.append("doesn't say its licence")
    for wide, high in pictures(file, data):
        if not wide:
            wrong.append("has a picture that is neither a PNG nor a JPEG")
        elif max(wide, high) > PICTURE_LIMIT or any(side & (side - 1) for side in (wide, high)):
            wrong.append(f"has a picture of {wide} x {high}; each side must be 256, 512, 1024 or another power of two, up to {PICTURE_LIMIT}")
    weight = path.stat().st_size / 1024
    if weight > FILE_LIMIT:
        wrong.append(f"weighs {weight:.0f} KB, over the limit of {FILE_LIMIT}")
    return {**item, "kb": round(weight)}, wrong


def main() -> int:
    found: dict[str, dict] = {}
    problems: list[str] = []
    for path in sorted(MODELS.glob("*/*.glb")):
        item, wrong = describe(path)
        found.setdefault(path.parent.name, {})[path.stem] = item
        problems += [f"{path.relative_to(MODELS)} {line}" for line in wrong]
        print(f"{path.stem:24} {' x '.join(f'{v:.2f}' for v in item['size']):>20} m  {' / '.join(map(str, item['triangles'])):>18} triangles  {' '.join(str(max(size)) for size in pictures(*read(path))):>19} px {item['kb']:>6} KB")
    total = sum(item["kb"] for group in found.values() for item in group.values())
    print(f"{sum(len(group) for group in found.values())} models, {total / 1024:.1f} MB")
    if total > TOTAL_LIMIT:
        problems.append(f"All models weigh {total / 1024:.0f} MB, over the limit of {TOTAL_LIMIT / 1024:.0f}")
    text = json.dumps(found, indent=1) + "\n"
    if "--check" in sys.argv:
        if not LIST.exists() or LIST.read_text(encoding="utf-8") != text:
            problems.append("catalog.json doesn't match the model files: run python art/catalog.py")
    else:
        LIST.parent.mkdir(parents=True, exist_ok=True)
        LIST.write_text(text, encoding="utf-8")
    for line in problems:
        print("PROBLEM:", line)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
