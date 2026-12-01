"""Project CRUD, task CRUD, move/reorder, WIP, dependencies, milestones, delete rules."""
from __future__ import annotations

from datetime import date, timedelta

from conftest import project_ids

TODAY = date.today()


def _first_task(client, key="FAB", **filters):
    q = " ".join(f"{k}:{v}" for k, v in filters.items())
    body = client.get(f"/api/projects/{key}/tasks", **client.params(filters=q)).json()
    assert body["tasks"], body
    return body["tasks"][0]


# 14
def test_project_crud(seeded):
    client = seeded().login_ok("admin", "admin123")
    projects = client.get("/api/projects").json()
    assert {p["key"] for p in projects} == {"FAB", "TFLN", "TRN"}
    fab = next(p for p in projects if p["key"] == "FAB")
    assert fab["counts"]["open"] > 0 and "overdue" in fab["counts"] and "mine" in fab["counts"]

    created = client.post("/api/projects", json={"key": "PLT", "name": "试产线", "description": "d"})
    assert created.status_code == 201
    body = created.json()
    assert body["key"] == "PLT" and body["owner_id"] == 1
    detail = client.get("/api/projects/PLT").json()
    assert len(detail["columns"]) == 6
    assert detail["members"][0]["role"] == "manager"

    assert client.post("/api/projects", json={"key": "PLT", "name": "dup"}).status_code == 409
    patched = client.patch("/api/projects/PLT", json={"name": "试产线 II", "status": "paused"})
    assert patched.status_code == 200
    assert patched.json()["name"] == "试产线 II" and patched.json()["status"] == "paused"
    assert client.patch("/api/projects/PLT", json={"status": "bogus"}).status_code == 400


# 15
def test_project_detail_payload(seeded):
    client = seeded().login_ok("zhangwei", "pm123456")
    detail = client.get("/api/projects/FAB").json()
    for section in ("project", "columns", "swimlanes", "milestones", "members", "tags"):
        assert section in detail
    assert len(detail["columns"]) == 6
    assert len(detail["swimlanes"]) == 3
    assert len(detail["milestones"]) >= 3
    assert any(m["is_hard"] == 1 for m in detail["milestones"])
    assert detail["access"]["can_edit"] is True


# 16
def test_archive_blocks_member_writes(seeded):
    admin = seeded().login_ok("admin", "admin123")
    assert admin.patch("/api/projects/TRN", json={"is_archived": 1}).status_code == 200
    member = seeded().login_ok("lina", "pm123456")
    r = member.post("/api/projects/TRN/tasks", json={"title": "归档后不可写"})
    assert r.status_code == 403
    assert member.get("/api/projects/TRN/board").status_code == 200
    assert "TRN" not in [p["key"] for p in member.get("/api/projects").json()]
    assert "TRN" in [p["key"] for p in admin.get("/api/projects", **admin.params(include_archived="true")).json()]


# 17
def test_task_crud_and_key(seeded):
    client = seeded().login_ok("lina", "pm123456")
    ids = project_ids(client, "FAB")
    due = (TODAY - timedelta(days=1)).isoformat()
    r = client.post("/api/projects/FAB/tasks", json={
        "title": "新任务 A", "column_id": ids["columns"]["进行中"]["id"],
        "swimlane_id": ids["swimlanes"]["设备导入"]["id"], "priority": 3,
        "due_date": due, "assignee_id": 3, "tags": ["设备"],
        "doc_links": [{"label": "飞书", "url": "https://example.local/doc"}],
    })
    assert r.status_code == 201, r.text
    task = r.json()["task"]
    assert task["key"] == f"FAB-{task['id']}"
    assert task["status"] == "open" and task["is_overdue"] is True
    assert task["tags"][0]["name"] == "设备"
    assert task["doc_links"][0]["label"] == "飞书"

    got = client.get(f"/api/tasks/{task['id']}").json()
    assert got["task"]["id"] == task["id"]
    for section in ("subtasks", "comments", "links", "attachments", "activities", "transitions"):
        assert section in got
    assert any(a["event"] == "task.create" for a in got["activities"])

    patched = client.patch(f"/api/tasks/{task['id']}", json={
        "title": "新任务 A2", "priority": 1, "estimate_hours": 8,
        "due_date": (TODAY + timedelta(days=5)).isoformat(), "assignee_id": 4,
    })
    assert patched.status_code == 200
    assert patched.json()["task"]["title"] == "新任务 A2"
    assert patched.json()["task"]["is_overdue"] is False
    bad = client.patch(f"/api/tasks/{task['id']}", json={"due_date": "not-a-date"})
    assert bad.status_code == 400


