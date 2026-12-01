"""Weekly report generator (spec 5.8).

Five Markdown sections, every item referenced by its real task key:

1. 本周完成      tasks whose ``closed_at`` falls inside the ISO week
2. 进行中        open tasks grouped by swimlane, with due date and days stuck in column
3. 下周计划      open tasks due next week or high priority anywhere
4. 风险与阻塞    overdue + blocked + milestones due within 14 days
5. 里程碑状态    all milestones with status / days left
"""
from __future__ import annotations

import re
import sqlite3
from datetime import date, datetime, timedelta

from .auth import parse_ts
from .errors import bad_request, not_found
from .models import list_milestones, today_str
from .tasks import decorate_task

WEEK_RE = re.compile(r"^(\d{4})-?W(\d{1,2})$")


def iso_week_bounds(year: int, week: int) -> tuple[date, date]:
    try:
        start = date.fromisocalendar(year, week, 1)
    except ValueError:
        raise bad_request(f"周次无效: {year}-W{week}")
    return start, start + timedelta(days=6)


def parse_week(week: str | None) -> tuple[int, date, date]:
    """``2026-W49`` / ``2026W49`` / ``49`` -> (week number, Monday, Sunday)."""
    today = date.today()
    if not week or not str(week).strip():
        year, num = today.isocalendar()[:2]
        return num, *iso_week_bounds(year, num)
    m = WEEK_RE.match(str(week).strip())
    if m:
        num = int(m.group(2))
        return num, *iso_week_bounds(int(m.group(1)), num)
    if str(week).strip().isdigit():
        return int(week), *iso_week_bounds(today.isocalendar()[0], int(week))
    raise bad_request("week 参数格式应为 2026-W49")


def _days_between(a: datetime, b: datetime) -> float:
    return max(0.0, (b - a).total_seconds()) / 86400.0


def _col_titles(c: sqlite3.Connection, project_id: int) -> dict[int, str]:
    return {
        r["id"]: r["title"]
        for r in c.execute("SELECT id, title FROM columns WHERE project_id = ?", (project_id,))
    }


def _stay_days(c: sqlite3.Connection, task: sqlite3.Row, now: datetime) -> float | None:
    """Days spent in the current column (since the last column change)."""
    last = c.execute(
        "SELECT at FROM transitions WHERE task_id = ? AND to_column_id = ? "
        "ORDER BY at DESC, id DESC LIMIT 1",
        (task["id"], task["column_id"]),
    ).fetchone()
    since = parse_ts(last["at"]) if last else parse_ts(task["moved_at"] or task["created_at"])
    if not since:
        return None
    return round(_days_between(since, now), 1)


def _line(c: sqlite3.Connection, project_key: str, task: sqlite3.Row, today: str,
          cols: dict[int, str], now: datetime, with_stay: bool = False) -> str:
    """One Markdown bullet for a task, e.g. ``- FAB-12 标题 — @张三 · 截止 12-01 · 本列 3.2 天``."""
    d = decorate_task(c, project_key, task, today)
    bits = []
    if d.get("assignee_name"):
        bits.append(f"@{d['assignee_name']}")
    bits.append(f"列「{cols.get(d['column_id'], '?')}」")
    if d.get("due_date"):
        bits.append(f"截止 {d['due_date']}")
    if d.get("milestone_name"):
        star = "⭐" if d.get("is_hard_milestone") else ""
        bits.append(f"里程碑 {star}{d['milestone_name']}")
    if with_stay:
        stay = _stay_days(c, task, now)
        if stay is not None:
            bits.append(f"本列停留 {stay:g} 天")
    suffix = (" — " + " · ".join(bits)) if bits else ""
    return f"- {d['key']} {task['title']}{suffix}"


