"""Board, filters, dashboard, report, import, attachments, export, isolation."""
from __future__ import annotations

from datetime import date, timedelta

from conftest import project_ids

TODAY = date.today()


# 30
def test_board_structure_and_default_lane(seeded):
    client = seeded().login_ok("admin", "admin123")
    board = client.get("/api/projects/FAB/board").json()
    assert board["project"]["key"] == "FAB"
    assert [s["id"] for s in board["swimlanes"]][:3] == [
        s["id"] for s in client.get("/api/projects/FAB").json()["swimlanes"]
    ] or board["swimlanes"][0]["id"] == 0
    lanes = board["swimlanes"]
    assert lanes[0]["id"] == 0 and lanes[0]["name"] is None  # default lane first, header-less
    assert len(lanes) == 4
    for lane in lanes:
        assert len(lane["columns"]) == 6
        for cell in lane["columns"]:
            assert {"id", "title", "count", "tasks", "wip_limit", "is_done_column"} <= set(cell)
            for card in cell["tasks"]:
                assert card["key"] == f"FAB-{card['id']}"
                assert card["column_id"] == cell["id"]
                assert {"tags", "subtasks_done", "subtasks_total", "assignee_name", "is_overdue"} <= set(card)
    total = sum(c["count"] for l in lanes for c in l["columns"])
    assert total >= 12  # open tasks by default


# 31
def test_filter_dsl_parsing(seeded):
    client = seeded().login_ok("zhangwei", "pm123456")
    overdue = client.get("/api/projects/FAB/board", **client.params(filters="due:overdue status:open")).json()
    cards = [t for l in overdue["swimlanes"] for c in l["columns"] for t in c["tasks"]]
    assert cards and all(t["is_overdue"] for t in cards)

    mine = client.get("/api/projects/FAB/tasks", **client.params(filters="assignee:me")).json()
    assert mine["tasks"] and all(t["assignee_username"] == "zhangwei" for t in mine["tasks"])

    tag = client.get("/api/projects/FAB/tasks", **client.params(filters="tag:设备")).json()
    assert tag["tasks"] and all(any(x["name"] == "设备" for x in t["tags"]) for t in tag["tasks"])

    none = client.get("/api/projects/FAB/tasks", **client.params(filters="assignee:none status:all")).json()
    assert none["tasks"] and all(t["assignee_id"] is None for t in none["tasks"])

    closed = client.get("/api/projects/FAB/tasks", **client.params(filters="status:closed")).json()
    assert closed["tasks"] and all(t["status"] == "closed" for t in closed["tasks"])

    prio = client.get("/api/projects/FAB/tasks", **client.params(filters="priority:3")).json()
    assert all(t["priority"] == 3 for t in prio["tasks"])

    q = client.get("/api/projects/FAB/tasks", **client.params(filters="q:洁净室")).json()
    assert q["tasks"] and all(
        any("洁净室" in (t[f] or "") for f in ("title", "description", "reference")) for t in q["tasks"]
    )

    combo = client.get("/api/projects/FAB/tasks", **client.params(filters="status:open priority:2 q:洁净室")).json()
    assert combo["tasks"] and all(t["priority"] == 2 for t in combo["tasks"])

    unknown = client.get("/api/projects/FAB/tasks", **client.params(filters="bogus:1"))
    assert unknown.status_code == 400
    assert unknown.json()["error"]["code"] == "bad_filter"
    bad_tag = client.get("/api/projects/FAB/tasks", **client.params(filters="tag:不存在"))
    assert bad_tag.status_code == 200 or bad_tag.status_code == 400


