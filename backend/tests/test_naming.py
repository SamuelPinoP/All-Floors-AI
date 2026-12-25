"""Names and descriptions of worlds planned without the local AI."""

from __future__ import annotations

from app.orchestrator.heuristic import heuristic_blueprint

VILLAGE = "Create a small village in green hills on a clear day with 8 cottages, a lake and a road."


def test_other_words_give_another_name_and_the_same_words_the_same():
    names = {heuristic_blueprint(f"A quiet lake with {count} pine trees")["name"] for count in range(20, 40)}
    assert len(names) > 8
    assert heuristic_blueprint(VILLAGE)["name"] == heuristic_blueprint(VILLAGE)["name"]


def test_the_name_fits_the_land():
    assert heuristic_blueprint("a tropical island with palm trees")["name"].split()[-1] in {"Isle", "Cay", "Island"}
    assert heuristic_blueprint("a wide desert canyon at dusk")["name"].split()[-1] in {"Canyon", "Gorge", "Mesa"}


def test_the_description_is_a_sentence_about_what_is_there():
    summary = heuristic_blueprint(VILLAGE)["summary"]
    assert summary.startswith("A village in the hills, with 8 buildings, a lake, ")
    assert summary.endswith(" people.")
    rainy = heuristic_blueprint("an island at night in the rain, no trees")["summary"]
    assert rainy.startswith("An island at night in the rain")


def test_a_town_on_an_island_is_not_on_a_island():
    assert " on an island" in heuristic_blueprint("a tropical island with 10 houses")["summary"]


def test_what_was_assumed_is_about_the_prompt():
    assumed = " ".join(heuristic_blueprint(VILLAGE)["assumptions"])
    assert "800 m" in assumed
    assert "800 m" not in " ".join(heuristic_blueprint("a 600m island")["assumptions"])
    assert not any(word in assumed for word in ("Milestone", "fBm", "hydrology", "PBR"))
