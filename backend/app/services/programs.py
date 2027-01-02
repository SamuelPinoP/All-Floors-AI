"""Programs on this PC that can take a sound, a model or a surface further (#448).

Only the ones that `frontend/src/studios/studios.json` suggests are looked for, in the places where Windows keeps
programs, and only they can be started. Whoever asks says which one by its name in that list, never by a path.
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

# The file that starts each of them: what Windows may know it as, where it usually lies, and how many files it opens
# at once. Ableton Live opens no sounds this way, so there the folder has to do.
PROGRAMS: dict[str, tuple[tuple[str, ...], tuple[str, ...], int]] = {
    "audacity": (("audacity.exe",), ("Audacity*/Audacity*.exe",), 64),
    "reaper": (("reaper.exe",), ("REAPER*/reaper.exe",), 1),
    "rx": ((), ("iZotope/RX* Audio Editor/**/iZotope RX*Audio Editor.exe",), 64),
    "blender": (("blender.exe",), ("Blender Foundation/Blender*/blender.exe",
                                  "Steam/steamapps/common/Blender/blender.exe"), 1),
    # The first picture of a surface is its color. The others lie beside it.
    "krita": (("krita.exe",), ("Krita*/bin/krita.exe",), 1),
}
# Blender opens no models from its command line. This file of the studio's own tells it how.
_BEFORE = {"blender": ("--python", str(Path(__file__).with_name("in_blender.py")), "--")}


def _known_to_windows(names: tuple[str, ...]) -> Iterator[Path]:
    """Where a program told Windows that it is (App Paths)."""
    if sys.platform != "win32":
        return
    import winreg

    for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        for name in names:
            try:
                key = rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}"
                yield Path(winreg.QueryValue(root, key).strip('"'))
            except OSError:
                continue


def _places() -> list[Path]:
    kept = (os.environ.get(name) for name in ("ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"))
    own = os.environ.get("LOCALAPPDATA")
    return [Path(place) for place in dict.fromkeys(kept) if place] + ([Path(own) / "Programs"] if own else [])


def find(program: str) -> Path | None:
    """The file that starts a program, or None when it isn't on this PC. The newest one counts among several."""
    if program not in PROGRAMS or sys.platform != "win32":
        return None
    names, usual, _ = PROGRAMS[program]
    for path in _known_to_windows(names):
        if path.suffix.lower() == ".exe" and path.is_file():
            return path
    found: list[Path] = []
    for place in _places():
        for pattern in usual:
            try:
                found += [path for path in place.glob(pattern) if path.is_file()]
            except OSError:
                continue
    return max(found, key=lambda path: path.stat().st_mtime, default=None)


def installed() -> list[str]:
    return [program for program in PROGRAMS if find(program)]


def start(program: str, files: list[Path]) -> bool:
    """Starts a program with the files that went out. False when it isn't here or Windows won't start it."""
    path = find(program)
    if path is None or not files:
        return False
    try:
        # It lives on by itself, also when the studio closes.
        subprocess.Popen([str(path), *_BEFORE.get(program, ()), *map(str, files[:PROGRAMS[program][2]])],
                         cwd=files[0].parent, close_fds=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except OSError:
        return False
