"""Everyday sentences about single things, read by rules, so none of them waits for the local AI (#539).

"Add three pine trees near the lake", "make the bench bigger", "move it 5 m north", "turn on the rain". A sentence
that isn't understood to its last word gives nothing here, and the local AI reads it.
"""

from __future__ import annotations

import math
import random
import re
from dataclasses import dataclass
from typing import Any

from app.engines import cars
from app.engines.blockout import PROP_DIMS, TREES
from app.engines.tree_kinds import KINDS as NAMED_TREES
from app.services import tree_rows, whereabouts
from app.services.chat_edit_fallback import _COUNTS, _THINGS, CAR_PAINT, COLORS, NOWHERE, deterministic_edit
from app.services.placing import Place, along_a_road, find_spot
from app.services.play_words import pieces_wanted
from app.services.scene_edits import MAX_SELECTED_OBJECTS, shape_of

Object = dict[str, Any]
Point = tuple[float, float]


@dataclass(frozen=True)
class Quick:
    """What a sentence asks for: the edits, the spot for what is added, and what to say besides what changed."""

    commands: list[dict[str, Any]]
    at: Point | None = None
    more: str = ""
    # Whether all that is added stands where it should already.
    placed: bool = False


# --- The things a world has, by the words people use for them ---------------------------------------------------

_KINDS = {
    "bench": "bench", "seat": "bench", "car": "vehicle", "vehicle": "vehicle", "tree": "tree",
    "streetlight": "streetlight", "street light": "streetlight", "street lamp": "streetlight", "lamp": "streetlight",
    "lamp post": "streetlight", "lamppost": "streetlight", "lantern": "streetlight", "planter": "planter",
    "flower pot": "planter", "crate": "crate", "box": "crate", "vending machine": "vending_machine",
    "neon sign": "neon_sign", "billboard": "billboard", "dumpster": "dumpster", "antenna": "antenna",
    "building": "building", "wall": "wall", "bridge": "bridge", "barrel": "barrel", "ball": "ball", "coin": "coin",
    "door": "door", "lift": "lift", "elevator": "lift", "block": "block", "sign": "signpost", "button": "button",
}
_SPECIES = {"pine": "pine", "pine tree": "pine", "fir": "pine", "fir tree": "pine", "palm": "palm",
            "palm tree": "palm", "dead tree": "dead", "bare tree": "dead",
            "leafy tree": "broadleaf", "broadleaf tree": "broadleaf", "bush": "shrub", "shrub": "shrub",
            "weeping willow": "willow", "weeping willow tree": "willow", "fruit tree": "apple",
            **{f"{kind}{tree}": kind for kind in NAMED_TREES for tree in ("", " tree") if kind != "apple" or tree}}
# The ones that come one by one. Bushes are scattered over a patch of land, which the local AI does.
_PLANTED = ("pine", "palm", "dead", "broadleaf", *NAMED_TREES)
_THIS = {"it", "this", "that", "him", "her", "them", "these", "those", "the selected object", "the selected one",
         "this one", "that one", "selected object", "this object", "that object", "this thing", "that thing"}
_PICKED = re.compile(r"(?:the |this |that |my )?(?:selected|chosen|highlighted) (?P<noun>[a-z ]+)")
_ALL = re.compile(r"(?:all|every|each)(?:\s+(?:of\s+)?(?:the|my|these|those))?(?:\s+single)?\s+", re.I)
_THE = re.compile(r"(?:the|my|this|that|these|those|a|an)\s+", re.I)


def _singular(word: str) -> str:
    for ending, instead in (("ches", "ch"), ("boxes", "box"), ("bushes", "bush"), ("ies", "y"), ("s", "")):
        if word.endswith(ending) and not word.endswith("ss"):
            return word[: -len(ending)] + instead
    return word


def _is_a(obj: Object, noun: str) -> bool:
    if noun in _SPECIES:
        grown = (obj.get("foliage") or {}).get("species") or obj.get("species")
        # Oaks and birches are leafy trees too.
        return obj.get("kind") == "tree" and (grown == _SPECIES[noun] or _SPECIES[noun] == "broadleaf"
                                              and grown in NAMED_TREES)
    called = re.sub(r"\s*\d+$", "", str(obj.get("label") or "")).casefold()
    if called == noun:
        return True
    kind = _KINDS.get(noun)
    return bool(kind) and kind in (obj.get("kind"), obj.get("prop_kind"), (obj.get("asset") or {}).get("archetype"))


class _Missing(Exception):
    """Somebody means a kind of thing that this world has none of."""


