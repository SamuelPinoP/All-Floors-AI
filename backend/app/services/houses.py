"""Houses that somebody asks for in the chat, read from their words by rules (#523).

One is built at once. Others that differ in shape wait with the message, so a press swaps it for another.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.orchestrator.signals import NUMBER_WORDS as NUMBERS
from app.schemas import EnvironmentBlueprint
from app.services.designs import NoDesign
from app.services.scene_edits import AddObject, new_object
from app.units import UnitParseError, parse_footprint

COUNT = 4
MOST_AT_ONCE = 6
MOST_FLOORS = 4
# The widest a house gets, so that its rooms still make sense.
WIDEST = (30.0, 21.0)
STOREY = 3.1

# What can wait in the front room: what the answer calls it, and the words that ask for it.
SURPRISES: dict[str, tuple[str, str]] = {
    "chest": ("an old treasure chest", r"(?:treasure )?chests?|treasures?|gold"),
    "crystal": ("a crystal that glows", r"(?:magic |glowing )?crystals?|magic"),
    "telescope": ("a brass telescope", r"telescopes?"),
    "gramophone": ("a gramophone", r"gramophones?|record players?|music box(?:es)?"),
    "old_book": ("a book that nobody has closed", r"(?:old |spell |magic )?books?|diar(?:y|ies)|secrets?|stor(?:y|ies)",
    ),
}
_SPOOKY = r"creepy|scary|spooky|haunted|horror|ghostly|gothic|abandoned|eerie|sinister|frightening|terrifying|dark"
_OLD = r"old|ancient|ruined"
_SIZES = {
    "small": r"small|little|tiny|cozy|cosy", "big": r"big|large|tall|wide|spacious|grand",
    "huge": r"huge|giant|enormous|massive|gigantic|very big|really big", "bigger": r"bigger|larger",
}
_COLORS = {
    "white": "#eeeae0", "red": "#b0473a", "blue": "#5f7f9a", "green": "#6f8a68", "yellow": "#dcbf6e",
    "black": "#3a3a3c",
    "grey": "#9a9a96", "gray": "#9a9a96", "brown": "#7d5a3c", "pink": "#d9a5a0", "orange": "#cf8a4e",
    "purple": "#7d6a8f",
    "beige": "#dccfb2",
}
_WALLS = {
    "brick": r"bricks?", "timber": r"wood(?:en)?|timber|logs?", "metal": r"metal|steel",
    "concrete": r"plaster|concrete|stone",
}
_ROOFS = {"flat": r"flat", "gable": r"pointed|pitched|steep", "hip": r"sloped|sloping"}
_STYLES = r"modern|classic|traditional"
_NOUNS = r"houses?|homes?|mansions?|manors?|cottages?|cabins?|villas?"
_KIND = r"nice|cool|beautiful|pretty|great|good|interesting|new|empty"
_LOOKS = "|".join([_SPOOKY, _OLD, *_SIZES.values(), *_COLORS, *_WALLS.values(), _STYLES, _KIND])
_COUNTS = {word: number for word, number in NUMBERS.items() if 2 <= number <= MOST_AT_ONCE}
_START = re.compile(
    r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to|let's|lets) )*"
    r"(?:(?P<verb>add|create|place|build|make|bring|put|generate|give me|i want|i need|i'd like) )"
    r"(?:me |us |in |here )?"
    rf"(?P<how>another|a second|a third|one more|a new|a|an|some|\d+|{'|'.join(_COUNTS)})? ?"
    rf"(?P<looks>(?:(?:{_LOOKS}|and|or|but|very|really|super|,) ?)*?)"
    rf"(?P<noun>{_NOUNS})(?P<also>(?: or (?:a )?(?:{_NOUNS}|mention))*)\b(?P<rest>.*)",
    re.I,
)
# What stands at the front of a house and isn't one.
_FILLERS = re.compile(
    r"\b(?:to|in|into|on|for) (?:the|this|my|our) (?:world|map|scene|land|game|island|village|town)\b"
    r"|\b(?:(?:so|so that|that|which|where|for me|to) )?(?:i |we |you |me |people )?(?:can |could |may |want to )?"
    r"(?:explore|enter|walk (?:in|into|through|around)|go (?:in|into|inside)|look around|play)"
    r"(?: (?:it|in|inside|there|around))*\b"
    r"|\b(?:please|here|there|now|too|as well|inside|in it|and|but|that is|that's|which is|it is|it should be|with)\b"
    r"|[.,!]",
    re.I,
)
_INSIDE = re.compile(
    r"\b(?:with |and |has |have |put |containing )*"
    r"(?:something|anything|some things?|things|stuff|a surprise|surprises|an? \w+ thing)"
    r"(?: (?:very |really )?(?:interesting|cool|fun|special|surprising|hidden|secret|mysterious|scary|creepy|unusual"
    r"|nice|good|to find|to discover|to see))*"
    r"(?: (?:inside(?: it| of it)?|in it|in there|within|to find|to discover))*",
    re.I,
)
_BIGGER = re.compile(
    r"\b(?:(?:but|and|that is|that's|which is|much|even|way) )*(?:bigger|larger|twice as big|twice the size)"
    r"(?: than (?:the |this |that |my )?(?:other|last|first|old|one|house|home|it|before)(?: one)?)?",
    re.I,
)
_FLOORS = re.compile(
    rf"\b(?:with |has |have |and |of )*(?P<n>\d+|{'|'.join(NUMBERS)})"
    r"[ -](?:floors?|stor(?:y|ies|eys?))\b(?: high| tall)?",
    re.I,
)
_HIGH = re.compile(
    r"\b(?:with |and |that is )*(?P<n>\d+(?:\.\d+)?) ?(?P<unit>m|metres?|meters?|ft|feet)(?: (?:high|tall))\b", re.I
)
_WIDE = re.compile(
    r"\b(?:with |and |of )*(?:a )?(?P<size>\d+(?:\.\d+)? ?(?:by|x) ?\d+(?:\.\d+)? ?(?:m|metres?|meters?|ft|feet))"
    r"(?: (?:footprint|big|large))?\b",
    re.I,
)
_STAIRS = re.compile(r"\b(?:with |and |has |have )*(?:some |a )?(?:stairs?|staircase|stairway)\b", re.I)
_WALLS_OF = re.compile(
    rf"\b(?:with |and |has |have |made |built |out |of |from )*(?:(?:{'|'.join(_COLORS)}) )?"
    rf"(?:{'|'.join(_WALLS.values())})?(?: ?walls?)?\b",
    re.I,
)
_ROOF_OF = re.compile(rf"\b(?:with |and |has |have )*(?:a |an )?(?P<roof>{'|'.join(_ROOFS.values())}) roofs?\b", re.I)
# Words that say where. The place is found from the whole message (placing.py).
_WHERE = re.compile(
    r"\b(?:by|beside|near|next to|close to|at|in front of|behind|between|along|across from|on top of|on"
    r"|in(?= (?:the |a )?(?:woods?|forests?|mountains?|hills?|valleys?|middle|cent(?:er|re)|desert|snow)))"
    r" (?:the |a |this |that |my )?.+$", re.I)
_BY_ROAD = re.compile(r"\b(?:road|street|path|lane)s?\b", re.I)


@dataclass
class Recipe:
    """What the designs of a message are made from."""

    noun: str = "house"
    spooky: bool = False
    size: str = ""
    floors: int = 1
    height: float | None = None
    footprint: tuple[float, float] | None = None
    # Metres of the house it has to be bigger than.
    than: tuple[float, float] | None = None
    color: str = ""
    walls: str = ""
    roof: str = ""
    modern: bool = False
    surprise: str = ""
    count: int = 1
    # What the answer has to say about: stairs, words that nothing was made of, and a place that wasn't looked for.
    stairs: bool = False
    left_out: str = ""
    where: str = ""
    # Ways to build that were shown already.
    seen: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Plan:
    name: str
    says: str
    style: str
    roof: str
    walls: str
    color: str
    # Of the usual width, depth and height.
    size: tuple[float, float, float] = (1.0, 1.0, 1.0)


_PLAIN = (
    Plan("White cottage", "White walls under a pointed roof", "classic", "gable", "concrete", "#e9e1d0"),
    Plan("Brick house", "Red brick, and a roof that slopes on all sides", "classic", "hip", "brick", "#a65b42",
         (1.05, 0.95, 1.05)),
    Plan("Wooden house", "Painted boards, long and low", "classic", "gable", "timber", "#7f95a3", (1.2, 0.88, 0.95)),
    Plan("Modern villa", "Large windows under a flat roof", "modern", "flat", "concrete", "#f2f0e8", (1.25, 1.0, 0.68)),
    Plan("Farmhouse", "Dark red boards and a steep roof", "classic", "gable", "timber", "#7a3b32", (1.1, 1.0, 1.15)),
    Plan("Yellow house", "Warm walls and a roof that slopes on all sides", "classic", "hip", "concrete", "#dcbf6e",
         (0.95, 1.05, 1.0)),
)
_SPOOKY_PLANS = (
    Plan("Black manor", "Black boards, boarded windows and a tower", "classic", "gable", "timber", "#45413d"),
    Plan("Sooty brick manor", "Dark brick, and a roof that slopes on all sides", "classic", "hip", "brick", "#5a3a33",
         (1.1, 0.95, 0.95)),
    Plan("Grey manor", "Stained walls behind dead vines", "classic", "gable", "concrete", "#77756a", (1.2, 0.9, 1.05)),
    Plan("Pale manor", "Boards that lost their paint long ago", "classic", "hip", "timber", "#8d8b80", (0.9, 1.1, 1.1)),
)
# Width, depth and height of one floor under its roof.
_USUAL = {"small": (8.0, 7.2, 5.3), "": (11.0, 9.0, 6.2), "big": (17.0, 12.5, 7.8), "huge": (23.0, 15.5, 9.4)}


def _number(word: str) -> int:
    return int(word) if word.isdigit() else NUMBERS[word.casefold()]


def _says(pattern: str, words: str) -> bool:
    return bool(re.search(rf"\b(?:{pattern})\b", words, re.I))


def read(message: str, preview: dict[str, Any], selected_object_id: str | None = None) -> Recipe | None:
    """What kind of house a sentence asks for, or None when it asks for something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _START.fullmatch(text)
    # "Make house red" is about a house that stands there.
    if not match or (match["verb"].casefold() == "make" and not match["how"] and not match["looks"]):
        return None
    looks, rest, noun = match["looks"] or "", " " + match["rest"].strip(), match["noun"].casefold().rstrip("s")
    if re.match(r"\s*(?:'s|for sale|key|number|party|plant)\b", rest, re.I) or _says(
            r"like|except|unless|don't|not", rest):
        return None
    grand = noun in ("mansion", "manor") or _says(r"mansions?|manors?|mention", match["also"] or "")
    made = Recipe(noun="mansion" if grand else noun)
    how = (match["how"] or "a").casefold()
    many = int(how) if how.isdigit() else _COUNTS.get(how, 2 if how == "some" else 1)
    made.count = min(MOST_AT_ONCE, max(1, many))

    def take(pattern: re.Pattern[str]) -> re.Match[str] | None:
        nonlocal rest
        found = pattern.search(rest)
        if found and found.group(0).strip():
            rest = rest[:found.start()] + " " + rest[found.end():]
            return found
        return None

    bigger = take(_BIGGER)
    if floors := take(_FLOORS):
        made.floors = max(1, min(MOST_FLOORS, _number(floors["n"])))
    if high := take(_HIGH):
        made.height = float(high["n"]) * (0.3048 if high["unit"].casefold().startswith("f") else 1)
    if wide := take(_WIDE):
        try:
            made.footprint = parse_footprint(wide["size"])
        except UnitParseError:
            return None
    made.stairs = bool(take(_STAIRS))
    if roof := take(_ROOF_OF):
        made.roof = next(name for name, words in _ROOFS.items() if _says(words, roof["roof"]))
    inside = take(_INSIDE)
    for name, (_, words) in SURPRISES.items():
        lead = r"(?:with |and |has |have )*(?:an? |some |the )?(?:hidden |secret )?"
        tail = r"(?: (?:inside|in it|to find|hidden))*"
        if take(re.compile(rf"\b{lead}(?:{words}){tail}\b", re.I)):
            made.surprise = name
            break
    if (where := take(_WHERE)) and not _BY_ROAD.search(where.group(0)):
        made.where = where.group(0).strip()[:60]
    about = f"{looks} {rest}"
    made.spooky = _says(_SPOOKY, about) or (_says(_OLD, looks) and made.noun == "mansion")
    made.modern = _says("modern", about) or made.noun == "villa"
    made.size = next((name for name in ("huge", "small", "big") if _says(_SIZES[name], about)), "")
    if bigger or _says(_SIZES["bigger"], looks):
        made.size, made.than = "big", _last_house(preview, selected_object_id)
    for name, value in _COLORS.items():
        if _says(name, about):
            made.color = value
    made.walls = next((name for name, words in _WALLS.items() if _says(words, about)), "")
    if inside and not made.surprise:
        made.surprise = "any"
    # What is left once everything known is taken out was not understood.
    left = _WALLS_OF.sub(lambda found: " " if found.group(0).strip() else "", rest)
    left = re.sub(r"\s+", " ", re.sub(rf"\b(?:{_LOOKS})\b", " ", left, flags=re.I))
    left = re.sub(r"\s+", " ", _FILLERS.sub(" ", left)).strip(" -'")
    small = r"a|an|the|it|of|is|to|so|i|for|me|very|really|some|walls?|has|have"
    if re.search(r"[a-z]{2,}", left, re.I) and not re.fullmatch(rf"(?:(?:{small}) ?)+", left, re.I):
        made.left_out = left[:80]
    return made


