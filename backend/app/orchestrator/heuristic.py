"""Deterministic rule-based planner.

Two jobs:
1. Fallback when no local model runtime is available (clearly labelled in the UI).
2. Reference implementation for tests: prompt -> valid blueprint with no AI.
"""

from __future__ import annotations

from typing import Any

from app.orchestrator import request, signals
from app.orchestrator.request import PROPS
from app.schemas import MAX_TREES

NAME_BY_THEME = {
    "cyberpunk": "Neon Harbor",
    "coastal": "Tidefall Isle",
    "natural": "Wildland Basin",
    "industrial": "Ironworks District",
    "fantasy": "Elderwood Vale",
    "modern": "Meridian City",
    "post_apocalyptic": "Ashfall Waste",
}

RELIEF_BY_PRESET = {
    "mountainous_island": 240,
    "mountains": 300,
    "canyon": 190,
    "valley": 150,
    "plateau": 170,
    "island": 110,
    "coastal": 70,
    "lake": 80,
    "hills": 90,
    "flat": 20,
}

DEFAULT_VEGETATION = {
    "natural": 480,
    "coastal": 180,
    "fantasy": 360,
    "cyberpunk": 45,
    "modern": 120,
    "industrial": 35,
    "post_apocalyptic": 25,
}

ART_BY_THEME = {
    "cyberpunk": ("neon", "#ff4fd8", "#4ff0ff"),
    "coastal": ("vivid", "#4fd8ff", "#ffd9a1"),
    "natural": ("cinematic", "#8fd8d0", "#ffd0ae"),
    "industrial": ("muted", "#ffb347", "#d9d2c5"),
    "fantasy": ("pastel", "#b9a5ff", "#8fe6ff"),
    "modern": ("cinematic", "#7fe8ff", "#d8e6ff"),
    "post_apocalyptic": ("muted", "#e08a3c", "#a8a49a"),
}


STYLES = (
    ("brutalist", r"brutalist|concrete"),
    ("modular", r"modular|prefab|container homes?"),
    ("futuristic", r"futuristic|sci-?\s?fi|space age"),
    ("residential", r"residential|apartments?|housing|suburb(?:an|s)?"),
    ("industrial", r"industrial|warehouses?|factory|factories"),
)
def _roads(wish: request.Request, buildings: int, homely: bool, urban: bool) -> tuple[str, int]:
    """The road network and how many main roads it has."""
    if wish.leaves_out("roads"):
        return "none", 0
    text = wish.text
    counted = request.how_many(
        text, r"roads?|streets?|avenues?|highways?|paths?|trails?|tracks?|lanes?", few=2, many=6, plain=0
    )
    if counted is None and (homely or not buildings):
        return "none", 0
    if signals.mentions(text, r"radial"):
        network = "radial"
    elif signals.mentions(text, r"organic|winding|curvy|meandering roads?") or not urban or homely:
        network = "organic"
    else:
        network = "grid"
    default = 4 if network == "grid" else 1 if homely or not buildings else 3
    return network, min(8, counted or default)


