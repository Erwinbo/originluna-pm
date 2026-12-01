"""Password hashing, sessions, CSRF and FastAPI auth/permission dependencies.

Password hash format: ``scrypt$N$r$p$<salt_b64>$<derived_b64>``.
Session: opaque token stored in ``sessions``, carried by the HttpOnly
``pm_session`` cookie (SameSite=Lax). Write requests additionally need a CSRF
header (``X-CSRF-Token`` matching the session's token, or a non-simple
``X-Requested-With`` header the browser will not attach cross-site).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import sqlite3
from datetime import datetime, timedelta

from fastapi import Depends, Request

from . import db as dbm
from .errors import ApiError, forbidden, unauthorized

SESSION_COOKIE = "pm_session"
SCRYPT_N = 2 ** 14
SCRYPT_R = 8
SCRYPT_P = 1
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
ROLES = ("admin", "manager", "member", "viewer")
GLOBAL_ROLE_RANK = {"viewer": 1, "member": 2, "manager": 3, "admin": 4}
API_TOKEN_PREFIX = "pmt_"


# ---------------------------------------------------------------------------
# Time helpers
# ---------------------------------------------------------------------------
def now() -> str:
    """Current local time as ``YYYY-MM-DDTHH:MM:SS``."""
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.strptime(value[:19], "%Y-%m-%dT%H:%M:%S")
    except ValueError:
        return None


def ts_to_db(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------
def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def hash_password(password: str) -> str:
    if not password or len(password) < 6:
        raise ApiError(400, "weak_password", "密码至少 6 位")
    salt = os.urandom(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(derived)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored or not password:
        return False
    try:
        scheme, n, r, p, salt_b64, derived_b64 = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    try:
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=base64.b64decode(salt_b64),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(base64.b64decode(derived_b64)),
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(derived, base64.b64decode(derived_b64))


# ---------------------------------------------------------------------------
# Session storage
# ---------------------------------------------------------------------------
def create_session(c: sqlite3.Connection, user_id: int) -> tuple[str, str, str]:
    """Create a session; returns ``(token, csrf_token, expires_at)``."""
    token = secrets.token_urlsafe(32)
    csrf = secrets.token_urlsafe(32)
    expires = ts_to_db(datetime.now() + timedelta(days=dbm.session_days()))
    c.execute(
        "INSERT INTO sessions(token, user_id, expires_at, csrf_token) VALUES(?,?,?,?)",
        (token, user_id, expires, csrf),
    )
    return token, csrf, expires


def delete_session(c: sqlite3.Connection, token: str) -> None:
    c.execute("DELETE FROM sessions WHERE token = ?", (token,))


def purge_expired_sessions(c: sqlite3.Connection) -> None:
    c.execute("DELETE FROM sessions WHERE expires_at < ?", (now(),))


def _active_user(c: sqlite3.Connection, user_id: int) -> sqlite3.Row | None:
    row = c.execute(
        "SELECT * FROM users WHERE id = ? AND is_active = 1", (user_id,)
    ).fetchone()
    return row


def _bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization") or ""
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None


def resolve_principal(request: Request, c: sqlite3.Connection) -> dict:
    """Authenticate a request via Bearer api_token or the session cookie."""
    cached = getattr(request.state, "auth", None)
    if cached is not None:
        return cached

    bearer = _bearer_token(request)
    if bearer:
        user = _active_user_by_token(c, bearer)
        if not user:
            raise unauthorized("API Token 无效")
        principal = {"user": user, "session": None, "method": "token"}
    else:
        token = request.cookies.get(SESSION_COOKIE)
        if not token:
            raise unauthorized()
        row = c.execute("SELECT * FROM sessions WHERE token = ?", (token,)).fetchone()
        if not row:
            raise unauthorized("会话已失效，请重新登录")
        if row["expires_at"] < now():
            c.execute("DELETE FROM sessions WHERE token = ?", (token,))
            raise unauthorized("会话已过期，请重新登录")
        user = _active_user(c, row["user_id"])
        if not user:
            c.execute("DELETE FROM sessions WHERE token = ?", (token,))
            raise unauthorized("账号已停用")
        principal = {"user": user, "session": row, "method": "session"}

    _ensure_csrf(request, principal)
    request.state.auth = principal
    return principal


def _ensure_csrf(request: Request, principal: dict) -> None:
    if request.method in SAFE_METHODS:
        return
    if principal["method"] == "token":
        return  # bearer credentials are not sent automatically by browsers
    session = principal["session"]
    provided = request.headers.get("x-csrf-token")
    if provided and hmac.compare_digest(provided, session["csrf_token"]):
        return
    if (request.headers.get("x-requested-with") or "").lower() == "xmlhttprequest":
        return
    raise ApiError(403, "csrf_failed", "CSRF 校验失败，请刷新页面后重试")


def _active_user_by_token(c: sqlite3.Connection, token: str) -> sqlite3.Row | None:
    row = c.execute(
        "SELECT * FROM users WHERE api_token = ? AND is_active = 1", (token,)
    ).fetchone()
    return row


def authenticate(c: sqlite3.Connection, username: str, password: str) -> sqlite3.Row:
    row = c.execute(
        "SELECT * FROM users WHERE lower(username) = lower(?)", (username.strip(),)
    ).fetchone()
    if not row or not row["is_active"] or not verify_password(password, row["password_hash"]):
        raise ApiError(401, "invalid_credentials", "用户名或密码错误")
    return row


# ---------------------------------------------------------------------------
# FastAPI dependencies
# ---------------------------------------------------------------------------
def require_user(request: Request, c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    """Dependency: principal dict ``{user, session, method}``."""
    return resolve_principal(request, c)


def require_admin(principal: dict = Depends(require_user)) -> dict:
    if principal["user"]["role"] != "admin":
        raise forbidden("需要管理员权限")
    return principal


def project_role(c: sqlite3.Connection, user_id: int, project_id: int) -> str | None:
    row = c.execute(
        "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
        (project_id, user_id),
    ).fetchone()
    return row["role"] if row else None


def effective_role(project: sqlite3.Row | dict, user: sqlite3.Row | dict, member_role: str | None) -> str | None:
    """Resolve the caller's role inside a project (None means no access)."""
    if user["role"] == "admin":
        return "admin"
    if member_role:
        return member_role
    if project["owner_id"] == user["id"] and user["role"] in ("manager", "member"):
        return "manager"
    return None


