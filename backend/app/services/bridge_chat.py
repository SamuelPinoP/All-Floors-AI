"""Bridges that somebody asks for in the chat, read from their words by rules (#550).

Several designs come first. Where the bridge lies is worked out from the land: from one dry bank to the other.
"""

from __future__ import annotations

import math
import random
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.engines import bridges, ocean
from app.schemas import EnvironmentBlueprint
from app.services import whereabouts
from app.services.designs import NoDesign
from app.services.houses import _COLORS as COLORS, _FILLERS as FILLERS
from app.services.scene_edits import AddObject, new_object, ocean_of
from app.services.water_chat import _plain, _sizes

Spot = tuple[float, float]
COUNT = 4
LEAST, MOST = {"long": 2.0, "wide": 1.0}, {"long": bridges.LONGEST, "wide": 16.0}
# How long a bridge is that has no water to cross.
USUAL = 12.0

_MATERIALS = {
    "wood": r"wood(?:en)?|timber|planks?|logs?", "stone": r"stones?|rocks?|bricks?|marble|medieval|roman",
    "steel": r"steel|metal|iron|concrete|modern", "rope": r"ropes?|hanging|suspension|jungle|swinging",
}
_WIDE, _NARROW = r"wide|broad|big|large|huge|giant", r"narrow|small|little|tiny"
_WORDS = "|".join([*_MATERIALS.values(), *COLORS, _WIDE, _NARROW,
                   r"nice|cool|beautiful|pretty|old|ancient|new|long|short|good|decent|great|strong|creepy|spooky|scary"
                   r"|foot|walking|arched|and|very|really|,"])
_POLITE = (r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to"
           r"|let's|lets) )*")
_START = re.compile(
    rf"{_POLITE}(?:add|create|place|build|make|bring|put|generate|lay|give me|i want|i need|i'd like) "
    rf"(?:me |us |in |here )?(?:another|a second|one more|a new|an|a|one|some) "
    rf"(?P<looks>(?:(?:{_WORDS}|\d+(?:[.,]\d+)?\s*(?:m|met(?:er|re)s?|ft|feet)|wide|long) ?)*?)"
    r"(?:foot)?bridges?\b(?P<rest>.*)", re.I)
_LIES = re.compile(
    r"\b(?:(?:that|which) (?:goes|leads|runs|crosses|spans|takes \w+)|going|leading|running|crossing|spanning)?\s*"
    r"(?P<way>over|across|above|through|between|from|to|onto|into|towards?)\b (?P<what>.+)$"
    r"|\b(?:that |which )?(?P<crosses>cross(?:es|ing)|spans?|spanning) (?P<this>.+)$", re.I)
_MADE_OF = re.compile(
    rf"\b(?:that is |which is |made |built |out |of |from |in |with )+(?:{'|'.join(_MATERIALS.values())})\b", re.I)
_TWO = re.compile(r"^(?P<a>.+?) (?:and|to) (?P<b>.+)$", re.I)
_WATER = re.compile(
    r"(?:the |a |an |this |that |my |some )?(?P<noun>water|it|sea|ocean|rivers?|streams?|creeks?|brooks?|canals?|lakes?"
    r"|ponds?|moat)\b.*", re.I)
_ISLAND = re.compile(r"(?:the |an? |my )?(?:island|isle|islet)\b.*", re.I)


@dataclass
class Recipe:
    """What the designs of a message are made from."""

    material: str = ""
    color: str = ""
    # Metres. What wasn't said is None.
    long: float | None = None
    wide: float | None = None
    stretch: float = 1.0
    # In which way it lies, and the words that say where: "over" and "the river".
    way: str = ""
    where: str = ""
    # Its place on the land: position, turn, length and how much its right end is higher.
    lies: dict[str, Any] | None = None
    count: int = 1
    left_out: str = ""
    seen: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Plan:
    name: str
    says: str
    material: str
    color: str
    wide: float


