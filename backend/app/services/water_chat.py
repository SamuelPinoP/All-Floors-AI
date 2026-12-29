"""Rivers, lakes and waterfalls in the chat: making one, and changing one that is there, read by rules (#531).

The studio digs the bed (`viewport/ground/waterbeds.ts`). What is decided here is where the water runs and
how wide and deep it is.
"""

from __future__ import annotations

import math
import re
from typing import Any

from app.engines.rivers import height_at
from app.services.houses import _FILLERS as FILLERS, _WHERE as WHERE
from app.units import UnitParseError, parse_length

Spot = tuple[float, float]
Edit = dict[str, Any]

_KINDS = {
    "river": r"rivers?", "stream": r"streams?|brooks?|creeks?|rivulets?", "canal": r"canals?|moats?|channels?",
    "lake": r"lakes?", "pond": r"ponds?|pools?", "waterfall": r"waterfalls?|falls",
}
_ANY = "|".join(_KINDS.values())
# How wide and deep each is when nobody says. A lake's width is from shore to shore.
_USUAL = {"river": (8.0, 1.2), "stream": (3.0, 0.5), "canal": (6.0, 1.8), "lake": (40.0, 3.0), "pond": (12.0, 1.2),
          "waterfall": (6.0, 1.5)}
_LENGTH = r"\d+(?:[.,]\d+)?\s*(?:cm|centimet(?:er|re)s?|mm|m|met(?:er|re)s?|ft|feet|foot|inch(?:es)?|in)\b"
_BIG, _SMALL = r"big|large|huge|wide|broad|giant|great", r"small|little|narrow|tiny|thin"
_DEEP, _SHALLOW = r"deep", r"shallow|flat"
_WORDS = (rf"{_BIG}|{_SMALL}|{_DEEP}|{_SHALLOW}|nice|decent|good|real|new|long|short|winding|calm|clear|natural"
          r"|beautiful")
_POLITE = (r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to"
           r"|let's|lets) )*")
_START = re.compile(
    rf"{_POLITE}(?:add|create|place|build|make|bring|put|generate|draw|dig|give me|i want|i need|i'd like) "
    rf"(?:me |us |in |here )?(?:another|a second|one more|a new|an|a|some) "
    rf"(?P<looks>(?:(?:{_WORDS}|{_LENGTH}|and|very|really|by|x|,|-) ?)*?)(?P<noun>{_ANY})\b(?P<rest>.*)", re.I)
_SIZED = re.compile(
    rf"\b(?:with |of |and |that is |which is |it is )*(?:an? )?(?:(?P<named>width|depth|length) of )?(?P<n>{_LENGTH})"
    r"(?:[ -]*(?P<way>wide|across|in width|deep|in depth|long|in length)\b)?", re.I)
_THE = rf"(?:the|this|that|my|our) (?:(?:last|new|drawn) )?(?P<noun>{_ANY}|water)"
_CHANGE = re.compile(rf"{_POLITE}(?:make|turn|change|set|dig) {_THE} (?:to |into )?(?P<what>.+)", re.I)
_REMOVE = re.compile(
    rf"{_POLITE}(?:remove|delete|take away|get rid of|fill in|fill up) {_THE}(?: again| please)?", re.I)
_MORE = {
    "wide": (r"wider|bigger|larger|broader", r"narrower|smaller|thinner|slimmer"),
    "deep": (r"deeper|less shallow|less flat", r"shallower|less deep|flatter"),
}
# "2 m deeper" and "deeper by 2 m".
_EITHER = "|".join(word for pair in _MORE.values() for word in pair)
_STEP = re.compile(rf"\b(?P<n>{_LENGTH}) (?P<more>{_EITHER})\b|\b(?P<other>{_EITHER}) by (?P<m>{_LENGTH})", re.I)
_NOT = r"like|except|unless|don't|not|lava|of (?:fire|lava|blood|people|stars)|swimming|table|bridge"
_COLORS = {"green": "#2f6b4a", "blue": "#1d5f8a", "turquoise": "#1f8f93", "brown": "#5b4a33", "black": "#10181c",
           "red": "#7a2a24", "purple": "#51406f"}
