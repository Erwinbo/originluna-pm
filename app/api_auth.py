"""Auth, setup and user administration endpoints."""
from __future__ import annotations

import secrets
import sqlite3

from fastapi import APIRouter, Depends, Request, Response

from . import db as dbm
from .auth import (
    API_TOKEN_PREFIX,
    ROLES,
    SESSION_COOKIE,
    authenticate,
    create_session,
    delete_session,
    hash_password,
    require_admin,
    now,
    require_user,
    user_payload,
)
from .errors import ApiError, bad_request, not_found
from .models import find_user, user_by_username
from .util import body

router = APIRouter()

USER_COLORS = ("#0071e3", "#34c759", "#ff9f0a", "#ff3b30", "#af52de", "#5ac8fa", "#ff2d55")


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=dbm.session_days() * 86400,
        httponly=True,
        samesite="lax",
        path="/",
    )


def _login_response(c: sqlite3.Connection, user: sqlite3.Row, response: Response) -> dict:
    token, csrf, expires = create_session(c, user["id"])
    _set_session_cookie(response, token)
    return {"user": user_payload(user), "csrf_token": csrf, "expires_at": expires}


@router.get("/api/setup/status")
def setup_status(c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    return {"needs_setup": not dbm.has_admin()}


@router.post("/api/setup")
def setup(request: Request, response: Response, c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    if dbm.has_admin():
        raise ApiError(409, "setup_done", "系统已初始化，请直接登录")
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not username or not password:
        raise bad_request("用户名和密码不能为空")
    if user_by_username(c, username):
        raise ApiError(409, "duplicate_user", "用户名已存在")
    if password != (data.get("password_confirm") or password):
        raise bad_request("两次输入的密码不一致")
    with dbm.tx() as tx:
        cur = tx.execute(
            "INSERT INTO users(username, display_name, email, password_hash, role, is_active, "
            "color, created_at) VALUES(?,?,?,?, 'admin', 1, ?, ?)",
            (
                username,
                (data.get("display_name") or username).strip(),
                data.get("email"),
                hash_password(password),
                USER_COLORS[0],
                now(),
            ),
        )
        user = find_user(tx, cur.lastrowid)
    return _login_response(c, user, response)


@router.post("/api/login")
def login(request: Request, response: Response, c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not username or not password:
        raise bad_request("请输入用户名和密码")
    with dbm.tx() as tx:
        user = authenticate(tx, username, password)
        delete_session(tx, request.cookies.get(SESSION_COOKIE) or "")
        return _login_response(tx, user, response)


@router.post("/api/logout")
def logout(request: Request, response: Response, principal: dict = Depends(require_user)) -> dict:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with dbm.tx() as tx:
            delete_session(tx, token)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/api/me")
def me(request: Request, principal: dict = Depends(require_user)) -> dict:
    session = principal["session"]
    csrf = session["csrf_token"] if session else None
    if not csrf and request.cookies.get(SESSION_COOKIE):
        # Bearer token used while a cookie exists: bind a fresh CSRF token.
        with dbm.tx() as tx:
            csrf = secrets.token_urlsafe(32)
            tx.execute(
                "UPDATE sessions SET csrf_token = ? WHERE token = ?",
                (csrf, request.cookies.get(SESSION_COOKIE)),
            )
    return {
        "user": user_payload(principal["user"]),
        "csrf_token": csrf,
        "auth_method": principal["method"],
        "session_expires_at": session["expires_at"] if session else None,
        "setup_needed": not dbm.has_admin(),
        "version": dbm.APP_VERSION,
    }


# ---------------------------------------------------------------------------
# Users (admin)
# ---------------------------------------------------------------------------
@router.get("/api/users")
def list_users(principal: dict = Depends(require_admin), c: sqlite3.Connection = Depends(dbm.get_db)) -> list:
    rows = c.execute("SELECT * FROM users ORDER BY id").fetchall()
    return [user_payload(r) for r in rows]


@router.post("/api/users", status_code=201)
def create_user(request: Request, principal: dict = Depends(require_admin),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    username = (data.get("username") or "").strip()
    role = data.get("role") or "member"
    if not username:
        raise bad_request("用户名不能为空")
    if role not in ROLES:
        raise bad_request("角色只能是 admin/manager/member/viewer")
    if "password" not in data or not data.get("password"):
        password = secrets.token_urlsafe(9)
    else:
        password = data["password"]
    if user_by_username(c, username):
        raise ApiError(409, "duplicate_user", "用户名已存在")
    with dbm.tx() as tx:
        count = tx.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
        cur = tx.execute(
            "INSERT INTO users(username, display_name, email, password_hash, role, is_active, "
            "color, created_at) VALUES(?,?,?,?,?,?,?,?)",
            (
                username,
                (data.get("display_name") or username).strip(),
                data.get("email"),
                hash_password(password),
                role,
                0 if data.get("is_active") in (0, False, "0") else 1,
                data.get("color") or USER_COLORS[count % len(USER_COLORS)],
                now(),
            ),
        )
        user = find_user(tx, cur.lastrowid)
    payload = user_payload(user)
    if "password" not in data:
        payload["password"] = password  # one-time display of the generated password
    return payload


@router.patch("/api/users/{user_id}")
def patch_user(user_id: int, request: Request, principal: dict = Depends(require_admin),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    user = find_user(c, user_id)
    if not user:
        raise not_found("用户不存在")
    sets, params = [], []
    if "role" in data:
        role = data.get("role")
        if role not in ROLES:
            raise bad_request("角色只能是 admin/manager/member/viewer")
        if user["id"] == principal["user"]["id"] and role != "admin":
            raise bad_request("不能降低自己的管理员权限")
        sets.append("role = ?")
        params.append(role)
    if "is_active" in data:
        active = 0 if data.get("is_active") in (0, False, "0") else 1
        if user["id"] == principal["user"]["id"] and not active:
            raise bad_request("不能停用自己的账号")
        sets.append("is_active = ?")
        params.append(active)
    for field in ("display_name", "email", "color"):
        if field in data:
            sets.append(f"{field} = ?")
            params.append(data.get(field))
    if data.get("password"):
        sets.append("password_hash = ?")
        params.append(hash_password(data["password"]))
    result_extra = {}
    if data.get("generate_token") in (True, 1, "1", "true"):
        token = API_TOKEN_PREFIX + secrets.token_urlsafe(32)
        sets.append("api_token = ?")
        params.append(token)
        result_extra["api_token"] = token
    elif data.get("revoke_token") in (True, 1, "1", "true"):
        sets.append("api_token = NULL")
        result_extra["api_token"] = None
    if sets:
        with dbm.tx() as tx:
            params.append(user["id"])
            tx.execute(f"UPDATE users SET {', '.join(sets)} WHERE id = ?", params)
            if "is_active" in data and not int(data.get("is_active") in (1, True, "1", "true")):
                tx.execute("DELETE FROM sessions WHERE user_id = ?", (user["id"],))
    payload = user_payload(find_user(c, user["id"]))
    payload.update(result_extra)
    return payload
