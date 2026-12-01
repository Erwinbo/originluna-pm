"""Read views: board, timeline, calendar, dashboard and global search."""
from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from . import filters as fdm
from .activity import EVENT_LABELS
from .models import accessible_project_ids, list_columns, list_swimlanes, project_payload, refresh_milestones, today_str
from .tasks import attach_meta, decorate_task, load_tasks_meta


def _open_count(c: sqlite3.Connection, column_id: int, lane_id: int | None = None) -> int:
    sql = "SELECT COUNT(*) AS n FROM tasks WHERE column_id = ? AND status = 'open'"
    params: list = [column_id]
    if lane_id:
        sql += " AND swimlane_id = ?"
        params.append(lane_id)
    return c.execute(sql, params).fetchone()["n"]


def project_board(
    c: sqlite3.Connection,
    project: sqlite3.Row,
    raw_filters: str | None,
    user_id: int,
    status: str | None = None,
) -> dict:
    """Lane x column matrix. ``status`` defaults to open-only, ``status:all`` shows all."""
    refresh_milestones(c, project["id"])
    raw = raw_filters or ""
    if status and "status:" not in raw:
        raw = f"{raw} status:{status}".strip()
    parsed = fdm.parse(c, project["id"], raw, user_id=user_id)
    rows = c.execute(
        "SELECT t.*, u.display_name AS assignee_name, u.username AS assignee_username "
        "FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id "
        f"WHERE t.project_id = ? AND {parsed.where()} ORDER BY t.position, t.id",
        [project["id"], *parsed.params],
    ).fetchall()
    tasks = attach_meta(
        [decorate_task(c, project["key"], r) for r in rows],
        load_tasks_meta(c, [r["id"] for r in rows]),
    )
    columns = list_columns(c, project["id"])
    swimlanes = [s for s in list_swimlanes(c, project["id"]) if s["is_active"]]
    by_cell: dict[tuple[int, int], list[dict]] = {}
    for t in tasks:
        by_cell.setdefault((t["column_id"], t["swimlane_id"] or 0), []).append(t)

    lane_defs = [{"id": 0, "name": None, "position": 0, "wip_limit": 0}] + [
        {k: s[k] for k in ("id", "name", "position", "wip_limit")} for s in swimlanes
    ]
    out_lanes = []
    for lane in lane_defs:
        cells = []
        for col in columns:
            cell = by_cell.get((col["id"], lane["id"]), [])
            open_n = _open_count(c, col["id"], lane["id"] or None)
            lane_limit = lane["wip_limit"] if lane["id"] else 0
            lane_open = _open_count_total(c, lane["id"]) if lane["id"] else 0
            cells.append({
                "id": col["id"],
                "title": col["title"],
                "position": col["position"],
                "color": col["color"],
                "wip_limit": col["wip_limit"],
                "is_done_column": col["is_done_column"],
                "count": len(cell),
                "open_count": open_n,
                "wip_exceeded": bool(col["wip_limit"] and open_n >= col["wip_limit"]),
                "lane_count": lane_open if lane["id"] else None,
                "lane_wip_exceeded": bool(lane_limit and lane_open >= lane_limit),
                "tasks": cell,
            })
        out_lanes.append({
            "id": lane["id"],
            "name": lane["name"],
            "position": lane["position"],
            "wip_limit": lane["wip_limit"],
            "task_count": sum(len(cell["tasks"]) for cell in cells),
            "open_count": _open_count_total(c, lane["id"]),
            "columns": cells,
        })
    if not swimlanes:
        out_lanes = out_lanes[:1]  # default lane only -> no header row on the client
    return {
        "project": project_payload(c, project, user_id),
        "swimlanes": out_lanes,
        "columns": [
            {k: col[k] for k in ("id", "title", "position", "wip_limit", "is_done_column", "color")}
            for col in columns
        ],
        "filters": parsed.tokens,
        "status": parsed.status,
        "saved_views": fdm.saved_views(),
    }


def _open_count_total(c: sqlite3.Connection, lane_id: int) -> int:
    if not lane_id:
        return c.execute("SELECT COUNT(*) AS n FROM tasks WHERE status = 'open'").fetchone()["n"]
    return c.execute(
        "SELECT COUNT(*) AS n FROM tasks WHERE swimlane_id = ? AND status = 'open'", (lane_id,)
    ).fetchone()["n"]


