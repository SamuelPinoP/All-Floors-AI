"""Offices, high towers and blocks of flats that somebody asks for in the chat, read from their words by rules (#408).

As with houses, several designs come first and one is built once it is picked. Each of them can be walked into.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.schemas import EnvironmentBlueprint
from app.services.designs import NoDesign
from app.services.houses import _BY_ROAD, _COLORS, _COUNTS, _FILLERS, _FLOORS, _HIGH, _KIND, _OLD, _SIZES, NUMBERS
from app.services.houses import _SPOOKY, _STAIRS, _WHERE, _WIDE, _number, _says
from app.services.houses import command_of  # noqa: F401  the same for every design that holds an edit
from app.services.scene_edits import AddObject, new_object
from app.units import UnitParseError, parse_footprint

COUNT = 4
MOST_AT_ONCE = 6
# Floors, and metres of one with what is over and under it.
MOST_FLOORS = {"office": 60, "skyscraper": 70, "flats": 20}
LEAST_FLOORS = {"office": 4, "skyscraper": 6, "flats": 3}
STOREY = {"office": 3.5, "skyscraper": 3.5, "flats": 3.1}
WIDEST, LEAST = (46.0, 40.0), (12.0, 11.0)
# What somebody climbs. Above that a block has a lift to its roof (frontend/src/viewport/buildings/stairs.ts).
CLIMBED = 7

_BUILDING = r"(?:building|block|tower|house|complex)"
_FLATS = rf"(?:apartment|condo(?:minium)?) {_BUILDING}s?|{_BUILDING}s? of (?:flats|apartments)"
_OFFICE = rf"office {_BUILDING}s?|(?:company|business) (?:building|tower)s?"
_TOWER = r"sky-?\s?scrapers?|high-?\s?rises?(?: buildings?)?|tower blocks?|(?:glass|city) towers?"
# What these are called in a sentence about several things. There "a house with an office" is still a house.
NOUNS = rf"{_FLATS}|{_OFFICE}|{_TOWER}"
_FLATS, _OFFICE, _TOWER = rf"{_FLATS}|apartments?|flats", rf"{_OFFICE}|offices?", rf"{_TOWER}|towers?"
_GLASS, _STEPPED = r"glass|glassy|futuristic|shiny", r"stepped|stone|art deco|classic|traditional"
_WALLS = {"brick": r"bricks?", "metal": r"metal|steel", "concrete": r"plaster|concrete"}
_LOOKS = "|".join([_SPOOKY, _OLD, *_SIZES.values(), "high|slim|thin|narrow|modern|luxury|fancy", *_COLORS,
                   *_WALLS.values(), _GLASS, _STEPPED, _KIND])
# "A 100 m tall skyscraper", "a 20-story tower".
_TALL = (rf"\d+(?:\.\d+)?[ -]?(?:m|met(?:re|er)s?|ft|feet|foot)(?:[ -](?:high|tall))?"
         rf"|(?:\d+|{'|'.join(NUMBERS)})[ -](?:floors?|stor(?:y|ies|eys?))")
_START = re.compile(
    r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to|let's|lets) )*"
    r"(?:(?P<verb>add|create|place|build|make|bring|put|generate|give me|i want|i need|i'd like) )"
    r"(?:me |us |in |here )?"
    rf"(?P<how>another|a second|a third|one more|a new|a|an|some|\d+|{'|'.join(_COUNTS)}) ?"
    rf"(?P<looks>(?:(?:{_LOOKS}|{_TALL}|and|or|but|very|really|super|,) ?)*?)"
    rf"(?P<noun>{_FLATS}|{_OFFICE}|{_TOWER})\b(?P<rest>.*)", re.I)
# "An office chair" is a chair, and "a tower bridge" a bridge.
_ELSE = re.compile(
    r"\s*(?:'s|chairs?|desks?|tables?|lamps?|plants?|workers?|supplies|room|floor|key|bridge|crane|clock|bell|door"
    r"|window|roof|sign|defen[cs]e|of)\b", re.I)
_LIFT = re.compile(
    r"\b(?:with |and |has |have |that has )*(?:an? |some |the |working )*(?:lifts?|elevators?)"
    r"(?: (?:inside|in it|to the (?:top|roof)|that works?))*\b", re.I)
_ROOF = re.compile(
    r"\b(?:with |and |has |have |that has )*(?:an? |the )?(?:roof ?tops?|roof terraces?|roof gardens?|flat roofs?"
    r"|roof)(?: (?:i|you|we|people|players?) can (?:walk|stand|go|get|be) on(?:to)?| access)?\b", re.I)
_LOOK_OF = re.compile(
    rf"\b(?:with |and |has |have |made |built |out |of |from |in )*(?:{'|'.join([*_COLORS, *_WALLS.values(), _GLASS])})"
    r"(?: ?(?:walls?|windows?))?\b", re.I)


@dataclass
class Recipe:
    """What the designs of a message are made from."""

    noun: str = "office"
    size: str = ""
    floors: int | None = None
    height: float | None = None
    footprint: tuple[float, float] | None = None
    color: str = ""
    walls: str = ""
    glass: bool = False
    stepped: bool = False
    slim: bool = False
    count: int = 1
    lift: bool = False
    left_out: str = ""
    where: str = ""
    # Designs that were shown already.
    seen: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Plan:
    name: str
    says: str
    style: str
    walls: str
    color: str
    width: float
    depth: float
    floors: int
    roof: str = "flat"


_PLANS: dict[str, tuple[Plan, ...]] = {
    "office": (
        Plan("Glass office", "Glass on all sides, with a steel frame", "futuristic", "metal", "#9fb4c4", 20, 18, 9),
        Plan("Stepped office", "Pale stone that gets slimmer as it climbs", "stepped", "concrete", "#d8cfbf", 22, 20,
             12),
        Plan("Wide office", "Long and low, with glass between dark lines", "futuristic", "metal", "#4d5761", 32, 20, 6),
        Plan("Dark office tower", "Dark stone in steps, with bronze windows", "stepped", "concrete", "#4a4643", 20, 20,
             15),
        Plan("Slim glass office", "Narrow and high", "futuristic", "metal", "#c9b08c", 17, 16, 14),
        Plan("Sandstone office", "Warm stone in steps", "stepped", "concrete", "#c4a47c", 24, 21, 10),
    ),
    "skyscraper": (
        Plan("Glass skyscraper", "Glass from the street to the top", "futuristic", "metal", "#8aa4b8", 26, 24, 26),
        Plan("Stepped skyscraper", "Pale stone that gets slimmer as it climbs", "stepped", "concrete", "#d3cbbb", 28,
             26, 32),
        Plan("Slim skyscraper", "The narrowest and the highest", "futuristic", "metal", "#aab3b8", 20, 19, 38),
        Plan("Black skyscraper", "Dark stone in steps under a mast", "stepped", "concrete", "#38383c", 26, 25, 28),
        Plan("Wide skyscraper", "A broad glass front", "futuristic", "metal", "#5a6a78", 38, 24, 22),
        Plan("Red stone skyscraper", "Red stone in steps", "stepped", "concrete", "#8f5442", 27, 26, 24),
    ),
    "flats": (
        Plan("White flats", "White walls and balconies under a flat roof", "modern", "concrete", "#ece7dc", 18, 14, 4),
        Plan("Brick flats", "Red brick and balconies", "modern", "brick", "#a86a50", 20, 14, 5),
        Plan("Old town house", "A roof that slopes on all sides, and shops at the street", "classic", "concrete",
             "#d9c7a0", 17, 13, 5, "hip"),
        Plan("Tall brick block", "Dark brick, high and plain", "modern", "brick", "#7a5044", 20, 15, 10),
        Plan("Yellow flats", "Warm walls and balconies", "modern", "concrete", "#d9b56c", 22, 14, 6),
        Plan("Grey tower block", "Bare concrete, high and plain", "modern", "concrete", "#9a9a96", 19, 15, 12),
    ),
}
_NAMES = {"office": "office buildings", "skyscraper": "skyscrapers", "flats": "blocks of flats"}


def read(message: str, preview: dict[str, Any], selected_object_id: str | None = None) -> Recipe | None:
    """What kind of office, tower or block a sentence asks for, or None when it asks for something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _START.fullmatch(text)
    if not match or _ELSE.match(match["rest"]) or _says(r"like|except|unless|don't|not", match["rest"]):
        return None
    looks, noun = match["looks"] or "", match["noun"].casefold()
    # Numbers can stand on either side of the noun.
    rest = f" {looks} {match['rest'].strip()}"
    kind = next(name for name, words in {"flats": _FLATS, "office": _OFFICE, "skyscraper": _TOWER}.items()
                if re.fullmatch(words, noun, re.I))
    # A tower of old stones belongs to a castle.
    if re.fullmatch("towers?", noun) and _says(rf"stone|castle|{_OLD}|{_WALLS['brick']}|wood(?:en)?", looks):
        return None
    made = Recipe(noun=kind)
    how = match["how"].casefold()
    many = int(how) if how.isdigit() else _COUNTS.get(how, 2 if how == "some" else 1)
    made.count = min(MOST_AT_ONCE, max(1, many))

    def take(pattern: re.Pattern[str]) -> re.Match[str] | None:
        nonlocal rest
        found = pattern.search(rest)
        if found and found.group(0).strip():
            rest = rest[:found.start()] + " " + rest[found.end():]
            return found
        return None

    if floors := take(_FLOORS):
        made.floors = max(LEAST_FLOORS[kind], min(MOST_FLOORS[kind], _number(floors["n"])))
    if high := take(_HIGH):
        made.height = float(high["n"]) * (0.3048 if high["unit"].casefold().startswith("f") else 1)
    if wide := take(_WIDE):
        try:
            made.footprint = parse_footprint(wide["size"])
        except UnitParseError:
            return None
    made.lift = bool(take(_LIFT))
    take(_STAIRS)
    take(_ROOF)
    if (where := take(_WHERE)) and not _BY_ROAD.search(where.group(0)):
        made.where = where.group(0).strip()[:60]
    about = f"{noun} {rest}"
    made.size = next((name for name in ("huge", "small", "big") if _says(_SIZES[name], about)), "")
    made.slim = _says("slim|thin|narrow", about)
    made.glass, made.stepped = _says(_GLASS, about), _says(_STEPPED, about)
    made.color = next((value for name, value in _COLORS.items() if _says(name, about)), "")
    made.walls = next((name for name, words in _WALLS.items() if _says(words, about)), "")
    left = re.sub(rf"\b(?:{_LOOKS})\b", " ", _LOOK_OF.sub(" ", rest), flags=re.I)
    left = re.sub(r"\s+", " ", _FILLERS.sub(" ", left)).strip(" -'")
    small = r"a|an|the|it|of|is|to|so|i|for|me|very|really|some|walls?|has|have|made|from"
    if not re.search(r"[a-z]{2,}", left, re.I) or re.fullmatch(rf"(?:(?:{small}) ?)+", left, re.I):
        # An office can't look haunted yet, so the answer says so.
        left = next(iter(re.findall(rf"\b(?:{_SPOOKY})\b", about, re.I)), "")
    made.left_out = left[:80]
    return made


