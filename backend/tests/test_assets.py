"""Milestone 3 tests: detailed procedural asset recipes and export."""

from __future__ import annotations

import io
import json
import math
import random
import zipfile
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.engines.asset_mesh import build_asset_parts, shade_color
from app.engines.assets import (
    ASSET_ARCHETYPES,
    ASSET_ENGINE,
    build_asset_mesh,
    decorate_assets,
    export_object_zip,
    mesh_to_obj,
    _building_recipe,
)
from app.engines.blockout import build_preview
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.planner import build_plan, execute_plan
from app.sample import SAMPLE_BLUEPRINT
from app.schemas import ArtDirectionSpec, EnvironmentBlueprint, ValidationReport
from app.services.generation import add_placement_checks


def _blueprint(**overrides) -> EnvironmentBlueprint:
    payload = json.loads(json.dumps(SAMPLE_BLUEPRINT))
    payload.update(overrides)
    return EnvironmentBlueprint.model_validate(payload)


def _preview():
    return build_preview(_blueprint())


def test_coastal_low_rise_uses_residential_architecture() -> None:
    bp = _blueprint(theme="coastal", buildings={"count": 8, "style": "futuristic"})
    obj = {"size": [14, 12, 16], "color": "#d8d6d1"}
    art = {"palette": "cinematic", "accent_color": "#4fd8ff", "secondary_color": "#ffd9a1"}
    archetype, params, materials = _building_recipe(bp, obj, random.Random(4), art)
    assert archetype == "parametric_building"
    assert params["roof"] in ("gable", "flat", "hip")
    assert params["style"] in ("classic", "modern")
    assert materials["body"] != materials["glass"]


def test_new_building_details_preserve_saved_recipes_and_requested_bounds() -> None:
    recipe = {
        "archetype": "parametric_building",
        "params": {"style": "modern", "floors": 3, "window_columns": 4, "window_rows": 3,
                   "wall_material": "concrete", "roof": "flat", "door": True},
        "materials": {"body": "#f5f2e9", "trim": "#52677d", "glass": "#17263a", "glow": "#50ddff"},
    }
    old = build_asset_mesh(recipe, (12, 12, 10))
    recipe["params"]["detail_version"] = 2
    new = build_asset_mesh(recipe, (12, 12, 10))
    assert len(new.triangles) > len(old.triangles)
    points = [point for a, b, c, _color, _role in new.triangles for point in (a, b, c)]
    assert all(abs(p[0]) <= 6.11 and 0 <= p[1] <= 12 and abs(p[2]) <= 5.11 for p in points)


@pytest.mark.parametrize("roof,wing", [("flat", False), ("gable", True)])
def test_residential_v3_has_selective_lighting_and_bounded_roof(roof, wing):
    recipe = {
        "archetype": "slab_residential",
        "params": {"floors": 8, "roof": roof, "wing": wing, "seed": 5},
        "materials": {"body": "#d1c6b4", "trim": "#998c80", "glass": "#22374a", "glow": "#ffd499"},
    }
    old_solid, old_glow = build_asset_parts(recipe, (24, 28, 18))
    recipe["params"]["detail_version"] = 3
    solid, glow = build_asset_parts(recipe, (24, 28, 18))
    assert len(solid.triangles) > len(old_solid.triangles)
    assert 0 < len(glow.triangles) < len(old_glow.triangles)
    assert max(p[1] for a, b, c, _, _ in solid.triangles for p in (a, b, c)) <= 28.001
    assert (solid.triangles, glow.triangles) == tuple(
        part.triangles for part in build_asset_parts(recipe, (24, 28, 18))
    )


