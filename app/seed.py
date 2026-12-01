"""Rebuild the database with demo data::

    python3 -m app.seed            # wipe data/pm.db and rebuild

3 projects (FAB 建厂与产线 / TFLN 工艺线 / TRN 培训体系), 5 users,
per project: 3 swimlanes, 6 columns, >= 12 tasks spread over the columns
(including overdue and closed ones), >= 3 milestones (one hard/rigid), tags,
subtasks, comments, dependencies and a transition history.
"""
from __future__ import annotations

import os
import random
import sqlite3
from datetime import date, datetime, timedelta

from . import db as dbm
from .auth import hash_password, now, ts_to_db
from . import board_config
from .models import create_milestone, create_project, log_activity
from .tags import get_or_create_tag
from .tasks import create_task, get_task, set_status

RNG = random.Random(20261130)

COLUMNS = [
    ("待办", 0, 0), ("进行中", 4, 0), ("等待中", 3, 0), ("评审", 2, 0),
    ("已完成", 0, 1), ("已归档", 0, 1),
]

USERS = [
    {"username": "admin", "display_name": "系统管理员", "role": "admin", "password": "admin123",
     "color": "#0071e3", "email": "admin@originluna.local"},
    {"username": "zhangwei", "display_name": "张伟", "role": "manager", "password": "pm123456",
     "color": "#34c759", "email": "zhangwei@originluna.local"},
    {"username": "lina", "display_name": "李娜", "role": "member", "password": "pm123456",
     "color": "#ff9f0a", "email": "lina@originluna.local"},
    {"username": "wangqiang", "display_name": "王强", "role": "member", "password": "pm123456",
     "color": "#af52de", "email": "wangqiang@originluna.local"},
    {"username": "chenjing", "display_name": "陈静", "role": "viewer", "password": "pm123456",
     "color": "#5ac8fa", "email": "chenjing@originluna.local"},
]

