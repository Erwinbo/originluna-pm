"""Task path: keys, list/detail reads, creation, edits, moves (spec 3.1-3.4, 3.6).

Task children (dependencies, subtasks, comments, attachments) live in
``app.models_tasks`` and are re-exported below so routes import one module.
"""
from __future__ import annotations

import re
import sqlite3
from datetime import date, datetime

from . import filters as fdm
from .auth import now, parse_ts
from .activity import EVENT_LABELS
from .errors import ApiError, bad_request, not_found
from .models import (
    _coalesce,
    _get_column,
    _get_swimlane,
    _int_or_none,
    _json_or_default,
    _validate_date,
    _validate_doc_links,
    find_user,
    list_columns,
    log_activity,
    today_str,
    validate_assignee,
)

def set_task_tags(c: sqlite3.Connection, project_id: int, task_id: int, tags) -> None:
    """Replace a task's tags (lazy import: tags module imports nothing from here)."""
    from .tags import set_task_tags as _fn

    _fn(c, project_id, task_id, tags)


TASK_KEY_RE = re.compile(r"^(?P<key>[A-Za-z][A-Za-z0-9_-]*)-(?P<id>\d+)$")


def _float_or_none(value):
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        raise bad_request(f"无效的数字: {value}")


def resolve_task_ref(c: sqlite3.Connection, ref: str) -> int:
    """Accept either a numeric task id or a ``KEY-id`` reference."""
    ref = str(ref).strip()
    if ref.isdigit():
        return int(ref)
    m = TASK_KEY_RE.match(ref)
    if not m:
        raise bad_request(f"任务编号无效: {ref}")
    row = c.execute(
        "SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id "
        "WHERE p.key = ? AND t.id = ?", (m.group("key"), int(m.group("id"))),
    ).fetchone()
    if not row:
        raise not_found(f"任务 {ref} 不存在")
    return row["id"]


# ---------------------------------------------------------------------------
# Task projection helpers (card / detail payloads)
# ---------------------------------------------------------------------------


def validate_assignee(c: sqlite3.Connection, value):
    uid = _int_or_none(value)
    if uid is None:
        return None
    if not find_user(c, uid):
        raise bad_request("负责人不存在")
    return uid


def _assignee_names(c: sqlite3.Connection, user_id) -> tuple[str | None, str | None]:
    if not user_id:
        return None, None
    row = find_user(c, user_id)
    if not row:
        return None, None
    return row["display_name"] or row["username"], row["username"]


def decorate_task(c: sqlite3.Connection, project_key: str, task, today: str | None = None) -> dict:
    """Card/detail projection: task key, overdue flags, milestone and doc_links."""
    today = today or today_str()
    d = dict(task)
    d["key"] = f"{project_key}-{d['id']}"
    due = d.get("due_date")
    d["is_overdue"] = bool(d["status"] == "open" and due and due < today)
    d["is_due_today"] = bool(d["status"] == "open" and due == today)
    links = d.get("doc_links")
    d["doc_links"] = _json_or_default(links, []) if isinstance(links, str) else (links or [])
    d["is_hard_milestone"] = 0
    d["milestone_name"] = None
    d["milestone_gate"] = None
    if d.get("milestone_id"):
        m = c.execute(
            "SELECT name, gate, is_hard FROM milestones WHERE id = ?", (d["milestone_id"],)
        ).fetchone()
        if m:
            d["milestone_name"] = m["name"]
            d["milestone_gate"] = m["gate"]
            d["is_hard_milestone"] = int(m["is_hard"])
    if not d.get("assignee_name"):
        d["assignee_name"], d["assignee_username"] = _assignee_names(c, d.get("assignee_id"))
    return d


