"""Things the Add panel always offers, made the same way as what chat adds."""

from __future__ import annotations

import copy
from functools import lru_cache
from typing import Any

from app.engines.blockout import PROP_DIMS, TREES
from app.engines import bridges
from app.engines.tree_kinds import KINDS as NAMED_TREES, Age
from app.engines.walls import KINDS
from app.orchestrator.heuristic import heuristic_blueprint
from app.schemas import EnvironmentBlueprint
from app.services.pieces import PIECES
from app.services.scene_edits import AddObject, new_object

Size = tuple[float, float, float]


def _building(name: str, label: str, group: str, size: Size, color: str, **looks: Any) -> tuple[str, str, str, dict]:
    return name, label, group, {"kind": "building", "size": size, "color": color, **looks}


def _tree(species: str, label: str, scale: float = 1.0, name: str = "") -> tuple[str, str, str, dict]:
    width, height, green, _ = TREES[species]
    size = (round(width * scale, 2), round(height * scale, 2), round(width * scale, 2))
    known = species if species in ("pine", "broadleaf", "palm", "dead") else None
    return name or species, label, "Trees and plants", {"kind": "tree", "size": size, "color": green, "species": known}


def _named_tree(species: str, label: str, age: Age = "grown") -> tuple[str, str, str, dict]:
    kind = NAMED_TREES[species]
    width, height = kind.size(age)
    return species if age == "grown" else f"{age}_{species}", label, "Trees and plants", {
        "kind": "tree", "size": (width, height, width), "color": kind.green, "species": species}


def _prop(kind: str, label: str, color: str, group: str = "Street", name: str = "") -> tuple[str, str, str, dict]:
    return name or kind, label, group, {"kind": kind, "size": PROP_DIMS[kind], "color": color}


def _wall(name: str, label: str, size: Size, material: str, color: str = "", **look: Any) -> tuple[str, str, str, dict]:
    return name, label, "Walls", {"kind": "wall", "size": size, "color": color or KINDS[material][1],
                                  "wall": {"material": material, **look}}


def _bridge(material: bridges.BridgeKind, long: float) -> tuple[str, str, str, dict]:
    label, color, _ = bridges.KINDS[material]
    return f"{material}_bridge", label, "Bridges", {
        "kind": "bridge", "size": bridges.usual_size(material, long), "color": color, "bridge": {"material": material}}