def _measures(recipe: Recipe, plan: Plan, wide: float, high: float) -> tuple[tuple[float, float, float], int]:
    """How big one design is, and its floors."""
    grow = {"small": 0.8, "": 1.0, "big": 1.25, "huge": 1.5}[recipe.size]
    kind, floors, flats = recipe.noun, recipe.floors, recipe.noun == "flats"
    if floors is None and recipe.height:
        floors = round(recipe.height / STOREY[kind])
    if floors is None:
        usual = plan.floors * (min(1.25, grow) if flats else grow)
        floors = max(CLIMBED + 2 if recipe.lift and flats else 4, round(usual))
    # Three floors only where somebody asks for them: a block so low is built like a villa.
    least = min(floors, CLIMBED + 1 if recipe.lift and flats else 4)
    floors = max(3, least, min(MOST_FLOORS[kind], round(floors * high)))
    share = grow * (0.8 if recipe.slim else 1.0)
    width, depth = recipe.footprint or (plan.width * share, plan.depth * share)
    if flats and floors > CLIMBED and not recipe.footprint:
        # Stairs and a lift beside each other need a deep hallway.
        width, depth = max(18.0, width), max(14.0, depth)
    width, depth = (min(most, max(least, value)) for value, most, least in zip(
        (width * wide, depth / wide), WIDEST, LEAST, strict=True))
    over = 2.6 if plan.roof != "flat" else 1.2 if flats else 3.0
    height = recipe.height * high if recipe.height else floors * STOREY[kind] + over
    return (round(width, 1), round(min(260.0, max(9.0, height)), 1), round(depth, 1)), floors


