"""Who a spell can call to the player's side for a while (#438): a creature, and how it fights.

The studio and the games made with it bring it in `frontend/src/engine/fight.ts` and draw it with the body that an
enemy of its kind has.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import Field

from app.engines.creatures import HEX, KINDS, CreatureLook, made, sized
from app.services.parts import Name, PartModel, Voice
from app.services.replies import plural

Fights = Literal["close", "arrows", "ice", "fire", "lightning", "stone"]
# How many come at once, and how long they stay when nobody says it.
MOST_HELPERS, STAYS = 4, 20.0
# Bodies of their own, which only take a size and colors: what they are called, their size in metres, their colors (the
# body and what glows), and how they fight.
OTHERS: dict[str, tuple[str, tuple[float, float, float], tuple[str, str], dict[str, Any]]] = {
    "golem": (
        "Stone golem",
        (2.28, 2.4, 1.06),
        ("#8d9196", "#ff8a3c"),
        {"health": 300, "strength": 24, "speed": 2.4, "voice": "stone"},
    ),
    "wraith": (
        "Wraith",
        (1.2, 2.2, 1.12),
        ("#3b4048", "#8fe6ff"),
        {"health": 120, "strength": 16, "speed": 4.0, "voice": "glass", "moves": "float"},
    ),
}


class Helper(PartModel):
    """Somebody that a spell calls. What is left out is as it is with their kind."""

    label: Name | None = None
    # Its kind and what was chosen about it, as for a creature in the world.
    look: CreatureLook | None = None
    color: str | None = Field(default=None, pattern=HEX)
    size: tuple[float, float, float] | None = None
    count: int = Field(default=1, ge=1, le=MOST_HELPERS)
    # What a blow of it takes from an enemy, and how fast it walks in metres a second.
    strength: float | None = Field(default=None, ge=0, le=10_000, allow_inf_nan=False)
    speed: float | None = Field(default=None, ge=0.3, le=8, allow_inf_nan=False)
    moves: Literal["walk", "crawl", "float", "fly"] | None = None
    voice: Voice | None = None
    # How it goes for an enemy: it runs up to it, shoots arrows, or casts from where it stands.
    fights: Fights | None = None


def kind_of(look: dict[str, Any] | None) -> str:
    kind = (look or {}).get("kind")
    return kind if kind in KINDS or kind in OTHERS else "wolf"


def usual(kind: str) -> dict[str, Any]:
    """How one of a kind is when nobody says more. A helper hits harder than an enemy, since it's here for less time."""
    if kind in OTHERS:
        label, size, _, foe = OTHERS[kind]
        return {"label": label, "size": list(size), "moves": "walk", "fights": "close", **foe}
    name, foe = KINDS[kind].name, KINDS[kind].foe
    return {
        "label": name,
        "size": list(KINDS[kind].size),
        "health": foe["health"],
        "strength": round(max(14.0, foe["strength"] * 1.5), 1),
        "speed": min(8.0, max(2.0, foe["speed"])),
        "moves": foe.get("moves") or "walk",
        "voice": foe["voice"],
        "fights": fighting(foe["attacks"]),
    }


def fighting(attacks: list[dict[str, Any]] | None, weapon: str | None = None) -> Fights:
    """How a helper fights, from what an enemy like that does first."""
    first = (attacks or [{"how": "strike"}])[0]
    if first.get("thrown") == "arrow" or weapon == "bow":
        return "arrows"
    if first["how"] == "throw":
        return "stone"
    element = first.get("element", "fire") if first["how"] == "cast" else None
    return element if element in ("ice", "fire", "lightning", "stone") else "close"


def whole(ask: Helper | None) -> tuple[dict[str, Any], float]:
    """A helper with everything it needs, and the health that it usually has."""
    ask = ask or Helper()
    look = ask.look.model_dump(exclude_none=True) if ask.look else {}
    kind = kind_of(look)
    base = usual(kind)
    if kind in OTHERS:
        body, glow = OTHERS[kind][2]
        seen, color = (
            {"kind": kind, "belly": glow, "marks": "#101722", "iris": look.get("iris", glow)},
            ask.color or body,
        )
        seen["belly"] = seen["iris"]
    else:
        chosen, tones = made({**look, "kind": kind}, ask.color)
        seen = {**chosen, "belly": tones["trim"], "marks": tones["glass"], "iris": tones["glow"]}
        color = tones["body"]
    size = [round(min(40.0, max(0.1, each)), 2) for each in ask.size or base["size"]]
    return {
        "label": ask.label or base["label"],
        "look": seen,
        "color": color.lower(),
        "size": size,
        "count": ask.count,
        "strength": ask.strength if ask.strength is not None else base["strength"],
        "speed": ask.speed or base["speed"],
        "moves": ask.moves or base["moves"],
        "voice": ask.voice or base["voice"],
        "fights": ask.fights or ("arrows" if seen.get("weapon") == "bow" else base["fights"]),
    }, float(base["health"])


def resized(helper: dict[str, Any], height: float) -> list[float]:
    """Its box at a height. It grows as a whole."""
    kind = kind_of(helper["look"])
    if kind in KINDS:
        return sized(kind, height)
    return [round(each * height / helper["size"][1], 2) for each in helper["size"]]


def called(helper: dict[str, Any]) -> str:
    """ "A wolf" or "3 wolves"."""
    name, count = helper["label"], helper["count"]
    name = name if name.startswith("King ") else name[0].lower() + name[1:]
    if count > 1:
        return f"{count} {plural(name)}"
    return f"{'an' if name[0].casefold() in 'aeiou' and not name.startswith('uni') else 'a'} {name}"