@dataclass(frozen=True)
class _Seen:
    """The world as somebody has it in front of them."""

    project: Object
    selected: str | None
    looking_at: Point | None
    looking_from: Point | None

    @property
    def objects(self) -> list[Object]:
        return list((self.project.get("preview") or {}).get("objects") or [])

    @property
    def near(self) -> Point:
        return self.looking_at or (0.0, 0.0)

    def recent(self) -> set[str]:
        """What the message before this one was about."""
        turns = self.project.get("chat_messages") or []
        changes = (turns[-1].get("changes") or []) if turns else []
        return {str(change["object_id"]) for change in changes if change.get("object_id")}

    def named(self, words: str) -> tuple[list[Object], str]:
        """The objects that words like "it", "the bench" or "all cars" mean, and what to say when it's one of many."""
        said = re.sub(r"\s+", " ", words.strip().casefold())
        if said in _THIS or (picked := _PICKED.fullmatch(said)) and any(
                obj["id"] == self.selected and _is_a(obj, picked["noun"]) for obj in self.objects):
            return [obj for obj in self.objects if obj["id"] == self.selected], ""
        exact = [obj for obj in self.objects if str(obj.get("label") or "").casefold() in (said, _THE.sub("", said, 1))]
        if len(exact) == 1:
            return exact, ""
        everything = _ALL.match(said)
        noun = said[everything.end():] if everything else _THE.sub("", said, 1) if _THE.match(said) else said
        one = _singular(noun)
        found = [obj for obj in self.objects if _is_a(obj, one) or _is_a(obj, noun)]
        if not found and _SPECIES.get(one) in NAMED_TREES:
            # Worlds from before trees had kinds: any leafy tree is what somebody means there.
            found = [obj for obj in self.objects if _is_a(obj, "leafy tree") and obj.get("species") == "broadleaf"]
        if not found and (one in _KINDS or one in _SPECIES):
            raise _Missing(one)
        if everything or one != noun:
            return found, ""
        if len(found) < 2:
            return found, ""
        # One of several: the one that is selected, the one just talked about, or else the nearest to the view.
        for wanted in ({self.selected}, self.recent()):
            known = [obj for obj in found if obj["id"] in wanted]
            if len(known) == 1:
                return known, ""
        if self.looking_at is None:
            return [], ""
        found.sort(key=lambda obj: math.dist(self.near, (obj["position"][0], obj["position"][2])))
        return found[:1], f"There are {len(found)}, so I took the one in the middle of your view."


# --- Adding ------------------------------------------------------------------------------------------------------

_PLEASE = re.compile(r"^(?:(?:hey|ok(?:ay)?|now|then|and|please|also|just|(?:can|could|would|will)\s+you"
                     r"|i\s+(?:want|need)(?:\s+you)?(?:\s+to)?|i(?:'d| would)\s+like(?:\s+you)?(?:\s+to)?"
                     r"|let(?:'s| us))[\s,]+)+", re.I)
_POLITE_END = re.compile(r"[\s,]+(?:please|for me|now|too|as well|thanks|thank you)$", re.I)
_ADD = re.compile(r"(?:add|place|put|create|make|plant|spawn|give me|build|insert|drop|bring in)(?:\s+(?:me|in))?\s+"
                  r"(?P<what>.+)", re.I)
_WHERE = re.compile(
    r"\s+(?P<where>(?:right\s+|just\s+|over\s+)?(?:by|beside|near|next to|close to|at|on|in front of|along|across from|"
    r"around|behind|to the (?:left|right) of|on the (?:left|right) (?:side )?of|in the (?:middle|cent(?:er|re)))\b.*"
    r"|(?:right |over )?(?:here|there)|in front of me|nearby)$", re.I)
_HERE = re.compile(r"(?:right |over |just )?(?:here|there|nearby|in front of me|near me|next to me|by me)", re.I)
_BY_A_THING = re.compile(r"(?:right |just )?(?:to the |on the )?(?P<side>behind|left|right|in front)(?: side)?(?: of)? "
                         r"(?P<thing>(?:the|my|this|that) .+|it)", re.I)
_MANY = _COUNTS | {"some": 4, "a few": 3, "several": 5, "a couple of": 2, "a couple": 2, "many": 12, "lots of": 15,
                   "a lot of": 15, "more": 4, "a dozen": 12, "another": 1, "eleven": 11, "twelve": 12, "fifteen": 15,
                   "twenty": 20, "some more": 4, "a few more": 3}
_ITEM = re.compile(
    rf"(?:(?P<count>\d+|{'|'.join(sorted(_MANY, key=len, reverse=True))})\s+)?(?:(?P<more>more)\s+)?"
    r"(?:(?P<how>big|large|huge|giant|small|little|tiny|tall)\s+)?"
    r"(?:(?P<age>old|ancient|very old|young|new|grown)\s+)?"
    rf"(?:(?P<color>{'|'.join(COLORS)})\s+)?(?P<name>[a-z][a-z -]*?)", re.I)
_HOW = {"big": (1.4, 1.4), "large": (1.4, 1.4), "huge": (2.0, 2.0), "giant": (3.0, 3.0), "small": (0.7, 0.7),
        "little": (0.7, 0.7), "tiny": (0.45, 0.45), "tall": (1.0, 1.5)}
_MOST = 40
_AGES = {"old": "old", "ancient": "old", "very old": "old", "young": "young", "new": "young"}
_ROW = re.compile(r"(?:(?:a|an|one|the)\s+)?(?:(?:long|short|straight|neat)\s+)?(?:row|line|avenue|alley)\s+of\s+"
                  r"(?P<item>.+)", re.I)
