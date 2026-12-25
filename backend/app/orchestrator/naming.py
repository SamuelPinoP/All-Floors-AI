"""Names and descriptions for worlds that are planned without the local AI."""

from __future__ import annotations

import random

# First words by what the land feels like, last words by its shape.
FIRST = {
    "land": "Willow Amber Alder Juniper Linden Larkspur Copper Fern Hazel Meadow Rowan Thistle Birch Clover Heron "
            "Swallow Barley Foxglove Maple Kestrel",
    "high": "Frost Granite Eagle Silver Cloud Iron North Winter Marble Falcon Slate Cedar",
    "dry": "Rust Ochre Sand Coyote Red Sunbaked Cinder Lizard Dusty Saffron",
    "sea": "Tide Coral Gull Driftwood Lantern Salt Palm Turtle Sail Anchor Shell",
    "neon": "Neon Violet Chrome Midnight Electric Static Magenta Glass Signal Pulse",
    "works": "Iron Foundry Copper Boiler Anvil Furnace Rivet Cinder",
    "ruin": "Ash Hollow Rust Ember Broken",
    "tale": "Elder Moon Ivy Raven Whisper Mist Dragon",
}
FEELS = {
    "cyberpunk": "neon", "industrial": "works", "post_apocalyptic": "ruin", "fantasy": "tale",
    "island": "sea", "mountainous_island": "sea", "coastal": "sea",
    "mountains": "high", "plateau": "high", "canyon": "dry",
}
LAST = {
    "island": "Isle Cay Island",
    "mountainous_island": "Isle Rock Island",
    "coastal": "Bay Cove Point Shore",
    "mountains": "Peaks Ridge Summit",
    "valley": "Valley Dale Glen",
    "canyon": "Canyon Gorge Mesa",
    "plateau": "Plateau Tableland Heights",
    "lake": "Lake Water Mere",
    "hills": "Hills Downs Fields",
    "flat": "Plain Fields Meadows",
}
PLACES = {
    "island": "island",
    "mountainous_island": "mountain island",
    "coastal": "stretch of coast",
    "mountains": "mountain range",
    "valley": "valley",
    "canyon": "canyon",
    "plateau": "high plateau",
    "lake": "lake and the land around it",
    "hills": "land of hills",
    "flat": "wide plain",
}
WHEN = {"dawn": "at dawn", "day": "", "dusk": "at dusk", "night": "at night"}
SKIES = {"overcast": "under gray clouds", "foggy": "in the fog", "rain": "in the rain"}


def world_name(theme: str, preset: str, *, homely: bool, urban: bool, lake: bool, seed: int) -> str:
    """A name that fits the land. The same words always give the same one."""
    roll = random.Random(seed)
    first = FEELS.get(theme) or FEELS.get(preset, "land")
    last = LAST[preset]
    if theme == "cyberpunk":
        last = "District Heights Row Quarter"
    elif homely:
        last = "Green Hollow Cross End Bridge"
    elif urban:
        last = "Harbor Port" if first == "sea" else "City Park Square"
    elif lake and preset != "canyon":
        last = LAST["lake"]
    return f"{roll.choice(FIRST[first].split())} {roll.choice(last.split())}"


def world_summary(
    preset: str, time_of_day: str, weather: str, *, homely: bool, urban: bool, buildings: int, trees: int,
    people: int, river: bool, lake: bool, sea: bool,
) -> str:
    """One sentence with what is in the world."""
    def some(count: int, one: str, many: str) -> str:
        return f"{count} {one if count == 1 else many}"

    def a(thing: str) -> str:
        return f"{'an' if thing[0] in 'aeiou' else 'a'} {thing}"

    place = PLACES[preset]
    if buildings:
        kind = "village" if homely else "city" if urban else "settlement"
        near = {"hills": "in the hills", "mountains": "in the mountains", "coastal": "by the sea", "lake": "by a lake"}
        ground = near.get(preset) or f"{'in' if preset in ('valley', 'canyon') else 'on'} {a(place)}"
        place = f"{kind} {ground}"
    holds = [
        some(buildings, "building", "buildings") if buildings else "", "a river" if river else "",
        "a lake" if lake and preset != "lake" else "", "the sea" if sea and buildings and preset != "coastal" else "",
        some(trees, "tree", "trees") if trees else "", some(people, "person", "people") if people else "",
    ]
    holds = [item for item in holds if item]
    listed = f"{', '.join(holds[:-1])} and {holds[-1]}" if len(holds) > 1 else "".join(holds)
    scene = " ".join(filter(None, (a(place).capitalize(), WHEN[time_of_day], SKIES.get(weather))))
    return scene + (f", with {listed}." if listed else ".")