def project_timeline(c: sqlite3.Connection, project: sqlite3.Row, user_id: int) -> list[dict]:
    """Gantt rows: missing start = created date, missing due = start + 3 days (estimated)."""
    rows = c.execute(
        "SELECT t.*, u.display_name AS assignee_name, sl.name AS swimlane_name, "
        "m.name AS milestone_name, m.gate AS milestone_gate, m.is_hard AS milestone_hard, "
        "m.due_date AS milestone_due "
        "FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id "
        "LEFT JOIN swimlanes sl ON sl.id = t.swimlane_id "
        "LEFT JOIN milestones m ON m.id = t.milestone_id "
        "WHERE t.project_id = ? ORDER BY t.start_date IS NULL, t.start_date, t.id",
        (project["id"],),
    ).fetchall()
    metas = load_tasks_meta(c, [r["id"] for r in rows])
    today = today_str()
    out = []
    for r in rows:
        start, due = r["start_date"], r["due_date"]
        estimated = False
        if not start:
            start = (r["created_at"] or "")[:10] or None
        if not start and due:
            start = (date.fromisoformat(due) - timedelta(days=3)).isoformat()
            estimated = True
        if start and not due:
            due = (date.fromisoformat(start) + timedelta(days=3)).isoformat()
            estimated = True
        m = metas[r["id"]]
        progress = (round(100 * m["subtasks_done"] / m["subtasks_total"]) if m["subtasks_total"]
                    else (100 if r["status"] == "closed" else 0))
        out.append({
            "id": r["id"],
            "key": f"{project['key']}-{r['id']}",
            "title": r["title"],
            "swimlane_id": r["swimlane_id"] or 0,
            "swimlane": r["swimlane_name"] if r["swimlane_id"] else None,
            "start": start,
            "due": due,
            "estimated": estimated,
            "milestone": r["milestone_name"],
            "milestone_gate": r["milestone_gate"],
            "milestone_hard": int(r["milestone_hard"] or 0),
            "milestone_due": r["milestone_due"],
            "assignee": r["assignee_name"],
            "assignee_id": r["assignee_id"],
            "column_id": r["column_id"],
            "status": r["status"],
            "priority": r["priority"],
            "progress": progress,
            "is_overdue": bool(r["status"] == "open" and due and due < today),
        })
    return out


def project_calendar(c: sqlite3.Connection, project: sqlite3.Row, date_from: str | None,
                     date_to: str | None, user_id: int) -> list[dict]:
    start = date_from or date.today().replace(day=1).isoformat()
    try:
        d0 = date.fromisoformat(start)
    except ValueError:
        d0 = date.today()
    start = d0.isoformat()
    next_month = (d0.replace(day=28) + timedelta(days=4)).replace(day=1)
    end = date_to or (next_month - timedelta(days=1)).isoformat()
    try:
        date.fromisoformat(end)
    except ValueError:
        end = (d0 + timedelta(days=42)).isoformat()
    rows = c.execute(
        "SELECT t.*, u.display_name AS assignee_name FROM tasks t "
        "LEFT JOIN users u ON u.id = t.assignee_id "
        "WHERE t.project_id = ? AND t.due_date IS NOT NULL AND t.due_date BETWEEN ? AND ? "
        "ORDER BY t.due_date, t.priority DESC, t.id",
        (project["id"], start, end),
    ).fetchall()
    return [decorate_task(c, project["key"], r) for r in rows]


def _dash_rows(c: sqlite3.Connection, sql: str, ids: list[int], extra: list) -> list[dict]:
    return [decorate_task(c, r["project_key"], r) for r in c.execute(sql, [*ids, *extra]).fetchall()]


DASH_BASE = (
    "SELECT t.*, p.key AS project_key, p.name AS project_name, "
    "u.display_name AS assignee_name, u.username AS assignee_username FROM tasks t "
    "JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.assignee_id "
    "WHERE t.project_id IN ({marks}) AND t.status = 'open' AND p.is_archived = 0 "
)


