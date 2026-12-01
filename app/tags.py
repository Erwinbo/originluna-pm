"""Project tags and task<->tag assignment."""
from __future__ import annotations

import sqlite3

from .errors import bad_request, conflict, not_found


def list_tags(c: sqlite3.Connection, project_id: int) -> list[dict]:
    rows = c.execute("SELECT * FROM tags WHERE project_id = ? ORDER BY name", (project_id,)).fetchall()
    return [dict(r) for r in rows]


def get_or_create_tag(c: sqlite3.Connection, project_id: int, name: str,
                      color: str | None = None) -> sqlite3.Row:
    name = (name or "").strip().lstrip("#")
    if not name:
        raise bad_request("标签名不能为空")
    row = c.execute(
        "SELECT * FROM tags WHERE project_id = ? AND lower(name) = lower(?)", (project_id, name)
    ).fetchone()
    if row:
        return row
    cur = c.execute("INSERT INTO tags(project_id, name, color) VALUES(?,?,?)", (project_id, name, color))
    return c.execute("SELECT * FROM tags WHERE id = ?", (cur.lastrowid,)).fetchone()


def update_tag(c: sqlite3.Connection, project_id: int, tag_id, data: dict, actor_id: int) -> dict:
    row = c.execute(
        "SELECT * FROM tags WHERE id = ? AND project_id = ?", (int(tag_id or 0), project_id)
    ).fetchone()
    if not row:
        raise not_found("标签不存在")
    sets, params = [], []
    if "name" in data:
        name = (data.get("name") or "").strip().lstrip("#")
        if not name:
            raise bad_request("标签名不能为空")
        dup = c.execute(
            "SELECT 1 FROM tags WHERE project_id = ? AND lower(name) = lower(?) AND id <> ?",
            (project_id, name, row["id"]),
        ).fetchone()
        if dup:
            raise conflict("同名标签已存在", "duplicate_tag")
        sets.append("name = ?")
        params.append(name)
    if "color" in data:
        sets.append("color = ?")
        params.append(data.get("color"))
    if sets:
        params.append(row["id"])
        c.execute(f"UPDATE tags SET {', '.join(sets)} WHERE id = ?", params)
    return dict(c.execute("SELECT * FROM tags WHERE id = ?", (row["id"],)).fetchone())


def delete_tag(c: sqlite3.Connection, project_id: int, tag_id, actor_id: int) -> None:
    row = c.execute(
        "SELECT * FROM tags WHERE id = ? AND project_id = ?", (int(tag_id or 0), project_id)
    ).fetchone()
    if not row:
        raise not_found("标签不存在")
    c.execute("DELETE FROM tags WHERE id = ?", (row["id"],))


def set_task_tags(c: sqlite3.Connection, project_id: int, task_id: int, tags) -> None:
    """Replace the task's tag set. Accepts ids or names (names are created on the fly)."""
    if tags is None:
        return
    if not isinstance(tags, list):
        raise bad_request("tags 必须是数组")
    tag_ids = []
    for item in tags:
        if isinstance(item, int) or (isinstance(item, str) and item.isdigit()):
            row = c.execute(
                "SELECT * FROM tags WHERE id = ? AND project_id = ?", (int(item), project_id)
            ).fetchone()
            if not row:
                raise bad_request(f"标签 {item} 不存在")
        elif isinstance(item, str) and item.strip():
            row = get_or_create_tag(c, project_id, item)
        else:
            raise bad_request("标签必须是 id 或名称")
        tag_ids.append(row["id"])
    c.execute("DELETE FROM task_tags WHERE task_id = ?", (task_id,))
    for tid in set(tag_ids):
        c.execute("INSERT OR IGNORE INTO task_tags(task_id, tag_id) VALUES(?,?)", (task_id, tid))