_LOOK = {"speed": 1.0, "foam": 0.5, "splash": 0.5, "color": "#1b5561", "opacity": 0.68, "roughness": 0.16}
LEAST, MOST = {"wide": 1.0, "deep": 0.1}, {"wide": 200.0, "deep": 30.0}


def _says(pattern: str, words: str) -> bool:
    return bool(re.search(rf"\b(?:{pattern})\b", words, re.I))


def _metres(words: str) -> float | None:
    try:
        return round(parse_length(words.replace(",", ".")), 3)
    except UnitParseError:
        return None


def _sizes(words: str) -> tuple[dict[str, float], str]:
    """The lengths in some words by what they measure, and the words without them. A bare one is the width."""
    found: dict[str, float] = {}

    def one(match: re.Match[str]) -> str:
        said = f"{match['named'] or ''} {match['way'] or ''}".casefold()
        way = "deep" if "dep" in said or "deep" in said else "long" if "long" in said or "length" in said else "wide"
        if size := _metres(match["n"]):
            found[way] = size
        return " "

    return found, _SIZED.sub(one, words)


def _plain(metres: float) -> str:
    return f"{metres:.1f}".rstrip("0").rstrip(".") + " m" if metres >= 1 else f"{round(metres * 100)} cm"


def _kind(noun: str) -> str:
    return next((name for name, pattern in _KINDS.items() if re.fullmatch(pattern, noun, re.I)), "")


class _Land:
    """A world as water sees it: how high the ground is, where water stands already, and what is in the way."""

    def __init__(self, preview: dict[str, Any]) -> None:
        terrain = preview["terrain"]
        self.heights, self.n, self.size = terrain["heights"], terrain["resolution"], float(terrain["size_m"])
        self.water = preview.get("water") or {}
        self.sea = terrain.get("water_level_m") if self.water.get("visible") and str(
            self.water.get("kind")).startswith("sea") else None
        self.houses = [(obj["position"][0], obj["position"][2], max(obj["size"][0], obj["size"][2]) / 2)
                       for obj in preview.get("objects") or [] if obj.get("kind") == "building"]

    def at(self, x: float, z: float) -> float:
        return height_at(self.heights, self.n, self.size, x, z)

    def wet(self, x: float, z: float) -> bool:
        height = self.at(x, z)
        return (self.sea is not None and height < self.sea) or any(
            height < body["level_m"] and math.hypot(x - body["center"][0], z - body["center"][1]) < body["radius_m"]
            for body in self.water.get("bodies") or [] if self.water.get("visible"))

    def inside(self, x: float, z: float, rim: float = 3.0) -> bool:
        return max(abs(x), abs(z)) <= self.size / 2 - rim

    def slope(self, x: float, z: float, step: float = 6.0) -> Spot:
        return ((self.at(x + step, z) - self.at(x - step, z)) / (2 * step),
                (self.at(x, z + step) - self.at(x, z - step)) / (2 * step))


def _run(land: _Land, start: Spot, way: Spot, width: float, down: bool, long: float) -> list[Spot]:
    """Where water goes from a spot, or where it comes from: along the slope, round houses, and in bends on a plain."""
    step, (x, z), (vx, vz), line = 3.0, start, way, []
    for i in range(int(long / step)):
        gx, gz = land.slope(x, z)
        if down:
            gx, gz = -gx, -gz
        # It keeps its way a little, so that it winds and doesn't jump, and swings where the ground is flat.
        swing = 0.05 * math.sin(i * step / 17 + start[0]) * (1 if down else -1)
        vx, vz = vx * 0.9 + gx * 1.6 - vz * swing, vz * 0.9 + gz * 1.6 + vx * swing
        for hx, hz, reach in land.houses:
            away, room = math.hypot(x - hx, z - hz) or 0.01, reach + width / 2 + 7
            if away < room + 8:
                push = 0.9 * (1 - max(0.0, away - room) / 8)
                vx, vz = vx + (x - hx) / away * push, vz + (z - hz) / away * push
        speed = math.hypot(vx, vz) or 1.0
        vx, vz = vx / speed, vz / speed
        before = land.at(x, z)
        x, z = x + vx * step, z + vz * step
        if not land.inside(x, z, 0.5):
            line.append((x - vx, z - vz) if land.inside(x - vx, z - vz, 0.1) else (x - vx * step, z - vz * step))
            break
        # A spring lies below the top of its hill.
        if not down and i > 3 and land.at(x, z) < before - 0.05:
            break
        line.append((x, z))
        if land.wet(x, z):
            line.append((x + vx * step * 2, z + vz * step * 2))
            break
    return line


