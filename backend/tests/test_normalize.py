from app.orchestrator.normalize import normalize_blueprint
from app.schemas import EnvironmentBlueprint


def _valid(raw: dict) -> EnvironmentBlueprint:
    normalized, _ = normalize_blueprint(raw, "Generate a neon city at night.")
    return EnvironmentBlueprint.model_validate(normalized)


def test_unknown_enums_are_repaired_and_recorded():
    blueprint = _valid(
        {
            "name": "Repair Test",
            "theme": "neon cyber city",
            "terrain": {"preset": "tropical island", "size": "1.2 km", "relief": "80 m"},
            "buildings": {"count": "7", "style": "sci-fi"},
            "water": {"sea": True},
        }
    )
    assert blueprint.theme == "cyberpunk"
    assert blueprint.terrain.preset == "island"
    assert blueprint.terrain.size_m == 1200
    assert blueprint.buildings.count == 7
    assert blueprint.buildings.style == "futuristic"


def test_nested_blueprint_is_unwrapped():
    normalized, repairs = normalize_blueprint(
        {"blueprint": {"name": "Wrapped", "theme": "coastal"}},
        "Make a coast.",
    )
    assert normalized["name"] == "Wrapped"
    assert any("unwrapped" in repair for repair in repairs)


def test_unknown_prop_kind_is_ignored():
    blueprint = _valid(
        {
            "name": "Props",
            "props": [{"kind": "streetlight", "count": 5}, {"kind": "spaceship", "count": 2}],
        }
    )
    assert len(blueprint.props) == 1
    assert blueprint.props[0].kind == "streetlight"


def test_props_as_mapping_are_supported():
    blueprint = _valid({"name": "Map", "props": {"streetlight": 4, "vehicle": 3}})
    counts = {prop.kind: prop.count for prop in blueprint.props}
    assert counts == {"streetlight": 4, "vehicle": 3}


def test_plateau_alias_maps_to_plateau():
    blueprint = _valid({"name": "Mesa", "terrain": {"preset": "mesa"}})
    assert blueprint.terrain.preset == "plateau"


def test_no_roads_prompt_keeps_network_none():
    for network in ("none", "grid"):
        normalized, _ = normalize_blueprint(
            {
                "name": "Quiet Valley",
                "buildings": {"count": 1, "style": "residential"},
                "roads": {"network": network, "main_roads": 4},
            },
            "A quiet valley with one research station and no roads or vehicles.",
        )
        assert normalized["roads"]["network"] == "none"
        assert normalized["roads"]["main_roads"] == 0


def test_lake_prompt_enables_lake_water():
    normalized, _ = normalize_blueprint(
        {"name": "Lake", "terrain": {"preset": "lake"}},
        "A calm lake surrounded by hills.",
    )
    assert normalized["water"]["lake"] is True


def test_summary_and_name_have_safe_fallbacks():
    blueprint = _valid({"theme": "industrial"})
    assert blueprint.name
    assert blueprint.summary
    assert blueprint.buildings.count >= 0
    assert blueprint.terrain.seed > 0


def test_blueprint_normalizer_converts_lengths_and_rectangular_footprints():
    normalized, repairs = normalize_blueprint(
        {
            "name": "Measured",
            "terrain": {"size_m": "1.2 km", "relief_m": "100 ft"},
            "buildings": {
                "count": 1,
                "min_height_m": "3 stories",
                "max_height_m": "12 floors",
                "footprint": "20 by 30 ft",
            },
            "roads": {"width_m": "20 ft"},
        },
        "A measured city.",
    )
    blueprint = EnvironmentBlueprint.model_validate(normalized)

    assert blueprint.terrain.size_m == 1200
    assert blueprint.terrain.relief_m == 30.48
    assert blueprint.buildings.min_height_m == 9
    assert blueprint.buildings.max_height_m == 36
    assert blueprint.buildings.footprint_m == 6.096
    assert blueprint.buildings.footprint_depth_m == 9.144
    assert blueprint.roads.width_m == 6.096
    assert not any("could not read" in repair or "clamped" in repair for repair in repairs)


def test_blueprint_normalizer_uses_configured_story_height():
    normalized, _ = normalize_blueprint(
        {"buildings": {"count": 1, "max_height_m": "4 floors"}},
        "A small town.",
        story_height_m=2.5,
    )
    blueprint = EnvironmentBlueprint.model_validate(normalized)
    assert blueprint.buildings.min_height_m == 10
    assert blueprint.buildings.max_height_m == 10


def test_blueprint_normalizer_preserves_zero_terrain_dimensions_for_validation():
    normalized, repairs = normalize_blueprint(
        {"terrain": {"size_m": 0, "relief_m": 0}}, "Generate a landscape."
    )
    assert normalized["terrain"]["size_m"] == 0
    assert normalized["terrain"]["relief_m"] == 0
    assert not any("terrain.size_m:" in repair or "terrain.relief_m:" in repair for repair in repairs)