def load_tasks_meta(c: sqlite3.Connection, task_ids: list[int]) -> dict:
    """Bulk-load tags, subtask progress, comment/attachment/dependency counts."""
    meta = {tid: {"tags": [], "subtasks_done": 0, "subtasks_total": 0, "comments": 0,
                  "attachments": 0, "blocked_by": 0, "blocks": 0} for tid in task_ids}
    if not task_ids:
        return meta
    chunk = task_ids[:900]
    marks = ",".join("?" for _ in chunk)
    for r in c.execute(
        f"SELECT tt.task_id, tg.id, tg.name, tg.color FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id "
        f"WHERE tt.task_id IN ({marks}) ORDER BY tg.name", chunk,
    ).fetchall():
        meta[r["task_id"]]["tags"].append({"id": r["id"], "name": r["name"], "color": r["color"]})
    for r in c.execute(
        f"SELECT task_id, COUNT(*) AS n, SUM(is_done) AS done FROM subtasks "
        f"WHERE task_id IN ({marks}) GROUP BY task_id", chunk,
    ).fetchall():
        meta[r["task_id"]]["subtasks_total"] = r["n"]
        meta[r["task_id"]]["subtasks_done"] = r["done"] or 0
    for r in c.execute(
        f"SELECT task_id, COUNT(*) AS n FROM comments WHERE task_id IN ({marks}) GROUP BY task_id", chunk,
    ).fetchall():
        meta[r["task_id"]]["comments"] = r["n"]
    for r in c.execute(
        f"SELECT task_id, COUNT(*) AS n FROM attachments WHERE task_id IN ({marks}) GROUP BY task_id", chunk,
    ).fetchall():
        meta[r["task_id"]]["attachments"] = r["n"]
    for r in c.execute(
        f"SELECT other_task_id AS tid, COUNT(*) AS n FROM task_links "
        f"WHERE type = 'blocks' AND other_task_id IN ({marks}) GROUP BY other_task_id", chunk,
    ).fetchall():
        meta[r["tid"]]["blocked_by"] = r["n"]
    for r in c.execute(
        f"SELECT task_id AS tid, COUNT(*) AS n FROM task_links "
        f"WHERE type = 'blocks' AND task_id IN ({marks}) GROUP BY task_id", chunk,
    ).fetchall():
        meta[r["tid"]]["blocks"] = r["n"]
    return meta


def attach_meta(tasks: list[dict], meta: dict) -> list[dict]:
    for t in tasks:
        m = meta.get(t["id"], {})
        t["tags"] = m.get("tags", [])
        t["subtasks_done"] = m.get("subtasks_done", 0)
        t["subtasks_total"] = m.get("subtasks_total", 0)
        t["comments_count"] = m.get("comments", 0)
        t["attachments_count"] = m.get("attachments", 0)
        t["blocked_count"] = m.get("blocked_by", 0)
        t["is_blocked"] = t["blocked_count"] > 0
        t["blocks_count"] = m.get("blocks", 0)
    return tasks


def now_dt() -> datetime:
    return datetime.now()


def wip_state(c: sqlite3.Connection, column: sqlite3.Row | dict, swimlane_id: int = 0) -> dict:
    """Open-task count and WIP evaluation for a column (and optionally a lane)."""
    count = c.execute(
        "SELECT COUNT(*) AS n FROM tasks WHERE column_id = ? AND status = 'open'", (column["id"],)
    ).fetchone()["n"]
    lane = None
    lane_count = 0
    if swimlane_id:
        lane = c.execute("SELECT * FROM swimlanes WHERE id = ?", (swimlane_id,)).fetchone()
        if lane:
            lane_count = c.execute(
                "SELECT COUNT(*) AS n FROM tasks WHERE swimlane_id = ? AND status = 'open'",
                (swimlane_id,),
            ).fetchone()["n"]
    limit = column["wip_limit"] or 0
    lane_limit = lane["wip_limit"] if lane else 0
    exceeded = (limit > 0 and count >= limit) or (lane_limit > 0 and lane_count >= lane_limit)
    return {
        "count": count,
        "limit": limit,
        "lane_count": lane_count,
        "lane_limit": lane_limit or 0,
        "exceeded": exceeded,
    }


