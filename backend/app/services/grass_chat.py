"""What a sentence says about the grass, read by rules: "make the grass red", "dry yellow grass by the river" (#554)."""

from __future__ import annotations

import math
import re
from typing import Any

from app.services import whereabouts
from app.services.grass import OWN, READY, GrassLook, change_to

Spot = tuple[float, float]
Edit = dict[str, Any]

COLORS = {
    "green": "#5f9a3a", "lime": "#8fc43a", "olive": "#74783a", "red": "#b0302a", "crimson": "#9c2036",
    "blue": "#3a6fb5", "turquoise": "#3a9a94", "teal": "#2f7f7c", "yellow": "#c2a23c", "golden": "#c79a35",
    "gold": "#c79a35", "orange": "#c46a24", "purple": "#7a4a9c", "violet": "#7a4a9c", "pink": "#d07aa0",
    "white": "#dcdcd4", "silver": "#b4b8b8", "grey": "#8a8a84", "gray": "#8a8a84", "brown": "#7d5a35",
    "black": "#2c2c2e",
}
_COLOR = rf"(?:#[0-9a-f]{{6}}|{'|'.join(COLORS)})\b"
_TINT = re.compile(rf"\b(?P<how>(?:very |really )?(?:dark|deep|light|pale|bright)(?:er)? )?(?P<color>{_COLOR})"
                   r"|(?P<hex>#[0-9a-f]{6})\b", re.I)
_GRASS = r"(?:grass(?:es)?|lawns?|meadows?|turf)"
_POLITE = (r"(?:(?:hey|ok|okay|now|then|also|and|please|can you|could you|would you|will you|i want you to"
           r"|let's|lets) )*")
_VERB = (r"(?:(?:make|turn|change|set|paint|color|colour|dye|give me|give|i want|i need|i'd like|i would like|add"
         r"|create|put|grow|let|have|cut|mow|trim|remove|delete|clear|take|get rid of|bring|restore|reset) )?")
_ASKS = re.compile(r"(?:is|are|was|were|does|do|did|why|what|how|where|when|who|which)\b", re.I)
_TOO = ((r"too (?:tall|high|long|big)", "shorter"), (r"(?:too|so) (?:short|low|small)", "taller"),
        (r"too (?:thick|dense)", "thinner"), (r"too (?:thin|sparse|patchy)", "thicker"),
        (r"too (?:dry|yellow|brown)", "fresher"), (r"too (?:many )(?=(?:\w+ )?flowers)", "fewer "))
_START = re.compile(rf"{_POLITE}(?P<verb>{_VERB})(?P<rest>.*)", re.I)
_WHERE = re.compile(
    r"\b(?P<where>(?:by|beside|near|next to|close to|around|along|at|in front of|behind|on|between|across from) .+)$",
    re.I)
_FLOWERS = re.compile(
    rf"\b(?:with |and |full of |but )?(?P<many>no|without|lots of|many more|many|more|a few|few|fewer|less|some"
    rf"|plenty of|loads of|a lot of)?(?: any)? ?(?P<color>{_COLOR})? ?flowers?\b", re.I)
_GONE = re.compile(r"\b(?:remove|delete|clear|get rid of|no|without|take)\b", re.I)
_BACK = re.compile(r"\b(?:back|normal|natural|ordinary|original|as it was|(?:like |how )it was(?: before)?|like before"
                   r"|the way it was(?: before)?|reset|restore)\b", re.I)
# What a word does to one of the grass's measures: set it, or multiply it, or add to it.
_SETS: tuple[tuple[str, str, float], ...] = (
    (r"knee[- ]high", "height", 2.0), (r"waist[- ]high", "height", 3.0), (r"tall|high|long", "height", 1.8),
    (r"short|low", "height", 0.5), (r"cut|mow|mown|mowed|trim|trimmed", "height", 0.3),
    (r"thick|dense|lush|full", "thickness", 1.7), (r"thin|sparse|patchy|scattered", "thickness", 0.4),
    (r"dry|dried(?: out)?|parched|straw(?:y)?", "dryness", 0.8),
    (r"fresh|healthy|juicy|wet|alive|spring", "dryness", -0.7),
)
_SCALES: tuple[tuple[str, str, float], ...] = (
    (r"taller|higher|longer", "height", 1.5), (r"shorter|lower", "height", 0.6),
    (r"thicker|denser|lusher|fuller", "thickness", 1.4), (r"thinner|sparser", "thickness", 0.6),
)
_ADDS: tuple[tuple[str, str, float], ...] = (
    (r"drier|dryer", "dryness", 0.4), (r"fresher|greener|healthier|juicier|less dry", "dryness", -0.5))
_READY: tuple[tuple[str, str], ...] = (
    (r"autumn(?:al)?|fall colou?rs?", "autumn"), (r"dead|dying|withered|rotten", "dead"))
