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
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, get_args

from app.services.music import Piece
from app.services import own_pictures
from app.services.own_sounds import heard_in
from app.services.parts import Voice
from app.services.sound_mix import left_out

FORMAT = "all-floors-game"
VERSION = 1
PLAYER = ("game.js", "game.css", "LICENSES.txt")
# Only for worlds in which something can fall: the library is bigger than the rest of the player.
PHYSICS = ("physics.js", "PHYSICS LICENSE.txt")
# The window around a game that is a Windows app (packaging/windows/game). Only the installed studio has it.
WINDOWS = ("WebView2Loader.dll", "WebView2 LICENSE.txt", "WebView2 notice.txt")
# What the studio knows about a world and a player never sees.
STUDIO_ONLY = {"stats", "stage_ms", "total_ms", "assets", "atmosphere_presets", "generator", "source", "views"}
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
READ_ME_WINDOWS = """{title}
{line}

To play, unzip this folder and double-click "{program}". It needs Windows 11, or
Windows 10 with Microsoft Edge WebView2. There is no installation and it needs no
internet. F11 fills the screen.

The program isn't signed. Windows may stop it the first time and say that it
protected your PC. If you trust who sent you this game, choose "More info" and
"Run anyway". You can also play in a web browser: open the folder "game" and
double-click index.html.

The world was made with All Floors AI. LICENSES.txt and the folder "windows",
both in "game", list the free software inside.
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
    # The game is won when everything is picked up.
    collect: bool = False
    # A program with a window of its own, in place of a page for a browser.
    windows: bool = False
    # The files its people are made from, or None for every file there is.
    people: list[str] | None = None
    # The finished models it shows, such as rocks/river_stone_a.glb, or None for all of them.
    models: list[str] | None = None
    # Where the sounds are kept that people brought.
    own_sounds: Path | None = None
    # Where the models are kept that people brought.
    own_models: Path | None = None
    # Where the large pictures of surfaces are kept.
    own_pictures: Path | None = None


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
    if options.collect and not any((item.get("parts") or {}).get("item") for item in objects):
        raise ValueError("Nothing in this world can be picked up. Choose something else to do.")
    world = _without(preview, STUDIO_ONLY)
    world["terrain"] = _without(terrain, STUDIO_ONLY_TERRAIN)
    world["objects"] = [_without(item, STUDIO_ONLY_OBJECT) for item in objects]
    if options.own_pictures and own_pictures.pictures_in(world):
        world |= {key: own_pictures.written_out(world[key], options.own_pictures)
                  for key in ("objects", "terrain_material") if world.get(key)}
    world["stats"] = {"object_count": len(objects)}
    return {"format": FORMAT, "version": VERSION, "id": project["id"], "title": options.title,
            "author": options.author, "about": options.about, "goal": options.goal, "collect": options.collect,
            "preview": world}


def program_name(title: str) -> str:
    """A title as a file name that Windows takes."""
    name = " ".join(re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", title).split()).rstrip(". ")
    reserved = re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", name)
    return f"{'Game ' if reserved else ''}{name or 'Game'}.exe"


def makes_windows_apps(player: Path) -> bool:
    return all((player.parent / "game-windows" / name).is_file() for name in ("Game.exe", *WINDOWS))


def files_script(
    shelf: str, folder: Path, names: list[str] | None, kinds: tuple[str, ...] = (), own: Path | None = None,
) -> str:
    """Files as one script, because a page opened from the disk may not read files beside it.

    `own` is where the files are that people brought, which a world names as own/<file>.
    """
    paths = [folder / name for name in names] if names is not None else [
        path for path in folder.rglob("*.*") if path.suffix in kinds]
    files = {path.relative_to(folder).as_posix(): base64.b64encode(
                 (own / path.name if own and path.parent == folder / "own" else path).read_bytes()).decode("ascii")
             for path in sorted(set(paths))}
    return f"window.{shelf} = {json.dumps(files, separators=(',', ':'))};\n"


def sounds_in(preview: dict[str, Any], folder: Path) -> list[str]:
    """The sounds a game takes along: every one that weather, people or a rule may need, those of a fight only
    where somebody can cast a spell or has an enemy, and the one piece of music that plays."""
    foes = [foe for item in preview["objects"] if (foe := (item.get("parts") or {}).get("foe")) is not None]
    casts = preview.get("spells") or any(
        attack["how"] == "cast" for foe in foes for attack in foe.get("attacks") or [])
    # Rocks and a ghost ship sound like the steps and blows of a golem.
    parts = [part for spell in preview.get("spells") or [] for part in (spell, *(spell.get("more") or []))]
    does = [effect for part in parts for effect in part.get("does") or []]
    # So does somebody who comes, or goes somewhere, in a rush of air.
    heavy = any(part.get("element") in ("stone", "ghost") for part in parts) or any(
        effect["what"] in ("push", "pull", "summon", "jump") for effect in does)
    helpers = [effect["helper"] for effect in does if effect.get("helper")]
    # Every kind of creature has a voice of its own.
    voices = {one.get("voice") for one in (*foes, *helpers)}
    silent = tuple(f"{voice}-" for voice in get_args(Voice) if voice not in voices | {"stone", "glass", "none"})
    shoots = any(attack.get("thrown") == "arrow" for foe in foes for attack in foe.get("attacks") or []) or any(
        helper.get("fights") == "arrows" for helper in helpers)
    needless = silent + (() if shoots else ("arrow-",)) + (() if casts else ("ice-", "fire-", "bolt-"))
    needless += () if foes or heavy else ("golem-",)
    piece, unheard = (preview.get("music") or {}).get("piece"), left_out(preview.get("sound") or {})
    names = [path.name for path in folder.glob("*.mp3")
             if not path.name.startswith(needless) and path.name not in unheard]
    return names + ([f"music/{piece}.mp3"] if piece in get_args(Piece) else [])


def export_game(project: dict[str, Any], options: GameOptions, player: Path, picture: bytes | None) -> bytes:
    """Zip the player, the world and a page. index.html is at the top, where game sites look for it.

    A Windows app has the program there instead, and the same page in the folder "game".
    """
    if options.windows and not makes_windows_apps(player):
        raise PlayerMissing("Only the installed studio can make Windows apps. Make a game for the browser here.")
    world = json.dumps(game_file(project, options), separators=(",", ":"))
    try:
        page = (player / "page.html").read_text(encoding="utf-8")
        falls = any((item.get("parts") or {}).get("body") for item in project["preview"]["objects"])
        files = {name: (player / name).read_bytes() for name in PLAYER + (PHYSICS if falls else ())}
        sounds = player.parent / "sounds"
        # A recording that got lost is silent, and the rest of the game plays.
        own = [f"own/{name}" for name in sorted(heard_in(project["preview"]))
               if options.own_sounds and (options.own_sounds / name).is_file()]
        scripts = {
            "people.js": files_script(
                "ALL_FLOORS_PEOPLE", player.parent / "people", options.people, (".bin", ".webp")),
            "models.js": files_script(
                "ALL_FLOORS_MODELS", player.parent / "models", options.models, (".glb",), options.own_models),
            "sounds.js": files_script("ALL_FLOORS_SOUNDS", sounds, sounds_in(project["preview"], sounds) + own,
                                      own=options.own_sounds),
        }
        files["PEOPLE LICENSE.txt"] = (player.parent / "people" / "LICENSE.txt").read_bytes()
    except FileNotFoundError as exc:
        raise PlayerMissing("This studio was built without the game player. Run setup again, then try once more."
                            ) from exc
    words = {"title": options.title, "description": options.about or f"{options.title}, a world to explore."}
    for name, value in words.items():
        page = page.replace("{{" + name + "}}", html.escape(value))
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        folder = "game/" if options.windows else ""
        archive.writestr(f"{folder}index.html", page)
        for name, content in files.items():
            archive.writestr(folder + name, content)
        archive.writestr(f"{folder}world.js", f"window.ALL_FLOORS_GAME = {world};\n")
        for name, content in scripts.items():
            archive.writestr(folder + name, content)
        archive.writestr(f"{folder}picture.jpg", picture or NO_PICTURE, zipfile.ZIP_STORED)
        read_me = {"title": options.title, "line": "=" * len(options.title)}
        if options.windows:
            program, window = program_name(options.title), player.parent / "game-windows"
            archive.write(window / "Game.exe", program)
            for name in WINDOWS:
                archive.write(window / name, f"game/windows/{name}")
            # Which folder keeps the saves, and the title of the window.
            archive.writestr("game/windows/game.txt", f"{project['id']}\n{' '.join(options.title.split())}\n")
            archive.writestr("READ ME.txt", READ_ME_WINDOWS.format(**read_me, program=program))
        else:
            archive.writestr("READ ME.txt", READ_ME.format(**read_me))
    return result.getvalue()
