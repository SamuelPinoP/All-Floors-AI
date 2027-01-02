"""Where in a world a thing goes that the chat makes, when the words say so: "by the lake", "on the hill"."""

from __future__ import annotations

import re
from typing import Any

from app.services.foliage import ground
from app.services.people_chat import CannotDirect, find_place

Point = tuple[float, float]

_LEAD = re.compile(
    r"^(?:by|beside|near|next to|close to|at|in front of|behind|between|along|across from|on top of|on|in)\b\s*"
    r"(?:(?:the |my |this |that |a |an )?(?:top|foot|edge|side|shores?|banks?) of )?", re.I)
_TAIL = re.compile(r"\s+(?:please|(?:of|in|on) (?:the |this |my )?(?:map|world|land))$", re.I)
_HIGH = re.compile(r"(?:the |a |an |my |this |that )?(?:highest |tallest |big |biggest |small |green )?"
                   r"(?:hills?|hilltop|mountains?|mountaintop|peak|summit|highest (?:point|place|spot)|top)", re.I)
# Degrees. Something can stand there without half of it in the air.
_FLAT = 14.0


def _highest(terrain: dict[str, Any], near: Point) -> Point | None:
    """The highest ground that something can stand on. Of two that are about as high, the one nearer to the view."""
    edge = terrain["size_m"] / 2 * 0.86
    step = max(6.0, edge / 40)
    spots = [(ix * step, iz * step) for ix in range(-40, 41) for iz in range(-40, 41)
             if abs(ix * step) <= edge and abs(iz * step) <= edge]
    best, found = float("-inf"), None
    for x, z in spots:
        height, slope, _ = ground(terrain, x, z)
        worth = height - 0.02 * ((x - near[0]) ** 2 + (z - near[1]) ** 2) ** 0.5
        if slope < _FLAT and worth > best:
            best, found = worth, (round(x, 2), round(z, 2))
    return found


def find(where: str, project: dict[str, Any], near: Point, selected_id: str | None = None) -> Point | None:
    """The spot that words like "by the lake" mean, seen from ``near``. None when nothing here is called that."""
    place = _TAIL.sub("", _LEAD.sub("", where.strip(" .!")))
    if not place:
        return None
    if _HIGH.fullmatch(place):
        return _highest(project["preview"]["terrain"], near)
    try:
        return find_place(project, place, near, selected_id)
    except CannotDirect:
        return None