def _last_house(preview: dict[str, Any], selected_object_id: str | None) -> tuple[float, float] | None:
    """How wide and deep the house is that somebody means by "bigger": the selected one, or the newest."""
    homes = [obj for obj in preview.get("objects") or [] if obj.get("kind") == "building"]
    chosen = next((obj for obj in homes if obj["id"] == selected_object_id), None)
    added = [obj for obj in homes if str(obj["id"]).startswith("edit_")]
    house = chosen or (added or homes or [None])[-1]
    return (float(house["size"][0]), float(house["size"][2])) if house else None


def _command(recipe: Recipe, plan: Plan, seed: int, surprise: str) -> dict[str, Any]:
    """The edit that builds one design. Where it stands is found later."""
    by_itself = "big" if recipe.noun == "mansion" else "small" if recipe.noun in ("cabin", "cottage") else ""
    usual = _USUAL[recipe.size or by_itself]
    if recipe.noun == "mansion":
        usual = (usual[0] * 1.15, usual[1] * 1.08, usual[2] * 1.12)
    if recipe.spooky:
        usual = (usual[0], usual[1], usual[2] * 1.18)
    width, depth = (usual[i] * plan.size[i] for i in range(2))
    if recipe.than:
        width, depth = (max(size, than * 1.3) for size, than in zip((width, depth), recipe.than, strict=True))
    width, depth = min(WIDEST[0], width), min(WIDEST[1], depth)
    if recipe.footprint:
        width, depth = recipe.footprint
    roof = recipe.roof or plan.roof
    share = plan.size[2] if roof != "flat" or plan.roof == "flat" else 0.68
    height = recipe.height or usual[2] * share + (recipe.floors - 1) * STOREY
    # The door is in the middle bay, so there is an odd number of them.
    columns = max(3, min(9, round(width / 3.4)))
    return {
        "type": "add_object", "kind": "building", "label": label(recipe, plan), "position": (0, 0, 0),
        "size": (round(width, 1), round(height, 1), round(depth, 1)), "floors": recipe.floors, "style": plan.style,
        "wall_material": recipe.walls or plan.walls, "roof": roof, "color": recipe.color or plan.color, "door": True,
        "window_grid": (columns + 1 - columns % 2, recipe.floors), "seed": seed,
        "mood": "spooky" if recipe.spooky else None, "surprise": surprise or None,
    }


