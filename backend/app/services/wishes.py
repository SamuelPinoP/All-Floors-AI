"""One sentence that wishes for several things: "an ocean with a bridge that goes to a horror mansion" (#550).

It is taken apart into what the rules of this folder can make each by itself. Land and water come first, because
the rest stands on them. What nobody can make yet is named in the answer.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

from app.engines import bridges, ocean
from app.schemas import EnvironmentBlueprint
from app.services import block_chat, bridge_chat, houses, wall_chat, water_chat, whereabouts
from app.services.houses import _NOUNS as HOUSES
from app.services.placing import Asked, settle
from app.services.scene_edits import AddObject, ocean_of
from app.services.water_chat import _ANY as WATERS, _plain, _sizes

_NOUN = {
    "ocean": r"oceans?|seas?|seaside|beach(?:es)?|coast(?:line)?s?", "island": r"islands?|isles?|islets?",
    # A pool is what somebody wants at a house, and not a pond.
    "bridge": r"(?:foot)?bridges?", "water": WATERS.replace("|pools?", ""),
    "block": block_chat.NOUNS, "house": HOUSES, "wall": r"walls?",
}
_COUNT = r"an?|another|one|some|two|three|four|five|six|[2-6]"
_NOT_A_LOOK = (r"an?|the|with|and|that|which|to|of|in|on|by|near|next|beside|over|across|goes|leads|leading|going|has"
               r"|have|is|are|its?|my|this|from|at|around|for|where|like|but")
_HEAD = re.compile(
    rf"\b(?P<how>{_COUNT})\s+(?P<looks>(?:(?!(?:{_NOT_A_LOOK})\b)[\w'.,-]+\s+){{0,6}}?)"
    rf"(?:{'|'.join(f'(?P<{kind}>{words})' for kind, words in _NOUN.items())})\b", re.I)
_VERB = r"(?:add|create|place|build|make|bring|put|generate|dig|draw|give me|i want|i need|i'd like)"
_ASK = re.compile(
    r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to|let's|lets) )*"
    rf"{_VERB} (?:me |us |in |here )?", re.I)
# What joins two things. The word that stays says how the second one lies to the first.
_JOIN = re.compile(
    rf"(?:[\s,.;]|\b(?:and|then|also|plus|with|it has|there is|there are|that has|which has|please|{_VERB})\b"
    r"|\b(?P<how>(?:(?:that|which) )?(?:goes|going|leads|leading|runs|running|takes \w+|connects|connecting)?\s*"
    r"(?:over to|to|towards?|onto|into)|next to|beside|near|close to|by|in front of|on top of|on|in|at|over|across"
    r"|around|between)\b)+$", re.I)
_SIDE = re.compile(
    r"\b(?:in|on|to|at|along)? ?(?:the )?(north|south|east|west)(?:ern)?(?: (?:side|edge|coast))?\b", re.I)
_BIG, _SMALL = r"big|large|huge|vast|wide|giant|endless|massive", r"small|little|tiny|narrow"


@dataclass
class Part:
    """One thing of a sentence: what it is, how it lies to the one before, and its own words."""

    kind: str
    how: str
    looks: str
    noun: str
    rest: str = ""
    # "to", "by", "on" or "over", or nothing when it only stands beside the others.
    link: str = ""

    def says(self) -> str:
        """The part as a sentence of its own."""
        return re.sub(r"\s+", " ", f"add {self.how} {self.looks} {self.noun} {self.rest}").strip()


@dataclass
class Wish:
    parts: list[Part] = field(default_factory=list)

    def of(self, *kinds: str) -> list[Part]:
        return [part for part in self.parts if part.kind in kinds]


def read(message: str) -> Wish | None:
    """The things a sentence asks for, or None when the other rules read it, or it is about something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    asked = _ASK.match(text)
    if not asked or re.search(r"\b(?:don't|do not|not|unless|except|remove|delete)\b", text, re.I):
        return None
    text = text[asked.end():]
    heads = list(_HEAD.finditer(text))
    if not heads or heads[0].start() > 0:
        return None
    parts = []
    for i, head in enumerate(heads):
        kind = next(name for name in _NOUN if head[name])
        rest = text[head.end():heads[i + 1].start() if i + 1 < len(heads) else len(text)]
        part = Part(kind, head["how"], (head["looks"] or "").strip(), head[kind], rest)
        if i:
            before = parts[-1]
            joined = _JOIN.search(before.rest)
            if not joined:
                return None
            part.link = _link(joined.group(0))
            before.rest = before.rest[:joined.start()]
        parts.append(part)
    if len(parts) == 1 and parts[0].kind not in ("ocean", "island"):
        return None
    return Wish(parts)


