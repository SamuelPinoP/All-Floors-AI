"""Detailed procedural asset engine (Milestone 3).

The validated blueprint still decides *what* exists and where. This module gives
every scene object a compact asset recipe: an archetype, a variant, parametric
detail (floors, bays, canopy layers, wheels, fronds) and a material palette.
The browser builds the real-time meshes from that recipe. The backend builds
the same mesh from the same recipe (see asset_mesh.py) as a portable OBJ + MTL
ZIP for per-object export.

No image models and no external mesh libraries are used. Geometry is generated
from primitives with pure Python and is deterministic for the object seed.
"""

from __future__ import annotations

import colorsys
import io
import json
import math
import random
import zipfile
from typing import Any

from app.engines.asset_mesh import (
    MeshData,
    build_asset_mesh,
    clamp,
    hex_to_rgb,
    mix_color,
    rgb_to_hex,
)
from app.schemas import EnvironmentBlueprint
from app.services.materials import projected_uv, texture_bytes

ASSET_ENGINE = "p2w-assets-v1"

# key -> (label, group, category)
ASSET_ARCHETYPES: dict[str, tuple[str, str, str]] = {
    # Buildings
    "tower_setback": ("Tiered tower", "building", "High-rise"),
    "tower_glass": ("Curtain-wall tower", "building", "High-rise"),
    "slab_residential": ("Balcony residence", "building", "Residential"),
    "hall_industrial": ("Industrial hall", "building", "Industrial"),
    "pavilion": ("Pitched pavilion", "building", "Low-rise"),
    "parametric_building": ("Parametric building", "building", "Custom"),
    # Vegetation
    "pine_tree": ("Layered pine", "vegetation", "Conifer"),
    "broadleaf_tree": ("Branching broadleaf", "vegetation", "Broadleaf"),
    "palm_tree": ("Fanned palm", "vegetation", "Palm"),
    "dead_tree": ("Bare snag", "vegetation", "Deadwood"),
    "shrub": ("Low shrub", "vegetation", "Shrub"),
    "grass_tuft": ("Grass tuft", "vegetation", "Grass"),
    "moss_patch": ("Moss patch", "vegetation", "Moss"),
    # Props
    "streetlight": ("Streetlight", "prop", "Street furniture"),
    "vehicle": ("Road vehicle", "prop", "Vehicle"),
    "neon_sign": ("Neon sign", "prop", "Signage"),
    "billboard": ("Billboard", "prop", "Signage"),
    "bench": ("Park bench", "prop", "Street furniture"),
    "planter": ("Planted planter", "prop", "Street furniture"),
    "crate": ("Timber crate", "prop", "Utility"),
    "vending_machine": ("Vending machine", "prop", "Utility"),
    "dumpster": ("Waste dumpster", "prop", "Utility"),
    "antenna": ("Antenna mast", "prop", "Utility"),
    "fence": ("Picket fence", "prop", "Garden"),
}

PALETTE_MODIFIERS: dict[str, tuple[float, float, float]] = {
    # saturation, lightness, grey mix
    "cinematic": (1.02, 0.98, 0.02),
    "vivid": (1.34, 1.03, 0.0),
    "muted": (0.64, 0.98, 0.14),
    "noir": (0.08, 0.92, 0.3),
    "neon": (1.5, 1.04, 0.0),
    "pastel": (0.78, 1.27, 0.12),
}

STYLE_BODY = {
    "futuristic": ["#2b3548", "#323d53", "#243043"],
    "cyberpunk": ["#1b2130", "#242a3d", "#151a27"],
    "industrial": ["#3a3733", "#453f38", "#2f2d2a"],
    "modular": ["#3b4249", "#464e56", "#333a41"],
    "residential": ["#464a52", "#51555d", "#3c4048"],
    "brutalist": ["#5b6068", "#666b73", "#50555c"],
}
STYLE_ACCENT = {
    "futuristic": ["#4fd8ff", "#78e6ff", "#3fb9ff"],
    "cyberpunk": ["#ff4fd8", "#4ff0ff", "#ffb84f"],
    "industrial": ["#ffb347", "#e08a3c", "#d9d2c5"],
    "modular": ["#74e0b0", "#8fe3c0", "#e8e2d4"],
    "residential": ["#ffd166", "#ffe0a3", "#ff9f68"],
    "brutalist": ["#c9d6e8", "#aebdd0", "#e6edf5"],
}
THEME_ACCENT = {
    "cyberpunk": "#ff4fd8",
    "coastal": "#4fd8ff",
    "natural": "#8fe0c0",
    "industrial": "#ffb347",
    "fantasy": "#b9a5ff",
    "modern": "#7fe8ff",
    "post_apocalyptic": "#e08a3c",
}