_ORCHARD = re.compile(r"(?:(?:a|an|one|the)\s+)?(?:(?:small|little|apple|fruit)\s+)*orchard(?:\s+of\s+apple\s+trees)?",
                      re.I)
_IN_A_ROW = 6
_NEW: dict[str, tuple[str, tuple[float, float, float], str]] = {
    **_THINGS,
    "street light": _THINGS["streetlight"], "street lamp": _THINGS["streetlight"], "lamp": _THINGS["streetlight"],
    "lamp post": _THINGS["streetlight"], "lamppost": _THINGS["streetlight"], "vehicle": _THINGS["car"],
    "dumpster": ("dumpster", PROP_DIMS["dumpster"], "#3f5d4b"), "antenna": ("antenna", PROP_DIMS["antenna"], "#8b9298"),
    "wooden bench": _THINGS["bench"], "wooden crate": _THINGS["crate"], "wooden box": _THINGS["crate"],
    "box": _THINGS["crate"], "flower pot": _THINGS["planter"],
}
_NEW = {name: thing for name, thing in _NEW.items() if thing[0] not in ("tree", "person")}
_PLAIN_TREES = ("tree", "leafy tree", "broadleaf tree")


def _new(item: str) -> list[dict[str, Any]] | None:
    """The edits for "two red cars". None when that isn't something these rules can make."""
    found = _ITEM.fullmatch(item.strip())
    if not found:
        return None
    said, name = (found["count"] or "").casefold(), found["name"].casefold()
    one = _singular(name)
    count = int(said) if said.isdigit() else _MANY.get(said, 0)
    if not count:
        # "Add trees" is about a few of them. "Add tree" is one.
        count = 1 if one == name else 5
    if not 1 <= count <= _MOST:
        return None
    wide, tall = _HOW.get((found["how"] or "").casefold(), (1.0, 1.0))
    color = COLORS.get((found["color"] or "").casefold())
    age = _AGES.get((found["age"] or "").casefold(), "grown")
    if one in _PLAIN_TREES or one in _SPECIES:
        species = _SPECIES.get(one, "broadleaf")
        if color or species not in _PLANTED:
            return None
        across, high, leaves, _ = TREES[species]
        label = {"broadleaf": "Tree", "dead": "Bare tree", "apple": "Apple tree"}.get(species, species.capitalize())
        across, high = tree_rows.size_of(species, age) or (across * tree_rows.AGED[age], high * tree_rows.AGED[age])
        if age != "grown":
            label = f"{age.capitalize()} {label.casefold()}"
        return [{"type": "add_object", "kind": "tree", "label": label, "color": leaves, "species": species,
                 "position": NOWHERE, "size": (across * wide, high * tall, across * wide)}] * count
    if found["age"]:
        return None
    car = next((name for name, words in cars.WORDS.items() if re.fullmatch(words, one)), None)
    if car or one in ("car", "vehicle") and count == 1:
        # Which car a car is, is known from the start, so that the others can differ from it.
        picked, label = car or random.choice(("sedan", "hatch", "suv")), "SUV" if one == "suv" else one.capitalize()
        size = PROP_DIMS["vehicle"]
        return [{"type": "add_object", "kind": "vehicle", "label": label, "position": NOWHERE, "car": picked,
                 "color": color or (cars.KINDS[picked].color if car else CAR_PAINT),
                 "size": (size[0] * wide, size[1] * tall, size[2] * wide)}] * count
    if one in _NEW:
        kind, size, usual = _NEW[one]
        return [{"type": "add_object", "kind": kind, "label": one.removeprefix("wooden ").capitalize(),
                 "color": color or usual, "position": NOWHERE,
                 "size": (size[0] * wide, size[1] * tall, size[2] * wide)}] * count
    if color or found["how"]:
        return None
    if piece := pieces_wanted(f"add {count} {one}"):
        return None if piece[2] else [
            {"type": "add_asset_instance", "asset_id": f"piece_{piece[0]}", "position": NOWHERE}] * count
    return None


def _spot(where: str, message: str, seen: _Seen) -> tuple[bool, Point | None]:
    """Whether the words for a place are understood, and the spot itself. None is a place found later."""
    where = where.strip()
    if _HERE.fullmatch(where) or (along_a_road(message) and re.search(r"\b(?:road|street|path|lane|sidewalk)s?$",
                                                                    where, re.I)):
        return True, None
    if side := _BY_A_THING.fullmatch(where):
        about, _ = seen.named(side["thing"])
        at = _beside(about[0], side["side"].casefold(), seen) if len(about) == 1 else None
        return at is not None, at
    if re.search(r"\b(?:behind|between|left|right|roof|top of)\b", where, re.I):
        return False, None
    at = whereabouts.find(where, seen.project, seen.near, seen.selected)
    return at is not None, at


