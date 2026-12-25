"""Floors in the chat: "Bring floor 1 into the master", "Take Red Canyon out", "Bring all the floors in".

These sentences are read without the local AI, on the master and on a floor alike. They come to the
same edits as the buttons in the Maps panel.
"""

from __future__ import annotations

import re
from typing import Any

from app.services.scene_edits import SceneEditError

_NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
            "ten": 10}
_PLEASE = r"(?:(?:please|now|ok|okay|can\s+you|could\s+you|i\s+want\s+(?:you\s+)?to|let'?s)[\s,]+)*"
_MASTER = (r"(?:the\s+|my\s+|its\s+)?(?:(?:main|big|bigger|whole)\s+)?"
           r"(?:master(?:\s+(?:terrain|world|map))?|(?:main|big|bigger|whole)\s+(?:terrain|world|map)|{name})")
_AGAIN = r"(?:\s+(?:again|now|please))*"
_BRING = (
    r"(?:bring|put|add|join|copy)\s+(?P<a>.+?)\s+(?:in\s*to|in|to|with|on\s*to|on|under)\s+{master}{again}",
    r"(?:merge|combine)\s+(?P<b>.+?)\s+(?:in\s*to|with|in|to)\s+{master}{again}",
    r"(?:update|refresh)\s+(?P<c>.+?)\s+(?:in|on)\s+{master}{again}",
    r"(?:bring|merge)\s+(?P<d>.+?)\s+in{again}",
    r"bring\s+in\s+(?P<e>.+?){again}",
    r"(?:update|refresh)\s+{master}\s+(?:with|from)\s+(?P<f>.+?){again}",
    r"(?:merge|combine|join)\s+(?P<g>.+?)(?:\s+together)?{again}",
)
_TAKE = (
    r"(?:take|get|leave)\s+(?P<a>.+?)\s+(?:out\s+of|out|off|from)(?:\s+{master})?{again}",
    r"(?:remove|delete)\s+(?P<b>.+?)\s+(?:from|out\s+of)\s+{master}{again}",
    r"take\s+out\s+(?P<c>.+?){again}",
)
_ALL = re.compile(r"(?:all|every|everything|both|each)(?:\s+(?:of\s+)?(?:the|my|its)?\s*(?:floors?|maps?|of\s+them))?"
                  r"|(?:the\s+|my\s+)?(?:(?:two|three|four|\d+)\s+)?(?:floors|maps)|them(?:\s+all)?", re.I)
_THIS = re.compile(r"(?:this|the|my)?\s*(?:floor|map|world)|this|it", re.I)


def _names(maps: dict[str, Any]) -> list[dict[str, Any]]:
    return maps["floors"]


def _one(words: str, maps: dict[str, Any], here: dict[str, Any] | None) -> dict[str, Any] | None:
    """The floor that a few words mean: its number, its name, or a part of its name that no other floor has."""
    words = re.sub(r"\s+", " ", words.strip(" .,!\"'“”")).casefold()
    number = re.fullmatch(r"(?:the\s+)?(?:floor|map)\s*(?:number\s*|#\s*)?(\d+|[a-z]+)", words)
    if number:
        said = number[1]
        wanted = int(said) if said.isdigit() else _NUMBERS.get(said)
        if wanted is not None:
            found = next((floor for floor in _names(maps) if floor["number"] == wanted), None)
            if found is None:
                raise SceneEditError(f"There is no floor {wanted} under {maps['master']['name']}.")
            return found
    exact = [floor for floor in _names(maps) if floor["name"].casefold() == words]
    if len(exact) == 1:
        return exact[0]
    if here is not None and _THIS.fullmatch(words):
        return here
    bare = re.sub(r"^(?:the|my)\s+|\s+(?:floor|map|world)$", "", words)
    part = [floor for floor in _names(maps) if bare and re.search(rf"\b{re.escape(bare)}\b", floor["name"].casefold())]
    return part[0] if len(part) == 1 else None


def _meant(words: str, maps: dict[str, Any], here: dict[str, Any] | None) -> list[dict[str, Any]] | None:
    if _ALL.fullmatch(words.strip()):
        return _names(maps)
    # "floors 1 and 2", "floor 1 and floor 2", "Mill Village, Red Canyon and the harbor"
    words = re.sub(r"^(?:the\s+)?(?:floors|maps)\s+(?=\d|(?:one|two|three|four|five|six|seven|eight|nine|ten)\b)",
                   "floor ", words.strip(), flags=re.I)
    whole = _one(words, maps, here)
    if whole is not None:
        return [whole]
    found = []
    for part in re.split(r"\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s*\+\s*", words):
        if re.fullmatch(r"\d+|one|two|three|four|five|six|seven|eight|nine|ten", part, re.I):
            part = f"floor {part}"
        floor = _one(part, maps, here)
        if floor is None:
            return None
        if floor not in found:
            found.append(floor)
    return found


def read(message: str, maps: dict[str, Any] | None, project_id: str) -> list[dict[str, Any]] | None:
    """The edits on the master that a sentence about its floors asks for, or None when it is about something else."""
    if not maps or not maps["floors"]:
        return None
    text = re.sub(rf"^{_PLEASE}", "", message.strip().rstrip(" .!?"), flags=re.I)
    here = next((floor for floor in _names(maps) if floor["id"] == project_id), None)
    master = _MASTER.format(name=re.escape(maps["master"]["name"]))
    for patterns, command in ((_BRING, "bring_floor"), (_TAKE, "take_out_floor")):
        for pattern in patterns:
            match = re.fullmatch(pattern.replace("{master}", master).replace("{again}", _AGAIN), text, re.I)
            if match is None:
                continue
            words = next(value for value in match.groupdict().values() if value)
            floors = _meant(words, maps, here)
            if not floors:
                continue
            if _ALL.fullmatch(words.strip()):
                floors = _all(floors, command)
            return [{"type": command, "floor": floor["number"]} for floor in floors]
    return None


def _all(floors: list[dict[str, Any]], command: str) -> list[dict[str, Any]]:
    """Of all the floors, those that the step would do something for."""
    if command == "take_out_floor":
        wanted, reason = [floor for floor in floors if floor["state"] in ("in", "changed", "kept")], \
            "None of the floors is in the master yet."
    else:
        wanted, reason = [floor for floor in floors if floor["state"] in ("new", "changed")], \
            "Every floor is in the master already, just as it is."
        if not wanted and all(floor["state"] == "empty" for floor in floors):
            reason = "The floors are still empty. Make their worlds first, then bring them in."
    if not wanted:
        raise SceneEditError(reason)
    return wanted
