"""SQLite project store.

One file, no server to install. Project documents are stored as JSON so the
format stays inspectable and portable.
"""

from __future__ import annotations

import json
import sqlite3
import uuid
import zlib
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.services import created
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
    master_id TEXT,
    place TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS floor_versions (
    id TEXT PRIMARY KEY,
    content BLOB NOT NULL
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
CREATE TABLE IF NOT EXISTS kept_spells (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    spell TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS created (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    entry TEXT NOT NULL,
    name TEXT,
    gone INTEGER NOT NULL DEFAULT 0
);
"""


# Counts up when a release changes how worlds are saved, so that they are copied first.
DATA_VERSION = 2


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
                                 ("base", "TEXT"), ("master_id", "TEXT"), ("place", "TEXT")):
                if column not in columns:
                    con.execute(f"ALTER TABLE projects ADD COLUMN {column} {kind}")
            # A deleted project can be brought back until the app starts again.
            con.execute("DELETE FROM projects WHERE deleted_at IS NOT NULL")
            con.execute("""UPDATE projects SET master_id=NULL, place=NULL
                           WHERE master_id IS NOT NULL AND master_id NOT IN (SELECT id FROM projects)""")
            self._drop_old_floors(con)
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
            "master_id": row["master_id"],
            "place": _loads(row["place"]),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def list_projects(self) -> list[dict[str, Any]]:
        with self._connect() as con:
            # SQLite reads the two values out of the JSON itself: parsing every saved
            # scene in Python makes the list slow once there are a few dozen.
            rows = con.execute(
                """SELECT id, name, prompt, updated_at, picture_at, preview IS NOT NULL AS has_preview, place,
                          (SELECT master.id FROM projects AS master WHERE master.id = projects.master_id
                           AND master.deleted_at IS NULL) AS master_id,
                          CASE WHEN json_valid(preview)
                               THEN json_extract(preview, '$.stats.object_count') END AS object_count,
                          CASE WHEN json_valid(preview)
                               THEN json_extract(preview, '$.terrain.size_m') END AS size_m,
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
                # A floor stands under its master, and shows by itself while that one is deleted.
                "master_id": row["master_id"],
                "place": _loads(row["place"]) if row["master_id"] else None,
                "size_m": row["size_m"],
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
        if created.brought(entry):
            self.note_created([entry])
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

    def kept_spells(self) -> list[dict[str, Any]]:
        """Spells that were kept for any world, the newest first."""
        with self._connect() as con:
            rows = con.execute("SELECT id, spell FROM kept_spells ORDER BY at DESC, rowid DESC").fetchall()
        return [{"id": row["id"], "spell": spell} for row in rows if (spell := _loads(row["spell"]))]

    def keep_spell(self, spell: dict[str, Any], most: int) -> dict[str, Any] | None:
        """Keeps a spell for other worlds, or gives None when there are too many. The same one is kept once."""
        written = json.dumps(spell, sort_keys=True)
        with self._connect() as con:
            same = con.execute("SELECT id FROM kept_spells WHERE spell=?", (written,)).fetchone()
            if same:
                return {"id": same["id"], "spell": spell}
            if con.execute("SELECT COUNT(*) FROM kept_spells").fetchone()[0] >= most:
                return None
            kept = uuid.uuid4().hex[:12]
            con.execute("INSERT INTO kept_spells (id, at, spell) VALUES (?, ?, ?)", (kept, _now(), written))
        return {"id": kept, "spell": spell}

    def drop_spell(self, kept: str) -> bool:
        with self._connect() as con:
            return con.execute("DELETE FROM kept_spells WHERE id=?", (kept,)).rowcount > 0

    def created(self) -> dict[str, dict[str, Any]]:
        """All that people made or brought in, in any world, the newest first."""
        with self._connect() as con:
            looked = con.execute("SELECT 1 FROM created WHERE id='looked'").fetchone()
            worlds = [] if looked else [row["id"] for row in con.execute(
                "SELECT id FROM projects WHERE deleted_at IS NULL ORDER BY updated_at, rowid")]
        if not looked:
            # Once, for the worlds from before there was a list.
            for world in worlds:
                if project := self.get(world):
                    self.note_created(created.in_world(project), project.get("updated_at"))
            with self._connect() as con:
                con.execute("INSERT OR IGNORE INTO created (id, at, entry, gone) VALUES ('looked', ?, '{}', 1)",
                            (_now(),))
        with self._connect() as con:
            rows = con.execute(
                "SELECT id, entry, name FROM created WHERE gone=0 ORDER BY at DESC, rowid DESC").fetchall()
        return {row["id"]: entry | ({"label": row["name"]} if row["name"] else {})
                for row in rows if (entry := _loads(row["entry"]))}

    def note_created(self, entries: list[dict[str, Any]], at: str | None = None) -> None:
        """Remembers things for any world. One that was taken out of the list stays out, and a new name stays."""
        with self._connect() as con:
            for entry in entries:
                con.execute("""INSERT INTO created (id, at, entry) VALUES (?, ?, ?)
                               ON CONFLICT(id) DO UPDATE SET at=excluded.at, entry=excluded.entry""",
                            (entry["id"], at or _now(), json.dumps(entry)))
            con.execute("""DELETE FROM created WHERE id != 'looked' AND id NOT IN
                           (SELECT id FROM created ORDER BY gone, at DESC, rowid DESC LIMIT ?)""", (created.MOST,))

    def name_created(self, made: str, name: str) -> bool:
        with self._connect() as con:
            return con.execute("UPDATE created SET name=? WHERE id=? AND gone=0", (name, made)).rowcount > 0

    def drop_created(self, made: str) -> bool:
        """Takes a thing out of the list. The worlds that use it keep theirs."""
        with self._connect() as con:
            return con.execute("UPDATE created SET gone=1 WHERE id=? AND gone=0", (made,)).rowcount > 0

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
            # A copy of a floor is a world of its own, since its place on the master is taken.
            rows = [dict(row) | {"id": copy_id, "name": f"{row['name'][:55]} copy", "master_id": None, "place": None}]
            # A copy of a master has floors of its own.
            rows += [dict(floor) | {"id": "p_" + uuid.uuid4().hex[:10], "master_id": copy_id, "was": floor["id"]}
                     for floor in con.execute(
                         "SELECT * FROM projects WHERE master_id=? AND deleted_at IS NULL", (project_id,))]
            for copied in rows:
                was = project_id if copied["id"] == copy_id else copied.pop("was")
                copied |= {"created_at": _now(), "updated_at": _now()}
                con.execute(
                    f"INSERT INTO projects ({', '.join(copied)}) VALUES ({', '.join('?' * len(copied))})",
                    tuple(copied.values()),
                )
                con.execute("INSERT INTO talks (project_id, person_id, at, you, they, source) "
                            "SELECT ?, person_id, at, you, they, source FROM talks WHERE project_id=? ORDER BY number",
                            (copied["id"], was))
        return self.get(copy_id)

    # ------------------------------------------------------------ a master and its floors
    def floors(self, master_id: str) -> list[dict[str, Any]]:
        """The worlds under a master, by number, without their scenes."""
        with self._connect() as con:
            rows = con.execute(
                """SELECT id, name, prompt, place, picture_at, updated_at, preview IS NOT NULL AS has_preview,
                          CASE WHEN json_valid(preview)
                               THEN json_extract(preview, '$.stats.object_count') END AS object_count
                   FROM projects WHERE master_id=? AND deleted_at IS NULL""", (master_id,)).fetchall()
        floors = [dict(row) | {"place": _loads(row["place"]), "has_preview": bool(row["has_preview"]),
                               "object_count": row["object_count"] or 0} for row in rows]
        return sorted(floors, key=lambda floor: floor["place"]["number"])

    def raw_scene(self, project_id: str) -> str | None:
        """A world's scene and its plan as they are saved, to tell whether they are still the same."""
        with self._connect() as con:
            row = con.execute("SELECT preview, blueprint FROM projects WHERE id=? AND deleted_at IS NULL",
                              (project_id,)).fetchone()
        return row["preview"] + (row["blueprint"] or "") if row and row["preview"] else None

    def set_place(self, project_id: str, master_id: str | None, place: dict[str, Any] | None) -> dict[str, Any] | None:
        """Put a world under a master at a place there, or let it stand by itself. Its own scene stays as it is."""
        with self._connect() as con:
            con.execute("UPDATE projects SET master_id=?, place=? WHERE id=?",
                        (master_id, json.dumps(place) if place else None, project_id))
        return self.get(project_id)

    def keep_floor(self, version: str, content: dict[str, Any]) -> None:
        """Keep a floor as it goes into its master, so that the master can be made again whatever happens to it."""
        packed = zlib.compress(json.dumps(content, separators=(",", ":")).encode(), 6)
        with self._connect() as con:
            con.execute("INSERT OR IGNORE INTO floor_versions (id, content) VALUES (?, ?)", (version, packed))

    def kept_floor(self, version: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT content FROM floor_versions WHERE id=?", (version,)).fetchone()
        return json.loads(zlib.decompress(row["content"])) if row else None

    @staticmethod
    def _drop_old_floors(con: sqlite3.Connection) -> None:
        """Forget the versions of floors that no master has in it, nor in a step that can be undone."""
        used: set[str] = set()
        for row in con.execute("""SELECT scene_edits, edit_history FROM projects
                                  WHERE scene_edits LIKE '%bring_floor%' OR edit_history LIKE '%bring_floor%'"""):
            edits = list(_loads(row["scene_edits"]) or [])
            for entry in (_loads(row["edit_history"]) or {}).get("entries") or []:
                edits += entry.get("edits") or []
            used |= {edit["version"] for edit in edits if edit.get("type") == "bring_floor"}
        old = [(row["id"],) for row in con.execute("SELECT id FROM floor_versions") if row["id"] not in used]
        con.executemany("DELETE FROM floor_versions WHERE id=?", old)

    def save_picture(self, project_id: str, picture: bytes) -> str | None:
        """Keep a picture of the world for the home screen. Not an edit, so updated_at stays."""
        stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        with self._connect() as con:
            saved = con.execute("UPDATE projects SET picture=?, picture_at=? WHERE id=? AND deleted_at IS NULL",
                                (picture, stamp, project_id)).rowcount
        return stamp if saved else None

    def add(self, project: dict[str, Any], picture: bytes | None = None) -> dict[str, Any]:
        """Keep a world that is already made, from a file or cut from a bigger one, as a new project."""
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

    def keep_beginning(self, project_id: str) -> None:
        """Remember the scene as it is now, for a world that its plan can't make again."""
        with self._connect() as con:
            con.execute("UPDATE projects SET base=preview WHERE id=?", (project_id,))

    def base(self, project_id: str) -> dict[str, Any] | None:
        """The scene a world began with, when there is no plan to make it from again."""
        with self._connect() as con:
            row = con.execute("SELECT base FROM projects WHERE id=?", (project_id,)).fetchone()
        return _loads(row["base"]) if row else None

    def picture(self, project_id: str) -> bytes | None:
        with self._connect() as con:
            row = con.execute("SELECT picture FROM projects WHERE id=? AND deleted_at IS NULL",
                              (project_id,)).fetchone()
        return row["picture"] if row else None
