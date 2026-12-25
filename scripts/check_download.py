"""Check that the README's Download button gives people the newest installer.

Fails when the README links to one particular version's installer or release
page as the download, or when GitHub's latest release has no installer, no
checksum or a file GitHub hasn't finished receiving. CI runs it with the
GitHub CLI on every change.

    python scripts/check_download.py
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

from release import INSTALLER, VERSION

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "https://github.com/SamuelPinoP/All-Floors-AI"
DOWNLOAD = f"{REPOSITORY}/releases/latest/download/{INSTALLER}"
# Any other address that ends in an installer goes stale with the next release.
OTHER_INSTALLER = re.compile(re.escape(REPOSITORY) + r"/releases/download/\S*?\.(?:exe|zip)")
PREVIEW = re.compile(re.escape(REPOSITORY) + r"/releases/tag/v[\d.]+-[\w.-]+")


def check_readme(text: str) -> list[str]:
    problems = []
    if DOWNLOAD not in text:
        problems.append(f"The README has no link to {DOWNLOAD}")
    for match in [*OTHER_INSTALLER.finditer(text), *PREVIEW.finditer(text)]:
        problems.append(f"The README links to one old version: {match.group(0)}")
    return problems


def check_release(release: dict) -> list[str]:
    tag = str(release.get("tag_name"))
    if not VERSION.fullmatch(tag.removeprefix("v")):
        return [f"The latest release has an unexpected tag: {tag}"]
    ready = {asset["name"] for asset in release.get("assets", []) if asset.get("state") == "uploaded" and asset["size"]}
    return [f"The latest release, {tag}, has no {name}, so the Download button gives nothing."
            for name in (INSTALLER, f"{INSTALLER}.sha256") if name not in ready]


def main() -> int:
    problems = check_readme((ROOT / "README.md").read_text(encoding="utf-8"))
    try:
        answer = subprocess.run(["gh", "api", "repos/SamuelPinoP/All-Floors-AI/releases/latest"],
                                check=True, capture_output=True, text=True, encoding="utf-8").stdout
        release = json.loads(answer)
        problems += check_release(release)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        problems.append(f"Could not read the latest release with the GitHub CLI: {error}")
    for problem in problems:
        print(f"- {problem}")
    if problems:
        return 1
    print(f"The Download button gives {release['tag_name']}, with its installer and checksum.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
