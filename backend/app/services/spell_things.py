"""What a spell throws, drops or raises instead of something that its element makes (#434).

"A giant anvil falls on the enemy", "my dragon flies at the golem": such a spell keeps a copy of how the thing looks,
so it still works when the thing itself is gone. `spell_thing_words.py` finds it in a sentence, and
`frontend/src/viewport/magic/things.ts` draws it.
"""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.engines.creatures import HEX, tones
from app.services.parts import Name, PartModel
from app.services.pieces import PIECES
from app.services.replies import plural

Goes = Literal["throw", "fall", "rise", "drive"]
Shown = Literal["itself", "ghost", "ice", "fire", "stone"]
# The most of them at once, metres of the longest side at least and at most, and the longest side that one is given
# when its own is shorter: a spell has to be seen.
MOST_THINGS, LEAST, MOST, SEEN = 12, 0.2, 40.0, 1.8
# What says how something looks. Where it stands and what it does in Play isn't part of it.
LOOK = (
    "prop_kind",
    "species",
    "category",
    "color",
    "accent",
    "emissive",
    "neon",
    "asset",
    "material",
    "roof_material",
    "foliage",
    "building",
    "wall",
    "window_grid",
)
# Characters of it that fit into a spell. A surface with large pictures of its own is left out.
MOST_LOOK = 400_000


class Body(BaseModel):
    """How an object looks, the way a world keeps it."""

    model_config = ConfigDict(extra="ignore")

    kind: str = Field(default="prop", pattern=r"^[a-z_]{1,40}$")
    prop_kind: str | None = Field(default=None, pattern=r"^[a-z_]{1,40}$")
    species: str | None = Field(default=None, max_length=40)
    category: str | None = Field(default=None, max_length=60)
    color: str = Field(default="#8a8f98", pattern=HEX)
    accent: str = Field(default="#8a8f98", pattern=HEX)
    emissive: float = Field(default=0.1, ge=0, le=20, allow_inf_nan=False)
    neon: bool | None = None
    asset: dict[str, Any] | None = None
    material: dict[str, Any] | None = None
    roof_material: dict[str, Any] | None = None
    foliage: dict[str, Any] | None = None
    building: dict[str, Any] | None = None
    wall: dict[str, Any] | None = None
    window_grid: list[Any] | None = None

    @field_validator("asset")
    @classmethod
    def _can_be_built(cls, asset: dict[str, Any] | None) -> dict[str, Any] | None:
        if asset is None:
            return None
        if not re.fullmatch(r"[a-z0-9_]{1,60}", str(asset.get("archetype"))):
            raise ValueError("a spell's thing needs a shape.")
        params = asset.get("params") or {}
        if (
            not isinstance(params, dict)
            or len(params) > 60
            or any(
                not isinstance(value, (int, float, str, bool)) or isinstance(value, str) and len(value) > 80
                for value in params.values()
            )
        ):
            raise ValueError("a spell's thing has measures that can't be built.")
        if len(json.dumps(asset)) > MOST_LOOK:
            raise ValueError("a spell's thing is too detailed.")
        return asset


class Thing(PartModel):
    """What a spell sends, and how."""

    label: Name = "Thing"
    body: Body = Body()
    # Metres from side to side, up and deep.
    size: tuple[float, float, float] = (1.0, 1.0, 1.0)
    # The size it was modelled in, when that is another one: a house that is thrown still has all its floors.
    made: tuple[float, float, float] | None = None
    # Thrown from beside the caster, falling from the sky, rising out of the ground, or driving ahead over the ground
    # and through whoever stands there.
    goes: Goes = "throw"
    # As it is, or made of something else.
    shown: Shown = "itself"

    @field_validator("size")
    @classmethod
    def _fits(cls, size: tuple[float, float, float]) -> tuple[float, float, float]:
        if not all(0.01 <= each <= 60 for each in size):
            raise ValueError("a spell's thing is at most 60 metres long.")
        return size

    @field_validator("made")
    @classmethod
    def _was_made(cls, made: tuple[float, float, float] | None) -> tuple[float, float, float] | None:
        if made and not all(0.01 <= each <= 1000 for each in made):
            raise ValueError("a spell's thing was modelled in a size that can't be.")
        return made

    def saved(self) -> dict[str, Any]:
        size = [round(each, 3) for each in self.size]
        made = [round(each, 3) for each in self.made or self.size]
        return {
            **self.model_dump(exclude={"body", "made"}),
            "size": size,
            **({"made": made} if made != size else {}),
            "body": self.body.model_dump(exclude_none=True),
        }


def object_of(entry: dict[str, Any]) -> dict[str, Any]:
    """What stands in a world when a library entry is put there, as far as its look goes."""
    recipe = entry["recipe"]
    colors = recipe.get("materials") or {}
    return {"color": colors.get("body", "#8a8f98"), "accent": colors.get("trim", "#8a8f98"), **entry, "asset": recipe}