def test_vehicle_v3_has_separate_headlights_and_grille():
    recipe = {
        "archetype": "vehicle", "params": {"type": "car"},
        "materials": {"body": "#446688", "trim": "#aabbcc", "glass": "#17263a", "glow": "#ffd499"},
    }
    original, old_lights = build_asset_parts(recipe, (2.2, 1.7, 4.8))
    recipe["params"]["detail_version"] = 3
    updated, lights = build_asset_parts(recipe, (2.2, 1.7, 4.8))
    assert len(updated.triangles) > len(original.triangles)
    assert len(lights.triangles) > len(old_lights.triangles)
    assert build_asset_parts(recipe, (2.2, 1.7, 4.8))[0].triangles == updated.triangles


def test_asset_catalog_has_more_than_ten_categories():
    assert len(ASSET_ARCHETYPES) >= 10
    keys = set(ASSET_ARCHETYPES)
    labels = {value[0] for value in ASSET_ARCHETYPES.values()}
    groups = {value[1] for value in ASSET_ARCHETYPES.values()}
    assert {"building", "vegetation", "prop"} <= groups
    assert len(labels) == len(keys)
    assert {"tower_setback", "palm_tree", "vehicle", "streetlight"} <= keys


def test_every_object_gets_a_detailed_asset_recipe():
    preview = _preview()
    assert preview["version"] == 3
    assert preview["generator"] == "terrain-v2 + assets-v1"
    assert preview["assets"]["engine"] == ASSET_ENGINE
    assert preview["objects"]
    for obj in preview["objects"]:
        asset = obj["asset"]
        assert asset["engine"] == ASSET_ENGINE
        assert asset["archetype"] in ASSET_ARCHETYPES
        assert asset["group"] in ("building", "vegetation", "prop")
        assert asset["triangles"] > 0
        assert asset["params"]
        for key in ("body", "trim", "glass", "glow"):
            colour = asset["materials"][key]
            assert colour.startswith("#") and len(colour) == 7
        assert obj["detail"]
        if asset["group"] == "vegetation":
            assert obj["color"] == asset["materials"]["trim"]
        else:
            assert obj["color"] == asset["materials"]["body"]


def test_asset_recipes_and_stats_are_deterministic():
    first = _preview()
    second = _preview()
    assert json.dumps(first["objects"], sort_keys=True) == json.dumps(second["objects"], sort_keys=True)
    assert first["assets"] == second["assets"]
    assert first["stage_ms"]["assets"] >= 0


def test_asset_stats_match_objects():
    preview = _preview()
    objects = preview["objects"]
    signatures: set[str] = set()
    for obj in objects:
        recipe = obj["asset"]
        size = tuple(float(value) for value in obj["size"])
        mesh = build_asset_mesh(recipe, size)  # type: ignore[arg-type]
        assert recipe["triangles"] == len(mesh.triangles), obj["id"]
        signatures.add(repr(mesh.triangles))
    expected = sum(obj["asset"]["triangles"] for obj in objects)
    assert preview["assets"]["triangles"] == expected
    assert preview["stats"]["asset_triangles"] == expected
    assert preview["assets"]["unique_meshes"] == len(signatures)
    assert preview["assets"]["unique_meshes"] <= len(objects)
    assert preview["assets"]["used_archetypes"] >= 4
    assert sum(preview["assets"]["categories"].values()) == len(objects)


def test_building_heights_choose_multiple_archetypes():
    preview = _preview()
    buildings = [obj for obj in preview["objects"] if obj["kind"] == "building"]
    archetypes = {obj["asset"]["archetype"] for obj in buildings}
    assert buildings
    assert len(archetypes) >= 2, f"expected silhouette variety, got {archetypes}"


def test_vegetation_species_map_to_their_archetypes():
    payload = json.loads(json.dumps(SAMPLE_BLUEPRINT))
    payload["vegetation"] = {"species": "palm", "count": 12}
    preview = build_preview(EnvironmentBlueprint.model_validate(payload))
    palms = [obj for obj in preview["objects"] if obj["kind"] == "tree"]
    assert palms
    assert all(obj["asset"]["archetype"] == "palm_tree" for obj in palms)
    assert all("palm" in obj["detail"] for obj in palms)


