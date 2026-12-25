"""Test the release checks and publishing with a fake GitHub CLI."""

import hashlib
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

from app import __version__

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("release", ROOT / "scripts" / "release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


def repository(tmp_path: Path, version: str = "0.5.0", notes: str | None = "What's new\n") -> Path:
    root = tmp_path / "repository"
    (root / "backend" / "app").mkdir(parents=True)
    source = root / "backend" / "app" / "__init__.py"
    source.write_text(f'"""App."""\n\n__version__ = "{version}"\n', encoding="utf-8")
    if notes is not None:
        path = release.notes_path(version, root)
        path.parent.mkdir(parents=True)
        path.write_text(notes, encoding="utf-8")
    return root


def ci_runs(*runs: tuple[str, str | None]) -> str:
    return json.dumps({"workflow_runs": [{"status": status, "conclusion": conclusion} for status, conclusion in runs]})


def test_the_app_and_the_release_read_one_version_and_it_has_notes():
    assert release.app_version() == __version__
    assert release.check(f"v{__version__}") == __version__


def test_no_second_version_is_kept_for_the_studio():
    assert "version" not in json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize(("version", "expected"), [
    ("0.5.0", "0.5.0.0"), ("0.5.0-preview.7", "0.5.0.7"), ("1.12.3-beta", "1.12.3.0"),
])
def test_windows_gets_four_numbers(version, expected):
    assert release.file_version(version) == expected


@pytest.mark.parametrize("version", ["0.5", "v0.5.0", "0.5.0-", "latest"])
def test_a_malformed_version_is_rejected(tmp_path, version):
    with pytest.raises(ValueError, match="version"):
        release.app_version(repository(tmp_path, version))


def test_a_tag_must_match_the_version_and_have_notes(tmp_path):
    with pytest.raises(ValueError, match="the app says 0.5.0"):
        release.check("v0.6.0", repository(tmp_path / "a"))
    with pytest.raises(FileNotFoundError, match="v0.5.0.md"):
        release.check("v0.5.0", repository(tmp_path / "b", notes=None))


@pytest.mark.parametrize(("version", "flag"), [("0.5.0", "--latest"), ("0.6.0-preview.1", "--prerelease")])
def test_publishes_the_tested_file_with_its_checksum(tmp_path, version, flag):
    installer = tmp_path / release.INSTALLER
    installer.write_bytes(b"installer")
    digest = hashlib.sha256(b"installer").hexdigest()
    seen = {}

    def command(args):
        if args[:2] == ["gh", "api"]:
            assert "head_sha=commit-123" in args
            return ci_runs(("completed", "success"))
        seen["args"] = args
        seen["checksum"] = Path(args[5]).read_text(encoding="utf-8")
        seen["notes"] = Path(args[args.index("--notes-file") + 1]).read_text(encoding="utf-8")
        return ""

    release.publish(f"v{version}", "commit-123", installer, tmp_path, command, repository(tmp_path, version))
    assert seen["args"][:5] == ["gh", "release", "create", f"v{version}", str(installer)]
    assert flag in seen["args"] and "--verify-tag" in seen["args"]
    assert seen["checksum"] == f"{digest}  {release.INSTALLER}\n"
    assert seen["notes"].startswith("What's new") and digest in seen["notes"] and "commit-123" in seen["notes"]


@pytest.mark.parametrize(("runs", "message"), [
    ([("completed", "failure")], "did not pass"), ([], "No finished CI run"),
])
def test_nothing_is_published_without_a_green_main(tmp_path, runs, message):
    installer = tmp_path / release.INSTALLER
    installer.write_bytes(b"installer")

    def command(args):
        assert args[:2] == ["gh", "api"], "nothing may be published"
        return ci_runs(*runs)

    with pytest.raises(RuntimeError, match=message):
        release.publish("v0.5.0", "commit-123", installer, tmp_path, command, repository(tmp_path), lambda _: None)


def test_waits_for_a_ci_run_that_is_still_going():
    answers = iter([ci_runs(("in_progress", None)), ci_runs(("completed", "success"))])
    waits = []
    release.wait_for_ci("commit-123", lambda _: next(answers), waits.append)
    assert waits == [30]


def test_only_the_tag_job_can_publish():
    workflow = (ROOT / ".github" / "workflows" / "portable-windows.yml").read_text(encoding="utf-8")
    build, publish = workflow.split("\n  publish:\n")
    assert "release.py publish" not in build and "contents: write" not in build
    assert "if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')" in publish
    assert "needs: package" in publish


def test_a_failed_ci_step_puts_its_last_lines_on_the_check():
    script = [sys.executable, str(ROOT / "scripts" / "ci_step.py"), "Install: twice"]
    failed = subprocess.run([*script, sys.executable, "-c", "print('100% broken'); raise SystemExit(3)"],
                            capture_output=True, text=True, check=False)
    assert failed.returncode == 3
    assert "::error title=Install%3A twice::100%25 broken" in failed.stdout
    passed = subprocess.run([*script, sys.executable, "-c", "print('fine')"],
                            capture_output=True, text=True, check=False)
    assert passed.returncode == 0 and "::error" not in passed.stdout
