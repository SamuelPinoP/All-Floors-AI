"""Versions of a sound or of the music: what came first, and what came back better from another program (#446).

A world keeps them in `sound_versions`, for each sound a list. One of them is the one that is heard: its recordings,
volume and pitch are then what `sound` or `music` say. Nothing is thrown away when another one is chosen.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.services.music import Music
from app.services.own_sounds import Take
from app.services.sound_mix import LOUDEST, Own
from app.services.sound_mix import without_file as plain_without_file

MOST = 12


class NewVersion(BaseModel):
    """What came back, as the studio hands it over."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    # The program that it was improved in.
    program: str = Field(default="", max_length=60)
    takes: list[Take] = Field(min_length=1, max_length=64)
    volume: float = Field(default=1, ge=0, le=LOUDEST, allow_inf_nan=False)
    pitch: float = Field(default=1, ge=0.5, le=2, allow_inf_nan=False)


class Version(NewVersion):
    id: str = Field(pattern=r"^[0-9a-z-]{1,40}$")
    takes: list[Take] = Field(default_factory=list, max_length=64)
    # A piece of the studio's own music. Sounds and recordings have none.
    piece: str | None = Field(default=None, pattern=r"^[a-z0-9_-]{1,40}$")
    made: str = Field(default="", max_length=40)
    # The version that it was made from.
    made_from: str | None = Field(default=None, max_length=40)

    def heard_as(self) -> tuple[str | None, list[dict[str, Any]]]:
        """Two versions with the same files are the same."""
        return self.piece, [take.model_dump() for take in self.takes]


def versions_of(preview: dict[str, Any], of: str) -> list[Version]:
    return [Version.model_validate(item) for item in (preview.get("sound_versions") or {}).get(of) or []]


def _now(preview: dict[str, Any], of: str) -> Version:
    """What is heard at the moment, as a version."""
    if of == "music":
        music = preview.get("music")
        if not music:
            raise ValueError("This world has no music yet.")
        playing = Music.model_validate(music)
        take = [playing.take] if playing.take else []
        name = "Your recording" if take else "The studio's own"
        return Version(id="first", name=name, takes=take, volume=playing.volume,
                       piece=None if take else playing.piece)
    own = Own.model_validate((preview.get("sound") or {}).get(of) or {})
    return Version(id="first", name="Your recording" if own.takes else "The studio's own",
                   takes=own.takes, volume=own.volume, pitch=own.pitch)


def _with_now(preview: dict[str, Any], of: str) -> tuple[list[Version], Version]:
    """The versions with the one that is heard among them, as loud and as high as it is now."""
    known, now = versions_of(preview, of), _now(preview, of)
    for version in known:
        if version.heard_as() == now.heard_as():
            version.volume, version.pitch = now.volume, now.pitch
            return known, version
    if any(version.id == "first" for version in known):
        now.id = f"v{uuid.uuid4().hex[:10]}"
    return [*known, now], now


def _heard(preview: dict[str, Any], of: str, version: Version) -> dict[str, Any]:
    """The sounds or the music of a world once a version is the one that is heard."""
    if of == "music":
        take = version.takes[0] if version.takes else None
        return {"music": Music(piece="own" if take else version.piece, take=take, volume=version.volume).saved()}
    sound = dict(preview.get("sound") or {})
    sound[of] = Own(volume=version.volume, pitch=version.pitch, takes=version.takes,
                    set=(sound.get(of) or {}).get("set")).saved()
    return {"sound": {name: own for name, own in sound.items() if own != {"volume": 1, "pitch": 1}}}


def _put(preview: dict[str, Any], of: str, versions: list[Version]) -> dict[str, Any]:
    kept = {**(preview.get("sound_versions") or {}), of: [item.model_dump(exclude_none=True) for item in versions]}
    return {"sound_versions": {name: items for name, items in kept.items() if items}}


def add_version(preview: dict[str, Any], of: str, new: NewVersion) -> dict[str, Any]:
    """What a world keeps once an improved sound is the one that is heard. The one before stays in the list."""
    versions, before = _with_now(preview, of)
    if of == "music" and len(new.takes) != 1:
        raise ValueError("Music comes back as one file.")
    version = Version(**new.model_dump(), id=f"v{uuid.uuid4().hex[:10]}", made_from=before.id,
                      made=datetime.now(UTC).isoformat(timespec="seconds"))
    if any(version.heard_as() == other.heard_as() for other in versions):
        raise ValueError("This is the same as a version that you already have. Change the file, then bring it back.")
    if len(versions) >= MOST:
        raise ValueError(f"A sound keeps up to {MOST} versions. Take one away first.")
    return _put(preview, of, [*versions, version]) | _heard(preview, of, version)


def use_version(preview: dict[str, Any], of: str, which: str) -> dict[str, Any]:
    versions, _ = _with_now(preview, of)
    version = next((item for item in versions if item.id == which), None)
    if version is None:
        raise ValueError("This version is no longer in the list.")
    return _put(preview, of, versions) | _heard(preview, of, version)


def remove_version(preview: dict[str, Any], of: str, which: str) -> dict[str, Any]:
    versions, now = _with_now(preview, of)
    if which == "first":
        raise ValueError("The first version always stays.")
    if which == now.id:
        raise ValueError("This version is the one you hear. Choose another one first.")
    left = [item for item in versions if item.id != which]
    if len(left) == len(versions):
        raise ValueError("This version is no longer in the list.")
    # One alone is nothing to choose from.
    return _put(preview, of, left if len(left) > 1 else [])


def follow(before: dict[str, Any], of: str, takes: list[Take]) -> dict[str, Any]:
    """The versions once the recordings that are heard were cut anew. It's the same version as long as the files are."""
    versions, now = versions_of(before, of), _now(before, of)
    heard = next((item for item in versions if item.heard_as() == now.heard_as()), None)
    if heard is None or [take.file for take in heard.takes] != [take.file for take in takes]:
        return {}
    heard.takes = takes
    return _put(before, of, versions)


def without_file(preview: dict[str, Any], file: str) -> dict[str, Any]:
    """The sounds, music and versions of a world once a file is gone from it. What was heard with it goes back."""
    sound, music = plain_without_file(preview, file)
    kept: dict[str, Any] = {"sound": sound, "music": music, "sound_versions": {}}
    for of in preview.get("sound_versions") or {}:
        known = versions_of(preview, of)
        left = [item for item in known if all(take.file != file for take in item.takes)]
        heard = None if of == "music" and not preview.get("music") else _now(preview, of)
        if left and heard and any(take.file == file for take in heard.takes):
            kept |= _heard(kept, of, left[0])
        if len(left) > 1:
            kept["sound_versions"][of] = [item.model_dump(exclude_none=True) for item in left]
    return kept
