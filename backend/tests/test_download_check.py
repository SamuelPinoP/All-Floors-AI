"""The README's Download button and the latest release must agree."""

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location("check_download", ROOT / "scripts" / "check_download.py")
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)


def asset(name, state="uploaded", size=17):
    return {"name": name, "state": state, "size": size}


def test_the_readme_links_the_newest_installer():
    assert check.check_readme((ROOT / "README.md").read_text(encoding="utf-8")) == []


def test_a_link_to_one_version_is_refused():
    old = f"{check.REPOSITORY}/releases/tag/v0.5.0-preview.5"
    assert any("no link" in problem for problem in check.check_readme(f"[Download]({old})"))
    pinned = f"{check.REPOSITORY}/releases/download/v0.5.0/{check.INSTALLER}"
    problems = check.check_readme(f"[Download]({check.DOWNLOAD}) or [this]({pinned}) or [that]({old})")
    assert len(problems) == 2 and all("one old version" in problem for problem in problems)
    assert check.check_readme(f"[Download]({check.DOWNLOAD}) [v0.4.0]({check.REPOSITORY}/releases/tag/v0.4.0)") == []


def test_the_latest_release_needs_its_installer_and_checksum():
    files = [asset(check.INSTALLER), asset(f"{check.INSTALLER}.sha256")]
    assert check.check_release({"tag_name": "v0.5.0", "assets": files}) == []
    assert len(check.check_release({"tag_name": "v0.4.0", "assets": [asset("m4-demo.webm")]})) == 2
    unfinished = [asset(check.INSTALLER, state="starter"), files[1]]
    assert "gives nothing" in check.check_release({"tag_name": "v0.5.0", "assets": unfinished})[0]