def _command(recipe: Recipe, plan: Plan, seed: int, wide: float = 1.0, high: float = 1.0) -> dict[str, Any]:
    """The edit that builds one design. Where it stands is found later."""
    size, floors = _measures(recipe, plan, wide, high)
    columns = max(3, min(15, round(size[0] / 4.4)))
    return {
        "type": "add_object", "kind": "building", "label": plan.name, "position": (0, 0, 0), "size": size,
        "floors": floors, "style": plan.style, "wall_material": recipe.walls or plan.walls, "roof": plan.roof,
        "color": recipe.color or plan.color, "door": True, "window_grid": (columns + 1 - columns % 2, min(16, floors)),
        "seed": seed,
    }


def _plans(recipe: Recipe, rng: random.Random) -> list[Plan]:
    """Designs that fit, those not shown yet first."""
    plans = list(_PLANS[recipe.noun])
    if recipe.noun == "flats" and (recipe.lift or (recipe.floors or 0) > CLIMBED):
        # A pitched roof has nothing to walk on, so no lift goes there.
        plans = [plan for plan in plans if plan.roof == "flat"]
    if recipe.seen:
        rng.shuffle(plans)
    plans.sort(key=lambda plan: (
        recipe.seen.count(plan.name), recipe.glass and plan.style != "futuristic",
        recipe.stepped and plan.style not in ("stepped", "classic"),
        bool(recipe.walls) and recipe.noun == "flats" and plan.walls != recipe.walls))
    return plans[:COUNT]


