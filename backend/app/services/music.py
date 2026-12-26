"""The music of a world: which piece plays, and which one fits (#99). The pieces are made by `art/music.py`."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.services.own_sounds import Take

Piece = Literal["morning", "forest", "journey", "city", "snow"]
# What people say about music, and the piece they mean. The first that fits counts.
_CALLED: tuple[tuple[str, Piece], ...] = (
    (r"snow|winter|cold|ice|icy|magic|christmas", "snow"),
    (r"adventur|epic|journey|excit|hero|brisk|fast|action|brave|travel", "journey"),
    (r"city|jazz|piano|night|rain|urban|lonely|late", "city"),
    (r"forest|woods?\b|myster|dark|quiet|spooky|sad|old", "forest"),
    (r"calm|peace|morning|relax|gentle|soft|happy|warm|beautiful|nice|slow|sunny|valley", "morning"),
)
_NAME = {"morning": "calm morning", "forest": "old forest", "journey": "brisk journey", "city": "piano at night",
         "snow": "snow", "own": "your own piece"}


class Music(BaseModel):
    """Which piece plays while the world is played, and how loud next to the others."""

    model_config = ConfigDict(extra="forbid")

    piece: Piece | Literal["own"]
    volume: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    # The file that plays, when the piece is somebody's own.
    take: Take | None = None

    @model_validator(mode="after")
    def _has_its_file(self) -> Music:
        if (self.piece == "own") != (self.take is not None):
            raise ValueError("Music of one's own needs its file.")
        return self

    def saved(self) -> dict[str, Any]:
        return self.model_dump(exclude_none=True)


def called(words: str) -> Piece | None:
    return next((piece for pattern, piece in _CALLED if re.search(pattern, words, re.I)), None)


def fitting(preview: dict[str, Any]) -> Piece:
    """The piece that suits a world, when nobody said which."""
    sky = (preview.get("atmosphere") or {}).get("settings") or {}
    if sky.get("snow", 0) > 0.2 or (preview.get("lighting") or {}).get("weather") == "snow":
        return "snow"
    if preview.get("theme") in ("cyberpunk", "modern", "industrial"):
        return "city"
    if (preview.get("terrain") or {}).get("relief_m", 0) > 90:
        return "journey"
    trees = sum(1 for item in preview.get("objects") or [] if item.get("kind") == "tree")
    return "forest" if trees > 250 else "morning"


def music_wanted(text: str) -> tuple[str | None] | None:
    """The piece a sentence asks for: a name, "fitting" for any, or None in the pair for silence."""
    if re.fullmatch(
            r"(?:please\s+)?(?:(?:stop|remove|turn\s+off|switch\s+off|delete)\s+(?:the\s+)?music|no\s+music)",
            text, re.I):
        return (None,)
    found = re.fullmatch(
        r"(?:please\s+)?(?:play|add|put|give\s+(?:it|this\s+world|the\s+world)|use|change\s+the\s+music\s+to"
        r"|make\s+the\s+music)"
        r"\s+(?P<how>[a-z ,-]*?)\s*(?:music)?(?:\s+(?:in|to|for)\s+(?:it|this\s+world|the\s+(?:world|game)))?",
        text, re.I)
    if not found or "music" not in text.casefold():
        return None
    how = re.sub(r"\b(?:some|a|an|the|background|bit|of|more|with|and|very)\b", " ", found["how"], flags=re.I)
    how = how.strip(" ,-")
    if not how:
        return ("fitting",)
    piece = called(how)
    return (piece,) if piece else None


def said(piece: str | None) -> str:
    return "turned the music off" if piece is None else f"put on some music: {_NAME[piece]}"
