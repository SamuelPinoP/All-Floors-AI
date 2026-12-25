"""A dense city at night for tests and evaluations: towers, streets, signs and water in one blueprint."""

from typing import Any

NEON_HARBOR: dict[str, Any] = {
    "name": "Neon Harbor",
    "summary": "A cyberpunk river district at night, cut by neon-lit streets and a dark harbor.",
    "theme": "cyberpunk",
    "terrain": {
        "preset": "coastal",
        "size_m": 800,
        "relief_m": 64,
        "water_coverage": 0.45,
        "roughness": 0.5,
        "seed": 20261,
    },
    "buildings": {
        "count": 14,
        "style": "cyberpunk",
        "min_height_m": 42,
        "max_height_m": 118,
        "footprint_m": 24,
        "district": "core",
    },
    "roads": {"network": "grid", "width_m": 14, "main_roads": 4, "sidewalks": True},
    "props": [
        {"kind": "streetlight", "count": 40},
        {"kind": "vehicle", "count": 12},
        {"kind": "neon_sign", "count": 12},
        {"kind": "vending_machine", "count": 6},
        {"kind": "bench", "count": 6},
    ],
    "vegetation": {"species": "mixed", "count": 60},
    "water": {"sea": True, "river": True, "lake": False},
    "lighting": {"time_of_day": "night", "weather": "clear", "fog": 0.45, "neon": True},
    "art_direction": {"palette": "neon", "accent_color": "#ff4fd8", "secondary_color": "#4ff0ff"},
    "district_focus": "waterfront",
    "key_landmarks": ["Central plaza", "Neon skyline", "River promenade"],
    "assumptions": [
        "Bundled sample blueprint, not AI-generated.",
        "M2 terrain engine with erosion and hydrology; M3 detailed procedural assets; PBR materials are planned.",
    ],
}
