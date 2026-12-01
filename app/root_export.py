"""JSON export: whole project or whole database (admin backup)."""
from __future__ import annotations

import sqlite3

from . import db as dbm
from .auth import now
from .board_config import list_columns, list_swimlanes
from .models import list_milestones, project_members, refresh_milestones
from .tags import list_tags

EXPORT_TABLES = (
    "users", "projects", "project_members", "swimlanes", "columns", "milestones", "tasks",
    "subtasks", "comments", "tags", "task_tags", "task_links", "attachments", "activities",
    "transitions",
)


def export_project(c: sqlite3.Connection, project: sqlite3.Row) -> dict:
    pid = project["id"]
    refresh_milestones(c, pid)
    task_ids = [r["id"] for r in c.execute("SELECT id FROM tasks WHERE project_id = ?", (pid,))]
    marks = ",".join("?" for _ in task_ids) or "NULL"
    data: dict = {"exported_at": now(), "project": dict(project)}
    data["columns"] = list_columns(c, pid)
    data["swimlanes"] = list_swimlanes(c, pid)
    data["milestones"] = list_milestones(c, pid)
    data["tags"] = list_tags(c, pid)
    data["members"] = project_members(c, pid)
    data["tasks"] = [dict(r) for r in c.execute(
        "SELECT * FROM tasks WHERE project_id = ? ORDER BY id", (pid,)
    ).fetchall()]
    data["subtasks"] = [dict(r) for r in c.execute(
        f"SELECT s.* FROM subtasks s WHERE s.task_id IN ({marks}) ORDER BY s.task_id, s.position",
        task_ids,
    ).fetchall()]
    data["comments"] = [dict(r) for r in c.execute(
        f"SELECT * FROM comments WHERE task_id IN ({marks}) ORDER BY task_id, id", task_ids
    ).fetchall()]
    data["task_tags"] = [dict(r) for r in c.execute(
        f"SELECT * FROM task_tags WHERE task_id IN ({marks})", task_ids
    ).fetchall()]
    data["task_links"] = [dict(r) for r in c.execute(
        f"SELECT * FROM task_links WHERE task_id IN ({marks}) "
        f"OR other_task_id IN ({marks})", [*task_ids, *task_ids]
    ).fetchall()]
    data["attachments"] = [dict(r) for r in c.execute(
        "SELECT id, task_id, filename, size, content_type, uploaded_by, created_at "
        f"FROM attachments WHERE task_id IN ({marks})", task_ids
    ).fetchall()]
    data["transitions"] = [dict(r) for r in c.execute(
        "SELECT * FROM transitions WHERE project_id = ? ORDER BY id", (pid,)
    ).fetchall()]
    data["activities"] = [dict(r) for r in c.execute(
        "SELECT * FROM activities WHERE project_id = ? ORDER BY id", (pid,)
    ).fetchall()]
    return data


def export_database(c: sqlite3.Connection) -> dict:
    dump = {
        "exported_at": now(),
        "app_version": dbm.APP_VERSION,
        "schema_version": dbm.get_setting(c, "schema_version"),
        "tables": {},
    }
    for table in EXPORT_TABLES:  # constant whitelist, never user input
        rows = [dict(r) for r in c.execute(f"SELECT * FROM {table}").fetchall()]
        if table == "users":
            for r in rows:
                r.pop("password_hash", None)
                r.pop("api_token", None)
        dump["tables"][table] = rows
    return dump
