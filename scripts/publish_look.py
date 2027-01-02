"""Keep the pictures from scripts/capture_look.py and show them on the pull request.

The pictures live on the `look` branch, which holds nothing else and has a
single commit that is replaced each time, so old pictures don't pile up in
every clone:

- `main/<date>-<commit>/` for the newest changes on `main` that touched the look;
- `pull/<number>/` for the newest pull requests, before and after.

On a pull request it also writes one comment, updated on every push, with the
pictures that changed first. CI runs the copy of this file on `main`, never the
pull request's, because this step can write to the repository. What it gets from
the pull request's run is data: known file names, JPEG files and numbers.

Usage (in GitHub Actions):
    python scripts/publish_look.py --pictures DIR --commit SHA [--pull NUMBER]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

BRANCH = "look"
KEEP_MAIN = 20
KEEP_PULLS = 15
MARKER = "<!-- look -->"
NAME = re.compile(r"[a-z]+(?:-[a-z]+)*")
MAX_PICTURES = 40
MAX_BYTES = 2_000_000
BOT = "41898282+github-actions[bot]@users.noreply.github.com"


def read_pictures(folder: Path) -> dict[str, dict]:
    """The pictures that are what they say they are, with the numbers about them."""
    listed: dict[str, dict] = {}
    for part in sorted(folder.glob("look-*.json")):
        listed.update(json.loads(part.read_text(encoding="utf-8")).get("pictures", {}))
    pictures = {}
    for name, entry in list(listed.items())[:MAX_PICTURES]:
        if not NAME.fullmatch(name) or not isinstance(entry, dict):
            continue
        path = folder / f"{name}.jpg"
        real = path.is_file() and not path.is_symlink() and path.stat().st_size <= MAX_BYTES
        taken = real and path.read_bytes()[:3] == b"\xff\xd8\xff"
        share = entry.get("share")
        number = isinstance(share, (int, float)) and not isinstance(share, bool) and 0 <= share <= 1
        pictures[name] = {
            "path": path if taken else None,
            "share": float(share) if number else None,
            "changed": entry.get("changed") is True,
        }
    return pictures


def title(name: str) -> str:
    if name.startswith("screen-"):
        return name.removeprefix("screen-").replace("-", " ").capitalize() + " screen"
    if name.startswith("clearing-"):
        return "The clearing: " + name.removeprefix("clearing-").replace("-", " ")
    world, _, view = name.rpartition("-")
    return f"{world.capitalize()}, {'playing' if view == 'play' else 'after generating'}"


def comment(pictures: dict[str, dict], before: set[str], base_url: str, commit: str) -> str:
    def row(name: str) -> str:
        entry = pictures[name]
        old = f'<img src="{base_url}/before-{name}.jpg" width="400">' if name in before else "new"
        new = f'<img src="{base_url}/{name}.jpg" width="400">' if entry["path"] else "**not taken**"
        share = f"<br>{entry['share']:.0%} changed" if entry["share"] is not None else ""
        return f"| {title(name)}{share} | {old} | {new} |"

    def table(names: list[str]) -> list[str]:
        return ["| | Before | After |", "|---|---|---|", *(row(name) for name in names)]

    # A picture with nothing to compare with needs a look too.
    look = [n for n, e in pictures.items() if e["changed"] or e["share"] is None]
    look.sort(key=lambda name: -(pictures[name]["share"] or 0))
    same = [name for name in pictures if name not in look]
    lines = [MARKER, "### How this change looks", ""]
    if look:
        count = "1 picture needs" if len(look) == 1 else f"{len(look)} pictures need"
        lines += [f"{count} a look. This never fails the build.", "", *table(look), ""]
    else:
        lines += ["No picture changed.", ""]
    if same:
        lines += [f"<details><summary>{len(same)} without a visible change</summary>", "", *table(same), "",
                  "</details>", ""]
    lines += [f"Before is the newest `main`, after is {commit[:7]}. Planned without the AI model (NOT AI) and drawn "
              "on a processor, so this says nothing about speed."]
    return "\n".join(lines)


def git(folder: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], cwd=folder, check=check, capture_output=True, text=True, encoding="utf-8")


def newest(folder: Path) -> Path | None:
    sets = sorted(path for path in (folder / "main").glob("*") if path.is_dir())
    return sets[-1] if sets else None


def readme(folder: Path) -> str:
    lines = ["# How the look changed", "", "Pictures of `main`, newest first, made by CI "
             "(`scripts/capture_look.py`). Planned without the AI model (NOT AI).", ""]
    for made in sorted((path for path in (folder / "main").glob("*") if path.is_dir()), reverse=True):
        lines += [f"## {made.name}", ""]
        lines += [" ".join(f'<img src="main/{made.name}/{picture.name}" width="260" alt="{title(picture.stem)}">'
                           for picture in sorted(made.glob("*.jpg"))), ""]
    return "\n".join(lines)


def drop_old(parent: Path, keep: int, key) -> None:
    for old in sorted((path for path in parent.glob("*") if path.is_dir()), key=key)[:-keep]:
        shutil.rmtree(old)


def update(folder: Path, pictures: dict[str, dict], commit: str, pull: int | None) -> set[str]:
    """Change the files of the branch in `folder`. Returns the pictures that have a before."""
    before: set[str] = set()
    if pull is None:
        target = folder / "main" / f"{datetime.now(UTC):%Y-%m-%d-%H%M}-{commit[:7]}"
    else:
        target = folder / "pull" / str(pull)
        shutil.rmtree(target, ignore_errors=True)
    old = newest(folder)
    target.mkdir(parents=True, exist_ok=True)
    for name, entry in pictures.items():
        if entry["path"]:
            shutil.copyfile(entry["path"], target / f"{name}.jpg")
        if pull is not None and old and (old / f"{name}.jpg").is_file():
            shutil.copyfile(old / f"{name}.jpg", target / f"before-{name}.jpg")
            before.add(name)
    drop_old(folder / "main", KEEP_MAIN, key=lambda path: path.name)
    drop_old(folder / "pull", KEEP_PULLS, key=lambda path: int(path.name))
    (folder / "README.md").write_text(readme(folder), encoding="utf-8")
    return before


def publish(remote: str, pictures: dict[str, dict], commit: str, pull: int | None) -> tuple[set[str], str]:
    """Replace the branch's one commit. Tries again when another run got there first."""
    for attempt in range(6):
        with tempfile.TemporaryDirectory(prefix="look-", ignore_cleanup_errors=True) as temporary:
            folder = Path(temporary)
            git(folder, "init", "--quiet")
            git(folder, "remote", "add", "origin", remote)
            found = git(folder, "fetch", "--quiet", "--depth=1", "origin", BRANCH, check=False).returncode == 0
            seen = git(folder, "rev-parse", "FETCH_HEAD").stdout.strip() if found else ""
            if found:
                git(folder, "checkout", "--quiet", "--detach", "FETCH_HEAD")
            before = update(folder, pictures, commit, pull)
            git(folder, "checkout", "--quiet", "--orphan", "new")
            git(folder, "add", "--all")
            git(folder, "-c", "user.name=github-actions[bot]", "-c", f"user.email={BOT}",
                "commit", "--quiet", "-m", "Pictures of the look")
            made = git(folder, "rev-parse", "HEAD").stdout.strip()
            # The lease makes the push fail when the branch moved since the fetch.
            pushed = git(folder, "push", "--quiet", f"--force-with-lease=refs/heads/{BRANCH}:{seen}",
                         "origin", f"HEAD:refs/heads/{BRANCH}", check=False)
            if pushed.returncode == 0:
                return before, made
            print(f"Push {attempt + 1} didn't go through: {pushed.stderr.strip()[-300:]}", flush=True)
        time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"could not update the {BRANCH} branch")


