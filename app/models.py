"""Business queries and rules (product spec section 3): users, projects,
columns / swimlanes, milestones, tags and the cross-module hooks.

Route handlers stay thin: they authenticate and validate membership, then call
the functions here. Mutating helpers expect the caller to run them inside
``db.tx()``. See also ``app.tasks`` (task path), ``app.models_tasks`` (task
children), ``app.views`` (board/timeline/dashboard) and ``app.root_export``.
"""
from __future__ import annotations

import json
import re
import sqlite3
from datetime import date, datetime

from .auth import now
from .errors import ApiError, bad_request, conflict, not_found

COLORS = ("#0071e3", "#34c759", "#ff9f0a", "#ff3b30", "#af52de", "#5ac8fa", "#ff2d55", "#8e8e93")
def today_str() -> str:
    return date.today().isoformat()


def now_dt() -> datetime:
    return datetime.now()


def task_key(project: sqlite3.Row | dict, task_id: int) -> str:
    return f"{project['key']}-{task_id}"


def row_dict(row: sqlite3.Row | None) -> dict | None:
    return dict(row) if row is not None else None


def _json_or_default(raw: str | None, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _coalesce(value, fallback):
    """Treat ``None``/empty string as "not provided"."""
    return fallback if value is None or value == "" else value


def _int_or_none(value):
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise bad_request(f"无效的整数: {value}")


def _float_or_none(value):
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        raise bad_request(f"无效的数字: {value}")


def _validate_date(value, field: str) -> str | None:
    if value is None:
        return None
    if value == "":
        return ""
    if not isinstance(value, str) or len(value) < 10:
        raise bad_request(f"{field} 必须是 YYYY-MM-DD")
    try:
        datetime.strptime(value[:10], "%Y-%m-%d")
    except ValueError:
        raise bad_request(f"{field} 必须是 YYYY-MM-DD")
    return value[:10]


def _validate_doc_links(value):
    if value is None:
        return "[]"
    if isinstance(value, str):
        try:
            value = json.loads(value or "[]")
        except ValueError:
            raise bad_request("doc_links 必须是 JSON 数组")
    if not isinstance(value, list):
        raise bad_request("doc_links 必须是 [{\"label\",\"url\"}] 数组")
    cleaned = []
    for item in value:
        if not isinstance(item, dict) or not item.get("url"):
            raise bad_request("doc_links 每项需要 label 与 url")
        cleaned.append({"label": str(item.get("label") or item["url"])[:200], "url": str(item["url"])[:2000]})
    return json.dumps(cleaned, ensure_ascii=False)


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------
def user_by_username(c: sqlite3.Connection, username: str):
    return c.execute(
        "SELECT * FROM users WHERE lower(username) = lower(?)", (username.strip(),)
    ).fetchone()


def find_user(c: sqlite3.Connection, user_id) -> sqlite3.Row | None:
    if user_id in (None, ""):
        return None
    return c.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()


# ---------------------------------------------------------------------------
# Activities
# ---------------------------------------------------------------------------
def log_activity(
    c: sqlite3.Connection,
    project_id: int,
    user_id: int | None,
    event: str,
    detail: str | None = None,
    task_id: int | None = None,
) -> None:
    c.execute(
        "INSERT INTO activities(project_id, task_id, user_id, event, detail, created_at) "
        "VALUES(?,?,?,?,?,?)",
        (project_id, task_id, user_id, event, detail, now()),
    )




# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------
def get_project(c: sqlite3.Connection, key: str) -> sqlite3.Row:
    proj = c.execute("SELECT * FROM projects WHERE key = ?", (key,)).fetchone()
    if not proj:
        raise ApiError(404, "project_not_found", f"项目 {key} 不存在")
    return proj


def accessible_project_ids(c: sqlite3.Connection, user: sqlite3.Row | dict) -> list[int]:
    if user["role"] == "admin":
        rows = c.execute("SELECT id FROM projects").fetchall()
    else:
        rows = c.execute(
            "SELECT p.id FROM projects p WHERE p.owner_id = ? OR p.id IN "
            "(SELECT project_id FROM project_members WHERE user_id = ?)",
            (user["id"], user["id"]),
        ).fetchall()
    return [r["id"] for r in rows]


def project_counts(c: sqlite3.Connection, project_id: int, user_id: int) -> dict:
    today = today_str()
    row = c.execute(
        "SELECT COUNT(*) AS total, "
        "SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open, "
        "SUM(CASE WHEN status = 'open' AND due_date IS NOT NULL AND due_date <> '' "
        "AND due_date < ? THEN 1 ELSE 0 END) AS overdue, "
        "SUM(CASE WHEN status = 'open' AND assignee_id = ? THEN 1 ELSE 0 END) AS mine "
        "FROM tasks WHERE project_id = ?",
        (today, user_id, project_id),
    ).fetchone()
    return {
        "total": row["total"] or 0,
        "open": row["open"] or 0,
        "closed": (row["total"] or 0) - (row["open"] or 0),
        "overdue": row["overdue"] or 0,
        "mine": row["mine"] or 0,
    }


def project_payload(c: sqlite3.Connection, project: sqlite3.Row, user_id: int) -> dict:
    data = dict(project)
    owner = find_user(c, project["owner_id"])
    data["owner_name"] = (owner["display_name"] or owner["username"]) if owner else None
    data["task_key"] = project["key"]
    data["counts"] = project_counts(c, project["id"], user_id)
    return data


def list_projects(c: sqlite3.Connection, user: sqlite3.Row | dict, include_archived: bool) -> list[dict]:
    ids = accessible_project_ids(c, user)
    if not ids:
        return []
    marks = ",".join("?" for _ in ids)
    sql = f"SELECT * FROM projects WHERE id IN ({marks})"
    if not include_archived and user["role"] != "admin":
        sql += " AND is_archived = 0"
    sql += " ORDER BY is_archived, key"
    return [project_payload(c, p, user["id"]) for p in c.execute(sql, ids).fetchall()]


def create_project(c: sqlite3.Connection, user_id: int, data: dict) -> sqlite3.Row:
    key = (data.get("key") or "").strip()
    name = (data.get("name") or "").strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,23}", key):
        raise bad_request("项目 Key 需以字母开头，仅含字母/数字/-/_，长度 1-24")
    if not name:
        raise bad_request("项目名称不能为空")
    if c.execute("SELECT 1 FROM projects WHERE upper(key) = upper(?)", (key,)).fetchone():
        raise conflict(f"项目 Key {key} 已存在", "duplicate_key")
    ts = now()
    cur = c.execute(
        "INSERT INTO projects(key, name, description, owner_id, status, start_date, end_date, "
        "color, is_archived, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        (
            key, name, data.get("description") or "",
            _int_or_none(data.get("owner_id")) or user_id,
            data.get("status") or "active",
            _validate_date(data.get("start_date"), "start_date"),
            _validate_date(data.get("end_date"), "end_date"),
            data.get("color") or COLORS[0], 0, ts, ts,
        ),
    )
    project_id = cur.lastrowid
    c.execute(
        "INSERT OR REPLACE INTO project_members(project_id, user_id, role) VALUES(?,?, 'manager')",
        (project_id, _int_or_none(data.get("owner_id")) or user_id),
    )
    if not data.get("skip_defaults"):
        seed_project_structure(c, project_id)
    project = c.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    log_activity(c, project_id, user_id, "project.update", f"创建项目 {key}")
    return project


