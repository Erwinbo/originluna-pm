"""Task filter DSL -> parameterised SQL.

Syntax (space separated, combinable)::

    assignee:me|@username|username|none|all
    due:today|week|overdue|none|YYYY-MM-DD|YYYY-MM-DD..YYYY-MM-DD|<today|week>
    status:open|closed|all
    priority:0..3
    tag:xxx          (case insensitive, also accepts #xxx)
    milestone:xxx    (id or name, case insensitive, also accepts !xxx)
    swimlane:xxx     (id or name; "default" == the unassigned lane id 0)
    column:xxx       (id or title)
    q:free text      (also quoted: q:"two words")
    KEY-123          (task key shorthand -> id 123)

User-supplied text is only ever bound as SQL parameters; operators never see
raw user text.
"""
from __future__ import annotations

import re
import sqlite3
from dataclasses import dataclass, field
from datetime import date, timedelta

from .errors import bad_request

KNOWN_KEYS = {"assignee", "due", "status", "priority", "tag", "milestone", "swimlane", "column", "q"}
KEY_TASK = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*-\d+$")
TAG_RE = re.compile(r"^#[^\s#]+$")
MILESTONE_RE = re.compile(r"^![^\s!].*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ID_OR_NAME_RE = re.compile(r"^(?:id:)?\d+$")
CUSTOM_VIEWS = {"mine": "assignee:me status:open", "overdue": "due:overdue status:open",
                "week": "due:week status:open"}


@dataclass
class Parsed:
    columns: list[str] = field(default_factory=list)
    params: list = field(default_factory=list)
    status: str = "open"
    tokens: list[str] = field(default_factory=list)

    def add(self, sql: str, *params) -> None:
        self.columns.append(sql)
        self.params.extend(params)

    def where(self) -> str:
        return " AND ".join(self.columns) if self.columns else "1=1"


QUOTED_RE = re.compile(r'([A-Za-z]+:)?"([^"]*)"')


def split_filters(raw: str | None) -> list[str]:
    """Tokenise a filter string.

    ``key:"free text"`` keeps its spaces; any other quote is literal data (it is
    bound as a SQL parameter, never interpreted) so input like ``q:' OR 1=1 --``
    is simply a search term that matches nothing.
    """
    if not raw:
        return []
    tokens: list[str] = []
    for m in QUOTED_RE.finditer(raw):
        prefix = m.group(1) or ""
        tokens.append(f"{prefix}{m.group(2)}")
    rest = QUOTED_RE.sub(" ", raw)
    tokens.extend(rest.split())
    return tokens


def _today(today: date | None) -> date:
    return today or date.today()


def _week_bounds(d: date) -> tuple[date, date]:
    start = d - timedelta(days=d.weekday())
    return start, start + timedelta(days=6)


def _lookup_id(
    c: sqlite3.Connection, table: str, name_col: str, project_id: int, value: str
) -> int | None:
    if value.isdigit():
        row = c.execute(
            f"SELECT id FROM {table} WHERE id = ? AND project_id = ?", (int(value), project_id)
        ).fetchone()  # table/name_col from constant whitelist below
        return row["id"] if row else None
    row = c.execute(
        f"SELECT id FROM {table} WHERE project_id = ? AND lower({name_col}) = lower(?)",
        (project_id, value),
    ).fetchone()
    return row["id"] if row else None


TABLES = {  # whitelisted (table, name column) pairs for id-or-name lookups
    "tag": ("tags", "name"),
    "milestone": ("milestones", "name"),
    "swimlane": ("swimlanes", "name"),
    "column": ("columns", "title"),
}


def _resolve_ref(c: sqlite3.Connection, project_id: int, kind: str, value: str) -> int:
    table, name_col = TABLES[kind]
    found = _lookup_id(c, table, name_col, project_id, value)
    if found is None:
        raise bad_request(f"过滤器 {kind}:{value} 匹配不到任何对象", "bad_filter")
    return found


def _status_sql(p: Parsed, value: str) -> None:
    value = value.lower()
    if value not in ("open", "closed", "all"):
        raise bad_request("status 只能是 open / closed / all", "bad_filter")
    p.status = value
    if value == "open":
        p.add("t.status = 'open'")
    elif value == "closed":
        p.add("t.status = 'closed'")


def _assignee_sql(c, p: Parsed, project_id: int, user_id: int | None, value: str) -> None:
    value = value.strip()
    low = value.lower()
    if low == "all":
        return
    if low == "me":
        if not user_id:
            raise bad_request("assignee:me 需要登录用户", "bad_filter")
        p.add("t.assignee_id = ?", user_id)
        return
    if low in ("none", "nobody"):
        p.add("t.assignee_id IS NULL")
        return
    username = value.lstrip("@")
    row = c.execute(
        "SELECT id FROM users WHERE lower(username) = lower(?)", (username,)
    ).fetchone()
    if row:
        p.add("t.assignee_id = ?", row["id"])
    else:
        p.add("1 = 0")  # unknown assignee matches nothing


def _due_bound(value: str, today: date) -> tuple[str | None, str | None]:
    """Translate due keywords into bounds reported back to the UI."""
    low = value.lower()
    if low == "today":
        return today.isoformat(), today.isoformat()
    if low in ("week", "thisweek"):
        start, end = _week_bounds(today)
        return start.isoformat(), end.isoformat()
    if low == "overdue":
        return None, (today - timedelta(days=1)).isoformat()
    if low in ("nextweek", "next-week"):
        start, end = _week_bounds(today + timedelta(days=7))
        return start.isoformat(), end.isoformat()
    return None, None


def _due_sql(p: Parsed, value: str, today: date) -> dict | None:
    low = value.lower()
    if low == "none":
        p.add("(t.due_date IS NULL OR t.due_date = '')")
        return None
    if low in ("today", "week", "thisweek", "overdue", "nextweek", "next-week"):
        start, end = _due_bound(low, today)
        lo, hi = _due_bound(low, today)
        if low == "overdue":
            p.add("t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date < ?", hi)
            return {"from": None, "to": hi}
        p.add("t.due_date BETWEEN ? AND ?", lo, hi)
        return {"from": start, "to": end}
    if ".." in value:
        d1, d2 = value.split("..", 1)
        if not (DATE_RE.match(d1) and DATE_RE.match(d2)):
            raise bad_request("due 区间格式应为 YYYY-MM-DD..YYYY-MM-DD", "bad_filter")
        p.add("t.due_date BETWEEN ? AND ?", d1, d2)
        return {"from": d1, "to": d2}
    if DATE_RE.match(value):
        try:
            date.fromisoformat(value)
        except ValueError:
            raise bad_request(f"due 日期无效: {value}", "bad_filter")
        if value < today.isoformat():
            p.add("t.due_date <= ?", value)
        else:
            p.add("t.due_date = ?", value)
        return {"from": value, "to": value}
    raise bad_request(f"due 过滤器无效: {value}", "bad_filter")


def parse(
    c: sqlite3.Connection,
    project_id: int,
    raw: str | None,
    user_id: int | None = None,
    today: date | None = None,
) -> Parsed:
    """Parse ``raw`` into SQL conditions for the given project."""
    today = _today(today)
    if raw and raw.strip() in CUSTOM_VIEWS:
        raw = CUSTOM_VIEWS[raw.strip()]
    tokens = split_filters(raw)
    p = Parsed(tokens=tokens)
    q_parts: list[str] = []

    for token in tokens:
        if TAG_RE.match(token) and ":" not in token[1:]:
            p.add(
                "EXISTS (SELECT 1 FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id "
                "WHERE tt.task_id = t.id AND lower(tg.name) = lower(?))",
                token[1:],
            )
            continue
        if MILESTONE_RE.match(token) and ":" not in token[1:]:
            token = "milestone:" + token[1:]
        elif KEY_TASK.match(token) and ":" not in token:
            try:
                p.add("t.id = ?", int(token.rsplit("-", 1)[1]))
            except ValueError:
                p.add("1 = 0")
            continue

        if ":" not in token:
            q_parts.append(token)
            continue

        key, value = token.split(":", 1)
        key = key.lower()
        if key not in KNOWN_KEYS:
            raise bad_request(f"未知过滤器字段: {key}", "bad_filter")
        if key != "q" and value == "":
            raise bad_request(f"过滤器 {key}: 缺少值", "bad_filter")

        if key == "status":
            _status_sql(p, value)
        elif key == "assignee":
            _assignee_sql(c, p, project_id, user_id, value)
        elif key == "due":
            _due_sql(p, value, today)
        elif key == "priority":
            if value not in ("0", "1", "2", "3"):
                raise bad_request("priority 只能是 0..3", "bad_filter")
            p.add("t.priority = ?", int(value))
        elif key == "tag":
            p.add(
                "EXISTS (SELECT 1 FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id "
                "WHERE tt.task_id = t.id AND lower(tg.name) = lower(?))",
                value.lstrip("#"),
            )
        elif key == "milestone":
            if value.lower() in ("none", "null"):
                p.add("t.milestone_id IS NULL")
            else:
                p.add("t.milestone_id = ?", _resolve_ref(c, project_id, "milestone", value))
        elif key == "swimlane":
            if value.lower() in ("default", "none", "0"):
                p.add("t.swimlane_id = 0")
            else:
                p.add("t.swimlane_id = ?", _resolve_ref(c, project_id, "swimlane", value))
        elif key == "column":
            p.add("t.column_id = ?", _resolve_ref(c, project_id, "column", value))
        elif key == "q":
            q_parts.append(value)

    for part in q_parts:
        like = "%" + part.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        p.add(
            "(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' "
            "OR t.reference LIKE ? ESCAPE '\\')",
            like,
            like,
            like,
        )
    return p


def saved_views() -> dict[str, str]:
    return dict(CUSTOM_VIEWS)