def for_a_new_world(prompt: str) -> str | None:
    """What of a new world's prompt is made once its land is there, as a sentence for the chat: its bridge."""
    text = re.sub(r"\s+", " ", prompt).strip()
    if len(text) <= 400:
        whole = text if _ASK.match(text) else f"create {text}"
        if (wish := read(whole)) and wish.of("bridge"):
            return whole
    bridge = next((head for head in _HEAD.finditer(text) if head["bridge"]), None)
    if bridge is None:
        return None
    rest = re.split(r"[.;,!?]| (?:and|with|at|by|under|during) ", text[bridge.end():], maxsplit=1)[0]
    words = f"add {bridge.group(0)}{rest}"
    return words if bridge_chat.read(words, {}) else None


def _link(words: str) -> str:
    said = words.casefold()
    for link, pattern in (("by", r"next to|beside|near|close to|by|in front of|at"), ("to", r"to|towards?|onto|into"),
                          ("on", r"on top of|on|in"), ("over", r"over|across"), ("around", r"around|between")):
        if re.search(rf"\b(?:{pattern})\b", said):
            return link
    return ""


def ocean_wish(wish: Wish, near: tuple[float, float] | None) -> dict[str, Any] | None:
    """The edit for the sea and the island of a sentence, or None when it has neither."""
    sea, islands = next(iter(wish.of("ocean")), None), [] if in_a_lake(wish) else wish.of("island")
    if not sea and not islands:
        return None
    words = " ".join(f"{part.looks} {part.rest}" for part in wish.of("ocean"))
    edit: dict[str, Any] = {"type": "set_ocean", "near": near}
    if side := _SIDE.search(words):
        edit["side"] = side[1].casefold()
    if re.search(rf"\b(?:{_BIG})\b", words, re.I):
        edit["share"] = 0.45
    elif re.search(rf"\b(?:{_SMALL})\b", words, re.I):
        edit["share"] = 0.2
    bridge = next(iter(wish.of("bridge")), None)
    if islands or bridge:
        looks = " ".join(f"{part.looks} {part.rest}" for part in islands)
        sizes, _ = _sizes(looks)
        edit["island_m"] = min(80.0, max(8.0, sizes["wide"] / 2)) if "wide" in sizes else (
            40.0 if re.search(rf"\b(?:{_BIG})\b", looks, re.I) else 15.0
            if re.search(rf"\b(?:{_SMALL})\b", looks, re.I) else 24.0)
    if bridge:
        long = _sizes(f"{bridge.looks} {bridge.rest}")[0].get("long")
        if long:
            # Both ends lie on land, so less than its length is water.
            edit["gap_m"] = min(150.0, max(8.0, long - 18))
    return edit


def in_a_lake(wish: Wish) -> bool:
    """Whether the island of a sentence belongs into its lake, where none can be made yet."""
    return bool(wish.of("island")) and not wish.of("ocean") and any(
        re.fullmatch(r"lakes?|ponds?|pools?", part.noun, re.I) for part in wish.of("water"))


def ocean_said(made: dict[str, Any], gone: int, new_sea: bool) -> str:
    """What the answer says about the sea."""
    island = made.get("island")
    if new_sea:
        said = f"The ocean is there, on the {made['side']} side"
        said += f", with an island {_plain(island['radius_m'] * 2)} wide." if island else "."
    else:
        said = f"There is an island in the sea now, {_plain(island['radius_m'] * 2)} wide."
    if gone:
        said += f" {gone} thing{'s' if gone > 1 else ''} that stood there {'are' if gone > 1 else 'is'} gone."
    return said


def left_over(wish: Wish) -> list[str]:
    """Words about the sea and the island that nothing was made of."""
    left = []
    for part in wish.of("ocean", "island"):
        words = re.sub(_SIDE, " ", _sizes(f"{part.rest}")[1])
        words = re.sub(r"\b(?:in|on|to|at|of|the|this|my|world|map|it|here|there|please|with|and|side|sea|ocean|middle"
                       r"|water|around|a|an|for|me)\b|[.,]", " ", words, flags=re.I)
        if re.search(r"[a-z]{3,}", words, re.I):
            left.append(re.sub(r"\s+", " ", words).strip()[:60])
    return left


