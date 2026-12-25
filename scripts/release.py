"""Check and publish a release from its version tag.

The version lives in one place: `__version__` in backend/app/__init__.py. The
app reports it, build_installer.py stamps it on the EXE files, and a tag must
match it. The release notes live in portfolio/release_notes/v<version>.md.

    python scripts/release.py version
    python scripts/release.py check [--tag v0.5.0]
    python scripts/release.py next --commit SHA
    python scripts/release.py prepare --version 0.5.1 --commit SHA
    python scripts/release.py publish --tag v0.5.0 --commit SHA --installer FILE

Every change to the app that passes CI on main becomes the next version by
itself: `next` says which one, or nothing when there is nothing new to publish,
and `prepare` writes that version and its notes into the checkout, never into
the repository.

`check` runs on every packaging build. `publish` runs only in the last job of
.github/workflows/portable-windows.yml, on the installer that run's build
tested. The release stays a draft until every file is attached, so nobody ever
finds a release without its installer.
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INSTALLER = "All-Floors-AI-Setup.exe"
VERSION = re.compile(r"(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*))?")
CI_WORKFLOW = "ci.yml"
# What the installed app is made of. A change to anything else needs no new version.
APP = ("backend/app", "backend/requirements.txt", "backend/requirements.lock.txt", "frontend", "packaging/windows",
       "scripts/build_portable.py", "scripts/build_installer.py", "start.ps1", "start.bat")
Command = Callable[[list[str]], str]
NOTES = """## All Floors AI {version}

**To install or update:** download **All-Floors-AI-Setup.exe** below and open it. Your worlds stay. An installed studio \
offers the update by itself.

### New since {before}

{new}

### Good to know

- Windows 11, 64-bit. GitHub built this version by itself, installed it and opened it on Windows. Nobody tried it by \
hand on a PC with a graphics card yet.
- The installer isn't signed. Windows may say it protected your PC: choose **More info**, then **Run anyway**.
- An older version has its installer on its own release page.
"""


def app_version(root: Path = ROOT) -> str:
    """Read `__version__` without importing the app and its dependencies."""
    source = root / "backend" / "app" / "__init__.py"
    for node in ast.parse(source.read_text(encoding="utf-8")).body:
        if isinstance(node, ast.Assign) and [getattr(t, "id", None) for t in node.targets] == ["__version__"]:
            version = ast.literal_eval(node.value)
            if not isinstance(version, str) or not VERSION.fullmatch(version):
                raise ValueError(f"{version!r} is not a version such as 0.5.0 or 0.6.0-preview.1.")
            return version
    raise ValueError(f"{source.name} does not set __version__.")


def file_version(version: str) -> str:
    """The four-number form Windows wants in a file's properties."""
    match = VERSION.fullmatch(version)
    if not match:
        raise ValueError(f"{version!r} is not a version.")
    numbers = re.findall(r"\d+", match.group(4) or "")
    return ".".join([*match.group(1, 2, 3), numbers[-1] if numbers else "0"])


def notes_path(version: str, root: Path = ROOT) -> Path:
    return root / "portfolio" / "release_notes" / f"v{version}.md"


def check(tag: str | None = None, root: Path = ROOT) -> str:
    version = app_version(root)
    if tag is not None and tag != f"v{version}":
        raise ValueError(f"The tag is {tag}, but the app says {version}. Tag the commit that sets the version.")
    notes = notes_path(version, root)
    if not notes.is_file() or not notes.read_text(encoding="utf-8").strip():
        raise FileNotFoundError(f"Write the release notes in {notes.relative_to(root).as_posix()}.")
    return version


def numbers(version: str) -> tuple[int, int, int]:
    match = VERSION.fullmatch(version)
    if not match:
        raise ValueError(f"{version!r} is not a version.")
    return int(match[1]), int(match[2]), int(match[3])


def newest_release(command: Command) -> str:
    return command(["gh", "api", "repos/{owner}/{repo}/releases/latest", "--jq", ".tag_name"])


def app_changed(before: str, after: str, command: Command) -> bool:
    """Whether the app itself differs. Tests of the studio are not in the app."""
    files = command(["git", "diff", "--name-only", "--no-renames", before, after, "--", *APP]).splitlines()
    return any(".test." not in file for file in files)


def next_version(commit: str, command: Command, root: Path = ROOT) -> str | None:
    """The version to publish this commit of main as, or None when there is nothing to publish."""
    if command(["gh", "api", "repos/{owner}/{repo}/commits/main", "--jq", ".sha"]) != commit:
        return None  # main moved on: its newest commit gets the release
    latest = newest_release(command)
    if not app_changed(latest, commit, command):
        return None
    written = app_version(root)
    if "-" in written:
        raise ValueError(f"{written} is a preview. Tag it by hand.")
    if numbers(written) > numbers(latest.removeprefix("v")):
        return written  # somebody chose the version and wrote its notes
    tags = [tag for tag in command(["git", "tag", "--list", "v*"]).splitlines() if re.fullmatch(r"v\d+\.\d+\.\d+", tag)]
    major, minor, patch = max(numbers(tag.removeprefix("v")) for tag in [latest, *tags])
    return f"{major}.{minor}.{patch + 1}"


