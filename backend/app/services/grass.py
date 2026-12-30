"""How the grass of a world looks: its land's own way, as somebody chose, or painted on parts of it (#554)."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas import HEX_COLOR

Hex = Annotated[str, Field(pattern=HEX_COLOR)]
Spot = tuple[Annotated[float, Field(ge=-5000, le=5000, allow_inf_nan=False)],
             Annotated[float, Field(ge=-5000, le=5000, allow_inf_nan=False)]]
# Strokes and their points. Beyond that the oldest strokes make room.
MOST_STROKES, MOST_POINTS = 120, 6000


class GrassLook(BaseModel):
    """What grass looks like. 1 is how much the land has by itself, and no colour is the land's own."""

    model_config = ConfigDict(extra="forbid")

    color: Hex | None = None
    height: float = Field(default=1, ge=0.2, le=3, allow_inf_nan=False)
    thickness: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    # From -1 for fresh to 1 for straw. 0 leaves it as dry as the land is.
    dryness: float = Field(default=0, ge=-1, le=1, allow_inf_nan=False)
    flowers: float = Field(default=1, ge=0, le=3, allow_inf_nan=False)
    flower_color: Hex | None = None


class GrassChange(BaseModel):
    """What changes about it. What isn't given stays as it is, and "own" takes a colour off again."""

    model_config = ConfigDict(extra="forbid")

    color: Hex | Literal["own"] | None = None
    height: float | None = Field(default=None, ge=0.2, le=3, allow_inf_nan=False)
    thickness: float | None = Field(default=None, ge=0, le=2, allow_inf_nan=False)
    dryness: float | None = Field(default=None, ge=-1, le=1, allow_inf_nan=False)
    flowers: float | None = Field(default=None, ge=0, le=3, allow_inf_nan=False)
    flower_color: Hex | Literal["own"] | None = None


ReadyLook = Literal["fresh", "dry", "autumn", "blue", "dead", "red", "meadow", "lawn"]
# The studio shows the same ones (frontend/src/lib/grass.ts).
READY: dict[str, dict[str, Any]] = {
    "fresh": {"color": "#5f9a3a", "height": 1.0, "thickness": 1.3, "dryness": -0.6, "flowers": 1.0},
    "dry": {"color": "#b59a4e", "height": 0.9, "thickness": 0.8, "dryness": 0.7, "flowers": 0.2},
    "autumn": {"color": "#a8662c", "height": 1.0, "thickness": 0.9, "dryness": 0.3, "flowers": 0.1},
    "blue": {"color": "#3f78b0", "height": 1.1, "thickness": 1.1, "dryness": -0.6, "flowers": 0.8},
    "dead": {"color": "#6f675a", "height": 0.7, "thickness": 0.45, "dryness": 0.8, "flowers": 0.0},
    "red": {"color": "#a8322c", "height": 1.0, "thickness": 1.1, "dryness": -0.4, "flowers": 0.4},
    "meadow": {"color": None, "height": 1.6, "thickness": 1.3, "dryness": -0.2, "flowers": 2.4},
    "lawn": {"color": "#578f38", "height": 0.3, "thickness": 1.6, "dryness": -0.8, "flowers": 0.0},
}
OWN = GrassLook().model_dump()


def look_of(change: GrassChange | str | None, now: dict[str, Any] | None) -> dict[str, Any] | None:
    """The whole look after a change to the one that is there. None is the land's own."""
    if change is None:
        return None
    given = OWN | READY[change] if isinstance(change, str) else {
        name: None if value == "own" else value for name, value in change.model_dump().items() if value is not None}
    look = GrassLook.model_validate((now or OWN) | given).model_dump()
    return None if look == OWN else look


def change_to(look: dict[str, Any]) -> dict[str, Any]:
    """The change that leads to exactly this look."""
    return {name: "own" if value is None else value for name, value in look.items()}


def with_grass(
    grass: dict[str, Any] | None, look: dict[str, Any] | None, points: list[Any], radius: float,
) -> dict[str, Any] | None:
    """The grass of a world after an edit. Without points it is about all of it, and no look takes the paint off too."""
    whole, strokes = (grass or {}).get("look"), list((grass or {}).get("strokes") or [])
    if not points:
        whole = look
        if look is None:
            strokes = []
    else:
        stroke = {"look": look, "radius": radius, "points": [[round(x, 2), round(z, 2)] for x, z in points]}
        if stroke["look"] is not None or strokes:
            strokes.append(stroke)
        while len(strokes) > MOST_STROKES or sum(len(one["points"]) for one in strokes) > MOST_POINTS:
            strokes.pop(0)
    if whole is None and all(stroke["look"] is None for stroke in strokes):
        return None
    return {"look": whole, "strokes": strokes}


def cut_out(grass: dict[str, Any] | None, into: Callable[..., Any], half: float) -> dict[str, Any] | None:
    """The grass of a part that is cut out of a world. `into` says where a spot of the world lies on that part."""
    if not grass:
        return None
    strokes = []
    for stroke in grass["strokes"]:
        points = [[round(value, 2) for value in into(x, z)] for x, z in stroke["points"]]
        points = [[x, z] for x, z in points if max(abs(x), abs(z)) <= half + stroke["radius"]]
        if points:
            strokes.append(stroke | {"points": points})
    return {"look": grass["look"], "strokes": strokes} if grass["look"] or strokes else None
