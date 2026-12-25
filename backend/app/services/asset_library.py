"""Project-owned reusable assets and local OBJ imports."""

from __future__ import annotations

import copy
import hashlib
import json
import math
from typing import Any

from app.engines.asset_mesh import build_asset_parts, shade_color


def generated_assets(objects: list[dict[str, Any]], library: dict[str, Any]) -> dict[str, Any]:
    """Keep immutable source recipes even after their scene instances are removed."""
    result = dict(library)
    for obj in objects:
        if obj.get("library_asset_id") or not obj.get("asset"):
            continue
        recipe, size = obj["asset"], obj["size"]
        identity = json.dumps([recipe, size], sort_keys=True, separators=(",", ":"))
        asset_id = "gen_" + hashlib.sha256(identity.encode()).hexdigest()[:20]
        if asset_id not in result:
            result[asset_id] = {"id": asset_id, "label": obj.get("label") or "Generated asset",
                                "source": "Procedural project asset", "license": "Project generated",
                                "kind": obj.get("kind", "prop"), "category": obj.get("category", "Props"),
                                "size": size, "recipe": recipe}
    return result


def import_obj(name: str, license_name: str, text: str) -> dict[str, Any]:
    if len(text) > 4_000_000:
        raise ValueError("OBJ files must be 4 MB or smaller.")
    vertices, faces = [], []
    for line in text.splitlines():
        fields = line.partition("#")[0].split()
        if not fields:
            continue
        tag, values = fields[0], fields[1:]
        if tag == "v":
            if len(values) < 3:
                raise ValueError("Each OBJ vertex needs three coordinates.")
            try:
                point = tuple(float(v) for v in values[:3])
            except ValueError as exc:
                raise ValueError("OBJ vertex coordinates must be numbers.") from exc
            if not all(math.isfinite(v) and abs(v) <= 1_000_000 for v in point):
                raise ValueError("OBJ coordinates must be finite and within one million units.")
            vertices.append(point)
        elif tag == "f":
            try:
                indices = [int(value.split("/")[0]) for value in values]
            except ValueError as exc:
                raise ValueError("OBJ faces must reference vertices.") from exc
            indices = [i - 1 if i > 0 else len(vertices) + i for i in indices]
            if len(indices) < 3 or any(i < 0 or i >= len(vertices) for i in indices):
                raise ValueError("An OBJ face references a missing vertex.")
            faces.extend((indices[0], indices[i], indices[i + 1]) for i in range(1, len(indices) - 1))
        elif tag in ("mtllib", "usemtl"):
            raise ValueError("External OBJ materials are unsupported. Export a geometry-only OBJ first.")
        elif tag not in ("vn", "vt", "o", "g", "s"):
            raise ValueError(f"Unsupported OBJ statement: {tag[:30]}.")
        if len(vertices) > 20_000 or len(faces) > 40_000:
            raise ValueError("OBJ imports support up to 20,000 vertices and 40,000 triangles.")
    if not vertices or not faces:
        raise ValueError("The OBJ must contain vertices and faces.")
    low = [min(v[i] for v in vertices) for i in range(3)]
    high = [max(v[i] for v in vertices) for i in range(3)]
    size = [max(0.01, high[i] - low[i]) for i in range(3)]
    if max(size) > 260:
        raise ValueError("Imported assets must be at most 260 metres on each axis.")
    origin = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2]
    normalized = [[(v[i] - origin[i]) / size[i] for i in range(3)] for v in vertices]
    identity = json.dumps([normalized, faces], separators=(",", ":"))
    asset_id = "obj_" + hashlib.sha256(identity.encode()).hexdigest()[:20]
    recipe = {"engine": "p2w-imported-obj", "archetype": "imported_mesh", "label": name,
              "group": "prop", "category": "Imported", "variant": 0, "params": {},
              "materials": {"body": "#aab3c2", "trim": "#78879b", "glass": "#34485e", "glow": "#ffffff"},
              "triangles": len(faces), "custom_mesh": {"vertices": normalized, "faces": faces}}
    return {"id": asset_id, "label": name, "source": "Local OBJ import", "license": license_name,
            "kind": "prop", "category": "Props", "size": size, "recipe": recipe}


def instance(entry: dict[str, Any], position: list[float], rotation: float, object_id: str) -> dict[str, Any]:
    recipe = copy.deepcopy(entry["recipe"])
    more = {name: copy.deepcopy(entry[name]) for name in ("prop_kind", "parts") if entry.get(name)}
    return {"id": object_id, "label": entry["label"], "kind": entry["kind"],
            "category": "Props" if more else entry["category"],
            "position": position, "size": list(entry["size"]), "rotation_y": rotation,
            "color": recipe["materials"]["body"], "accent": recipe["materials"]["trim"], "emissive": 0.1,
            "asset": recipe, "library_asset_id": entry["id"], "detail": "Instance of a project library asset."} | more


def thumbnail(entry: dict[str, Any]) -> str:
    """Render a small isometric SVG from the same mesh used by the viewport."""
    parts = build_asset_parts(entry["recipe"], tuple(entry["size"]))
    triangles = [tri for part in parts for tri in part.triangles]
    if not triangles:
        raise ValueError("This asset has no triangles.")
    def project(v):
        x, y, z = v
        return (x - z, (x + z) * 0.42 - y)
    points = [project(p) for tri in triangles for p in tri[:3]]
    left, right = min(p[0] for p in points), max(p[0] for p in points)
    top, bottom = min(p[1] for p in points), max(p[1] for p in points)
    scale = min(132 / max(0.01, right - left), 88 / max(0.01, bottom - top))
    ox, oy = 80 - (left + right) * scale / 2, 60 - (top + bottom) * scale / 2
    polygons = []
    # Cards are small. Bound SVG complexity so a page of thumbnails stays responsive.
    max_polygons = 600
    if len(triangles) > max_polygons:
        triangles = triangles[::math.ceil(len(triangles) / max_polygons)]
    for a, b, c, color, role in sorted(triangles, key=lambda tri: sum(p[0] + p[2] for p in tri[:3])):
        coords = " ".join(f"{ox + project(p)[0] * scale:.1f},{oy + project(p)[1] * scale:.1f}" for p in (a, b, c))
        u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
        normal = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        length = math.sqrt(sum(n * n for n in normal)) or 1
        light = abs((-0.35 * normal[0] + 0.8 * normal[1] + 0.48 * normal[2]) / length)
        color = shade_color(color, 1 if role == "glow" else 0.62 + 0.55 * light)
        polygons.append(f'<polygon points="{coords}" fill="{color}"/>')
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">'
            '<rect width="160" height="120" rx="10" fill="#233249"/>' + "".join(polygons) + '</svg>')