_LIMITS = {"height": (0.2, 3.0), "thickness": (0.0, 2.0), "dryness": (-1.0, 1.0), "flowers": (0.0, 3.0)}
_FILL = re.compile(
    r"\b(?:the|this|that|all|of|a|an|some|my|it|is|be|to|in|into|look|looks|more|much|very|really|so|and|but|with|less"
    r"|colou?r(?:ed)?|bit|little|lot|everywhere|here|whole|world|away|out|again|for|me|please|only|just|nice|beautiful"
    r"|there|blades?|field|green|on|map|land)\b|[,.'\"]", re.I)
_RIVER = re.compile(r"\b(?:rivers?|streams?|creeks?|brooks?|canals?)\b", re.I)
_LAKE = re.compile(r"\b(?:lakes?|ponds?)\b", re.I)
# Metres of grass on each side of what the words name.
_BESIDE = 9.0


def _shade(how: str, color: str) -> str:
    """A colour that is darker, paler or brighter, in the words that somebody used."""
    parts = [int(color[i:i + 2], 16) for i in (1, 3, 5)]
    if re.search("dark|deep", how, re.I):
        parts = [part * 0.6 for part in parts]
    elif re.search("light|pale", how, re.I):
        parts = [part + (255 - part) * 0.38 for part in parts]
    elif re.search("bright", how, re.I):
        middle = sum(parts) / 3
        parts = [(middle + (part - middle) * 1.25) * 1.15 for part in parts]
    return "#" + "".join(f"{min(255, max(0, round(part))):02x}" for part in parts)


def _colour(match: re.Match[str]) -> str:
    named = (match["color"] or match["hex"]).casefold()
    return _shade(match["how"] or "", COLORS.get(named, named))


def _line(preview: dict[str, Any], where: str, near: Spot) -> tuple[list[Spot], float] | None:
    """The banks of a river or the shore of a lake, as a line to paint along and how wide."""
    if _RIVER.search(where):
        rivers = [river for river in preview.get("rivers") or [] if len(river["points"]) > 1]
        rivers += [{"points": item["points"], "width_m": item["width"]} for item in preview.get("water_features") or []
                   if item.get("kind") == "river"]
        if not rivers:
            return None
        if not re.search(r"\b(?:rivers|streams|creeks|brooks|canals)\b", where, re.I):
            rivers = [min(rivers, key=lambda river: min(math.dist(near, (p[0], p[2])) for p in river["points"]))]
        spots = [(p[0], p[2]) for river in rivers for p in river["points"]]
        wide = max(float(river.get("width_m") or 6) for river in rivers)
        step = max(1, math.ceil(len(spots) / 380))
        return spots[::step], wide / 2 + _BESIDE
    if _LAKE.search(where):
        lakes = [body for body in (preview.get("water") or {}).get("bodies") or [] if body.get("kind") == "lake"]
        if not lakes:
            return None
        lake = min(lakes, key=lambda body: math.dist(near, body["center"][:2]) - body["radius_m"])
        (x, z), radius = lake["center"][:2], lake["radius_m"]
        count = max(12, min(240, round(radius * math.tau / 4)))
        return [(x + math.cos(i / count * math.tau) * radius, z + math.sin(i / count * math.tau) * radius)
                for i in range(count + 1)], _BESIDE + 3
    return None


def _measures(words: str, now: dict[str, Any], verb: str) -> tuple[dict[str, Any], str]:
    """What the words change about the grass, and the words that are left."""
    given: dict[str, Any] = {}
    for pattern, ready in _READY:
        if re.search(rf"\b(?:{pattern})\b", words, re.I):
            given["ready"] = ready
            words = re.sub(rf"\b(?:{pattern})\b", " ", words, flags=re.I)
    if flowers := _FLOWERS.search(words):
        many = (flowers["many"] or "").casefold()
        usual = now["flowers"] if many in ("more", "many more", "fewer", "less") else 1.0
        given["flowers"] = (0.0 if many in ("no", "without") or _GONE.match(verb) else
                            max(1.6, usual * 1.7) if many in ("more", "many more") else
                            usual * 0.5 if many in ("fewer", "less") else 0.5 if many in ("few", "a few") else
                            2.4 if many in ("lots of", "many", "plenty of", "loads of", "a lot of") else 1.6)
        if color := flowers["color"]:
            given["flower_color"] = COLORS.get(color.casefold(), color.casefold())
        words = words[:flowers.start()] + " " + words[flowers.end():]
    for table, change in ((_SCALES, lambda was, by: was * by), (_ADDS, lambda was, by: was + by),
                          (_SETS, lambda was, by: by)):
        for pattern, name, by in table:
            if name not in given and re.search(rf"\b(?:{pattern})\b", words, re.I):
                low, high = _LIMITS[name]
                given[name] = round(min(high, max(low, change(now[name], by))), 3)
                words = re.sub(rf"\b(?:{pattern})\b", " ", words, flags=re.I)
    if tint := _TINT.search(words):
        given["color"] = _colour(tint)
        words = words[:tint.start()] + " " + words[tint.end():]
    return given, words