# To offer another thing, add a line. Its picture draws itself.
_STARTERS = [
    _building("cottage", "Cottage", "Homes", (8.5, 6.0, 7.5), "#e9e1d0", style="classic", floors=1, roof="gable"),
    _building("brick_house", "Brick house", "Homes", (10, 8.4, 9), "#a65b42", style="classic", floors=2,
              wall_material="brick", roof="hip"),
    _building("wooden_house", "Wood house", "Homes", (9.5, 7.8, 8), "#7f95a3", style="classic", floors=2,
              wall_material="timber", roof="gable"),
    _building("villa", "Modern villa", "Homes", (13, 6.6, 10), "#f2f0e8", style="modern", floors=2, roof="flat"),
    _building("cabin", "Cabin", "Homes", (6.5, 4.8, 5.5), "#8a6038", style="classic", floors=1,
              wall_material="timber", roof="gable"),
    _building("town_house", "Town house", "Homes", (7, 11, 9), "#d9c7a0", style="classic", floors=3, roof="hip"),
    _building("apartments", "Apartments", "City", (20, 19.2, 13), "#cfa88a", style="modern", floors=6),
    _building("office", "Office", "City", (20, 32, 18), "#9fb4c4", style="futuristic", floors=9),
    _building("glass_tower", "Glass tower", "City", (24, 84, 24), "#8aa4b8", style="futuristic", floors=24),
    _building("high_rise", "High-rise", "City", (18, 48, 16), "#a86a50", style="modern", floors=15,
              wall_material="brick"),
    _building("shop", "Shop", "City", (12, 7.2, 10), "#c9b28c", style="modern", floors=2, wall_material="brick"),
    _building("warehouse", "Warehouse", "City", (22, 8, 14), "#8d979d", style="industrial", floors=1,
              wall_material="metal", roof="gable"),
    _bridge("wood", 12), _bridge("stone", 14), _bridge("steel", 20), _bridge("rope", 14),
    _wall("stone_wall", "Stone wall", (4, 2.5, 0.45), "stone"),
    _wall("brick_wall", "Brick wall", (4, 2.5, 0.32), "brick"),
    _wall("white_wall", "White wall", (4, 2.5, 0.34), "plaster"),
    _wall("wooden_wall", "Wooden wall", (4, 2.4, 0.18), "wood"),
    _wall("concrete_wall", "Concrete wall", (4, 2.6, 0.28), "concrete"),
    _wall("castle_wall", "Castle wall", (8, 6, 1.6), "stone", "#8f897d", top="battlements"),
    _wall("wall_door", "Wall with a door", (4, 2.8, 0.34), "plaster", opening="door"),
    _wall("wall_window", "Wall with a window", (4, 2.8, 0.32), "brick", opening="window"),
    _wall("wall_gate", "Wall with a gate", (6, 3.4, 0.5), "stone", opening="gate"),
    _tree("broadleaf", "Leafy tree"), _tree("pine", "Pine"), _tree("palm", "Palm"),
    _tree("broadleaf", "Young tree", 0.5, "young"), _tree("pine", "Tall pine", 1.6, "tall_pine"),
    _tree("dead", "Bare tree"),
    _named_tree("oak", "Oak"), _named_tree("oak", "Old oak", "old"), _named_tree("oak", "Young oak", "young"),
    _named_tree("birch", "Birch"), _named_tree("birch", "Old birch", "old"),
    _named_tree("birch", "Young birch", "young"),
    _named_tree("willow", "Weeping willow"), _named_tree("willow", "Old willow", "old"),
    _named_tree("poplar", "Poplar"), _named_tree("poplar", "Young poplar", "young"),
    _named_tree("apple", "Apple tree"), _named_tree("apple", "Old apple tree", "old"),
    _prop("vehicle", "Red car", "#a5382f", "Cars", "red_car"),
    _prop("vehicle", "Blue car", "#2f5f8f", "Cars", "blue_car"),
    _prop("vehicle", "White car", "#e6e6e2", "Cars", "white_car"),
    _prop("streetlight", "Streetlight", "#4b535e"), _prop("bench", "Bench", "#8a5b3d"),
    _prop("planter", "Planter", "#b98c6a"), _prop("vending_machine", "Vending machine", "#ba4545"),
    _prop("dumpster", "Dumpster", "#4a6b57"), _prop("crate", "Crate", "#a47a4c"),
    _prop("billboard", "Billboard", "#d8d6d1"), _prop("neon_sign", "Neon sign", "#4fd8ff"),
]


@lru_cache(maxsize=1)
def _made() -> dict[str, dict[str, Any]]:
    blueprint = EnvironmentBlueprint.model_validate(heuristic_blueprint("A quiet village on green hills by day."))
    made = {}
    for name, label, group, looks in _STARTERS:
        command = AddObject(type="add_object", label=label, position=(0, 0, 0), **looks)
        # The same name always makes the same shape, so the picture never lies.
        obj = new_object(blueprint, command, [], f"starter_{name}")
        made[obj["id"]] = {
            "id": obj["id"], "label": label, "group": group, "source": "All Floors AI", "license": "Project generated",
            "kind": obj["kind"], "category": obj["category"], "size": obj["size"], "recipe": obj["asset"],
        }
    # What games are made of comes ready made, with what it does.
    return made | {key: {**entry, "group": entry["category"]} for key, entry in PIECES.items()}


def starters() -> dict[str, dict[str, Any]]:
    """Every starter by its id, as an asset library entry."""
    return copy.deepcopy(_made())