# --------------------------------------------------------------------- colours
def style_color(value: str, palette: str) -> str:
    red, green, blue = hex_to_rgb(value)
    saturation, lightness, grey = PALETTE_MODIFIERS.get(palette, PALETTE_MODIFIERS["cinematic"])
    hue, light, sat = colorsys.rgb_to_hls(red, green, blue)
    light = clamp(light * lightness, 0.03, 0.95)
    sat = clamp(sat * saturation, 0.0, 1.0)
    red, green, blue = colorsys.hls_to_rgb(hue, light, sat)
    red = red * (1.0 - grey) + 0.62 * grey
    green = green * (1.0 - grey) + 0.62 * grey
    blue = blue * (1.0 - grey) + 0.64 * grey
    return rgb_to_hex((red, green, blue))


def _rng(seed: int, stage: str) -> random.Random:
    return random.Random(f"{seed}:{stage}")


# --------------------------------------------------------------- recipes
def _building_recipe(
    bp: EnvironmentBlueprint, obj: dict[str, Any], rng: random.Random, art: dict[str, str]
) -> tuple[str, dict[str, Any], dict[str, str]]:
    spec = bp.buildings
    height = float(obj["size"][1])
    width, depth = float(obj["size"][0]), float(obj["size"][2])
    style = spec.style
    coastal = bp.theme == "coastal" or (bp.theme == "modern" and bp.terrain.preset == "coastal")
    if height <= 30 and (coastal or style == "residential"):
        seed = rng.randrange(100000)
        palette = ["#e4cba5", "#e9dfc8", "#c98d78", "#d8b3a1", "#b7c6b8"]
        obj["color"] = style_color(palette[seed % len(palette)], art["palette"])
        roof = ("gable", "flat", "hip")[seed % 3]
        archetype, params, materials = _parametric_building_recipe(
            obj, {"style": "modern" if roof == "flat" else "classic", "roof": roof,
                  "wall_material": "concrete", "seed": seed}, rng, art,
        )
        materials["trim"] = style_color(("#a9664e", "#9c8270", "#b57959")[seed % 3], art["palette"])
        materials["glass"] = mix_color("#487c89", materials["trim"], 0.12)
        materials["glow"] = "#ffd59a"
        obj["accent"] = materials["trim"]
        return archetype, params, materials
    if style == "industrial":
        archetype = "hall_industrial" if height >= 12 and max(width, depth) >= 14 else "pavilion"
    elif style == "residential":
        # A lone low-rise building is a station or house, not an apartment slab.
        archetype = (
            "pavilion" if spec.count <= 2 and height < 24 else ("slab_residential" if height >= 7 else "pavilion")
        )
    elif style == "brutalist":
        archetype = "tower_setback" if height >= 34 else "slab_residential"
    elif height < 15 and max(width, depth) < 17:
        archetype = "pavilion"
    elif height < 42:
        archetype = rng.choice(["slab_residential", "tower_glass", "tower_setback"])
    else:
        archetype = rng.choice(["tower_setback", "tower_glass"])
    seed = rng.randrange(100000)
    variant = seed % 3
    floors = max(2, min(60, int(round(height / 3.2))))
    bays = max(3, min(10, int(round(max(width, depth) / 4.0))))
    palette = art["palette"]
    bodies = STYLE_BODY.get(style, STYLE_BODY["futuristic"])
    accents = STYLE_ACCENT.get(style, STYLE_ACCENT["futuristic"])
    body = style_color(bodies[(floors + variant) % len(bodies)], palette)
    # A white or near-white accent (either slot) means the brief wants light walls.
    if any(sum(hex_to_rgb(value)) / 3 > 0.9 for value in (art["accent_color"], art["secondary_color"])):
        body = mix_color(body, "#f2ede4", 0.78)
    accent_base = art["accent_color"] if variant != 1 else art["secondary_color"]
    trim = mix_color(style_color(accents[(floors + variant) % len(accents)], palette), accent_base, 0.55)
    glass = mix_color("#101722", trim, 0.22)
    params: dict[str, Any] = {"seed": seed}
    label = ASSET_ARCHETYPES[archetype][0]
    if archetype == "tower_setback":
        params["floors"] = floors
        params["tiers"] = 3 if height > 55 else 2
        params["crown"] = rng.choice(["spire", "ring", "antenna", "flat"])
        detail = f"{floors} floors · {bays} bays · {params['tiers']} setbacks · {params['crown']} crown"
    elif archetype == "tower_glass":
        params["floors"] = floors
        params["crown"] = rng.choice(["ring", "spire", "flat"])
        detail = f"{floors} floors · curtain-wall strips · corner fins"
    elif archetype == "slab_residential":
        params["floors"] = floors
        params["roof"] = rng.choice(["flat", "gable"])
        params["wing"] = variant % 2 == 1
        detail = f"{floors} floors · balconies · {params['roof']} roof"
    elif archetype == "hall_industrial":
        params["bays"] = max(2, min(6, int(round(max(width, depth) / 8.0))))
        params["vents"] = 2 + variant
        params["chimney"] = variant != 0
        detail = f"{params['bays']} structural bays · {params['vents']} roof vents · gabled hall"
    else:
        params["chimney"] = variant == 2
        detail = "gabled pavilion · porch · detailed windows"
    materials = {"body": body, "trim": trim, "glass": glass, "glow": trim}
    obj["color"] = body
    obj["accent"] = trim
    obj["detail"] = f"{label} · {detail}"
    return archetype, params, materials