PROJECTS = [
    {
        "key": "FAB", "name": "建厂与产线", "color": "#0071e3", "owner": "zhangwei",
        "description": "静月原点一期厂房建设、洁净室与产线设备导入。",
        "swimlanes": [
            {"name": "厂房土建", "wip_limit": 0},
            {"name": "设备导入", "wip_limit": 0},
            {"name": "EHS 与验收", "wip_limit": 0},
        ],
        "milestones": [
            {"name": "G1 概念设计关闭", "gate": "G1", "offset": -40, "is_hard": 0, "status": "hit", "owner": "zhangwei"},
            {"name": "G2 洁净室交付", "gate": "G2", "offset": 18, "is_hard": 1, "owner": "zhangwei",
             "notes": "刚性节点：主设备进场前提"},
            {"name": "G3 首片流片", "gate": "G3", "offset": -6, "is_hard": 0, "owner": "lina"},
            {"name": "G4 量产就绪", "gate": "G4", "offset": 95, "is_hard": 0, "owner": "zhangwei"},
        ],
        "spread_lanes": True,
        "tags": [("洁净室", "#5ac8fa"), ("设备", "#ff9f0a"), ("法务", "#8e8e93"), ("安全", "#ff3b30")],
        "tasks": [
            ("洁净室 FFU 安装复核", "inprogress", 0, "lina", 2, -3, 4, ["洁净室"], "G2 洁净室交付"),
            ("主设备 光刻机到场检验", "waiting", 1, "wangqiang", 3, -10, -2, ["设备"], "G2 洁净室交付"),
            ("EHS 消防验收资料", "review", 2, "lina", 2, -12, 6, ["安全"], "G2 洁净室交付"),
            ("厂房钢结构封顶", "done", 0, "zhangwei", 1, -60, -20, [], "G1 概念设计关闭"),
            ("厂务系统 UHP 氮气调试", "todo", 1, "wangqiang", 1, 2, 20, ["设备"], "G4 量产就绪"),
            ("洁净服与耗材采购合同", "done", 2, "lina", 0, -30, -10, ["法务"], None),
            ("设备搬入路线仿真", "todo", 1, "chenjing", 0, 5, 25, ["设备"], "G2 洁净室交付"),
            ("洁净室粒子检测基线", "todo", 0, "lina", 2, 1, 10, ["洁净室"], "G2 洁净室交付"),
            ("消防喷淋改造", "waiting", 2, "wangqiang", 3, -15, -5, ["安全"], "G2 洁净室交付"),
            ("首片流片排产计划", "inprogress", 0, "zhangwei", 3, -4, 3, [], "G3 首片流片"),
            ("供应商保密协议归档", "archived", 2, None, 0, -40, -35, ["法务"], None),
            ("厂务监控系统联调", "todo", 1, None, 1, 10, 40, ["设备"], None),
            ("洁净室空调工况验证", "done", 0, "lina", 1, -25, -8, ["洁净室"], "G1 概念设计关闭"),
            ("设备验收 SOP 编写", "review", 1, "wangqiang", 1, -2, 12, ["设备"], "G4 量产就绪"),
        ],
    },
    {
        "key": "TFLN", "name": "薄膜铌酸锂工艺线", "color": "#af52de", "owner": "zhangwei",
        "description": "TFLN 调制器芯片工艺开发、工艺窗口与可靠性验证。",
        "swimlanes": [
            {"name": "光刻与刻蚀", "wip_limit": 0},
            {"name": "键合与减薄", "wip_limit": 0},
            {"name": "测试表征", "wip_limit": 0},
        ],
        "milestones": [
            {"name": "PDR 初步设计评审", "gate": "PDR", "offset": -20, "is_hard": 1, "status": "hit", "owner": "zhangwei"},
            {"name": "工艺窗口冻结", "gate": "G3", "offset": 12, "is_hard": 0, "owner": "lina"},
            {"name": "可靠性 1000h 验证", "gate": "APQP", "offset": 60, "is_hard": 1, "owner": "wangqiang",
             "notes": "刚性节点：客户送样前必须达成"},
        ],
        "tags": [("光刻", "#0071e3"), ("键合", "#af52de"), ("可靠性", "#ff3b30"), ("DOE", "#34c759")],
        "tasks": [
            ("电子束光刻剂量矩阵 DOE", "inprogress", 0, "lina", 3, -5, -1, ["光刻", "DOE"], "工艺窗口冻结"),
            ("LN 刻蚀侧壁角优化", "inprogress", 0, "wangqiang", 2, -6, 5, ["光刻"], "工艺窗口冻结"),
            ("晶圆键合对准精度提升", "waiting", 1, "lina", 2, -14, 2, ["键合"], "工艺窗口冻结"),
            ("键合界面空洞分析", "review", 1, "wangqiang", 1, -8, 7, ["键合"], None),
            ("调制器 DC 测试脚本", "done", 2, "lina", 1, -30, -12, ["可靠性"], "PDR 初步设计评审"),
            ("波导损耗测试基线", "todo", 2, "wangqiang", 1, 3, 18, ["DOE"], "工艺窗口冻结"),
            ("减薄磨抛工艺参数", "todo", 1, None, 0, 8, 30, ["键合"], None),
            ("光刻胶涂布均匀性", "done", 0, "lina", 2, -40, -18, ["光刻"], None),
            ("APQP 可靠性测试计划", "todo", 2, "zhangwei", 3, 1, 15, ["可靠性"], "可靠性 1000h 验证"),
            ("高温高湿试验夹具", "waiting", 2, "wangqiang", 1, -20, -3, ["可靠性"], "可靠性 1000h 验证"),
            ("工艺 SOP 版本 0.9 评审", "review", 0, "lina", 1, -1, 9, [], "工艺窗口冻结"),
            ("掩膜版版图 DRC 检查", "archived", 0, None, 0, -50, -45, ["光刻"], None),
            ("键合炉温度均匀性校准", "done", 1, "wangqiang", 1, -22, -9, ["键合"], None),
        ],
    },
    {
        "key": "TRN", "name": "培训体系", "color": "#34c759", "owner": "lina",
        "description": "新员工与工艺工程师培养体系：课程、认证与考核。",
        "swimlanes": [
            {"name": "课程开发", "wip_limit": 0},
            {"name": "讲师与认证", "wip_limit": 0},
            {"name": "考核与反馈", "wip_limit": 0},
        ],
        "milestones": [
            {"name": "课程包 v1 发布", "gate": "G2", "offset": -10, "is_hard": 0, "owner": "lina"},
            {"name": "首批认证考试", "gate": "G3", "offset": 25, "is_hard": 1, "owner": "zhangwei",
             "notes": "刚性节点：与产线爬坡计划对齐"},
            {"name": "年度培训体系评审", "gate": None, "offset": 120, "is_hard": 0, "owner": "lina"},
        ],
        "tags": [("课程", "#34c759"), ("认证", "#ff9f0a"), ("考核", "#ff2d55")],
        "tasks": [
            ("净化间操作规范课件", "inprogress", 0, "lina", 2, -7, 2, ["课程"], "课程包 v1 发布"),
            ("光刻机操作认证题库", "review", 0, "wangqiang", 2, -9, 6, ["认证", "考核"], "首批认证考试"),
            ("讲师认证流程草案", "done", 1, "zhangwei", 1, -35, -15, ["认证"], "课程包 v1 发布"),
            ("新员工入职 30 天计划", "done", 0, "lina", 1, -25, -11, ["课程"], "课程包 v1 发布"),
            ("工艺工程师能力矩阵", "waiting", 1, "zhangwei", 2, -13, -2, ["考核"], "首批认证考试"),
            ("培训效果问卷设计", "todo", 2, "chenjing", 0, 4, 16, ["考核"], None),
            ("年度课程日历排期", "todo", 0, "lina", 1, 7, 28, ["课程"], None),
            ("考试系统账号开通", "waiting", 2, None, 2, -18, -4, ["考核"], "首批认证考试"),
            ("EHS 复训课件更新", "inprogress", 0, "wangqiang", 1, -3, 8, ["课程"], None),
            ("首批学员摸底测试", "review", 2, "lina", 1, -2, 5, ["考核"], "首批认证考试"),
            ("外部培训机构比价", "archived", 1, None, 0, -45, -30, ["认证"], None),
            ("讲师试讲评估表", "todo", 1, "chenjing", 0, 12, 35, ["认证"], None),
            ("师徒结对名单确认", "done", 1, "lina", 1, -20, -6, ["课程"], None),
        ],
    },
]

