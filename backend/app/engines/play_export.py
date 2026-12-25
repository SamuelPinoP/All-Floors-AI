"""Export the current world as glTF 2.0 or a playable Godot 4 project."""

from __future__ import annotations

import io
import json
import math
import struct
import zipfile
from pathlib import Path
from typing import Any

from app.engines.asset_mesh import build_asset_parts
from app.engines.assets import _normal
from app.engines.terrain import surface_maps
from app.services.materials import packed_texture, projected_uv, texture_bytes, transform_uv


def linear(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def rgb(hex_color: str) -> tuple[float, float, float]:
    value = hex_color.lstrip("#")
    if len(value) != 6:
        value = "808080"
    try:
        return tuple(linear(int(value[i:i + 2], 16) / 255) for i in (0, 2, 4))
    except ValueError:
        return (0.22, 0.22, 0.22)


class SceneGLB:
    def __init__(self) -> None:
        self.data = bytearray()
        self.doc: dict[str, Any] = {
            "asset": {"version": "2.0", "generator": "All Floors AI"},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [],
            "buffers": [], "bufferViews": [], "accessors": [],
            "materials": [
                {"name": "Surface", "doubleSided": True, "pbrMetallicRoughness": {
                    "baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.12, "roughnessFactor": 0.68}},
                {"name": "Glow", "doubleSided": True, "emissiveFactor": [0.5, 0.35, 0.18],
                 "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "roughnessFactor": 0.5}},
                {"name": "Water", "doubleSided": True, "alphaMode": "BLEND", "pbrMetallicRoughness": {
                    "baseColorFactor": [1, 1, 1, 0.68], "metallicFactor": 0.3, "roughnessFactor": 0.18}},
            ],
        }

    def accessor(self, values: list[float] | list[int], kind: str, component: int = 5126) -> int:
        code = "f" if component == 5126 else "I"
        raw = struct.pack(f"<{len(values)}{code}", *values)
        self.data.extend(b"\0" * (-len(self.data) % 4))
        view = len(self.doc["bufferViews"])
        self.doc["bufferViews"].append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw)})
        self.data.extend(raw)
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[kind]
        entry: dict[str, Any] = {"bufferView": view, "componentType": component,
                                 "count": len(values) // width, "type": kind}
        if kind == "VEC3" and values:
            entry["min"] = [min(values[i::width]) for i in range(width)]
            entry["max"] = [max(values[i::width]) for i in range(width)]
        index = len(self.doc["accessors"])
        self.doc["accessors"].append(entry)
        return index

    def mesh(self, positions: list[float], normals: list[float], colors: list[float],
             indices: list[int] | None = None, material: int = 0, uv: list[float] | None = None) -> int:
        primitive = {"attributes": {"POSITION": self.accessor(positions, "VEC3"),
                     "NORMAL": self.accessor(normals, "VEC3"), "COLOR_0": self.accessor(colors, "VEC3")},
                     "material": material}
        if indices:
            primitive["indices"] = self.accessor(indices, "SCALAR", 5125)
        if uv:
            primitive["attributes"]["TEXCOORD_0"] = self.accessor(uv, "VEC2")
        index = len(self.doc["meshes"])
        self.doc["meshes"].append({"primitives": [primitive]})
        return index

    def texture(self, png: bytes) -> int:
        self.data.extend(b"\0" * (-len(self.data) % 4))
        view = len(self.doc["bufferViews"])
        self.doc["bufferViews"].append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(png)})
        self.data.extend(png)
        images = self.doc.setdefault("images", [])
        image = len(images)
        images.append({"bufferView": view, "mimeType": "image/png"})
        textures = self.doc.setdefault("textures", [])
        index = len(textures)
        textures.append({"source": image})
        return index

    def pbr(self, settings: dict) -> int:
        maps = settings.get("maps") or {}
        pbr = {"baseColorFactor": [*rgb(settings["base_color"]), settings["opacity"]],
               "roughnessFactor": settings["roughness"], "metallicFactor": settings["metalness"]}
        result: dict[str, Any] = {"name": "Edited surface", "doubleSided": True, "pbrMetallicRoughness": pbr}
        base = packed_texture(maps, ("base_color", "opacity"))
        if base:
            pbr["baseColorTexture"] = {"index": self.texture(base)}
        combined = packed_texture(maps, ("roughness", "metalness"))
        if combined:
            pbr["metallicRoughnessTexture"] = {"index": self.texture(combined)}
        if "normal" in maps:
            result["normalTexture"] = {"index": self.texture(texture_bytes(maps["normal"]))}
        if settings["opacity"] < 1 or "opacity" in maps:
            result["alphaMode"] = "BLEND"
        index = len(self.doc["materials"])
        self.doc["materials"].append(result)
        return index

    def node(self, name: str, mesh: int, position=None, rotation=0.0) -> None:
        node: dict[str, Any] = {"name": name, "mesh": mesh}
        if position:
            node["translation"] = list(position)
        if rotation:
            node["rotation"] = [0, math.sin(rotation / 2), 0, math.cos(rotation / 2)]
        self.doc["scenes"][0]["nodes"].append(len(self.doc["nodes"]))
        self.doc["nodes"].append(node)

    def finish(self) -> bytes:
        self.data.extend(b"\0" * (-len(self.data) % 4))
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        document = json.dumps(self.doc, separators=(",", ":"), allow_nan=False).encode()
        document += b" " * (-len(document) % 4)
        total = 12 + 8 + len(document) + 8 + len(self.data)
        return (struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(document), b"JSON") + document
                + struct.pack("<I4s", len(self.data), b"BIN\0") + self.data)


