"""Project columns (statuses) and swimlanes.

Deleting a column never drops tasks: they must be re-assigned to a target column
first (spec 3.1).
"""
from __future__ import annotations

import sqlite3

from .auth import now
from .errors import bad_request
from .models import _int_or_none, log_activity, row_dict

def list_columns(c: sqlite3.Connection, project_id: int) -> list[dict]:
    rows = c.execute(
        "SELECT * FROM columns WHERE project_id = ? ORDER BY position, id", (project_id,)
    ).fetchall()
    return [dict(r) for r in rows]


def list_swimlanes(c: sqlite3.Connection, project_id: int) -> list[dict]:
    rows = c.execute(
        "SELECT * FROM swimlanes WHERE project_id = ? ORDER BY position, id", (project_id,)
    ).fetchall()
    return [dict(r) for r in rows]


def create_column(c: sqlite3.Connection, project_id: int, data: dict, actor_id: int) -> dict:
    title = (data.get("title") or "").strip()
    if not title:
        raise bad_request("列标题不能为空")
    pos = _int_or_none(data.get("position"))
    if pos is None:
        row = c.execute(
            "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM columns WHERE project_id = ?",
            (project_id,),
        ).fetchone()
        pos = row["p"]
    cur = c.execute(
        "INSERT INTO columns(project_id, title, position, wip_limit, is_done_column, color) "
        "VALUES(?,?,?,?,?,?)",
        (project_id, title, pos, _int_or_none(data.get("wip_limit")) or 0,
         1 if data.get("is_done_column") in (1, True, "1", "true") else 0, data.get("color")),
    )
    log_activity(c, project_id, actor_id, "column.create", f"新增列 {title}")
    return row_dict(c.execute("SELECT * FROM columns WHERE id = ?", (cur.lastrowid,)).fetchone())


def _get_column(c: sqlite3.Connection, project_id: int, column_id) -> sqlite3.Row:
    cid = _int_or_none(column_id)
    col = c.execute(
        "SELECT * FROM columns WHERE id = ? AND project_id = ?", (cid, project_id)
    ).fetchone()
    if not col:
        raise bad_request("列不存在或不属于该项目")
    return col


def _renumber_columns(c: sqlite3.Connection, project_id: int) -> None:
    rows = c.execute(
        "SELECT id FROM columns WHERE project_id = ? ORDER BY position, id", (project_id,)
    ).fetchall()
    for pos, r in enumerate(rows, start=1):
        c.execute("UPDATE columns SET position = ? WHERE id = ?", (pos, r["id"]))


def update_column(c: sqlite3.Connection, project_id: int, column_id, data: dict, actor_id: int) -> dict:
    col = _get_column(c, project_id, column_id)
    sets, params = [], []
    if "title" in data:
        title = (data.get("title") or "").strip()
        if not title:
            raise bad_request("列标题不能为空")
        sets.append("title = ?")
        params.append(title)
    if "wip_limit" in data:
        wip = _int_or_none(data.get("wip_limit"))
        if wip is not None and wip < 0:
            raise bad_request("wip_limit 不能为负")
        sets.append("wip_limit = ?")
        params.append(wip or 0)
    done_changed = False
    if "is_done_column" in data:
        is_done = 1 if data.get("is_done_column") in (1, True, "1", "true") else 0
        sets.append("is_done_column = ?")
        params.append(is_done)
        done_changed = is_done != col["is_done_column"]
    if "color" in data:
        sets.append("color = ?")
        params.append(data.get("color"))
    if "position" in data:
        pos = _int_or_none(data.get("position"))
        if pos is None:
            raise bad_request("position 无效")
        sets.append("position = ?")
        params.append(pos)
    if sets:
        params.append(col["id"])
        c.execute(f"UPDATE columns SET {', '.join(sets)} WHERE id = ?", params)
        if "position" in data:
            _renumber_columns(c, project_id)
        if done_changed:
            sync_column_status(c, project_id, col["id"], actor_id)
        log_activity(c, project_id, actor_id, "column.update", f"更新列 {col['id']}")
    return row_dict(c.execute("SELECT * FROM columns WHERE id = ?", (col["id"],)).fetchone())