# 18
def test_task_key_lookup_and_validation(seeded):
    client = seeded().login_ok("lina", "pm123456")
    task = _first_task(client)
    by_key = client.get(f"/api/tasks/{task['key']}")
    assert by_key.status_code == 200
    assert by_key.json()["task"]["id"] == task["id"]
    assert client.post("/api/projects/FAB/tasks", json={"title": "  "}).status_code == 400
    assert client.post("/api/projects/FAB/tasks", json={"title": "x", "priority": 9}).status_code == 400
    assert client.get("/api/tasks/999999").status_code == 404


# 19
def test_move_to_done_column_closes_and_back(seeded):
    client = seeded().login_ok("lina", "pm123456")
    ids = project_ids(client, "FAB")
    task = _first_task(client, column="待办")
    done_col = ids["columns"]["已完成"]
    todo_col = ids["columns"]["待办"]
    r = client.post(f"/api/tasks/{task['id']}/move", json={"column_id": done_col["id"]})
    assert r.status_code == 200, r.text
    moved = r.json()["task"]
    assert moved["column_id"] == done_col["id"]
    assert moved["status"] == "closed" and moved["closed_at"]
    detail = client.get(f"/api/tasks/{task['id']}").json()
    trans = [t for t in detail["transitions"] if t["to_column_id"] == done_col["id"]]
    assert trans and trans[-1]["from_column_id"] == todo_col["id"]
    assert trans[-1]["seconds_in_from"] is not None

    back = client.post(f"/api/tasks/{task['id']}/move", json={"column_id": todo_col["id"]})
    reopened = back.json()["task"]
    assert reopened["status"] == "open" and reopened["closed_at"] is None


# 20
def test_cross_swimlane_move_and_before_after_ordering(seeded):
    client = seeded().login_ok("lina", "pm123456")
    ids = project_ids(client, "FAB")
    col = ids["columns"]["进行中"]["id"]
    lanes = [s["id"] for s in ids["swimlanes"].values()]
    created = []
    for i in range(4):
        r = client.post("/api/projects/FAB/tasks", json={
            "title": f"排序任务 {i}", "column_id": col, "swimlane_id": lanes[0],
        })
        created.append(r.json()["task"]["id"])

    def cell(lane_id):
        board = client.get("/api/projects/FAB/board").json()
        lane = next(l for l in board["swimlanes"] if l["id"] == lane_id)
        return [t["id"] for t in next(c for c in lane["columns"] if c["id"] == col)["tasks"]]

    task_lane = client.get(f"/api/tasks/{created[0]}").json()["task"]["swimlane_id"]
    assert task_lane == lanes[0]
    # reorder within the lane: move last before first
    before = cell(lanes[0])
    assert before[-4:] == created
    r = client.post(f"/api/tasks/{created[-1]}/move",
                    json={"column_id": col, "swimlane_id": lanes[0], "before_task_id": created[0]})
    order = [t["id"] for t in r.json()["tasks"]]
    expected = before[:-1]  # lane's existing tasks minus the moved one, inserted before created[0]
    idx = expected.index(created[0])
    expected.insert(idx, created[-1])
    assert order == expected
    assert cell(lanes[0]) == order  # persisted
    # after_task_id
    r = client.post(f"/api/tasks/{created[0]}/move",
                    json={"column_id": col, "swimlane_id": lanes[0], "after_task_id": created[1]})
    order = [t["id"] for t in r.json()["tasks"]]
    assert order.index(created[0]) == order.index(created[1]) + 1
    # cross-swimlane: the lane cell order is returned and persisted
    r = client.post(f"/api/tasks/{created[0]}/move", json={"column_id": col, "swimlane_id": lanes[1]})
    assert r.status_code == 200
    assert r.json()["task"]["swimlane_id"] == lanes[1]
    assert created[0] in cell(lanes[1])
    assert client.get(f"/api/tasks/{created[0]}").json()["task"]["swimlane_id"] == lanes[1]
    # an unknown before_task_id in another column is rejected
    other = _first_task(client, column="评审")
    bad = client.post(f"/api/tasks/{created[1]}/move",
                      json={"column_id": col, "swimlane_id": lanes[0], "before_task_id": other["id"]})
    assert bad.status_code == 400


