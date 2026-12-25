"""What is set exactly about somebody: their body, every part of their face, their very haircut and clothes.

Whatever isn't set goes by the number of their face, so nobody is ever half made. The names match
`frontend/src/viewport/people/figure.ts`, which says what each of them does; a test compares the two.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas import HEX_COLOR

Feature = Literal[
    "shoulders", "taper", "arms", "belly", "hips", "legLength", "hands",
    "fullness", "faceWidth", "faceLength", "forehead", "browRidge", "cheekbones", "cheeks",
    "eyeSize", "eyeOpen", "eyeApart", "eyeSlant", "eyeFold", "eyeBags", "browHeight", "browAngle",
    "noseLength", "noseWidth", "noseDepth", "noseHump", "noseCurve", "bridge", "noseTip", "noseTipWidth", "nostrils",
    "mouthWidth", "mouthHeight", "mouthCorners", "upperLip", "lowerLip", "cupidsBow", "laughLines",
    "jaw", "chinWidth", "chinHeight", "chin", "underbite", "cleft",
    "earSize", "earsOut", "earPoint", "neckWidth", "neckLength", "doubleChin",
]  # fmt: skip
Cut = Literal[
    "short", "buzz", "cropped", "side", "pixie", "swept", "long", "bob", "wavy-bob", "blunt", "blunt-fringe",
    "inverted-bob", "curled", "curled-fringe", "ponytail", "braid", "double-braid", "french-braid", "bun",
    "braided-bun", "afro", "dreads",
]  # fmt: skip
Outfit = Literal[
    "plain-shirt", "shirt", "jumper", "long-tee", "tee", "loose-tee", "fitted-tee", "shorts", "jacket", "overalls",
    "skirt", "long-coat", "raincoat", "suit", "blazer", "black-suit", "bow-tie-suit", "skirt-suit", "tiered-dress",
    "halter-dress", "flapper-dress", "lace-dress", "ruffle-dress", "robe", "tunic",
]  # fmt: skip
Footwear = Literal["brogues", "hiking", "trainers", "white-trainers", "slippers"]
Glasses = Literal["none", "round", "square", "sun"]
Roots = Literal["african", "asian", "european"]
Share = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Either = Annotated[float, Field(ge=-1, le=1, allow_inf_nan=False)]


def _color(value: str | None) -> str | None:
    if value is not None and not HEX_COLOR.fullmatch(value):
        raise ValueError("colours must be six-digit hex values such as #57c7ff")
    return value.lower() if value else None


class Marks(BaseModel):
    """What is on the skin. A colour that is missing means none of that make-up."""

    model_config = ConfigDict(extra="forbid")

    freckles: Share = 0
    wrinkles: Share = 0
    stubble: Share = 0
    dirt: Share = 0
    scar: Literal["none", "cheek", "eye", "lip"] = "none"
    lipstick: str | None = None
    shadow: str | None = None
    paint: str | None = None

    _colors = field_validator("lipstick", "shadow", "paint")(_color)


class Figure(BaseModel):
    """What is set exactly. None, or a part that isn't in `shape`, is left to the number of the face."""

    model_config = ConfigDict(extra="forbid")

    years: int | None = Field(None, ge=4, le=100)
    weight: Either | None = Field(None, description="-1 is thin, 1 is heavy.")
    muscle: Share | None = None
    roots: Roots | None = Field(None, description="Where the family comes from, for the bones of the face.")
    shape: dict[Feature, Either] = Field(default_factory=dict)
    cut: Cut | None = None
    outfit: Outfit | None = None
    footwear: Footwear | None = None
    brows: Literal[1, 2, 3, 4, 5] | None = None
    glasses: Glasses | None = None
    beardLength: Share | None = Field(None, description="1 reaches the chest.")
    beardColor: str | None = Field(None, description="When it isn't the colour of the hair.")
    marks: Marks | None = None
    drawn: Share | None = Field(None, description="0 looks like a real person, 1 like a drawing.")

    _colors = field_validator("beardColor")(_color)