def _beside(obj: Object, side: str, seen: _Seen) -> Point | None:
    """The spot in front of a thing, behind it, or at one side of it as the person sees it."""
    (x, _, z), (width, _, depth) = obj["position"], obj["size"]
    if side in ("left", "right"):
        ahead = _ahead(seen)
        if ahead is None:
            return None
        way = (ahead[1], -ahead[0]) if side == "left" else (-ahead[1], ahead[0])
    else:
        yaw = float(obj.get("rotation_y") or 0)
        way = (math.sin(yaw), math.cos(yaw)) if side == "in front" else (-math.sin(yaw), -math.cos(yaw))
    away = max(width, depth) / 2 + 3
    return round(x + way[0] * away, 2), round(z + way[1] * away, 2)


def _clause(what: str, text: str, seen: _Seen) -> tuple[list[str], Point | None] | None:
    """The things in some words and the spot they name. None when the words for the place aren't understood."""
    at = None
    if where := _WHERE.search(what):
        known, at = _spot(where["where"], text, seen)
        if not known:
            return None
        what = what[: where.start()]
    return re.split(r"\s*,\s*(?:and\s+)?|\s+and\s+", what), at


def _in_order(item: str) -> tuple[list[dict[str, Any]], str] | None:
    """The trees of "a row of birches" or "an orchard", and which of the two it is."""
    if _ORCHARD.fullmatch(item.strip()):
        rows, columns = tree_rows.ORCHARD
        return _new(f"{rows * columns} apple trees") or [], "orchard"
    found = _ROW.fullmatch(item.strip())
    made = _new(found["item"]) if found else None
    if not found or not made or made[0]["type"] != "add_object" or made[0]["kind"] != "tree":
        return None
    said = bool(re.match(rf"(?:\d+|{'|'.join(sorted(_MANY, key=len, reverse=True))})\b", found["item"].strip(), re.I))
    return made if said else made[:1] * _IN_A_ROW, "row"


def _add(text: str, seen: _Seen) -> Quick | None:
    found = _ADD.fullmatch(text)
    if not found:
        return None
    clauses = [_clause(found["what"], text, seen)]
    if clauses[0] is None:
        # "An old oak by the lake and a row of birches": each has a place of its own.
        clauses = [_clause(part, part, seen) for part in re.split(r"\s+and\s+", found["what"])]
    commands: list[dict[str, Any]] = []
    groups: list[tuple[list[dict[str, Any]], str, Point | None]] = []
    for clause in clauses:
        if clause is None:
            return None
        for item in clause[0]:
            ordered = _in_order(item)
            made, how = ordered or (_new(item), "")
            if made is None:
                return None
            groups.append((made, how, clause[1]))
            commands += made
    if len(commands) > _MOST:
        return None
    if len(clauses) == 1 and not any(how for _, how, _ in groups):
        return Quick(commands, clauses[0][1] if clauses[0] else None)
    if any(command["type"] != "add_object" for command in commands):
        return None
    return _each_in_its_place(groups, text, seen)


def _each_in_its_place(
    groups: list[tuple[list[dict[str, Any]], str, Point | None]], text: str, seen: _Seen
) -> Quick:
    place, commands = Place(seen.project["preview"]), []
    for made, how, at in groups:
        near, size = at or seen.near, made[0]["size"]
        spots: list[Point | None] = []
        if how == "row":
            spots += tree_rows.row(place, size, len(made), near, _ahead(seen), bool(along_a_road(text)))
        elif how == "orchard":
            spots += tree_rows.orchard(place, size, near, _ahead(seen))
        # The ones that find no room in their row stand as near to it as they can.
        spots += [None] * (len(made) - len(spots))
        commands += [tree_rows.stand(place, command, spot, near, exact=not how and len(made) == 1)
                     for command, spot in zip(made, spots, strict=True)]
    return Quick(commands, placed=True)


# --- Changing what is there ----------------------------------------------------------------------------------------

_DELETE = re.compile(r"(?:delete|remove|erase|clear|get rid of|take away|throw away)\s+(?P<target>.+)", re.I)
_COLOR = re.compile(rf"(?:make|paint|color|colour|turn|change|set)\s+(?P<target>.+?)(?:'s\s+colou?r)?\s+"
                    rf"(?:(?:in\s+)?to\s+)?(?P<color>{'|'.join(COLORS)})", re.I)
_COLOR_OF = re.compile(rf"(?:change|make|set)\s+the\s+colou?r\s+of\s+(?P<target>.+?)\s+(?:to\s+)?"
                       rf"(?P<color>{'|'.join(COLORS)})", re.I)
_HOW_MUCH = (r"(?:(?P<much>a\s+(?:tiny\s+|little\s+)?bit|a\s+little|slightly|much|a\s+lot|way|far|even|\d+\s*%"
             r"|\d+\s*percent)\s+)?")
_GROW = re.compile(
    rf"(?:make\s+(?P<target>.+?)\s+{_HOW_MUCH}(?P<way>bigger|larger|smaller|taller|higher|shorter|lower|wider|narrower"
    r"|thinner|thicker|longer|deeper))", re.I)
