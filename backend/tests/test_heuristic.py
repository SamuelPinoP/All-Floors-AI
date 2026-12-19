from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint


def test_urban_default_uses_buildable_terrain_without_overriding_requested_landscape() -> None:
    city = heuristic_blueprint("Create a cyberpunk city at night with a river and 12 towers.")
    assert city["terrain"]["preset"] == "flat"
    assert city["terrain"]["relief_m"] <= 8
    hills = heuristic_blueprint("Create a modern city in a mountain valley.")
    assert hills["terrain"]["preset"] == "valley"


def test_cabins_do_not_create_a_grid_across_a_natural_landscape() -> None:
    plan = heuristic_blueprint("Generate an alpine mountain valley at sunrise with a lake and 6 timber cabins.")
    assert plan["roads"]["network"] == "none"
    assert plan["buildings"]["style"] == "residential"


def test_cyberpunk_counts_and_lighting():
    prompt = (
        "Create an 800m x 800m cyberpunk city at night with 12 buildings, a river, "
        "40 streetlights, 12 vehicles and 45 trees."
    )
    bp = EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))
    assert bp.theme == "cyberpunk"
    assert bp.terrain.size_m == 800
    assert bp.buildings.count == 12
    assert bp.water.river is True
    assert bp.lighting.time_of_day == "night"
    assert bp.lighting.neon is True
    assert bp.vegetation.count == 45
    props = {item.kind: item.count for item in bp.props}
    assert props["streetlight"] == 40
    assert props["vehicle"] == 12


def test_island_prompt_maps_to_coast_and_lake():
    prompt = (
        "Generate a mountainous island with a central lake, three rivers, dense pine "
        "forests and a small coastal village."
    )
    bp = EnvironmentBlueprint.model_validate(heuristic_blueprint(prompt))
    assert bp.terrain.preset == "mountainous_island"
    assert bp.water.sea is True
    assert bp.water.lake is True
    assert bp.water.river is True
    assert bp.vegetation.species == "pine"
    assert bp.buildings.count >= 10


def test_plateau_prompt_maps_to_the_plateau_preset():
    bp = EnvironmentBlueprint.model_validate(
        heuristic_blueprint("Generate a dry tableland plateau at dusk with no buildings or roads.")
    )
    assert bp.terrain.preset == "plateau"
    assert bp.buildings.count == 0
    assert bp.roads.network == "none"


def test_natural_prompt_has_no_buildings_or_roads():
    bp = EnvironmentBlueprint.model_validate(
        heuristic_blueprint("Generate a quiet forest valley with 300 trees and no roads.")
    )
    assert bp.buildings.count == 0
    assert bp.roads.network == "none"
    assert bp.vegetation.count == 300


def test_seed_is_reproducible_and_explicit_seed_wins():
    prompt = "Generate a foggy mountain valley with 20 trees. seed 4242"
    first = heuristic_blueprint(prompt)
    second = heuristic_blueprint(prompt)
    assert first == second
    assert first["terrain"]["seed"] == 4242


def test_prompt_without_counts_stays_within_schema():
    bp = EnvironmentBlueprint.model_validate(heuristic_blueprint("Make a city."))
    assert 100 <= bp.terrain.size_m <= 2000
    assert 0 <= bp.buildings.count <= 60
    assert all(0 <= p.count <= 120 for p in bp.props)
