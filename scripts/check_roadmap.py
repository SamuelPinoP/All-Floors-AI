"""Check that the README roadmap matches the milestones and epics on GitHub (#43).

The roadmap board is the plan. The README mirrors its milestones, and docs/ROADMAP.md
keeps records only of finished work. Freebuff's own milestone plan stayed in the docs
and the studio after the board replaced it, so the studio promised chat editing in the
wrong milestone. This check fails when the copy and GitHub disagree.

It reads GitHub with the GitHub CLI (`gh`), signed in or given GH_TOKEN, and changes
nothing. Run it from anywhere in the repository:

    python scripts/check_roadmap.py
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MILESTONE = re.compile(r"^(M\d+(?:\.\d+)?) (.+)$")
ROW = re.compile(
    r"^\| (M\d+(?:\.\d+)?) — ([^|]+?) \| (?:\[#(\d+)\]\([^)]*/issues/(\d+)\)|—) \|", re.MULTILINE
)
HEADING = re.compile(r"^## (M\d+(?:\.\d+)?)\b", re.MULTILINE)
# Milestones 0 to 3 started before the board; their records stay in docs/ROADMAP.md.
BEFORE_THE_BOARD = 3


def roadmap_rows(readme: str) -> list[tuple[str, str, int | None]]:
    """(milestone, title, epic) for each row of the README's roadmap table."""
    parts = re.split(r"^## Roadmap\s*$", readme, maxsplit=1, flags=re.MULTILINE)
    if len(parts) < 2:
        raise ValueError("README.md has no '## Roadmap' section")
    section = re.split(r"^## ", parts[1], maxsplit=1, flags=re.MULTILINE)[0]
    rows: list[tuple[str, str, int | None]] = []
    for match in ROW.finditer(section):
        shown, linked = match.group(3), match.group(4)
        if shown != linked:
            raise ValueError(f"README row {match.group(1)} shows #{shown} but links issue {linked}")
        rows.append((match.group(1), match.group(2).strip(), int(shown) if shown else None))
    return rows


def compare(
    rows: list[tuple[str, str, int | None]],
    milestones: dict[str, tuple[str, bool]],
    epics: dict[int, str],
) -> list[str]:
    """Problems between the README rows and GitHub.

    `milestones` maps an id such as "M4" to (title, closed); `epics` maps an epic's
    issue number to its milestone id.
    """
    problems: list[str] = []
    listed: set[str] = set()
    for key, title, epic in rows:
        if key in listed:
            problems.append(f"The README roadmap lists {key} twice.")
        listed.add(key)
        if key not in milestones:
            if epic is not None:
                problems.append(f"The README roadmap links {key} to #{epic}, but GitHub has no milestone {key}.")
            continue
        github_title = milestones[key][0]
        if title != github_title:
            problems.append(f'The README roadmap calls {key} "{title}"; GitHub calls it "{github_title}".')
        if epic is None:
            problems.append(f"The README roadmap row for {key} doesn't link its epic.")
        elif epics.get(epic) != key:
            problems.append(f"The README roadmap links {key} to #{epic}, which isn't {key}'s epic on GitHub.")
    for key, (title, _closed) in milestones.items():
        if key not in listed:
            problems.append(f"GitHub milestone {key} {title} is missing from the README roadmap.")
    return problems


def plan_copies(roadmap: str, milestones: dict[str, tuple[str, bool]]) -> list[str]:
    """docs/ROADMAP.md headings for milestones that aren't finished: a second copy of the plan."""
    problems = []
    for key in HEADING.findall(roadmap):
        number = float(key[1:])
        finished = key in milestones and milestones[key][1]
        if number > BEFORE_THE_BOARD and not finished:
            problems.append(
                f"docs/ROADMAP.md has a section for {key}, which isn't finished. "
                "The board holds the plan; ROADMAP.md keeps records of finished milestones."
            )
    return problems


def _gh(path: str) -> list[dict]:
    result = subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True, cwd=ROOT)
    return json.loads(result.stdout)


def read_github() -> tuple[dict[str, tuple[str, bool]], dict[int, str]]:
    repo = os.environ.get("GITHUB_REPOSITORY") or subprocess.run(
        ["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
        capture_output=True, text=True, check=True, cwd=ROOT,
    ).stdout.strip()
    milestones: dict[str, tuple[str, bool]] = {}
    for item in _gh(f"repos/{repo}/milestones?state=all&per_page=100"):
        match = MILESTONE.match(item["title"])
        if match:
            milestones[match.group(1)] = (match.group(2), item["state"] == "closed")
    epics: dict[int, str] = {}
    for item in _gh(f"repos/{repo}/issues?labels=type:%20epic&state=all&per_page=100"):
        match = MILESTONE.match((item.get("milestone") or {}).get("title", ""))
        if match:
            epics[item["number"]] = match.group(1)
    return milestones, epics


def main() -> int:
    try:
        milestones, epics = read_github()
    except (OSError, subprocess.CalledProcessError) as exc:
        print(f"Roadmap check could not read GitHub with the GitHub CLI: {exc}", file=sys.stderr)
        return 2
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    roadmap = (ROOT / "docs" / "ROADMAP.md").read_text(encoding="utf-8")
    problems = compare(roadmap_rows(readme), milestones, epics) + plan_copies(roadmap, milestones)
    if problems:
        print("Roadmap check failed. The roadmap board is the plan (AGENTS.md, mistake 11):")
        for problem in problems:
            print(f"- {problem}")
        return 1
    print(
        f"Roadmap check passed: the README lists all {len(milestones)} GitHub milestones "
        "with their titles and epics, and docs/ROADMAP.md keeps no copy of the plan."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