def _course(land: _Land, start: Spot, width: float, long: float | None) -> list[Spot]:
    gx, gz = land.slope(*start)
    fall = math.hypot(gx, gz)
    way = (-gx / fall, -gz / fall) if fall > 0.01 else (0.8, 0.6)
    reach = long or min(360.0, land.size * 0.75)
    up = _run(land, start, (-way[0], -way[1]), width, False, reach * 0.4)
    down = _run(land, start, way, width, True, reach - len(up) * 3)
    line = [*reversed(up), start, *down]
    count = max(3, min(32, round(len(line) * 3 / max(14.0, width * 1.5))))
    return [line[round(i * (len(line) - 1) / (count - 1))] for i in range(count)]


def _turns(count: int) -> list[float]:
    return [i * math.tau / count for i in range(count)]


def _pool(land: _Land, near: Spot, radius: float) -> Spot:
    """The most level place near a spot that has room for a lake."""
    def cost(x: float, z: float) -> float:
        if not land.inside(x, z, radius * 0.7):
            return 1e9
        ring = [land.at(x + math.cos(a) * radius, z + math.sin(a) * radius) for a in _turns(8)]
        taken = sum(max(0.0, radius + reach + 4 - math.hypot(x - hx, z - hz)) for hx, hz, reach in land.houses)
        return max(ring) - min(ring) + taken * 3 + math.hypot(x - near[0], z - near[1]) * 0.05

    spots = [near, *((near[0] + math.cos(a) * radius * share, near[1] + math.sin(a) * radius * share)
                     for share in (0.5, 1, 1.7, 2.6) for a in _turns(12))]
    return min(spots, key=lambda spot: cost(*spot))


def _cliff(land: _Land, near: Spot) -> tuple[Spot, Spot] | None:
    """The edge and the foot of the steepest drop near a spot, or None where nothing is steep enough."""
    best, most = None, 0.0
    for i in range(-20, 21):
        for k in range(-20, 21):
            x, z = near[0] + i * 6.0, near[1] + k * 6.0
            if not land.inside(x, z, 16):
                continue
            gx, gz = land.slope(x, z, 3.0)
            steep = math.hypot(gx, gz)
            if steep < 0.45:
                continue
            top, foot = (x + gx / steep * 5, z + gz / steep * 5), (x - gx / steep * 6, z - gz / steep * 6)
            drop = land.at(*top) - land.at(*foot)
            worth = min(drop, 25) - math.hypot(i, k) * 0.12
            if drop >= 3 and worth > most and not any(math.hypot(x - hx, z - hz) < reach + 14
                                                      for hx, hz, reach in land.houses):
                best, most = (top, foot), worth
    return best


def _feature(kind: str, label: str, land: _Land, line: list[Spot], width: float, depth: float) -> Edit:
    points = [(round(x, 2), round(land.at(x, z), 2), round(z, 2)) for x, z in line]
    return {"type": "upsert_water", "feature": {
        **_LOOK, "label": label, "kind": kind, "points": points, "width": round(width, 2), "depth": round(depth, 2)}}