_PLANS = (
    Plan("Wooden bridge", "Planks between posts, with a railing", "wood", "#8a6440", 2.6),
    Plan("Stone bridge", "Arches under a low wall on both sides", "stone", "#a39c8e", 4.0),
    Plan("Rope bridge", "Planks that hang between ropes", "rope", "#7a5c3c", 1.6),
    Plan("Steel bridge", "Steel beams on concrete pillars", "steel", "#7d8a93", 5.0),
    Plan("Dark plank bridge", "Tarred planks, wide enough for a cart", "wood", "#4d3a2b", 3.4),
    Plan("Sandstone bridge", "Yellow stone over round arches", "stone", "#c4ae84", 4.6),
    Plan("White bridge", "Painted boards, narrow and light", "wood", "#d9d6cc", 2.2),
    Plan("Old stone bridge", "Dark weathered stone", "stone", "#77746b", 3.2),
    Plan("Green steel bridge", "Painted steel with thin railings", "steel", "#4f6b5c", 3.6),
    Plan("Grey rope bridge", "Bleached planks on heavy ropes", "rope", "#8f897c", 2.0),
)
# Versions of a design that somebody liked: how wide, how light, and what they are called.
_VERSIONS = ((1.6, 1.0, "Wide", "Room for two carts"), (0.65, 1.0, "Narrow", "For one person at a time"),
             (1.0, 0.6, "Dark", "Darker"), (1.0, 1.3, "Light", "Lighter"))


def _says(pattern: str, words: str) -> bool:
    return bool(re.search(rf"\b(?:{pattern})\b", words, re.I))