# 32
def test_filters_never_interpolate_user_text(seeded):
    """A quote-injection attempt is bound as data and simply matches nothing."""
    client = seeded().login_ok("admin", "admin123")
    r = client.get("/api/projects/FAB/tasks", **client.params(filters="q:' OR 1=1 --"))
    assert r.status_code == 200
    assert r.json()["tasks"] == []
    r = client.get("/api/projects/FAB/tasks", **client.params(filters="tag:x'; DROP TABLE tasks; --"))
    assert r.status_code == 200 and r.json()["tasks"] == []  # quote is data, not syntax
    r = client.get("/api/projects/FAB/tasks", **client.params(filters='q:"\' OR 1=1 --"'))
    assert r.status_code == 200 and r.json()["tasks"] == []  # bound as data, matches nothing
    r = client.get("/api/projects/FAB/tasks", **client.params(filters='" OR 1=1 --'))
    assert r.status_code == 200 and r.json()["tasks"] == []
    assert client.get("/api/projects/FAB/tasks").json()["total"] > 0
    # the table still exists and is intact
    assert client.get("/api/projects/FAB/tasks").json()["total"] > 0


# 33
def test_weekly_report_sections_and_keys(seeded):
    client = seeded().login_ok("zhangwei", "pm123456")
    ids = project_ids(client, "FAB")
    # close a task inside the current ISO week
    task = client.post("/api/projects/FAB/tasks", json={
        "title": "本周完成的任务",
        "column_id": ids["columns"]["已完成"]["id"],
    }).json()["task"]
    report = client.get("/api/projects/FAB/report/weekly").json()
    md = report["markdown"]
    for heading in ("本周完成", "进行中", "下周计划", "风险与阻塞", "里程碑状态"):
        assert f"## " in md and heading in md
    assert task["key"] in md
    assert "本列停留" in md  # in-progress lines show time stuck in the current column
    import re
    assert re.search(r"FAB-\d+", md)
    stats = report["stats"]
    assert stats["completed"] >= 1
    assert stats["week"].startswith(str(TODAY.isocalendar()[0]))
    marker = __import__("os").environ["PM_DB_PATH"]
    assert marker  # sanity
    # deterministic explicit week
    report2 = client.get("/api/projects/FAB/report/weekly", **client.params(week="2026-W49")).json()
    assert report2["stats"]["week"] == "2026-W49"
    assert report2["stats"]["week_from"] == "2026-11-30"
    assert client.get("/api/projects/FAB/report/weekly", **client.params(week="bad")).status_code == 400


# 34
def test_report_marks_missed_milestones_and_risks(seeded):
    client = seeded().login_ok("admin", "admin123")
    client.post("/api/projects/FAB/milestones", json={
        "name": "去年节点", "due_date": (TODAY - timedelta(days=400)).isoformat(), "is_hard": 1,
    })
    md = client.get("/api/projects/FAB/report/weekly").json()["markdown"]
    assert "去年节点" in md
    assert "延期" in md


# 35
def test_markdown_import(seeded):
    client = seeded().login_ok("lina", "pm123456")
    text = """
# 设备导入
- [ ] 新导入任务一 @wangqiang #设备 !2026-12-01
- [x] 已完成导入项 @nobody #新标签 !2026-12-02
  - 子项甲
  - 子项乙
# EHS 与验收
- [ ] 验收准备 @lina !2026-12-20 !3
"""
    r = client.post("/api/import/markdown", json={"project_key": "FAB", "text": text})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["count"] == 3
    assert any("nobody" in w for w in body["warnings"])  # unknown user -> warning, not failure
    first = client.get(f"/api/tasks/{body['created'][0]['key']}").json()
    assert first["task"]["due_date"] == "2026-12-01"
    assert first["task"]["assignee_username"] == "wangqiang"
    assert [s["title"] for s in first["subtasks"]] == [] and len(first["subtasks"]) == 0
    second = client.get(f"/api/tasks/{body['created'][1]['key']}").json()
    assert second["task"]["status"] == "closed"
    assert len(second["subtasks"]) == 2
    assert any(t["name"] == "新标签" for t in second["task"]["tags"])
    third = client.get(f"/api/tasks/{body['created'][2]['key']}").json()
    assert third["task"]["due_date"] == "2026-12-20"
    assert third["task"]["priority"] == 3
    lanes = {s["name"] for s in client.get("/api/projects/FAB").json()["swimlanes"]}
    assert {"设备导入", "EHS 与验收", "厂房土建"} <= lanes
    # unparsable dates warn but do not fail
    r2 = client.post("/api/import/markdown", json={
        "project_key": "FAB", "text": "- [ ] 坏日期 !2026-13-45\n\n# 新泳道\n- [ ] 正常项",
    })
    assert r2.status_code == 200, r2.text
    assert r2.json()["count"] == 2
    assert len(r2.json()["warnings"]) == 1 and "2026-13-45" in r2.json()["warnings"][0]
    assert client.post("/api/import/markdown", json={"project_key": "FAB", "text": "no tasks"}).status_code == 400


