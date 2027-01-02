"""Things on their way to another program and back (#445).

What somebody wants to improve elsewhere lies in a folder of its own under `data/further`, as plain files. Beside each
folder a small record says what they are, so that they find their way back into the world a week later. The record and
the folder are on this PC only: they belong to no world file.
"""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import sys
import uuid
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services import own_models, own_pictures, programs
from app.services.own_sounds import MAX_BYTES, TOO_LARGE, kind_of

PLACE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*-[0-9a-f]{8}$")
# A picture is called what game engines and paint programs look for: T_Red_brick_BaseColor.png.
NAME = (r"^([a-z0-9]+(-[a-z0-9]+)*\.(wav|glb)"
        r"|T_[A-Za-z0-9]+(_[A-Za-z0-9]+)*_(BaseColor|Normal|Roughness|Metallic|AO|Opacity|Preview)\.png)$")
README = "Read me.txt"
MOST_FILES = 200


class Sent(BaseModel):
    """One file that goes out."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(pattern=NAME, max_length=80)
    # Which of a sound's recordings it is, when there are several.
    heard: str | None = Field(default=None, pattern=r"^[a-z]+(-[a-z]+)*$", max_length=30)
    # How loud it is by itself, so that what comes back can be made as loud as this.
    loud: float = Field(default=0, ge=0, le=10, allow_inf_nan=False)
    sha: str = Field(default="", max_length=64)


class NewHandover(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project: str = Field(min_length=1, max_length=80)
    # The name of a sound, "music", "model" or "surface".
    of: str = Field(pattern=r"^[a-z]+(-[a-z]+)*$", max_length=40)
    # The object in the world that a model or a surface belongs to, and which part of it a surface covers.
    thing: str | None = Field(default=None, min_length=1, max_length=80)
    part: Literal["walls", "roof", "ground"] | None = None
    # What people call it, such as "Doors".
    label: str = Field(min_length=1, max_length=80)
    program: str = Field(default="", max_length=60)
    files: list[Sent] = Field(min_length=1, max_length=64)


class Handover(NewHandover):
    id: str = Field(pattern=PLACE.pattern)
    made: str = Field(max_length=40)
    # The program that the studio started with these files.
    started: str | None = Field(default=None, max_length=20)


class Gone(LookupError):
    """The folder isn't there any more."""


def _record(root: Path, place: str) -> Path:
    return root / f"{place}.json"


def _read(root: Path, place: str) -> Handover:
    if not PLACE.match(place):
        raise Gone(place)
    try:
        return Handover.model_validate_json(_record(root, place).read_bytes())
    except (OSError, ValidationError) as error:
        raise Gone(place) from error


def _write(root: Path, handover: Handover) -> None:
    partial = root / f"{handover.id}.{uuid.uuid4().hex}.part"
    partial.write_text(handover.model_dump_json(), encoding="utf-8")
    partial.replace(_record(root, handover.id))


def _kind(name: str, head: bytes) -> str | None:
    """What a file is by its first bytes, as far as it can come back in place of one with this name."""
    if name.endswith(".glb"):
        return "glb" if head[:4] == b"glTF" else None
    if name.endswith(".png"):
        return own_pictures.kind_of(head)
    return kind_of(head)


# What a file of each kind of thing ends in. All others are sounds.
_ENDS = {"model": ".glb", "surface": ".png"}


def _what_to_do(handover: Handover) -> str:
    if handover.of == "model":
        return "\r\n".join([
            f"{handover.label}, from All Floors AI", "",
            f"1. Open or import {handover.files[0].name} in {handover.program or 'the program you like'}.",
            "2. Change it as you like. It has its real size in metres, and stands on the ground at zero.",
            "3. Export it as GLB into this folder, under the same name. A project of the program can't be shown.",
            "4. Go back to All Floors AI and press Bring it back. The first one is kept beside the new one.", "",
        ])
    if handover.of == "surface":
        return "\r\n".join([
            f"{handover.label}, a surface from All Floors AI", "",
            f"1. Open the pictures in {handover.program or 'the program you like'}. What each one is stands at the "
            "end of its name.",
            "2. Change what you want to. Pictures you don't change stay as they are.",
            "3. Save them as PNG or JPG into this folder, under the same names, up to "
            f"{own_pictures.MAX_SIDE} pixels on each side.",
            "4. Go back to All Floors AI and press Use it. The first surface is a press away.", "",
            "Each picture goes on at its other side, left to right and top to bottom. Keep its edges meeting.",
            "In the picture of the bumps (Normal) green points up, as in OpenGL, Blender, Unity and Godot.",
            "Unreal and DirectX want it down. Coming back, either way is understood.",
            "The preview only shows how it looks in the light. It doesn't come back.", "",
        ])
    name, several = handover.files[0].name, len(handover.files) > 1
    return "\r\n".join([
        f"{handover.label}, from All Floors AI", "",
        f"1. Open {'the sounds' if several else name} in {handover.program or 'the program you like'}.",
        "2. Improve what you want to. Files you don't change stay as they are."
        if several else "2. Improve it as you like.",
        "3. Export it as WAV or FLAC into this folder, under the same name. A project of the program can't be heard.",
        "4. Go back to All Floors AI and press Bring it back. The first one is kept beside the new one.", "",
        "The volume isn't in these files, so they may be softer or louder here than in your world.", "",
    ])


