"""The project store closes every SQLite connection it opens (#4).

`with sqlite3.connect(...) as con:` only commits or rolls back; it never closes
the connection. Each request then leaks one open handle on the database file
until the garbage collector finds it, and on Windows an open handle keeps the
file locked.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.store import Store


@pytest.fixture()
def opened(monkeypatch: pytest.MonkeyPatch) -> list[sqlite3.Connection]:
    """Every connection the store opens during the test, in order."""
    connections: list[sqlite3.Connection] = []
    real_connect = sqlite3.connect

    def tracking_connect(*args, **kwargs):
        con = real_connect(*args, **kwargs)
        connections.append(con)
        return con

    monkeypatch.setattr(sqlite3, "connect", tracking_connect)
    return connections


def _is_closed(con: sqlite3.Connection) -> bool:
    try:
        con.execute("SELECT 1")
    except sqlite3.ProgrammingError:
        return True
    return False


def _sample_generation() -> dict:
    return {
        "name": "Lake valley",
        "prompt": "a lake in a valley",
        "blueprint": {"terrain": {}},
        "plan": {"steps": []},
        "preview": {"stats": {"object_count": 3}},
        "validation": {"ok": True},
        "engine": {"kind": "heuristic", "ai": False},
    }


def test_every_store_operation_closes_its_connection(tmp_path: Path, opened: list[sqlite3.Connection]):
    store = Store(tmp_path / "projects.db")
    store.init()
    project = store.create("Valley")
    store.save_generation(project["id"], **_sample_generation())
    store.rename(project["id"], "Lake valley")
    assert store.count() == 1
    assert [item["name"] for item in store.list_projects()] == ["Lake valley"]
    assert store.get(project["id"])["history"][0]["objects"] == 3
    assert store.delete(project["id"]) is True
    assert store.delete(project["id"]) is False

    assert opened, "the store should have opened connections"
    still_open = [index for index, con in enumerate(opened) if not _is_closed(con)]
    assert still_open == [], f"{len(still_open)} of {len(opened)} connections were left open"


def test_a_failed_save_keeps_the_old_data_and_still_closes_the_connection(
    tmp_path: Path, opened: list[sqlite3.Connection]
):
    store = Store(tmp_path / "projects.db")
    store.init()
    project = store.create("Valley")
    store.save_generation(project["id"], **_sample_generation())

    broken = _sample_generation()
    broken["name"] = "Should not be saved"
    broken["engine"] = {"kind": "heuristic", "ai": False, "not_json": object()}
    with pytest.raises(TypeError):
        store.save_generation(project["id"], **broken)

    saved = store.get(project["id"])
    assert saved["name"] == "Lake valley"
    assert len(saved["history"]) == 1
    assert all(_is_closed(con) for con in opened)