def whats_new(latest: str, commit: str, command: Command) -> list[str]:
    """The titles of the pull requests that changed the app since the last release, newest first."""
    lines = []
    for merge in command(["git", "rev-list", "--first-parent", f"{latest}..{commit}"]).splitlines():
        if not app_changed(f"{merge}^1", merge, command):
            continue
        subject, _, body = command(["git", "show", "--no-patch", "--format=%s%n%b", merge]).partition("\n")
        number = re.match(r"Merge pull request #(\d+)", subject)
        title = body.strip().splitlines()[0] if number and body.strip() else subject
        # Without the @, so a title never notifies anybody.
        lines.append(f"- {title.replace('@', '')}{f' (#{number[1]})' if number else ''}")
    return lines


def prepare(version: str, commit: str, command: Command, root: Path = ROOT) -> None:
    """Write a version and its notes into this checkout, for the build and for the release."""
    if app_version(root) == version:
        return
    latest = newest_release(command)
    source = root / "backend" / "app" / "__init__.py"
    text, changed = re.subn(r'^__version__ = ".*"$', f'__version__ = "{version}"', source.read_text(encoding="utf-8"),
                            flags=re.MULTILINE)
    if changed != 1:
        raise ValueError(f"{source.name} does not set __version__ on a line of its own.")
    source.write_text(text, encoding="utf-8", newline="\n")
    new = "\n".join(whats_new(latest, commit, command)) or "- Small fixes."
    notes_path(version, root).write_text(NOTES.format(version=version, before=latest.removeprefix("v"), new=new),
                                         encoding="utf-8", newline="\n")


def run_command(args: list[str]) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


def wait_for_ci(commit: str, command: Command, sleep: Callable[[float], None] = time.sleep, attempts: int = 60) -> None:
    """The tagged commit must have passed CI on main. A run still going gets 30 minutes."""
    for attempt in range(attempts):
        runs = json.loads(command([
            "gh", "api", "-X", "GET", f"repos/{{owner}}/{{repo}}/actions/workflows/{CI_WORKFLOW}/runs",
            "-f", f"head_sha={commit}", "-f", "event=push", "-f", "branch=main",
        ]))["workflow_runs"]
        if any(run["conclusion"] == "success" for run in runs):
            return
        if runs and all(run["status"] == "completed" for run in runs):
            raise RuntimeError("CI did not pass on the tagged commit.")
        if attempt + 1 < attempts:
            sleep(30)
    raise RuntimeError("No finished CI run on main was found for the tagged commit.")


def release_body(notes: str, commit: str, digest: str) -> str:
    return (f"{notes.strip()}\n\n---\n\nBuilt and tested by GitHub Actions from commit {commit}.\n\n"
            f"SHA-256 of `{INSTALLER}`: `{digest}`\n")


def publish(tag: str, commit: str, installer: Path, directory: Path, command: Command = run_command,
            root: Path = ROOT, sleep: Callable[[float], None] = time.sleep) -> None:
    version = check(tag, root)
    if installer.name != INSTALLER or not installer.is_file():
        raise FileNotFoundError(f"The tested build did not contain {INSTALLER}.")
    wait_for_ci(commit, command, sleep)
    digest = hashlib.sha256(installer.read_bytes()).hexdigest()
    checksum = directory / f"{INSTALLER}.sha256"
    checksum.write_text(f"{digest}  {INSTALLER}\n", encoding="utf-8", newline="\n")
    body = directory / "notes.md"
    body.write_text(release_body(notes_path(version, root).read_text(encoding="utf-8"), commit, digest),
                    encoding="utf-8", newline="\n")
    preview = "-" in version
    # `gh release create` keeps the release a draft until both files are attached.
    # It fails when the tag already has a release: a published file is never replaced.
    # A version that GitHub made by itself has no tag yet: the release puts it on the tested commit.
    command(["gh", "release", "create", tag, str(installer), str(checksum), "--target", commit,
             "--title", f"All Floors AI {version}", "--notes-file", str(body),
             "--prerelease" if preview else "--latest"])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("version", help="Print the version.")
    checking = commands.add_parser("check", help="Check the version, its tag and its notes.")
    checking.add_argument("--tag")
    following = commands.add_parser("next", help="Say which version this commit of main becomes, if any.")
    following.add_argument("--commit", required=True)
    preparing = commands.add_parser("prepare", help="Write a version and its notes into this checkout.")
    preparing.add_argument("--version", required=True)
    preparing.add_argument("--commit", required=True)
    publishing = commands.add_parser("publish", help="Publish the release (last job only).")
    publishing.add_argument("--tag", required=True)
    publishing.add_argument("--commit", required=True)
    publishing.add_argument("--installer", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.action == "version":
            print(app_version())
        elif args.action == "check":
            print(f"Version {check(args.tag)} is ready: its notes exist{' and the tag matches' if args.tag else ''}.")
        elif args.action == "next":
            print(next_version(args.commit, run_command) or "")
        elif args.action == "prepare":
            prepare(args.version, args.commit, run_command)
            print(f"Prepared {app_version()}.")
        else:
            with tempfile.TemporaryDirectory(prefix="all-floors-release-") as temporary:
                publish(args.tag, args.commit, args.installer, Path(temporary))
            print(f"Published {args.tag}.")
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        detail = (getattr(error, "stderr", None) or "").strip()
        print(f"Release {args.action} failed: {error} {detail}".rstrip(), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