def github(*args: str, body: dict | None = None) -> str:
    return subprocess.run(["gh", "api", *args, *(["--input", "-"] if body is not None else [])], check=True,
                          input=json.dumps(body) if body is not None else None,
                          capture_output=True, text=True, encoding="utf-8").stdout


def write_comment(repository: str, pull: int, text: str) -> None:
    comments = json.loads(github(f"repos/{repository}/issues/{pull}/comments?per_page=100"))
    mine = next((c["id"] for c in comments
                 if c["user"]["login"] == "github-actions[bot]" and c["body"].startswith(MARKER)), None)
    if mine:
        github("-X", "PATCH", f"repos/{repository}/issues/comments/{mine}", body={"body": text})
    else:
        github("-X", "POST", f"repos/{repository}/issues/{pull}/comments", body={"body": text})


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pictures", type=Path, required=True, help="Folder with the pictures and look-I.json.")
    parser.add_argument("--commit", required=True, help="The commit the pictures show.")
    parser.add_argument("--pull", type=int, help="The pull request's number; leave out for main.")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.commit):
        parser.error("--commit takes a full commit id")
    repository = os.environ["GITHUB_REPOSITORY"]
    remote = f"https://x-access-token:{os.environ['GH_TOKEN']}@github.com/{repository}.git"
    pictures = read_pictures(args.pictures)
    if not any(entry["path"] for entry in pictures.values()):
        print("No pictures to publish.")
        return 1
    before, made = publish(remote, pictures, args.commit, args.pull)
    print(f"Published {len(pictures)} pictures on the {BRANCH} branch.")
    if args.pull is not None:
        # The commit in the address makes the browser fetch the new pictures.
        url = f"https://raw.githubusercontent.com/{repository}/{made}/pull/{args.pull}"
        write_comment(repository, args.pull, comment(pictures, before, url, args.commit))
        print(f"Updated the comment on #{args.pull}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
