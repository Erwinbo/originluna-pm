"""SQLite plumbing: connection, transactions, idempotent schema migration.

All paths derive from ``PM_DB_PATH`` (default ``data/pm.db``); tests point it at
a temporary directory before the handler is imported.
"""
from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

APP_VERSION = "1.0.0"
SCHEMA_VERSION = 1
BASE_DIR = Path(__file__).resolve().parent.parent
SCHEMA_FILE = Path(__file__).resolve().parent / "schema.sql"

DEFAULT_DB_PATH = "data/pm.db"
DEFAULT_SESSION_DAYS = 30


def db_path() -> Path:
    """Resolve the database location at call time (env may change per test)."""
    raw = os.environ.get("PM_DB_PATH") or DEFAULT_DB_PATH
    path = Path(raw)
    if not path.is_absolute():
        path = BASE_DIR / path
    return path


def data_dir() -> Path:
    return db_path().parent


def uploads_dir() -> Path:
    raw = os.environ.get("PM_UPLOADS_DIR")
    if raw:
        path = Path(raw)
        return path if path.is_absolute() else BASE_DIR / path
    return data_dir() / "uploads"


def session_days() -> int:
    try:
        return max(1, int(os.environ.get("PM_SESSION_DAYS") or DEFAULT_SESSION_DAYS))
    except ValueError:
        return DEFAULT_SESSION_DAYS


def connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 10000")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


# ---------------------------------------------------------------------------
# Request-scoped dependency (one connection + one explicit transaction)
#
# FastAPI runs sync dependencies and sync endpoints in a worker-thread pool, and
# a request may be resumed on a different worker than the one that opened its
# connection. The state below is therefore *per thread*: sharing one sqlite3
# connection across threads raises "SQLite objects created in a thread can only
# be used in that same thread" and, worse, lets two requests interleave a single
# transaction. One connection per thread is safe, cheap, and WAL-friendly.
# ---------------------------------------------------------------------------
import threading

_state = threading.local()


def _slot() -> dict:
    slot = getattr(_state, "slot", None)
    if slot is None:
        slot = {"conn": None, "depth": 0}
        _state.slot = slot
    return slot


def _close():
    slot = _slot()
    conn_obj = slot["conn"]
    slot["conn"] = None
    slot["depth"] = 0
    if conn_obj is not None:
        try:
            conn_obj.close()
        except sqlite3.Error:
            pass


def conn() -> sqlite3.Connection:
    """Return this thread's connection, opening it lazily."""
    slot = _slot()
    if slot["conn"] is None:
        slot["conn"] = connect()
    return slot["conn"]


class RequestConnection:
    """Thread-resolving handle yielded by :func:`get_db`.

    FastAPI may run the dependency and the endpoint on *different* worker
    threads of the same request. A raw sqlite3.Connection cannot cross threads,
    so endpoints receive this proxy: every attribute access resolves to the
    calling thread's own connection (the same one :func:`tx` uses).
    """

    __slots__ = ()

    def __getattr__(self, name):
        return getattr(conn(), name)

    def execute(self, *args, **kwargs):
        return conn().execute(*args, **kwargs)

    def executemany(self, *args, **kwargs):
        return conn().executemany(*args, **kwargs)

    def executescript(self, *args, **kwargs):
        return conn().executescript(*args, **kwargs)

    def cursor(self, *args, **kwargs):
        return conn().cursor(*args, **kwargs)

    def commit(self):
        return conn().commit()

    def rollback(self):
        return conn().rollback()

    def close(self):  # closing the handle closes this thread's connection only
        _close()


def get_db():
    """FastAPI dependency: yields a thread-resolving connection handle."""
    try:
        yield RequestConnection()
    finally:
        _close()


@contextmanager
def tx():
    """Explicit write transaction; the outermost call owns BEGIN/COMMIT.

    Nested callers (e.g. route -> model helper) only get a savepoint-flavoured
    sub-scope so a failure anywhere rolls the whole request back.
    """
    slot = _slot()
    c = conn()
    if slot["depth"] == 0:
        c.execute("BEGIN IMMEDIATE")
    slot["depth"] += 1
    try:
        yield c
    except BaseException:
        slot["depth"] -= 1
        if slot["depth"] == 0:
            try:
                c.execute("ROLLBACK")
            except sqlite3.Error:
                pass
        raise
    else:
        slot["depth"] -= 1
        if slot["depth"] == 0:
            c.execute("COMMIT")


# ---------------------------------------------------------------------------
# Migration
# ---------------------------------------------------------------------------
def get_setting(c: sqlite3.Connection, key: str, default: str | None = None) -> str | None:
    row = c.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(c: sqlite3.Connection, key: str, value: str) -> None:
    c.execute(
        "INSERT INTO settings(key, value) VALUES(?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )


def init_db() -> None:
    """Create/upgrade the schema. Safe to call on every start."""
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    uploads_dir().mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(str(path), timeout=15, isolation_level=None)
    c.row_factory = sqlite3.Row
    try:
        c.execute("PRAGMA journal_mode = WAL")
        c.execute("PRAGMA foreign_keys = ON")
        c.executescript(SCHEMA_FILE.read_text(encoding="utf-8"))
        c.execute("BEGIN IMMEDIATE")
        try:
            current = get_setting(c, "schema_version")
            if current is None:
                set_setting(c, "schema_version", str(SCHEMA_VERSION))
            # Future incremental migrations go here, keyed on schema_version.
            set_setting(c, "app_version", APP_VERSION)
            set_setting(c, "session_days", str(session_days()))
            c.execute("COMMIT")
        except BaseException:
            c.execute("ROLLBACK")
            raise
    finally:
        c.close()


def db_stats() -> dict:
    c = connect()
    try:
        counts = {}
        for table in (
            "users", "projects", "tasks", "transitions", "activities",
            "columns", "swimlanes", "milestones",
        ):
            counts[table] = c.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]
        return {
            "path": str(db_path()),
            "schema_version": get_setting(c, "schema_version"),
            "app_version": get_setting(c, "app_version"),
            "counts": counts,
        }
    finally:
        c.close()


def has_admin() -> bool:
    c = connect()
    try:
        row = c.execute(
            "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1"
        ).fetchone()
        return row["n"] > 0
    finally:
        c.close()


def release() -> None:
    """Release the request-scoped connection (lifespan shutdown / tests)."""
    _close()
