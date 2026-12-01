"""Import Markdown task lists::

    - [ ] 标题 @username #tag #tag2 !2026-12-01
    - [x] 已完成的任务 @alice !2026-12-05
    ## 泳道名          (a heading switches the swimlane for following items)
    - [ ] 子项            (indented checkbox -> subtask of the previous task)

Unknown usernames / tags produce warnings and never fail the import.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

TASK_LINE = re.compile(r"^(?P<indent>[ \t]*)[-*+][ \t]+\[(?P<mark>[ xX])\][ \t]+(?P<body>.+)$")
SUBTASK_LINE = re.compile(r"^(?P<indent>[ \t]*)[-*+][ \t]+(?P<body>.+)$")
HEADING = re.compile(r"^(#{1,6})\s+(?P<title>.+?)\s*$")
AT_RE = re.compile(r"(?:^|\s)@([A-Za-z0-9_.\-]+)")
# Tokens: an optional single-separator, then # and the tag up to whitespace.
HASH_RE = re.compile(r"(?:^|(?<=\s))#([^\s#]+)")
# Order matters: "!..." consumes dates first so "!3" never eats "!2026-..." digits.
BANG_RE = re.compile(
    r"(?:^|\s)!(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}|\d{1,2}月\d{1,2}日)(?=\s|$)"
)
PRIO_RE = re.compile(r"(?:^|\s)!!?([0-3])(?=\s|$)")
CLEAN_RE = re.compile(r"\s+")


@dataclass
class ParsedItem:
    title: str
    done: bool = False
    usernames: list[str] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)
    due_date: str | None = None
    priority: int | None = None
    lane: str | None = None
    line_no: int = 0
    subtasks: list[str] = field(default_factory=list)


@dataclass
class ParsedDocument:
    items: list[ParsedItem] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _normalise_date(raw: str, year: int) -> str | None:
    if re.match(r"^\d{4}-\d{1,2}-\d{1,2}$", raw):
        y, m, d = (int(x) for x in raw.split("-"))
    elif re.match(r"^\d{1,2}/\d{1,2}$", raw):
        m, d = (int(x) for x in raw.split("/"))
        y = year
    elif raw.endswith("日") and "月" in raw:
        m, d = (int(x) for x in re.findall(r"\d+", raw))
        y = year
    else:
        return None
    try:
        return datetime(y, m, d).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _parse_body(body: str, year: int, warnings: list[str], line_no: int) -> ParsedItem:
    usernames = AT_RE.findall(body)
    tags = [t for t in HASH_RE.findall(body)]
    tmp = BANG_RE.sub(" ", body)          # mask dates first
    prios = PRIO_RE.findall(tmp)
    tmp = PRIO_RE.sub(" ", tmp)
    rest = AT_RE.sub(" ", HASH_RE.sub(" ", tmp))
    bangs = BANG_RE.findall(body)
    due = None
    for raw in bangs:
        due = _normalise_date(raw, year)
        if due is None:
            warnings.append(f"第 {line_no} 行：日期「{raw}」无法解析，已忽略")
    title = CLEAN_RE.sub(" ", rest.replace("  ", " ")).strip(" -–—:：") or "(无标题)"
    return ParsedItem(
        title=title,
        usernames=usernames,
        tags=sorted({t for t in tags if t}),
        due_date=due,
        priority=int(prios[0]) if prios else None,
        line_no=line_no,
    )


def parse_markdown(text: str, year: int | None = None) -> ParsedDocument:
    year = year or datetime.now().year
    doc = ParsedDocument()
    lane: str | None = None
    parent: ParsedItem | None = None  # task the following indented items belong to
    for idx, raw_line in enumerate((text or "").splitlines(), start=1):
        line = raw_line.rstrip()
        if not line.strip():
            continue  # blank lines do not break a subtask block
        heading = HEADING.match(line)
        if heading:
            lane = heading.group("title").strip()
            parent = None
            continue
        m = TASK_LINE.match(line)
        if m is None:
            # Indented plain bullets ("  - 子项") are subtasks of the previous task.
            sub = SUBTASK_LINE.match(line)
            if sub is not None and sub.group("indent"):
                if parent is None:
                    doc.warnings.append(
                        f"第 {idx} 行：子项「{sub.group('body').strip()}」没有父任务，已忽略"
                    )
                else:
                    parent.subtasks.append(sub.group("body").strip())
            else:
                parent = None
            continue
        body = m.group("body").strip()
        item = _parse_body(body, year, doc.warnings, idx)
        item.done = m.group("mark") in ("x", "X")
        item.lane = lane
        if m.group("indent"):
            if parent is None:
                doc.warnings.append(f"第 {idx} 行：缩进子项「{item.title}」没有父任务，按独立任务导入")
                doc.items.append(item)
            else:
                parent.subtasks.append(item.title)
            continue
        doc.items.append(item)
        parent = item
    return doc


def resolve_users(usernames: list[str], known: dict[str, int]) -> tuple[int | None, list[str]]:
    """Map @mentions to user ids; unknown names become warnings."""
    warnings: list[str] = []
    resolved = None
    for name in usernames:
        uid = known.get(name.lower())
        if uid is None:
            warnings.append(f"未知用户 @{name}，已忽略负责人")
            continue
        if resolved is not None and resolved != uid:
            warnings.append(f"多个负责人 @{name} 只取第一个")
            continue
        resolved = uid
    return resolved, warnings
