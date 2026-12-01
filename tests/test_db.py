"""Database bootstrap, seed data guarantees and init_db idempotency."""
from __future__ import annotations

import os
import sqlite3

import app.db as dbm
from app import seed as seed_mod


# 42
def test_init_db_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setenv("PM_DB_PATH", str(tmp_path / "idem.db"))
    monkeypatch.setenv("PM_UPLOADS_DIR", str(tmp_path / "up"))
    dbm.release()
    dbm.init_db()
    first = dbm.db_stats()
    dbm.init_db()
    dbm.init_db()
    second = dbm.db_stats()
    assert first["counts"]["tasks"] == second["counts"]["tasks"] == 0
    assert second["schema_version"] == str(dbm.SCHEMA_VERSION)
    c = sqlite3.connect(str(tmp_path / "idem.db"))
    tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    for table in ("users", "sessions", "projects", "project_members", "swimlanes", "columns",
                  "milestones", "tasks", "subtasks", "comments", "tags", "task_tags", "task_links",
                  "attachments", "activities", "transitions", "settings"):
        assert table in tables
    indexes = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
    for idx in ("idx_tasks_project_status", "idx_tasks_assignee_status", "idx_tasks_due",
                "idx_activities_project", "idx_transitions_task"):
        assert idx in indexes
    assert c.execute("PRAGMA journal_mode").fetchone()[0].lower() == "wal"
    assert c.execute("PRAGMA foreign_keys").fetchone()[0] in (0, 1)  # per-connection pragma
    c.close()


# 43
def test_seed_data_meets_spec(seeded, conn):
    row = lambda sql: conn.execute(sql).fetchone()[0]  # noqa: E731
    assert row("SELECT COUNT(*) FROM users") == 5
    assert row("SELECT COUNT(*) FROM projects") == 3
    assert sorted(r[0] for r in conn.execute("SELECT key FROM projects")) == ["FAB", "TFLN", "TRN"]
    for pid in (r[0] for r in conn.execute("SELECT id FROM projects")):
        assert row(f"SELECT COUNT(*) FROM swimlanes WHERE project_id = {pid}") == 3
        assert row(f"SELECT COUNT(*) FROM columns WHERE project_id = {pid}") == 6
        assert row(f"SELECT COUNT(*) FROM milestones WHERE project_id = {pid}") >= 3
        assert row(f"SELECT COUNT(*) FROM milestones WHERE project_id = {pid} AND is_hard = 1") >= 1
        assert row(f"SELECT COUNT(*) FROM tasks WHERE project_id = {pid}") >= 12
        assert row(f"SELECT COUNT(DISTINCT column_id) FROM tasks WHERE project_id = {pid}") >= 4
        assert row(
            f"SELECT COUNT(*) FROM tasks WHERE project_id = {pid} AND status = 'open' "
            f"AND due_date < date('now')"
        ) > 0, "each project needs at least one overdue task"
        assert row(f"SELECT COUNT(*) FROM tasks WHERE project_id = {pid} AND status = 'closed'") > 0
        assert row(f"SELECT COUNT(*) FROM transitions WHERE project_id = {pid}") > 0


# 44
def test_seed_rebuild_is_repeatable(seeded):
    first = seed_mod.run(verbose=False)
    second = seed_mod.run(verbose=False)
    assert first == second
    assert second["tasks"] >= 36


# 45
def test_timestamp_format(seeded, conn):
    import re

    pattern = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$")
    for table, column in (("tasks", "created_at"), ("activities", "created_at"),
                          ("transitions", "at"), ("milestones", "due_date")):
        values = [r[0] for r in conn.execute(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL")]
        assert values
        for v in values:
            if table == "milestones":
                assert re.match(r"^\d{4}-\d{2}-\d{2}$", v)
            else:
                assert pattern.match(v), (table, v)
