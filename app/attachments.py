"""Dependencies, subtasks, comments and attachment storage."""
from __future__ import annotations

import os
import re
import sqlite3
import uuid
from pathlib import Path

from . import db as dbm
from .auth import now
from .errors import ApiError, bad_request, conflict, not_found
from .models import _int_or_none, log_activity, row_dict, validate_assignee

# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------
def _assert_no_cycle(c: sqlite3.Connection, task_id: int, other_task_id: int) -> None:
    """Reject the new edge ``task_id --blocks--> other_task_id`` if it closes a cycle."""
    seen = {other_task_id}
    frontier = [other_task_id]
    while frontier:
        marks = ",".join("?" for _ in frontier)
        rows = c.execute(
            f"SELECT other_task_id AS nxt FROM task_links WHERE type = 'blocks' "
            f"AND task_id IN ({marks})", frontier
        ).fetchall()
        nxt = [r["nxt"] for r in rows if r["nxt"] not in seen]
        if task_id in nxt:
            raise ApiError(409, "dependency_cycle",
                           "会造成依赖环（A 阻塞 B 而 B 又阻塞 A），已拒绝", {"cycle": True})
        seen.update(nxt)
        frontier = nxt


def create_link(c: sqlite3.Connection, task: sqlite3.Row, user_id: int, data: dict) -> dict:
    """Create a dependency.

    ``type`` is ``blocks`` | ``relates`` | ``duplicates``. ``other_task_id`` is
    the related task (its id or ``KEY-id``). The edge always points from
    ``task_id`` to ``other_task_id``; send the request to the *blocking* task
    (``POST /api/tasks/A/links {"type":"blocks","other_task_id": B}`` means
    "A blocks B"). Self loops and any cycle are rejected with 409.
    """
    link_type = data.get("type") or "blocks"
    if link_type not in ("blocks", "relates", "duplicates"):
        raise bad_request("type 只能是 blocks/relates/duplicates")
    other_id = _int_or_none(data.get("other_task_id"))
    if other_id is None:
        raise bad_request("需要 other_task_id")
    other = c.execute("SELECT * FROM tasks WHERE id = ?", (other_id,)).fetchone()
    if not other:
        raise not_found("目标任务不存在")
    if other_id == task["id"]:
        raise conflict("任务不能依赖自身", "dependency_cycle")
    if other["project_id"] != task["project_id"]:
        raise bad_request("依赖关系必须位于同一项目内")
    a, b = task["id"], other_id
    if link_type == "blocks":
        _assert_no_cycle(c, a, b)
    dup = c.execute(
        "SELECT 1 FROM task_links WHERE task_id = ? AND other_task_id = ? AND type = ?",
        (a, b, link_type),
    ).fetchone()
    if dup:
        raise conflict("该依赖已存在", "duplicate_link")
    cur = c.execute(
        "INSERT INTO task_links(task_id, other_task_id, type) VALUES(?,?,?)", (a, b, link_type)
    )
    log_activity(c, task["project_id"], user_id, "task.link", f"{link_type}: {a} → {b}", task["id"])
    return {
        "id": cur.lastrowid,
        "task_id": a,
        "other_task_id": b,
        "type": link_type,
        "direction": "blocks" if link_type == "blocks" else "out",
    }


def delete_link(c: sqlite3.Connection, project_id: int, link_id, user_id: int) -> None:
    row = c.execute(
        "SELECT l.* FROM task_links l JOIN tasks t ON t.id = l.task_id "
        "WHERE l.id = ? AND t.project_id = ?", (_int_or_none(link_id), project_id)
    ).fetchone()
    if not row:
        raise not_found("依赖不存在")
    c.execute("DELETE FROM task_links WHERE id = ?", (row["id"],))
    log_activity(c, project_id, user_id, "task.link", f"删除依赖 {row['id']}", row["task_id"])


# ---------------------------------------------------------------------------
# Subtasks / comments
# ---------------------------------------------------------------------------
def add_subtask(c: sqlite3.Connection, task: sqlite3.Row, user_id: int, data: dict) -> dict:
    title = (data.get("title") or "").strip()
    if not title:
        raise bad_request("子任务标题不能为空")
    pos = c.execute(
        "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM subtasks WHERE task_id = ?", (task["id"],)
    ).fetchone()["p"]
    cur = c.execute(
        "INSERT INTO subtasks(task_id, title, is_done, assignee_id, position) VALUES(?,?,?,?,?)",
        (task["id"], title, 1 if data.get("is_done") in (1, True, "1", "true") else 0,
         validate_assignee(c, data.get("assignee_id")), pos),
    )
    log_activity(c, task["project_id"], user_id, "task.subtask", f"新增子任务 {title}", task["id"])
    return row_dict(c.execute("SELECT * FROM subtasks WHERE id = ?", (cur.lastrowid,)).fetchone())


def get_subtask(c: sqlite3.Connection, subtask_id: int, task=None) -> sqlite3.Row:
    row = c.execute(
        "SELECT s.*, t.project_id AS project_id FROM subtasks s JOIN tasks t ON t.id = s.task_id "
        "WHERE s.id = ?", (subtask_id,)
    ).fetchone()
    if not row:
        raise not_found("子任务不存在")
    if task is not None and row["task_id"] != task["id"]:
        raise not_found("子任务不属于该任务")
    return row


