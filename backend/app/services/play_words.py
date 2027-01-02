"""Chat sentences about what things do in Play, understood without a model (#199)."""

from __future__ import annotations

import math
import re
from typing import Any

from app.services.parts import called
from app.services.pieces import PIECES

_COUNTS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
           "nine": 9, "ten": 10, "twelve": 12}
_NAMES = {
    "door": "door", "gate": "door", "lift": "lift", "elevator": "lift", "moving platform": "moving_platform",
    "coin": "coin", "button": "button", "switch": "button", "finish flag": "flag", "flag": "flag",
    "finish line": "flag", "finish": "flag", "sign": "sign", "signpost": "sign", "night lamp": "lamp",
    "block": "block", "stone block": "block", "ball": "ball", "barrel": "barrel",
    "enemy": "stone_golem", "stone golem": "stone_golem", "golem": "stone_golem", "monster": "stone_golem",
    "foe": "stone_golem", "enemies": "stone_golem", "wraith": "wraith", "ghost": "wraith", "specter": "wraith",
    "phantom": "wraith",
    "anvil": "anvil", "war hammer": "hammer", "hammer": "hammer", "warhammer": "hammer", "axe": "axe",
    "battle axe": "axe", "sword": "sword", "spear": "spear", "anchor": "anchor", "bell": "bell",
    "cannonball": "cannonball", "iron ball": "cannonball",
}
_HEAVY = {"crate": "crate", "crates": "crate", "box": "crate", "boxes": "crate", "barrel": "barrel",
          "barrels": "barrel", "ball": "ball", "balls": "ball"}
_NEAR = (r"(?:\s+when\s+(?:i|the\s+player|someone|anyone|you)(?:'m|\s+(?:am|is|are|comes?|gets?))\s+"
         r"(?:near|close|closer|nearby)(?:\s+to\s+it)?)?")
_SAID = r"""["'“‘]?(?P<text>[^"“”]+?)["'”’]?"""
_EVERY_NAME = "|".join(sorted(_NAMES, key=len, reverse=True))
_ADD = re.compile(
    rf"(?:please\s+)?(?:add|place|put)\s+(?:(?P<count>[a-z]+|\d+)\s+)??(?P<name>{_EVERY_NAME})"
    rf"(?:e?s)?(?:\s+(?:that\s+says|saying)\s+{_SAID})?", re.I)
_FALLS = (r"(?:(?:(?:that|which)\s+)?(?:i|you|we|players?|the\s+player)\s+can\s+|to\s+)"
          r"(?:push|kick|move|roll|knock\s+(?:over|down))(?:\s+(?:around|about|over))?"
          r"|(?:that|which)\s+(?:can\s+)?(?:falls?|rolls?|tips?)(?:\s+(?:over|down))?")
_PUSH = re.compile(
    rf"(?:please\s+)?(?:add|place|put)\s+(?:(?P<count>[a-z]+|\d+)\s+)?(?:loose\s+(?P<loose>{'|'.join(_HEAVY)})"
    rf"|(?P<name>{'|'.join(_HEAVY)})\s+(?:{_FALLS}))", re.I)
_STACK = re.compile(
    r"(?:please\s+)?(?:add|place|put|build|make|stack)\s+(?:up\s+)?(?:me\s+)?(?:(?:an?|the)\s+)?"
    r"(?:(?P<how>stack|pile|wall|tower|pyramid)\s+(?:of|with|from)\s+)?(?:(?P<count>[a-z]+|\d+)\s+)?"
    r"(?P<name>crates|boxes|barrels)", re.I)
