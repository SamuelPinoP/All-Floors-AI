"""Check that the Python export mesh and the browser viewport mesh agree.

The browser draws detailed assets with frontend/src/viewport/assets.ts and the
backend writes OBJ + MTL with backend/app/engines/asset_mesh.py. The two
builders are written in different languages, so they can drift silently. This
check sends every recipe to both builders and compares triangle counts and
vertex digests (position rounded to 1 mm, plus the sRGB vertex colour).

It covers every archetype with the parameter branches used by the recipe
chooser, plus every object in the saved M3 sample projects. Run it after
changing either builder; CI runs it on every pull request.

Usage: python scripts/check_asset_parity.py
Needs Node.js and `npm --prefix frontend ci` (for esbuild and three).
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.engines.asset_mesh import build_asset_parts
from app.engines.assets import ASSET_ARCHETYPES

MATERIALS = {"body": "#445566", "trim": "#88ccff", "glass": "#101722", "glow": "#88ccff"}
SIZE = (12.0, 26.0, 12.0)


def _digest(mesh: Any) -> dict[str, Any] | None:
    if mesh is None or not mesh.triangles:
        return None
    hash_obj = hashlib.sha256()
    count = 0
    bounds = [math.inf, math.inf, math.inf, -math.inf, -math.inf, -math.inf]
    for a, b, c, colour, _role in mesh.triangles:
        for x, y, z in (a, b, c):
            # The browser stores vertex positions as 32-bit floats. Match that
            # before quantising so half-millimetre boundaries agree.
            fx, fy, fz = (struct.unpack("f", struct.pack("f", value))[0] for value in (x, y, z))
            qx = math.floor(fx * 1000 + 0.5)
            qy = math.floor(fy * 1000 + 0.5)
            qz = math.floor(fz * 1000 + 0.5)
            for axis, value in enumerate((qx, qy, qz)):
                bounds[axis] = min(bounds[axis], value)
                bounds[axis + 3] = max(bounds[axis + 3], value)
            hash_obj.update(f"{qx},{qy},{qz}:{colour.lower().lstrip('#')}\n".encode("ascii"))
            count += 1
    return {"triangles": count // 3, "bounds": bounds, "sha256": hash_obj.hexdigest()}


def _case(case_id: str, archetype: str, params: dict[str, Any], size: tuple[float, float, float] = SIZE) -> dict[str, Any]:
    group = ASSET_ARCHETYPES[archetype][1]
    kind = "building" if group == "building" else "tree" if group == "vegetation" else "prop"
    recipe = {
        "engine": "p2w-assets-v1",
        "archetype": archetype,
        "label": ASSET_ARCHETYPES[archetype][0],
        "group": group,
        "category": ASSET_ARCHETYPES[archetype][2],
        "variant": 0,
        "params": params,
        "materials": MATERIALS,
        "triangles": 0,
    }
    object_payload = {
        "id": case_id,
        "label": case_id,
        "kind": kind,
        "category": "Test",
        "position": [0.0, 0.0, 0.0],
        "size": [size[0], size[1], size[2]],
        "rotation_y": 0.0,
        "color": MATERIALS["body"],
        "accent": MATERIALS["trim"],
        "emissive": 0.0,
        "asset": recipe,
    }
    return {"id": case_id, "object": object_payload}


def direct_cases() -> list[dict[str, Any]]:
    cases: list[dict[str, Any]] = []

    def add(archetype: str, params: dict[str, Any], size: tuple[float, float, float] = SIZE) -> None:
        cases.append(_case(f"direct_{len(cases):03d}_{archetype}", archetype, params, size))

    for archetype in ("grass_tuft", "shrub", "moss_patch"):
        for seed in (1, 42):
            add(archetype, {"seed": seed, "detail": 12}, (2.0, 1.0, 2.0))
    add("pine_tree", {"seed": 42, "detail": 12, "layers": 5, "segments": 7})
    add("broadleaf_tree", {"seed": 42, "detail": 12, "branches": 5, "canopy": 8})
    add("tower_setback", {"floors": 20, "tiers": 3, "crown": "spire", "seed": 1})
    add("tower_setback", {"floors": 14, "tiers": 2, "crown": "ring", "seed": 2})
    add("tower_setback", {"floors": 11, "tiers": 2, "crown": "antenna", "seed": 3})
    add("tower_setback", {"floors": 9, "tiers": 3, "crown": "flat", "seed": 4}, (18.0, 70.0, 18.0))
    add("tower_glass", {"floors": 18, "crown": "ring", "seed": 5})
    add("tower_glass", {"floors": 30, "crown": "spire", "seed": 6}, (20.0, 96.0, 20.0))
    add("slab_residential", {"floors": 8, "roof": "flat", "wing": False, "seed": 7})
    add("slab_residential", {"floors": 5, "roof": "gable", "wing": True, "seed": 8})
    add("slab_residential", {"floors": 3, "roof": "flat", "wing": True, "seed": 9})
    add("hall_industrial", {"bays": 4, "vents": 3, "chimney": True, "seed": 10}, (24.0, 14.0, 18.0))
    add("hall_industrial", {"bays": 2, "vents": 2, "chimney": False, "seed": 11}, (16.0, 12.0, 14.0))
    add("pavilion", {"chimney": False, "seed": 12}, (10.0, 8.0, 10.0))
    add("pavilion", {"chimney": True, "seed": 13}, (8.0, 6.0, 8.0))
    add("pine_tree", {"layers": 4, "segments": 7, "seed": 14}, (5.0, 12.0, 5.0))
    add("pine_tree", {"layers": 6, "segments": 9, "seed": 15}, (6.0, 16.0, 6.0))
    add("broadleaf_tree", {"canopy": 5, "branches": 3, "seed": 16}, (8.0, 11.0, 8.0))
    add("broadleaf_tree", {"canopy": 7, "branches": 5, "seed": 17}, (9.0, 13.0, 9.0))
    add("palm_tree", {"fronds": 8, "lean": -0.12, "seed": 18}, (4.5, 11.0, 4.5))
    add("palm_tree", {"fronds": 10, "lean": 0.14, "seed": 19}, (5.0, 13.0, 5.0))
    add("dead_tree", {"branches": 5, "seed": 20}, (4.0, 8.0, 4.0))
    add("dead_tree", {"branches": 7, "seed": 21}, (4.5, 9.0, 4.5))
    add("streetlight", {"banner": False, "seed": 22}, (0.45, 8.0, 0.45))
    add("streetlight", {"banner": True, "seed": 23}, (0.5, 9.0, 0.5))
    add("vehicle", {"type": "car", "seed": 24}, (2.2, 1.7, 4.8))
    add("vehicle", {"type": "van", "seed": 25}, (2.4, 2.4, 5.4))
    add("neon_sign", {"bars": 3, "seed": 26}, (5.0, 2.4, 0.35))
    add("billboard", {"catwalk": True, "seed": 27}, (8.0, 4.0, 0.4))
    add("billboard", {"catwalk": False, "seed": 28}, (8.0, 4.0, 0.4))
    add("bench", {"slats": 4, "seed": 29}, (2.2, 0.9, 0.7))
    add("planter", {"flowers": 5, "seed": 30}, (1.6, 1.0, 1.6))
    add("planter", {"flowers": 7, "seed": 31}, (1.8, 1.2, 1.8))
    add("crate", {"braces": True, "seed": 32}, (1.2, 1.2, 1.2))
    add("crate", {"braces": False, "seed": 33}, (1.0, 1.0, 1.0))
    add("vending_machine", {"rows": 3, "seed": 34}, (1.2, 2.0, 0.9))
    add("dumpster", {"wheels": 2, "seed": 35}, (2.0, 1.4, 1.2))
    add("antenna", {"crossbars": 3, "seed": 36}, (0.6, 7.0, 0.6))
    add("fence", {"pickets": 24, "seed": 44}, (10.0, 1.15, 0.14))
    add("fence", {"pickets": 9, "seed": 45, "detail_version": 3}, (3.6, 1.6, 0.14))
    add("tower_glass", {"floors": 4, "crown": "flat", "seed": 37}, (10.0, 16.0, 10.0))
    add("slab_residential", {"floors": 2, "roof": "gable", "wing": False, "seed": 38}, (12.0, 7.0, 10.0))
    add("slab_residential", {"floors": 12, "roof": "flat", "wing": False, "seed": 41, "detail_version": 3})
    add("slab_residential", {"floors": 5, "roof": "gable", "wing": True, "seed": 42, "detail_version": 3})
    add("parametric_building", {
        "style": "modern", "floors": 3, "window_columns": 4, "window_rows": 3,
        "wall_material": "concrete", "roof": "flat", "door": True, "seed": 39,
    }, (12.0, 12.0, 10.0))
    add("parametric_building", {
        "style": "classic", "floors": 2, "window_columns": 3, "window_rows": 2,
        "wall_material": "brick", "roof": "gable", "door": True, "seed": 40,
    }, (14.0, 8.0, 12.0))
    add("parametric_building", {
        "style": "industrial", "floors": 4, "window_columns": 5, "window_rows": 3,
        "wall_material": "metal", "roof": "shed", "door": True, "seed": 41,
    }, (18.0, 16.0, 12.0))
    add("parametric_building", {
        "style": "futuristic", "floors": 6, "window_columns": 4, "window_rows": 5,
        "wall_material": "glass", "roof": "hip", "door": False, "seed": 42,
    }, (16.0, 22.0, 14.0))
    add("parametric_building", {
        "style": "modern", "floors": 3, "window_columns": 4, "window_rows": 2,
        "wall_material": "timber", "roof": "flat", "door": False, "seed": 43,
    }, (10.0, 10.0, 9.0))
    add("tower_setback", {"floors": 15, "tiers": 3, "crown": "spire", "detail_version": 2})
    add("tower_glass", {"floors": 12, "detail_version": 2})
    add("parametric_building", {
        "style": "modern", "floors": 3, "window_columns": 4, "window_rows": 3,
        "wall_material": "concrete", "roof": "flat", "door": True, "detail_version": 2,
    }, (12.0, 12.0, 10.0))
    add("parametric_building", {
        "style": "classic", "floors": 2, "window_columns": 3, "window_rows": 2,
        "wall_material": "concrete", "roof": "hip", "door": True, "detail_version": 2,
    }, (14.0, 8.0, 12.0))
    for style, roof, seed in (("modern", "flat", 6), ("classic", "gable", 7), ("industrial", "shed", 8)):
        add("parametric_building", {
            "style": style, "floors": 4, "window_columns": 4, "window_rows": 4,
            "wall_material": "concrete", "roof": roof, "door": True, "detail_version": 3, "seed": seed,
        }, (14.0, 14.0, 12.0))
    for archetype, (_, group, _) in ASSET_ARCHETYPES.items():
        if group == "prop":
            add(archetype, {"detail_version": 3, "seed": 9}, (3.0, 4.0, 2.0))
    return cases


def sample_cases() -> list[dict[str, Any]]:
    cases: list[dict[str, Any]] = []
    for path in sorted((ROOT / "portfolio" / "sample_projects").glob("m3-*.json")):
        project = json.loads(path.read_text(encoding="utf-8"))
        for obj in (project.get("preview") or {}).get("objects") or []:
            if obj.get("asset"):
                cases.append({"id": f"sample_{len(cases):04d}_{path.stem}_{obj['id']}", "object": obj})
    return cases


def main() -> int:
    cases = direct_cases() + sample_cases()
    if not cases:
        print("No parity cases were built.", file=sys.stderr)
        return 1
    payload = json.dumps([{"id": case["id"], "object": case["object"]} for case in cases])
    try:
        completed = subprocess.run(
            ["node", str(ROOT / "scripts" / "asset_parity.mjs")],
            input=payload,
            text=True,
            capture_output=True,
            cwd=ROOT,
            check=False,
        )
    except FileNotFoundError:
        print("Node.js is needed for the asset parity check. Install Node.js 20 or newer.", file=sys.stderr)
        return 1
    if completed.returncode != 0:
        print("The browser builder script failed:\n" + (completed.stderr or completed.stdout)[-4000:], file=sys.stderr)
        return 1
    browser = json.loads(completed.stdout)["results"]

    failures: list[str] = []
    for case in cases:
        obj = case["object"]
        recipe = obj["asset"]
        size = (float(obj["size"][0]), float(obj["size"][1]), float(obj["size"][2]))
        solid, glow = build_asset_parts(recipe, size)
        for part_name, mesh in (("solid", solid), ("glow", glow)):
            expected = _digest(mesh)
            actual = browser[case["id"]][part_name]
            if expected != actual:
                failures.append(
                    f"{case['id']} [{part_name}]: python={expected} browser={actual}"
                )
    if failures:
        print(f"Asset parity check FAILED: {len(failures)} of {len(cases) * 2} meshes differ.\n")
        for line in failures[:20]:
            print("  - " + line)
        if len(failures) > 20:
            print(f"  ... and {len(failures) - 20} more")
        return 1
    archetypes = sorted({case["object"]["asset"]["archetype"] for case in cases})
    print(
        f"Asset parity check passed: {len(cases)} objects, {len(cases) * 2} meshes, "
        f"{len(archetypes)} archetypes; Python export and browser builders match."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