def export_glb(project: dict[str, Any]) -> bytes:
    preview = project.get("preview") or {}
    terrain = preview.get("terrain") or {}
    n = int(terrain.get("resolution") or 0)
    heights = terrain.get("heights") or []
    size = float(terrain.get("size_m") or 0)
    if n < 3 or len(heights) != n * n or size <= 0:
        raise ValueError("Generate or rebuild a complete terrain before exporting play mode.")
    heights = [float(h) for h in heights]
    normals, _, _ = surface_maps(heights, n, size)
    scene = SceneGLB()
    positions, colors, directions, indices = [], [], [], []
    step = size / (n - 1)
    low, high = min(heights), max(heights)
    grass, rock = rgb("#63774c"), rgb("#a6a197")
    for z in range(n):
        for x in range(n):
            h = heights[z * n + x]
            positions.extend((x * step - size / 2, h, z * step - size / 2))
            directions.extend(normals[z * n + x])
            t = max(0, min(1, (h - low) / max(1, high - low))) * 0.65
            colors.extend(a + (b - a) * t for a, b in zip(grass, rock, strict=True))
            if x < n - 1 and z < n - 1:
                a = z * n + x
                indices.extend((a, a + n, a + 1, a + 1, a + n, a + n + 1))
    terrain_material = preview.get("terrain_material")
    terrain_uv = None
    terrain_index = 0
    if terrain_material:
        terrain_index = scene.pbr(terrain_material)
        colors = [1.0] * len(colors)
        terrain_uv = []
        for z in range(n):
            for x in range(n):
                u, v = transform_uv(x / (n - 1), 1 - z / (n - 1), terrain_material)
                terrain_uv.extend((u, 1 - v))
    scene.node("Terrain", scene.mesh(positions, directions, colors, indices, terrain_index, terrain_uv))

    cache = {}
    for obj in preview.get("objects") or []:
        recipe = obj.get("asset")
        if not recipe or not recipe.get("archetype"):
            continue
        settings = obj.get("material")
        key = json.dumps([recipe, obj["size"], settings], sort_keys=True)
        if key not in cache:
            parts = build_asset_parts(recipe, tuple(obj["size"]))
            meshes = []
            for material, part in enumerate(parts):
                if not part.triangles:
                    continue
                vertices, directions, colors, uv = [], [], [], []
                override = settings if material == 0 else None
                material_index = scene.pbr(override) if override else material
                for a, b, c, color, _ in part.triangles:
                    normal = _normal(a, b, c)
                    shade = (1, 1, 1) if override else rgb(color)
                    for point in (a, b, c):
                        vertices.extend(point)
                        directions.extend(normal)
                        colors.extend(shade)
                        if override:
                            u, v = projected_uv(point, normal, tuple(obj["size"]), override)
                            uv.extend((u, 1 - v))
                meshes.append(scene.mesh(vertices, directions, colors, material=material_index, uv=uv or None))
            cache[key] = meshes
        for mesh in cache[key]:
            scene.node(str(obj.get("label") or obj["id"]), mesh, obj["position"], float(obj.get("rotation_y") or 0))

    water = preview.get("water") or {}
    if water.get("visible"):
        level = float(water.get("level_m") or 0)
        s = size / 2
        points = [-s, level, -s, -s, level, s, s, level, -s, s, level, s]
        mesh = scene.mesh(points, [0, 1, 0] * 4, list(rgb("#438ca0")) * 4, [0, 1, 2, 2, 1, 3], 2)
        scene.node("Water", mesh)
    hidden = set(preview.get("hidden_water_ids") or [])
    features = preview.get("water_features") or []
    overridden = hidden | {f["id"] for f in features}
    rivers = [r for r in preview.get("rivers") or [] if r["id"] not in overridden]
    for road in (preview.get("roads") or []) + rivers:
        points, normals, colors, faces = [], [], [], []
        path = road.get("points") or []
        if len(path) < 2:
            continue
        widths = road.get("widths_m") or [float(road.get("width_m") or 2)] * len(path)
        for i, p in enumerate(path):
            before, after = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
            dx, dz = after[0] - before[0], after[2] - before[2]
            length = math.hypot(dx, dz) or 1
            width = widths[i] / 2
            for sign in (-1, 1):
                points.extend((p[0] + sign * dz / length * width, p[1] + 0.08, p[2] - sign * dx / length * width))
                normals.extend((0, 1, 0))
                colors.extend(rgb("#555960"))
            if i:
                a = (i - 1) * 2
                faces.extend((a, a + 2, a + 1, a + 1, a + 2, a + 3))
        scene.node(str(road.get("label") or "Path"), scene.mesh(points, normals, colors, faces))
    from app.services.water_features import water_geometry

    for feature in features:
        points, faces = water_geometry(feature)
        normals = [0.0] * len(points)
        for i in range(0, len(faces), 3):
            a, b, c = (faces[i + j] * 3 for j in range(3))
            u = [points[b + k] - points[a + k] for k in range(3)]
            v = [points[c + k] - points[a + k] for k in range(3)]
            cross = (u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0])
            for index in (a, b, c):
                for k in range(3):
                    normals[index + k] += cross[k]
        for i in range(0, len(normals), 3):
            length = math.sqrt(sum(n*n for n in normals[i:i+3])) or 1
            normals[i:i+3] = [n / length for n in normals[i:i+3]]
        material = scene.pbr({"base_color": feature["color"], "opacity": feature["opacity"],
                              "roughness": feature["roughness"], "metalness": 0.12})
        scene.node(feature["label"], scene.mesh(points, normals, [1.0] * len(points), faces, material))
    return scene.finish()


def export_godot(project: dict[str, Any]) -> bytes:
    glb = export_glb(project)
    templates = Path(__file__).parent / "godot"
    preview = project["preview"]
    terrain = preview["terrain"]
    n, size, heights = terrain["resolution"], terrain["size_m"], terrain["heights"]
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
            if water.get("visible") and y < float(water.get("level_m") or 0) + 0.2:
                continue
            if any(math.hypot(x - obj["position"][0], z - obj["position"][2])
                   < math.hypot(obj["size"][0], obj["size"][2]) / 2 + 1 for obj in preview.get("objects") or []):
                continue
            return x, y + 3, z
        return 0, max(heights) + 5, 0

    x, y, z = spawn()
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("world.glb", glb)
        for name in ("project.godot", "main.tscn", "world.gd", "player.gd", "README.txt"):
            if name == "main.tscn":
                scene = (templates / name).read_text(encoding="utf-8")
                archive.writestr(name, scene + f"position = Vector3({x:.3f}, {y:.3f}, {z:.3f})\n")
            else:
                archive.writestr(name, (templates / name).read_bytes())
    return result.getvalue()