# 21
def test_ordering_survives_reload(seeded):
    client = seeded().login_ok("lina", "pm123456")
    ids = project_ids(client, "FAB")
    col = ids["columns"]["待办"]["id"]
    a = client.post("/api/projects/FAB/tasks", json={"title": "R 应最后", "column_id": col}).json()["task"]
    b = client.post("/api/projects/FAB/tasks", json={"title": "R 中间", "column_id": col}).json()["task"]
    client.post(f"/api/tasks/{a['id']}/move", json={"column_id": col, "after_task_id": b["id"]})
    board = client.get("/api/projects/FAB/board").json()
    ids_order = [
        t["id"] for lane in board["swimlanes"] for c in lane["columns"] if c["id"] == col
        for t in c["tasks"]
    ]
    assert ids_order.index(b["id"]) + 1 == ids_order.index(a["id"])


# 22
def test_wip_limit_warns_but_allows(seeded):
    admin = seeded().login_ok("zhangwei", "pm123456")
    ids = project_ids(admin, "FAB")
    col = ids["columns"]["评审"]["id"]
    r = admin.patch(f"/api/projects/FAB/columns/{col}", json={"wip_limit": 1})
    assert r.status_code == 200 and r.json()["wip_limit"] == 1
    # 评审 already has one open task under seed data
    cand = _first_task(admin, column="待办")
    moved = admin.post(f"/api/tasks/{cand['id']}/move", json={"column_id": col})
    assert moved.status_code == 200
    body = moved.json()
    assert body["warning"] == "wip_limit"
    assert body["wip"]["count"] >= 1 and body["wip"]["limit"] == 1
    assert body["task"]["column_id"] == col  # still moved
    activities = admin.get(f"/api/tasks/{cand['id']}").json()["activities"]
    assert any(a["event"] == "wip_limit" for a in activities)


