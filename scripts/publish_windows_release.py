"""Attach a successful tag build's Windows installer to an existing GitHub release."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path

INSTALLER = "All-Floors-AI-Setup.exe"
ARTIFACT = "All-Floors-AI-Windows-Setup"


def run_command(args: list[str]) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


def publish(tag: str, directory: Path, command: Callable[[list[str]], str] = run_command) -> None:
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", tag):
        raise ValueError("Use a version tag such as v0.5.0-preview.6.")
    commit = command(["gh", "api", f"repos/{{owner}}/{{repo}}/commits/{tag}", "--jq", ".sha"])
    runs = json.loads(command([
        "gh", "run", "list", "--workflow", "portable-windows.yml", "--event", "push",
        "--branch", tag, "--limit", "20", "--json", "databaseId,headBranch,headSha",
    ]))
    matching = [run for run in runs if run["headBranch"] == tag and run["headSha"] == commit]
    if not matching:
        raise RuntimeError("No Windows package build was found for this tag and commit.")
    run_id = str(matching[0]["databaseId"])
    command(["gh", "run", "watch", run_id, "--exit-status", "--interval", "30"])
    run = json.loads(command(["gh", "run", "view", run_id, "--json", "headSha,status,conclusion"]))
    if run["headSha"] != commit or run["status"] != "completed" or run["conclusion"] != "success":
        raise RuntimeError("The matching Windows package build did not complete successfully.")
    command(["gh", "release", "view", tag, "--json", "tagName"])
    command(["gh", "run", "download", run_id, "--name", ARTIFACT, "--dir", str(directory)])
    installer = directory / INSTALLER
    if not installer.is_file():
        raise FileNotFoundError(f"The build artifact did not contain {INSTALLER}.")
    command(["gh", "release", "upload", tag, str(installer)])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag", help="Existing version tag and GitHub release")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="all-floors-release-") as temporary:
            publish(args.tag, Path(temporary))
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Release attachment failed: {error}\n")
    print(f"Attached {INSTALLER} to {args.tag}.")


if __name__ == "__main__":
    main()