_TIMES = {"twice": 2.0, "two times": 2.0, "double": 2.0, "three times": 3.0, "four times": 4.0, "half": 0.5,
          "five times": 5.0, "ten times": 10.0}
_GROW_TIMES = re.compile(
    rf"make\s+(?P<target>.+?)\s+(?P<times>{'|'.join(_TIMES)}|\d+(?:\.\d+)?\s*(?:x|times))"
    r"\s+(?:(?:as|its|the)\s+)?(?P<way>big|large|tall|high|wide|long|size|height|width|bigger|larger|taller|wider)"
    r"(?:\s+as\s+(?:it\s+is|now))?", re.I)
_DOUBLE = re.compile(r"(?P<times>double|triple|halve)\s+(?:the\s+(?P<way>size|height|width)\s+of\s+)?"
                     r"(?P<target>.+)", re.I)
_AXES = {"tall": (0, 1, 0), "high": (0, 1, 0), "height": (0, 1, 0), "short": (0, 1, 0), "low": (0, 1, 0),
         "wide": (1, 0, 0), "width": (1, 0, 0), "narrow": (1, 0, 0), "thin": (1, 0, 0), "thick": (1, 0, 0),
         "long": (0, 0, 1), "deep": (0, 0, 1)}
_UNITS = {"m": 1.0, "meter": 1.0, "metre": 1.0, "cm": 0.01, "centimeter": 0.01, "centimetre": 0.01, "ft": 0.3048,
          "foot": 0.3048, "feet": 0.3048, "inch": 0.0254, "inches": 0.0254, "km": 1000.0, "step": 1.0}
_LENGTH = (r"(?P<n>\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s*"
           rf"(?P<unit>{'|'.join(sorted(_UNITS, key=len, reverse=True))})s?")
_MEASURE = re.compile(rf"(?:make|set)\s+(?P<target>.+?)\s+(?:to\s+)?(?:be\s+)?{_LENGTH}\s+"
                      r"(?P<way>tall|high|wide|long|deep)", re.I)
_TURN = re.compile(
    r"(?:rotate|turn|spin)\s+(?P<target>.+?)(?:\s+(?:by\s+)?(?P<n>-?\d+(?:\.\d+)?)\s*(?:degrees?|deg|°))?"
    r"(?:\s+(?:to\s+the\s+)?(?P<way>left|right|clockwise|counter-?\s?clockwise|anti-?\s?clockwise|around|round|"
    r"upside down))?", re.I)
_COMPASS = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}
_WAY = (r"(?P<way>north|south|east|west|left|right|forwards?|ahead|back(?:wards?)?|closer|nearer|away|further away|"
        r"farther away|up(?:wards?)?|down(?:wards?)?|higher|lower)")
_MOVE = re.compile(
    rf"(?:move|push|shift|slide|drag|pull|nudge|raise|lower|lift)\s+(?P<target>.+?)(?:\s+(?:by\s+)?{_LENGTH})?"
    rf"(?:\s+(?P<much>a\s+(?:tiny\s+|little\s+)?bit|a\s+little|slightly|a\s+lot|far|much))?"
    rf"(?:\s+(?:to\s+the\s+|to\s+|towards?\s+)?(?:the\s+)?{_WAY}(?:\s+(?:to|from)\s+me)?)?"
    rf"(?:\s+(?P<after>a\s+(?:tiny\s+|little\s+)?bit|a\s+little|slightly|a\s+lot))?", re.I)
_MOVE_TO = re.compile(r"(?:move|put|bring|place|take|drag|set)\s+(?P<target>.+?)\s+(?:over\s+)?"
                      r"(?P<where>(?:to\s+)?(?:here|there)|(?:to|by|beside|near|next to|close to|at|on"
                      r"|in front of|behind|closer to|to the (?:left|right) of|in the (?:middle|cent(?:er|re)))"
                      r"\s*.*)", re.I)
# How big or far things can get by one sentence, in metres.
_LEAST_M, _MOST_M = 0.05, 400.0


def _ahead(seen: _Seen) -> Point | None:
    """The way the person looks, along the ground."""
    if not seen.looking_from or not seen.looking_at:
        return None
    dx, dz = seen.looking_at[0] - seen.looking_from[0], seen.looking_at[1] - seen.looking_from[1]
    far = math.hypot(dx, dz)
    return (dx / far, dz / far) if far > 0.05 else None


def _length(found: re.Match[str]) -> float | None:
    if not found["n"]:
        return None
    said = found["n"].casefold()
    return (float(said) if said[0].isdigit() else float(_COUNTS[said])) * _UNITS[found["unit"].casefold()]


def _amount(words: str | None) -> float:
    """How much "a bit" and "a lot" are, beside a plain change."""
    said = (words or "").casefold()
    return 0.4 if "bit" in said or "little" in said or "slight" in said else 2.0 if said and said != "even" else 1.0