# 23
def test_dependency_cycle_and_self_loop_rejected(seeded):
    client = seeded().login_ok("lina", "pm123456")
    a = client.post("/api/projects/FAB/tasks", json={"title": "依赖 A"}).json()["task"]
    b = client.post("/api/projects/FAB/tasks", json={"title": "依赖 B"}).json()["task"]
    c = client.post("/api/projects/FAB/tasks", json={"title": "依赖 C"}).json()["task"]
    r1 = client.post(f"/api/tasks/{a['id']}/links", json={"type": "blocks", "other_task_id": b["id"]})
    r2 = client.post(f"/api/tasks/{b['id']}/links", json={"type": "blocks", "other_task_id": c["id"]})
    assert r1.status_code == 201 and r2.status_code == 201, (r1.text, r2.text)
    # C -> A would close A -> B -> C -> A
    cyc = client.post(f"/api/tasks/{c['id']}/links", json={"type": "blocks", "other_task_id": a["id"]})
    assert cyc.status_code == 409, cyc.text
    assert cyc.json()["error"]["code"] == "dependency_cycle"
    # a direct A -> C edge is allowed (it does not close a cycle); a duplicate is a 409
    direct = client.post(f"/api/tasks/{a['id']}/links", json={"type": "blocks", "other_task_id": c["id"]})
    assert direct.status_code == 201
    dup = client.post(f"/api/tasks/{a['id']}/links", json={"type": "blocks", "other_task_id": c["id"]})
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "duplicate_link"
    # B -> A would close A -> B
    back = client.post(f"/api/tasks/{b['id']}/links", json={"type": "blocks", "other_task_id": a["id"]})
    assert back.status_code == 409 and back.json()["error"]["code"] == "dependency_cycle"
    self_loop = client.post(f"/api/tasks/{a['id']}/links", json={"type": "blocks", "other_task_id": a["id"]})
    assert self_loop.status_code == 409
    # B is blocked by A -> red-dot flag on B's card
    b_task = client.get(f"/api/tasks/{b['id']}").json()["task"]
    assert b_task["is_blocked"] is True and b_task["blocked_count"] == 1
    detail = client.get(f"/api/tasks/{b['id']}").json()
    assert any(link["other_key"] == a["key"] for link in detail["links"])
    link_id = detail["links"][0]["id"]
    assert client.delete(f"/api/task-links/{link_id}").status_code == 200
    assert client.get(f"/api/tasks/{b['id']}").json()["task"]["is_blocked"] is False


# 24
def test_milestone_overdue_becomes_missed(seeded):
    client = seeded().login_ok("admin", "admin123")
    body = client.post("/api/projects/FAB/milestones", json={
        "name": "已过期节点", "due_date": (TODAY - timedelta(days=3)).isoformat(),
        "is_hard": 1, "gate": "G5",
    })
    assert body.status_code == 201
    ms = body.json()
    assert ms["status"] == "planned"
    listed = client.get("/api/projects/FAB").json()["milestones"]
    mine = next(m for m in listed if m["id"] == ms["id"])
    assert mine["status"] == "missed"
    assert mine["days_left"] < 0
    # hit milestones are never downgraded; re-opening a date to the future resets nothing automatically
    future = client.post("/api/projects/FAB/milestones", json={
        "name": "将来节点", "due_date": (TODAY + timedelta(days=10)).isoformat(),
    }).json()
    assert future["status"] == "planned"
    client.patch(f"/api/projects/FAB/milestones/{future['id']}", json={"status": "hit"})
    client.patch(f"/api/projects/FAB/milestones/{future['id']}",
                 json={"due_date": (TODAY - timedelta(days=1)).isoformat()})
    listed = client.get("/api/projects/FAB").json()["milestones"]
    assert next(m for m in listed if m["id"] == future["id"])["status"] == "hit"


# 25
def test_task_can_attach_milestone_and_board_shows_chip(seeded):
    client = seeded().login_ok("lina", "pm123456")
    ms = next(m for m in client.get("/api/projects/FAB").json()["milestones"] if m["is_hard"] == 1)
    task = client.post("/api/projects/FAB/tasks", json={
        "title": "挂里程碑", "milestone_id": ms["id"],
    }).json()["task"]
    board = client.get("/api/projects/FAB/board").json()
    cards = [t for l in board["swimlanes"] for c in l["columns"] for t in c["tasks"] if t["id"] == task["id"]]
    assert cards and cards[0]["milestone_name"] == ms["name"]
    assert cards[0]["is_hard_milestone"] == 1


# 26
def test_delete_column_requires_target(seeded):
    admin = seeded().login_ok("zhangwei", "pm123456")
    ids = project_ids(admin, "FAB")
    col = ids["columns"]["待办"]
    before = len(admin.get("/api/projects/FAB/tasks", **admin.params(filters="status:all")).json()["tasks"])
    r = admin.delete(f"/api/projects/FAB/columns/{col['id']}")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "column_not_empty"
    target = ids["columns"]["评审"]["id"]
    r = admin.delete(f"/api/projects/FAB/columns/{col['id']}", json={"target_column_id": target})
    assert r.status_code == 200
    assert r.json()["moved"] > 0
    after = admin.get("/api/projects/FAB/tasks", **admin.params(filters="status:all")).json()["tasks"]
    assert len(after) == before  # no task lost
    assert all(t["column_id"] != col["id"] for t in after)


