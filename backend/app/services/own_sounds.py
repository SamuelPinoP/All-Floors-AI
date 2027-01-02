"""Sounds and music that people bring, as files (#403).

A file is kept as it came, beside the database and named after its content, so the same recording in ten worlds is
one file. A world names it, with who made it and what it may be used for, and says which part of it is heard.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SerializerFunctionWrapHandler, model_serializer, model_validator

MAX_BYTES = 60_000_000
TOO_LARGE = (f"Choose a sound file up to {MAX_BYTES // 1_000_000} MB. "
             "As FLAC it is about half as large and just as good.")
# A browser reads all of these. The name says what is in the file and how it is packed.
MEDIA = {"wav": "audio/wav", "mp3": "audio/mpeg", "ogg": "audio/ogg", "flac": "audio/flac", "m4a": "audio/mp4"}
NAME = re.compile(rf"^s[0-9a-f]{{24}}\.({'|'.join(MEDIA)})$")
SoundFile = str
FileName = Field(pattern=NAME.pattern)


def kind_of(raw: bytes) -> str | None:
    """How a sound is packed, read from how its file begins, or None when it is none that a browser plays."""
    if raw[:4] == b"RIFF" and raw[8:12] == b"WAVE":
        return "wav"
    if raw[:4] == b"OggS":
        return "ogg"
    if raw[:4] == b"fLaC":
        return "flac"
    if raw[4:8] == b"ftyp":
        return "m4a"
    if raw[:3] == b"ID3" or (len(raw) > 2 and raw[0] == 0xFF and raw[1] & 0xE6 == 0xE2):
        return "mp3"
    return None


class Take(BaseModel):
    """The part of a file that is heard, in seconds of the file."""

    model_config = ConfigDict(extra="forbid")

    file: SoundFile = FileName
    start: float = Field(default=0, ge=0, le=3600, allow_inf_nan=False)
    end: float = Field(gt=0, le=3600, allow_inf_nan=False)
    fade_in: float = Field(default=0, ge=0, le=60, allow_inf_nan=False)
    fade_out: float = Field(default=0, ge=0, le=60, allow_inf_nan=False)
    # Which of a sound's recordings it stands in for, such as "door-open" among the doors. None is all of them.
    heard: str | None = Field(default=None, pattern=r"^[a-z]+(-[a-z]+)*$", max_length=30)

    @model_serializer(mode="wrap")
    def _says_only_what_is_set(self, write: SerializerFunctionWrapHandler) -> dict[str, Any]:
        return {key: value for key, value in write(self).items() if key != "heard" or value is not None}

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> Take:
        if self.end - self.start < 0.02:
            raise ValueError("A sound has to end after it starts.")
        return self


class Kept(BaseModel):
    """What a world remembers about a file it can use."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    seconds: float = Field(gt=0, le=3600, allow_inf_nan=False)
    license: str = Field(default="", max_length=100)
    source: str = Field(default="Your own file", max_length=200)
    made_by: Literal["person", "ai"] = "person"


def keep(folder: Path, raw: bytes) -> str:
    """Puts a sound with the others and says its name. Says what to choose instead when it is none."""
    if len(raw) > MAX_BYTES:
        raise ValueError(TOO_LARGE)
    kind = kind_of(raw)
    if kind is None:
        raise ValueError("Choose a WAV, MP3, OGG, FLAC or M4A file.")
    name = f"s{hashlib.sha256(raw).hexdigest()[:24]}.{kind}"
    target = folder / name
    if not target.is_file():
        folder.mkdir(parents=True, exist_ok=True)
        # Nobody may see it half written.
        partial = folder / f"{name}.{uuid.uuid4().hex}.part"
        partial.write_bytes(raw)
        partial.replace(target)
    return name


def path_of(folder: Path, name: str) -> Path | None:
    """The file of a sound, for a name that can be one."""
    return folder / name if NAME.match(name) else None


def heard_in(preview: dict[str, Any] | None) -> set[str]:
    """The files that a world plays."""
    preview = preview or {}
    takes = [take for own in (preview.get("sound") or {}).values() if isinstance(own, dict)
             for take in own.get("takes") or []]
    names = [take.get("file") for take in takes] + [((preview.get("music") or {}).get("take") or {}).get("file")]
    return {name for name in names if isinstance(name, str) and NAME.match(name)}


def kept_in(preview: dict[str, Any] | None) -> set[str]:
    """The files that a world plays or has in its list."""
    return heard_in(preview) | {name for name in (preview or {}).get("sound_files") or {} if NAME.match(name)}