_MAKE = r"(?:please\s+)?(?:make|let|have)\s+(?P<target>.+?)\s+"
# What people say, and the behaviour they mean. The first that fits the whole sentence counts.
_DOES: list[tuple[re.Pattern[str], str]] = [(re.compile(pattern, re.I), name) for pattern, name in (
    (rf"{_MAKE}say(?:s)?\s+{_SAID}", "speaks"),
    (rf"{_MAKE}(?:a\s+)?(?:button|switch)(?:\s+(?:that|to|which|for)\s+(?:opens?|closes?|works?|switches|moves?)?\s*"
     r"(?P<other>.+))?", "button"),
    (rf"{_MAKE}(?:(?:open|swing\s+open)(?:\s+like\s+a\s+door)?{_NEAR}|a\s+door)", "door"),
    (rf"{_MAKE}(?:go\s+up(?:\s+(?:when\s+.+|like\s+a\s+lift))?|rise|(?:work\s+like\s+)?(?:a\s+lift|an\s+elevator))",
     "lift"),
    (rf"{_MAKE}(?:move|slide|go)\s+(?:back\s+and\s+forth|from\s+side\s+to\s+side|to\s+and\s+fro)", "moving"),
    (rf"{_MAKE}(?:spin|rotate|spin\s+around|turn\s+around|turn\s+round)", "spins"),
    (rf"{_MAKE}(?:something\s+to\s+pick\s+up|a\s+pick-?\s?up|collectible|collectable)", "pick_up"),
    (r"(?:please\s+)?let\s+(?:me|the\s+player|players)\s+(?:pick\s+up|collect)\s+(?P<target>.+)", "pick_up"),
    (rf"{_MAKE}(?:light\s+up|switch\s+on|turn\s+on|shine){_NEAR}", "lamp"),
    (rf"{_MAKE}(?:sound\s+like\s+(?:(?:an?|the|some)\s+)?(?P<text>[a-z ]+)|(?P<sound>crackle|hum|rustle))", "sounds"),
    (rf"{_MAKE}(?:the\s+)?(?:finish|goal|end)(?:\s+of\s+the\s+game)?", "finish"),
    (rf"{_MAKE}(?:dangerous|deadly)(?:\s+to\s+touch)?", "danger"),
    (rf"{_MAKE}(?:fall(?:\s+(?:over|down))?|loose|heavy|pushable|movable|roll(?:\s+(?:around|away))?"
     r"|(?:something\s+)?(?:(?:that\s+)?(?:i|you|the\s+player|players)\s+can|to)\s+(?:push|kick|knock\s+over)"
     r"(?:\s+around)?)", "loose"),
    (r"(?:please\s+)?let\s+(?:me|the\s+player|players)\s+(?:push|kick|move|knock\s+over)\s+(?P<target>.+?)"
     r"(?:\s+(?:around|over))?", "loose"),
    (rf"{_MAKE}(?:stand\s+still|do\s+nothing|stop\s+moving)", "none"),
    (r"(?:please\s+)?stop\s+(?P<target>.+?)\s+(?:from\s+)?(?:moving|spinning|talking|opening)", "none"),
)]


def _count(said: str | None, usual: int, most: int) -> int | None:
    word = (said or "").casefold()
    count = usual if not word else int(word) if word.isdigit() else _COUNTS.get(word)
    return count if count is not None and 1 <= count <= most else None


def loose_wanted(text: str) -> tuple[str, int] | None:
    """Crates, barrels or balls to push around: which piece, and how many."""
    found = _PUSH.fullmatch(text)
    count = _count(found["count"], 1, 30) if found else None
    return (_HEAVY[(found["loose"] or found["name"]).casefold()], count) if found and count else None


def stack_wanted(text: str) -> tuple[str, list[tuple[float, int]]] | None:
    """A stack to knock over: which piece, and for each one how far to the side and how many are under it."""
    found = _STACK.fullmatch(text)
    if not found or not (found["how"] or text.strip().casefold().startswith(("stack", "please stack"))):
        return None
    count = _count(found["count"], 10, 50)
    if count is None:
        return None
    row = max(1, round(math.sqrt(count / 1.4)))
    if (found["how"] or "").casefold() == "tower":
        row = max(1, round(math.sqrt(count / 4)))
    rows = [row] * math.ceil(count / row)
    if (found["how"] or "").casefold() == "pyramid":
        base = math.ceil((math.sqrt(8 * count + 1) - 1) / 2)
        rows = list(range(base, 0, -1))
    places = [(index - (across - 1) / 2, level) for level, across in enumerate(rows) for index in range(across)]
    return _HEAVY[found["name"].casefold()], places[:count]