def _parametric_building_recipe(
    obj: dict[str, Any],
    request: dict[str, Any],
    rng: random.Random,
    art: dict[str, str],
) -> tuple[str, dict[str, Any], dict[str, str]]:
    """Build the editable, user-directed recipe for a newly added building."""
    style = str(request.get("style") or "modern")
    height = float(obj["size"][1])
    width = float(obj["size"][0])
    floors = int(request.get("floors") or max(1, round(height / 3.0)))
    floors = max(1, min(80, floors))
    grid = request.get("window_grid")
    if isinstance(grid, (list, tuple)) and len(grid) == 2:
        columns, rows = int(grid[0]), int(grid[1])
    else:
        columns, rows = max(1, min(16, round(width / 4.0))), floors
    columns = max(1, min(16, columns))
    rows = max(1, min(16, rows))
    wall_material = str(request.get("wall_material") or "concrete")
    roof = str(request.get("roof") or {
        "classic": "gable", "industrial": "shed", "modern": "flat", "futuristic": "flat"
    }.get(style, "flat"))
    door = request.get("door") is not False
    seed = request.get("seed")
    if isinstance(seed, bool) or not isinstance(seed, int):
        seed = rng.randrange(100000)
    style_key = {
        "classic": "residential", "modern": "futuristic",
        "industrial": "industrial", "futuristic": "cyberpunk",
    }.get(style, "futuristic")
    accents = STYLE_ACCENT[style_key]
    trim = style_color(accents[seed % len(accents)], art["palette"])
    if style == "futuristic":
        trim = mix_color(trim, art["accent_color"], 0.48)
    body = str(obj.get("color") or "#d8d6d1").lower()
    glass = mix_color("#101722", trim, 0.2)
    params = {
        "style": style,
        "floors": floors,
        "window_columns": columns,
        "window_rows": rows,
        "wall_material": wall_material,
        "roof": roof,
        "door": door,
        "seed": seed,
    }
    detail = (
        f"{style.title()} Â· {floors} floors Â· {wall_material} walls Â· "
        f"{columns}Ã—{rows} window grid Â· {roof} roof"
    )
    obj["detail"] = detail + (" Â· entrance" if door else "")
    return "parametric_building", params, {
        "body": body,
        "trim": trim,
        "glass": glass,
        "glow": art["accent_color"],
    }