def read(message: str, preview: dict[str, Any], selected_object_id: str | None = None) -> Recipe | None:
    """What kind of bridge a sentence asks for, or None when it asks for something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _START.fullmatch(text)
    if not match or _says(r"like|except|unless|don't|not|dental|card game", match["rest"]):
        return None
    made, rest = Recipe(), match["rest"].strip()
    if lies := _LIES.search(rest):
        made.way = "over" if lies["crosses"] else lies["way"].casefold()
        made.where, rest = (lies["what"] or lies["this"]).strip(" ,")[:80], rest[:lies.start()]
        if made.way in ("across", "above", "through"):
            made.way = "over"
        elif made.way in ("onto", "into", "toward", "towards"):
            made.way = "to"
    sizes, about = _sizes(f"{match['looks'] or ''} | {rest}")
    more, made.where = _sizes(made.where) if re.search(r"\d", made.where) else ({}, made.where)
    sizes = more | sizes
    made.where, _, extra = made.where.strip(" ,|").partition(" with ")
    made.long = min(MOST["long"], max(LEAST["long"], sizes["long"])) if "long" in sizes else None
    made.wide = min(MOST["wide"], max(LEAST["wide"], sizes["wide"])) if "wide" in sizes else None
    made.material = next((name for name, words in _MATERIALS.items() if _says(words, about)), "")
    made.color = next((value for name, value in COLORS.items() if _says(name, about)), "")
    made.stretch = 1.6 if _says(_WIDE, about) else 0.7 if _says(_NARROW, about) else 1.0
    left = re.sub(rf"\b(?:{_WORDS})\b", " ", _MADE_OF.sub(" ", about.split("|", 1)[1]), flags=re.I)
    left = re.sub(r"\s+", " ", FILLERS.sub(" ", left)).strip(" -'|")
    left = " and ".join(words for words in (left, extra) if re.search(r"[a-z]{3,}", words, re.I))
    made.left_out = left[:80]
    return made


def place(
    project: dict[str, Any], recipe: Recipe, near: Spot, selected_id: str | None = None, at: Spot | None = None,
    turn: float = 0.0,
) -> str | None:
    """Works out where the bridge lies, and says it in words. None when it found no water where it was wanted."""
    preview, wide = project["preview"], recipe.wide or 3.0
    size = float(preview["terrain"]["size_m"])
    waters, said, span = bridges.Waters(preview), None, None

    def spot_of(words: str) -> Spot | None:
        return whereabouts.find(f"at {words}", project, near, selected_id)

    if at is not None:
        span = bridges.lay(preview, at, wide, 25.0)
    elif island := _island(project, recipe):
        span, said = bridges.from_island(preview, island, wide), "to the island"
    elif recipe.way in ("between", "from") and (two := _TWO.match(recipe.where)):
        a, b = spot_of(re.sub(r"^the two |^two ", "", two["a"])), spot_of(two["b"])
        if a and b:
            span, said = bridges.between(waters, a, b), f"{recipe.way} {recipe.where}"
    elif recipe.where and (water := _WATER.fullmatch(recipe.where)):
        named = None if water["noun"].casefold() in ("water", "it") else spot_of(water["noun"])
        span = bridges.lay(preview, named or near, wide, 80.0 if named else size)
        said = f"over {recipe.where}" if water["noun"].casefold() != "it" else "over the water"
    elif recipe.where:
        if to := spot_of(recipe.where):
            span = bridges.between(waters, near, to) or bridges.lay(preview, to, wide, 90.0)
            said = f"{recipe.way or 'at'} {recipe.where}"
    else:
        span, said = bridges.lay(preview, near, wide, size * 0.4), "over the nearest water"
    if span is None:
        said = None
        span = bridges.on_ground(waters, at or near, turn, recipe.long or USUAL)
    elif recipe.long and recipe.long > span.long + 0.5:
        span = _longer(waters, span, recipe.long)
    recipe.lies = span.stands() | {"long": span.long, "fall": round(span.high - span.low, 2), "wet": said is not None}
    return said


def _longer(waters: bridges.Waters, span: bridges.Span, long: float) -> bridges.Span:
    """The same way across, with both ends further onto the land."""
    (ax, az), (bx, bz) = span.left, span.right
    turn = math.atan2(az - bz, bx - ax)
    return bridges.on_ground(waters, ((ax + bx) / 2, (az + bz) / 2), turn, long)


def _island(project: dict[str, Any], recipe: Recipe) -> dict[str, Any] | None:
    """The island that a bridge leads to, when the sea came in with one."""
    made = ocean_of(project.get("scene_edits") or []) or {}
    meant = _ISLAND.fullmatch(recipe.where) or re.match(r"(?:the |an? )?(?:sea|ocean)\b", recipe.where, re.I)
    return made.get("island") if meant and ocean.has_sea(project["preview"]) else None


def _command(recipe: Recipe, plan: Plan, wide: float = 1.0, light: float = 1.0) -> dict[str, Any]:
    lies = recipe.lies or {"position": (0, 0, 0), "rotation_y": 0.0, "long": recipe.long or USUAL, "fall": 0.0}
    across = recipe.wide or round(min(MOST["wide"], max(LEAST["wide"], plan.wide * recipe.stretch * wide)), 2)
    color = recipe.color or plan.color
    if light != 1.0:
        color = "#" + "".join(f"{min(255, round(int(color[i:i + 2], 16) * light)):02x}" for i in (1, 3, 5))
    return {
        "type": "add_object", "kind": "bridge", "label": plan.name, "position": lies["position"],
        "rotation_y": lies["rotation_y"], "color": color,
        "size": bridges.usual_size(plan.material, lies["long"], lies["fall"], across),
        "bridge": {"material": plan.material, "fall": lies["fall"]},
    }


def _plans(recipe: Recipe, rng: random.Random) -> list[Plan]:
    """Designs that fit, those not shown yet first."""
    plans = list(_PLANS)
    if recipe.seen:
        rng.shuffle(plans)
        plans.sort(key=lambda plan: recipe.seen.count(plan.name))
    if recipe.material:
        # First the ones it was asked of. Others follow, so there is something to compare it with.
        same = [plan for plan in plans if plan.material == recipe.material]
        plans = [*same[:3], *(plan for plan in plans if plan.material != recipe.material)]
    return plans[:COUNT]


def make(recipe: Recipe, blueprint: EnvironmentBlueprint, like: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Four designs: bridges that differ in what they are made of, or versions of the one somebody liked."""
    if like:
        plans = [next((plan for plan in _PLANS if plan.name == like["plan"]), _PLANS[0])] * COUNT
    else:
        plans = _plans(recipe, random.Random(uuid.uuid4().hex))
        recipe.seen += [plan.name for plan in plans]
    made = []
    for i, plan in enumerate(plans):
        wide, light, name, says = _VERSIONS[i] if like else (1.0, 1.0, "", plan.says)
        command = _command(recipe, plan, wide, light)
        if name:
            command["label"] = f"{name} {plan.name[0].lower()}{plan.name[1:]}"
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
        raise NoDesign("That's a lot of designs. Pick one, or describe another bridge.")
    title = f"More like {liked['name'][0].lower()}{liked['name'][1:]}" if liked else "Others"
    return {"title": title, "designs": make(recipe, blueprint, liked)}


def command_of(design: dict[str, Any], standing: dict[str, Any] | None = None) -> dict[str, Any]:
    """The edit that puts a design in the world, or where another bridge stands now."""
    command = dict(design["command"])
    if standing:
        fall = float(standing["asset"]["params"].get("fall") or 0)
        material = command["bridge"]["material"]
        command |= {"position": standing["position"], "rotation_y": standing.get("rotation_y") or 0,
                    "size": bridges.usual_size(material, standing["size"][0], fall, command["size"][2]),
                    "bridge": {"material": material, "fall": fall}}
    return command


