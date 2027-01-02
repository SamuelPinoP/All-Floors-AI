"""Walls in the chat: building them, and making one taller, longer or thicker, read from the words by rules (#536).

As with houses, one is built at once and other designs wait with the message.
"""

from __future__ import annotations

import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.engines.walls import KINDS, USUAL
from app.schemas import EnvironmentBlueprint
from app.services.designs import NoDesign
from app.services.houses import _COLORS as COLORS, _COUNTS as COUNTS, _FILLERS as FILLERS, _WHERE as WHERE
from app.services.houses import command_of  # noqa: F401  the same for every design that holds an edit
from app.services.scene_edits import AddObject, new_object
from app.units import UnitParseError, parse_length

NOUN = "wall"
COUNT = 4
MOST_AT_ONCE = 6
# The longest, highest and thickest that make sense.
MOST = (60.0, 30.0, 12.0)
LEAST = (0.4, 0.3, 0.08)
_MATERIALS = {
    "stone": r"stones?|rocks?|cobblestones?|granite|sandstone", "brick": r"bricks?",
    "plaster": r"plaster(?:ed)?|stucco|whitewashed|adobe|mud", "wood": r"wood(?:en)?|timber|planks?|logs?",
    "concrete": r"concrete|cement",
}
_CASTLE = r"castle|city|fortress|fort|medieval|defensive|defence|defense"
_OPENINGS = {
    "gate": r"gates?|gateway|archway", "door": r"doors?|doorways?|entrances?|openings?", "window": r"windows?",
}
_TOPS = {
    "battlements": r"battlements?|merlons?|crenell?ations?", "tiles": r"(?:roof )?tiles?|tiled(?: top)?",
    "flat": r"flat top|no cap", "cap": r"cap|coping",
}
_LOW, _HIGH, _LONG = r"low|small|little|short", r"high|tall|big|large|huge", r"long|wide"
_THICK, _THIN = r"thick|solid|strong|massive|fat", r"thin|narrow|slim"
_WORDS = "|".join([
    *_MATERIALS.values(), _CASTLE, _LOW, _HIGH, _LONG, _THICK, _THIN, *COLORS, r"garden|nice|decent|good|old|new|plain",
])
_LENGTH = r"\d+(?:[.,]\d+)?\s*(?:cm|centimet(?:er|re)s?|mm|m|met(?:er|re)s?|ft|feet|foot|inch(?:es)?|in)\b"
_START = re.compile(
    r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to|let's|lets) )*"
    r"(?:add|create|place|build|make|bring|put|generate|give me|i want|i need|i'd like) "
    r"(?:me |us |in |here )?"
    rf"(?P<how>another|a second|one more|a new|a|an|some|\d+(?!\s*(?:m|cm|ft|feet|met))|{'|'.join(COUNTS)}) "
    rf"(?P<looks>(?:(?:{_WORDS}|{_LENGTH}|and|or|but|very|really|by|x|,|-) ?)*?)"
    r"(?P<noun>walls?)\b(?P<rest>.*)", re.I)
# A length and which way it goes: "3 m high", "a height of 3 m", "10 m long".
_SIDES = {"long": r"long|wide|in length|in width|across", "high": r"high|tall|in height",
          "thick": r"thick|deep|in depth|in thickness"}
_SIZED = re.compile(
    rf"(?:\b(?:with |of |and |that is |which is |it is )*(?:an? )?(?:(?P<named>length|width|height|thickness|depth)"
    rf" of )?)?(?P<n>{_LENGTH})(?:[ -]*(?P<way>{'|'.join(_SIDES.values())})\b)?", re.I)
_NAMED = {"length": "long", "width": "long", "height": "high", "thickness": "thick", "depth": "thick"}
_BY = re.compile(
    rf"\b(?P<a>\d+(?:[.,]\d+)?)\s*(?:m|met(?:er|re)s?|ft|feet)?\s*(?:by|x|×)\s*(?P<b>{_LENGTH})", re.I)