def sync_column_status(c: sqlite3.Connection, project_id: int, column_id: int, actor_id: int | None) -> None:
    """Align task.status with the column's is_done flag (spec 3.1)."""
    col = c.execute("SELECT * FROM columns WHERE id = ?", (column_id,)).fetchone()
    if not col:
        return
    ts = now()
    if col["is_done_column"]:
        tasks = c.execute(
            "SELECT * FROM tasks WHERE column_id = ? AND status <> 'closed'", (column_id,)
        ).fetchall()
        for t in tasks:
            c.execute(
                "UPDATE tasks SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?",
                (ts, ts, t["id"]),
            )
            transitions = c.execute(
                "SELECT * FROM transitions WHERE task_id = ? ORDER BY id", (t["id"],)
            ).fetchall()
            if not transitions:
                insert_transition(c, project_id, t["id"], None, column_id, actor_id,
                                  t["moved_at"] or t["created_at"], 0.0)
            log_activity(c, project_id, actor_id, "task.close", "完成列联动关闭", t["id"])
    else:
        tasks = c.execute(
            "SELECT * FROM tasks WHERE column_id = ? AND status = 'closed'", (column_id,)
        ).fetchall()
        for t in tasks:
            c.execute(
                "UPDATE tasks SET status = 'open', closed_at = NULL, updated_at = ? WHERE id = ?",
                (ts, t["id"]),
            )
            log_activity(c, project_id, actor_id, "task.open", "移出完成列自动重开", t["id"])


def create_swimlane(c: sqlite3.Connection, project_id: int, data: dict, actor_id: int) -> dict:
    name = (data.get("name") or "").strip()
    if not name:
        raise bad_request("泳道名称不能为空")
    pos = _int_or_none(data.get("position"))
    if pos is None:
        row = c.execute(
            "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM swimlanes WHERE project_id = ?",
            (project_id,),
        ).fetchone()
        pos = row["p"]
    cur = c.execute(
        "INSERT INTO swimlanes(project_id, name, position, wip_limit, is_active) VALUES(?,?,?,?,?)",
        (project_id, name, pos, _int_or_none(data.get("wip_limit")) or 0,
         0 if data.get("is_active") in (0, False, "0") else 1),
    )
    log_activity(c, project_id, actor_id, "swimlane.create", f"新增泳道 {name}")
    return row_dict(c.execute("SELECT * FROM swimlanes WHERE id = ?", (cur.lastrowid,)).fetchone())


def _get_swimlane(c: sqlite3.Connection, project_id: int, swimlane_id) -> sqlite3.Row:
    sid = _int_or_none(swimlane_id)
    lane = c.execute(
        "SELECT * FROM swimlanes WHERE id = ? AND project_id = ?", (sid, project_id)
    ).fetchone()
    if not lane:
        raise bad_request("泳道不存在或不属于该项目")
    return lane


def update_swimlane(c: sqlite3.Connection, project_id: int, swimlane_id, data: dict, actor_id: int) -> dict:
    lane = _get_swimlane(c, project_id, swimlane_id)
    sets, params = [], []
    if "name" in data:
        name = (data.get("name") or "").strip()
        if not name:
            raise bad_request("泳道名称不能为空")
        sets.append("name = ?")
        params.append(name)
    if "wip_limit" in data:
        sets.append("wip_limit = ?")
        params.append(_int_or_none(data.get("wip_limit")) or 0)
    if "position" in data:
        sets.append("position = ?")
        params.append(_int_or_none(data.get("position")) or 0)
    if "is_active" in data:
        sets.append("is_active = ?")
        params.append(0 if data.get("is_active") in (0, False, "0") else 1)
    if sets:
        params.append(lane["id"])
        c.execute(f"UPDATE swimlanes SET {', '.join(sets)} WHERE id = ?", params)
        log_activity(c, project_id, actor_id, "swimlane.update", f"更新泳道 {lane['id']}")
    return row_dict(c.execute("SELECT * FROM swimlanes WHERE id = ?", (lane["id"],)).fetchone())


def delete_swimlane(c: sqlite3.Connection, project_id: int, swimlane_id, actor_id: int,
                    target_swimlane_id=0) -> dict:
    lane = _get_swimlane(c, project_id, swimlane_id)
    target = _int_or_none(target_swimlane_id) or 0
    if target == lane["id"]:
        raise bad_request("目标泳道不能是被删除的泳道")
    if target:
        _get_swimlane(c, project_id, target)
    count = c.execute(
        "SELECT COUNT(*) AS n FROM tasks WHERE swimlane_id = ? AND project_id = ?",
        (lane["id"], project_id),
    ).fetchone()["n"]
    c.execute(
        "UPDATE tasks SET swimlane_id = ?, updated_at = ? WHERE swimlane_id = ? AND project_id = ?",
        (target, now(), lane["id"], project_id),
    )
    c.execute("DELETE FROM swimlanes WHERE id = ?", (lane["id"],))
    log_activity(c, project_id, actor_id, "swimlane.delete",
                 f"删除泳道 {lane['name']}，迁移 {count} 个任务到默认泳道")
    return {"deleted": lane["id"], "moved": count}