def laid(command: dict[str, Any], lies: dict[str, Any]) -> dict[str, Any]:
    """The same bridge in another place."""
    material = command["bridge"]["material"]
    return command | {
        "position": lies["position"], "rotation_y": lies["rotation_y"],
        "size": bridges.usual_size(material, lies["long"], lies["fall"], command["size"][2]),
        "bridge": {"material": material, "fall": lies["fall"]}}


def too_short(recipe: Recipe) -> str:
    """What to say when the water is wider than the length that was asked for."""
    lies = recipe.lies
    if not lies or not lies["wet"] or not recipe.long or recipe.long > lies["long"] - 0.5:
        return ""
    return f" It has to be {_plain(lies['long'])} long to reach both banks."


def offer(recipe: Recipe, shown: list[dict[str, Any]], where: str | None) -> str:
    """What the chat says beside the designs, before one of them is built."""
    said = f"Here are {len(shown)} bridges to pick from."
    if where:
        said += f" The one you pick goes {where}, {_plain(recipe.lies['long'])} from bank to bank.{too_short(recipe)}"
    elif recipe.where:
        said += (f" I found no water to cross at \"{recipe.where}\", so click where it should lie once you've picked."
                 " On a river or a lake it goes from bank to bank.")
    else:
        said += " There is no water near here. Once you've picked, click where it should lie."
    if recipe.left_out:
        said += f" I didn't understand \"{recipe.left_out}\", so I left that out."
    return said


def answer(recipe: Recipe, shown: list[dict[str, Any]]) -> str:
    return f"Built a {shown[0]['name'][0].lower()}{shown[0]['name'][1:]}."


# Changing a bridge that lies there.
_THE = r"(?:the|this|that|my) (?:(?:last|new|selected|\w+) )?(?:foot)?bridge|it"
_CHANGE = re.compile(rf"(?:please |now |and |then )*(?:make|turn|change|set|build|paint) (?:{_THE}) (?P<what>.+)", re.I)


def change(
    message: str, preview: dict[str, Any], selected_object_id: str | None
) -> tuple[dict[str, Any], str] | None:
    """The edit a sentence about a bridge asks for and what to answer, or None."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _CHANGE.fullmatch(text)
    there = [obj for obj in preview.get("objects") or [] if (obj.get("asset") or {}).get("archetype") == "bridge"]
    chosen = next((obj for obj in there if obj["id"] == selected_object_id), None)
    if not match or not (chosen := chosen or (there[-1] if there and _says("(?:foot)?bridge", text) else None)):
        return None
    what, (long, _, wide) = match["what"], chosen["size"]
    params, said = chosen["asset"]["params"], []
    edit: dict[str, Any] = {"type": "update_object", "object_id": chosen["id"]}
    fall, material = float(params.get("fall") or 0), params["material"]
    sizes, rest = _sizes(what)
    if new := next((name for name, words in _MATERIALS.items() if _says(words, rest)), ""):
        material, edit["bridge"] = new, {"material": new, "fall": fall}
        said.append(f"made of {new}")
    if color := next((value for name, value in COLORS.items() if _says(name, rest)), ""):
        edit["color"] = color
        said.append("painted")
    across = sizes.get("wide") or (wide * 1.5 if _says("wider|broader|bigger|larger", rest) else wide * 0.67
                                   if _says("narrower|smaller|thinner", rest) else None)
    if across:
        wide = round(min(MOST["wide"], max(LEAST["wide"], across)), 2)
        said.append(f"{_plain(wide)} wide")
    longer = sizes.get("long") or (long * 1.3 if _says("longer", rest) else long * 0.75
                                   if _says("shorter", rest) else None)
    if longer:
        long = round(min(MOST["long"], max(LEAST["long"], longer)), 2)
        said.append(f"{_plain(long)} long")
    if not said:
        return None
    if new or across or longer:
        edit["size"] = bridges.usual_size(material, long, fall, wide)
        if longer:
            edit.pop("bridge", None)  # Its ends lie on other ground now, so how much it falls follows from that.
            if new:
                edit["bridge"] = {"material": new}
    return edit, f"The bridge is {' and '.join(said)} now."
