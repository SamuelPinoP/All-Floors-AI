"""Tolerant normalisation of model output before strict Pydantic validation.

Language models drift on enum spelling, nested shapes and numeric strings. We
repair those with recorded notes instead of silently accepting bad values or
crashing. Out-of-range numbers are clamped by the schema.
"""

from __future__ import annotations

from typing import Any

from app.orchestrator import signals

THEMES = ["cyberpunk", "coastal", "natural", "industrial", "fantasy", "modern", "post_apocalyptic"]
PRESETS = ["island", "mountainous_island", "coastal", "mountains", "hills", "valley", "canyon", "plateau", "lake", "flat"]
BUILDING_STYLES = ["futuristic", "cyberpunk", "industrial", "modular", "residential", "brutalist"]
ROAD_NETWORKS = ["grid", "radial", "organic", "minimal", "none"]
PROP_KINDS = ["streetlight", "vending_machine", "neon_sign", "billboard", "bench",
              "vehicle", "planter", "crate", "antenna", "dumpster"]
SPECIES = ["pine", "broadleaf", "palm", "mixed", "dead"]
TIMES = ["dawn", "day", "dusk", "night"]
WEATHERS = ["clear", "overcast", "foggy", "rain"]
DISTRICTS = ["core", "waterfront", "spread"]

THEME_ALIASES = {
    "cyberpunk": "cyberpunk", "neon": "cyberpunk", "sci": "cyberpunk", "future": "cyberpunk",
    "post_apocalyptic": "post_apocalyptic", "post_apoc": "post_apocalyptic", "wasteland": "post_apocalyptic",
    "island": "coastal", "tropical": "coastal", "beach": "coastal", "coast": "coastal",
    "city": "modern", "urban": "modern", "metropolis": "modern",
    "forest": "natural", "mountain": "natural", "wild": "natural", "desert": "natural",
    "industrial": "industrial", "fantasy": "fantasy", "magical": "fantasy",
}
PRESET_ALIASES = {
    "mountainous_island": "mountainous_island", "mountain_island": "mountainous_island",
    "island": "island", "coastal": "coastal", "coast": "coastal", "beach": "coastal",
    "mountain": "mountains", "alpine": "mountains", "hill": "hills", "valley": "valley",
    "canyon": "canyon", "gorge": "canyon", "plateau": "plateau", "mesa": "plateau",
    "tableland": "plateau", "lake": "lake", "flat": "flat", "plain": "flat",
}
STYLE_ALIASES = {
    "futuristic": "futuristic", "future": "futuristic", "sci": "futuristic", "cyber": "cyberpunk",
    "industrial": "industrial", "warehouse": "industrial", "modular": "modular",
    "residential": "residential", "housing": "residential", "brutal": "brutalist",
}
PROP_ALIASES = {
    "streetlight": "streetlight", "street_light": "streetlight", "lamp": "streetlight",
    "vending": "vending_machine", "vending_machine": "vending_machine",
    "neon": "neon_sign", "sign": "neon_sign", "signage": "neon_sign", "neon_sign": "neon_sign",
    "billboard": "billboard", "bench": "bench", "vehicle": "vehicle", "car": "vehicle",
    "truck": "vehicle", "planter": "planter", "crate": "crate", "antenna": "antenna",
    "dumpster": "dumpster",
}
SPECIES_ALIASES = {
    "pine": "pine", "conifer": "pine", "broadleaf": "broadleaf", "oak": "broadleaf",
    "palm": "palm", "mixed": "mixed", "dead": "dead", "bare": "dead",
}


def _text(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(str(value).split())


def _number(value: Any, default: float) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        cleaned = value.lower().replace(",", "").strip()
        import re

        match = re.search(r"-?\d+(?:\.\d+)?", cleaned)
        if match:
            number = float(match.group(0))
            if "km" in cleaned:
                number *= 1000
            return number
    return default


def _pick(
    value: Any,
    allowed: list[str],
    aliases: dict[str, str],
    default: str,
    field: str,
    repairs: list[str],
) -> str:
    if isinstance(value, str):
        key = value.strip().lower().replace("-", "_").replace(" ", "_")
        if key in allowed:
            return key
        for fragment, target in aliases.items():
            if fragment in key:
                repairs.append(f"{field}: mapped '{value}' to '{target}'")
                return target
    repairs.append(f"{field}: missing or unknown value, used '{default}'")
    return default


def _bool(value: Any, default: bool) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in ("true", "yes", "1", "on")
    return default


def _string_list(value: Any, limit: int, repairs: list[str], field: str) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list):
        repairs.append(f"{field}: expected a list, ignored")
        return []
    output = [t for t in (_text(item) for item in value) if t]
    if len(output) > limit:
        repairs.append(f"{field}: trimmed {len(output) - limit} extra entries")
        output = output[:limit]
    return [item[:90] for item in output]


def _default_buildings(theme: str, text: str) -> int:
    if theme in ("cyberpunk", "modern"):
        return 18
    if theme == "industrial":
        return 12
    if theme == "coastal":
        return 10
    if theme == "fantasy":
        return 6
    if theme == "post_apocalyptic":
        return 4
    if any(word in text for word in ["village", "town", "houses"]):
        return 10
    return 0