def test_different_art_palettes_change_materials():
    vivid = build_preview(
        _blueprint(art_direction={"palette": "vivid", "accent_color": "#ff4fd8", "secondary_color": "#4ff0ff"})
    )
    noir = build_preview(
        _blueprint(art_direction={"palette": "noir", "accent_color": "#ff4fd8", "secondary_color": "#4ff0ff"})
    )
    vivid_colours = [obj["color"] for obj in vivid["objects"] if obj["kind"] == "building"]
    noir_colours = [obj["color"] for obj in noir["objects"] if obj["kind"] == "building"]
    assert vivid_colours and noir_colours
    assert vivid_colours != noir_colours
    assert vivid["art"]["palette"] == "vivid"
    assert noir["art"]["palette"] == "noir"


def test_all_archetypes_build_valid_mesh_geometry():
    params = {
        "floors": 8,
        "tiers": 2,
        "segments": 10,
        "bays": 4,
        "crown": "spire",
        "layers": 4,
        "canopy": 5,
        "branches": 5,
        "fronds": 8,
        "lean": 0.1,
        "type": "car",
        "rows": 3,
        "bars": 3,
        "slats": 4,
        "flowers": 5,
        "crossbars": 3,
        "wheels": 4,
        "vents": 2,
        "chimney": True,
        "porch": True,
        "balconies": True,
        "wing": False,
        "roof": "gable",
        "seed": 42,
    }
    materials = {"body": "#445566", "trim": "#88ccff", "glass": "#101722", "glow": "#88ccff"}
    for archetype in ASSET_ARCHETYPES:
        recipe = {"archetype": archetype, "params": dict(params), "materials": materials}
        mesh = build_asset_mesh(recipe, (12.0, 26.0, 12.0))
        assert mesh.triangles, archetype
        assert len(mesh.triangles) >= 20, archetype
        for triangle in mesh.triangles[:200]:
            for point in triangle[:3]:
                assert all(math.isfinite(value) for value in point)


def test_object_export_zip_contains_obj_mtl_and_metadata():
    preview = _preview()
    building = next(obj for obj in preview["objects"] if obj["kind"] == "building")
    project = {"name": "Export Test", "preview": preview}
    content = export_object_zip(project, building["id"])
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        names = set(archive.namelist())
        assert names == {"asset.obj", "asset.mtl", "metadata.json"}
        obj_text = archive.read("asset.obj").decode("utf-8")
        mtl_text = archive.read("asset.mtl").decode("utf-8")
        metadata = json.loads(archive.read("metadata.json").decode("utf-8"))
    assert "mtllib asset.mtl" in obj_text
    assert "usemtl" in obj_text
    assert "vn " in obj_text
    faces = [line for line in obj_text.splitlines() if line.startswith("f ")]
    assert len(faces) == metadata["triangles"] > 20
    assert "newmtl body" in mtl_text
    assert metadata["object_id"] == building["id"]
    assert metadata["archetype"] == building["asset"]["archetype"]
    assert metadata["engine"] == ASSET_ENGINE
    assert metadata["space"].startswith("local")


def test_export_material_groups_match_the_recipe_palette():
    preview = _preview()
    project = {"name": "Material Test", "preview": preview}
    targets = []
    for obj in preview["objects"]:
        if obj["asset"]["archetype"] in {"tower_setback", "streetlight", "broadleaf_tree"}:
            targets.append(obj)
        if len(targets) == 3:
            break
    assert len(targets) == 3

    def kd(mtl_text: str, material: str) -> tuple[float, float, float]:
        lines = mtl_text.splitlines()
        start = lines.index(f"newmtl {material}")
        value = next(line for line in lines[start + 1 :] if line.startswith("Kd "))
        parts = value.split()[1:]
        return float(parts[0]), float(parts[1]), float(parts[2])

    def rgb(hex_colour: str) -> tuple[float, float, float]:
        return tuple(int(hex_colour[index : index + 2], 16) / 255.0 for index in (1, 3, 5))  # type: ignore[return-value]

    for obj in targets:
        content = export_object_zip(project, obj["id"])
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            obj_text = archive.read("asset.obj").decode("utf-8")
            mtl_text = archive.read("asset.mtl").decode("utf-8")
            metadata = json.loads(archive.read("metadata.json").decode("utf-8"))
        used = {line.split()[1] for line in obj_text.splitlines() if line.startswith("usemtl ")}
        defined = {line.split()[1] for line in mtl_text.splitlines() if line.startswith("newmtl ")}
        assert used <= defined, (obj["id"], used, defined)
        assert set(metadata["materials"]) == defined
        body = metadata["materials"]["body"]
        for actual, expected in zip(kd(mtl_text, "body"), rgb(body), strict=True):
            assert abs(actual - expected) < 0.002, (obj["id"], actual, expected)
        assert len(defined) >= 2, (obj["id"], defined)
        assert metadata["groups"] == sorted(defined)