def make(message: str, preview: dict[str, Any], looking_at: Spot | None) -> tuple[Edit | None, str] | None:
    """The water a sentence asks for and what to answer, or None when it asks for something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    match = _START.fullmatch(text)
    if not match or _says(_NOT, text) or not preview.get("terrain"):
        return None
    kind, about = _kind(match["noun"]), f"{match['looks'] or ''} | {match['rest'].strip()}"
    sizes, rest = _sizes(about)
    looks, rest = rest.split("|", 1)
    where = WHERE.search(rest)
    if where:
        rest = rest[:where.start()]
    left = re.sub(rf"\b(?:{_WORDS})\b", " ", FILLERS.sub(" ", rest), flags=re.I)
    left = re.sub(r"\b(?:a|an|the|it|of|is|to|so|for|me|very|really|some|has|have|and|water|flowing|running|with)\b"
                  r"|[,.]", " ", left, flags=re.I)
    if re.search(r"[a-z]{3,}", left, re.I):
        return None
    words, (wide, deep) = f"{looks} {rest}", _USUAL[kind]
    wide *= 1.9 if _says(_BIG, words) else 0.5 if _says(_SMALL, words) else 1
    deep *= 2.2 if _says(_DEEP, words) else 0.45 if _says(_SHALLOW, words) else 1.4 if _says(_BIG, words) else 1
    wide = min(MOST["wide"], max(2.0, sizes.get("wide", wide)))
    deep = min(MOST["deep"], max(LEAST["deep"], sizes.get("deep", deep)))
    land = _Land(preview)
    x, z = looking_at or (0.0, 0.0)
    edge = land.size / 2 - 12
    near = (min(edge, max(-edge, x)), min(edge, max(-edge, z)))
    note = f" I can't find \"{where.group(0).strip()[:60]}\" yet, so it is near where you looked." if where else ""
    label = {"canal": "Canal", "pond": "Pond"}.get(kind, kind.capitalize())
    measures = f"{_plain(wide)} wide and {_plain(deep)} deep"
    if kind == "waterfall":
        cliff = _cliff(land, near)
        if cliff is None:
            return None, ("There is no cliff near here for a waterfall. Look at a steep hillside and ask again, "
                          "or draw one with Water.")
        drop = land.at(*cliff[0]) - land.at(*cliff[1])
        return (_feature("waterfall", label, land, list(cliff), min(wide, 40), deep),
                f"Added a waterfall: {_plain(min(wide, 40))} wide, falling {_plain(drop)} into a pool.{note}")
    if kind in ("lake", "pond"):
        wide = min(wide, land.size * 0.5)
        cx, cz = _pool(land, near, wide / 2)
        long = sizes.get("long", wide * 1.2) / 2
        return (_feature("surface", label, land, [(cx, cz), (cx + long, cz + long * 0.2)], wide, deep),
                f"Added a {kind}, {_plain(wide)} across and {_plain(deep)} deep.{note} "
                f"Say \"make the {kind} deeper\" or pick it under Water to change it.")
    line = _course(land, near, wide, sizes.get("long"))
    if len(line) < 3 or sum(math.dist(a, b) for a, b in zip(line, line[1:], strict=False)) < 12:
        return None, f"There is no room for a {kind} here. Look at another place and ask again."
    return (_feature("river", label, land, line, wide, deep),
            f"Added a {kind}, {measures}, running downhill in a bed of its own.{note} "
            f"Say \"make the {kind} wider\" or pick it under Water to change it.")


def _own(river: dict[str, Any]) -> dict[str, Any]:
    """One of the world's own rivers as something that can be edited, as the studio's Water panel makes it."""
    points, count = river["points"], len(river["points"])
    if count > 32:
        points = [points[round(i * (count - 1) / 31)] for i in range(32)]
    return {**_LOOK, "id": river["id"], "label": river.get("label") or "River", "kind": "river", "points": points,
            "width": max(0.5, river["width_m"]), "depth": 1.0}


def _meant(noun: str, preview: dict[str, Any]) -> dict[str, Any] | None:
    """The water a word is about: the newest drawn one of its kind, or else the widest of the world's own rivers."""
    kind = _kind(noun)
    wanted = {"lake": ("surface",), "pond": ("surface",), "waterfall": ("waterfall",)}.get(kind, ("river",))
    drawn = [item for item in preview.get("water_features") or [] if not kind or item["kind"] in wanted]
    if drawn:
        return drawn[-1]
    if kind in ("lake", "pond", "waterfall"):
        return None
    hidden = set(preview.get("hidden_water_ids") or [])
    rivers = [river for river in preview.get("rivers") or [] if river["id"] not in hidden]
    return _own(max(rivers, key=lambda river: river["width_m"])) if rivers else None


