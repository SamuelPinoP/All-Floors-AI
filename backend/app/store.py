"""SQLite project store.

One file, no server to install. Project documents are stored as JSON so the
format stays inspectable and portable.
"""

from __future__ import annotations

import json
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.services.asset_library import generated_assets

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    blueprint TEXT,
    plan TEXT,
    preview TEXT,
    validation TEXT,
    engine TEXT,
    history TEXT,
    scene_edits TEXT,
    chat_messages TEXT,
    edit_history TEXT,
    asset_library TEXT,
    picture BLOB,
    picture_at TEXT,
    deleted_at TEXT,
    base TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS talks (
    number INTEGER PRIMARY KEY,
    project_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    at TEXT NOT NULL,
    you TEXT NOT NULL,
    they TEXT NOT NULL,
    source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS talks_of ON talks (project_id, person_id);
"""


# Counts up when a release changes how worlds are saved, so that they are copied first.
DATA_VERSION = 1


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _loads(raw: str | None) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return None


class Store:
    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """One unit of work: commit on success, roll back on error, always close.

        `with sqlite3.connect(...)` alone only commits or rolls back. It never
        closes the connection, which leaks a handle that locks the file on Windows.
        """
        con = sqlite3.connect(self.db_path, timeout=20)
        try:
            con.row_factory = sqlite3.Row
            con.execute("PRAGMA journal_mode=WAL")
            with con:
                yield con
        finally:
            con.close()

    def _back_up(self) -> None:
        """Copy the saved worlds before a new version of the app first opens them."""
        if not self.db_path.is_file():
            return
        with self._connect() as con:
            if con.execute("PRAGMA user_version").fetchone()[0] >= DATA_VERSION:
                return
            if con.execute("SELECT COUNT(*) FROM sqlite_master WHERE name='projects'").fetchone()[0] == 0:
                return
            folder = self.db_path.parent / "backups"
            folder.mkdir(exist_ok=True)
            stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
            copy = folder / f"worlds-{stamp}.db"
            part = copy.with_suffix(".part")
            part.unlink(missing_ok=True)
            target = sqlite3.connect(part)
            try:
                con.backup(target)
            finally:
                target.close()
            part.replace(copy)

    def init(self) -> None:
        self._back_up()
        with self._connect() as con:
            con.executescript(SCHEMA)
            columns = {row[1] for row in con.execute("PRAGMA table_info(projects)")}
            if "history" not in columns:
                con.execute("ALTER TABLE projects ADD COLUMN history TEXT")
            if "scene_edits" not in columns:
                con.execute("ALTER TABLE projects ADD COLUMN scene_edits TEXT")
            if "chat_messages" not in columns:
                con.execute("ALTER TABLE projects ADD COLUMN chat_messages TEXT")
            if "edit_history" not in columns:
                con.execute("ALTER TABLE projects ADD COLUMN edit_history TEXT")
            if "asset_library" not in columns:
                con.execute("ALTER TABLE projects ADD COLUMN asset_library TEXT")
            for column, kind in (("picture", "BLOB"), ("picture_at", "TEXT"), ("deleted_at", "TEXT"),
                                 ("base", "TEXT")):
                if column not in columns:
                    con.execute(f"ALTER TABLE projects ADD COLUMN {column} {kind}")
            # A deleted project can be brought back until the app starts again.
            con.execute("DELETE FROM projects WHERE deleted_at IS NOT NULL")
            con.execute("DELETE FROM talks WHERE project_id NOT IN (SELECT id FROM projects)")
            con.execute(f"PRAGMA user_version = {DATA_VERSION}")

    def count(self) -> int:
        with self._connect() as con:
            return int(con.execute("SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL").fetchone()[0])

    def _row_to_project(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["name"],
            "prompt": row["prompt"],
            "blueprint": _loads(row["blueprint"]),
            "plan": _loads(row["plan"]),
            "preview": _loads(row["preview"]),
            "validation": _loads(row["validation"]),
            "engine": _loads(row["engine"]),
            "history": _loads(row["history"]) or [],
            "scene_edits": _loads(row["scene_edits"]) or [],
            "chat_messages": _loads(row["chat_messages"]) or [],
            "edit_history": _loads(row["edit_history"]) or {"entries": [], "cursor": 0},
            "asset_library": generated_assets((_loads(row["preview"]) or {}).get("objects") or [],
                                              _loads(row["asset_library"]) or {}),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def list_projects(self) -> list[dict[str, Any]]:
        with self._connect() as con:
            # SQLite reads the two values out of the JSON itself: parsing every saved
            # scene in Python makes the list slow once there are a few dozen.
            rows = con.execute(
                """SELECT id, name, prompt, updated_at, picture_at, preview IS NOT NULL AS has_preview,
                          CASE WHEN json_valid(preview)
                               THEN json_extract(preview, '$.stats.object_count') END AS object_count,
                          CASE WHEN json_valid(engine) THEN json_extract(engine, '$.kind') END AS engine
                   FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC"""
            ).fetchall()
        return [
            {
                "id": row["id"],
                "name": row["name"],
                "prompt": row["prompt"],
                "updated_at": row["updated_at"],
                "object_count": row["object_count"] or 0,
                "engine": row["engine"],
                "has_preview": bool(row["has_preview"]),
                "picture_at": row["picture_at"],
            }
            for row in rows
        ]

    def get(self, project_id: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL", (project_id,)).fetchone()
        return self._row_to_project(row) if row else None

    def create(self, name: str | None = None, prompt: str = "") -> dict[str, Any]:
        project_id = "p_" + uuid.uuid4().hex[:10]
        stamp = _now()
        name = (name or "Untitled Environment").strip()[:60] or "Untitled Environment"
        with self._connect() as con:
            con.execute(
                "INSERT INTO projects (id, name, prompt, created_at, updated_at) VALUES (?,?,?,?,?)",
                (project_id, name, prompt, stamp, stamp),
            )
        project = self.get(project_id)
        assert project is not None
        return project

    def save_generation(
        self,
        project_id: str,
        *,
        name: str,
        prompt: str,
        blueprint: dict[str, Any],
        plan: dict[str, Any],
        preview: dict[str, Any],
        validation: dict[str, Any],
        engine: dict[str, Any],
        record_history: bool = True,
        scene_edits: list[dict[str, Any]] | None = None,
        edit_history: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self._connect() as con:
            row = con.execute(
                """SELECT name, json_extract(blueprint, '$.name') AS made_as, history, scene_edits, edit_history,
                   preview, asset_library FROM projects WHERE id=?""",
                (project_id,),
            ).fetchone()
            if row and row["made_as"] and row["name"] != row["made_as"]:
                name = row["name"]  # The person renamed this world, so an edit or an undo keeps their name.
            library = generated_assets(((_loads(row["preview"]) if row else None) or {}).get("objects") or [],
                                       (_loads(row["asset_library"]) if row else None) or {})
            library = generated_assets(preview.get("objects") or [], library)
            history = (_loads(row["history"]) if row else None) or []
            saved_edits = scene_edits if scene_edits is not None else (_loads(row["scene_edits"]) if row else None)
            saved_edits = saved_edits or []
            saved_edit_history = edit_history if edit_history is not None else (
                {"entries": [], "cursor": 0} if record_history else (_loads(row["edit_history"]) if row else None)
            )
            if record_history:
                history.append(
                    {
                        "prompt": prompt,
                        "name": name,
                        "engine": engine.get("kind", "unknown"),
                        "ai": bool(engine.get("ai")),
                        "at": _now(),
                        "objects": int((preview.get("stats") or {}).get("object_count", 0)),
                    }
                )
                history = history[-20:]
            con.execute(
                """UPDATE projects SET name=?, prompt=?, blueprint=?, plan=?, preview=?,
                   validation=?, engine=?, history=?, scene_edits=?, edit_history=?, asset_library=?, updated_at=?
                   WHERE id=?""",
                (
                    name,
                    prompt,
                    json.dumps(blueprint),
                    json.dumps(plan),
                    json.dumps(preview),
                    json.dumps(validation),
                    json.dumps(engine),
                    json.dumps(history),
                    json.dumps(saved_edits),
                    json.dumps(saved_edit_history or {"entries": [], "cursor": 0}),
                    json.dumps(library),
                    _now(),
                    project_id,
                ),
            )
        project = self.get(project_id)
        assert project is not None
        return project

    def save_asset(self, project_id: str, entry: dict[str, Any]) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT asset_library, preview FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                return None
            library = generated_assets((_loads(row["preview"]) or {}).get("objects") or [],
                                       _loads(row["asset_library"]) or {})
            if entry["id"] in library:
                return self.get(project_id)
            library[entry["id"]] = entry
            con.execute("UPDATE projects SET asset_library=?, updated_at=? WHERE id=?",
                        (json.dumps(library), _now(), project_id))
        return self.get(project_id)

    def rename(self, project_id: str, name: str) -> dict[str, Any] | None:
        with self._connect() as con:
            con.execute(
                "UPDATE projects SET name=?, updated_at=? WHERE id=?",
                (name.strip()[:60] or "Untitled Environment", _now(), project_id),
            )
        return self.get(project_id)

    def append_chat(self, project_id: str, turn: dict[str, Any]) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT chat_messages FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                return None
            messages = _loads(row["chat_messages"]) or []
            messages.append({"id": uuid.uuid4().hex, "at": _now(), **turn})
            con.execute("UPDATE projects SET chat_messages=?, updated_at=? WHERE id=?",
                        (json.dumps(messages), _now(), project_id))
        return self.get(project_id)

    def change_chat(self, project_id: str, turn_id: str, change: dict[str, Any]) -> dict[str, Any] | None:
        """Writes something into one message of a project's chat."""
        with self._connect() as con:
            row = con.execute("SELECT chat_messages FROM projects WHERE id=?", (project_id,)).fetchone()
            messages = (_loads(row["chat_messages"]) or []) if row else []
            turn = next((each for each in messages if each.get("id") == turn_id), None)
            if turn is None:
                return None
            turn.update(change)
            con.execute("UPDATE projects SET chat_messages=?, updated_at=? WHERE id=?",
                        (json.dumps(messages), _now(), project_id))
        return self.get(project_id)

    def talks(self, project_id: str, person_id: str, last: int = 60) -> list[dict[str, Any]]:
        """What somebody in a world remembers of you, oldest first."""
        with self._connect() as con:
            rows = con.execute("SELECT at, you, they, source FROM talks WHERE project_id=? AND person_id=? "
                               "ORDER BY number DESC LIMIT ?", (project_id, person_id, last)).fetchall()
        return [dict(row) for row in reversed(rows)]

    def remember(self, project_id: str, person_id: str, you: str, they: str, source: str) -> None:
        with self._connect() as con:
            con.execute("INSERT INTO talks (project_id, person_id, at, you, they, source) VALUES (?, ?, ?, ?, ?, ?)",
                        (project_id, person_id, _now(), you, they, source))

    def forget(self, project_id: str, person_id: str) -> int:
        with self._connect() as con:
            return con.execute("DELETE FROM talks WHERE project_id=? AND person_id=?", (project_id, person_id)).rowcount

    def delete(self, project_id: str) -> bool:
        """Hide a project. restore() brings it back; the next start removes it for good."""
        with self._connect() as con:
            deleted = con.execute("UPDATE projects SET deleted_at=? WHERE id=? AND deleted_at IS NULL",
                                  (_now(), project_id)).rowcount
        return deleted > 0

    def restore(self, project_id: str) -> dict[str, Any] | None:
        with self._connect() as con:
            con.execute("UPDATE projects SET deleted_at=NULL WHERE id=?", (project_id,))
        return self.get(project_id)

    def duplicate(self, project_id: str) -> dict[str, Any] | None:
        copy_id = "p_" + uuid.uuid4().hex[:10]
        with self._connect() as con:
            row = con.execute("SELECT * FROM projects WHERE id=? AND deleted_at IS NULL", (project_id,)).fetchone()
            if row is None:
                return None
            copied = dict(row) | {"id": copy_id, "name": f"{row['name'][:55]} copy", "created_at": _now(),
                                  "updated_at": _now()}
            con.execute(
                f"INSERT INTO projects ({', '.join(copied)}) VALUES ({', '.join('?' * len(copied))})",
                tuple(copied.values()),
            )
            con.execute("INSERT INTO talks (project_id, person_id, at, you, they, source) "
                        "SELECT ?, person_id, at, you, they, source FROM talks WHERE project_id=? ORDER BY number",
                        (copy_id, project_id))
        return self.get(copy_id)

    def save_picture(self, project_id: str, picture: bytes) -> str | None:
        """Keep a picture of the world for the home screen. Not an edit, so updated_at stays."""
        stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        with self._connect() as con:
            saved = con.execute("UPDATE projects SET picture=?, picture_at=? WHERE id=? AND deleted_at IS NULL",
                                (picture, stamp, project_id)).rowcount
        return stamp if saved else None

    def add(self, project: dict[str, Any], picture: bytes | None = None) -> dict[str, Any]:
        """Keep a world that came from a file, as a new project."""
        project_id, stamp = "p_" + uuid.uuid4().hex[:10], _now()
        columns = ("blueprint", "plan", "preview", "validation", "engine", "history", "scene_edits",
                   "chat_messages", "edit_history", "asset_library", "base")
        with self._connect() as con:
            con.execute(
                f"""INSERT INTO projects (id, name, prompt, created_at, updated_at, picture, picture_at,
                    {', '.join(columns)}) VALUES ({', '.join('?' * (7 + len(columns)))})""",
                (project_id, project["name"][:60], project.get("prompt", ""), stamp, stamp, picture,
                 stamp if picture else None, *(json.dumps(project.get(column)) for column in columns)),
            )
        added = self.get(project_id)
        assert added is not None
        return added

    def base(self, project_id: str) -> dict[str, Any] | None:
        """The scene a world from a file began with, when there is no plan to make it from again."""
        with self._connect() as con:
            row = con.execute("SELECT base FROM projects WHERE id=?", (project_id,)).fetchone()
        return _loads(row["base"]) if row else None

    def picture(self, project_id: str) -> bytes | None:
        with self._connect() as con:
            row = con.execute("SELECT picture FROM projects WHERE id=? AND deleted_at IS NULL",
                              (project_id,)).fetchone()
        return row["picture"] if row else None
