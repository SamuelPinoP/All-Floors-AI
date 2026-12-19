"""Test release publishing with a fake GitHub CLI."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "publish_windows_release", ROOT / "scripts" / "publish_windows_release.py"
)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


def test_uploads_only_the_matching_tag_build(tmp_path):
    calls = []

    def command(args):
        calls.append(args)
        if args[:2] == ["gh", "api"]:
            return "commit-123"
        if args[:3] == ["gh", "run", "list"]:
            return json.dumps([
                {"databaseId": 12, "headBranch": "v0.5.0-preview.6", "headSha": "other"},
                {"databaseId": 34, "headBranch": "v0.5.0-preview.6", "headSha": "commit-123"},
            ])
        if args[:3] == ["gh", "run", "view"]:
            return json.dumps({"headSha": "commit-123", "status": "completed", "conclusion": "success"})
        if args[:3] == ["gh", "run", "download"]:
            (Path(args[-1]) / "All-Floors-AI-Setup.exe").write_bytes(b"installer")
        return ""

    publisher.publish("v0.5.0-preview.6", tmp_path, command)
    assert ["gh", "run", "watch", "34", "--exit-status", "--interval", "30"] in calls
    assert calls[-1] == ["gh", "release", "upload", "v0.5.0-preview.6", str(tmp_path / "All-Floors-AI-Setup.exe")]


def test_failed_build_is_never_uploaded(tmp_path):
    calls = []

    def command(args):
        calls.append(args)
        if args[:2] == ["gh", "api"]:
            return "commit-123"
        if args[:3] == ["gh", "run", "list"]:
            return json.dumps([{"databaseId": 34, "headBranch": "v0.5.0", "headSha": "commit-123"}])
        if args[:3] == ["gh", "run", "view"]:
            return json.dumps({"headSha": "commit-123", "status": "completed", "conclusion": "failure"})
        return ""

    with pytest.raises(RuntimeError, match="successful"):
        publisher.publish("v0.5.0", tmp_path, command)
    assert not any(call[:3] == ["gh", "release", "upload"] for call in calls)


def test_rejects_non_version_tag(tmp_path):
    with pytest.raises(ValueError, match="version tag"):
        publisher.publish("main", tmp_path, lambda _: pytest.fail("No commands should run"))