def _resized(obj: Object, times: float, axes: tuple[int, int, int]) -> dict[str, Any] | None:
    size = [round(side * (times if axis else 1), 3) for side, axis in zip(obj["size"], axes, strict=True)]
    if not all(_LEAST_M <= side <= _MOST_M for side in size):
        return None
    if obj["kind"] == "building":
        # A building gets floors for its new height, and keeps its style.
        height = {"height": f"{size[1]:g} m"} if axes[1] else {}
        wide = {"footprint": f"{size[0]:g} m by {size[2]:g} m"} if axes[0] or axes[2] else {}
        return {"type": "update_object", "object_id": obj["id"], **height, **wide}
    return {"type": "update_object", "object_id": obj["id"], "size": size}


def _grow(text: str) -> tuple[str, float, tuple[int, int, int]] | None:
    """Whose size changes, by how much, and which way."""
    if found := _GROW_TIMES.fullmatch(text):
        said = re.sub(r"\s+", " ", found["times"].casefold())
        times = _TIMES.get(said) or float(re.match(r"[\d.]+", said)[0])  # type: ignore[index]
        way = found["way"].casefold()
    elif found := _DOUBLE.fullmatch(text):
        times = {"double": 2.0, "triple": 3.0, "halve": 0.5}[found["times"].casefold()]
        way = (found["way"] or "size").casefold()
    elif found := _GROW.fullmatch(text):
        way, much = found["way"].casefold(), (found["much"] or "").casefold()
        less = way in ("smaller", "shorter", "lower", "narrower", "thinner")
        if number := re.match(r"\d+", much):
            times = max(0.05, 1 - int(number[0]) / 100) if less else 1 + int(number[0]) / 100
        else:
            step = {0.4: 1.15, 1.0: 1.4, 2.0: 2.0}[_amount(much)]
            times = 1 / step if less else step
    else:
        return None
    root = {"bigger": "big", "larger": "big", "smaller": "big", "taller": "tall", "higher": "tall", "shorter": "short",
            "lower": "low", "wider": "wide", "narrower": "narrow", "thinner": "thin", "thicker": "thick",
            "longer": "long", "deeper": "deep"}.get(way, way)
    return found["target"], times, _AXES.get(root, (1, 1, 1))


_CARS = re.compile(
    rf"(?:turn|change|make|swap)\s+(?P<target>.+?)\s+(?:(?:in)?to\s+|for\s+)?an?\s+"
    rf"(?:{'|'.join(f'(?P<{name}>{words})' for name, words in cars.WORDS.items())})", re.I)
_SHAPE = re.compile(
    r"(?:(?:give|make)\s+(?P<target>.+?)\s+(?:another|a different|a new|some other)\s+(?:shape|form|crown)"
    r"|(?:another|a different|a new)\s+shape\s+for\s+(?P<other>.+)"
    r"|change\s+the\s+(?:shape|form|crown)\s+of\s+(?P<one>.+))", re.I)


def _other(text: str, seen: _Seen) -> Quick | None:
    """Another car in the place of a car, and another shape for a tree."""
    if found := _CARS.fullmatch(text):
        about, more = seen.named(found["target"])
        if not about or len(about) > MAX_SELECTED_OBJECTS or any(obj["kind"] != "vehicle" for obj in about):
            return None
        car = next(name for name in cars.KINDS if found[name])
        return Quick([{"type": "update_object", "object_id": obj["id"], "car": car} for obj in about], more=more)
    if found := _SHAPE.fullmatch(text):
        about, more = seen.named(found["target"] or found["other"] or found["one"])
        if not about or len(about) > MAX_SELECTED_OBJECTS or any(
                obj["kind"] != "tree" or obj.get("foliage") for obj in about):
            return None
        return Quick([{"type": "update_object", "object_id": obj["id"], "shape": (shape_of(obj) + 1) % 60}
                      for obj in about], more=more)
    return None