def build_weekly_report(
    c: sqlite3.Connection,
    project_key: str,
    week: str | None = None,
    today: str | None = None,
) -> dict:
    project = c.execute("SELECT * FROM projects WHERE key = ?", (project_key,)).fetchone()
    if not project:
        raise not_found(f"项目 {project_key} 不存在")
    number, start, end = parse_week(week)
    today = today or today_str()
    next_start = end + timedelta(days=1)
    next_end = end + timedelta(days=7)
    now = datetime.now()
    cols = _col_titles(c, project["id"])
    pid = project["id"]

    def fetch(sql: str, params: list) -> list[sqlite3.Row]:
        return c.execute(sql, [pid, *params]).fetchall()

    # 1. completed this week (closed_at inside the ISO week)
    completed = fetch(
        "SELECT * FROM tasks WHERE project_id = ? AND closed_at IS NOT NULL "
        "AND substr(closed_at, 1, 10) BETWEEN ? AND ? ORDER BY closed_at",
        [start.isoformat(), end.isoformat()],
    )
    # 2. in progress (open), grouped by swimlane
    open_rows = fetch(
        "SELECT * FROM tasks WHERE project_id = ? AND status = 'open' "
        "ORDER BY swimlane_id, column_id, priority DESC, id",
        [],
    )
    lanes = {
        r["id"]: r["name"]
        for r in c.execute("SELECT id, name FROM swimlanes WHERE project_id = ?", (pid,))
    }
    grouped: dict[str, list[sqlite3.Row]] = {}
    for t in open_rows:
        grouped.setdefault(lanes.get(t["swimlane_id"] or 0) or "默认泳道", []).append(t)
    # 3. next week plan
    next_week = fetch(
        "SELECT * FROM tasks WHERE project_id = ? AND status = 'open' "
        "AND due_date BETWEEN ? AND ? ORDER BY due_date, priority DESC",
        [next_start.isoformat(), next_end.isoformat()],
    )
    plan_ids = {t["id"] for t in next_week}
    high = fetch(
        "SELECT * FROM tasks WHERE project_id = ? AND status = 'open' AND priority >= 2 "
        "ORDER BY priority DESC, due_date IS NULL, due_date",
        [],
    )
    plan = list(next_week) + [t for t in high if t["id"] not in plan_ids]
    # 4. risks
    overdue = fetch(
        "SELECT * FROM tasks WHERE project_id = ? AND status = 'open' AND due_date IS NOT NULL "
        "AND due_date <> '' AND due_date < ? ORDER BY due_date",
        [today],
    )
    blocked: list[sqlite3.Row] = []
    blocker_names: dict[int, list[str]] = {}
    seen: set[int] = set()
    for row in c.execute(
        "SELECT l.other_task_id AS tid, b.* FROM task_links l "
        "JOIN tasks b ON b.id = l.task_id JOIN tasks t ON t.id = l.other_task_id "
        "WHERE l.type = 'blocks' AND t.project_id = ? AND t.status = 'open' "
        "AND b.status = 'open' ORDER BY l.other_task_id",
        (pid,),
    ).fetchall():
        blocker_names.setdefault(row["tid"], []).append(f"{project_key}-{row['id']}")
        if row["tid"] not in seen:
            seen.add(row["tid"])
            blocked.append(
                c.execute("SELECT * FROM tasks WHERE id = ?", (row["tid"],)).fetchone()
            )
    milestones = list_milestones(c, project["id"])
    horizon = (date.fromisoformat(today) + timedelta(days=14)).isoformat()
    nearing = [
        m for m in milestones
        if m["status"] != "hit" and m["due_date"] and m["due_date"] <= horizon
    ]
    def bullets(rows, with_stay=False) -> list[str]:
        return [_line(c, project_key, t, today, cols, now, with_stay) for t in rows]

    lines: list[str] = []
    lines.append(f"# {project['name']}（{project_key}）周报 · {start.year} 年第 {number} 周")
    lines.append("")
    lines.append(f"> 统计区间 {start.isoformat()} ~ {end.isoformat()}；生成时间 {now.strftime('%Y-%m-%d %H:%M')}")
    lines.append("")
    lines.append(f"## 一、本周完成（{len(completed)} 项）")
    lines.append("")
    lines.extend(bullets(completed) or ["- 无"])
    lines.append("")
    lines.append(f"## 二、进行中（{len(open_rows)} 项）")
    lines.append("")
    if not grouped:
        lines.append("- 无")
    for lane_name, rows in grouped.items():
        lines.append(f"### {lane_name}（{len(rows)} 项）")
        lines.append("")
        lines.extend(bullets(rows, with_stay=True))
        lines.append("")
    lines.append(f"## 三、下周计划（{len(plan)} 项）")
    lines.append("")
    lines.extend(bullets(plan) or ["- 无"])
    lines.append("")
    lines.append("## 四、风险与阻塞")
    lines.append("")
    lines.append(f"### 逾期（{len(overdue)} 项）")
    lines.append("")
    lines.extend(bullets(overdue) or ["- 无"])
    lines.append("")
    lines.append(f"### 被阻塞（{len(blocked)} 项）")
    lines.append("")
    if blocked:
        for t in blocked:
            base = _line(c, project_key, t, today, cols, now)
            who = "、".join(blocker_names.get(t["id"], []))
            lines.append(f"{base} — 被 {who} 阻塞")
    else:
        lines.append("- 无")
    lines.append("")
    lines.append(f"### 临近里程碑（14 天内，{len(nearing)} 项）")
    lines.append("")
    if nearing:
        for m in nearing:
            star = "⭐" if m["is_hard"] else ""
            gate = f"[{m['gate']}]" if m["gate"] else ""
            lines.append(
                f"- {star}{m['name']} {gate} — 截止 {m['due_date']}（剩余 {m['days_left']} 天）· "
                f"关联未完成任务 {m['open_task_count']} 项 · 状态 {_MILESTONE_CN.get(m['status'], m['status'])}"
            )
    else:
        lines.append("- 无")
    lines.append("")
    lines.append("## 五、里程碑状态")
    lines.append("")
    if milestones:
        lines.append("| 里程碑 | 门禁 | 日期 | 刚性 | 状态 | 关联任务 |")
        lines.append("|---|---|---|---|---|---|")
        for m in milestones:
            lines.append(
                f"| {m['name']} | {m['gate'] or '-'} | {m['due_date'] or '-'} | "
                f"{'⭐' if m['is_hard'] else '-'} | {_MILESTONE_CN.get(m['status'], m['status'])} | "
                f"{m['task_count']} |"
            )
    else:
        lines.append("- 无")
    lines.append("")
    markdown = "\n".join(lines)

    stats = {
        "project_key": project_key,
        "week": f"{start.year}-W{number:02d}",
        "week_from": start.isoformat(),
        "week_to": end.isoformat(),
        "completed": len(completed),
        "in_progress": len(open_rows),
        "next_week": len(plan),
        "overdue": len(overdue),
        "blocked": len(blocked),
        "milestones_near": len(nearing),
        "milestones_missed": sum(1 for m in milestones if m["status"] == "missed"),
        "by_lane": {k: len(v) for k, v in grouped.items()},
        "by_column": {
            cols.get(col_id, "?"): sum(1 for t in open_rows if t["column_id"] == col_id)
            for col_id in cols
        },
        "task_keys": [f"{project_key}-{t['id']}" for t in [*completed, *open_rows]],
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%S"),
    }
    return {
        "markdown": markdown,
        "stats": stats,
        "project": {"key": project_key, "name": project["name"]},
    }


_MILESTONE_CN = {"planned": "计划", "hit": "达成", "missed": "延期"}