def normalize_blueprint(raw: Any, prompt: str) -> tuple[dict[str, Any], list[str]]:
    repairs: list[str] = []
    if not isinstance(raw, dict):
        return {}, ["model output was not a JSON object"]
    if isinstance(raw.get("blueprint"), dict):
        raw = raw["blueprint"]
        repairs.append("unwrapped nested 'blueprint' object")

    text = signals.prepare(prompt)
    theme = _pick(raw.get("theme"), THEMES, THEME_ALIASES, signals.infer_theme(prompt), "theme", repairs)
    terrain_raw = raw.get("terrain") if isinstance(raw.get("terrain"), dict) else {}
    preset = _pick(
        terrain_raw.get("preset") or raw.get("terrain_type"),
        PRESETS,
        PRESET_ALIASES,
        signals.infer_preset(prompt, theme),
        "terrain.preset",
        repairs,
    )

    default_size = signals.parse_size_m(prompt) or 800.0
    size = _number(
        terrain_raw.get("size_m") or terrain_raw.get("size") or terrain_raw.get("width_m"),
        default_size,
    )
    default_relief = {
        "mountainous_island": 240, "mountains": 300, "canyon": 190, "valley": 150,
        "plateau": 170,
        "island": 110, "coastal": 70, "lake": 80, "hills": 90, "flat": 20,
    }.get(preset, 100)
    relief = _number(terrain_raw.get("relief_m") or terrain_raw.get("relief"), default_relief)
    coverage = _number(terrain_raw.get("water_coverage"), 0.55 if preset in
                       ("island", "mountainous_island", "coastal", "lake") else 0.2)
    roughness = _number(terrain_raw.get("roughness"), 0.55)
    seed = int(_number(terrain_raw.get("seed"), float(signals.seed_from_prompt(prompt)))) % 2_147_483_647

    building_raw = raw.get("buildings") if isinstance(raw.get("buildings"), dict) else {}
    if not building_raw and isinstance(raw.get("buildings"), (int, float)):
        building_raw = {"count": raw.get("buildings")}
    building_count = int(_number(
        building_raw.get("count") or building_raw.get("number"),
        _default_buildings(theme, text),
    ))
    style = _pick(
        building_raw.get("style") or raw.get("architecture"),
        BUILDING_STYLES,
        STYLE_ALIASES,
        "cyberpunk" if theme == "cyberpunk" else "futuristic",
        "buildings.style",
        repairs,
    )
    min_height = _number(building_raw.get("min_height_m"), 18)
    max_height = _number(building_raw.get("max_height_m") or building_raw.get("height_m"), 90)
    footprint = _number(building_raw.get("footprint_m"), 18)
    district = _pick(
        building_raw.get("district"),
        DISTRICTS,
        {"waterfront": "waterfront", "coast": "waterfront", "center": "core", "downtown": "core"},
        "waterfront" if theme == "coastal" else "core",
        "buildings.district",
        repairs,
    )

    road_raw = raw.get("roads") if isinstance(raw.get("roads"), dict) else {}
    if not road_raw and isinstance(raw.get("roads"), str):
        road_raw = {"network": raw.get("roads")}
    network = _pick(
        road_raw.get("network") or road_raw.get("type"),
        ROAD_NETWORKS,
        {"grid": "grid", "radial": "radial", "organic": "organic", "curved": "organic",
         "winding": "organic", "single": "minimal", "none": "none", "no": "none"},
        "grid" if building_count > 0 else "none",
        "roads.network",
        repairs,
    )
    if network == "none" and building_count > 0 and "road" in text:
        network = "grid"
        repairs.append("roads.network: prompt requested roads, restored 'grid'")
    main_roads = int(_number(road_raw.get("main_roads") or road_raw.get("count"),
                             4 if network not in ("none",) else 0))
    width = _number(road_raw.get("width_m"), 12)

    props_raw = raw.get("props")
    if props_raw is None:
        props_raw = raw.get("objects") or []
    prop_items: list[dict[str, Any]] = []
    if isinstance(props_raw, dict):
        prop_items = [{"kind": k, "count": v} for k, v in props_raw.items()]
    elif isinstance(props_raw, list):
        for item in props_raw:
            if isinstance(item, dict):
                prop_items.append(item)
            elif isinstance(item, str):
                prop_items.append({"kind": item, "count": 1})
    else:
        repairs.append("props: expected a list, ignored")
    merged: dict[str, int] = {}
    for item in prop_items[:16]:
        kind = _pick(
            item.get("kind") or item.get("type") or item.get("name"),
            PROP_KINDS,
            PROP_ALIASES,
            "streetlight",
            "props.kind",
            repairs,
        )
        count = int(_number(item.get("count"), 1))
        if count <= 0:
            continue
        if kind not in PROP_KINDS:
            continue
        merged[kind] = min(120, merged.get(kind, 0) + count)
    if not merged and building_count > 0:
        merged["streetlight"] = 24
        if network != "none":
            merged["vehicle"] = max(4, building_count // 3)
        if theme == "cyberpunk":
            merged["neon_sign"] = max(4, building_count // 3)
    props = [{"kind": k, "count": v} for k, v in merged.items()]

    vegetation_raw = raw.get("vegetation") if isinstance(raw.get("vegetation"), dict) else {}
    if not vegetation_raw and isinstance(raw.get("vegetation"), (int, float)):
        vegetation_raw = {"count": raw.get("vegetation")}
    default_vegetation = {
        "natural": 240, "coastal": 100, "fantasy": 160, "cyberpunk": 45,
        "modern": 80, "industrial": 35, "post_apocalyptic": 25,
    }.get(theme, 80)
    vegetation_count = int(_number(vegetation_raw.get("count"), default_vegetation))
    species = _pick(
        vegetation_raw.get("species") or vegetation_raw.get("type"),
        SPECIES,
        SPECIES_ALIASES,
        "palm" if any(w in text for w in ["palm", "tropical", "beach"])
        else "dead" if theme == "post_apocalyptic"
        else "pine" if any(w in text for w in ["pine", "alpine", "evergreen", "forest", "mountain"])
        else "palm" if "island" in text
        else "mixed",
        "vegetation.species",
        repairs,
    )

    water_raw = raw.get("water") if isinstance(raw.get("water"), dict) else {}
    if isinstance(raw.get("water"), list):
        kinds = {str(x).lower() for x in raw["water"]}
        water_raw = {"sea": "sea" in kinds or "ocean" in kinds, "river": "river" in kinds, "lake": "lake" in kinds}
    sea_default = preset in ("island", "mountainous_island", "coastal") or bool(
        any(w in text for w in ["sea", "ocean", "harbor", "harbour", "beach", "coast"])
    )
    water = {
        "sea": _bool(water_raw.get("sea"), sea_default),
        "river": _bool(water_raw.get("river"), "river" in text),
        "lake": _bool(water_raw.get("lake"), "lake" in text),
    }
    if preset == "lake":
        water["lake"] = True
    if preset in ("island", "mountainous_island", "coastal"):
        water["sea"] = True

    lighting_raw = raw.get("lighting") if isinstance(raw.get("lighting"), dict) else {}
    if isinstance(raw.get("lighting"), str):
        lighting_raw = {"time_of_day": raw["lighting"]}
    time_of_day = _pick(
        lighting_raw.get("time_of_day") or lighting_raw.get("preset") or raw.get("time_of_day"),
        TIMES,
        {"night": "night", "sunset": "dusk", "evening": "dusk", "sunrise": "dawn",
         "morning": "dawn", "day": "day", "noon": "day"},
        signals.infer_time_of_day(prompt, theme),
        "lighting.time_of_day",
        repairs,
    )
    weather = _pick(
        lighting_raw.get("weather"),
        WEATHERS,
        {"rain": "rain", "storm": "rain", "fog": "foggy", "mist": "foggy", "cloud": "overcast"},
        signals.infer_weather(prompt),
        "lighting.weather",
        repairs,
    )
    fog = _number(lighting_raw.get("fog"), 0.45 if time_of_day == "night" else 0.2)
    neon = _bool(lighting_raw.get("neon"), theme == "cyberpunk" or "neon" in text)

    name = _text(raw.get("name"))[:60] or {
        "cyberpunk": "Neon Harbor", "coastal": "Tidefall Isle", "mountains": "Highland Reach",
        "natural": "Wildland Basin", "industrial": "Ironworks District",
        "fantasy": "Elderwood Vale", "modern": "Meridian City",
        "post_apocalyptic": "Ashfall Waste",
    }.get(theme, "Generated Environment")
    summary = _text(raw.get("summary") or raw.get("description"))[:400]
    if not summary:
        summary = f"A {theme.replace('_', ' ')} environment: {prompt.strip()[:220]}"
        repairs.append("summary: generated from the prompt")

    return {
        "name": name,
        "summary": summary,
        "theme": theme,
        "terrain": {
            "preset": preset,
            "size_m": size,
            "relief_m": relief,
            "water_coverage": coverage,
            "roughness": roughness,
            "seed": seed,
        },
        "buildings": {
            "count": building_count,
            "style": style,
            "min_height_m": min_height,
            "max_height_m": max_height,
            "footprint_m": footprint,
            "district": district,
        },
        "roads": {
            "network": network,
            "width_m": width,
            "main_roads": main_roads,
            "sidewalks": _bool(road_raw.get("sidewalks"), True),
        },
        "props": props,
        "vegetation": {"species": species, "count": vegetation_count},
        "water": water,
        "lighting": {
            "time_of_day": time_of_day,
            "weather": weather,
            "fog": fog,
            "neon": neon,
        },
        "district_focus": _text(raw.get("district_focus") or raw.get("district"))[:80] or "city center",
        "key_landmarks": _string_list(raw.get("key_landmarks") or raw.get("landmarks"), 8, repairs, "key_landmarks"),
        "assumptions": _string_list(raw.get("assumptions"), 8, repairs, "assumptions"),
    }, repairs