def update_subtask(c: sqlite3.Connection, subtask_id: int, user_id: int, data: dict) -> dict:
    row = get_subtask(c, subtask_id)
    sets, params = [], []
    if "title" in data:
        title = (data.get("title") or "").strip()
        if not title:
            raise bad_request("子任务标题不能为空")
        sets.append("title = ?")
        params.append(title)
    if "is_done" in data:
        sets.append("is_done = ?")
        params.append(1 if data.get("is_done") in (1, True, "1", "true") else 0)
    if "assignee_id" in data:
        sets.append("assignee_id = ?")
        params.append(validate_assignee(c, data.get("assignee_id")))
    if "position" in data:
        sets.append("position = ?")
        params.append(_int_or_none(data.get("position")) or 0)
    if sets:
        params.append(row["id"])
        c.execute(f"UPDATE subtasks SET {', '.join(sets)} WHERE id = ?", params)
        log_activity(c, row["project_id"], user_id, "task.subtask", f"更新子任务 {row['id']}", row["task_id"])
    return row_dict(c.execute("SELECT * FROM subtasks WHERE id = ?", (row["id"],)).fetchone())


def delete_subtask(c: sqlite3.Connection, subtask_id: int, user_id: int) -> None:
    row = get_subtask(c, subtask_id)
    c.execute("DELETE FROM subtasks WHERE id = ?", (row["id"],))
    log_activity(c, row["project_id"], user_id, "task.subtask", f"删除子任务 {row['title']}", row["task_id"])


def add_comment(c: sqlite3.Connection, task: sqlite3.Row, user_id: int, data: dict) -> dict:
    body = (data.get("body") or "").strip()
    if not body:
        raise bad_request("评论内容不能为空")
    ts = now()
    cur = c.execute(
        "INSERT INTO comments(task_id, user_id, body, created_at) VALUES(?,?,?,?)",
        (task["id"], user_id, body, ts),
    )
    log_activity(c, task["project_id"], user_id, "task.comment", body[:200], task["id"])
    return row_dict(c.execute("SELECT * FROM comments WHERE id = ?", (cur.lastrowid,)).fetchone())


def get_comment(c: sqlite3.Connection, comment_id: int) -> sqlite3.Row:
    row = c.execute(
        "SELECT cm.*, t.project_id AS project_id FROM comments cm JOIN tasks t ON t.id = cm.task_id "
        "WHERE cm.id = ?", (comment_id,)
    ).fetchone()
    if not row:
        raise not_found("评论不存在")
    return row


def delete_comment(c: sqlite3.Connection, comment: sqlite3.Row, user_id: int) -> None:
    c.execute("DELETE FROM comments WHERE id = ?", (comment["id"],))
    log_activity(c, comment["project_id"], user_id, "task.comment", "删除评论", comment["task_id"])


# ---------------------------------------------------------------------------
# Attachments
# ---------------------------------------------------------------------------
MAX_UPLOAD_BYTES = 20 * 1024 * 1024


def store_upload(content: bytes, filename: str) -> tuple[str, Path]:
    """Write bytes to ``data/uploads/<uuid><ext>``; returns (stored_name, path)."""
    if len(content) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "file_too_large", "单个文件不能超过 20MB")
    safe_name = safe_upload_name(filename)
    ext = ("." + safe_name.rsplit(".", 1)[1][:16]) if "." in safe_name else ""
    stored = f"{uuid.uuid4().hex}{ext}"
    root = dbm.uploads_dir()
    root.mkdir(parents=True, exist_ok=True)
    target = root / stored
    target.write_bytes(content)
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass
    return stored, target


def safe_upload_name(filename: str) -> str:
    return re.sub(r"[^\w.\-()\u4e00-\u9fff ]+", "_", (filename or "file").strip()) or "file"


def record_attachment(c: sqlite3.Connection, task: sqlite3.Row, user_id: int, filename: str,
                      stored: str, size: int, content_type: str | None) -> dict:
    safe_name = safe_upload_name(filename)
    cur = c.execute(
        "INSERT INTO attachments(task_id, filename, stored_name, size, content_type, uploaded_by, "
        "created_at) VALUES(?,?,?,?,?,?,?)",
        (task["id"], safe_name, stored, size, content_type, user_id, now()),
    )
    log_activity(c, task["project_id"], user_id, "task.attachment", f"上传 {safe_name}", task["id"])
    row = dict(c.execute("SELECT * FROM attachments WHERE id = ?", (cur.lastrowid,)).fetchone())
    row.pop("stored_name", None)
    row["url"] = f"/api/attachments/{row['id']}"
    return row


def get_attachment(c: sqlite3.Connection, attachment_id: int) -> sqlite3.Row:
    row = c.execute("SELECT * FROM attachments WHERE id = ?", (attachment_id,)).fetchone()
    if not row:
        raise not_found("附件不存在")
    return row


def resolve_attachment_path(attachment: sqlite3.Row):
    path = (dbm.uploads_dir() / attachment["stored_name"]).resolve()
    root = dbm.uploads_dir().resolve()
    if root not in path.parents:
        raise not_found("附件不存在")
    if not path.exists():
        raise not_found("附件文件缺失")
    return path