def _said(given: dict[str, Any], tint: str) -> str:
    parts: list[str] = []
    if "ready" in given:
        parts.append({"autumn": "in autumn colors", "dead": "dead"}[given["ready"]])
    if tint:
        parts.append(tint)
    for name, more, less in (("height", "taller", "shorter"), ("thickness", "thicker", "thinner"),
                             ("dryness", "drier", "fresher")):
        if name in given:
            parts.append(more if given[name] > (0 if name == "dryness" else 1) else less)
    says = "has" if not parts else f"is {parts[0]}" if len(parts) < 2 else f"is {', '.join(parts[:-1])} and {parts[-1]}"
    if "flowers" not in given or "ready" in given:
        return says
    many = "no" if not given["flowers"] else "more" if given["flowers"] > 1 else "fewer"
    return f"{says} {many} flowers" if not parts else f"{says}, with {many} flowers"



def change(
    message: str, project: dict[str, Any], looking_at: Spot | None, selected_id: str | None = None,
) -> tuple[Edit | None, str] | None:
    """The edit a sentence about the grass asks for and what to answer, or None when it's about something else."""
    text = re.sub(r"\s+", " ", re.sub(r"[!?;]+", " ", message)).strip(" .")
    if len(text) > 160 or _ASKS.match(text) or not re.search(rf"\b{_GRASS}\b", text, re.I):
        return None
    for pattern, word in _TOO:
        text = re.sub(rf"\b{pattern}", word, text, flags=re.I)
    start = _START.fullmatch(text)
    if start is None:
        return None
    verb, rest = start["verb"].strip(), start["rest"]
    preview, near = project["preview"], looking_at or (0.0, 0.0)
    now = (preview.get("grass") or {}).get("look") or OWN
    where = ""
    if (found := _WHERE.search(rest)) and not re.search(rf"\b{_GRASS}\b", found["where"], re.I):
        where, rest = found["where"], rest[:found.start()]
    if not re.search(rf"\b{_GRASS}\b", rest, re.I):
        return None
    meadow = bool(re.search(r"\b(?:a|an|some) (?:\w+ )*meadows?\b", rest, re.I))
    rest = re.sub(rf"\b{_GRASS}\b", " ", rest, flags=re.I)
    back = _BACK.search(f"{verb} {rest}")
    given, left = _measures(rest if verb.casefold() not in ("cut", "mow", "trim") else f"{verb} {rest}", now, verb)
    tint = _TINT.search(rest)
    word = "" if "color" not in given else tint[0].strip().casefold() if tint and tint["color"] and not tint[
        "color"].startswith("#") else "in that color"
    if back:
        left = _BACK.sub(" ", left)
    gone = not given and not back and re.match(r"(?:remove|delete|clear|get rid of|take|cut)\b", verb, re.I)
    if re.search(r"[a-z]{3,}", _FILL.sub(" ", left), re.I) or not (given or back or gone or meadow):
        return None
    edit: Edit = {"type": "set_grass"}
    if back and not given:
        edit["look"], says = None, "looks the way the land has it again"
    else:
        if gone:
            given = {"thickness": 0.0, "flowers": 0.0}
        elif meadow:
            given = {"height": 1.6, "thickness": 1.3, "flowers": 2.4} | given
        # Straw is no longer green, whatever colour the land gives its grass.
        given.setdefault("color", now["color"])
        says = "is gone" if gone else f"{_said({k: v for k, v in given.items() if k != 'color'}, word)} now"
        ready = given.pop("ready", None)
        edit["look"] = change_to(GrassLook.model_validate(
            now | (READY[ready] if ready else {}) | {k: v for k, v in given.items() if not (ready and k == "color")}
        ).model_dump())
    if not where:
        return edit, f"The grass {says}."
    if along := _line(preview, where, near):
        points, radius = along
    elif spot := whereabouts.find(where, project, near, selected_id):
        points, radius = [spot], 16.0
    else:
        return None, (f"I found nothing here for \"{where}\", so the grass stays as it is. You can paint it: click the"
                      " grass, then Brush.")
    edge = float(preview["terrain"]["size_m"]) / 2 + radius
    points = [(x, z) for x, z in points if max(abs(x), abs(z)) <= edge]
    if not points:
        return None, f"\"{where}\" is outside of this world, so the grass stays as it is."
    return edit | {"points": points, "radius": round(radius, 1)}, f"The grass {where} {says}."
