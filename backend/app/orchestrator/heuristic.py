"""Deterministic rule-based planner.

Two jobs:
1. Fallback when no local model runtime is available (clearly labelled in the UI).
2. Reference implementation for tests: prompt -> valid blueprint with no AI.
"""

from __future__ import annotations

import re
from typing import Any

from app.orchestrator import signals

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
    "natural": 240,
    "coastal": 100,
    "fantasy": 160,
    "cyberpunk": 45,
    "modern": 80,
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


# Words that ask for a building, singular and plural (#55). Homes get small residential
# buildings; the rest keep the theme's style.
URBAN_BUILDINGS = (
    r"buildings?|skyscrapers?|towers?|structures?|blocks?|offices?|apartments?|warehouses?"
    r"|factory|factories|hangars?|shops?|stores?|stations?|labs?|laborator(?:y|ies)"
)
HOMES = r"houses?|homes?|cabins?|cottages?|huts?|sheds?|barns?|villas?|chalets?|lodges?|lighthouses?"
_BUILDING_MENTION = re.compile(
    rf"\b(?P<count>\d{{1,3}}|a|an|single)\s+(?:[a-z][\w'-]*\s+){{0,4}}"
    rf"(?P<noun>(?P<home>{HOMES})|{URBAN_BUILDINGS})\b"
)


def _building_mentions(text: str) -> tuple[int, int, int]:
    """Buildings a prepared prompt asks for: (counted with a number, named once, homes among them).

    "6 timber cabins and a research station" is (6, 1, 6): a number counts what it
    names, and "a"/"an" counts one building only when the noun is singular.
    """
    numbered = single = homes = 0
    for match in _BUILDING_MENTION.finditer(text):
        noun = match.group("noun")
        plural = noun.endswith("s") and not noun.endswith("ss")
        if match.group("count").isdigit():
            value = int(match.group("count"))
            if not 0 < value <= 400:
                continue
            numbered += value
        elif plural:
            continue
        else:
            value = 1
            single += 1
        if match.group("home"):
            homes += value
    return numbered, single, homes


def _prop_count(prompt: str, words: list[str], default: int) -> int:
    found = signals.count_near(prompt, words)
    return int(found) if found is not None else default


