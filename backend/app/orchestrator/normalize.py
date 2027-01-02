"""Tolerant normalisation of model output before strict Pydantic validation.

Language models drift on enum spelling, nested shapes and numeric strings. We
repair those with recorded notes instead of silently accepting bad values or
crashing. Out-of-range lengths are left for schema validation to trigger a model repair.
"""

from __future__ import annotations

from typing import Any

from app.orchestrator import request, signals
from app.services import sound_mix
from app.units import DEFAULT_STORY_HEIGHT_M, UnitParseError, parse_footprint, parse_length

THEMES = ["cyberpunk", "coastal", "natural", "industrial", "fantasy", "modern", "post_apocalyptic"]
ART_PALETTES = ["cinematic", "vivid", "muted", "noir", "neon", "pastel"]
PRESETS = [
    "island", "mountainous_island", "coastal", "mountains", "hills", "valley", "canyon", "plateau", "lake", "flat"
]
BUILDING_STYLES = ["futuristic", "cyberpunk", "industrial", "modular", "residential", "brutalist"]
ROAD_NETWORKS = ["grid", "radial", "organic", "minimal", "none"]
PROP_KINDS = ["streetlight", "vending_machine", "neon_sign", "billboard", "bench",
              "vehicle", "planter", "crate", "antenna", "dumpster"]
