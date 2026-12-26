"""Sentences about taking a sound further in another program, and about its versions (#456).

They are read exactly, with or without a local AI. The answer never names a program that the studio doesn't know:
which ones it suggests, and why, stands in the window that its button opens.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from app.services.sound_mix import KINDS, name_of, what_is
from app.services.sound_versions import versions_of

# The programs of `frontend/src/studios/studios.json`, as people call them.
_PROGRAMS = {"audacity": r"audacity", "reaper": r"reaper", "rx": r"(?:izotope )?rx(?: ?\d+)?|izotope",
             "live": r"ableton(?: live)?(?: ?\d+)?"}
_ANY = "|".join(_PROGRAMS.values())
_ELSEWHERE = rf"(?:in|with|using|to) (?P<program>{_ANY}|(?:an)?other (?:program|studio)s?)"
_X = r"(?:the |my |these |this |those |that )?(?P<x>[a-z' ]+?)(?P<ear>(?: sounds?| noises?| recordings?)*)"
_FURTHER = (
    re.compile(rf"(?:improve|enhance|polish|clean(?: up)?|edit|(?:re)?mix|master|open|export|send|take) {_X} "
               rf"{_ELSEWHERE}", re.I),
    re.compile(rf"take {_X} further", re.I),
    re.compile(rf"(?:improve|enhance|polish|clean up|master|remix) {_X}", re.I),
)
_VERSION = re.compile(
    r"(?:use|play|take|go back to|bring back|choose) the (?P<which>first|original|old|studio's own|improved|better"
    rf"|new|newest|latest)(?: version of)? {_X}(?: version)?(?: again)?", re.I)
# What nobody could mean but a sound. "Steps" can be stairs, and a bell can be the thing itself.
_PLAINLY = ("music", "landing", "thunder", "crickets")


@dataclass(frozen=True)
class Wish:
    of: str
    program: str | None = None
    # "first" or "newest", when somebody asks for a version that is there.
    version: str | None = None
    # Which of many steps was meant is a guess, so the answer says so.
    guessed: bool = field(default=False, compare=False)


def _sound(words: str, ear: str, elsewhere: bool) -> str | None:
    """The sound that some words mean, when they are about its sound at all and not about how a thing looks."""
    of = what_is(words)
    if of is None or not (ear or elsewhere or of in _PLAINLY or of.startswith("step-") or "foot" in words.casefold()):
        return None
    # A kind has many sounds. Of the steps, those on grass are walked on most.
    return "step-grass" if of == "steps" else None if of in KINDS else of


def read(message: str) -> Wish | None:
    text = re.sub(r"\s+", " ", message.strip().rstrip(" .!?"))
    text = re.sub(r"^(?:please|can you|could you|i want to|i(?:'d| would) like to|help me)\s+", "", text, flags=re.I)
    text = re.sub(r"^(?:please|to)\s+", "", text, flags=re.I)
    # "The sound of the door" is the door sound.
    text = re.sub(r"(?:the )?(?:sounds?|noises?) of (?:the )?(.+?)(?= (?:in|with|using|to|further|again)\b|$)",
                  r"the \1 sound", text, flags=re.I)
    if found := _VERSION.fullmatch(text):
        # Only sounds have versions.
        of = _sound(found["x"], found["ear"], elsewhere=" version" in text.casefold())
        first = found["which"].casefold() in ("first", "original", "old", "studio's own")
        return Wish(of, version="first" if first else "newest") if of else None
    for pattern in _FURTHER:
        if found := pattern.fullmatch(text):
            said = found.groupdict().get("program") or ""
            program = next((name for name, called in _PROGRAMS.items() if re.fullmatch(called, said, re.I)), None)
            if of := _sound(found["x"], found["ear"], elsewhere=bool(said)):
                return Wish(of, program, guessed=what_is(found["x"]) == "steps")
    return None


def version_wanted(wish: Wish, preview: dict[str, Any]) -> dict[str, Any]:
    """The change that chooses a version. Says what to do instead when there is nothing to choose from."""
    versions = versions_of(preview, wish.of)
    if len(versions) < 2:
        raise ValueError(f"There is only one version of the {name_of(wish.of)}. Say \"Take the {name_of(wish.of)} "
                         "further\" to make a better one in another program.")
    return {"type": "use_sound_version", "of": wish.of, "version": versions[0 if wish.version == "first" else -1].id}


def answer(wish: Wish, preview: dict[str, Any]) -> str:
    if wish.of == "music" and not preview.get("music"):
        return "This world has no music yet. Choose a piece under Sound, and then it can go to another program."
    better = "What comes back is a new version, and the one you have stays."
    if wish.of == "music":
        return f"Another program can mix the music again or add to it. {better}"
    others = " Every ground has its own steps, and these are walked on most." if wish.guessed else ""
    return f"Another program can do more with the {name_of(wish.of)}.{others} {better}"