def label(recipe: Recipe, plan: Plan) -> str:
    return plan.name if recipe.noun in ("house", "home", "mansion") else f"{plan.name.split()[0]} {recipe.noun}"


def _plans(recipe: Recipe, rng: random.Random) -> list[Plan]:
    """Ways to build that fit, those not shown yet first."""
    plans = list(_SPOOKY_PLANS if recipe.spooky else _PLAIN)
    if recipe.modern and not recipe.spooky:
        plans.sort(key=lambda plan: plan.style != "modern")
    elif recipe.walls:
        plans.sort(key=lambda plan: plan.walls != recipe.walls)
    if recipe.seen:
        rng.shuffle(plans)
        plans.sort(key=lambda plan: recipe.seen.count(plan.name))
    return plans[:COUNT]


def make(recipe: Recipe, blueprint: EnvironmentBlueprint, like: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Four designs: ways to build that differ in shape, or versions of the one somebody liked."""
    rng = random.Random(uuid.uuid4().hex)
    known = {plan.name: plan for plan in (*_PLAIN, *_SPOOKY_PLANS)}
    if like:
        plans = [known.get(like["plan"], _PLAIN[0])] * COUNT
    else:
        plans = _plans(recipe, rng)
        recipe.seen += [plan.name for plan in plans]
    kinds = list(SURPRISES)
    rng.shuffle(kinds)
    made = []
    for i, plan in enumerate(plans):
        surprise = kinds[i % len(kinds)] if recipe.surprise == "any" else recipe.surprise
        command, says = _command(recipe, plan, rng.randrange(100_000), surprise), plan.says
        if like:
            width, height, depth = command["size"]
            wide, high, name, says = _VERSIONS[i]
            width, depth = min(WIDEST[0], width * wide), min(WIDEST[1], depth / wide)
            command["size"] = (round(width, 1), round(height * high, 1), round(depth, 1))
            command["label"] = f"{name} {plan.name[0].lower()}{plan.name[1:]}"
        if surprise:
            says += f", with {SURPRISES[surprise][0]} inside"
        design_id = uuid.uuid4().hex[:10]
        thing = new_object(blueprint, AddObject.model_validate(command), [], f"design_{design_id}")
        made.append({"id": design_id, "name": command["label"], "differs": says, "plan": plan.name, "thing": thing,
                     "command": command})
    return made


# Wider or narrower, higher or lower: versions of a design that somebody liked.
_VERSIONS = (
    (1.18, 0.95, "Wide", "Wider, and a little lower"), (0.86, 1.05, "Deep", "Narrower, and deeper"),
    (1.0, 1.14, "Tall", "Higher under a steeper roof"), (1.0, 0.9, "Low", "Lower, with other doors and windows"),
)


def command_of(design: dict[str, Any], instead: dict[str, Any] | None = None) -> dict[str, Any]:
    """The edit for a design. One that takes the place of another stands where that one stands."""
    command = dict(design["command"])
    if instead:
        command |= {"position": instead["position"], "rotation_y": instead.get("rotation_y") or 0}
    return command


def another(
    recipe: Recipe, kept: dict[str, Any], blueprint: EnvironmentBlueprint, liked: dict[str, Any] | None
) -> dict[str, Any]:
    """One more round of designs."""
    if len(kept["rounds"]) >= 12:
        raise NoDesign("That's a lot of designs. Pick one, or describe another house.")
    title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}" if liked else "Others"
    return {"title": title, "designs": make(recipe, blueprint, liked)}


def offer(recipe: Recipe, shown: list[dict[str, Any]], where: str | None) -> str:
    """What the chat says beside the designs, before one of them is built."""
    looks = " scary" if recipe.spooky else " modern" if recipe.modern else ""
    said = f"Here are {len(shown)}{looks} {recipe.noun}s to pick from. You can walk into each of them."
    return said + _then(recipe, where)


def _then(recipe: Recipe, where: str | None) -> str:
    """Where the pick goes, and what of the wish can't be made."""
    said = f" The one you pick goes {where}." if where else " Then click where it should stand."
    if recipe.where and not where:
        said = f" I can't find \"{recipe.where}\" here, so click where it should stand once you've picked."
    if recipe.stairs:
        said += " I can't build stairs yet, so they have one floor."
    elif recipe.floors > 1:
        said += " Their upper floors can't be reached yet, because there are no stairs."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said


def answer(recipe: Recipe, shown: list[dict[str, Any]]) -> str:
    """What the chat says once several stand."""
    said = f"Built {recipe.count} houses."
    if recipe.stairs:
        said += " I can't build stairs yet, so "
        said += "it has one floor." if recipe.floors == 1 else "its upper floors can't be reached."
    elif recipe.floors > 1:
        said += " Its upper floors can't be reached yet, because it has no stairs."
    if recipe.where:
        said += f" I can't find \"{recipe.where}\" yet, so it stands where you were looking. Drag it to move it."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said