SPECIES = ["pine", "broadleaf", "palm", "mixed", "dead", "dry", "oak", "birch", "willow", "poplar", "apple"]
SNOW = ["auto", "none", "peaks", "covered"]
TIMES = ["dawn", "day", "dusk", "night"]
WEATHERS = ["clear", "overcast", "foggy", "rain", "storm", "snow"]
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
    "pine": "pine", "conifer": "pine", "broadleaf": "broadleaf", "oak": "oak", "birch": "birch",
    "willow": "willow", "poplar": "poplar", "apple": "apple", "orchard": "apple",
    "palm": "palm", "mixed": "mixed", "dead": "dead", "bare": "dead",
    "dry": "dry", "scrub": "dry", "shrub": "dry", "cact": "dry", "desert": "dry",
}
ART_ALIASES = {
    "film": "cinematic", "natural": "cinematic", "balanced": "cinematic",
    "bright": "vivid", "saturated": "vivid", "colorful": "vivid",
    "desaturated": "muted", "dusty": "muted", "dull": "muted", "washed": "muted",
    "monochrome": "noir", "blackandwhite": "noir", "noir": "noir", "contrast": "noir",
    "cyberpunk": "neon", "glow": "neon", "electric": "neon",
    "soft": "pastel", "pale": "pastel", "dreamy": "pastel",
}
DEFAULT_ART = {
    "cyberpunk": ("neon", "#ff4fd8", "#4ff0ff"),
    "coastal": ("vivid", "#4fd8ff", "#ffd9a1"),
    "natural": ("cinematic", "#8fd8d0", "#ffd0ae"),
    "industrial": ("muted", "#ffb347", "#d9d2c5"),
    "fantasy": ("pastel", "#b9a5ff", "#8fe6ff"),
    "modern": ("cinematic", "#7fe8ff", "#d8e6ff"),
    "post_apocalyptic": ("muted", "#e08a3c", "#a8a49a"),
}
NAMED_COLOURS = {
    "red": "#e05a5a", "orange": "#e08a3c", "amber": "#ffb347", "gold": "#e6c46a",
    "yellow": "#e6d96a", "green": "#6fbf73", "teal": "#4fd8c0", "cyan": "#4fd8ff",
    "blue": "#5a8fe0", "indigo": "#6f7fe0", "violet": "#b9a5ff", "purple": "#a76fe0",
    "magenta": "#ff4fd8", "pink": "#ff9fc8", "warm": "#ffd9a1", "cool": "#8fd8ff",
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


def _length(
    value: Any,
    default: float,
    field: str,
    repairs: list[str],
    story_height_m: float,
) -> float:
    if value is None:
        return default
    try:
        parsed = parse_length(value, story_height_m=story_height_m)
    except UnitParseError:
        repairs.append(f"{field}: could not read {value!r} as a length, used {default:g} m")
        return default
    return parsed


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


def _hex_colour(value: Any, default: str, field: str, repairs: list[str]) -> str:
    if isinstance(value, str):
        text = value.strip().lower()
        if text in NAMED_COLOURS:
            repairs.append(f"{field}: mapped colour name '{value}' to {NAMED_COLOURS[text]}")
            return NAMED_COLOURS[text]
        if not text.startswith("#"):
            text = "#" + text
        if len(text) == 4:
            text = "#" + "".join(char * 2 for char in text[1:])
        if len(text) == 7 and all(char in "0123456789abcdef" for char in text[1:]):
            return text
    repairs.append(f"{field}: missing or invalid colour, used {default}")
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


def normalize_blueprint(
    raw: Any,
    prompt: str,
    *,
    story_height_m: float = DEFAULT_STORY_HEIGHT_M,
) -> tuple[dict[str, Any], list[str]]:
    repairs: list[str] = []
    if not isinstance(raw, dict):
        return {}, ["model output was not a JSON object"]
    if isinstance(raw.get("blueprint"), dict):
        raw = raw["blueprint"]
        repairs.append("unwrapped nested 'blueprint' object")

    # What the prompt asks for, without the parts that rule something out.
    wish = request.read_request(prompt)
    text = wish.text
    theme = _pick(raw.get("theme"), THEMES, THEME_ALIASES, signals.infer_theme(text), "theme", repairs)
    terrain_raw = raw.get("terrain") if isinstance(raw.get("terrain"), dict) else {}
    preset = _pick(
        terrain_raw.get("preset") or raw.get("terrain_type"),
        PRESETS,
        PRESET_ALIASES,
        signals.infer_preset(text, theme),
        "terrain.preset",
        repairs,
    )

    default_size = signals.parse_size_m(text) or 800.0
    raw_size = next(
        (terrain_raw[key] for key in ("size_m", "size", "width_m") if terrain_raw.get(key) is not None),
        None,
    )
    size = _length(
        raw_size,
        default_size, "terrain.size_m", repairs, story_height_m,
    )
    default_relief = {
        "mountainous_island": 240, "mountains": 300, "canyon": 190, "valley": 150,
        "plateau": 170,
        "island": 110, "coastal": 70, "lake": 80, "hills": 90, "flat": 20,
    }.get(preset, 100)
    raw_relief = next(
        (terrain_raw[key] for key in ("relief_m", "relief") if terrain_raw.get(key) is not None),
        None,
    )
    relief = _length(
        raw_relief,
        default_relief, "terrain.relief_m", repairs, story_height_m,
    )
    coverage = _number(terrain_raw.get("water_coverage"), 0.55 if preset in
                       ("island", "mountainous_island", "coastal", "lake") else 0.2)
    roughness = _number(terrain_raw.get("roughness"), 0.55)
    seed = int(_number(terrain_raw.get("seed"), float(signals.seed_from_prompt(prompt)))) % 2_147_483_647

    building_raw = raw.get("buildings") if isinstance(raw.get("buildings"), dict) else {}
    if not building_raw and isinstance(raw.get("buildings"), (int, float)):
        building_raw = {"count": raw.get("buildings")}
    building_count = int(_number(
        building_raw.get("count") or building_raw.get("number"),
        request.building_count(wish, theme).count,
    ))
    style = _pick(
        building_raw.get("style") or raw.get("architecture"),
        BUILDING_STYLES,
        STYLE_ALIASES,
        "cyberpunk" if theme == "cyberpunk" else "futuristic",
        "buildings.style",
        repairs,
    )
    min_height = _length(
        building_raw.get("min_height_m"), 18, "buildings.min_height_m", repairs,
        story_height_m,
    )
    raw_max_height = building_raw.get("max_height_m")
    if raw_max_height is None:
        raw_max_height = building_raw.get("height_m", building_raw.get("height"))
    if raw_max_height is None and building_raw.get("floors") is not None:
        raw_max_height = f"{building_raw['floors']} floors"
    max_height = _length(
        raw_max_height, 90, "buildings.max_height_m", repairs, story_height_m,
    )
    if building_raw.get("min_height_m") is None and max_height < min_height:
        min_height = max_height
        repairs.append("buildings.min_height_m: lowered to match the requested maximum height")
    raw_footprint = building_raw.get("footprint_m")
    if raw_footprint is None:
        raw_footprint = building_raw.get("footprint", 18)
    try:
        footprint, footprint_depth = parse_footprint(
            raw_footprint, story_height_m=story_height_m
        )
    except UnitParseError:
        repairs.append(f"buildings.footprint_m: could not read {raw_footprint!r}, used 18 m")
        footprint, footprint_depth = 18.0, 18.0
    if building_raw.get("footprint_depth_m") is not None:
        footprint_depth = _length(
            building_raw["footprint_depth_m"], footprint_depth,
            "buildings.footprint_depth_m", repairs, story_height_m,
        )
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
    if wish.leaves_out("roads"):
        if network != "none":
            repairs.append("roads.network: prompt requested no roads, cleared")
        network = "none"
    elif network == "none" and building_count > 0 and signals.mentions(text, r"roads?|streets?"):
        network = "grid"
        repairs.append("roads.network: prompt requested roads, restored 'grid'")
    main_roads = 0 if network == "none" else int(_number(
        road_raw.get("main_roads") or road_raw.get("count"), 4
    ))
    width = _length(
        road_raw.get("width_m"), 12, "roads.width_m", repairs, story_height_m
    )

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
        "natural": 480, "coastal": 180, "fantasy": 360, "cyberpunk": 45,
        "modern": 120, "industrial": 35, "post_apocalyptic": 25,
    }.get(theme, 80)
    vegetation_count = int(_number(vegetation_raw.get("count"), default_vegetation))
    species = _pick(
        vegetation_raw.get("species") or vegetation_raw.get("type"),
        SPECIES,
        SPECIES_ALIASES,
        request.tree_species(wish, theme) or "mixed",
        "vegetation.species",
        repairs,
    )

    water_raw = raw.get("water") if isinstance(raw.get("water"), dict) else {}
    if isinstance(raw.get("water"), list):
        kinds = {str(x).lower() for x in raw["water"]}
        water_raw = {"sea": "sea" in kinds or "ocean" in kinds, "river": "river" in kinds, "lake": "lake" in kinds}
    sea_default = preset in ("island", "mountainous_island", "coastal") or bool(
        signals.mentions(text, r"seas?|oceans?|harbou?rs?|beach|beaches|coast|coasts|coastal")
    )
    water = {
        "sea": _bool(water_raw.get("sea"), sea_default),
        "river": _bool(water_raw.get("river"), signals.mentions(text, r"rivers?|streams?|creeks?|brooks?")),
        "lake": _bool(water_raw.get("lake"), signals.mentions(text, r"lakes?|ponds?|lagoons?")),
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
        signals.infer_time_of_day(text, theme),
        "lighting.time_of_day",
        repairs,
    )
    weather = _pick(
        lighting_raw.get("weather"),
        WEATHERS,
        {
            "rain": "rain", "storm": "storm", "thunder": "storm", "snow": "snow", "blizzard": "snow",
            "fog": "foggy", "mist": "foggy", "cloud": "overcast",
        },
        signals.infer_weather(text),
        "lighting.weather",
        repairs,
    )
    fog = _number(lighting_raw.get("fog"), 0.45 if time_of_day == "night" else 0.2)
    neon = _bool(lighting_raw.get("neon"), theme == "cyberpunk" or signals.mentions(text, r"neon"))

    default_palette, default_accent, default_secondary = DEFAULT_ART.get(
        theme, ("cinematic", "#7fe8ff", "#ffd9a1")
    )
    if theme == "cyberpunk" or time_of_day == "night":
        default_palette = "neon" if theme == "cyberpunk" else default_palette
    art_raw = raw.get("art_direction") if isinstance(raw.get("art_direction"), dict) else {}
    if not art_raw and isinstance(raw.get("style"), dict):
        art_raw = raw["style"]
    palette = _pick(
        art_raw.get("palette") or art_raw.get("look") or raw.get("palette"),
        ART_PALETTES,
        ART_ALIASES,
        default_palette,
        "art_direction.palette",
        repairs,
    )
    accent = _hex_colour(
        art_raw.get("accent_color") or art_raw.get("accent"),
        default_accent,
        "art_direction.accent_color",
        repairs,
    )
    secondary = _hex_colour(
        art_raw.get("secondary_color") or art_raw.get("secondary"),
        default_secondary,
        "art_direction.secondary_color",
        repairs,
    )

    # Colours that the request names win over the planner's.
    named = signals.accent_colours(prompt)
    if named:
        accent, secondary = named[0], named[1] if len(named) > 1 else secondary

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

    people = request.people_count(wish, theme, building_count, request.building_count(wish, theme).homely)
    if not isinstance(raw.get("people"), dict):
        raw = {**raw, "people": {}}
    snow = terrain_raw.get("snow")
    plan = {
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
            "snow": snow if snow in SNOW else "auto",
        },
        "buildings": {
            "count": building_count,
            "style": style,
            "min_height_m": min_height,
            "max_height_m": max_height,
            "footprint_m": footprint,
            "footprint_depth_m": footprint_depth if footprint_depth != footprint else None,
            "district": district,
        },
        "roads": {
            "network": network,
            "width_m": width,
            "main_roads": main_roads,
            "sidewalks": _bool(road_raw.get("sidewalks"), True),
        },
        "props": props,
        "vegetation": {"species": species, "count": vegetation_count, "kinds": True},
        "people": {"count": min(60, max(0, round(_number((raw.get("people") or {}).get("count"), float(people)))))},
        "water": water,
        "lighting": {
            "time_of_day": time_of_day,
            "weather": weather,
            "fog": fog,
            "neon": neon,
        },
        "art_direction": {
            "palette": palette,
            "accent_color": accent,
            "secondary_color": secondary,
        },
        "district_focus": _text(raw.get("district_focus") or raw.get("district"))[:80] or "city center",
        "key_landmarks": _string_list(raw.get("key_landmarks") or raw.get("landmarks"), 8, repairs, "key_landmarks"),
        "assumptions": _string_list(raw.get("assumptions"), 8, repairs, "assumptions"),
        "not_built": request.not_built(wish),
        "heard": sound_mix.asked_for(prompt),
    }
    repairs.extend(request.hold_plan_to(plan, wish))
    return plan, repairs