def seed_project_structure(c: sqlite3.Connection, project_id: int) -> None:
    """Default 6-column Kanboard-style workflow for new/seed projects."""
    columns = [
        ("待办", 0), ("进行中", 0), ("等待中", 0), ("评审", 0), ("已完成", 0, 1), ("已归档", 0, 1),
    ]
    for pos, col in enumerate(columns, start=1):
        title, wip = col[0], col[1]
        is_done = col[2] if len(col) > 2 else 0
        c.execute(
            "INSERT INTO columns(project_id, title, position, wip_limit, is_done_column, color) "
            "VALUES(?,?,?,?,?,?)",
            (project_id, title, pos, wip, is_done, None),
        )


def update_project(c: sqlite3.Connection, project_id: int, user_id: int, data: dict) -> sqlite3.Row:
    allowed = ("key", "name", "description", "owner_id", "status", "start_date", "end_date",
               "color", "is_archived")
    sets, params = [], []
    for field in allowed:
        if field not in data:
            continue
        value = data[field]
        if field == "key":
            value = (value or "").strip()
            if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,23}", value):
                raise bad_request("项目 Key 格式无效")
            dup = c.execute(
                "SELECT 1 FROM projects WHERE upper(key) = upper(?) AND id <> ?", (value, project_id)
            ).fetchone()
            if dup:
                raise conflict(f"项目 Key {value} 已存在", "duplicate_key")
        elif field == "status" and value not in ("active", "paused", "done"):
            raise bad_request("status 只能是 active/paused/done")
        elif field == "is_archived":
            value = 1 if value in (1, True, "1", "true") else 0
        elif field in ("start_date", "end_date"):
            value = _validate_date(value, field)
        elif field == "name" and not (value or "").strip():
            raise bad_request("项目名称不能为空")
        sets.append(f"{field} = ?")
        params.append(value)
    if not sets:
        return c.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    sets.append("updated_at = ?")
    params += [now(), project_id]
    c.execute(f"UPDATE projects SET {', '.join(sets)} WHERE id = ?", params)
    log_activity(c, project_id, user_id, "project.update", "更新项目信息")
    return c.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()