def _change(text: str, seen: _Seen) -> Quick | None:
    if found := _other(text, seen):
        return found
    if found := _DELETE.fullmatch(text):
        about, more = seen.named(found["target"])
        if not about:
            return None
        ids = [obj["id"] for obj in about]
        kind = about[0]["kind"]
        if len(ids) > MAX_SELECTED_OBJECTS:
            whole = {obj["id"] for obj in seen.objects if obj["kind"] == kind}
            return Quick([{"type": "delete_objects", "kind": kind}]) if whole == set(ids) else None
        return Quick([{"type": "delete_objects", "object_ids": ids}], more=more)

    if found := _COLOR_OF.fullmatch(text) or _COLOR.fullmatch(text):
        about, more = seen.named(found["target"])
        # Leaves and clothes have colors of their own, and other rules for them.
        if not about or len(about) > MAX_SELECTED_OBJECTS or any(obj["kind"] in ("tree", "person") for obj in about):
            return None
        color = COLORS[found["color"].casefold()]
        return Quick([{"type": "update_object", "object_id": obj["id"], "color": color} for obj in about], more=more)

    if found := _MEASURE.fullmatch(text):
        about, more = seen.named(found["target"])
        length, axes = _length(found), _AXES[found["way"].casefold()]
        axis = axes.index(1)
        changed = [_resized(obj, (length or 0) / obj["size"][axis], axes) for obj in about]
        return Quick([each for each in changed if each], more=more) if changed and all(changed) else None

    if grown := _grow(text):
        target, times, axes = grown
        about, more = seen.named(target)
        changed = [_resized(obj, times ** (0.4 if obj["kind"] == "person" else 1.0), axes)
                   for obj in about[: MAX_SELECTED_OBJECTS + 1]]
        if not changed or len(changed) > MAX_SELECTED_OBJECTS or not all(changed):
            return None
        return Quick([each for each in changed if each], more=more)

    if (found := _TURN.fullmatch(text)) and (found["n"] or found["way"] or text.casefold().startswith("rotate")):
        about, more = seen.named(found["target"])
        if not about or len(about) > MAX_SELECTED_OBJECTS or (found["way"] or "").casefold() == "upside down":
            return None
        way = (found["way"] or "").casefold()
        turn = math.radians(float(found["n"]) if found["n"] else 180 if way in ("around", "round") else 90)
        # Seen from above, to the right and with the clock is the other way round in three.js.
        turn *= -1 if way in ("right", "clockwise") else 1
        return Quick([{"type": "update_object", "object_id": obj["id"], "rotation_y": round(
            math.remainder(float(obj.get("rotation_y") or 0) + turn, math.tau), 4)} for obj in about], more=more)
    return _moved(text, seen)


def _moved(text: str, seen: _Seen) -> Quick | None:
    found = _MOVE.fullmatch(text)
    verb = text.split(" ", 1)[0].casefold()
    way = (found["way"] or {"raise": "up", "lift": "up", "lower": "down"}.get(verb, "")).casefold() if found else ""
    if found and way:
        about, more = seen.named(found["target"])
        if not about or len(about) > MAX_SELECTED_OBJECTS:
            return None
        length, much = _length(found), _amount(found["much"] or found["after"])
        ahead = _ahead(seen)
        up = 1 if way.startswith("up") or way == "higher" else -1 if way.startswith("down") or way == "lower" else 0
        if up:
            step = (length if length is not None else 1.0 * much) * up
            return Quick([{"type": "move_object", "object_id": obj["id"], "position": (
                obj["position"][0], round(obj["position"][1] + step, 2), obj["position"][2],
            )} for obj in about], more=more)
        if way in _COMPASS:
            dx, dz = _COMPASS[way]
        elif ahead is None:
            return None
        elif way in ("left", "right"):
            dx, dz = (ahead[1], -ahead[0]) if way == "left" else (-ahead[1], ahead[0])
        else:
            back = way.startswith("back") or way in ("closer", "nearer")
            dx, dz = (-ahead[0], -ahead[1]) if back else ahead
        commands = []
        for obj in about:
            (x, _, z), (width, _, depth) = obj["position"], obj["size"]
            step = length if length is not None else max(2.0, max(width, depth) / 2) * much
            commands.append({"type": "move_object", "object_id": obj["id"],
                             "position": (round(x + dx * step, 2), 0, round(z + dz * step, 2))})
        return Quick(commands, more=more)

    if found := _MOVE_TO.fullmatch(text):
        about, more = seen.named(found["target"])
        # "To the lake" is by the lake. "To the left of the house" says where already.
        where = re.sub(r"^to (?=here|there)", "", found["where"], flags=re.I)
        where = re.sub(r"^(?:closer to|to(?! the (?:left|right)))\b", "near", where, flags=re.I)
        if len(about) != 1:
            return None
        known, at = _spot(where, text, seen)
        if not known:
            return None
        obj, others = about[0], [each for each in seen.objects if each["id"] != about[0]["id"]]
        world = Place(seen.project["preview"] | {"objects": others})
        spot = find_spot(world, obj["kind"], obj["size"], at or seen.near, exact=True,
                         yaw=float(obj.get("rotation_y") or 0), rng=random.Random(text))
        if spot is None:
            return None
        return Quick([{"type": "move_object", "object_id": obj["id"],
                       "position": (round(spot.x, 2), 0, round(spot.z, 2))}], more=more)
    return None


# --- The sky ---------------------------------------------------------------------------------------------------------

