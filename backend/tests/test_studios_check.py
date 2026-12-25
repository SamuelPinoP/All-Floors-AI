"""The scheduled look at the programs that the studio suggests (#447)."""

import json
import sys
from datetime import date

import pytest

from tests.conftest import ROOT

sys.path.insert(0, str(ROOT / "scripts"))
import check_studios  # noqa: E402

FRESH = {"name": "New", "page": "https://new.example", "checked": "2027-05-01", "for": [{"kind": "sound"}]}
OLD = {"name": "Old", "page": "https://old.example", "checked": "2026-12-25",
       "for": [{"source": "https://why.example"}, {"source": "https://why.example"}]}


def test_an_entry_is_old_after_six_months():
    assert check_studios.old_ones([FRESH, OLD], date(2027, 6, 20)) == []
    assert check_studios.old_ones([FRESH, OLD], date(2027, 7, 1)) == [OLD]
    assert [item["name"] for item in check_studios.old_ones([FRESH, OLD], date(2028, 1, 1))] == ["Old", "New"]


def test_the_ticket_names_what_to_look_up_and_where():
    said = check_studios.ticket([OLD])
    assert "- [ ] [Old](https://old.example), last looked up on 2026-12-25" in said
    assert said.count("https://why.example") == 1 and "Part of #447" in said


@pytest.mark.parametrize("known", [[], [{"number": 7, "title": check_studios.TITLE}]])
def test_there_is_only_one_open_ticket(monkeypatch, known):
    ran = []

    def gh(*args, body=None):
        ran.append((args[:2], body))
        return json.dumps(known) if args[1] == "list" else "https://github.com/a/b/issues/8\n"

    monkeypatch.setattr(check_studios, "_gh", gh)
    said = check_studios.open_ticket("words")
    assert ran[1] == (("issue", "edit" if known else "create"), "words")
    assert ("#7" if known else "issues/8") in said


def test_the_real_list_can_be_read():
    listed = json.loads(check_studios.LIST.read_text(encoding="utf-8"))
    assert check_studios.old_ones(listed, date(2026, 12, 26)) == []
    assert check_studios.ticket(listed).count("- [ ] [") == len(listed)