_MADE_OF = re.compile(
    rf"\b(?:that is |which is |made |built |out |of |from |in |with )+(?:{'|'.join(_MATERIALS.values())})\b", re.I)


@dataclass
class Recipe:
    """What the designs of a message are made from."""

    material: str = ""
    top: str = ""
    opening: str = ""
    color: str = ""
    # Metres. What wasn't said is None.
    long: float | None = None
    high: float | None = None
    thick: float | None = None
    # How the usual size is stretched by words like "big", "long" and "thick".
    stretch: list[float] = field(default_factory=lambda: [1.0, 1.0, 1.0])
    castle: bool = False
    count: int = 1
    left_out: str = ""
    where: str = ""
    seen: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Plan:
    name: str
    says: str
    material: str
    top: str
    color: str
    thick: float


_PLANS = (
    Plan("Stone wall", "Rough stones under a flat cap", "stone", "cap", "#a39c8e", 0.45),
    Plan("Brick wall", "Red brick between piers", "brick", "cap", "#a05a44", 0.32),
    Plan("White garden wall", "Plaster under a row of roof tiles", "plaster", "tiles", "#ebe4d4", 0.34),
    Plan("Wooden wall", "Thick planks between posts", "wood", "cap", "#8a6440", 0.18),
    Plan("Concrete wall", "Smooth, with joints", "concrete", "flat", "#b3b1ab", 0.28),
    Plan("Castle wall", "Large stones with battlements", "stone", "battlements", "#8f897d", 0.9),
    Plan("Dark brick wall", "Sooty brick without a cap", "brick", "flat", "#6b4238", 0.3),
    Plan("Sandstone wall", "Yellow stones under roof tiles", "stone", "tiles", "#c4ae84", 0.4),
    Plan("Dark plank wall", "Tarred planks, level at the top", "wood", "flat", "#4d3a2b", 0.16),
    Plan("Ochre wall", "Warm plaster under a flat cap", "plaster", "cap", "#cf9d5c", 0.34),
    Plan("Capped concrete wall", "Concrete with a stone edge on top", "concrete", "cap", "#8f9191", 0.3),
)


def _says(pattern: str, words: str) -> bool:
    return bool(re.search(rf"\b(?:{pattern})\b", words, re.I))


def _first(table: dict[str, str], words: str) -> str:
    return next((name for name, pattern in table.items() if _says(pattern, words)), "")


def _metres(words: str) -> float | None:
    try:
        return round(parse_length(words.replace(",", ".")), 3)
    except UnitParseError:
        return None


def _sizes(words: str) -> tuple[dict[str, float], str]:
    """The lengths in some words by the way they go, and the words without them. The first bare one is the length."""
    found: dict[str, float] = {}

    def by(match: re.Match[str]) -> str:
        unit = re.sub(r"[\d.,\s]", "", match["b"])
        long, high = _metres(f"{match['a']} {unit}"), _metres(match["b"])
        if long and high:
            found.update(long=long, high=high)
        return " "

    def one(match: re.Match[str]) -> str:
        size = _metres(match["n"])
        way = _NAMED.get((match["named"] or "").casefold()) or _first(_SIDES, match["way"] or "") or (
            "long" if "long" not in found else "high")
        # A wall that is 30 cm wide is 30 cm thick.
        if way == "long" and size is not None and size < 1.2:
            way = "thick"
        if size:
            found[way] = size
        return " "

    return found, _SIZED.sub(one, _BY.sub(by, words))