STATUS_TO_COLUMN = {
    "todo": "待办", "inprogress": "进行中", "waiting": "等待中", "review": "评审",
    "done": "已完成", "archived": "已归档",
}


def _is_outstanding_status(status: str) -> bool:
    return status in ("todo", "inprogress", "waiting", "review")


def _wipe() -> None:
    path = dbm.db_path()
    for suffix in ("", "-wal", "-shm"):
        target = path.with_name(path.name + suffix)
        if target.exists():
            target.unlink()
    uploads = dbm.uploads_dir()
    if uploads.exists():
        for f in uploads.iterdir():
            if f.is_file():
                f.unlink()


def _user_ids(c: sqlite3.Connection) -> dict[str, int]:
    return {r["username"]: r["id"] for r in c.execute("SELECT id, username FROM users")}


def create_users(c: sqlite3.Connection) -> dict[str, int]:
    for u in USERS:
        c.execute(
            "INSERT OR IGNORE INTO users(username, display_name, email, password_hash, role, "
            "is_active, color, created_at) VALUES(?,?,?,?,?,1,?,?)",
            (u["username"], u["display_name"], u["email"], hash_password(u["password"]),
             u["role"], u["color"], now()),
        )
    return _user_ids(c)


def seed_project(c: sqlite3.Connection, spec: dict, users: dict[str, int], today: date) -> None:
    project = create_project(c, users[spec["owner"]], {
        "key": spec["key"], "name": spec["name"], "description": spec["description"],
        "color": spec["color"], "skip_defaults": True,
        "start_date": (today - timedelta(days=120)).isoformat(),
        "end_date": (today + timedelta(days=180)).isoformat(),
    })
    pid = project["id"]
    for username, role in (("zhangwei", "manager"), ("lina", "member"),
                           ("wangqiang", "member"), ("chenjing", "viewer")):
        c.execute(
            "INSERT OR IGNORE INTO project_members(project_id, user_id, role) VALUES(?,?,?)",
            (pid, users[username], role),
        )
    # columns
    for pos, (title, wip, done) in enumerate(COLUMNS, start=1):
        c.execute(
            "INSERT INTO columns(project_id, title, position, wip_limit, is_done_column, color) "
            "VALUES(?,?,?,?,?,?)", (pid, title, pos, wip, done, None),
        )
    columns = {r["title"]: r["id"] for r in c.execute(
        "SELECT id, title FROM columns WHERE project_id = ?", (pid,))}
    # swimlanes
    lanes = {}
    for lane in spec["swimlanes"]:
        row = board_config.create_swimlane(c, pid, lane, users[spec["owner"]])
        lanes[lane["name"]] = row["id"]
    # tags
    for name, color in spec["tags"]:
        get_or_create_tag(c, pid, name, color)
    # milestones
    milestones = {}
    for i, ms in enumerate(spec["milestones"], start=1):
        status = ms.get("status") or ("missed" if ms["offset"] < 0 else "planned")
        row = create_milestone(c, pid, {
            "name": ms["name"], "gate": ms.get("gate"),
            "due_date": (today + timedelta(days=ms["offset"])).isoformat(),
            "is_hard": 1 if ms.get("is_hard") else 0, "status": status,
            "owner_id": users.get(ms.get("owner"), None), "notes": ms.get("notes"),
            "position": i,
        }, users[spec["owner"]])
        milestones[ms["name"]] = row["id"]
    # tasks
    for idx, spec_task in enumerate(spec["tasks"]):
        title, status, lane_idx, assignee, priority, start_off, due_off, tags, ms = spec_task
        if spec.get("spread_lanes") and lane_idx != 100:
            lane_idx = idx % len(spec["swimlanes"])
        lane_name = spec["swimlanes"][lane_idx]["name"]
        created = ts_to_db(datetime.now() - timedelta(days=max(1, -start_off + 5)))
        result = create_task(c, project, users[spec["owner"]], {
            "title": title,
            "column_id": columns[STATUS_TO_COLUMN[status]],
            "swimlane_id": lanes[lane_name],
            "assignee_id": users.get(assignee) if assignee else None,
            "priority": priority,
            "start_date": (today + timedelta(days=start_off)).isoformat(),
            "due_date": (today + timedelta(days=due_off)).isoformat(),
            "milestone_id": milestones.get(ms) if ms else None,
            "tags": tags,
            "estimate_hours": RNG.choice([2, 4, 8, 12, 16]),
            "doc_links": [{"label": "设计文档", "url": f"vault://26-PM-Board/{spec['key']}/{idx + 1}"}]
            if idx % 4 == 0 else [],
        })
        task = result["task"]
        task_id = task["id"]
        c.execute("UPDATE tasks SET created_at = ? WHERE id = ?", (created, task_id))
        from_col = columns["待办"]
        c.execute(
            "INSERT INTO transitions(project_id, task_id, from_column_id, to_column_id, user_id, at, "
            "seconds_in_from) VALUES(?,?,?,?,?,?,?)",
            (pid, task_id, from_col, columns[STATUS_TO_COLUMN[status]], users[spec["owner"]], created, 0.0),
        )
        # subtasks
        for s_i in range(RNG.randint(0, 3)):
            c.execute(
                "INSERT INTO subtasks(task_id, title, is_done, assignee_id, position) VALUES(?,?,?,?,?)",
                (task_id, RNG.choice(["准备资料", "现场确认", "数据复核", "报告初稿"]) + f" {s_i + 1}",
                 1 if s_i == 0 and status in ("done", "archived", "review") else 0,
                 users.get(assignee) if assignee else None, s_i + 1),
            )
        # comments
        if idx % 3 == 0:
            c.execute(
                "INSERT INTO comments(task_id, user_id, body, created_at) VALUES(?,?,?,?)",
                (task_id, users.get(assignee) or users["zhangwei"],
                 RNG.choice(["已与供应商确认时间窗口。", "等待上游输入，暂缓推进。", "数据已回收，待复核。"]),
                 created),
            )
        if status in ("done", "archived"):
            closed = ts_to_db(datetime.now() - timedelta(days=RNG.randint(0, 6)))
            set_status(c, pid, get_task(c, task_id), users[spec["owner"]], "closed")
            c.execute("UPDATE tasks SET closed_at = ? WHERE id = ?", (closed, task_id))
            c.execute(
                "INSERT INTO transitions(project_id, task_id, from_column_id, to_column_id, user_id, at, "
                "seconds_in_from) VALUES(?,?,?,?,?,?,?)",
                (pid, task_id, columns[STATUS_TO_COLUMN[status]], columns[STATUS_TO_COLUMN[status]],
                 users[spec["owner"]], closed, 86400.0),
            )
        if status == "archived":
            log_activity(c, pid, users[spec["owner"]], "task.update", "归档任务", task_id)


