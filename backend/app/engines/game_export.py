"""A world as a finished game: a folder that plays in a browser, from the disk or from any web page.

The player is part of the studio's build (`frontend/src/game`, `frontend/vite.game.config.js`). This module
puts one world beside it. The world is a script and not a data file, because a browser may not read files
that lie beside a page opened from the disk.
"""

from __future__ import annotations

import base64
import html
import io
import json
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

FORMAT = "all-floors-game"
VERSION = 1
PLAYER = ("game.js", "game.css", "LICENSES.txt")
# What the studio knows about a world and a player never sees.
STUDIO_ONLY = {"stats", "stage_ms", "total_ms", "assets", "atmosphere_presets", "generator", "source"}
STUDIO_ONLY_TERRAIN = {"engine", "erosion", "hydrology"}
STUDIO_ONLY_OBJECT = {"detail", "library_asset_id", "group_id", "group_name"}
# One grey pixel, for a world the studio has not taken a picture of yet.
NO_PICTURE = base64.b64decode(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgy"
    "PC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwBn/9k="
)

READ_ME = """{title}
{line}

To play, unzip this folder and double-click index.html. It opens in your web browser
and needs no internet and no installation.

To share it, send the ZIP to a friend, or put it on a site that hosts browser games.
On itch.io, choose "HTML" as the kind of project and upload the ZIP as it is.

The world was made with All Floors AI. LICENSES.txt lists the free software inside.
"""


class PlayerMissing(RuntimeError):
    """The studio was built without the game player."""


@dataclass(frozen=True)
class GameOptions:
    title: str
    author: str = ""
    about: str = ""
    # The object a player has to find, by its id.
    goal: str | None = None
    # Files of the studio's `people` folder.
    people: list[str] = field(default_factory=list)


def _without(item: dict[str, Any], names: set[str]) -> dict[str, Any]:
    return {key: value for key, value in item.items() if key not in names}


def game_file(project: dict[str, Any], options: GameOptions) -> dict[str, Any]:
    """What the player reads: the world as it is drawn, with no prompt, chat or history."""
    preview = project.get("preview") or {}
    terrain = preview.get("terrain") or {}
    size = int(terrain.get("resolution") or 0)
    if size < 3 or len(terrain.get("heights") or []) != size * size:
        raise ValueError("Make a world first, then turn it into a game.")
    objects = preview.get("objects") or []
    if options.goal is not None and not any(item.get("id") == options.goal for item in objects):
        raise ValueError("The thing to find isn't in this world any more. Pick another one.")
    world = _without(preview, STUDIO_ONLY)
    world["terrain"] = _without(terrain, STUDIO_ONLY_TERRAIN)
    world["objects"] = [_without(item, STUDIO_ONLY_OBJECT) for item in objects]
    world["stats"] = {"object_count": len(objects)}
    return {"format": FORMAT, "version": VERSION, "id": project["id"], "title": options.title,
            "author": options.author, "about": options.about, "goal": options.goal, "preview": world}


def export_game(project: dict[str, Any], options: GameOptions, player: Path, picture: bytes | None) -> bytes:
    """Zip the player, the world and a page. index.html is at the top, where game sites look for it."""
    world = json.dumps(game_file(project, options), separators=(",", ":"))
    try:
        page = (player / "page.html").read_text(encoding="utf-8")
        files = {name: (player / name).read_bytes() for name in PLAYER}
        folder = player.parent / "people"
        people = {name: base64.b64encode((folder / name).read_bytes()).decode("ascii") for name in options.people}
        if people:
            files["LICENSES.txt"] += b"\n" + b"-" * 72 + b"\n\n" + (folder / "LICENSE.txt").read_bytes()
    except FileNotFoundError as exc:
        raise PlayerMissing("This studio was built without the game player. Run setup again, then try once more."
                            ) from exc
    words = {"title": options.title, "description": options.about or f"{options.title}, a world to explore."}
    for name, value in words.items():
        page = page.replace("{{" + name + "}}", html.escape(value))
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("index.html", page)
        for name, content in files.items():
            archive.writestr(name, content)
        archive.writestr("world.js", f"window.ALL_FLOORS_GAME = {world};\n")
        archive.writestr("people.js", f"window.ALL_FLOORS_PEOPLE = {json.dumps(people)};\n")
        archive.writestr("picture.jpg", picture or NO_PICTURE, zipfile.ZIP_STORED)
        archive.writestr("READ ME.txt", READ_ME.format(title=options.title, line="=" * len(options.title)))
    return result.getvalue()
