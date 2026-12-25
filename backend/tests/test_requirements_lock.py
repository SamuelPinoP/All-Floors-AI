"""The packaged app installs requirements.lock.txt, so it must match requirements.txt (#182)."""

from __future__ import annotations

import re
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

BACKEND = Path(__file__).resolve().parents[1]


def _locked() -> dict[str, tuple[str, str]]:
    text = (BACKEND / "requirements.lock.txt").read_text(encoding="utf-8")
    entries = re.findall(r"^(\S+)==(\S+) \\\n((?:\s+--hash=sha256:[0-9a-f]{64}(?: \\)?\n)+)", text, re.MULTILINE)
    pinned = [line for line in text.splitlines() if "==" in line]
    assert len(entries) == len(pinned), "every locked package needs one exact version and a checksum"
    return {canonicalize_name(name): (version, hashes) for name, version, hashes in entries}


def test_the_lock_holds_every_requirement_in_its_range() -> None:
    locked = _locked()
    for line in (BACKEND / "requirements.txt").read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        requirement = Requirement(line)
        version, _ = locked.get(canonicalize_name(requirement.name), (None, None))
        assert version, f"{requirement.name} is missing: run scripts/lock_requirements.py"
        assert requirement.specifier.contains(version), (
            f"{requirement.name} {version} is outside {requirement.specifier}: run scripts/lock_requirements.py"
        )