def read(message: str, preview: dict[str, Any], selected_object_id: str | None = None) -> Recipe | None:
    """What kind of wall a sentence asks for, or None when it asks for something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _START.fullmatch(text)
    if not match or re.match(r"\s*(?:of (?:crates|boxes|barrels|ice|fire|water)|clock|paper|art|lamp|light)\b",
                             match["rest"], re.I) or _says(r"like|except|unless|don't|not|taller|higher|longer|thicker",
                                                           match["rest"]):
        return None
    how, looks = match["how"].casefold(), match["looks"] or ""
    many = int(how) if how.isdigit() else COUNTS.get(how, 3 if how == "some" else 1)
    made = Recipe(count=min(MOST_AT_ONCE, max(1, many)))
    sizes, rest = _sizes(f"{looks} | {match['rest'].strip()}")
    made.long, made.high, made.thick = (sizes.get(name) for name in ("long", "high", "thick"))
    looks, rest = rest.split("|", 1)
    if where := WHERE.search(rest) or re.search(r"\b(?:all )?around .+$", rest, re.I):
        made.where, rest = where.group(0).strip()[:60], rest[:where.start()]
    about = f"{looks} {rest}"
    made.material, made.top, made.opening = (_first(table, about) for table in (_MATERIALS, _TOPS, _OPENINGS))
    made.castle = _says(_CASTLE, about)
    made.color = next((value for name, value in COLORS.items() if _says(name, about)), "")
    grow, shrink = (1.5, 0.6)
    made.stretch = [
        (2.0 if _says(_LONG, about) else 1.0) * (grow if _says("big|large|huge", about) else 1.0),
        grow if _says(_HIGH, about) else shrink if _says(_LOW, about) else 1.0,
        1.8 if _says(_THICK, about) else shrink if _says(_THIN, about) else 1.0,
    ]
    known = "|".join([_WORDS, *_OPENINGS.values(), *_TOPS.values()])
    left = re.sub(rf"\b(?:{known})\b", " ", _MADE_OF.sub(" ", rest), flags=re.I)
    left = re.sub(r"\s+", " ", FILLERS.sub(" ", left)).strip(" -'|")
    small = r"a|an|the|it|of|is|to|in|so|i|for|me|very|really|some|has|have|and|made|built|out|from|with"
    small += "|width|size|height"
    if re.search(r"[a-z]{2,}", left, re.I) and not re.fullmatch(rf"(?:(?:{small}) ?)+", left, re.I):
        made.left_out = left[:80]
    return made


def _size(recipe: Recipe, plan: Plan) -> tuple[float, float, float]:
    usual = (12.0, 6.0, 1.6) if recipe.castle else (*USUAL, plan.thick)
    if recipe.opening == "gate":
        usual = (max(usual[0], 6.0), max(usual[1], 3.2), usual[2])
    elif recipe.opening == "door":
        usual = (usual[0], max(usual[1], 2.7), usual[2])
    asked = (recipe.long, recipe.high, recipe.thick)
    return tuple(
        round(min(most, max(least, said if said else size * by)), 2)
        for said, size, by, most, least in zip(asked, usual, recipe.stretch, MOST, LEAST, strict=True))


def _command(recipe: Recipe, plan: Plan, long: float = 1.0, high: float = 1.0, thick: float = 1.0) -> dict[str, Any]:
    width, height, depth = _size(recipe, plan)
    # What was said stays. Only the usual sizes differ between versions.
    size = (width * (1 if recipe.long else long), height * (1 if recipe.high else high),
            depth * (1 if recipe.thick else thick))
    return {
        "type": "add_object", "kind": "wall", "label": plan.name, "position": (0, 0, 0),
        "size": tuple(round(value, 2) for value in size), "color": recipe.color or plan.color,
        "wall": {"material": plan.material, "top": recipe.top or ("battlements" if recipe.castle else plan.top),
                 "opening": recipe.opening or None},
    }


def _plans(recipe: Recipe, rng: random.Random) -> list[Plan]:
    """Designs that fit, those not shown yet first."""
    plans = list(_PLANS)
    if recipe.castle:
        plans.sort(key=lambda plan: (plan.material != "stone", plan.top != "battlements"))
    if recipe.seen:
        rng.shuffle(plans)
        plans.sort(key=lambda plan: recipe.seen.count(plan.name))
    if recipe.material:
        # First the ones it was asked of. Others follow, so there is something to compare it with.
        plans.sort(key=lambda plan: plan.material != recipe.material)
        same = [plan for plan in plans if plan.material == recipe.material]
        plans = [*same[:3], *(plan for plan in plans if plan.material != recipe.material)]
    return plans[:COUNT]


# Versions of a design that somebody liked.
_VERSIONS = (
    ({"high": 1.3}, "Tall", "Higher"), ({"long": 1.6}, "Long", "Longer"),
    ({"thick": 1.8}, "Thick", "Thicker"), ({"high": 0.55}, "Low", "Low enough to look over"),
)


def make(recipe: Recipe, blueprint: EnvironmentBlueprint, like: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Four designs: walls that differ in what they are made of, or versions of the one somebody liked."""
    rng = random.Random(uuid.uuid4().hex)
    if like:
        plans = [next((plan for plan in _PLANS if plan.name == like["plan"]), _PLANS[0])] * COUNT
    else:
        plans = _plans(recipe, rng)
        recipe.seen += [plan.name for plan in plans]
    made = []
    for i, plan in enumerate(plans):
        change, name, says = _VERSIONS[i] if like else ({}, "", plan.says)
        command = _command(recipe, plan, **change)
        if name:
            command["label"] = f"{name} {plan.name[0].lower()}{plan.name[1:]}"
        if recipe.opening:
            says += f", with a {recipe.opening}"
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
        raise NoDesign("That's a lot of designs. Pick one, or describe another wall.")
    title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}" if liked else "Others"
    return {"title": title, "designs": make(recipe, blueprint, liked)}