def task_query(
    c: sqlite3.Connection,
    project_id: int,
    project_key: str,
    raw_filters: str | None,
    user_id: int | None,
    sort: str = "position",
    page: int = 1,
    page_size: int = 100,
    today: str | None = None,
) -> dict:
    parsed = fdm.parse(c, project_id, raw_filters, user_id=user_id,
                       today=date.fromisoformat(today) if today else None)
    sort_map = {
        "position": "t.column_id, t.swimlane_id, t.position, t.id",
        "id": "t.id",
        "-id": "t.id DESC",
        "due": "t.due_date IS NULL, t.due_date",
        "-due": "t.due_date IS NULL DESC, t.due_date DESC",
        "priority": "t.priority DESC, t.due_date",
        "-priority": "t.priority DESC, t.due_date",
        "title": "t.title COLLATE NOCASE",
        "-title": "t.title COLLATE NOCASE DESC",
        "created": "t.created_at",
        "-created": "t.created_at DESC",
        "updated": "t.updated_at",
        "-updated": "t.updated_at DESC",
        "assignee": "t.assignee_id IS NULL, t.assignee_id",
    }
    order = sort_map.get(sort or "position", sort_map["position"])
    where = f"t.project_id = ? AND {parsed.where()}"
    params = [project_id, *parsed.params]
    total = c.execute(f"SELECT COUNT(*) AS n FROM tasks t WHERE {where}", params).fetchone()["n"]
    page = max(1, int(page or 1))
    page_size = max(1, min(int(page_size or 100), 1000))
    rows = c.execute(
        "SELECT t.*, u.display_name AS assignee_name, u.username AS assignee_username, "
        "cl.title AS column_title, sl.name AS swimlane_name "
        f"FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id "
        "LEFT JOIN columns cl ON cl.id = t.column_id "
        "LEFT JOIN swimlanes sl ON sl.id = t.swimlane_id "
        f"WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?",
        [*params, page_size, (page - 1) * page_size],
    ).fetchall()
    tasks = [decorate_task(c, project_key, r) for r in rows]
    attach_meta(tasks, load_tasks_meta(c, [t["id"] for t in tasks]))
    return {
        "tasks": tasks,
        "total": total,
        "page": page,
        "page_size": page_size,
        "status": parsed.status,
        "filters": parsed.tokens,
    }


def get_task(c: sqlite3.Connection, task_id: int) -> sqlite3.Row:
    row = c.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise ApiError(404, "task_not_found", "任务不存在")
    return row