def _vegetation_recipe(
    obj: dict[str, Any], rng: random.Random, art: dict[str, str]
) -> tuple[str, dict[str, Any], dict[str, str]]:
    species = str(obj.get("species") or "mixed")
    if species == "mixed":
        species = rng.choice(["pine", "broadleaf", "palm"])
    archetype = {
        "pine": "pine_tree",
        "broadleaf": "broadleaf_tree",
        "palm": "palm_tree",
        "dead": "dead_tree",
        "shrub": "shrub",
    }.get(species, "broadleaf_tree")
    seed = rng.randrange(100000)
    variant = seed % 3
    green = style_color(str(obj["color"]), "cinematic")
    if art["palette"] != "cinematic":
        green = style_color(green, art["palette"])
    if species == "pine":
        green = mix_color(green, "#7fa86a", 0.3)
    elif species == "broadleaf":
        green = mix_color(green, "#6f9a5a", 0.22)
    elif species == "palm":
        green = mix_color(green, "#8fbf5a", 0.4)
    params: dict[str, Any] = {"seed": seed}
    label = ASSET_ARCHETYPES[archetype][0]
    if archetype == "pine_tree":
        params["layers"] = 4 + variant
        params["segments"] = 7 + variant
        detail = f"{params['layers']} canopy layers · tapered trunk"
    elif archetype == "broadleaf_tree":
        params["canopy"] = 5 + variant
        params["branches"] = 3 + variant
        detail = f"{params['canopy']} canopy clusters · branching trunk"
    elif archetype == "palm_tree":
        params["fronds"] = 8 + variant
        params["lean"] = round(rng.uniform(-0.16, 0.16), 3)
        detail = f"{params['fronds']} fronds · curved trunk"
    elif archetype == "shrub":
        params["detail"] = 8 + variant * 4
        detail = "low and dry"
    else:
        params["branches"] = 5 + variant
        detail = f"{params['branches']} bare limbs · weathered trunk"
    materials = {"body": "#4a3628", "trim": green, "glass": green, "glow": green}
    obj["color"] = green
    obj["accent"] = green
    obj["detail"] = f"{species} · {label} · {detail}"
    return archetype, params, materials


def _prop_recipe(
    obj: dict[str, Any], rng: random.Random, art: dict[str, str]
) -> tuple[str, dict[str, Any], dict[str, str]]:
    kind = str(obj.get("prop_kind") or obj.get("kind"))
    archetype = {
        "streetlight": "streetlight",
        "vehicle": "vehicle",
        "neon_sign": "neon_sign",
        "sign": "neon_sign",
        "billboard": "billboard",
        "bench": "bench",
        "planter": "planter",
        "crate": "crate",
        "vending_machine": "vending_machine",
        "dumpster": "dumpster",
        "antenna": "antenna",
        "fence": "fence",
        "prop": "crate",
    }.get(kind, "crate")
    seed = rng.randrange(100000)
    variant = seed % 3
    palette = art["palette"]
    body = style_color(str(obj["color"]), palette)
    trim = mix_color(style_color(str(obj["accent"]), palette), art["accent_color"], 0.55)
    glow = mix_color(trim, art["secondary_color"], 0.35)
    params: dict[str, Any] = {"seed": seed}
    label = ASSET_ARCHETYPES[archetype][0]
    if archetype == "vehicle":
        params["type"] = "van" if variant == 1 else "car"
        detail = f"{params['type']} · 4 wheels · lights"
    elif archetype == "streetlight":
        params["banner"] = variant == 2
        detail = "tapered pole · arm · luminaire"
    elif archetype == "neon_sign":
        params["bars"] = 3
        detail = "framed panel · 3 neon bars"
    elif archetype == "billboard":
        params["catwalk"] = True
        detail = "posts · lit panel · catwalk"
    elif archetype == "bench":
        params["slats"] = 4
        detail = "slatted seat and back · metal legs"
    elif archetype == "planter":
        params["flowers"] = 5 + variant
        detail = "planter box · foliage · flowers"
    elif archetype == "crate":
        params["braces"] = True
        detail = "edge beams · diagonal brace"
    elif archetype == "vending_machine":
        params["rows"] = 3
        detail = "lit product rows · control panel"
    elif archetype == "dumpster":
        params["wheels"] = 2
        detail = "sloped lid · wheels · handles"
    elif archetype == "antenna":
        params["crossbars"] = 3
        detail = "lattice mast · crossbars · dish"
    elif archetype == "fence":
        params["pickets"] = max(2, round(float(obj["size"][0]) / 0.42))
        trim = body  # painted wood, not the scene's accent
        detail = "posts · two rails · pickets"
    else:
        detail = "detailed street furniture"
    obj["color"] = body
    obj["accent"] = trim
    obj["detail"] = f"{label} · {detail}"
    materials = {"body": body, "trim": trim, "glass": "#101722", "glow": glow}
    return archetype, params, materials