def start(root: Path, new: NewHandover) -> Handover:
    if len({item.name for item in new.files}) != len(new.files):
        raise ValueError("Two files have the same name.")
    handover = Handover(**new.model_dump(), id=f"{new.of}-{uuid.uuid4().hex[:8]}",
                        made=datetime.now(UTC).isoformat(timespec="seconds"))
    folder = root / handover.id
    folder.mkdir(parents=True)
    (folder / README).write_text(_what_to_do(handover), encoding="utf-8", newline="")
    _write(root, handover)
    return handover


def put(root: Path, place: str, name: str, raw: bytes) -> None:
    """Writes one of the files that were announced."""
    handover = _read(root, place)
    item = next((item for item in handover.files if item.name == name), None)
    if item is None or item.sha:
        raise ValueError("This file doesn't belong here.")
    if _kind(name, raw[:16]) != name.rpartition(".")[2]:
        raise ValueError("Only sounds, models and surfaces go out this way.")
    (root / place / name).write_bytes(raw)
    item.sha = hashlib.sha256(raw).hexdigest()
    _write(root, handover)


def _inside(folder: Path) -> list[Path]:
    """The plain files of a folder. What leads elsewhere is left out."""
    try:
        return sorted(path for path in folder.iterdir() if path.is_file() and not path.is_symlink())[:MOST_FILES]
    except OSError as error:
        raise Gone(folder.name) from error


def look(root: Path, place: str) -> dict[str, Any]:
    """What lies in a folder now: which files changed, which are new, and which can't be heard."""
    handover, files, others = _read(root, place), [], []
    sent = {item.name: item.sha for item in handover.files}
    for path in _inside(root / place):
        if path.name == README:
            continue
        with path.open("rb") as file:
            if _kind(_ENDS.get(handover.of, ""), file.read(16)) is None:
                if handover.started == "blender" and re.search(r"\.blend\d?$", path.name):
                    # Blender writes the model beside its own project whenever that is saved.
                    continue
                others.append(path.name)
                continue
            file.seek(0)
            same = sent.get(path.name) == hashlib.file_digest(file, "sha256").hexdigest()
        state = "same" if same else "changed" if path.name in sent else "new"
        files.append({"name": path.name, "state": state, "bytes": path.stat().st_size})
    about = handover.model_dump(exclude_none=True)
    for item in about["files"]:
        item.pop("sha", None)
    return {**about, "folder": str(root / place), "found": files, "others": others}


def of_project(root: Path, project: str) -> list[dict[str, Any]]:
    """Everything of a world that went out, the newest first."""
    found = []
    for path in root.glob("*.json") if root.is_dir() else ():
        try:
            handover = _read(root, path.stem)
            if handover.project == project:
                found.append(look(root, handover.id))
        except Gone:
            continue
    return sorted(found, key=lambda item: item["made"], reverse=True)


def content(root: Path, place: str, name: str) -> bytes:
    """A file that came back. Only one that lies in the folder itself."""
    limits = {"model": own_models, "surface": own_pictures}.get(_read(root, place).of)
    path = next((path for path in _inside(root / place) if path.name == name), None)
    if path is None:
        raise Gone(name)
    if path.stat().st_size > (limits.MAX_BYTES if limits else MAX_BYTES):
        raise ValueError(limits.TOO_LARGE if limits else TOO_LARGE)
    return path.read_bytes()


def end(root: Path, place: str) -> None:
    """Forgets what went out, once it is back or nobody wants it. What somebody made in the folder is never deleted."""
    handover, folder = _read(root, place), root / place
    sent = {item.name: item.sha for item in handover.files}
    with suppress(OSError, Gone):
        for path in _inside(folder):
            if path.name == README or (
                    path.name in sent and hashlib.sha256(path.read_bytes()).hexdigest() == sent[path.name]):
                path.unlink()
        # Only an empty folder goes.
        folder.rmdir()
    _record(root, place).unlink(missing_ok=True)


def start_in(root: Path, place: str, program: str) -> bool:
    """Opens what went out in one of the programs that the studio knows. False when that can't be done here."""
    handover, there = _read(root, place), {path.name: path for path in _inside(root / place)}
    if not programs.start(program, [there[item.name] for item in handover.files if item.name in there]):
        return False
    handover.started = program
    _write(root, handover)
    return True


def show(root: Path, place: str) -> bool:
    """Opens the folder in the file window of this PC. False when there is none."""
    _read(root, place)
    folder = root / place
    if not folder.is_dir():
        raise Gone(place)
    try:
        if sys.platform == "win32":
            os.startfile(folder)  # noqa: S606
            return True
        opener = shutil.which("open" if sys.platform == "darwin" else "xdg-open")
        if opener is None:
            return False
        done = subprocess.run([opener, str(folder)], check=False, timeout=10,
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return done.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False