def heuristic_blueprint(prompt: str) -> dict[str, Any]:
    text = signals.prepare(prompt)
    theme = signals.infer_theme(prompt)
    preset = signals.infer_preset(prompt, theme)
    tod = signals.infer_time_of_day(prompt, theme)
    weather = signals.infer_weather(prompt)
    seed = signals.seed_from_prompt(prompt)
    size = signals.parse_size_m(prompt) or 800.0

    if theme in ("cyberpunk", "modern"):
        buildings = 18
    elif theme == "industrial":
        buildings = 12
    elif theme == "coastal":
        buildings = 10
    elif theme == "fantasy":
        buildings = 6
    elif theme == "post_apocalyptic":
        buildings = 4
    else:
        buildings = 0
    numbered, single, homes = _building_mentions(text)
    labelled = signals.count_near(prompt, ["buildings", "skyscrapers", "towers", "houses", "structures", "blocks"])
    if numbered:
        # A number the prompt gives wins over the theme or village default.
        buildings = numbered + single
    elif labelled is not None:
        buildings = labelled
    else:
        if "village" in text or "town" in text:
            buildings = max(buildings, 10)
        buildings = max(buildings, single)
    # Cabins, cottages and houses are small homes, not 60 m towers.
    homely = buildings > 0 and (homes * 2 >= buildings or ("village" in text and not numbered)) and theme not in (
        "cyberpunk", "industrial"
    )

    roads_explicit = signals.count_near(prompt, ["roads", "streets", "avenues"])
    no_roads = bool(re.search(r"\bno\b[^.]{0,50}\broads\b", text)) or "without roads" in text
    if no_roads:
        network = "none"
    elif "radial" in text:
        network = "radial"
    elif "organic" in text or "winding" in text:
        network = "organic"
    elif homely and not roads_explicit and not any(word in text for word in ("road", "street", "avenue")):
        network = "none"
    elif buildings > 0 or roads_explicit or "road" in text:
        network = "grid"
    else:
        network = "none"
    main_roads = roads_explicit if roads_explicit is not None else (4 if network == "grid" else 3)
    if network == "none":
        main_roads = 0

    relief = RELIEF_BY_PRESET.get(preset, 90)
    if preset == "flat" and theme in ("cyberpunk", "modern", "industrial"):
        relief = 6
    if any(word in text for word in ["steep", "tall", "high", "dramatic"]):
        relief = round(relief * 1.2)

    sea = preset in ("island", "mountainous_island", "coastal") or any(
        word in text for word in ["sea", "ocean", "harbor", "harbour", "beach", "coast"]
    )
    river = "river" in text
    lake = "lake" in text or preset == "lake"
    coverage = (
        0.55 if preset in ("island", "mountainous_island") else 0.5 if preset == "coastal" else 0.45 if lake else 0.0
    )

    props: list[dict[str, Any]] = []
    if network != "none":
        lights = _prop_count(prompt, ["streetlights", "street lights", "lamps"], 30 if buildings > 0 else 0)
        vehicles = _prop_count(prompt, ["vehicles", "cars", "trucks"], max(4, buildings // 3) if buildings > 0 else 0)
        if lights:
            props.append({"kind": "streetlight", "count": min(120, lights)})
        if vehicles:
            props.append({"kind": "vehicle", "count": min(120, vehicles)})
    if theme == "cyberpunk":
        props.append({
            "kind": "neon_sign",
            "count": _prop_count(prompt, ["neon signs", "signs", "billboards"], max(4, buildings // 3)),
        })
        vending = _prop_count(prompt, ["vending machines", "vending"], 4 if buildings else 0)
        if vending:
            props.append({"kind": "vending_machine", "count": vending})
    benches = _prop_count(prompt, ["benches"], 0)
    if benches:
        props.append({"kind": "bench", "count": benches})

    vegetation = signals.count_near(prompt, ["trees", "plants", "palms", "pines", "forests"])
    if vegetation is None:
        vegetation = DEFAULT_VEGETATION.get(theme, 80)
    if any(word in text for word in ["palm", "tropical", "beach"]):
        species = "palm"
    elif theme == "post_apocalyptic":
        species = "dead"
    elif any(word in text for word in ["pine", "alpine", "evergreen", "forest", "mountain"]):
        species = "pine"
    elif "island" in text:
        species = "palm"
    else:
        species = "mixed"

    name = NAME_BY_THEME.get(theme, "Generated Environment")
    features = []
    if buildings:
        features.append(f"{buildings} buildings")
    if river:
        features.append("river")
    if lake:
        features.append("lake")
    if sea:
        features.append("coastline")
    if vegetation:
        features.append(f"{vegetation} trees")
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
        },
        "buildings": {
            "count": min(60, buildings),
            "style": (
                "residential" if homely
                else "cyberpunk" if theme == "cyberpunk" else "industrial" if theme == "industrial" else "futuristic"
            ),
            "min_height_m": 5 if homely else 20 if theme == "cyberpunk" else 8 if theme == "coastal" else 10,
            "max_height_m": 12 if homely else 130 if theme == "cyberpunk" else 26 if theme == "coastal" else 60,
            "footprint_m": 10 if homely else 20 if theme == "cyberpunk" else 16,
            "district": "waterfront" if sea and buildings else "core",
        },
        "roads": {
            "network": network,
            "width_m": 14 if theme == "cyberpunk" else 10,
            "main_roads": min(8, main_roads),
            "sidewalks": True,
        },
        "props": props,
        "vegetation": {"species": species, "count": min(400, vegetation)},
        "water": {"sea": sea, "river": river, "lake": lake},
        "lighting": {
            "time_of_day": tod,
            "weather": weather,
            "fog": 0.75 if weather == "foggy" else 0.5 if tod == "night" else 0.2,
            "neon": theme == "cyberpunk" or "neon" in text,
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
    }
