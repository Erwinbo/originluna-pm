"""Build the real project portfolio: 建厂(FAB) + 重庆锐石(CQ) + 合肥芯投微(HF).

Data comes from ``app/seed_data/real-projects-2026-12.json``, which is generated
from two vault workbooks:

* ``24-Originluna-Fab/02-建厂与产线/02-工程建设/工程建设全流程计划-填充版v3-18个月-0930启动.xlsx``
  → 7 phases as swimlanes, 44 top-level nodes as tasks (sub-items as checklist),
    6 gates as milestones (施工许可 / 洁净室机电 are ⭐ rigid).
* ``24-Originluna-Fab/02-建厂与产线/01-产线规划/TFLN-LNOI推进甘特图.xlsx``
  → CQ 9 items, HF 10 items (需验证 → 验证中, 不达标 → 风险), 12/31 收敛 as ⭐ gate.

It also removes the two demo projects TFLN / TRN ("剩下两个就不用放了").
Run it against the live database::

    python3 -m app.seed_real            # backup, then rebuild FAB/CQ/HF
    python3 -m app.seed_real --dry-run  # only print what would happen
"""
from __future__ import annotations

import json
import os
import shutil
import sqlite3
from datetime import date, datetime
from pathlib import Path

from . import db as dbm
from .auth import now as now_iso
from .models import create_milestone, create_project
from .seed import create_users
from .tasks import create_task, set_status, get_task

DATA_FILE = Path(__file__).resolve().parent / "seed_data" / "real-projects-2026-12.json"
DROP_KEYS = ("TFLN", "TRN")
ROLES = (("zhangwei", "manager"), ("lina", "member"), ("wangqiang", "member"), ("chenjing", "viewer"))


def _load() -> list[dict]:
    with DATA_FILE.open(encoding="utf-8") as fh:
        return json.load(fh)["projects"]


def _backup() -> Path | None:
    src = dbm.db_path()
    if not src.exists():
        return None
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    dst = src.with_name(f"{src.stem}-before-real-seed-{stamp}.db")
    shutil.copy2(src, dst)
    return dst