def test_export_rejects_unknown_object_and_blockout_objects():
    preview = _preview()
    project = {"name": "Export Test", "preview": preview}
    with pytest.raises(ValueError, match="not found"):
        export_object_zip(project, "missing")
    stripped = json.loads(json.dumps(preview))
    for obj in stripped["objects"]:
        obj.pop("asset", None)
    with pytest.raises(ValueError, match="no M3 asset data"):
        export_object_zip({"name": "Old", "preview": stripped}, stripped["objects"][0]["id"])


def test_detailed_mesh_operation_is_executable():
    plan = build_plan(_blueprint())
    assert plan["summary"]["implemented"] == 10
    assert plan["summary"]["deferred"] == 1
    task = next(task for task in plan["tasks"] if task["op"] == "assets.detailed_mesh")
    assert task["implemented"] is True
    assert task["status"] == "planned"
    assert "archetypes" in task["params"]

    preview = _preview()
    executed = execute_plan(plan, preview)
    assert executed["summary"]["executed"] == 10
    assert executed["summary"]["deferred"] == 1
    detailed = next(task for task in executed["tasks"] if task["op"] == "assets.detailed_mesh")
    assert detailed["status"] == "done"
    assert detailed["duration_ms"] is not None


def test_art_direction_schema_normalises_and_rejects_colours():
    spec = ArtDirectionSpec(accent_color="#abc", secondary_color="#FFD9A1")
    assert spec.accent_color == "#aabbcc"
    assert spec.secondary_color == "#ffd9a1"
    with pytest.raises(ValidationError):
        ArtDirectionSpec(accent_color="cyan-ish")


def test_normalize_repairs_art_direction():
    normalized, repairs = normalize_blueprint(
        {
            "theme": "cyberpunk",
            "art_direction": {
                "palette": "cyberpunk",
                "accent_color": "pink",
                "secondary_color": "#zzz",
            },
        },
        "neon city at night",
    )
    assert normalized["art_direction"]["palette"] == "neon"
    assert normalized["art_direction"]["accent_color"] == "#ff9fc8"
    assert normalized["art_direction"]["secondary_color"].startswith("#")
    assert any("accent_color" in repair for repair in repairs)
    assert any("secondary_color" in repair for repair in repairs)


def test_shade_color_matches_the_browser_rounding_rule():
    assert shade_color("#88ccff", 0.72) == "#6293b8"
    assert shade_color("#808080", 1.5) == "#c0c0c0"
    assert shade_color("#ffffff", 2.0) == "#ffffff"
    assert shade_color("#000000", 0.5) == "#000000"


def test_recipe_variant_matches_its_seed_for_every_object():
    for obj in _preview()["objects"]:
        asset = obj["asset"]
        assert asset["variant"] == asset["params"]["seed"] % 3, obj["id"]