def task_detail(c: sqlite3.Connection, task_id: int) -> dict:
    task = get_task(c, task_id)
    project = c.execute("SELECT * FROM projects WHERE id = ?", (task["project_id"],)).fetchone()
    d = decorate_task(c, project["key"], task)
    meta = load_tasks_meta(c, [task_id])[task_id]
    d["tags"] = meta["tags"]
    d["is_blocked"] = meta["blocked_by"] > 0
    d["blocked_count"] = meta["blocked_by"]
    d["blocks_count"] = meta["blocks"]
    if d.get("column_id"):
        col = c.execute("SELECT title, is_done_column FROM columns WHERE id = ?", (d["column_id"],)).fetchone()
        d["column_title"] = col["title"] if col else None
    d["swimlane_name"] = None
    if d.get("swimlane_id"):
        sl = c.execute("SELECT name FROM swimlanes WHERE id = ?", (d["swimlane_id"],)).fetchone()
        d["swimlane_name"] = sl["name"] if sl else None
    if d.get("creator_id"):
        cr = find_user(c, d["creator_id"])
        d["creator_name"] = (cr["display_name"] or cr["username"]) if cr else None
    subtasks = [dict(r) for r in c.execute(
        "SELECT s.*, u.display_name AS assignee_name FROM subtasks s "
        "LEFT JOIN users u ON u.id = s.assignee_id WHERE s.task_id = ? ORDER BY s.position, s.id",
        (task_id,),
    ).fetchall()]
    comments = [dict(r) for r in c.execute(
        "SELECT cm.*, u.display_name AS user_name, u.username AS user_username, u.color AS user_color "
        "FROM comments cm LEFT JOIN users u ON u.id = cm.user_id WHERE cm.task_id = ? "
        "ORDER BY cm.created_at, cm.id", (task_id,),
    ).fetchall()]
    links = [dict(r) for r in c.execute(
        "SELECT l.*, "
        "CASE WHEN l.task_id = ? THEN 'out' ELSE 'in' END AS direction, "
        "o.id AS other_id, o.title AS other_title, o.status AS other_status, "
        "? || '-' || o.id AS other_key "
        "FROM task_links l JOIN tasks o ON o.id = CASE WHEN l.task_id = ? THEN l.other_task_id "
        "ELSE l.task_id END WHERE l.task_id = ? OR l.other_task_id = ? ORDER BY l.id",
        (task_id, project["key"], task_id, task_id, task_id),
    ).fetchall()]
    for ln in links:
        ln["other_key"] = f"{project['key']}-{ln['other_id']}"
    attachments = [dict(r) for r in c.execute(
        "SELECT id, task_id, filename, size, content_type, uploaded_by, created_at "
        "FROM attachments WHERE task_id = ? ORDER BY id", (task_id,),
    ).fetchall()]
    for a in attachments:
        a["url"] = f"/api/attachments/{a['id']}"
    activities = [dict(r) for r in c.execute(
        "SELECT a.*, u.display_name AS user_name FROM activities a "
        "LEFT JOIN users u ON u.id = a.user_id WHERE a.task_id = ? ORDER BY a.created_at, a.id",
        (task_id,),
    ).fetchall()]
    for a in activities:
        a["label"] = EVENT_LABELS.get(a["event"], a["event"])
    transitions = [dict(r) for r in c.execute(
        "SELECT tr.*, fc.title AS from_title, tc.title AS to_title, u.display_name AS user_name "
        "FROM transitions tr LEFT JOIN columns fc ON fc.id = tr.from_column_id "
        "LEFT JOIN columns tc ON tc.id = tr.to_column_id LEFT JOIN users u ON u.id = tr.user_id "
        "WHERE tr.task_id = ? ORDER BY tr.at, tr.id", (task_id,),
    ).fetchall()]
    return {
        "task": d,
        "project": {"id": project["id"], "key": project["key"], "name": project["name"]},
        "subtasks": subtasks,
        "comments": comments,
        "links": links,
        "attachments": attachments,
        "activities": activities,
        "transitions": transitions,
    }


# ---------------------------------------------------------------------------
# Tasks: write
# ---------------------------------------------------------------------------
def _next_position(c: sqlite3.Connection, column_id: int, swimlane_id: int, status: str = "open") -> float:
    sql = "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM tasks WHERE column_id = ? AND status = ?"
    params = [column_id, status]
    if swimlane_id:
        sql += " AND swimlane_id = ?"
        params.append(swimlane_id)
    return float(c.execute(sql, params).fetchone()["p"])


