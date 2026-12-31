"""How somebody swims in a world: how fast, how deep they can dive, and how long their breath lasts (#556)."""

from __future__ import annotations

import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

# As deep as any water gets here: down to the bottom.
BOTTOM = 100
LENGTH = r"(?P<n>\d+(?:[.,]\d+)?) ?(?:m|met(?:er|re)s?)"


class Swimming(BaseModel):
    """Times the usual speed, metres under the surface, and seconds."""

    model_config = ConfigDict(extra="forbid")

    speed: float = Field(default=1, ge=0.25, le=4, allow_inf_nan=False)
    depth: float = Field(default=BOTTOM, ge=0, le=BOTTOM, allow_inf_nan=False)
    breath: float = Field(default=45, ge=5, le=600, allow_inf_nan=False)


def with_swimming(preview: dict[str, Any], speed: float | None, by: float | None, depth: float | None,
                  breath: float | None) -> dict[str, Any] | None:
    """How they swim after a change, or None when it is as it came."""
    now = Swimming.model_validate(preview.get("swimming") or {})
    if speed is None and by is not None:
        speed = round(min(4, max(0.25, now.speed * by)), 2)
    new = {"speed": speed, "depth": depth, "breath": breath}
    given = {name: value for name, value in new.items() if value is not None}
    after = Swimming.model_validate(now.model_dump() | given)
    return None if after == Swimming() else after.model_dump()


_ME = (r"(?:me|us|them|people|players?|the player|my character|the character|characters?|somebody"
       r"|someone)")
_ASK = r"(?:(?:please|can you|could you|now|i want to|i want|let's) )*"
_FASTER = re.compile(rf"{_ASK}(?:make |let |have )?(?:{_ME} )?(?:the )?(?:swim(?:ming)?|swimmer)(?: speed)? "
                     r"(?P<much>much |a lot |a (?:little|bit) |even )?(?P<how>faster|quicker|slower)", re.I)
_TIMES = re.compile(rf"{_ASK}(?:make |let |set )?(?:{_ME} )?(?:the )?swim(?:ming)?(?: speed)? "
                    r"(?:(?P<word>twice|double|half) as fast|(?:to |at )?(?P<n>\d+(?:[.,]\d+)?) ?"
                    r"(?P<unit>times|x|%|percent)(?: as fast| faster)?)", re.I)
_DEEP = re.compile(rf"{_ASK}(?:let {_ME} |make {_ME} |allow {_ME} to |set )?(?:the )?div(?:e|ing)(?: depth)? "
                   rf"(?:down |to |only |up to |at most |no deeper than |as deep as )*{LENGTH}(?: deep| down)?", re.I)
_BOTTOM = re.compile(rf"{_ASK}(?:let {_ME} |allow {_ME} to )?dive (?:down |all the way )*"
                     r"(?:to the bottom|as deep as (?:they|i|we) (?:want|like))", re.I)
_NEVER = re.compile(rf"{_ASK}(?:no diving|(?:turn off|switch off|stop|forbid) diving"
                    rf"|(?:do not|don't) let {_ME} dive)", re.I)
_AIR = re.compile(rf"{_ASK}(?:let {_ME} |make {_ME} )?"
                  r"(?:hold (?:their|my|your|his|her) breath|(?:the |my |a )?(?:breath|air)(?: lasts?)?) "
                  r"(?:for |last |to )*(?P<n>\d+(?:[.,]\d+)?) ?(?P<unit>s|sec(?:ond)?s?|min(?:ute)?s?)"
                  r"(?: under ?water)?", re.I)


def swimming_wanted(text: str) -> dict[str, Any] | None:
    """The change that a sentence asks for, such as "make swimming faster", or None when it isn't about that."""
    text = re.sub(r"\s+", " ", text.strip().rstrip(" .!?"))
    change: dict[str, Any] = {"type": "set_swimming"}
    if found := _FASTER.fullmatch(text):
        by = 0.7 if found["how"].casefold() == "slower" else 1.4
        much = (found["much"] or "").strip().casefold()
        return change | {"by": round(by * by if much in ("much", "a lot") else by ** 0.5 if much else by, 2)}
    if found := _TIMES.fullmatch(text):
        if found["word"]:
            return change | {"by": 0.5 if found["word"].casefold() == "half" else 2}
        number = float(found["n"].replace(",", "."))
        fast = {"speed": number / 100} if found["unit"] in ("%", "percent") else {"by": number}
        return change | {name: min(4, max(0.25, value)) for name, value in fast.items()}
    if found := _DEEP.fullmatch(text):
        return change | {"depth": min(BOTTOM, float(found["n"].replace(",", ".")))}
    if _BOTTOM.fullmatch(text):
        return change | {"depth": BOTTOM}
    if _NEVER.fullmatch(text):
        return change | {"depth": 0}
    if found := _AIR.fullmatch(text):
        seconds = float(found["n"].replace(",", ".")) * (60 if found["unit"].casefold().startswith("m") else 1)
        return change | {"breath": min(600, max(5, seconds))}
    return None


def said(change: dict[str, Any]) -> str:
    """What the studio answers."""
    now, asked = Swimming.model_validate(change.get("swimming") or {}), change.get("asked") or ()
    parts = []
    if "speed" in asked:
        parts.append(f"set swimming to {round(now.speed * 100)}% of its usual speed")
    if "depth" in asked:
        parts.append("turned diving off" if not now.depth else "let people dive to the bottom" if now.depth == BOTTOM
                     else f"let people dive down to {now.depth:g} m")
    if "breath" in asked:
        parts.append(f"made a breath last {now.breath:g} seconds")
    return " and ".join(parts) or "changed how people swim"
