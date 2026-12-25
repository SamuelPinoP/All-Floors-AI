"""Repository hygiene guard.

The repository is public, and AGENTS.md says it holds no personal data and no
build output, and that every change reaches `main` through its own pull request.
This check makes those rules enforceable. It fails when:

- a tracked file is build output, runtime data or a log;
- a tracked text file contains a home-folder path or an email address that
  isn't a `noreply` one;
- a tracked Windows script (.ps1, .bat, .cmd) has a non-ASCII character, which
  Windows PowerShell 5.1 and cmd.exe misread (setup.ps1 and start.ps1 run there);
- a workflow uses an action by a tag or branch, which its author can move to other
  code; it must name a full commit, with the version in a comment;
- a pull request targets a branch other than `main` (a stacked PR merges into
  its base branch, not into `main`: that is how #37 and #38 missed `main`);
- a commit in the pull request has an author or committer email that isn't a
  GitHub `noreply` address (commit metadata is public too).

It is a tripwire for honest mistakes. When it fires on something that really is
fine, change the text so the reason is obvious, or add the exact
"path: finding" to ALLOWED with a comment, in a PR the owner approves.

Usage:
    python scripts/check_repo_hygiene.py
    python scripts/check_repo_hygiene.py --pr-base main --commits BASE_SHA..HEAD_SHA

Exits 1 on a finding.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

TARGET_BRANCH = "main"

# Build output, caches, runtime data, databases and logs. All of them are in
# .gitignore; this catches a `git add -f` or a .gitignore that lost a line.
FORBIDDEN_PATHS = re.compile(
    r"(^|/)(dist|node_modules|\.runtime|\.venv|__pycache__|\.pytest_cache|\.ruff_cache)/"
    r"|^backend/data/"
    r"|\.(tsbuildinfo|pyc|db|sqlite|sqlite3|db-journal|db-wal|log)$"
)

# Generated or binary files whose text isn't ours to scan.
SKIP_TEXT_SCAN = re.compile(r"(^|/)package-lock\.json$|\.(png|jpe?g|gif|webp|ico|zip|glb|gltf|bin|woff2?|ttf|mp4|webm)$")

HOME_PATH = re.compile(
    r"\b[A-Za-z]:[\\/]+Users[\\/]+(?P<win>[^\\/\s\"'`<>|:*?]+)"
    r"|(?<![\w.~-])/(?:Users|home)/(?P<nix>[A-Za-z0-9._-]+)"
)
# Names that stand for "your user", not a real person's folder.
PLACEHOLDER_USERS = {"you", "your-name", "username", "user", "%username%", "$env", "public", "default", "runner", "runneradmin"}

EMAIL = re.compile(r"(?<![\w.%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")

# Addresses that are public by design.
NOREPLY_EMAILS = {"noreply@github.com", "noreply@anthropic.com", "git@github.com"}
NOREPLY_DOMAINS = ("@users.noreply.github.com", "@example.com", "@example.org", "@example.net")

# GitHub's own address for commits made in its web UI (merges, suggestions).
COMMIT_EMAILS = {"noreply@github.com"}

# Exact "path: finding" entries that are known to be fine. Keep this short.
ALLOWED: set[str] = set()

# This guard and its tests hold the patterns and examples it looks for.
# Windows PowerShell 5.1 reads a .ps1 without a byte-order mark as ANSI, and cmd.exe reads a .bat
# in the console code page, so one non-ASCII character (a dash, an ellipsis) can break a script.
WINDOWS_SCRIPT = re.compile(r"\.(ps1|bat|cmd)$", re.IGNORECASE)

WORKFLOW = re.compile(r"^\.github/workflows/[^/]+\.ya?ml$")
ACTION = re.compile(r"^\s*(?:-\s*)?uses:\s*(?P<action>[^\s#]+)")
PINNED_ACTION = re.compile(r"@[0-9a-f]{40}$")

SKIP_FILES = {"scripts/check_repo_hygiene.py", "backend/tests/test_repo_hygiene.py"}


def forbidden_path(path: str) -> str | None:
    if FORBIDDEN_PATHS.search(path):
        return f"{path}: build output, runtime data or a log is tracked; `git rm --cached` it"
    return None


def _public_email(email: str) -> bool:
    email = email.lower()
    return email in NOREPLY_EMAILS or email.endswith(NOREPLY_DOMAINS)


def scan_text(path: str, text: str) -> list[str]:
    findings = []
    for match in HOME_PATH.finditer(text):
        user = (match.group("win") or match.group("nix") or "").lower()
        if user in PLACEHOLDER_USERS or user.startswith(("<", "$", "%", "{")):
            continue
        findings.append(f"{path}: home-folder path {match.group(0)!r}; use a path relative to the repository")
    for match in EMAIL.finditer(text):
        if not _public_email(match.group(0)):
            findings.append(f"{path}: email address {match.group(0)!r}; personal data stays out of the repository")
    return [f for f in findings if f not in ALLOWED]


def check_windows_script(path: str, raw: bytes) -> list[str]:
    if not WINDOWS_SCRIPT.search(path):
        return []
    for number, line in enumerate(raw.splitlines(), 1):
        if any(byte > 127 for byte in line):
            return [
                f"{path}:{number}: non-ASCII character; Windows PowerShell 5.1 and cmd.exe misread it, "
                "so keep Windows scripts ASCII (use -- and ... instead of dashes and ellipses)"
            ]
    return []


def check_workflow_actions(path: str, text: str) -> list[str]:
    if not WORKFLOW.search(path):
        return []
    findings = []
    for number, line in enumerate(text.splitlines(), 1):
        match = ACTION.match(line)
        # An action in this repository ("./...") changes only through a pull request.
        if not match or match.group("action").startswith("./") or PINNED_ACTION.search(match.group("action")):
            continue
        findings.append(
            f"{path}:{number}: {match.group('action')} can change without a pull request; "
            "name the full commit, with the version in a comment (as the other steps do)"
        )
    return findings


def check_target(base: str) -> list[str]:
    if base == TARGET_BRANCH:
        return []
    return [
        f"This pull request targets {base!r}, not {TARGET_BRANCH!r}. Merging it puts the change on {base!r} "
        f"only, and `Fixes #N` won't close the issue. Change the base to {TARGET_BRANCH!r} "
        f"(`gh pr edit --base {TARGET_BRANCH}`), and rebase if needed."
    ]


def check_commit_emails(log: str) -> list[str]:
    """`log` holds one commit per line: sha, author email, committer email, separated by NUL."""
    findings = []
    for line in log.splitlines():
        if not line.strip():
            continue
        sha, author, committer = line.split("\0")
        for role, email in (("author", author), ("committer", committer)):
            email = email.strip().lower()
            if email in COMMIT_EMAILS or email.endswith("@users.noreply.github.com"):
                continue
            findings.append(
                f"commit {sha[:7]}: {role} email isn't a GitHub noreply address. Set "
                "`git config user.email <id>+<login>@users.noreply.github.com` "
                "(your GitHub email settings show it), then "
                "`git rebase --exec \"git commit --amend --no-edit --reset-author\" origin/main` and force-push the branch."
            )
    return findings


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8"
    ).stdout


def check_tracked_files() -> list[str]:
    findings = []
    for path in _git("ls-files", "-z").split("\0"):
        if not path:
            continue
        if (finding := forbidden_path(path)) and finding not in ALLOWED:
            findings.append(finding)
            continue
        if path in SKIP_FILES or SKIP_TEXT_SCAN.search(path):
            continue
        try:
            raw = (ROOT / path).read_bytes()
        except OSError:  # deleted in the working tree but still in the index
            continue
        findings.extend(check_windows_script(path, raw))
        if b"\0" in raw[:8192]:
            continue  # binary
        text = raw.decode("utf-8", errors="replace")
        findings.extend(scan_text(path, text))
        findings.extend(check_workflow_actions(path, text))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pr-base", help="the pull request's base branch")
    parser.add_argument("--commits", help="the pull request's commits, as BASE..HEAD")
    args = parser.parse_args(argv)

    findings = check_tracked_files()
    if args.pr_base is not None:
        findings += check_target(args.pr_base)
    if args.commits:
        findings += check_commit_emails(_git("log", "--format=%H%x00%ae%x00%ce", args.commits))

    if findings:
        print("Repository hygiene check failed:")
        for finding in findings:
            print(f"  - {finding}")
        print("See AGENTS.md, Pull requests, and the Freebuff checklist.")
        return 1
    scope = "tracked files"
    if args.pr_base is not None:
        scope += f", the target branch ({args.pr_base})"
    if args.commits:
        scope += ", commit emails"
    print(f"Repository hygiene check passed: {scope} are clean.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
