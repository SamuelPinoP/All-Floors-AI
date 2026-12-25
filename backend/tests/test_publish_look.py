"""Tests for scripts/publish_look.py, which keeps the pictures of the look and shows
them on a pull request (#180). It gets its input from the pull request's run."""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("publish_look", ROOT / "scripts" / "publish_look.py")
look = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(look)

JPEG = b"\xff\xd8\xff\xe0 picture"
COMMIT = "a" * 40


def _folder(tmp_path: Path, pictures: dict[str, dict], files: dict[str, bytes] | None = None) -> Path:
    folder = tmp_path / "pictures"
    folder.mkdir(exist_ok=True)
    (folder / "look-1.json").write_text(json.dumps({"pictures": pictures}), encoding="utf-8")
    for name, data in (files or {f"{name}.jpg": JPEG for name in pictures}).items():
        (folder / name).write_bytes(data)
    return folder


def test_only_real_pictures_with_known_names_are_read(tmp_path: Path) -> None:
    folder = _folder(
        tmp_path,
        {"neon-play": {"share": 0.5, "changed": True}, "../../x": {}, "a|b<img>": {},
         "canyon-edit": {"share": "<b>", "changed": "yes"}},
        {"neon-play.jpg": JPEG, "canyon-edit.jpg": b"<script>"},
    )
    pictures = look.read_pictures(folder)
    assert set(pictures) == {"neon-play", "canyon-edit"}
    assert pictures["neon-play"]["path"] and pictures["neon-play"]["share"] == 0.5
    assert pictures["canyon-edit"] == {"path": None, "share": None, "changed": False}


def test_the_comment_shows_changed_pictures_first(tmp_path: Path) -> None:
    pictures = look.read_pictures(_folder(tmp_path, {
        "village-edit": {"share": 0.001, "changed": False},
        "neon-play": {"share": 0.1, "changed": True},
        "alpine-play": {"share": 0.6, "changed": True},
        "screen-studio": {},
    }))
    text = look.comment(pictures, {"village-edit", "neon-play", "alpine-play"}, "https://pictures", COMMIT)
    assert text.startswith(look.MARKER) and "3 pictures need a look" in text
    order = ("Alpine, playing", "Neon, playing", "Studio screen", "<details>", "Village")
    places = [text.index(words) for words in order]
    assert places == sorted(places)
    assert "https://pictures/before-neon-play.jpg" in text and "before-screen-studio" not in text


def test_old_sets_are_dropped_and_a_pull_request_gets_before_and_after(tmp_path: Path) -> None:
    pictures = look.read_pictures(_folder(tmp_path, {"neon-play": {}}))
    branch = tmp_path / "branch"
    for number in range(look.KEEP_MAIN + 3):
        old = branch / "main" / f"2026-01-{number + 1:02d}-0000-aaaaaaa"
        old.mkdir(parents=True)
        (old / "neon-play.jpg").write_bytes(JPEG + str(number).encode())
    assert look.update(branch, pictures, COMMIT, pull=7) == {"neon-play"}
    assert (branch / "pull" / "7" / "before-neon-play.jpg").read_bytes() == JPEG + str(look.KEEP_MAIN + 2).encode()
    assert (branch / "pull" / "7" / "neon-play.jpg").read_bytes() == JPEG
    kept = sorted(path.name for path in (branch / "main").iterdir())
    assert len(kept) == look.KEEP_MAIN and kept[0].startswith("2026-01-04")


def test_the_branch_keeps_one_commit_and_every_set(tmp_path: Path) -> None:
    remote = tmp_path / "remote.git"
    subprocess.run(["git", "init", "--quiet", "--bare", str(remote)], check=True)
    pictures = look.read_pictures(_folder(tmp_path, {"neon-play": {}}))
    look.publish(str(remote), pictures, "b" * 40, pull=None)
    before, made = look.publish(str(remote), pictures, COMMIT, pull=9)
    assert before == {"neon-play"}

    def git(*args: str) -> list[str]:
        done = subprocess.run(["git", *args], cwd=remote, check=True, capture_output=True, text=True)
        return done.stdout.split()

    assert git("rev-list", look.BRANCH) == [made]
    files = git("ls-tree", "-r", "--name-only", look.BRANCH)
    assert "pull/9/neon-play.jpg" in files and "pull/9/before-neon-play.jpg" in files
    assert any(name.startswith("main/") and "bbbbbbb" in name for name in files)
