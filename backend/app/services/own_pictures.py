"""Pictures of surfaces that come back from another program, as files (#450).

Small pictures live in a world as they are. One from a paint program is as large as the program made it, so it is kept
beside the database and named after its content, like the sounds and models that people bring. A world only names it.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import struct
import uuid
from pathlib import Path
from typing import Any

MAX_BYTES = 40_000_000
MAX_SIDE = 4096
TOO_LARGE = f"Choose a picture up to {MAX_BYTES // 1_000_000} MB."
MEDIA = {"png": "image/png", "jpg": "image/jpeg"}
NAME = re.compile(rf"^p[0-9a-f]{{24}}\.({'|'.join(MEDIA)})$")
_INSIDE = re.compile(rf'"(p[0-9a-f]{{24}}\.(?:{"|".join(MEDIA)}))"')


def kind_of(head: bytes) -> str | None:
    """How a picture is packed, read from how its file begins, or None when the studio can't read it."""
    return "png" if head[:8] == b"\x89PNG\r\n\x1a\n" else "jpg" if head[:3] == b"\xff\xd8\xff" else None


def _sides(raw: bytes) -> tuple[int, int] | None:
    """How wide and high a picture is, without opening all of it."""
    if kind_of(raw) == "png":
        return struct.unpack(">II", raw[16:24]) if len(raw) > 24 and raw[12:16] == b"IHDR" else None
    at = 2
    while at + 9 < len(raw) and raw[at] == 0xFF:
        mark, length = raw[at + 1], int.from_bytes(raw[at + 2:at + 4], "big")
        # The sizes stand where the picture itself is announced.
        if 0xC0 <= mark <= 0xCF and mark not in (0xC4, 0xC8, 0xCC):
            high, wide = struct.unpack(">HH", raw[at + 5:at + 9])
            return wide, high
        at += 2 + length
    return None


def name_of(raw: bytes) -> str:
    """The name of a picture. Says what to choose instead when the studio can't use it."""
    if len(raw) > MAX_BYTES:
        raise ValueError(TOO_LARGE)
    kind = kind_of(raw)
    if kind is None:
        raise ValueError("Choose a PNG or JPG picture.")
    sides = _sides(raw)
    if sides is None or not all(sides):
        raise ValueError("This picture is damaged. Save it again.")
    if max(sides) > MAX_SIDE:
        raise ValueError(f"Pictures can be up to {MAX_SIDE} pixels on each side.")
    return f"p{hashlib.sha256(raw).hexdigest()[:24]}.{kind}"


def keep(folder: Path, raw: bytes) -> str:
    """Puts a picture with the others and says its name."""
    name = name_of(raw)
    target = folder / name
    if not target.is_file():
        folder.mkdir(parents=True, exist_ok=True)
        # Nobody may see it half written.
        partial = folder / f"{name}.{uuid.uuid4().hex}.part"
        partial.write_bytes(raw)
        partial.replace(target)
    return name


def path_of(folder: Path, name: str) -> Path | None:
    """The file of a picture, for a name that can be one."""
    return folder / name if NAME.match(name) else None


def written_out(value: Any, folder: Path) -> Any:
    """The same surfaces with their pictures inside them, for a game. Lost ones are left out."""
    if isinstance(value, list):
        return [written_out(each, folder) for each in value]
    if not isinstance(value, dict):
        return value
    if not isinstance(maps := value.get("maps"), dict):
        return {key: written_out(each, folder) for key, each in value.items()}
    inside = {}
    for channel, picture in maps.items():
        path = path_of(folder, picture) if isinstance(picture, str) else None
        if path is None:
            inside[channel] = picture
        elif path.is_file():
            packed = base64.b64encode(path.read_bytes()).decode("ascii")
            inside[channel] = f"data:{MEDIA[path.suffix[1:]]};base64,{packed}"
    return value | {"maps": inside}


def pictures_in(preview: dict[str, Any] | None) -> set[str]:
    """The files that the surfaces of a world name."""
    rest = {key: value for key, value in (preview or {}).items() if key != "terrain"}
    return set(_INSIDE.findall(json.dumps(rest)))
