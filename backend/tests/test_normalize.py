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