EXPECTED_PARAMS = {
    "tower_setback": {"floors", "tiers", "crown"},
    "tower_glass": {"floors", "crown"},
    "slab_residential": {"floors", "roof", "wing"},
    "hall_industrial": {"bays", "vents", "chimney"},
    "pavilion": {"chimney"},
    "parametric_building": {
        "style", "floors", "window_columns", "window_rows", "wall_material", "roof", "door",
    },
    "pine_tree": {"layers", "segments"},
    "broadleaf_tree": {"canopy", "branches"},
    "palm_tree": {"fronds", "lean"},
    "dead_tree": {"branches"},
    "shrub": {"detail"},
    "grass_tuft": {"detail"},
    "moss_patch": {"detail"},
    "streetlight": {"banner"},
    "vehicle": {"type"},
    "neon_sign": {"bars"},
    "billboard": {"catwalk"},
    "bench": {"slats"},
    "fence": {"pickets"},
    "planter": {"flowers"},
    "crate": {"braces"},
    "vending_machine": {"rows"},
    "dumpster": {"wheels"},
    "antenna": {"crossbars"},
}


def test_builders_emit_only_parameters_they_use():
    assert set(EXPECTED_PARAMS) == set(ASSET_ARCHETYPES)
    for obj in _preview()["objects"]:
        asset = obj["asset"]
        archetype = asset["archetype"]
        street_detail = archetype in ("slab_residential", "parametric_building") or asset["group"] == "prop"
        versioned = archetype in {"tower_setback", "tower_glass", "parametric_building"} or street_detail
        if versioned:
            assert asset["params"]["detail_version"] == (3 if street_detail else 2)
        metadata = {"seed", "detail_version"} if versioned else {"seed"}
        assert set(asset["params"]) == EXPECTED_PARAMS[archetype] | metadata, (obj["id"], archetype)


@pytest.mark.parametrize(
    ("style", "wall_material", "roof", "door"),
    [
        ("modern", "concrete", "flat", True),
        ("classic", "brick", "gable", True),
        ("industrial", "metal", "shed", True),
        ("futuristic", "glass", "hip", False),
        ("modern", "timber", "flat", False),
    ],
)
def test_parametric_buildings_vary_style_and_stay_within_size(style, wall_material, roof, door):
    size = (14.0, 18.0, 12.0)
    recipe = {
        "archetype": "parametric_building",
        "params": {
            "style": style,
            "floors": 5,
            "window_columns": 4,
            "window_rows": 3,
            "wall_material": wall_material,
            "roof": roof,
            "door": door,
            "seed": 7,
        },
        "materials": {"body": "#f5f2e9", "trim": "#52677d", "glass": "#17263a", "glow": "#50ddff"},
    }
    mesh = build_asset_mesh(recipe, size)
    assert mesh.triangles
    assert mesh.used
    points = [point for a, b, c, _colour, _role in mesh.triangles for point in (a, b, c)]
    assert min(point[0] for point in points) >= -size[0] / 2 - 0.11
    assert max(point[0] for point in points) <= size[0] / 2 + 0.11
    assert min(point[1] for point in points) >= 0
    assert max(point[1] for point in points) <= size[1]
    assert min(point[2] for point in points) >= -size[2] / 2 - 0.11
    assert max(point[2] for point in points) <= size[2] / 2 + 0.11


def test_near_white_accent_lightens_building_walls():
    def mean(hex_colour: str) -> float:
        red, green, blue = (int(hex_colour[index : index + 2], 16) for index in (1, 3, 5))
        return (red + green + blue) / (3 * 255)

    dark = build_preview(
        _blueprint(art_direction={"palette": "cinematic", "accent_color": "#ff4fd8", "secondary_color": "#4ff0ff"})
    )
    light = build_preview(
        _blueprint(art_direction={"palette": "cinematic", "accent_color": "#fffaf0", "secondary_color": "#4ff0ff"})
    )
    dark_walls = [obj["color"] for obj in dark["objects"] if obj["kind"] == "building"]
    light_walls = [obj["color"] for obj in light["objects"] if obj["kind"] == "building"]
    assert dark_walls and light_walls
    assert all(mean(colour) > 0.7 for colour in light_walls)
    assert all(
        mean(light_colour) > mean(dark_colour)
        for light_colour, dark_colour in zip(light_walls, dark_walls, strict=True)
    )