def project_members(c: sqlite3.Connection, project_id: int) -> list[dict]:
    rows = c.execute(
        "SELECT pm.user_id, pm.role, u.username, u.display_name, u.email, u.color, u.is_active "
        "FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ? "
        "ORDER BY pm.role, u.username",
        (project_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def add_project_member(c: sqlite3.Connection, project_id: int, actor_id: int, data: dict) -> dict:
    user_id = _int_or_none(data.get("user_id"))
    if user_id is None:
        username = (data.get("username") or "").strip()
        user = user_by_username(c, username) if username else None
        if not user:
            raise bad_request("需要 user_id 或有效的 username")
        user_id = user["id"]
    if not find_user(c, user_id):
        raise bad_request("用户不存在")
    role = data.get("role") or "member"
    if role not in ("manager", "member", "viewer"):
        raise bad_request("项目角色只能是 manager/member/viewer")
    c.execute(
        "INSERT INTO project_members(project_id, user_id, role) VALUES(?,?,?) "
        "ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role",
        (project_id, user_id, role),
    )
    log_activity(c, project_id, actor_id, "project.member", f"成员 {user_id} -> {role}")
    return {"project_id": project_id, "user_id": user_id, "role": role}


def remove_project_member(c: sqlite3.Connection, project_id: int, actor_id: int, user_id: int) -> None:
    project = c.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if project["owner_id"] == user_id:
        raise bad_request("不能移除项目负责人")
    cur = c.execute(
        "DELETE FROM project_members WHERE project_id = ? AND user_id = ?", (project_id, user_id)
    )
    if cur.rowcount == 0:
        raise not_found("成员不存在")
    log_activity(c, project_id, actor_id, "project.member", f"移除成员 {user_id}")


# ---------------------------------------------------------------------------
# Columns / swimlanes
# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Milestones
# ---------------------------------------------------------------------------
def refresh_milestones(c: sqlite3.Connection, project_id: int, today: str | None = None) -> int:
    """Mark past-due, not-yet-hit milestones as ``missed`` (read-time write-back)."""
    today = today or today_str()
    cur = c.execute(
        "SELECT id, due_date, status FROM milestones WHERE project_id = ?", (project_id,)
    ).fetchall()
    changed = 0
    for m in cur:
        due = m["due_date"]
        if not due:
            continue
        should = "missed" if (due < today and m["status"] != "hit") else None
        if should and m["status"] != should:
            c.execute("UPDATE milestones SET status = 'missed' WHERE id = ?", (m["id"],))
            changed += 1
    return changed


def list_milestones(c: sqlite3.Connection, project_id: int) -> list[dict]:
    refresh_milestones(c, project_id)
    rows = c.execute(
        "SELECT m.*, u.display_name AS owner_name, u.username AS owner_username, "
        "(SELECT COUNT(*) FROM tasks t WHERE t.milestone_id = m.id) AS task_count, "
        "(SELECT COUNT(*) FROM tasks t WHERE t.milestone_id = m.id AND t.status = 'open') "
        "AS open_task_count "
        "FROM milestones m LEFT JOIN users u ON u.id = m.owner_id "
        "WHERE m.project_id = ? ORDER BY m.position, m.due_date, m.id",
        (project_id,),
    ).fetchall()
    today = today_str()
    out = []
    for r in rows:
        d = dict(r)
        d["is_hard"] = int(d["is_hard"])
        d["days_left"] = (
            (date.fromisoformat(d["due_date"]) - date.fromisoformat(today)).days
            if d["due_date"] else None
        )
        out.append(d)
    return out


def _milestone_fields(data: dict, partial: bool) -> tuple[list, list]:
    sets, params = [], []
    for field in ("name", "due_date", "gate", "owner_id", "is_hard", "status", "notes", "position"):
        if field not in data and partial:
            continue
        value = data.get(field)
        if field == "due_date":
            value = _validate_date(value, "due_date")
        elif field == "status":
            value = value or "planned"
            if value not in ("planned", "hit", "missed"):
                raise bad_request("里程碑状态只能是 planned/hit/missed")
        elif field == "is_hard":
            value = 1 if value in (1, True, "1", "true") else 0
        elif field == "owner_id":
            value = _int_or_none(value)
        elif field == "position":
            value = _int_or_none(value) or 0
        elif field == "name":
            value = (value or "").strip()
            if not value:
                raise bad_request("里程碑名称不能为空")
        sets.append(f"{field} = ?")
        params.append(value)
    return sets, params


def create_milestone(c: sqlite3.Connection, project_id: int, data: dict, actor_id: int) -> dict:
    sets, params = _milestone_fields(data, partial=False)
    cols = [s.split(" = ")[0] for s in sets]
    cur = c.execute(
        f"INSERT INTO milestones(project_id, {', '.join(cols)}) VALUES(?, {', '.join('?' * len(cols))})",
        [project_id, *params],
    )
    log_activity(c, project_id, actor_id, "milestone.create", f"新增里程碑 {data.get('name')}")
    return row_dict(c.execute("SELECT * FROM milestones WHERE id = ?", (cur.lastrowid,)).fetchone())


def update_milestone(c: sqlite3.Connection, project_id: int, milestone_id, data: dict, actor_id: int) -> dict:
    row = c.execute(
        "SELECT * FROM milestones WHERE id = ? AND project_id = ?", (_int_or_none(milestone_id), project_id)
    ).fetchone()
    if not row:
        raise not_found("里程碑不存在")
    sets, params = _milestone_fields(data, partial=True)
    if sets:
        params.append(row["id"])
        c.execute(f"UPDATE milestones SET {', '.join(sets)} WHERE id = ?", params)
        log_activity(c, project_id, actor_id, "milestone.update", f"更新里程碑 {row['name']}")
    return row_dict(c.execute("SELECT * FROM milestones WHERE id = ?", (row["id"],)).fetchone())


def delete_milestone(c: sqlite3.Connection, project_id: int, milestone_id, actor_id: int) -> None:
    row = c.execute(
        "SELECT * FROM milestones WHERE id = ? AND project_id = ?", (_int_or_none(milestone_id), project_id)
    ).fetchone()
    if not row:
        raise not_found("里程碑不存在")
    c.execute("DELETE FROM milestones WHERE id = ?", (row["id"],))
    log_activity(c, project_id, actor_id, "milestone.delete", f"删除里程碑 {row['name']}")


# ---------------------------------------------------------------------------
# Cross-module hooks (lazy imports keep the model / tasks modules acyclic)
# ---------------------------------------------------------------------------
def validate_assignee(c: sqlite3.Connection, value):
    """Validate an optional assignee id (None/'' clears the assignee)."""
    uid = _int_or_none(value)
    if uid is None:
        return None
    if not find_user(c, uid):
        raise bad_request("负责人不存在")
    return uid


# ---------------------------------------------------------------------------
# Column / swimlane hooks (implementation in ``app.board_config``)
# ---------------------------------------------------------------------------
def _board_config():
    from . import board_config

    return board_config


def list_columns(c: sqlite3.Connection, project_id: int) -> list[dict]:
    return _board_config().list_columns(c, project_id)


def list_swimlanes(c: sqlite3.Connection, project_id: int) -> list[dict]:
    return _board_config().list_swimlanes(c, project_id)


def _get_column(c: sqlite3.Connection, project_id: int, column_id) -> sqlite3.Row:
    return _board_config()._get_column(c, project_id, column_id)


def _get_swimlane(c: sqlite3.Connection, project_id: int, swimlane_id) -> sqlite3.Row:
    return _board_config()._get_swimlane(c, project_id, swimlane_id)


def sync_column_status(c: sqlite3.Connection, project_id: int, column_id: int, actor_id: int | None) -> None:
    _board_config().sync_column_status(c, project_id, column_id, actor_id)
