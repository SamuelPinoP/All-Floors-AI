"""Things that games are made of, ready to put in a world: doors, lifts, coins and more (#199)."""

from __future__ import annotations

from typing import Any

from app.engines.asset_mesh import build_asset_mesh
from app.engines.assets import ASSET_ARCHETYPES, ASSET_ENGINE
from app.engines.creatures import KINDS, made
from app.services.parts import behaviour

# id: (kind, name, size in metres, colour, second colour, what it does, what it says)
_READY: dict[str, tuple[str, str, tuple[float, float, float], str, str, str, str | None]] = {
    "door": ("door", "Door", (1.2, 2.3, 0.2), "#8a5a34", "#c8a24e", "door", None),
    "lift": ("platform", "Lift", (2.6, 0.3, 2.6), "#a9855a", "#f0b429", "lift", None),
    "moving_platform": ("platform", "Moving platform", (2.6, 0.3, 2.6), "#a9855a", "#4fa3d8", "moving", None),
    "coin": ("coin", "Coin", (0.8, 1.3, 0.12), "#f0b63a", "#ffd97a", "pick_up", "Coin"),
    "button": ("button", "Button", (0.6, 1.0, 0.6), "#d8362f", "#ff8a5c", "button", None),
    "flag": ("flag", "Finish", (1.7, 3.2, 0.5), "#d9dde1", "#e6b03c", "finish", None),
    "sign": ("signpost", "Welcome", (1.5, 1.7, 0.16), "#a67c4e", "#5a3c22", "speaks", "Welcome!"),
    "lamp": ("streetlight", "Night lamp", (0.45, 4.2, 0.45), "#3d444c", "#ffd9a1", "lamp", None),
    "block": ("block", "Block", (2.0, 1.0, 2.0), "#b9b2a4", "#a7a39a", "none", None),
    "crate": ("crate", "Loose crate", (1.0, 1.0, 1.0), "#a57c4f", "#7c5a36", "loose", None),
    "barrel": ("barrel", "Barrel", (0.66, 0.95, 0.66), "#8f6238", "#4b525a", "loose", None),
    "ball": ("ball", "Ball", (0.7, 0.7, 0.7), "#d8492f", "#f3ead8", "loose", None),
    "stone_golem": ("golem", "Stone golem", (3.42, 3.6, 1.59), "#8d9196", "#ff8a3c", "enemy", None),
    "wraith": ("wraith", "Wraith", (1.5, 2.75, 1.4), "#3b4048", "#8fe6ff", "enemy", None),
    # Made of iron, for a world and for spells that throw them (#434): `viewport/relics` has their shapes.
    "anvil": ("anvil", "Anvil", (1.02, 0.56, 0.36), "#4a4c50", "#6a4630", "loose", None),
    "hammer": ("hammer", "War hammer", (0.52, 1.3, 0.26), "#54575c", "#6a4630", "none", None),
    "axe": ("axe", "Battle axe", (0.78, 1.3, 0.12), "#62666c", "#6a4630", "none", None),
    "sword": ("sword", "Sword", (0.3, 1.3, 0.09), "#8d939b", "#4a2f22", "none", None),
    "spear": ("spear", "Spear", (0.16, 2.3, 0.09), "#7d838b", "#6a4630", "none", None),
    "anchor": ("anchor", "Anchor", (1.3, 1.75, 0.5), "#3d4247", "#54402f", "none", None),
    "bell": ("bell", "Bell", (1.0, 1.12, 1.0), "#8a6a34", "#54402f", "none", None),
    "cannonball": ("cannonball", "Cannonball", (0.5, 0.5, 0.5), "#3a3c40", "#54402f", "loose", None),
}
IRON = "Made of iron"
# How each kind behaves when nobody says otherwise.
USUAL = {"door": "door", "coin": "pick_up", "button": "button", "flag": "finish", "signpost": "speaks",
         "ball": "loose", "barrel": "loose", "anvil": "loose", "cannonball": "loose", "golem": "enemy",
         "wraith": "enemy", "creature": "enemy"}
SIZES = {kind: size for kind, _, size, *_ in _READY.values()}


def _entry(name: str) -> dict[str, Any]:
    kind, label, size, body, trim, does, text = _READY[name]
    title, group, category = ASSET_ARCHETYPES[kind]
    params = {"seed": 0, "detail_version": 3} | ({"banner": False} if kind == "streetlight" else {})
    recipe = {
        "engine": ASSET_ENGINE, "archetype": kind, "label": title, "group": group, "category": category,
        "variant": 0, "params": params,
        "materials": {"body": body, "trim": trim, "glass": "#101722", "glow": trim}, "triangles": 0,
    }
    recipe["triangles"] = len(build_asset_mesh(recipe, size).triangles)
    parts = behaviour(does, list(size), text=text, kind=kind)
    return {
        "id": f"piece_{name}", "label": label, "source": "Built into the studio", "license": "Project generated",
        "kind": "streetlight" if kind == "streetlight" else "prop", "prop_kind": kind,
        "category": category if category == IRON else "For games",
        "size": list(size), "recipe": recipe, "parts": parts.saved() if parts else None,
    }


def creature_recipe(look: dict[str, Any], color: str | None = None) -> dict[str, Any]:
    """The recipe of a creature, as `decorate_assets` writes it."""
    chosen, materials = made(look, color)
    title, group, category = ASSET_ARCHETYPES["creature"]
    recipe = {
        "engine": ASSET_ENGINE, "archetype": "creature", "label": title, "group": group, "category": category,
        "variant": 0, "params": {"seed": 0, "detail_version": 3} | chosen, "materials": materials, "triangles": 0,
    }
    recipe["triangles"] = len(build_asset_mesh(recipe, KINDS[chosen["kind"]].size).triangles)
    return recipe


def _creature(name: str) -> dict[str, Any]:
    kind = KINDS[name]
    return {
        "id": f"piece_{name}", "label": kind.name, "source": "Built into the studio", "license": "Project generated",
        "kind": "prop", "prop_kind": "creature", "category": "Creatures", "size": list(kind.size),
        "recipe": creature_recipe({"kind": name}), "parts": {"foe": kind.foe},
    }


PIECES: dict[str, dict[str, Any]] = {
    entry["id"]: entry for entry in (*map(_entry, _READY), *map(_creature, KINDS))}