def pieces_wanted(text: str) -> tuple[str, int, str | None] | None:
    """The piece a sentence asks for, how many, and what it says."""
    found = _ADD.fullmatch(text)
    if not found:
        return None
    said = (found["count"] or "a").casefold()
    count = int(said) if said.isdigit() else _COUNTS.get(said)
    if count is None or not 1 <= count <= 30:
        return None
    name = _NAMES[found["name"].casefold()]
    return (name, count, found["text"]) if not found["text"] or name in ("sign", "button") else None


_SIDE = (r"(?:(?:at|by|on)\s+(?:my|our|the\s+player's)\s+side|(?:beside|alongside|with|for|next\s+to)\s+"
         r"(?:me|us|the\s+player))")
# Who fights at the player's side: whether they come along, stay at a post, or stop doing that.
_ALLIES: list[tuple[re.Pattern[str], str | None]] = [(re.compile(pattern, re.I), stays) for pattern, stays in (
    (r"(?:please\s+)?(?:make\s+)?(?P<target>.+?)\s+(?:(?:should|must)\s+)?(?:(?:is\s+)?no\s+longer|(?:is\s+)?not)\s+"
     r"(?:be\s+)?(?:my|our|an)\s+ally(?:\s+any\s?more)?", None),
    (r"(?:please\s+)?stop\s+(?P<target>.+?)\s+(?:from\s+)?(?:fighting|following\s+me|guarding)(?:\s+.+)?", None),
    (rf"{_MAKE}stop\s+(?:fighting|following\s+me|guarding)(?:\s+.+)?", None),
    (rf"{_MAKE}(?:my\s+|our\s+|an\s+)?(?:ally|allies|bodyguards?)", "follow"),
    (rf"{_MAKE}(?:come\s+(?:along\s+)?with\s+me|follow\s+me|fight\s+{_SIDE}|help\s+me\s+(?:to\s+)?fight"
     r"|protect\s+me)(?:\s+(?:and|to)\s+.+)?", "follow"),
    (rf"(?P<target>.+?)\s+(?:(?:is|are)\s+(?:now\s+)?(?:my|our)\s+(?:ally|allies)|(?:should|must|will|can)\s+"
     rf"(?:be\s+my\s+ally|follow\s+me|fight\s+{_SIDE}|help\s+me\s+(?:to\s+)?fight))", "follow"),
    (rf"{_MAKE}(?:guard|defend|keep\s+watch\s+(?:over|at))(?:\s+.+)?", "guard"),
    (r"(?P<target>.+?)\s+(?:should|must|will|can)\s+(?:guard|defend)(?:\s+.+)?", "guard"),
)]


def ally_wanted(text: str) -> tuple[str, str | None] | None:
    """Whom a sentence sets at the player's side, and whether they follow or guard. None there ends it."""
    for pattern, stays in _ALLIES:
        if found := pattern.fullmatch(text):
            return found["target"], stays
    return None


def does_wanted(text: str) -> tuple[str, str, str | None, str | None] | None:
    """The behaviour a sentence asks for: whose, which, the words to say and what else it works on."""
    for pattern, name in _DOES:
        found = pattern.fullmatch(text)
        if found:
            more = found.groupdict()
            said = more.get("text") or more.get("sound")
            return None if name == "sounds" and not called(said) else (found["target"], name, said, more.get("other"))
    return None


def named(target: str, objects: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every object that "the coins" or "all crates" is about."""
    words = re.sub(r"^(?:all\s+(?:of\s+)?)?(?:the\s+)?", "", target.strip().casefold())
    if not words.endswith("s"):
        return []
    singles = {words.removesuffix("s"), words.removesuffix("es")}
    return [obj for obj in objects if re.sub(r"\s*\d+$", "", str(obj.get("label", ""))).casefold() in singles]


def piece(name: str) -> dict[str, Any]:
    return PIECES[f"piece_{name}"]
