"""Say which suggested programs have to be looked up again (#447).

The studio suggests programs that take a sound further, with a price, the formats and a label with its reason
(`frontend/src/studios/studios.json`). All of that changes. An entry that nobody checked for six months may be wrong,
so a scheduled run on GitHub opens a ticket that names it. It never holds up a pull request.

    python scripts/check_studios.py            says what is old, and changes nothing
    python scripts/check_studios.py --ticket   opens a ticket, or brings the open one up to date (needs `gh`)
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIST = ROOT / "frontend" / "src" / "studios" / "studios.json"
SIX_MONTHS = timedelta(days=183)
TITLE = "Look up the suggested programs again: prices, formats and labels may have changed"


def old_ones(studios: list[dict], today: date) -> list[dict]:
    """The entries that nobody looked up for six months, the oldest first."""
    old = [item for item in studios if today - date.fromisoformat(item["checked"]) > SIX_MONTHS]
    return sorted(old, key=lambda item: item["checked"])


def ticket(old: list[dict]) -> str:
    lines = []
    for item in old:
        sources = dict.fromkeys(use["source"] for use in item["for"] if use.get("source"))
        links = ", ".join(f"[source {i}]({link})" for i, link in enumerate(sources, 1))
        lines.append(f"- [ ] [{item['name']}]({item['page']}), last looked up on {item['checked']}"
                     + (f". Its labels rest on {links}" if links else ""))
    return "\n".join([
        "## What's wrong now", "",
        "The studio suggests these programs, and what it says about them is more than six months old.", "",
        *lines, "",
        "## What good looks like", "",
        "- [ ] Price, formats and systems are read again at the maker's own page",
        "- [ ] Each label still has a reason that its source shows. If not, the label goes",
        "- [ ] `checked` in `frontend/src/studios/studios.json` has the new day", "",
        "## Details", "", "- Estimate: S", "- Cost: None", "- New model or dependency: None",
        "- Data leaving the PC: None", "- Part of #447", "",
        "Opened by the scheduled check `studios.yml`.",
    ])


def _gh(*args: str, body: str | None = None) -> str:
    return subprocess.run(["gh", *args], input=body, capture_output=True, text=True, encoding="utf-8",
                          check=True).stdout


def open_ticket(body: str) -> str:
    """One open ticket at a time: the same one is brought up to date."""
    known = [item for item in json.loads(_gh("issue", "list", "--state", "open", "--limit", "500", "--json",
                                             "number,title")) if item["title"] == TITLE]
    if known:
        _gh("issue", "edit", str(known[0]["number"]), "--body-file", "-", body=body)
        return f"Ticket #{known[0]['number']} is up to date."
    labels = ("type: chore", "area: assets", "priority: medium", "agent: strong model",
              "project: professional quality")
    return _gh("issue", "create", "--title", TITLE, "--body-file", "-",
               *(part for label in labels for part in ("--label", label)), body=body).strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ticket", action="store_true", help="open a ticket on GitHub for what is old")
    args = parser.parse_args()
    old = old_ones(json.loads(LIST.read_text(encoding="utf-8")), date.today())
    if not old:
        print("Every suggested program was looked up in the last six months.")
        return 0
    print(f"Look these up again: {', '.join(item['name'] for item in old)}.")
    if args.ticket:
        print(open_ticket(ticket(old)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