def access_for(
    c: sqlite3.Connection, user: sqlite3.Row | dict, project: sqlite3.Row | dict
) -> dict:
    role = effective_role(project, user, project_role(c, user["id"], project["id"]))
    return {
        "role": role,
        "can_edit": role in ("admin", "manager", "member"),
        "can_manage": role in ("admin", "manager"),
    }


def can_manage_globally(user: sqlite3.Row | dict) -> bool:
    return user["role"] in ("admin", "manager")


def require_project(need: str = "edit"):
    """Dependency factory checking access to the ``{key}`` project path param."""

    def dep(
        key: str,
        request: Request,
        principal: dict = Depends(require_user),
        c: sqlite3.Connection = Depends(dbm.get_db),
    ) -> dict:
        project = c.execute("SELECT * FROM projects WHERE key = ?", (key,)).fetchone()
        if not project:
            raise ApiError(404, "project_not_found", f"项目 {key} 不存在")
        user = principal["user"]
        role = effective_role(project, user, project_role(c, user["id"], project["id"]))
        if role is None:
            raise forbidden("你不是该项目成员")
        if project["is_archived"] and need != "read" and user["role"] != "admin":
            raise forbidden("项目已归档，仅管理员可修改")
        if need == "manage" and role not in ("admin", "manager"):
            raise forbidden("需要项目管理者权限")
        if need == "edit" and role not in ("admin", "manager", "member"):
            raise forbidden("只读成员不能修改")
        request.state.project = project
        return {"project": project, "role": role, "user": user, "principal": principal}

    return dep


def task_access(
    c: sqlite3.Connection, user: sqlite3.Row | dict, task_id: int, need: str = "edit"
) -> dict:
    """Resolve a task plus the caller's access to its project."""
    task = c.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not task:
        raise ApiError(404, "task_not_found", "任务不存在")
    project = c.execute(
        "SELECT * FROM projects WHERE id = ?", (task["project_id"],)
    ).fetchone()
    role = effective_role(project, user, project_role(c, user["id"], project["id"]))
    if role is None:
        raise forbidden("你不是该项目成员")
    if project["is_archived"] and need != "read" and user["role"] != "admin":
        raise forbidden("项目已归档，仅管理员可修改")
    if need == "manage" and role not in ("admin", "manager"):
        raise forbidden("需要项目管理者权限")
    if need == "edit" and role not in ("admin", "manager", "member"):
        raise forbidden("只读成员不能修改")
    return {"task": task, "project": project, "role": role, "user": user}


def user_payload(user: sqlite3.Row | dict) -> dict:
    """Public user shape (never exposes password_hash)."""
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"] or user["username"],
        "email": user["email"],
        "role": user["role"],
        "is_active": int(user["is_active"]),
        "color": user["color"],
        "has_api_token": bool(user["api_token"]),
        "created_at": user["created_at"],
    }