def test_gable_roof_ridge_reaches_both_x_ends():
    size = (12.0, 26.0, 12.0)
    recipe = {
        "archetype": "slab_residential",
        "params": {"floors": 2, "roof": "gable", "wing": False, "seed": 4},
        "materials": {"body": "#445566", "trim": "#88ccff", "glass": "#101722", "glow": "#88ccff"},
    }
    solid, _glow = build_asset_parts(recipe, size)
    ridge_y = size[1] * 1.1
    ridge_x = sorted(
        {
            round(point[0], 4)
            for triangle in solid.triangles
            for point in triangle[:3]
            if abs(point[1] - ridge_y) < 1e-6
        }
    )
    centre = -size[0] * 0.05
    half = size[0] * 0.9 * 1.1 / 2
    assert ridge_x == [round(centre - half, 4), round(centre + half, 4)]


def test_every_archetype_obj_has_valid_indices_and_matching_materials():
    params = {
        "floors": 8, "tiers": 2, "segments": 10, "bays": 4, "crown": "spire", "layers": 4,
        "canopy": 5, "branches": 5, "fronds": 8, "lean": 0.1, "type": "car", "rows": 3,
        "bars": 3, "slats": 4, "flowers": 5, "crossbars": 3, "wheels": 4, "vents": 2,
        "chimney": True, "roof": "gable", "wing": True, "banner": True, "catwalk": True,
        "braces": True, "seed": 42,
    }
    materials = {"body": "#445566", "trim": "#88ccff", "glass": "#101722", "glow": "#88ccff"}
    for archetype in ASSET_ARCHETYPES:
        recipe = {"archetype": archetype, "params": dict(params), "materials": materials}
        mesh = build_asset_mesh(recipe, (12.0, 26.0, 12.0))
        obj_text, mtl_text = mesh_to_obj(mesh, "test", "asset.mtl")
        vertices = [line for line in obj_text.splitlines() if line.startswith("v ")]
        normals = [line for line in obj_text.splitlines() if line.startswith("vn ")]
        faces = [line for line in obj_text.splitlines() if line.startswith("f ")]
        assert len(vertices) == len(mesh.triangles) * 3, archetype
        assert len(normals) == len(mesh.triangles), archetype
        assert len(faces) == len(mesh.triangles), archetype
        assert all(len(line.split()) == 7 for line in vertices), archetype
        seen_positions: list[int] = []
        for face in faces:
            refs = face.split()[1:]
            assert len(refs) == 3, archetype
            for ref in refs:
                position_ref, normal_ref = ref.split("//")
                assert 1 <= int(position_ref) <= len(vertices), (archetype, face)
                assert 1 <= int(normal_ref) <= len(normals), (archetype, face)
                seen_positions.append(int(position_ref))
        assert sorted(seen_positions) == list(range(1, len(vertices) + 1)), archetype
        used = {line.split()[1] for line in obj_text.splitlines() if line.startswith("usemtl ")}
        defined = {line.split()[1] for line in mtl_text.splitlines() if line.startswith("newmtl ")}
        assert used == defined == mesh.used, archetype
        assert used and used <= set(mesh.materials), archetype


def test_steep_site_flag_survives_asset_recipes_and_is_reported():
    blueprint = _blueprint()
    obj = {
        "id": "bld_001",
        "label": "Block 01",
        "kind": "building",
        "category": "Buildings",
        "position": [0.0, 0.0, 0.0],
        "size": [12.0, 24.0, 12.0],
        "rotation_y": 0.0,
        "color": "#1b2130",
        "accent": "#ff4fd8",
        "emissive": 0.8,
        "detail": "7 floors · steep site, base extended",
        "steep_site": True,
    }
    decorate_assets(blueprint, [obj])
    assert "steep site" in obj["detail"]
    assert obj["asset"]["archetype"] in ASSET_ARCHETYPES
    report = add_placement_checks(
        ValidationReport(ok=True, checks=[], repairs=[], errors=[]),
        blueprint,
        {"objects": [obj], "stats": {"by_category": {"Buildings": 1}}, "terrain": {}},
    )
    steep = next(check for check in report.checks if check.id == "placement_steep")
    assert steep.status == "warn"
    assert "1 building sits" in steep.detail


