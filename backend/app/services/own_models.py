"""Models that people bring, as GLB files with their own pictures.

Blender, Unreal, Tripo and every other 3D tool can write one. The file is kept as it came, beside the
database and named after its content, so a hundred copies in ten worlds are one file. A world only names it.

A file is checked before it is kept: it must hold everything it needs, in a form that the studio can draw.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import struct
import uuid
from pathlib import Path
from typing import Any

from app.services.spell_things import models_of

ARCHETYPE = "own_model"
FOLDER = "models"
MAX_BYTES = 120_000_000
MAX_TRIANGLES = 2_000_000
TOO_LARGE = f"GLB files must be {MAX_BYTES // 1_000_000} MB or smaller."
MAX_SIZE_M = 260.0
NAME = re.compile(r"^m[0-9a-f]{24}$")
# What a file may insist on, because the studio can draw it.
READS = {"KHR_mesh_quantization", "KHR_texture_transform", "EXT_texture_webp"}
PACKED = {"KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"}
COLOURS = {"body": "#aab3c2", "trim": "#78879b", "glass": "#34485e", "glow": "#ffffff"}
Matrix = list[float]


def _chunks(raw: bytes) -> dict[str, Any]:
    if raw[:4] != b"glTF" or len(raw) < 20:
        raise ValueError("Choose a GLB file, the kind that holds a model and its pictures in one file.")
    version, length = struct.unpack("<II", raw[4:12])
    size, kind = struct.unpack("<I4s", raw[12:20])
    if version != 2 or length > len(raw) or kind != b"JSON" or 20 + size > len(raw):
        raise ValueError("This GLB file is damaged or too old. Export it again as glTF 2.0.")
    try:
        content = json.loads(raw[20:20 + size])
    except (ValueError, RecursionError) as exc:
        raise ValueError("This GLB file is damaged. Export it again.") from exc
    if not isinstance(content, dict):
        raise ValueError("This GLB file is damaged. Export it again.")
    return content


def _matrix(node: dict[str, Any]) -> Matrix:
    """How a node moves what is in it, column by column."""
    if "matrix" in node:
        return [float(value) for value in node["matrix"]]
    x, y, z, w = (float(value) for value in node.get("rotation", (0, 0, 0, 1)))
    sx, sy, sz = (float(value) for value in node.get("scale", (1, 1, 1)))
    tx, ty, tz = (float(value) for value in node.get("translation", (0, 0, 0)))
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
            2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
            2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
            tx, ty, tz, 1]


def _times(a: Matrix, b: Matrix) -> Matrix:
    return [sum(a[k * 4 + row] * b[column * 4 + k] for k in range(4)) for column in range(4) for row in range(4)]


def _drawn(name: str) -> bool:
    """Not a shape to collide with, nor a lighter copy for further away."""
    level = re.search(r"_LOD(\d+)", name)
    return not re.match(r"(UCX|UBX|USP|UCP)_", name) and not (level and int(level[1]))


def inspect(raw: bytes) -> tuple[list[float], int]:
    """How large the model in a GLB file is, in metres, and its triangles. Says what to change when it can't be used."""
    low, high, triangles = measure(raw)
    return [high[axis] - low[axis] for axis in range(3)], triangles


def foot_of(low: list[float], high: list[float]) -> list[float]:
    """The middle of a model's underside, where it stands."""
    return [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2]


def measure(raw: bytes) -> tuple[list[float], list[float], int]:
    """The two corners of the box around the model in a GLB file, in metres, and its triangles."""
    if len(raw) > MAX_BYTES:
        raise ValueError(TOO_LARGE)
    file = _chunks(raw)
    needs = set(file.get("extensionsRequired") or [])
    if needs & PACKED:
        raise ValueError("This GLB file is compressed in a way the studio can't read. "
                         "Export it again without compression.")
    if unknown := sorted(name for name in needs - READS if not str(name).startswith("KHR_materials_")):
        raise ValueError(f"This GLB file needs {unknown[0]}, which the studio can't draw.")
    try:
        inside = [*file.get("buffers", []), *file.get("images", [])]
        if any("uri" in item and not str(item["uri"]).startswith("data:") for item in inside):
            raise ValueError("This model keeps its pictures in other files. Export it as one GLB file.")
        nodes, meshes, accessors = file.get("nodes", []), file.get("meshes", []), file.get("accessors", [])
        scenes = file.get("scenes") or [{"nodes": list(range(len(nodes)))}]
        waiting = [(index, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], True)
                   for index in scenes[file.get("scene", 0)].get("nodes", [])]
        low, high, triangles, seen = [math.inf] * 3, [-math.inf] * 3, 0, 0
        while waiting:
            index, parent, drawn = waiting.pop()
            seen += 1
            if seen > 20_000:
                raise ValueError("This model has too many parts.")
            node = nodes[index]
            at, drawn = _times(parent, _matrix(node)), drawn and _drawn(str(node.get("name", "")))
            waiting += [(child, at, drawn) for child in node.get("children", [])]
            if not drawn or "mesh" not in node:
                continue
            for part in meshes[node["mesh"]]["primitives"]:
                if part.get("mode", 4) != 4:
                    continue
                place = accessors[part["attributes"]["POSITION"]]
                count = accessors[part["indices"]]["count"] if "indices" in part else place["count"]
                triangles += count // 3
                for corner in range(8):
                    point = [float(place["max" if corner >> axis & 1 else "min"][axis]) for axis in range(3)]
                    for axis in range(3):
                        value = sum(at[column * 4 + axis] * point[column] for column in range(3)) + at[12 + axis]
                        low[axis], high[axis] = min(low[axis], value), max(high[axis], value)
    except (KeyError, IndexError, TypeError) as exc:
        raise ValueError("This GLB file is damaged. Export it again.") from exc
    if not triangles:
        raise ValueError("There is no model in this GLB file.")
    if triangles > MAX_TRIANGLES:
        raise ValueError(f"This model has {triangles:,} triangles. The most is {MAX_TRIANGLES:,}: "
                         "make it lighter first.")
    if not all(map(math.isfinite, [*low, *high])) or not max(b - a for a, b in zip(low, high, strict=True)) > 0:
        raise ValueError("This GLB file is damaged. Export it again.")
    return low, high, triangles