def change(message: str, preview: dict[str, Any]) -> tuple[Edit, str] | None:
    """The edit a sentence about water that is there asks for and what to answer, or None."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?]+", " ", message)).strip(" .")
    if gone := _REMOVE.fullmatch(text):
        water = _meant(gone["noun"], preview)
        if water is None:
            return None
        return ({"type": "remove_water", "feature_id": water["id"]},
                "It's gone, and the ground is as it was." if water["id"] not in {
                    river["id"] for river in preview.get("rivers") or []} else "The river is gone. Its bed stays.")
    match = _CHANGE.fullmatch(text)
    if not match or _says(_NOT, text) or not (water := _meant(match["noun"], preview)):
        return None
    what, by = match["what"], {}
    if step := _STEP.search(what):
        size, word = _metres(step["n"] or step["m"]), (step["more"] or step["other"]).casefold()
        way = "deep" if re.fullmatch("|".join(_MORE["deep"]), word) else "wide"
        by[way] = (size or 0) * (1 if re.fullmatch(_MORE[way][0], word) else -1)
        what = what.replace(step.group(0), " ")
    sizes, what = _sizes(what)
    feature, says = dict(water), []
    for way, key in (("wide", "width"), ("deep", "depth")):
        more, less = _MORE[way]
        found = re.search(rf"\b(?:{more}|{less})\b|\btwice as {way}\b", what, re.I)
        if way in by:
            feature[key] += by[way]
        elif way in sizes:
            feature[key] = sizes[way]
        elif found:
            twice = _says("twice|much|a lot", what)
            up = "twice" in found.group(0).casefold() or re.fullmatch(more, found.group(0), re.I) is not None
            feature[key] *= (2 if twice else 1.5) if up else 1 / (2 if twice else 1.5)
        else:
            continue
        if found:
            what = what.replace(found.group(0), " ")
        feature[key] = round(min(MOST[way], max(LEAST[way], feature[key])), 2)
        says.append(f"{_plain(feature[key])} {way}")
        if key == "width" and feature["kind"] == "surface":
            # A lake grows to all sides.
            (ax, ay, az), (bx, height, bz) = feature["points"][:2]
            share = feature["width"] / max(0.1, water["width"])
            shore = (round(ax + (bx - ax) * share, 2), height, round(az + (bz - az) * share, 2))
            feature["points"] = [(ax, ay, az), shore]
    for name, color in _COLORS.items():
        if _says(name, what):
            feature["color"], what = color, re.sub(rf"\b{name}\b", " ", what, flags=re.I)
            says.append(name)
    if _says("clearer|clear|transparent", what):
        feature["opacity"] = round(max(0.2, feature["opacity"] - 0.25), 2)
        says.append("clearer")
    elif _says("murkier|murky|muddy|dirty", what):
        feature["opacity"] = round(min(1.0, feature["opacity"] + 0.25), 2)
        says.append("murkier")
    if _says("faster|calmer|slower|calm|wild|wilder", what):
        up = _says("faster|wild|wilder", what)
        feature["speed"] = round(min(5.0, feature["speed"] * 1.8) if up else feature["speed"] / 1.8, 2)
        says.append("faster" if up else "calmer")
    left = re.sub(r"\b(?:and|but|a|an|the|of|to|in|with|by|it|very|also|now|please|be|much|lot|bit|little|even|twice|"
                  r"as|clearer|clear|transparent|murkier|murky|muddy|dirty|faster|calmer|slower|calm|wild|wilder)\b|[,.]",
                  " ", what, flags=re.I)
    if re.search(r"[a-z]{2,}", left, re.I) or not says:
        return None
    said = " and ".join([", ".join(says[:-1]), says[-1]] if len(says) > 1 else says)
    noun = {"surface": "lake", "waterfall": "waterfall"}.get(feature["kind"], "river")
    return {"type": "upsert_water", "feature": feature}, f"The {noun} is {said} now."


__all__ = ["change", "make"]