def seed_dependencies(c: sqlite3.Connection) -> None:
    """A few ``blocks`` edges so "blocked" badges and the report have data."""
    rows = c.execute(
        "SELECT t.id, t.project_id, p.key FROM tasks t JOIN projects p ON p.id = t.project_id "
        "WHERE t.status = 'open' ORDER BY t.id"
    ).fetchall()
    by_project: dict[int, list[int]] = {}
    for r in rows:
        by_project.setdefault(r["project_id"], []).append(r["id"])
    for pid, ids in by_project.items():
        for i in range(0, min(len(ids) - 1, 4), 2):
            c.execute(
                "INSERT OR IGNORE INTO task_links(task_id, other_task_id, type) VALUES(?,?, 'blocks')",
                (ids[i], ids[i + 1]),
            )
        if len(ids) >= 6:
            c.execute(
                "INSERT OR IGNORE INTO task_links(task_id, other_task_id, type) VALUES(?,?, 'relates')",
                (ids[5], ids[0]),
            )


def run(verbose: bool = True) -> dict:
    _wipe()
    dbm.init_db()
    today = date.today()
    c = sqlite3.connect(str(dbm.db_path()), isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    summary = {}
    try:
        c.execute("BEGIN IMMEDIATE")
        users = create_users(c)
        for spec in PROJECTS:
            seed_project(c, spec, users, today)
        seed_dependencies(c)
        c.execute("COMMIT")
    except BaseException:
        c.execute("ROLLBACK")
        raise
    finally:
        counts = {}
        for table in ("users", "projects", "columns", "swimlanes", "tasks", "milestones",
                      "transitions", "activities", "task_links"):
            counts[table] = c.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]
        summary = counts
        c.close()
    if verbose:
        print("Seed data rebuilt at", dbm.db_path())
        print("  ", ", ".join(f"{k}={v}" for k, v in summary.items()))
        print("   账号: admin/admin123, zhangwei|lina|wangqiang/chenjing @ pm123456")
    return summary


if __name__ == "__main__":
    os.environ.pop("PM_SEED_QUIET", None)
    run()