def create_task(c: sqlite3.Connection, project: sqlite3.Row, user_id: int, data: dict) -> dict:
    title = (data.get("title") or "").strip()
    if not title:
        raise bad_request("任务标题不能为空")
    columns = list_columns(c, project["id"])
    if not columns:
        raise bad_request("项目还没有列，请先在设置里创建列")
    column_id = data.get("column_id")
    if column_id in (None, ""):
        column = columns[0]
    else:
        column = _get_column(c, project["id"], column_id)
    swimlane_id = _int_or_none(data.get("swimlane_id")) or 0
    if swimlane_id:
        _get_swimlane(c, project["id"], swimlane_id)
    milestone_id = _int_or_none(data.get("milestone_id"))
    if milestone_id is not None:
        row = c.execute(
            "SELECT id FROM milestones WHERE id = ? AND project_id = ?", (milestone_id, project["id"])
        ).fetchone()
        if not row:
            raise bad_request("里程碑不存在或不属于该项目")
    priority = data.get("priority")
    priority = 1 if priority in (None, "") else _int_or_none(priority)
    if priority not in (0, 1, 2, 3):
        raise bad_request("priority 只能是 0..3")
    ts = now()
    done = 1 if column["is_done_column"] else 0
    cur = c.execute(
        "INSERT INTO tasks(project_id, column_id, swimlane_id, title, description, assignee_id, "
        "creator_id, priority, status, start_date, due_date, position, estimate_hours, spent_hours, "
        "milestone_id, color, reference, doc_links, created_at, updated_at, closed_at, moved_at) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            project["id"], column["id"], swimlane_id, title, data.get("description") or "",
            validate_assignee(c, data.get("assignee_id")), user_id, priority,
            "closed" if done else "open",
            _validate_date(data.get("start_date"), "start_date"),
            _validate_date(data.get("due_date"), "due_date"),
            _next_position(c, column["id"], swimlane_id),
            _float_or_none(data.get("estimate_hours")) or 0,
            _float_or_none(data.get("spent_hours")) or 0,
            milestone_id, data.get("color"), data.get("reference"),
            _validate_doc_links(data.get("doc_links")),
            ts, ts, ts if done else None, ts,
        ),
    )
    task_id = cur.lastrowid
    set_task_tags(c, project["id"], task_id, data.get("tags"))
    if done:
        insert_transition(c, project["id"], task_id, None, column["id"], user_id, ts, 0.0)
    log_activity(c, project["id"], user_id, "task.create", title, task_id)
    wip = wip_state(c, column, swimlane_id)
    result = task_detail(c, task_id)
    result["wip"] = wip
    if wip["exceeded"]:
        result["warning"] = "wip_limit"
        log_activity(c, project["id"], user_id, "wip_limit",
                     f"「{column['title']}」WIP {wip['count']}/{wip['limit']}", task_id)
    return result


def _touch(c, project_id, task_id, user_id, changes):
    detail = "；".join(f"{k} → {v}" for k, v in changes.items())
    log_activity(c, project_id, user_id, "task.update", detail or None, task_id)


def update_task(c: sqlite3.Connection, task: sqlite3.Row, user_id: int, data: dict) -> dict:
    project_id = task["project_id"]
    changes = {}
    sets, params = [], []

    if "title" in data:
        title = (data.get("title") or "").strip()
        if not title:
            raise bad_request("任务标题不能为空")
        sets.append("title = ?")
        params.append(title)
        changes["title"] = title
    if "description" in data:
        sets.append("description = ?")
        params.append(data.get("description") or "")
        changes["description"] = "updated"
    if "assignee_id" in data:
        uid = validate_assignee(c, data.get("assignee_id"))
        sets.append("assignee_id = ?")
        params.append(uid)
        changes["assignee_id"] = uid
    if "priority" in data:
        pr = _int_or_none(data.get("priority"))
        if pr not in (0, 1, 2, 3):
            raise bad_request("priority 只能是 0..3")
        sets.append("priority = ?")
        params.append(pr)
        changes["priority"] = pr
    for field in ("start_date", "due_date"):
        if field in data:
            sets.append(f"{field} = ?")
            params.append(_validate_date(data.get(field), field))
            changes[field] = data.get(field)
    for field in ("estimate_hours", "spent_hours"):
        if field in data:
            val = _float_or_none(data.get(field))
            if val is not None and val < 0:
                raise bad_request(f"{field} 不能为负")
            sets.append(f"{field} = ?")
            params.append(val or 0)
            changes[field] = val
    if "milestone_id" in data:
        mid = _int_or_none(data.get("milestone_id"))
        if mid is not None and not c.execute(
            "SELECT 1 FROM milestones WHERE id = ? AND project_id = ?", (mid, project_id)
        ).fetchone():
            raise bad_request("里程碑不存在或不属于该项目")
        sets.append("milestone_id = ?")
        params.append(mid)
        changes["milestone_id"] = mid
    if "color" in data:
        sets.append("color = ?")
        params.append(data.get("color"))
    if "reference" in data:
        sets.append("reference = ?")
        params.append(data.get("reference"))
    if "doc_links" in data:
        sets.append("doc_links = ?")
        params.append(_validate_doc_links(data.get("doc_links")))
    if sets:
        sets.append("updated_at = ?")
        params += [now(), task["id"]]
        c.execute(f"UPDATE tasks SET {', '.join(sets)} WHERE id = ?", params)
        _touch(c, project_id, task["id"], user_id, changes)
    if "tags" in data:
        set_task_tags(c, project_id, task["id"], data.get("tags"))
        log_activity(c, project_id, user_id, "task.update", "标签更新", task["id"])
    if "status" in data:
        status = data.get("status")
        if status not in ("open", "closed"):
            raise bad_request("status 只能是 open/closed")
        set_status(c, project_id, get_task(c, task["id"]), user_id, status)
    if "column_id" in data or "swimlane_id" in data:
        move_task_data = {k: data[k] for k in ("column_id", "swimlane_id") if k in data}
        latest = get_task(c, task["id"])
        move_task(c, project_id, latest, move_task_data, user_id)
    return task_detail(c, task["id"])