def _props(wish: request.Request, theme: str, buildings: int, roads: bool) -> list[dict[str, Any]]:
    """The props a prompt asks for, and the ones its kind of place comes with."""
    lit = buildings > 0 and roads
    expected = {
        "streetlight": 30 if lit else 0,
        "vehicle": max(4, buildings // 3) if lit else 0,
        "neon_sign": max(4, buildings // 3) if theme == "cyberpunk" and buildings else 0,
        "vending_machine": 4 if theme == "cyberpunk" and buildings else 0,
    }
    props = []
    for kind, words in PROPS.items():
        if wish.leaves_out(kind):
            continue
        plain, few, many = request.PROP_AMOUNTS[kind]
        count = request.how_many(wish.text, words, few=few, many=many, plain=max(plain, expected.get(kind, 0)))
        if kind == "neon_sign" and count and "sign" not in wish.text:
            count = None
        if count is None:
            count = expected.get(kind, 0)
        if count:
            props.append({"kind": kind, "count": min(120, count)})
    return props


def heuristic_blueprint(prompt: str) -> dict[str, Any]:
    # Plan from what the prompt asks for, without the parts that rule something out.
    wish = request.read_request(prompt)
    text = wish.text
    mentions = signals.mentions
    theme = signals.infer_theme(text)
    preset = signals.infer_preset(text, theme)
    tod = signals.infer_time_of_day(text, theme)
    weather = signals.infer_weather(text)
    seed = signals.seed_from_prompt(prompt)
    size = signals.parse_size_m(text) or 800.0

    buildings, homely = request.building_count(wish, theme)
    urban = theme in ("cyberpunk", "modern", "industrial") or mentions(text, r"city|cities|urban|downtown")
    network, main_roads = _roads(wish, buildings, homely, urban)

    snow = request.snow_cover(wish)
    relief = RELIEF_BY_PRESET.get(preset, 90)
    if preset == "flat" and theme in ("cyberpunk", "modern", "industrial"):
        relief = 6
    if mentions(text, r"steep|tall|high|dramatic|towering|soaring|rugged"):
        relief = round(relief * 1.2)
    if preset in ("valley", "hills", "lake") and (
        snow == "peaks" or mentions(text, r"peaks?|mountains?|alpine|alps")
    ):
        relief = max(relief, 260)
    if mentions(text, r"gentle|gently|low hills?|soft hills?"):
        relief = round(relief * 0.6)

    sea = preset in ("island", "mountainous_island", "coastal") or mentions(
        text, r"seas?|oceans?|harbou?rs?|beach|beaches|coast|coasts|coastal"
    )
    river = mentions(text, r"rivers?|streams?|creeks?|brooks?|riverside|riverbanks?")
    lake = mentions(text, r"lakes?|lakeside|lakeshore|ponds?|lagoons?") or preset == "lake"
    if wish.leaves_out("sea"):
        sea = False
        preset = {"coastal": "hills"}.get(preset, preset)
    if wish.leaves_out("river"):
        river = False
    if wish.leaves_out("lake"):
        lake = False
        preset = "hills" if preset == "lake" else preset
    coverage = (
        0.55 if preset in ("island", "mountainous_island") else 0.5 if preset == "coastal" else 0.45 if lake else 0.0
    )

    props = _props(wish, theme, buildings, network != "none")
    usual = request.on_land(DEFAULT_VEGETATION.get(theme, 80), size)
    vegetation = request.tree_count(wish, DEFAULT_VEGETATION.get(theme, 80), size)
    species = request.tree_species(wish, theme) or "mixed"
    if vegetation and species == "dry" and vegetation == usual:
        vegetation = request.on_land(90, size)  # a desert is thinly planted unless the prompt says otherwise

    style = next((name for name, words in STYLES if mentions(text, words)), None)
    if homely:
        style = "residential"
    elif style is None or theme == "cyberpunk":
        style = {"cyberpunk": "cyberpunk", "industrial": "industrial"}.get(theme, "futuristic")

    name = NAME_BY_THEME.get(theme, "Generated Environment")
    features = []
    if buildings:
        features.append(f"{buildings} building" + "s" * (buildings > 1))
    if river:
        features.append("river")
    if lake:
        features.append("lake")
    if sea:
        features.append("coastline")
    if vegetation:
        features.append(f"{vegetation} tree" + "s" * (vegetation > 1))
    people = request.people_count(wish, theme, buildings, homely)
    if people:
        features.append("one person" if people == 1 else f"{people} people")
    summary = (
        f"{name}: a {size:.0f} m {preset.replace('_', ' ')} at {tod}"
        + (f" with {', '.join(features)}" if features else "")
        + "."
    )

    assumptions = [
        "Milestone 2 terrain engine: gradient-noise fBm, erosion, hydrology and biome masks are active.",
        "Milestone 3 detailed procedural assets: parametric buildings, vegetation and props are active.",
        "PBR materials and game-ready LODs are planned.",
        f"Seed {seed} makes this scene reproducible.",
    ]
    if river:
        assumptions.append("Hydrology routes rivers downhill with D8 flow and carves channels.")
    if buildings == 0:
        assumptions.append("No buildings were requested, so the scene stays natural.")

    palette, accent, secondary = ART_BY_THEME.get(theme, ("cinematic", "#7fe8ff", "#ffd9a1"))
    if tod == "night" and theme == "cyberpunk":
        palette, accent, secondary = "neon", "#ff4fd8", "#4ff0ff"
    elif weather == "foggy" and theme not in ("fantasy",):
        palette = "muted"

    return {
        "name": name[:60],
        "summary": summary[:400],
        "theme": theme,
        "terrain": {
            "preset": preset,
            "size_m": size,
            "relief_m": relief,
            "water_coverage": coverage,
            "roughness": 0.62 if preset in ("mountains", "mountainous_island") else 0.55,
            "seed": seed,
            "snow": snow,
        },
        "buildings": {
            "count": buildings,
            "style": style,
            "min_height_m": 5 if homely else 20 if theme == "cyberpunk" else 8 if theme == "coastal" else 10,
            "max_height_m": 12 if homely else 130 if theme == "cyberpunk" else 26 if theme == "coastal" else 60,
            "footprint_m": 10 if homely else 20 if theme == "cyberpunk" else 16,
            "district": "waterfront" if sea and buildings else "core",
            "gardens": not wish.leaves_out("gardens"),
        },
        "roads": {
            "network": network,
            "width_m": 14 if theme == "cyberpunk" else 10 if urban else 6,
            "main_roads": main_roads,
            "sidewalks": True,
        },
        "props": props,
        "vegetation": {"species": species, "count": min(MAX_TREES, vegetation)},
        "people": {"count": people},
        "water": {"sea": sea, "river": river, "river_count": request.river_count(wish) or 1, "lake": lake},
        "lighting": {
            "time_of_day": tod,
            "weather": weather,
            "fog": 0.75 if weather == "foggy" else 0.5 if tod == "night" else 0.2,
            "neon": not wish.leaves_out("neon") and (theme == "cyberpunk" or mentions(text, r"neon")),
        },
        "art_direction": {
            "palette": palette,
            "accent_color": accent,
            "secondary_color": secondary,
        },
        "district_focus": "waterfront" if sea and buildings else "city center" if buildings else "natural landscape",
        "key_landmarks": (
            ["Central plaza", "Neon skyline"] if buildings and theme == "cyberpunk"
            else ["Mountain summit", "Valley floor"] if preset in ("mountains", "mountainous_island")
            else ["Coastal overlook"] if sea else ["Old growth grove"] if vegetation else []
        ),
        "assumptions": assumptions,
        "not_built": request.not_built(wish),
    }