# ------------------------------------------------------------------ making it
HAS_IT = ("This world has a sea already. Say which side another one should come in from, "
          "like \"add an ocean in the west\".")
MAKERS: dict[str, Any] = {"house": houses, "block": block_chat, "wall": wall_chat, "bridge": bridge_chat}
Spot = tuple[float, float]


@dataclass
class Plan:
    """What a sentence comes to: edits to make now, and designs to pick from for one thing."""

    commands: list[dict[str, Any]] = field(default_factory=list)
    said: list[str] = field(default_factory=list)
    kind: str = ""
    recipe: Any = None
    designs: list[dict[str, Any]] = field(default_factory=list)
    where: str | None = None
    at: Spot | None = None
    turn: float | None = None


def had_sea(project: dict[str, Any]) -> bool:
    return ocean.has_sea(project["preview"])


def has_it(edit: dict[str, Any], wish: Wish, project: dict[str, Any]) -> bool:
    """Whether the world has the sea and the island already that a sentence asks for."""
    if not had_sea(project) or edit.get("side"):
        return False
    island = (ocean_of(project.get("scene_edits") or []) or {}).get("island")
    return bool(island) if edit.get("island_m") and not wish.of("island") else not edit.get("island_m")


def carry_out(
    wish: Wish, project: dict[str, Any], blueprint: EnvironmentBlueprint, sea: dict[str, Any] | None, asked: Asked
) -> Plan:
    """Water, bridges and buildings of a sentence, in a world where its sea is already."""
    plan, near = Plan(), asked.looking_at or (0.0, 0.0)
    left = left_over(wish) + (["an island in a lake"] if in_a_lake(wish) else [])
    island = (sea or ocean_of(project.get("scene_edits") or []) or {}).get("island")
    water = _waters(wish, project, near, plan)
    span = _bridges(wish, project, blueprint, island if wish.of("ocean", "island") else None, water, near, asked, plan)

    buildings = wish.of("house", "block", "wall")
    # Buildings can be walked into, so one of them is what the sentence is about.
    main = next((part for part in buildings if part.kind != "wall"), buildings[0] if buildings else None)
    for part in [*(each for each in buildings if each is not main), *([main] if main else [])]:
        maker = MAKERS[part.kind]
        recipe = maker.read(part.says(), project["preview"], None)
        if recipe is None:
            left.append(f"{part.how} {part.looks} {part.noun}".replace("  ", " "))
            continue
        made = maker.make(recipe, blueprint)
        if part is not main or recipe.count > 1:
            commands = [AddObject.model_validate(maker.command_of(made[i % len(made)])) for i in range(recipe.count)]
            placed = settle(project["preview"], {}, commands, asked)
            plan.commands += [command.model_dump(mode="python", exclude_none=True) for command in placed]
            plan.said.append(f"Built {part.how} {part.noun}." if recipe.count == 1 else maker.answer(recipe, made))
            continue
        plan.kind, plan.recipe, plan.designs = part.kind, recipe, made
        deep = max(max(design["command"]["size"][0], design["command"]["size"][2]) for design in made) / 2
        _stands(wish, part, project, island, span, water, near, deep, asked, plan)
        plan.said.append(maker.offer(recipe, made, plan.where))
    if left:
        plan.said.append(f"I can't make {_and(left)} yet, so I left that out.")
    return plan


def _and(names: list[str]) -> str:
    return " and ".join(f"\"{name.strip()}\"" for name in names)


def _is_there(noun: str, preview: dict[str, Any]) -> bool:
    """Whether the world has such water already: a pond is no river."""
    still = bool(re.fullmatch(r"lakes?|ponds?|pools?", noun, re.I))
    if still and (preview.get("water") or {}).get("visible") and (preview.get("water") or {}).get("bodies"):
        return True
    hidden = preview.get("hidden_water_ids") or []
    lines = [river for river in preview.get("rivers") or [] if river["id"] not in hidden]
    return any((each.get("kind") == "surface") == still
               for each in [*lines, *(preview.get("water_features") or [])] if each.get("kind") != "waterfall")