_WEATHERS = {
    "clear": "clear", "sunny": "clear", "a sunny day": "clear", "a clear day": "clear", "nice weather": "clear",
    "cloudy": "overcast", "overcast": "overcast", "clouds": "overcast", "gray": "overcast", "grey": "overcast",
    "foggy": "foggy", "misty": "foggy", "fog": "foggy", "mist": "foggy", "rain": "rain", "rainy": "rain",
    "raining": "rain", "rain again": "rain", "storm": "storm", "stormy": "storm", "a storm": "storm",
    "a thunderstorm": "storm", "thunderstorm": "storm", "thunder": "storm", "snow": "snow", "snowy": "snow",
    "snowing": "snow", "winter": "snow",
}
_HOURS = {
    "dawn": "dawn", "sunrise": "dawn", "early morning": "dawn", "daybreak": "dawn", "day": "day", "daytime": "day",
    "noon": "day", "midday": "day", "morning": "day", "afternoon": "day", "daylight": "day", "dusk": "dusk",
    "sunset": "dusk", "evening": "dusk", "twilight": "dusk", "golden hour": "dusk", "night": "night",
    "nighttime": "night", "night time": "night", "midnight": "night", "dark": "night",
}
_SKY = re.compile(
    r"(?:(?:make|let)\s+(?:it|the\s+(?:weather|sky|world|day))|set\s+(?:the\s+)?(?:weather|lighting|light|time|time\s+of\s+day"
    r"|sky)\s+to|change\s+(?:the\s+)?(?:weather|lighting|light|time|time\s+of\s+day|sky)\s+to|change\s+it\s+to|turn\s+on"
    r"|switch\s+(?:to|on)|start|turn\s+it\s+into|add|bring|(?:it|make\s+it)\s+(?:to|should))"
    r"\s+(?:be\s+)?(?:some\s+)?(?:the\s+)?(?P<what>[a-z ]+?)"
    r"(?:\s+on)?", re.I)
_SKY_OFF = re.compile(r"(?:stop|turn\s+off|switch\s+off|end|remove|clear|no\s+more|take\s+away|get\s+rid\s+of)\s+"
                      r"(?:the\s+)?(?P<what>rain|raining|snow|snowing|storm|thunder|fog|mist|clouds)|make\s+it\s+stop\s+"
                      r"(?P<what2>raining|snowing)", re.I)
_LIGHTER = re.compile(r"(?:make|let)\s+(?:it|the\s+(?:world|scene|day|light))\s+(?:be\s+)?"
                      r"(?:a\s+(?:little\s+)?bit\s+|much\s+)?(?P<way>brighter|lighter|darker)", re.I)
_FOG = re.compile(r"(?:(?:make\s+it|add)\s+)?(?P<way>more|less)\s+(?:foggy|misty|fog|mist)", re.I)
_NEON = re.compile(r"(?:turn|switch)\s+(?P<way>on|off)\s+(?:the\s+)?neon(?:\s+(?:lights?|signs?))?", re.I)
_BY_LIGHT = ("night", "dusk", "day")


def _sky(text: str, seen: _Seen) -> Quick | None:
    def lit(**values: Any) -> Quick:
        return Quick([{"type": "set_lighting", **values}])

    lighting = (seen.project.get("preview") or {}).get("lighting") or {}
    if found := _SKY_OFF.fullmatch(text):
        return lit(weather="clear")
    if found := _NEON.fullmatch(text):
        return lit(neon=found["way"].casefold() == "on")
    if found := _FOG.fullmatch(text):
        now = float(lighting.get("fog") or 0)
        return lit(fog=round(min(1.0, max(0.0, now + (0.25 if found["way"].casefold() == "more" else -0.25))), 2))
    if found := _LIGHTER.fullmatch(text):
        now = {"dawn": "dusk"}.get(str(lighting.get("time_of_day")), str(lighting.get("time_of_day") or "day"))
        place = _BY_LIGHT.index(now) if now in _BY_LIGHT else 2
        to = place - 1 if found["way"].casefold() == "darker" else place + 1
        if not 0 <= to < len(_BY_LIGHT):
            return Quick([], more="It's as dark as it gets." if to < 0 else "It's as bright as it gets.")
        return lit(time_of_day=_BY_LIGHT[to])
    if found := _SKY.fullmatch(text):
        what = re.sub(r"\s+", " ", found["what"].casefold())
        adds = text.casefold().startswith("add")
        if what in _WEATHERS:
            weather, sound = _WEATHERS[what], (seen.project.get("preview") or {}).get("sound") or {}
            found = lit(weather=weather)
            if weather in ("rain", "storm") and (sound.get("rain") or {}).get("volume") == 0:
                return Quick(found.commands, more="Say \"add the sound of rain\" to hear it too.")
            return found
        if what in _HOURS and not adds:
            return lit(time_of_day=_HOURS[what])
    return None


# --- All of them ---------------------------------------------------------------------------------------------------

def read(message: str, project: Object, selected: str | None = None, looking_at: Point | None = None,
         looking_from: Point | None = None) -> Quick | None:
    """What an everyday sentence asks for, when the rules know every word of it."""
    text = re.sub(r"\s+", " ", message).strip(" .!?")
    text = _POLITE_END.sub("", _PLEASE.sub("", text)).strip(" .!?,")
    if not text or "?" in text:
        return None
    seen = _Seen(project, selected, looking_at, looking_from)
    try:
        if found := _sky(text, seen) or _change(text, seen):
            return found
        if known := deterministic_edit(text, project, selected, sure=True):
            # No parts at all is something to say, too: nobody fights or does anything any more.
            return Quick([command.model_dump(mode="json", exclude_none=True)
                          | ({"parts": None} if command.type == "set_parts" and command.parts is None else {})
                          for command in known.commands])
        return _add(text, seen)
    except _Missing as missing:
        return Quick([], more=f"There is no {missing} in this world, so nothing changed.")