def user_dashboard(c: sqlite3.Connection, user: sqlite3.Row | dict) -> dict:
    ids = accessible_project_ids(c, user)
    for pid in ids:
        refresh_milestones(c, pid)
    today = date.today()
    week_start = (today - timedelta(days=today.weekday())).isoformat()
    week_end = (today - timedelta(days=today.weekday()) + timedelta(days=6)).isoformat()
    payload = {
        "overdue": [], "today": [], "week": [], "mine": [], "milestones": [], "activities": [],
        "today_date": today.isoformat(), "week_start": week_start, "week_end": week_end,
    }
    if not ids:
        return payload
    marks = ",".join("?" for _ in ids)
    base = DASH_BASE.format(marks=marks)
    payload["overdue"] = _dash_rows(c, base + (
        "AND t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date < ? ORDER BY t.due_date, p.key"
    ), ids, [today.isoformat()])
    payload["today"] = _dash_rows(c, base + (
        "AND t.due_date = ? ORDER BY t.priority DESC, p.key"
    ), ids, [today.isoformat()])
    payload["week"] = _dash_rows(c, base + (
        "AND t.due_date BETWEEN ? AND ? ORDER BY t.due_date, t.priority DESC"
    ), ids, [week_start, week_end])
    payload["mine"] = _dash_rows(c, base + (
        "AND t.assignee_id = ? ORDER BY t.due_date IS NULL, t.due_date, t.priority DESC"
    ), ids, [user["id"]])
    horizon = (today + timedelta(days=30)).isoformat()
    for r in c.execute(
        "SELECT m.*, p.key AS project_key, p.name AS project_name, u.display_name AS owner_name, "
        "(SELECT COUNT(*) FROM tasks t WHERE t.milestone_id = m.id AND t.status = 'open') "
        "AS open_task_count "
        "FROM milestones m JOIN projects p ON p.id = m.project_id "
        "LEFT JOIN users u ON u.id = m.owner_id "
        f"WHERE m.project_id IN ({marks}) AND p.is_archived = 0 AND m.status <> 'hit' "
        "AND m.due_date IS NOT NULL AND m.due_date <> '' AND m.due_date <= ? "
        "ORDER BY m.is_hard DESC, m.due_date",
        [*ids, horizon],
    ).fetchall():
        d = dict(r)
        d["is_hard"] = int(d["is_hard"])
        d["days_left"] = (date.fromisoformat(d["due_date"]) - today).days
        payload["milestones"].append(d)
    for r in c.execute(
        "SELECT a.*, u.display_name AS user_name, p.key AS project_key, t.title AS task_title "
        "FROM activities a JOIN projects p ON p.id = a.project_id "
        "LEFT JOIN users u ON u.id = a.user_id LEFT JOIN tasks t ON t.id = a.task_id "
        f"WHERE a.project_id IN ({marks}) ORDER BY a.created_at DESC, a.id DESC LIMIT 20",
        ids,
    ).fetchall():
        a = dict(r)
        a["label"] = EVENT_LABELS.get(a["event"], a["event"])
        payload["activities"].append(a)
    return payload


def search_all(c: sqlite3.Connection, user: sqlite3.Row | dict, q: str, limit: int = 50) -> dict:
    ids = accessible_project_ids(c, user)
    if not ids or not (q or "").strip():
        return {"tasks": [], "projects": [], "query": q or ""}
    marks = ",".join("?" for _ in ids)
    like = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = c.execute(
        "SELECT t.*, p.key AS project_key, p.name AS project_name, u.display_name AS assignee_name "
        "FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.assignee_id "
        f"WHERE t.project_id IN ({marks}) AND (t.title LIKE ? ESCAPE '\\' "
        "OR t.description LIKE ? ESCAPE '\\' OR t.reference LIKE ? ESCAPE '\\') "
        "ORDER BY t.status, t.updated_at DESC LIMIT ?",
        [*ids, like, like, like, max(1, min(limit, 200))],
    ).fetchall()
    tasks = [decorate_task(c, r["project_key"], r) for r in rows]
    projects = [dict(r) for r in c.execute(
        f"SELECT * FROM projects WHERE id IN ({marks}) AND (name LIKE ? ESCAPE '\\' "
        "OR key LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')",
        [*ids, like, like, like],
    ).fetchall()]
    return {
        "tasks": attach_meta(tasks, load_tasks_meta(c, [t["id"] for t in tasks])),
        "projects": projects,
        "query": q,
    }