def insert_transition(c, project_id, task_id, from_column_id, to_column_id, user_id, at, seconds_in_from):
    c.execute(
        "INSERT INTO transitions(project_id, task_id, from_column_id, to_column_id, user_id, at, "
        "seconds_in_from) VALUES(?,?,?,?,?,?,?)",
        (project_id, task_id, from_column_id, to_column_id, user_id, at, seconds_in_from),
    )


def set_status(c: sqlite3.Connection, project_id: int, task: sqlite3.Row, user_id: int | None,
               status: str) -> dict:
    task_id = task["id"]
    if task["status"] == status:
        return task_detail(c, task_id)
    ts = now()
    if status == "closed":
        c.execute(
            "UPDATE tasks SET status = 'closed', closed_at = ?, updated_at = ?, moved_at = ? WHERE id = ?",
            (ts, ts, ts, task_id),
        )
        insert_transition(c, project_id, task_id, task["column_id"], task["column_id"], user_id, ts,
                          seconds_since(task["moved_at"]))
        log_activity(c, project_id, user_id, "task.close", "关闭任务", task_id)
    else:
        c.execute(
            "UPDATE tasks SET status = 'open', closed_at = NULL, updated_at = ?, moved_at = ? WHERE id = ?",
            (ts, ts, task_id),
        )
        insert_transition(c, project_id, task_id, task["column_id"], task["column_id"], user_id, ts,
                          seconds_since(task["moved_at"]))
        log_activity(c, project_id, user_id, "task.open", "重新打开任务", task_id)
    return task_detail(c, task_id)


def seconds_since(ts: str | None) -> float | None:
    moved = parse_ts(ts)
    if not moved:
        return None
    return round(max(0.0, (now_dt() - moved).total_seconds()), 3)


def _cell_tasks(c, column_id, lane):
    sql = "SELECT * FROM tasks WHERE column_id = ? ORDER BY position, id"
    params = [column_id]
    if lane:
        sql = "SELECT * FROM tasks WHERE column_id = ? AND swimlane_id = ? ORDER BY position, id"
        params.append(lane)
    return c.execute(sql, params).fetchall()


def _renumber(c, column_id, lane) -> list[dict]:
    rows = _cell_tasks(c, column_id, lane)
    for i, r in enumerate(rows, start=1):
        if r["position"] != i:
            c.execute("UPDATE tasks SET position = ? WHERE id = ?", (i, r["id"]))
    return [dict(r) for r in _cell_tasks(c, column_id, lane)]


