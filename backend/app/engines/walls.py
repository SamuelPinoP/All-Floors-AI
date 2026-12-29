"""Walls that stand by themselves (#536): what they are made of, their top, and what goes through them.

`frontend/src/viewport/pieces/walls.ts` draws them from the same words. A test compares both.
"""

from __future__ import annotations

from typing import Any, Literal

WallKind = Literal["stone", "brick", "plaster", "wood", "concrete"]
WallTop = Literal["flat", "cap", "tiles", "battlements"]
WallOpening = Literal["none", "door", "window", "gate"]

# Name, colour, how thick one usually is, and its usual top.
KINDS: dict[str, tuple[str, str, float, str]] = {
    "stone": ("Stone wall", "#a39c8e", 0.45, "cap"),
    "brick": ("Brick wall", "#a05a44", 0.32, "cap"),
    "plaster": ("White wall", "#ebe4d4", 0.34, "tiles"),
    "wood": ("Wooden wall", "#8a6440", 0.18, "cap"),
    "concrete": ("Concrete wall", "#b3b1ab", 0.28, "flat"),
}
USUAL = (4.0, 2.5)


def look(asked: dict[str, Any] | None) -> dict[str, Any]:
    """Every choice about a wall, with the usual one where nobody chose."""
    asked = {key: value for key, value in (asked or {}).items() if value is not None}
    kind = asked.get("material") if asked.get("material") in KINDS else "stone"
    at = asked.get("at", 0.5)
    return {
        "material": kind, "top": asked.get("top") or KINDS[kind][3], "opening": asked.get("opening") or "none",
        "at": round(min(1.0, max(0.0, float(at))), 3),
    }


def merged(params: dict[str, Any], change: dict[str, Any] | None) -> dict[str, Any]:
    """The choices behind a wall after a change. Another material brings its own top."""
    kept = {key: params.get(key) for key in ("material", "top", "opening", "at")}
    change = {key: value for key, value in (change or {}).items() if value is not None}
    if change.get("material") not in (None, kept["material"]) and "top" not in change:
        kept["top"] = kept["top"] if kept["top"] == "battlements" else None
    return look(kept | change)