def _waters(wish: Wish, project: dict[str, Any], near: Spot, plan: Plan) -> Spot | None:
    """Rivers, lakes and waterfalls. Returns the middle of the last one, seen from where somebody looks."""
    spot = None
    for part in wish.of("water"):
        there = whereabouts.find(f"at the {part.noun}", project, near) if (
            part.link in ("by", "over") and _is_there(part.noun, project["preview"])) else None
        if there:  # "By a lake" means the one that is there.
            spot = there
            continue
        words, by = part.says(), near
        if where := houses._WHERE.search(part.rest):  # "a pond near the church"
            by = whereabouts.find(where.group(0), project, near) or near
            if by is not near:
                words = part.says().replace(where.group(0), "")
        made = water_chat.make(words, project["preview"], by)
        if made is None:
            plan.said.append(f"I can't make \"{part.says()[4:]}\" yet, so I left that out.")
            continue
        edit, said = made
        if edit is None:
            plan.said.append(said)
            continue
        plan.commands.append(edit)
        plan.said.append(re.sub(r" Say \".*$", "", said))
        feature = edit["feature"] | {"id": "wished"}
        project["preview"] = project["preview"] | {
            "water_features": [*(project["preview"].get("water_features") or []), feature]}
        points = [(x, z) for x, _, z in feature["points"]]
        spot = points[0] if feature["kind"] == "surface" else min(points, key=lambda each: math.dist(each, near))
    return spot


def _bridges(
    wish: Wish, project: dict[str, Any], blueprint: EnvironmentBlueprint, island: dict[str, Any] | None,
    water: Spot | None, near: Spot, asked: Asked, plan: Plan,
) -> dict[str, Any] | None:
    """The bridges of a sentence. One is built at once when there is a building to pick as well."""
    lies = None
    for part in wish.of("bridge"):
        recipe = bridge_chat.read(part.says(), project["preview"])
        if recipe is None:
            plan.said.append(f"I can't make \"{part.says()[4:]}\" yet, so I left that out.")
            continue
        vague = not recipe.where or re.match(r"(?:it|them|there|the (?:island|sea|ocean|water))\b", recipe.where, re.I)
        if island and vague:
            recipe.way, recipe.where = "to", "the island"
        elif water and (vague or bridge_chat._WATER.fullmatch(recipe.where)):
            recipe.way, recipe.where, near = "over", "the water", water
        where = bridge_chat.place(project, recipe, near, asked.selected_object_id)
        made = bridge_chat.make(recipe, blueprint)
        lies = recipe.lies
        if wish.of("house", "block", "wall"):
            plan.commands.append(bridge_chat.command_of(made[0]))
            name = made[0]["name"]
            plan.said.append(f"A {name[0].lower()}{name[1:]} goes {where or 'where you looked'}, "
                             f"{_plain(lies['long'])} long. Click it to change what it is made of."
                             f"{bridge_chat.too_short(recipe)}")
        else:
            plan.kind, plan.recipe, plan.designs, plan.where = "bridge", recipe, made, where
            plan.said.append(bridge_chat.offer(recipe, made, where))
    return lies