def _purge_project(c: sqlite3.Connection, pid: int) -> None:
    for table in ("task_tags", "subtasks", "comments", "attachments", "task_links",
                  "transitions", "activities", "tasks", "milestones", "tags",
                  "columns", "swimlanes"):
        if table == "task_tags":
            c.execute("DELETE FROM task_tags WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (pid,))
        elif table == "subtasks":
            c.execute("DELETE FROM subtasks WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (pid,))
        elif table == "comments":
            c.execute("DELETE FROM comments WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (pid,))
        elif table == "attachments":
            c.execute("DELETE FROM attachments WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (pid,))
        elif table == "task_links":
            c.execute("DELETE FROM task_links WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?) "
                      "OR other_task_id IN (SELECT id FROM tasks WHERE project_id = ?)", (pid, pid))
        else:
            c.execute(f"DELETE FROM {table} WHERE project_id = ?", (pid,))


def build_project(c: sqlite3.Connection, spec: dict, users: dict[str, int], today: date) -> dict:
    owner_id = users.get(spec.get("owner") or "zhangwei") or users["zhangwei"]
    row = c.execute("SELECT * FROM projects WHERE key = ?", (spec["key"],)).fetchone()
    if row:
        pid = row["id"]
        _purge_project(c, pid)
        c.execute(
            "UPDATE projects SET name=?, description=?, owner_id=?, start_date=?, end_date=?, "
            "color=?, status='active', is_archived=0, updated_at=? WHERE id=?",
            (spec["name"], spec.get("description", ""), owner_id, spec.get("start"),
             spec.get("end"), spec.get("color", "#0071e3"), now_iso(), pid),
        )
        project = dict(c.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone())
    else:
        project = create_project(c, owner_id, {
            "key": spec["key"], "name": spec["name"], "description": spec.get("description", ""),
            "color": spec.get("color", "#0071e3"), "start_date": spec.get("start"),
            "end_date": spec.get("end"), "skip_defaults": True,
        })
        pid = project["id"]
    for username, role in ROLES:
        if username in users:
            c.execute("INSERT OR IGNORE INTO project_members(project_id, user_id, role) VALUES(?,?,?)",
                      (pid, users[username], role))

    columns: dict[str, dict] = {}
    for pos, col in enumerate(spec["columns"], start=1):
        cur = c.execute(
            "INSERT INTO columns(project_id, title, position, wip_limit, is_done_column, color) "
            "VALUES(?,?,?,?,?,?)",
            (pid, col["title"], pos, col.get("wip", 0), col.get("done", 0), None),
        )
        columns[col["title"]] = {"id": cur.lastrowid, "done": col.get("done", 0)}

    lanes: dict[str, int] = {}
    for pos, lane in enumerate(spec["swimlanes"], start=1):
        cur = c.execute(
            "INSERT INTO swimlanes(project_id, name, position, is_active, wip_limit) VALUES(?,?,?,1,0)",
            (pid, lane, pos),
        )
        lanes[lane] = cur.lastrowid

    milestones: dict[str, int] = {}
    for pos, ms in enumerate(spec.get("milestones", []), start=1):
        due = ms.get("due")
        status = ms.get("status")
        if not status:
            status = "missed" if due and due < today.isoformat() else "planned"
        row_ms = create_milestone(c, pid, {
            "name": ms["name"], "gate": ms.get("gate"), "due_date": due,
            "is_hard": 1 if ms.get("hard") else 0, "status": status,
            "owner_id": users.get(ms.get("owner")) if ms.get("owner") else owner_id,
            "notes": ms.get("notes"), "position": pos,
        }, owner_id)
        milestones[ms["name"]] = row_ms["id"]

    counts = {title: 0 for title in columns}
    for task in spec.get("tasks", []):
        col_title = task.get("column") or spec["columns"][0]["title"]
        col = columns.get(col_title) or columns[spec["columns"][0]["title"]]
        lane_id = lanes.get(task.get("lane")) or 0
        payload = {
            "title": task["title"], "column_id": col["id"], "swimlane_id": lane_id,
            "assignee_id": users.get(task.get("assignee")) if task.get("assignee") else owner_id,
            "priority": task.get("priority", 1),
            "start_date": task.get("start"), "due_date": task.get("due"),
            "description": task.get("description", ""),
            "milestone_id": milestones.get(task.get("milestone")) if task.get("milestone") else None,
        }
        created = create_task(c, project, owner_id, payload)["task"]
        tid = created["id"]
        counts[col_title] += 1
        for i, sub in enumerate(task.get("subtasks") or [], start=1):
            c.execute("INSERT INTO subtasks(task_id, title, is_done, assignee_id, position) VALUES(?,?,0,?,?)",
                      (tid, sub, owner_id, i))
        if col["done"]:
            set_status(c, pid, get_task(c, tid), owner_id, "closed")
    return {"key": spec["key"], "id": pid, "tasks": counts,
            "milestones": len(milestones), "swimlanes": len(lanes)}


def run(dry_run: bool = False) -> dict:
    specs = _load()
    users: dict[str, int] = {}
    summary: dict = {"projects": [], "dropped": []}
    if not dry_run:
        dbm.init_db()
        backup = _backup()
        summary["backup"] = str(backup) if backup else None
    c = sqlite3.connect(str(dbm.db_path()), isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    try:
        c.execute("BEGIN IMMEDIATE")
        users = create_users(c)
        for key in DROP_KEYS:
            row = c.execute("SELECT id FROM projects WHERE key = ?", (key,)).fetchone()
            if row:
                _purge_project(c, row["id"])
                c.execute("DELETE FROM project_members WHERE project_id = ?", (row["id"],))
                c.execute("DELETE FROM projects WHERE id = ?", (row["id"],))
                summary["dropped"].append(key)
        if not dry_run:
            for spec in specs:
                summary["projects"].append(build_project(c, spec, users, date.today()))
        c.execute("COMMIT" if not dry_run else "ROLLBACK")
    except BaseException:
        c.execute("ROLLBACK")
        raise
    finally:
        c.close()
    return summary


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    print(json.dumps(run(dry_run=args.dry_run), ensure_ascii=False, indent=1))