def move_task(
    c: sqlite3.Connection,
    project_id: int,
    task: sqlite3.Row | dict,
    data: dict,
    user_id: int | None,
) -> dict:
    """Move/reorder a task (spec 3.1, 3.2, 3.3, 3.4).

    The client sends only ``{column_id, swimlane_id, before_task_id|after_task_id}``;
    the server recomputes the target cell order and persists integer positions.
    """
    task_id = task["id"]
    if task["project_id"] != project_id:
        raise not_found("任务不存在")
    old_col, old_lane = task["column_id"], task["swimlane_id"]
    new_col = _int_or_none(_coalesce(data.get("column_id"), old_col))
    new_lane = _int_or_none(_coalesce(data.get("swimlane_id"), old_lane))
    column = _get_column(c, project_id, new_col)
    if new_lane:
        _get_swimlane(c, project_id, new_lane)
    else:
        new_lane = 0

    col_changed = new_col != old_col
    ts = now()
    if col_changed:
        insert_transition(c, project_id, task_id, old_col, new_col, user_id, ts,
                          seconds_since(task["moved_at"]))
        c.execute(
            "UPDATE tasks SET column_id = ?, moved_at = ?, updated_at = ? WHERE id = ?",
            (new_col, ts, ts, task_id),
        )
        if column["is_done_column"]:
            c.execute("UPDATE tasks SET status = 'closed', closed_at = ? WHERE id = ? AND status <> 'closed'",
                      (ts, task_id))
        else:
            c.execute("UPDATE tasks SET status = 'open', closed_at = NULL WHERE id = ? AND status = 'closed'",
                      (task_id,))
    # Detach from the old cell, then re-insert inside the target cell.
    c.execute("UPDATE tasks SET swimlane_id = ?, position = ?, updated_at = ? WHERE id = ?",
              (new_lane, 1e9, ts, task_id))
    if old_col != new_col or old_lane != new_lane:
        _renumber(c, old_col, old_lane)

    siblings = [r for r in _cell_tasks(c, new_col, new_lane) if r["id"] != task_id]
    before_id = _int_or_none(data.get("before_task_id"))
    after_id = _int_or_none(data.get("after_task_id"))
    index = len(siblings)
    if before_id is not None:
        ids = [r["id"] for r in siblings]
        if before_id in ids:
            index = ids.index(before_id)
        else:
            other = c.execute(
                "SELECT column_id, swimlane_id FROM tasks WHERE id = ? AND project_id = ?",
                (before_id, project_id),
            ).fetchone()
            if not other or not (other["column_id"] == new_col and (other["swimlane_id"] or 0) == new_lane):
                raise bad_request("before_task_id 不在目标列中")
    elif after_id is not None:
        ids = [r["id"] for r in siblings]
        if after_id in ids:
            index = ids.index(after_id) + 1
        else:
            other = c.execute(
                "SELECT column_id, swimlane_id FROM tasks WHERE id = ? AND project_id = ?",
                (after_id, project_id),
            ).fetchone()
            if not other or not (other["column_id"] == new_col and (other["swimlane_id"] or 0) == new_lane):
                raise bad_request("after_task_id 不在目标列中")
    order = [r["id"] for r in siblings if r["id"] != task_id]
    order.insert(min(index, len(order)), task_id)
    for pos, tid in enumerate(order, start=1):
        c.execute("UPDATE tasks SET position = ? WHERE id = ?", (pos, tid))

    project = c.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    from_col = c.execute("SELECT title FROM columns WHERE id = ?", (old_col,)).fetchone()
    result = {
        "task": task_detail(c, task_id)["task"],
        "tasks": [
            decorate_task(c, project["key"], r) for r in _cell_tasks(c, new_col, new_lane if new_lane else None)
        ],
    }
    result["tasks"] = attach_meta(result["tasks"], load_tasks_meta(c, [t["id"] for t in result["tasks"]]))
    if col_changed:
        log_activity(c, project_id, user_id, "task.move",
                     f"{from_col['title'] if from_col else '?'} → {column['title']}", task_id)
    wip = wip_state(c, column, new_lane)
    for col in list_columns(c, project_id):
        count = c.execute(
            "SELECT COUNT(*) AS n FROM tasks WHERE column_id = ? AND status = 'open'", (col["id"],)
        ).fetchone()["n"]
        result.setdefault("column_counts", {})[str(col["id"])] = {"count": count, "limit": col["wip_limit"]}
    result["wip"] = wip
    if wip["exceeded"] and (col_changed or old_lane != new_lane):
        result["warning"] = "wip_limit"
        log_activity(c, project_id, user_id, "wip_limit",
                     f"「{column['title']}」WIP {wip['count']}/{wip['limit']}", task_id)
    return result


def delete_task(c: sqlite3.Connection, task: sqlite3.Row, user_id: int) -> None:
    log_activity(c, task["project_id"], user_id, "task.delete", task["title"], task["id"])
    c.execute("DELETE FROM tasks WHERE id = ?", (task["id"],))