# 27
def test_task_delete_keeps_activity(seeded):
    admin = seeded().login_ok("admin", "admin123")
    task = admin.post("/api/projects/FAB/tasks", json={"title": "将删除"}).json()["task"]
    assert admin.delete(f"/api/tasks/{task['id']}").status_code == 200
    assert admin.get(f"/api/tasks/{task['id']}").status_code == 404
    acts = admin.get("/api/dashboard").json()["activities"]
    assert any(a["event"] == "task.delete" and a["task_id"] == task["id"] for a in acts)


# 28
def test_settings_entities_crud(seeded):
    admin = seeded().login_ok("zhangwei", "pm123456")
    col = admin.post("/api/projects/FAB/columns", json={"title": "阻塞", "wip_limit": 2})
    assert col.status_code == 201 and col.json()["wip_limit"] == 2
    col_id = col.json()["id"]
    assert admin.patch(f"/api/projects/FAB/columns/{col_id}", json={"title": "阻塞中", "is_done_column": 0}).json()["title"] == "阻塞中"
    assert admin.delete(f"/api/projects/FAB/columns/{col_id}").status_code == 200  # empty -> ok

    lane = admin.post("/api/projects/FAB/swimlanes", json={"name": "临时泳道"})
    assert lane.status_code == 201
    lane_id = lane.json()["id"]
    t = admin.post("/api/projects/FAB/tasks", json={"title": "泳道任务", "swimlane_id": lane_id}).json()["task"]
    assert admin.patch(f"/api/projects/FAB/swimlanes/{lane_id}", json={"name": "临时泳道2"}).status_code == 200
    assert admin.delete(f"/api/projects/FAB/swimlanes/{lane_id}").status_code == 200
    assert admin.get(f"/api/tasks/{t['id']}").json()["task"]["swimlane_id"] == 0

    tag = admin.post("/api/projects/FAB/tags", json={"name": "新标签", "color": "#123456"})
    assert tag.status_code == 201
    assert admin.patch(f"/api/projects/FAB/tags/{tag.json()['id']}", json={"name": "改名标签"}).status_code == 200
    assert admin.delete(f"/api/projects/FAB/tags/{tag.json()['id']}").status_code == 200

    ms = admin.post("/api/projects/FAB/milestones", json={"name": "临时里程碑"})
    assert ms.status_code == 201
    assert admin.delete(f"/api/projects/FAB/milestones/{ms.json()['id']}").status_code == 200

    viewer = seeded().login_ok("chenjing", "pm123456")
    assert viewer.post("/api/projects/FAB/columns", json={"title": "x"}).status_code == 403


# 29
def test_members_management(seeded):
    admin = seeded().login_ok("admin", "admin123")
    r = admin.post("/api/projects/FAB/members", json={"username": "wangqiang", "role": "viewer"})
    assert r.status_code == 201 and r.json()["role"] == "viewer"
    members = admin.get("/api/projects/FAB").json()["members"]
    wang = next(m for m in members if m["username"] == "wangqiang")
    assert wang["role"] == "viewer"
    # the demoted member can no longer write
    wang_client = seeded().login_ok("wangqiang", "pm123456")
    assert wang_client.post("/api/projects/FAB/tasks", json={"title": "不可写"}).status_code == 403
    assert admin.delete(f"/api/projects/FAB/members/{wang['user_id']}").status_code == 200
    # owner cannot be removed
    owner_id = admin.get("/api/projects/FAB").json()["project"]["owner_id"]
    assert admin.delete(f"/api/projects/FAB/members/{owner_id}").status_code == 400
