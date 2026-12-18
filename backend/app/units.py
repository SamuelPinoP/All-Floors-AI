"""Deterministic conversion of human length phrases to metres."""

from __future__ import annotations

import math
import re
from typing import Any

from app.orchestrator.signals import prepare

DEFAULT_STORY_HEIGHT_M = 3.0

_NUMBER = r"[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?"
_UNIT = (
    r"kilometres?|kilometers?|km|centimetres?|centimeters?|cm|"
    r"metres?|meters?|m|feet|foot|ft|stories|story|floors|floor|'"
)
_LENGTH = re.compile(
    rf"^\s*(?:(?:height|width|depth|length|size)\s*(?:of|is)?\s*)?"
    rf"(?P<number>{_NUMBER})\s*(?P<unit>{_UNIT})?\s*"
    r"(?:(?:tall|high|wide|deep|long|in height|in width|in diameter|footprint))?\s*$",
    re.IGNORECASE,
)
_PAIR = re.compile(
    rf"^\s*(?:(?:a\s+)?footprints?\s+(?:of\s+)?)?"
    rf"(?P<first>{_NUMBER})\s*(?P<first_unit>{_UNIT})?\s*"
    r"(?:x|by|\*)\s*"
    rf"(?P<second>{_NUMBER})\s*(?P<second_unit>{_UNIT})?\s*"
    r"(?:footprints?)?\s*$",
    re.IGNORECASE,
)


class UnitParseError(ValueError):
    """A value is not one unambiguous supported length or footprint."""


def _finite_story_height(story_height_m: float) -> float:
    if isinstance(story_height_m, bool):
        raise UnitParseError("story height must be a finite value greater than zero metres")
    try:
        value = float(story_height_m)
    except (TypeError, ValueError) as exc:
        raise UnitParseError("story height must be a finite value greater than zero metres") from exc
    if not math.isfinite(value) or value <= 0:
        raise UnitParseError("story height must be a finite value greater than zero metres")
    return value


def _number(raw: str) -> float:
    try:
        value = float(raw.replace(",", ""))
    except ValueError as exc:
        raise UnitParseError("expected a numeric length") from exc
    if not math.isfinite(value):
        raise UnitParseError("length must be finite")
    return value


def _to_metres(number: str, unit: str | None, story_height_m: float) -> float:
    value = _number(number)
    normalized = (unit or "m").lower()
    if normalized in ("ft", "foot", "feet", "'"):
        result = value * 0.3048
    elif normalized in ("cm", "centimeter", "centimeters", "centimetre", "centimetres"):
        result = value / 100.0
    elif normalized in ("km", "kilometer", "kilometers", "kilometre", "kilometres"):
        result = value * 1000.0
    elif normalized in ("story", "stories", "floor", "floors"):
        result = value * story_height_m
    else:
        result = value
    if not math.isfinite(result):
        raise UnitParseError("converted length must be finite")
    return result


def _clean_phrase(value: str) -> str:
    return prepare(value.strip().lower().replace("×", "x").replace("′", "'").replace("’", "'"))


def parse_length(value: Any, *, story_height_m: float = DEFAULT_STORY_HEIGHT_M) -> float:
    """Return a scalar length in metres.

    Bare numbers and numeric strings already mean metres. Text can use feet,
    metres, centimetres, kilometres, or a story/floor count. Descriptive words
    such as ``tall`` and ``wide`` are accepted only around one measurement.
    """
    story_height = _finite_story_height(story_height_m)
    if isinstance(value, bool):
        raise UnitParseError("a boolean is not a length")
    if isinstance(value, (int, float)):
        result = float(value)
        if not math.isfinite(result):
            raise UnitParseError("length must be finite")
        return result
    if not isinstance(value, str) or len(value) > 120:
        raise UnitParseError("length must be a number or a phrase of at most 120 characters")

    phrase = _clean_phrase(value)
    match = _LENGTH.fullmatch(phrase)
    if not match:
        raise UnitParseError(f"could not read {value!r} as one length")
    return _to_metres(match.group("number"), match.group("unit"), story_height)


def parse_footprint(
    value: Any, *, story_height_m: float = DEFAULT_STORY_HEIGHT_M
) -> tuple[float, float]:
    """Return footprint width and depth in metres.

    A scalar or one length phrase makes a square footprint. A pair accepts
    ``20 by 30 ft``, ``20 ft by 30 ft`` and two-element numeric/phrase arrays.
    If one unit follows the pair, it applies to both dimensions.
    """
    story_height = _finite_story_height(story_height_m)
    if isinstance(value, bool):
        raise UnitParseError("a boolean is not a footprint")
    if isinstance(value, (list, tuple)):
        if len(value) != 2:
            raise UnitParseError("a footprint pair needs exactly two dimensions")
        return (
            parse_length(value[0], story_height_m=story_height),
            parse_length(value[1], story_height_m=story_height),
        )
    if not isinstance(value, str):
        side = parse_length(value, story_height_m=story_height)
        return side, side
    if len(value) > 120:
        raise UnitParseError("footprint phrase must be 120 characters or fewer")

    phrase = _clean_phrase(value)
    match = _PAIR.fullmatch(phrase)
    if match:
        first_unit = match.group("first_unit")
        second_unit = match.group("second_unit")
        shared_unit = first_unit or second_unit
        first = _to_metres(match.group("first"), first_unit or shared_unit, story_height)
        second = _to_metres(match.group("second"), second_unit or shared_unit, story_height)
        return first, second

    side = parse_length(value, story_height_m=story_height)
    return side, side