def thing_of(item: dict[str, Any]) -> Thing:
    """An object as something that a spell can send."""
    look = {name: item[name] for name in LOOK if item.get(name) is not None}
    for surface in ("material", "roof_material"):
        if len(json.dumps(look.get(surface) or {})) > MOST_LOOK:
            del look[surface]
    less, made = min(1.0, MOST / max(item["size"])), tuple(max(0.01, round(float(each), 3)) for each in item["size"])
    return Thing(
        label=str(item.get("label") or "Thing")[:40],
        body=Body(kind=item.get("kind", "prop"), **look),
        size=tuple(max(0.01, round(each * less, 3)) for each in made),
        made=made,
    )


def scaled(thing: Thing, times: float) -> Thing:
    """Larger or smaller as a whole, as far as that goes."""
    longest = max(thing.size)
    times = min(MOST / longest, max(LEAST / longest, times))
    return thing.model_copy(update={"size": tuple(round(each * times, 3) for each in thing.size)})


def painted(thing: Thing, color: str) -> Thing:
    """Its body in another color."""
    body = thing.body.model_copy(deep=True)
    body.color = color
    if body.asset:
        materials = dict(body.asset.get("materials") or {})
        materials |= tones(color) if body.asset.get("archetype") == "creature" else {"body": color}
        body.asset = {**body.asset, "materials": materials}
    return thing.model_copy(update={"body": body})


def whole_thing(ask: Thing | None) -> dict[str, Any]:
    """A thing with everything it needs. Without one it's an anvil."""
    if ask is None or not ask.body.asset:
        return (
            scaled(thing_of(object_of(PIECES["piece_anvil"])), SEEN / 1.02).model_copy(update={"goes": "fall"}).saved()
        )
    return ask.saved()


# These are as long as they are, however they stand.
_LONG = ("sword", "spear", "hammer", "axe")


def _name(thing: dict[str, Any], count: int = 1) -> str:
    label = str(thing["label"])
    label = label if label.isupper() else label[0].lower() + label[1:]
    return plural(label) if count > 1 else label


def named_for(thing: dict[str, Any], count: int = 1) -> str:
    """What a spell is called that sends it: "Falling anvil", or "Flying spears"."""
    how = {"fall": "Falling", "rise": "Rising", "drive": "Charging", "throw": "Flying"}[thing["goes"]]
    return f"{how} {_name(thing, count)}"[:60]


def is_called(thing: dict[str, Any], count: int = 1) -> str:
    """ "An anvil", "a ghostly red car" or "3 barrels of ice"."""
    before, after = {
        "ghost": ("ghostly ", ""),
        "fire": ("burning ", ""),
        "ice": ("", " of ice"),
        "stone": ("", " of stone"),
    }.get(thing["shown"], ("", ""))
    name = f"{before}{_name(thing, count)}{after}"
    return f"{count} {name}" if count > 1 else f"{'an' if name[0].casefold() in 'aeiou' else 'a'} {name}"


def large(thing: dict[str, Any]) -> str:
    """How large it is, in the words people would use for it."""
    wide, tall, deep = thing["size"]
    if thing["body"].get("prop_kind") in _LONG:
        return f"{max(wide, tall, deep):.3g} meters long"
    return f"{tall:.3g} meters tall" if tall >= max(wide, deep) * 0.5 else f"{max(wide, deep):.3g} meters long"


def sends(thing: dict[str, Any], count: int, aim: str) -> str:
    """What it does, in plain words."""
    who, one, spot = f"{is_called(thing, count)}, {large(thing)},", count == 1, aim == "look"
    if thing["goes"] == "fall":
        return (
            f"{who} fall{'s' if one else ''} from the sky {'where you look' if spot else 'onto the enemy you aim at'}"
        )
    if thing["goes"] == "rise":
        return (
            f"{who} break{'s' if one else ''} out of the ground "
            f"{'where you look' if spot else 'under the enemy you aim at'}"
        )
    if thing["goes"] == "drive":
        return (
            f"{who} come{'s' if one else ''} up beside you and charge{'s' if one else ''} through "
            f"{'whoever stands where you look' if spot else 'the enemy you aim at'}"
        )
    return f"{who} fl{'ies' if one else 'y'} {'to where you look' if spot else 'at the enemy you aim at'}"


def models_of(spells: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """The shapes that a world's spells need, for whoever packs its files."""
    parts = [part for spell in spells or [] for part in (spell, *(spell.get("more") or []))]
    return [asset for part in parts if (asset := ((part.get("thing") or {}).get("body") or {}).get("asset"))]


def alive(item: dict[str, Any]) -> bool:
    return item.get("prop_kind") in ("creature", "golem", "wraith")