def test_asset_check_reports_exact_export_triangles():
    blueprint = _blueprint()
    preview = _preview()
    report = add_placement_checks(
        ValidationReport(ok=True, checks=[], repairs=[], errors=[]), blueprint, preview
    )
    asset_check = next(check for check in report.checks if check.id == "assets_detailed")
    assert asset_check.status == "pass"
    assert f"{preview['assets']['triangles']:,} exact export triangles" in asset_check.detail
    assert f"{preview['assets']['used_archetypes']} archetypes" in asset_check.detail


def test_saved_m3_samples_match_the_current_asset_builder():
    folder = Path(__file__).resolve().parents[2] / "portfolio" / "sample_projects"
    projects = sorted(folder.glob("m3-*.json"))
    assert [path.name for path in projects] == [
        "m3-alpine-observatory.json",
        "m3-harbor-terraces.json",
        "m3-neon-vertigo.json",
    ]
    assert len(list(folder.glob("m3-*-asset-*.zip"))) == 9
    for path in projects:
        project = json.loads(path.read_text(encoding="utf-8"))
        engine = project["engine"]
        assert engine["kind"] == "llm" and engine["ai"] is True and engine["local"] is True
        assert engine["attempts"] == 1 and engine["fallback_reason"] is None
        preview = project["preview"]
        assert preview["version"] == 3
        total = 0
        signatures: set[str] = set()
        for obj in preview["objects"]:
            recipe = obj["asset"]
            mesh = build_asset_mesh(recipe, tuple(obj["size"]))
            assert recipe["triangles"] == len(mesh.triangles), (path.name, obj["id"])
            total += recipe["triangles"]
            signatures.add(repr(mesh.triangles))
        assert preview["assets"]["triangles"] == preview["stats"]["asset_triangles"] == total
        assert preview["assets"]["unique_meshes"] == len(signatures), path.name
        assert sum(preview["stats"]["by_category"].values()) == len(preview["objects"])
        for zip_path in sorted(folder.glob(f"{path.stem}-asset-*.zip")):
            with zipfile.ZipFile(zip_path) as archive:
                metadata = json.loads(archive.read("metadata.json").decode("utf-8"))
                obj_text = archive.read("asset.obj").decode("utf-8")
                mtl_text = archive.read("asset.mtl").decode("utf-8")
            obj = next(item for item in preview["objects"] if item["id"] == metadata["object_id"])
            assert metadata["archetype"] == obj["asset"]["archetype"]
            assert metadata["triangles"] == obj["asset"]["triangles"]
            faces = [line for line in obj_text.splitlines() if line.startswith("f ")]
            assert len(faces) == metadata["triangles"], zip_path.name
            used = {line.split()[1] for line in obj_text.splitlines() if line.startswith("usemtl ")}
            defined = {line.split()[1] for line in mtl_text.splitlines() if line.startswith("newmtl ")}
            assert used == defined == set(metadata["groups"]), zip_path.name


def test_sample_project_exports_a_detailed_asset(client):
    projects = client.get("/api/projects").json()["projects"]
    project = client.get(f"/api/projects/{projects[0]['id']}").json()
    building = next(obj for obj in project["preview"]["objects"] if obj["kind"] == "building")
    response = client.get(f"/api/projects/{project['id']}/objects/{building['id']}/asset")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    assert "attachment" in response.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert "asset.obj" in archive.namelist()
    assert client.get(f"/api/projects/{project['id']}/objects/missing/asset").status_code == 404
