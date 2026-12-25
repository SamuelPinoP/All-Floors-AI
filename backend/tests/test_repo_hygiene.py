"""Tests for scripts/check_repo_hygiene.py, the CI guard against stacked PRs,
personal emails in commits and committed build output (#40)."""

from __future__ import annotations

import importlib.util
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("check_repo_hygiene", ROOT / "scripts" / "check_repo_hygiene.py")
hygiene = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hygiene)

NOREPLY = "12345+someone@users.noreply.github.com"


@pytest.mark.parametrize(
    "path",
    [
        "frontend/dist/index.html",
        "frontend/node_modules/three/package.json",
        "frontend/tsconfig.app.tsbuildinfo",
        ".runtime/models/model.gguf",
        ".venv/Scripts/python.exe",
        "backend/app/__pycache__/api.cpython-314.pyc",
        "backend/data/projects.db",
        "projects.sqlite3",
        "logs/llama.log",
    ],
)
def test_build_output_and_data_are_rejected(path: str) -> None:
    assert hygiene.forbidden_path(path)


@pytest.mark.parametrize(
    "path",
    ["frontend/src/scene/SceneView.ts", "backend/app/store.py", "docs/distribution.md", "scripts/dist_check.py"],
)
def test_source_files_are_allowed(path: str) -> None:
    assert hygiene.forbidden_path(path) is None


@pytest.mark.parametrize(
    "text",
    [
        r"model at C:\Users\alex\models\qwen.gguf",
        "C:/Users/alex/Projects/All-Floors-AI",
        "cd /home/alex/All-Floors-AI",
        "open /Users/alex/Desktop/shot.png",
        "contact jane.doe@gmail.com for access",
    ],
)
def test_personal_paths_and_emails_are_rejected(text: str) -> None:
    assert hygiene.scan_text("docs/x.md", text)


@pytest.mark.parametrize(
    "text",
    [
        r"%LOCALAPPDATA% or C:\Users\<you>\AppData",
        r"C:\Users\Public\Documents",
        "https://github.com/users/SamuelPinoP/projects/6",
        "Co-Authored-By: Claude <noreply@anthropic.com>",
        f"Author: Someone <{NOREPLY}>",
        "git clone git@github.com:owner/repo.git",
        "a user@example.com account",
        "@app.get('/api/health') and @types/node and three@0.170.0",
        "/home/runner/work/repo",
    ],
)
def test_placeholders_noreply_and_code_are_allowed(text: str) -> None:
    assert hygiene.scan_text("docs/x.md", text) == []


@pytest.mark.parametrize("path", ["setup.ps1", "start.bat", "scripts/tool.CMD"])
def test_windows_scripts_must_be_ascii(path: str) -> None:
    script = "Write-Host 'ok'\r\nWrite-Host 'Loading\u2026'\r\n".encode("utf-8")
    finding = hygiene.check_windows_script(path, script)
    assert len(finding) == 1 and finding[0].startswith(f"{path}:2: non-ASCII")
    assert hygiene.check_windows_script(path, b"Write-Host 'Loading...'\r\n") == []


def test_other_files_may_use_unicode() -> None:
    assert hygiene.check_windows_script("README.md", "Loading\u2026".encode("utf-8")) == []


def test_the_repository_windows_scripts_are_ascii() -> None:
    for path in ("setup.ps1", "start.ps1", "start.bat"):
        assert hygiene.check_windows_script(path, (ROOT / path).read_bytes()) == []


def test_pull_request_must_target_main() -> None:
    assert hygiene.check_target("main") == []
    finding = hygiene.check_target("chore/ci-house-rules")
    assert finding and "not 'main'" in finding[0]


def test_commit_emails_must_be_github_noreply() -> None:
    good = f"aaaaaaa\0{NOREPLY}\0noreply@github.com\n"
    assert hygiene.check_commit_emails(good) == []
    bad = f"bbbbbbb\0someone@gmail.com\0{NOREPLY}\n"
    findings = hygiene.check_commit_emails(good + bad)
    assert len(findings) == 1
    assert findings[0].startswith("commit bbbbbbb: author email")


@pytest.mark.skipif(shutil.which("git") is None, reason="needs git")
def test_commit_range_is_read_from_git(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def git(*args: str, email: str = NOREPLY) -> str:
        return subprocess.run(
            ["git", "-c", "user.name=Test", "-c", f"user.email={email}", *args],
            cwd=tmp_path, check=True, capture_output=True, text=True,
        ).stdout.strip()

    git("init", "-q", "-b", "main")
    (tmp_path / "README.md").write_text("hello\n", encoding="utf-8")
    git("add", "README.md")
    git("commit", "-q", "-m", "base")
    base = git("rev-parse", "HEAD")
    (tmp_path / "README.md").write_text("hello again\n", encoding="utf-8")
    git("commit", "-q", "-am", "change", email="someone@gmail.com")

    monkeypatch.setattr(hygiene, "ROOT", tmp_path)
    assert hygiene.main(["--pr-base", "main", "--commits", f"{base}..HEAD"]) == 1
    assert hygiene.main(["--pr-base", "main", "--commits", f"{base}..{base}"]) == 0
    assert hygiene.main(["--pr-base", "fix/3-something", "--commits", f"{base}..{base}"]) == 1


@pytest.mark.parametrize(
    "action", ["actions/checkout@v7", "actions/setup-node@main", "github/codeql-action/init@v4.39.7"]
)
def test_workflow_actions_must_name_a_commit(action: str) -> None:
    findings = hygiene.check_workflow_actions(".github/workflows/ci.yml", f"steps:\n  - uses: {action}\n")
    assert findings and ".github/workflows/ci.yml:2" in findings[0]


def test_pinned_and_local_actions_are_allowed() -> None:
    pinned = f"  - uses: actions/checkout@{'a1' * 20} # v7.0.1\n        uses: ./.github/actions/setup\n"
    assert hygiene.check_workflow_actions(".github/workflows/ci.yml", pinned) == []
    # Other files may name a version in prose.
    assert hygiene.check_workflow_actions("docs/x.md", "- uses: actions/checkout@v7") == []