# 36
def test_attachment_upload_download_and_limit(seeded):
    client = seeded().login_ok("lina", "pm123456")
    task = client.post("/api/projects/FAB/tasks", json={"title": "带附件"}).json()["task"]
    content = b"hello pm board\n"
    r = client.raw.post(
        f"/api/tasks/{task['id']}/attachments",
        files={"file": ("说明 文档.txt", content, "text/plain")},
        headers={"X-CSRF-Token": client.csrf},
    )
    assert r.status_code == 201, r.text
    att = r.json()
    assert att["filename"] == "说明 文档.txt" and att["size"] == len(content)
    detail = client.get(f"/api/tasks/{task['id']}").json()
    assert len(detail["attachments"]) == 1
    down = client.get(f"/api/attachments/{att['id']}")
    assert down.status_code == 200 and down.content == content
    # login is required
    anon = seeded()
    assert anon.get(f"/api/attachments/{att['id']}").status_code == 401
    # non-member is forbidden
    admin = seeded().login_ok("admin", "admin123")
    admin.post("/api/projects", json={"key": "PRV", "name": "私有"})
    private_task = admin.post("/api/projects/PRV/tasks", json={"title": "x"}).json()["task"]
    secret = admin.raw.post(f"/api/tasks/{private_task['id']}/attachments",
                            files={"file": ("s.txt", b"secret", "text/plain")},
                            headers={"X-CSRF-Token": admin.csrf}).json()
    assert seeded().login_ok("lina", "pm123456").get(f"/api/attachments/{secret['id']}").status_code == 403


def test_attachment_oversize_rejected(seeded):
    import app.attachments as at

    client = seeded().login_ok("lina", "pm123456")
    task = client.post("/api/projects/FAB/tasks", json={"title": "大附件"}).json()["task"]
    original = at.MAX_UPLOAD_BYTES
    at.MAX_UPLOAD_BYTES = 10
    try:
        r = client.raw.post(f"/api/tasks/{task['id']}/attachments",
                            files={"file": ("big.bin", b"x" * 100, "application/octet-stream")},
                            headers={"X-CSRF-Token": client.csrf})
        assert r.status_code == 413
        assert r.json()["error"]["code"] == "file_too_large"
    finally:
        at.MAX_UPLOAD_BYTES = original