def _art_dict(bp: EnvironmentBlueprint) -> dict[str, str]:
    art = getattr(bp, "art_direction", None)
    palette = getattr(art, "palette", "cinematic")
    theme = bp.theme
    return {
        "palette": palette,
        "accent_color": getattr(art, "accent_color", THEME_ACCENT.get(theme, "#7fe8ff")),
        "secondary_color": getattr(art, "secondary_color", "#ffd9a1"),
    }


def decorate_assets(bp: EnvironmentBlueprint, objects: list[dict[str, Any]]) -> dict[str, Any]:
    """Attach a deterministic detailed-asset recipe to every scene object."""
    art = _art_dict(bp)
    used: dict[str, int] = {}
    total = 0
    unique: set[str] = set()
    for obj in objects:
        rng = _rng(int(bp.terrain.seed), f"asset:{obj['id']}")
        steep_note = bool(obj.get("steep_site")) or "steep site" in str(obj.get("detail") or "")
        building_request = obj.pop("_building_request", None)
        if obj["kind"] == "building" and isinstance(building_request, dict):
            archetype, params, materials = _parametric_building_recipe(
                obj, building_request, rng, art
            )
        elif obj["kind"] == "building":
            archetype, params, materials = _building_recipe(bp, obj, rng, art)
        elif obj["kind"] == "tree":
            archetype, params, materials = _vegetation_recipe(obj, rng, art)
        else:
            archetype, params, materials = _prop_recipe(obj, rng, art)
        label, group, category = ASSET_ARCHETYPES[archetype]
        if archetype in ("slab_residential", "parametric_building") or group == "prop":
            params["detail_version"] = 3
        elif archetype in ("tower_setback", "tower_glass"):
            params["detail_version"] = 2
        if steep_note and "steep site" not in str(obj.get("detail") or ""):
            obj["detail"] = f"{obj.get('detail', '')} · steep site, base extended"
        size = (float(obj["size"][0]), float(obj["size"][1]), float(obj["size"][2]))
        triangles = len(
            build_asset_mesh({"archetype": archetype, "params": params, "materials": materials}, size).triangles
        )
        obj["asset"] = {
            "engine": ASSET_ENGINE,
            "archetype": archetype,
            "label": label,
            "group": group,
            "category": category,
            "variant": int(params.get("seed", 0)) % 3,
            "params": params,
            "materials": materials,
            "triangles": triangles,
        }
        used[archetype] = used.get(archetype, 0) + 1
        total += triangles
        geometry_params = {key: value for key, value in params.items() if key != "seed"}
        unique.add(
            json.dumps(
                [archetype, [round(float(value), 3) for value in obj["size"]], geometry_params, materials],
                sort_keys=True,
            )
        )
    categories: dict[str, int] = {}
    for obj in objects:
        group = obj.get("asset", {}).get("group", "prop")
        categories[group] = categories.get(group, 0) + 1
    return {
        "engine": ASSET_ENGINE,
        "archetypes": len(ASSET_ARCHETYPES),
        "used_archetypes": len(used),
        "unique_meshes": len(unique),
        "triangles": total,
        "categories": categories,
        "counts": dict(sorted(used.items())),
        "export": "per-object OBJ + MTL ZIP",
        "render": "merged vertex-colour geometry with a glow pass",
    }


def _normal(
    a: tuple[float, float, float], b: tuple[float, float, float], c: tuple[float, float, float]
) -> tuple[float, float, float]:
    ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
    nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
    length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    return nx / length, ny / length, nz / length


