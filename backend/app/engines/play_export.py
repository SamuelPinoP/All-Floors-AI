"""A Godot 4 project around a world that the studio exported as glTF."""

from __future__ import annotations

import io
import math
import re
import zipfile
from pathlib import Path
from typing import Any

TEMPLATES = Path(__file__).parent / "godot"
HEX = re.compile(r"#[0-9a-fA-F]{6}")


def export_godot(project: dict[str, Any], world: bytes) -> bytes:
    """Zip ``world``, a binary glTF file, with a scene, a sky and a player to walk in it."""
    if world[:4] != b"glTF":
        raise ValueError("The world must be a binary glTF file.")
    preview = project.get("preview") or {}
    terrain = preview.get("terrain") or {}
    n, size = int(terrain.get("resolution") or 0), float(terrain.get("size_m") or 0)
    heights = terrain.get("heights") or []
    if n < 3 or len(heights) != n * n or size <= 0:
        raise ValueError("Generate or rebuild a complete terrain before exporting play mode.")
    water = preview.get("water") or {}

    def spawn() -> tuple[float, float, float]:
        for i in range(400):
            distance = math.sqrt(i) * max(1, size / 250)
            x, z = math.cos(i * 2.399963) * distance, math.sin(i * 2.399963) * distance
            if abs(x) >= size / 2 or abs(z) >= size / 2:
                continue
            gx = min(n - 1, max(0, round((x / size + 0.5) * (n - 1))))
            gz = min(n - 1, max(0, round((z / size + 0.5) * (n - 1))))
            y = float(heights[gz * n + gx])
            if _under_water(water, x, y, z):
                continue
            if any(math.hypot(x - obj["position"][0], z - obj["position"][2])
                   < math.hypot(obj["size"][0], obj["size"][2]) / 2 + 1 for obj in preview.get("objects") or []):
                continue
            return x, y + 3, z
        return 0, max(heights) + 5, 0

    lighting = preview.get("lighting") or {}
    look = "extends RefCounted\n\n" + "".join(
        f'const {name} := Color("{value if HEX.fullmatch(value) else fallback}")\n'
        for name, value, fallback in (
            ("SKY_TOP", str(lighting.get("sky_top")), "#5d8fca"),
            ("SKY_HORIZON", str(lighting.get("sky_horizon")), "#c7dcef"),
        )
    ) + f'const SUN_ENERGY := {0.25 if lighting.get("time_of_day") == "night" else 1.4}\n'
    x, y, z = spawn()
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("world.glb", world, zipfile.ZIP_STORED)
        archive.writestr("look.gd", look)
        for name in ("project.godot", "main.tscn", "world.gd", "player.gd", "README.txt"):
            if name == "main.tscn":
                scene = (TEMPLATES / name).read_text(encoding="utf-8")
                archive.writestr(name, scene + f"position = Vector3({x:.3f}, {y:.3f}, {z:.3f})\n")
            else:
                archive.writestr(name, (TEMPLATES / name).read_bytes())
    return result.getvalue()


def _under_water(water: dict[str, Any], x: float, y: float, z: float) -> bool:
    if not water.get("visible"):
        return False
    if str(water.get("kind") or "sea").startswith("sea") and y < float(water.get("level_m") or 0) + 0.2:
        return True
    return any(
        math.dist((x, z), lake["center"]) < lake["radius_m"] and y < lake["level_m"] + 0.2
        for lake in water.get("bodies") or []
    )
