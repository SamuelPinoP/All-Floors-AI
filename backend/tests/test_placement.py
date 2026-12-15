from app.engines.blockout import build_preview
from app.orchestrator.validation import validate_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.generation import add_placement_checks


def test_all_buildings_place_on_a_mountainous_island():
    blueprint = EnvironmentBlueprint.model_validate(
        {
            "name": "Steep Isle",
            "theme": "natural",
            "terrain": {
                "preset": "mountainous_island",
                "size_m": 1500,
                "relief_m": 300,
                "water_coverage": 0.38,
                "roughness": 0.7,
                "seed": 20261,
            },
            "buildings": {
                "count": 8,
                "style": "residential",
                "min_height_m": 10,
                "max_height_m": 50,
                "footprint_m": 15,
                "district": "waterfront",
            },
            "roads": {"network": "organic", "width_m": 8, "main_roads": 2},
            "props": [{"kind": "bench", "count": 10}],
            "vegetation": {"species": "pine", "count": 240},
            "water": {"sea": True, "river": True, "lake": True},
            "lighting": {"time_of_day": "day", "weather": "clear", "fog": 0},
        }
    )
    preview = build_preview(blueprint)
    placed = preview["stats"]["by_category"].get("Buildings", 0)
    assert placed == 8, f"only {placed} of 8 buildings were placed"

    report = validate_blueprint(blueprint, [])
    report = add_placement_checks(report, blueprint, preview)
    placement = next(check for check in report.checks if check.id == "placement_buildings")
    assert placement.status == "pass"


def test_steep_building_sites_are_reported():
    blueprint = EnvironmentBlueprint.model_validate(
        {
            "name": "Steep Report",
            "terrain": {"preset": "hills", "size_m": 600, "relief_m": 120, "seed": 5},
            "buildings": {"count": 1},
            "roads": {"network": "none", "main_roads": 0},
            "vegetation": {"count": 0},
            "water": {"sea": False},
        }
    )
    preview = {
        "stats": {"by_category": {"Buildings": 1}},
        "objects": [
            {
                "kind": "building",
                "detail": "4 floors · 12×12 m footprint · steep site, base extended",
            }
        ],
    }
    report = add_placement_checks(validate_blueprint(blueprint, []), blueprint, preview)
    steep_check = next(check for check in report.checks if check.id == "placement_steep")
    assert steep_check.status == "warn"
    assert "1 building sits" in steep_check.detail


def test_organic_roads_respect_main_roads():
    blueprint = EnvironmentBlueprint.model_validate(
        {
            "name": "One Trail",
            "terrain": {"preset": "flat", "size_m": 600, "relief_m": 4, "water_coverage": 0, "seed": 11},
            "buildings": {"count": 0},
            "roads": {"network": "organic", "width_m": 8, "main_roads": 1},
            "props": [],
            "vegetation": {"count": 0},
            "water": {"sea": False, "river": False, "lake": False},
        }
    )
    preview = build_preview(blueprint)
    assert len(preview["roads"]) == 1


def test_mixed_vegetation_uses_multiple_species():
    blueprint = EnvironmentBlueprint.model_validate(
        {
            "name": "Mixed Grove",
            "terrain": {"preset": "flat", "size_m": 600, "relief_m": 4, "water_coverage": 0, "seed": 12},
            "buildings": {"count": 0},
            "roads": {"network": "none", "main_roads": 0},
            "props": [],
            "vegetation": {"species": "mixed", "count": 40},
            "water": {"sea": False, "river": False, "lake": False},
        }
    )
    preview = build_preview(blueprint)
    species = {
        obj["detail"].split(" ", 1)[0]
        for obj in preview["objects"]
        if obj["kind"] == "tree"
    }
    assert len(species) >= 2, f"mixed vegetation produced only {species}"


def test_missing_buildings_are_reported_as_a_warning():
    blueprint = EnvironmentBlueprint.model_validate(
        {
            "name": "Water World",
            "terrain": {"preset": "island", "size_m": 400, "relief_m": 20, "water_coverage": 1.0, "seed": 3},
            "buildings": {"count": 4, "district": "waterfront"},
            "roads": {"network": "none", "main_roads": 0},
            "vegetation": {"count": 0},
            "water": {"sea": True},
        }
    )
    preview = {"stats": {"by_category": {}}}
    report = add_placement_checks(validate_blueprint(blueprint, []), blueprint, preview)
    placement = next(check for check in report.checks if check.id == "placement_buildings")
    assert placement.status == "warn"
    assert "0 of 4" in placement.detail