def _plain(metres: float) -> str:
    return f"{metres:.2f}".rstrip("0").rstrip(".") + " m" if metres >= 1 else f"{round(metres * 100)} cm"


def offer(recipe: Recipe, shown: list[dict[str, Any]], where: str | None) -> str:
    """What the chat says beside the designs, before one of them is built."""
    long, high, thick = shown[0]["command"]["size"]
    opening = f" with a {recipe.opening}" if recipe.opening else ""
    said = (f"Here are {len(shown)} walls{opening} to pick from: {_plain(long)} long, {_plain(high)} high and "
            f"{_plain(thick)} thick.")
    if where:
        said += f" The one you pick goes {where}."
    elif recipe.where:
        said += f" I can't find \"{recipe.where}\" here, so click where it should stand once you've picked."
    else:
        said += " Then click where it should stand."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said


def answer(recipe: Recipe, shown: list[dict[str, Any]]) -> str:
    """What the chat says once several stand."""
    said = f"Built {recipe.count} walls."
    if recipe.where:
        said += f" I can't find \"{recipe.where}\" yet, so it stands where you were looking. Drag it to move it."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said


# Changing a wall that stands there.

_THE = r"(?:the|this|that|my) (?:(?:last|new|selected|\w+) )?walls?|it"
_MORE = {
    "high": (r"(?:much |a bit |a little |even )?(?:taller|higher)", r"lower|shorter"),
    "long": (r"(?:much |a bit |a little |even )?(?:longer|wider)", r"narrower|less wide"),
    "thick": (r"(?:much |a bit |a little |even )?(?:thicker|deeper|more solid)", r"thinner|slimmer"),
}
_CHANGE = re.compile(rf"(?:please |now |and |then )*(?:make|turn|change|set|give|build) (?:{_THE}) (?P<what>.+)", re.I)
_PUT_IN = re.compile(
    rf"(?:please |now |and |then )*(?:add|put|make|cut|place) (?:an? |the )?(?P<what>door|doorway|window|gate|opening)"
    rf" (?:in|into|to|through|on) (?:{_THE})", re.I)
_CLOSE = re.compile(
    rf"(?:please |now |and |then )*(?:(?:remove|delete|take) (?:the )?(?:door|doorway|window|gate|opening)"
    rf" (?:from|out of|in|of) (?:{_THE})|(?:close|fill)(?: up)? (?:the )?(?:door|window|gate|opening|hole)"
    rf" in (?:{_THE}))", re.I)


