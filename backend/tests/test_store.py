"""The project store closes every SQLite connection it opens (#4).

`with sqlite3.connect(...) as con:` only commits or rolls back; it never closes
the connection. Each request then leaks one open handle on the database file
until the garbage collector finds it, and on Windows an open handle keeps the
file locked.
"""

from __future__ import annotations

import json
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
    assert store.get(project["id"])["scene_edits"] == []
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


def test_init_adds_scene_edit_storage_to_an_existing_database(tmp_path: Path):
    db_path = tmp_path / "older-projects.db"
    con = sqlite3.connect(db_path)
    try:
        con.execute(
            """CREATE TABLE projects (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '',
                blueprint TEXT, plan TEXT, preview TEXT, validation TEXT, engine TEXT,
                history TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            )"""
        )
        con.commit()
    finally:
        con.close()

    store = Store(db_path)
    store.init()
    project = store.create("Existing project")
    assert project["scene_edits"] == []
    con = sqlite3.connect(db_path)
    try:
        columns = {row[1] for row in con.execute("PRAGMA table_info(projects)")}
    finally:
        con.close()
    assert "scene_edits" in columns


def test_the_packaged_sample_is_the_one_the_app_builds(tmp_path, monkeypatch):
    from app import sample

    assert not sample.PREBUILT.exists(), "The finished sample belongs in the Windows package only."
    built = json.loads(json.dumps(sample.build_sample()))
    monkeypatch.setattr(sample, "PREBUILT", tmp_path / "prebuilt.json")
    sample.write_prebuilt(sample.PREBUILT)
    monkeypatch.setattr(sample, "build_sample", lambda: pytest.fail("The packaged sample was not used."))
    store = Store(tmp_path / "test.db")
    store.init()
    seeded = sample.ensure_sample(store)
    assert seeded["name"] == built["name"] and seeded["blueprint"] == built["blueprint"]
    assert seeded["preview"]["objects"] == built["preview"]["objects"]
    assert sample.ensure_sample(store) is None


def test_worlds_are_copied_once_before_a_new_version_opens_them(tmp_path: Path, opened: list[sqlite3.Connection]):
    path = tmp_path / "projects.db"
    store = Store(path)
    store.init()
    assert not (tmp_path / "backups").exists(), "a new installation has nothing to copy"
    project = store.create("Valley")
    con = sqlite3.connect(path)
    con.execute("PRAGMA user_version = 0")  # as the versions before 0.6 left it
    con.close()

    Store(path).init()
    copies = list((tmp_path / "backups").iterdir())
    assert len(copies) == 1 and copies[0].suffix == ".db"
    assert [item["id"] for item in Store(copies[0]).list_projects()] == [project["id"]]
    Store(path).init()
    assert len(list((tmp_path / "backups").glob("worlds-*.db"))) == 1
    assert all(_is_closed(item) for item in opened)