def _stands(
    wish: Wish, part: Part, project: dict[str, Any], island: dict[str, Any] | None, span: dict[str, Any] | None,
    water: Spot | None, near: Spot, deep: float, asked: Asked, plan: Plan,
) -> None:
    """Where the building goes that somebody picks: on the island, where the bridge ends, or beside the water."""
    recipe = plan.recipe
    index = wish.parts.index(part)
    after = wish.parts[index + 1] if index + 1 < len(wish.parts) else None
    on_it = bool(re.search(r"\b(?:island|isle|islet)\b", recipe.where, re.I)) or bool(
        after and after.kind == "island" and after.link in ("on", "by"))
    if island and (on_it or wish.of("ocean", "island") and (span or wish.of("island")) and not recipe.where):
        plan.where, plan.at, recipe.where = "on the island", tuple(island["at"]), ""
        to = span["position"] if span else (*near, *near)
        plan.turn = round(math.atan2(to[0] - plan.at[0], to[2 if span else 1] - plan.at[1]), 3)
        return
    if span and part.link == "to":
        x, _, z = span["position"]
        reach, turn = span["long"] / 2 + deep + 7, span["rotation_y"]
        ends = [(x + math.cos(turn) * reach * way, z - math.sin(turn) * reach * way) for way in (1, -1)]
        plan.at = max(ends, key=lambda end: math.dist(end, near))
        plan.where, recipe.where = "where the bridge ends", ""
        plan.turn = round(math.atan2(x - plan.at[0], z - plan.at[1]), 3)
        return
    beside = after and after.kind == "water" and after.link == "by"
    beside = beside or bool(
        water and re.fullmatch(r"(?:beside|by|near|next to|close to|at) (?:it|the \w+)", recipe.where))
    if water and beside:
        waters, best = bridges.Waters(project["preview"]), None
        for i in range(24):
            way = (math.cos(i * math.tau / 24), math.sin(i * math.tau / 24))
            for step in range(4, 120, 2):
                spot = (water[0] + way[0] * step, water[1] + way[1] * step)
                if waters.inside(*spot) and not waters.over(*spot, 0.4):
                    end = (spot[0] + way[0] * (deep + 5), spot[1] + way[1] * (deep + 5))
                    slope = abs(waters.at(*end) - waters.at(*spot))
                    cost = math.dist(end, near) * 0.2 + slope * 4 + step
                    if waters.inside(*end) and not waters.over(*end, 0.4) and (best is None or cost < best[0]):
                        best = (cost, end, spot)
                    break
        if best:
            _, plan.at, shore = best
            plan.where, recipe.where = "beside the water", ""
            plan.turn = round(math.atan2(shore[0] - plan.at[0], shore[1] - plan.at[1]), 3)
            return
    if recipe.where and (at := whereabouts.find(recipe.where, project, near, asked.selected_object_id)):
        plan.where, plan.at = recipe.where, at


# ------------------------------------------------------------------ changing the sea that is there
_POLITE = r"(?:(?:please|now|then|and|can you|could you) )*"
_THE_SEA = r"(?:the|this|my|that) (?:new )?(?:ocean|sea)"
_THE_ISLAND = r"(?:the|this|my|that) (?:new )?(?:island|isle|islet)"
_GONE = re.compile(rf"{_POLITE}(?:remove|delete|take away|get rid of|fill in|drain) "
                   rf"(?:(?P<sea>{_THE_SEA})|(?P<island>{_THE_ISLAND}))(?: again| please)?", re.I)
_MAKE = re.compile(rf"{_POLITE}(?:make|turn|change|set) "
                   rf"(?:(?P<sea>{_THE_SEA})|(?P<island>{_THE_ISLAND})) (?P<what>.+)", re.I)
_MOVE = re.compile(rf"{_POLITE}(?:move|put|bring|shift) {_THE_SEA} (?P<what>.+)", re.I)


def change(message: str, project: dict[str, Any]) -> tuple[dict[str, Any], str] | None:
    """The edit for a sentence about the ocean or the island that a world got, and what to answer."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    now = ocean_of(project.get("scene_edits") or [])
    if now is None:
        return None
    island, edit = now.get("island"), {"type": "set_ocean"}
    if gone := _GONE.fullmatch(text):
        if gone["sea"]:
            return edit | {"remove": True}, "The ocean is gone, and the land that was there is back."
        return (edit | {"island_m": 0}, "The island is gone.") if island else None
    if moved := _MOVE.fullmatch(text):
        found = _SIDE.search(moved["what"])
        side = found and found[1].casefold()
        return (edit | {"side": side}, f"The ocean is on the {side} side now.") if side else None
    made = _MAKE.fullmatch(text)
    if not made:
        return None
    more = bool(re.search(r"\b(?:bigger|larger|wider|broader|more)\b", made["what"], re.I))
    less = bool(re.search(r"\b(?:smaller|narrower|less)\b", made["what"], re.I))
    sizes, _ = _sizes(made["what"])
    if made["sea"] and now["side"] and more != less:
        share = min(0.6, max(0.15, now["share"] * (1.35 if more else 0.7)))
        return edit | {"share": round(share, 3)}, f"The ocean takes {round(share * 100)}% of the world now."
    if made["island"] and island and ("wide" in sizes or more != less):
        radius = sizes["wide"] / 2 if "wide" in sizes else island["radius_m"] * (1.4 if more else 0.7)
        radius = min(80.0, max(8.0, radius))
        return edit | {"island_m": round(radius, 1)}, f"The island is {_plain(radius * 2)} wide now."
    return None
