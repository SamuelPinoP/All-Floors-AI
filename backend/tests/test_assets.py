"""Milestone 3 tests: detailed procedural asset recipes and export."""

from __future__ import annotations

import json
import random

import pytest
from pydantic import ValidationError

from app.engines.assets import (
    ASSET_ARCHETYPES,
    ASSET_ENGINE,
    decorate_assets,
    _building_recipe,
)
from app.engines.blockout import build_preview
from app.orchestrator.normalize import normalize_blueprint
from app.orchestrator.planner import build_plan, execute_plan
from app.schemas import ArtDirectionSpec, EnvironmentBlueprint, ValidationReport
from app.services.generation import add_placement_checks
from neon_harbor import NEON_HARBOR


def _blueprint(**overrides) -> EnvironmentBlueprint:
    payload = json.loads(json.dumps(NEON_HARBOR))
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
    # Only the studio knows how many triangles a thing is drawn with, so no world claims a number.
    assert all("triangles" not in obj["asset"] for obj in objects)
    assert "asset_triangles" not in preview["stats"]
    assert 1 < preview["assets"]["unique_meshes"] <= len(objects)
    assert preview["assets"]["used_archetypes"] >= 4
    assert sum(preview["assets"]["categories"].values()) == len(objects)


def test_building_heights_choose_multiple_archetypes():
    preview = _preview()
    buildings = [obj for obj in preview["objects"] if obj["kind"] == "building"]
    archetypes = {obj["asset"]["archetype"] for obj in buildings}
    assert buildings
    assert len(archetypes) >= 2, f"expected silhouette variety, got {archetypes}"


def test_vegetation_species_map_to_their_archetypes():
    payload = json.loads(json.dumps(NEON_HARBOR))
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


def test_detailed_mesh_operation_is_executable():
    plan = build_plan(_blueprint())
    assert plan["summary"]["implemented"] == 11
    assert plan["summary"]["deferred"] == 1
    task = next(task for task in plan["tasks"] if task["op"] == "assets.detailed_mesh")
    assert task["implemented"] is True
    assert task["status"] == "planned"
    assert "archetypes" in task["params"]

    preview = _preview()
    executed = execute_plan(plan, preview)
    assert executed["summary"]["executed"] == 11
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


def test_asset_check_reports_archetypes():
    blueprint = _blueprint()
    preview = _preview()
    report = add_placement_checks(
        ValidationReport(ok=True, checks=[], repairs=[], errors=[]), blueprint, preview
    )
    asset_check = next(check for check in report.checks if check.id == "assets_detailed")
    assert asset_check.status == "pass"
    assert f"{preview['assets']['used_archetypes']} archetypes" in asset_check.detail


