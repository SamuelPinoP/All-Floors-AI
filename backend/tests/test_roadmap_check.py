"""Tests for scripts/check_roadmap.py, the CI guard that keeps the README roadmap
and docs/ROADMAP.md in step with the milestones on GitHub (#43)."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("check_roadmap", ROOT / "scripts" / "check_roadmap.py")
roadmap = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(roadmap)

ISSUES = "https://github.com/owner/repo/issues/"
MILESTONES = {
    "M3": ("Procedural assets and polish", False),
    "M4": ("Build by chatting", False),
    "M5": ("One-click install", False),
}
EPICS = {8: "M3", 20: "M4", 29: "M5"}


def _readme(*rows: str) -> str:
    table = "\n".join(rows)
    header = "| Milestone | Epic | Status |\n|---|---|---|"
    return f"# App\n\n## Roadmap\n\n{header}\n{table}\n\n## License\n\n| M9 — Not a row | — | x |\n"


GOOD = (
    "| M2 — Custom procedural terrain | — | Merged |",
    f"| M3 — Procedural assets and polish | [#8]({ISSUES}8) | In progress |",
    f"| M4 — Build by chatting | [#20]({ISSUES}20) | Next |",
    f"| M5 — One-click install | [#29]({ISSUES}29) | Planned |",
)


def test_a_readme_that_matches_github_passes() -> None:
    rows = roadmap.roadmap_rows(_readme(*GOOD))
    assert rows[0] == ("M2", "Custom procedural terrain", None)
    assert len(rows) == 4, "rows after the Roadmap section must not count"
    assert roadmap.compare(rows, MILESTONES, EPICS) == []


def test_the_old_plan_fails() -> None:
    old = (
        GOOD[1],
        "| M4 — Local image-to-3D | Next |",
        f"| M5 — Complete prompt-to-world | [#29]({ISSUES}29) | Planned |",
    )
    problems = roadmap.compare(roadmap.roadmap_rows(_readme(*old)), MILESTONES, EPICS)
    assert any('calls M5 "Complete prompt-to-world"' in p for p in problems)
    assert any("M4 Build by chatting is missing" in p for p in problems), "a row without an epic column isn't a row"


@pytest.mark.parametrize(
    ("row", "expected"),
    [
        (f"| M4 — Build by chatting | [#29]({ISSUES}29) | Next |", "which isn't M4's epic"),
        ("| M4 — Build by chatting | — | Next |", "doesn't link its epic"),
        (f"| M11 — Something new | [#99]({ISSUES}99) | Planned |", "GitHub has no milestone M11"),
    ],
)
def test_wrong_epics_and_unknown_milestones_fail(row: str, expected: str) -> None:
    rows = roadmap.roadmap_rows(_readme(GOOD[1], row, GOOD[3]))
    assert any(expected in p for p in roadmap.compare(rows, MILESTONES, EPICS))


def test_a_link_that_points_elsewhere_fails() -> None:
    with pytest.raises(ValueError, match="shows #20 but links issue 21"):
        roadmap.roadmap_rows(_readme(f"| M4 — Build by chatting | [#20]({ISSUES}21) | Next |"))


def test_roadmap_md_keeps_records_not_a_plan() -> None:
    records = "# Roadmap\n\n## M0 — Foundation (complete)\n\n## M3 — Assets\n\n## Milestone 4 onward\n"
    assert roadmap.plan_copies(records, MILESTONES) == []
    plan = records + "\n## M4 — Local image-to-3D (next)\n"
    assert any("section for M4" in p for p in roadmap.plan_copies(plan, MILESTONES))
    finished = dict(MILESTONES, M4=("Build by chatting", True))
    assert roadmap.plan_copies(plan, finished) == []


def test_the_repository_readme_parses() -> None:
    rows = roadmap.roadmap_rows((ROOT / "README.md").read_text(encoding="utf-8"))
    assert [key for key, _title, _epic in rows][:3] == ["M0", "M1", "M2"]
    assert all(epic is not None for key, _title, epic in rows if key not in ("M0", "M1", "M2"))