# Versions of a design that somebody liked.
_VERSIONS = (
    ({"high": 1.35}, "Higher", "More floors"), ({"high": 0.7}, "Lower", "Fewer floors"),
    ({"wide": 1.25}, "Wider", "Wider, and less deep"), ({"wide": 0.82}, "Deeper", "Narrower at the front, and deeper"),
)


def make(recipe: Recipe, blueprint: EnvironmentBlueprint, like: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Four designs that differ in shape, or versions of the one somebody liked."""
    rng = random.Random(uuid.uuid4().hex)
    if like:
        every = _PLANS[recipe.noun]
        plans = [next((plan for plan in every if plan.name == like["plan"]), every[0])] * COUNT
    else:
        plans = _plans(recipe, rng)
        recipe.seen += [plan.name for plan in plans]
    made = []
    for i, plan in enumerate(plans):
        change, name, says = _VERSIONS[i] if like else ({}, "", plan.says)
        command = _command(recipe, plan, rng.randrange(100_000), **change)
        if name:
            command["label"] = f"{name} {plan.name[0].lower()}{plan.name[1:]}"
        says += f", {command['floors']} floors"
        if recipe.noun == "flats" and command["floors"] > CLIMBED:
            says += " and a lift"
        design_id = uuid.uuid4().hex[:10]
        thing = new_object(blueprint, AddObject.model_validate(command), [], f"design_{design_id}")
        made.append({"id": design_id, "name": command["label"], "differs": says, "plan": plan.name, "thing": thing,
                     "command": command})
    return made


def another(
    recipe: Recipe, kept: dict[str, Any], blueprint: EnvironmentBlueprint, liked: dict[str, Any] | None
) -> dict[str, Any]:
    """One more round of designs."""
    if len(kept["rounds"]) >= 12:
        raise NoDesign("That's a lot of designs. Pick one, or describe another building.")
    title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}" if liked else "Others"
    return {"title": title, "designs": make(recipe, blueprint, liked)}


def _inside(recipe: Recipe, shown: list[dict[str, Any]]) -> str:
    """How somebody gets up in them."""
    if recipe.noun != "flats":
        return " A lift in the lobby goes up to a floor with desks and to the roof."
    high = [design["command"]["floors"] > CLIMBED for design in shown]
    if all(design["command"]["floors"] < 4 for design in shown):
        return " Stairs go up to every floor."
    if all(high):
        return " Stairs go up to the flats, and a lift to the roof."
    return " Stairs go up to the flats" + (", and in the high ones a lift goes to the roof." if any(high) else ".")


def _missing(recipe: Recipe) -> str:
    return f" I didn't understand \"{recipe.left_out}\", so I left that out." if recipe.left_out else ""


def offer(recipe: Recipe, shown: list[dict[str, Any]], where: str | None) -> str:
    """What the chat says beside the designs, before one of them is built."""
    said = f"Here are {len(shown)} {_NAMES[recipe.noun]} to pick from. You can walk into each of them."
    said += _inside(recipe, shown)
    if where:
        said += f" The one you pick goes {where}."
    elif recipe.where:
        said += f" I can't find \"{recipe.where}\" here, so click where it should stand once you've picked."
    else:
        said += " Then click where it should stand."
    return said + _missing(recipe)


def answer(recipe: Recipe, shown: list[dict[str, Any]]) -> str:
    """What the chat says once several stand."""
    said = f"Built {recipe.count} {_NAMES[recipe.noun]}." + _inside(recipe, shown)
    if recipe.where:
        said += f" I can't find \"{recipe.where}\" yet, so they stand where you were looking. Drag one to move it."
    return said + _missing(recipe)