def _meant(message: str, preview: dict[str, Any], selected_object_id: str | None) -> dict[str, Any] | None:
    """The wall a sentence is about: the selected one, or the newest when it says "wall"."""
    walls = [obj for obj in preview.get("objects") or [] if obj.get("prop_kind") == "wall"]
    chosen = next((obj for obj in walls if obj["id"] == selected_object_id), None)
    return chosen or (walls[-1] if walls and _says("walls?", message) else None)


def change(
    message: str, preview: dict[str, Any], selected_object_id: str | None
) -> tuple[dict[str, Any], str] | None:
    """The edit a sentence about a standing wall asks for and what to answer, or None."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    if not (wall := _meant(text, preview, selected_object_id)):
        return None
    edit: dict[str, Any] = {"type": "update_object", "object_id": wall["id"]}
    if put := _PUT_IN.fullmatch(text):
        opening = _first(_OPENINGS, put["what"])
        long, high, thick = wall["size"]
        needs = {"door": (1.8, 2.4), "gate": (4.2, 3.0), "window": (1.8, 2.2)}[opening]
        size = (max(long, needs[0]), max(high, needs[1]), thick)
        grown = size != (long, high, thick)
        said = f"The wall has a {opening} now."
        if grown:
            edit["size"], said = size, f"{said} It had to grow to {_plain(size[0])} by {_plain(size[1])} for that."
        return edit | {"wall": {"opening": opening}}, said
    if _CLOSE.fullmatch(text):
        return edit | {"wall": {"opening": "none"}}, "The wall is closed now."
    if not (match := _CHANGE.fullmatch(text)):
        return None
    sizes, what = _sizes(match["what"])
    size, says = list(wall["size"]), []
    for axis, way in enumerate(("long", "high", "thick")):
        more, less = _MORE[way]
        if way in sizes:
            by = re.search(rf"\b(?:{more})\b", what, re.I)
            size[axis] = size[axis] + sizes[way] if by else sizes[way]
            what = re.sub(rf"\b(?:{more}|{less})\b", " ", what, flags=re.I)
        elif found := re.search(rf"\b(?:{more}|{less})\b|\btwice as (?:{_SIDES[way]})\b", what, re.I):
            twice = "twice" in found.group(0).casefold()
            up = twice or re.fullmatch(more, found.group(0), re.I) is not None
            size[axis] *= 2 if twice or "much" in found.group(0).casefold() else 1.4 if up else 1 / 1.4
            what = what.replace(found.group(0), " ")
        else:
            continue
        size[axis] = round(min(MOST[axis], max(LEAST[axis], size[axis])), 2)
        says.append(f"{_plain(size[axis])} {way}")
    look = {"material": _first(_MATERIALS, what), "top": _first(_TOPS, what), "opening": _first(_OPENINGS, what)}
    look = {key: value for key, value in look.items() if value}
    color = next((value for name, value in COLORS.items() if _says(name, what)), None)
    left = re.sub(rf"\b(?:{'|'.join([_WORDS, *_OPENINGS.values(), *_TOPS.values()])})\b", " ", what, flags=re.I)
    left = re.sub(r"\b(?:and|but|a|an|the|of|to|into|in|with|by|out|made|from|it|very|also|now|please|be)\b|[,.]", " ",
                  left, flags=re.I)
    if re.search(r"[a-z]{2,}", left, re.I) or not (says or look or color):
        return None
    if says:
        edit["size"] = tuple(size)
    if look:
        edit["wall"] = look
        if "material" in look:
            says.append(f"made of {look['material']}" if look["material"] != "wood" else "made of planks")
    if color:
        edit["color"] = color
        says.append("painted")
    said = " and ".join([", ".join(says[:-1]), says[-1]] if len(says) > 1 else says)
    return edit, f"The wall is {said} now." if said else "The wall is changed."


__all__ = ["KINDS", "Recipe", "another", "answer", "change", "command_of", "make", "read"]