def path_of(folder: Path, name: str) -> Path | None:
    """The file of a model, for a name that can be one."""
    return folder / f"{name}.glb" if NAME.match(name) else None


def name_of(raw: bytes) -> str:
    return "m" + hashlib.sha256(raw).hexdigest()[:24]


def keep(folder: Path, raw: bytes) -> str:
    """Puts a checked file with the others and says its name."""
    name = name_of(raw)
    target = folder / f"{name}.glb"
    if not target.is_file():
        folder.mkdir(parents=True, exist_ok=True)
        # Another file may not be seen half written.
        partial = folder / f"{name}.{uuid.uuid4().hex}.part"
        partial.write_bytes(raw)
        partial.replace(target)
    return name


def model_entry(name: str, label: str, license_name: str, size: list[float], triangles: int,
                source: str = "Your own model", height_m: float | None = None) -> dict[str, Any]:
    """What a project's library remembers about a model. Without a height it is as large as its file says."""
    scale = height_m / size[1] if height_m and size[1] > 0 else 1.0
    size = [max(0.01, value * scale) for value in size]
    if max(size) > MAX_SIZE_M:
        raise ValueError(f"This model is {max(size):,.0f} metres long. The most is {MAX_SIZE_M:.0f}: "
                         "give its height, or change its units where you made it.")
    recipe = {"engine": "p2w-own-model", "archetype": ARCHETYPE, "label": label, "group": "prop",
              "category": "Imported", "variant": 0, "params": {"model": name}, "materials": dict(COLOURS),
              "triangles": triangles}
    return {"id": f"own_{name}", "label": label, "source": source, "license": license_name, "kind": "prop",
            "category": "Props", "size": [round(value, 4) for value in size], "recipe": recipe}


def model_of(thing: dict[str, Any]) -> str | None:
    """The name of the brought model that an object shows, or None when the studio made it."""
    asset = thing.get("asset")
    if not isinstance(asset, dict) or asset.get("archetype") != ARCHETYPE:
        return None
    name = str((asset.get("params") or {}).get("model"))
    return name if NAME.match(name) else None


def changed(folder: Path, raw: bytes, thing: dict[str, Any],
            exact: bool = False) -> tuple[dict[str, Any], dict[str, Any]]:
    """A new version of an object's model: what the library keeps of it, and how it takes the old one's place.

    The studio saves an object at its real size with its foot at the origin, so a changed file says by itself
    where it goes. A brought model may instead come back from the file it was made in, which has a size and
    an origin of its own: whichever of the two is nearer in height is what was changed. The studio's own editor
    always starts from the object at its real size, and then the file is taken at its word (`exact`).
    """
    low, high, triangles = measure(raw)
    size, foot, was = [b - a for a, b in zip(low, high, strict=True)], foot_of(low, high), None
    path = None if exact else path_of(folder, model_of(thing) or "")
    if path is not None and path.is_file():
        first, last, _ = measure(path.read_bytes())
        made, tall = [b - a for a, b in zip(first, last, strict=True)], max(size[1], 1e-6)
        if abs(math.log(tall / max(made[1], 1e-6))) < abs(math.log(tall / max(thing["size"][1], 1e-6))):
            was, foot = made, [value - before for value, before in zip(foot, foot_of(first, last), strict=True)]
    name = keep(folder, raw)
    entry = model_entry(name, thing["label"], "Yours, as the model it was made from", size, triangles, "Changed by you")
    return entry, {"was": [max(0.01, value) for value in was or thing["size"]], "offset": foot}


def models_in(project: dict[str, Any]) -> set[str]:
    """The names of the models a project needs, in its world and in its library."""
    objects = (project.get("preview") or {}).get("objects") or []
    things = [item.get("asset") for item in objects]
    # A version that isn't chosen now can be chosen again.
    things += [version["look"].get("asset") for item in objects for version in item.get("versions") or []]
    things += [entry.get("recipe") for entry in (project.get("asset_library") or {}).values()
               if isinstance(entry, dict)]
    # What its spells send out needn't stand in the world.
    things += models_of((project.get("preview") or {}).get("spells"))
    return {name for asset in things if (name := model_of({"asset": asset}))}