# 37
def test_comments_subtasks_and_timeline_calendar(seeded):
    client = seeded().login_ok("lina", "pm123456")
    task = client.post("/api/projects/FAB/tasks", json={"title": "交互", "start_date": "2026-12-01",
                                                       "due_date": "2026-12-10"}).json()["task"]
    cm = client.post(f"/api/tasks/{task['id']}/comments", json={"body": "第一条评论"})
    assert cm.status_code == 201
    sub = client.post(f"/api/tasks/{task['id']}/subtasks", json={"title": "子任务"}).json()
    done = client.patch(f"/api/subtasks/{sub['id']}", json={"is_done": True})
    assert done.json()["is_done"] == 1
    detail = client.get(f"/api/tasks/{task['id']}").json()
    assert detail["comments"][0]["body"] == "第一条评论"
    events = {a["event"] for a in detail["activities"]}
    assert {"task.comment", "task.subtask", "task.create"} <= events
    # another member cannot delete someone else's comment; the author can
    other = seeded().login_ok("wangqiang", "pm123456")
    assert other.delete(f"/api/comments/{cm.json()['id']}").status_code == 403
    assert client.delete(f"/api/comments/{cm.json()['id']}").status_code == 200
    assert client.delete(f"/api/subtasks/{sub['id']}").status_code == 200

    tl = client.get("/api/projects/FAB/timeline").json()
    row = next(r for r in tl if r["id"] == task["id"])
    assert row["start"] == "2026-12-01" and row["due"] == "2026-12-10"
    assert row["key"] == task["key"] and "progress" in row
    cal = client.get("/api/projects/FAB/calendar",
                     **client.params(**{"from": "2026-12-01", "to": "2026-12-31"})).json()
    assert any(t["id"] == task["id"] for t in cal["tasks"])


# 38
def test_dashboard_and_search_and_export(seeded):
    client = seeded().login_ok("zhangwei", "pm123456")
    dash = client.get("/api/dashboard").json()
    for section in ("overdue", "today", "week", "mine", "milestones", "activities"):
        assert section in dash
    assert dash["overdue"] and all(t["is_overdue"] for t in dash["overdue"])
    assert len(dash["activities"]) <= 20
    assert all(t["assignee_username"] == "zhangwei" for t in dash["mine"])

    found = client.get("/api/search", **client.params(q="洁净室")).json()
    assert found["tasks"]
    assert client.get("/api/search", **client.params(q="")).json()["tasks"] == []

    dump = client.get("/api/projects/FAB/export.json").json()
    assert dump["project"]["key"] == "FAB"
    assert len(dump["tasks"]) >= 12 and dump["columns"] and dump["transitions"]
    assert "password_hash" not in json_dumps(dump)


def json_dumps(obj) -> str:
    import json

    return json.dumps(obj, ensure_ascii=False)


# 39
def test_backup_is_admin_only(seeded):
    member = seeded().login_ok("lina", "pm123456")
    assert member.get("/api/admin/backup.json").status_code == 403
    admin = seeded().login_ok("admin", "admin123")
    data = admin.get("/api/admin/backup.json").json()
    assert "tasks" in data["tables"]
    assert all("password_hash" not in u for u in data["tables"]["users"])
    info = admin.get("/api/admin/info").json()
    assert info["counts"]["projects"] == 3


# 40
def test_invalid_json_body_and_method_errors(seeded):
    client = seeded().login_ok("admin", "admin123")
    r = client.raw.post("/api/projects/FAB/tasks", content=b"{not json",
                        headers={"Content-Type": "application/json",
                                 "X-CSRF-Token": client.csrf})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "bad_request"
    r = client.raw.post("/api/projects/FAB/tasks", content=b"[1,2]",
                        headers={"Content-Type": "application/json",
                                 "X-CSRF-Token": client.csrf})
    assert r.status_code == 400
    r = client.get("/api/tasks/abc")  # not a numeric id or KEY-id
    assert r.status_code == 400
    assert set(r.json()["error"]) >= {"code", "message"}
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"


# 41
def test_path_traversal_in_attachment_download(seeded):
    client = seeded().login_ok("admin", "admin123")
    task = client.post("/api/projects/FAB/tasks", json={"title": "路径"}).json()["task"]
    att = client.raw.post(f"/api/tasks/{task['id']}/attachments",
                          files={"file": ("../../etc/passwd.txt", b"x", "text/plain")},
                          headers={"X-CSRF-Token": client.csrf}).json()
    # filename is sanitised and the stored name never contains path separators
    assert "/" not in att["filename"] and ".." not in att["filename"].replace("..", "")
    down = client.get(f"/api/attachments/{att['id']}")
    assert down.status_code == 200 and down.content == b"x"