def mesh_to_obj(mesh: MeshData, name: str, mtl_name: str, material_settings: dict | None = None,
                size: tuple[float, float, float] = (1, 1, 1)) -> tuple[str, str]:
    """Write a portable OBJ and MTL with one material group per surface type."""
    lines = [
        f"# {ASSET_ENGINE} · All Floors AI",
        f"# object: {name}",
        f"mtllib {mtl_name}",
        f"o {name}",
    ]
    groups: dict[
        str, list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float], str]]
    ] = {}
    for a, b, c, color, material in mesh.triangles:
        groups.setdefault(material, []).append((a, b, c, color))
    vertex = 0
    normal_index = 0
    vertex_lines: list[str] = []
    face_lines: list[str] = []
    for material, triangles in groups.items():
        face_lines.append(f"usemtl {material}")
        for a, b, c, color in triangles:
            normal = _normal(a, b, c)
            for point in (a, b, c):
                vertex += 1
                vertex_lines.append(
                    f"v {point[0]:.4f} {point[1]:.4f} {point[2]:.4f} "
                    f"{hex_to_rgb(color)[0]:.3f} {hex_to_rgb(color)[1]:.3f} {hex_to_rgb(color)[2]:.3f}"
                )
                if material_settings:
                    u, v = projected_uv(point, normal, size, material_settings)
                    vertex_lines.append(f"vt {u:.6f} {v:.6f}")
            normal_index += 1
            vertex_lines.append(f"vn {normal[0]:.4f} {normal[1]:.4f} {normal[2]:.4f}")
            faces = (f"{i}/{i}/{normal_index}" if material_settings else f"{i}//{normal_index}"
                     for i in range(vertex - 2, vertex + 1))
            face_lines.append("f " + " ".join(faces))
    lines.extend(vertex_lines)
    lines.extend(face_lines)
    mtl = [f"# {ASSET_ENGINE} materials for {name}"]
    for material in sorted(mesh.used):
        override = material_settings if material != "glow" else None
        color = override["base_color"] if override else mesh.materials.get(material, "#8a8f98")
        r, g, b = hex_to_rgb(color)
        mtl.extend(
            [
                f"newmtl {material}",
                f"Kd {r:.4f} {g:.4f} {b:.4f}",
                "Ka 0.05 0.05 0.05",
                "Ks 0.22 0.22 0.22",
                "Ns 48.0",
                "d 1.0",
                "illum 2",
                f"Ke {r * 0.5 if material == 'glow' else 0:.4f} {g * 0.5 if material == 'glow' else 0:.4f} "
                f"{b * 0.5 if material == 'glow' else 0:.4f}",
            ]
        )
        if override:
            roughness = override["roughness"]
            mtl.extend((f"Pr {roughness:.4f}", f"Pm {override['metalness']:.4f}", f"d {override['opacity']:.4f}"))
            names = {"base_color": "map_Kd", "roughness": "map_Pr", "metalness": "map_Pm",
                     "normal": "norm", "opacity": "map_d"}
            for channel in override.get("maps") or {}:
                mtl.append(f"{names[channel]} {channel}.png")
    return "\n".join(lines) + "\n", "\n".join(mtl) + "\n"


def export_object_zip(project: dict[str, Any], object_id: str) -> bytes:
    """Return a ZIP with asset.obj, asset.mtl and metadata.json."""
    preview = project.get("preview") or {}
    objects = preview.get("objects") or []
    if not objects:
        raise ValueError("This project has no preview. Generate or rebuild it first.")
    obj = next((item for item in objects if item.get("id") == object_id), None)
    if obj is None:
        raise ValueError("Object not found in this project.")
    recipe = obj.get("asset")
    if not recipe or not recipe.get("archetype"):
        raise ValueError("This object has no M3 asset data. Rebuild the project to add detailed assets.")
    size = tuple(float(value) for value in obj.get("size", [1, 1, 1]))
    mesh = build_asset_mesh(recipe, size)  # type: ignore[arg-type]
    material = obj.get("material")
    obj_text, mtl_text = mesh_to_obj(mesh, object_id, "asset.mtl", material, size)
    metadata = {
        "engine": ASSET_ENGINE,
        "project": project.get("name"),
        "object_id": object_id,
        "label": obj.get("label"),
        "archetype": recipe.get("archetype"),
        "variant": recipe.get("variant"),
        "params": recipe.get("params"),
        "materials": {role: mesh.materials[role] for role in sorted(mesh.used)},
        "size_m": list(size),
        "position": obj.get("position"),
        "rotation_y": obj.get("rotation_y"),
        "triangles": len(mesh.triangles),
        "vertices": len(mesh.triangles) * 3,
        "groups": sorted(mesh.used),
        "space": "local, Y-up, base at y=0; OBJ uses the same axes",
        "note": (
            "Exported from the same deterministic asset recipe the viewport uses. "
            "The browser builds the real-time mesh; this OBJ is the portable mesh."
        ),
    }
    if material:
        metadata["material"] = {key: value for key, value in material.items() if key != "maps"}
        metadata["texture_color_spaces"] = {
            channel: "sRGB" if channel == "base_color" else "linear" for channel in material.get("maps", {})
        }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("asset.obj", obj_text)
        archive.writestr("asset.mtl", mtl_text)
        archive.writestr("metadata.json", json.dumps(metadata, indent=2))
        for channel, data in (material or {}).get("maps", {}).items():
            archive.writestr(f"{channel}.png", texture_bytes(data))
    return buffer.getvalue()
