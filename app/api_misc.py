"""Dashboard, global search, health and admin backup endpoints."""
from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from . import db as dbm
from . import views
from .auth import now, require_admin, require_user, user_payload
from .root_export import export_database

router = APIRouter()


@router.get("/api/health")
def health(c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    db_ok = True
    try:
        c.execute("SELECT 1").fetchone()
    except sqlite3.Error:
        db_ok = False
    return {
        "ok": True,
        "version": dbm.APP_VERSION,
        "schema_version": dbm.get_setting(c, "schema_version") if db_ok else None,
        "database": "ok" if db_ok else "error",
        "setup_needed": not dbm.has_admin(),
        "time": now(),
    }


@router.get("/api/dashboard")
def dashboard(principal: dict = Depends(require_user),
              c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:  # milestone refresh writes back missed status
        return views.user_dashboard(tx, principal["user"])


@router.get("/api/search")
def search(q: str = "", limit: int = 50, principal: dict = Depends(require_user),
           c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    return views.search_all(c, principal["user"], q, limit)


@router.get("/api/admin/backup.json")
def backup(principal: dict = Depends(require_admin),
           c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    return export_database(c)


@router.get("/api/admin/info")
def admin_info(principal: dict = Depends(require_admin),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    stats = dbm.db_stats()
    return {
        "version": dbm.APP_VERSION,
        "schema_version": stats["schema_version"],
        "db_path": stats["path"],
        "counts": stats["counts"],
        "uploads_dir": str(dbm.uploads_dir()),
        "me": user_payload(principal["user"]),
        "auth_method": principal["method"],
    }
