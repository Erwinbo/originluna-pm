"""Tasks: list/create/read/update/move/close/open, subtasks, comments,
attachments, dependencies, markdown import."""
from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, File, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from . import attachments as at
from . import board_config as bc
from . import db as dbm
from . import markdown_import as mdi
from . import models as m
from . import models_tasks as mt
from .auth import access_for, require_project, require_user, task_access
from .board_config import list_columns
from .errors import ApiError, bad_request, forbidden
from .util import body

router = APIRouter()


def _task_ctx(user: sqlite3.Row | dict, task_id, need: str = "edit",
              c: sqlite3.Connection | None = None) -> dict:
    c = c if c is not None else dbm.conn()
    return task_access(c, user, mt.resolve_task_ref(c, str(task_id)), need)


# ---------------------------------------------------------------------------
# Project-scoped task list / create / import
# ---------------------------------------------------------------------------
@router.get("/api/projects/{key}/tasks")
def list_tasks(filters: str | None = None, sort: str = "position", page: int = 1,
               page_size: int = 100, view: str = "list",
               ctx: dict = Depends(require_project("read")),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    result = mt.task_query(c, ctx["project"]["id"], ctx["project"]["key"], filters,
                           ctx["user"]["id"], sort=sort, page=page, page_size=page_size)
    result["view"] = view
    return result


@router.post("/api/projects/{key}/tasks", status_code=201)
def create_task(request: Request, ctx: dict = Depends(require_project("edit")),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return mt.create_task(tx, ctx["project"], ctx["user"]["id"], body(request))


@router.post("/api/import/markdown")
def import_markdown(request: Request, principal: dict = Depends(require_user),
                    c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    key = (data.get("project_key") or "").strip()
    text = data.get("text") or ""
    if not key:
        raise bad_request("需要 project_key")
    project = m.get_project(c, key)
    access = access_for(c, principal["user"], project)
    if access["role"] is None:
        raise forbidden("你不是该项目成员")
    if not access["can_edit"]:
        raise forbidden("只读成员不能导入任务")
    doc = mdi.parse_markdown(text, year=data.get("year"))
    if not doc.items:
        raise bad_request("没有解析到任何任务行（格式：- [ ] 标题 @人 #标签 !2026-12-01）")
    columns = list_columns(c, project["id"])
    if not columns:
        raise bad_request("项目还没有列")
    lane_ids: dict[str, int] = {}
    created, warnings = [], list(doc.warnings)
    with dbm.tx() as tx:
        known = {u["username"].lower(): u["id"] for u in tx.execute(
            "SELECT id, username FROM users WHERE is_active = 1").fetchall()}
        for item in doc.items:
            assignee_id, w = mdi.resolve_users(item.usernames, known)
            warnings.extend(w)
            lane_id = 0
            if item.lane:
                if item.lane not in lane_ids:
                    existing = tx.execute(
                        "SELECT id FROM swimlanes WHERE project_id = ? AND lower(name) = lower(?)",
                        (project["id"], item.lane),
                    ).fetchone()
                    if existing:
                        lane_ids[item.lane] = existing["id"]
                    else:
                        lane = bc.create_swimlane(tx, project["id"], {"name": item.lane},
                                                 principal["user"]["id"])
                        lane_ids[item.lane] = lane["id"]
                lane_id = lane_ids[item.lane]
            tags = [t for t in item.tags if t.strip()]
            payload = {
                "title": item.title,
                "column_id": columns[0]["id"],
                "swimlane_id": lane_id,
                "assignee_id": assignee_id,
                "due_date": item.due_date,
                "priority": item.priority if item.priority is not None else 1,
                "tags": tags,
            }
            result = mt.create_task(tx, project, principal["user"]["id"], payload)
            task = result["task"]
            if item.done:
                mt.update_task(tx, mt.get_task(tx, task["id"]), principal["user"]["id"],
                               {"status": "closed"})
            for sub in item.subtasks:
                at.add_subtask(tx, mt.get_task(tx, task["id"]), principal["user"]["id"],
                               {"title": sub})
            m.log_activity(tx, project["id"], principal["user"]["id"], "task.import",
                           task["key"], task["id"])
            created.append({"id": task["id"], "key": task["key"], "title": task["title"]})
        result_payload = {"created": created, "count": len(created), "warnings": warnings,
                          "parsed": len(doc.items), "project_key": project["key"]}
    return result_payload


# ---------------------------------------------------------------------------
# Columns (deleting a column moves its tasks to a target column, spec 3.1)
# ---------------------------------------------------------------------------
@router.delete("/api/projects/{key}/columns/{column_id}")
def delete_column(column_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    target = data.get("target_column_id") or request.query_params.get("target_column_id")
    project_id = ctx["project"]["id"]
    col = bc._get_column(c, project_id, column_id)
    count = c.execute(
        "SELECT COUNT(*) AS n FROM tasks WHERE column_id = ?", (col["id"],)
    ).fetchone()["n"]
    if count and not target:
        raise ApiError(
            409, "column_not_empty",
            f"列「{col['title']}」还有 {count} 个任务，请先指定目标列（target_column_id）",
            {"task_count": count},
        )
    moved = 0
    with dbm.tx() as tx:
        if count:
            target_col = bc._get_column(c, project_id, target)
            if target_col["id"] == col["id"]:
                raise bad_request("目标列不能是被删除的列")
            rows = c.execute("SELECT id FROM tasks WHERE column_id = ? ORDER BY position", (col["id"],)).fetchall()
            for row in rows:
                task = task_access(c, ctx["user"], row["id"], "edit")["task"]
                mt.move_task(tx, project_id, task, {"column_id": target_col["id"]}, ctx["user"]["id"])
                moved += 1
        tx.execute("DELETE FROM columns WHERE id = ?", (col["id"],))
        m.log_activity(tx, project_id, ctx["user"]["id"], "column.delete",
                       f"删除列 {col['title']}，迁移 {moved} 个任务")
    return {"deleted": col["id"], "moved": moved}


# ---------------------------------------------------------------------------
# Single tasks
# ---------------------------------------------------------------------------
@router.get("/api/tasks/{task_id}")
def get_task(task_id: str, principal: dict = Depends(require_user),
             c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "read")
    return mt.task_detail(c, ctx["task"]["id"])


@router.patch("/api/tasks/{task_id}")
def patch_task(task_id: str, request: Request, principal: dict = Depends(require_user),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    with dbm.tx() as tx:
        return mt.update_task(tx, ctx["task"], principal["user"]["id"], body(request))


@router.delete("/api/tasks/{task_id}")
def delete_task(task_id: str, principal: dict = Depends(require_user),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "manage")
    with dbm.tx() as tx:
        mt.delete_task(tx, ctx["task"], principal["user"]["id"])
    return {"ok": True}


@router.post("/api/tasks/{task_id}/move")
def move_task(task_id: str, request: Request, principal: dict = Depends(require_user),
              c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    data = body(request)
    with dbm.tx() as tx:
        return mt.move_task(tx, ctx["project"]["id"], ctx["task"], data, principal["user"]["id"])


@router.post("/api/tasks/{task_id}/close")
def close_task(task_id: str, principal: dict = Depends(require_user),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    with dbm.tx() as tx:
        return mt.task_detail(tx, mt.update_task(tx, ctx["task"], principal["user"]["id"],
                                                 {"status": "closed"})["task"]["id"])


@router.post("/api/tasks/{task_id}/open")
def open_task(task_id: str, principal: dict = Depends(require_user),
              c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    with dbm.tx() as tx:
        return mt.task_detail(tx, mt.update_task(tx, ctx["task"], principal["user"]["id"],
                                                 {"status": "open"})["task"]["id"])


# ---------------------------------------------------------------------------
# Subtasks
# ---------------------------------------------------------------------------
@router.post("/api/tasks/{task_id}/subtasks", status_code=201)
def create_subtask(task_id: str, request: Request, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    with dbm.tx() as tx:
        return at.add_subtask(tx, ctx["task"], principal["user"]["id"], body(request))


@router.patch("/api/subtasks/{subtask_id}")
def patch_subtask(subtask_id: int, request: Request, principal: dict = Depends(require_user),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], at.get_subtask(c, subtask_id)["task_id"], "edit")
    with dbm.tx() as tx:
        return at.update_subtask(tx, subtask_id, principal["user"]["id"], body(request))


@router.delete("/api/subtasks/{subtask_id}")
def delete_subtask(subtask_id: int, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], at.get_subtask(c, subtask_id)["task_id"], "edit")
    with dbm.tx() as tx:
        at.delete_subtask(tx, subtask_id, principal["user"]["id"])
    return {"ok": True}


# ---------------------------------------------------------------------------
# Comments
# ---------------------------------------------------------------------------
@router.post("/api/tasks/{task_id}/comments", status_code=201)
def create_comment(task_id: str, request: Request, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    with dbm.tx() as tx:
        return at.add_comment(tx, ctx["task"], principal["user"]["id"], body(request))


@router.delete("/api/comments/{comment_id}")
def delete_comment(comment_id: int, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    comment = at.get_comment(c, comment_id)
    ctx = _task_ctx(principal["user"], comment["task_id"], "edit")
    user = principal["user"]
    if comment["user_id"] != user["id"] and ctx["role"] not in ("admin", "manager"):
        raise forbidden("只能删除自己的评论")
    with dbm.tx() as tx:
        at.delete_comment(tx, comment, user["id"])
    return {"ok": True}


# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------
@router.post("/api/tasks/{task_id}/links", status_code=201)
def create_link(task_id: str, request: Request, principal: dict = Depends(require_user),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    ctx = _task_ctx(principal["user"], task_id, "edit")
    data = body(request)
    other_ref = data.get("other_task_id") or data.get("other_task")
    if other_ref is None:
        raise bad_request("需要 other_task_id")
    other_id = mt.resolve_task_ref(c, str(other_ref))
    data["other_task_id"] = other_id
    with dbm.tx() as tx:
        return at.create_link(tx, ctx["task"], principal["user"]["id"], data)


@router.delete("/api/task-links/{link_id}")
def delete_link(link_id: int, principal: dict = Depends(require_user),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    row = c.execute(
        "SELECT l.* FROM task_links l JOIN tasks t ON t.id = l.task_id WHERE l.id = ?", (link_id,)
    ).fetchone()
    if not row:
        raise ApiError(404, "not_found", "依赖不存在")
    ctx = _task_ctx(principal["user"], row["task_id"], "edit")
    with dbm.tx() as tx:
        at.delete_link(tx, ctx["project"]["id"], link_id, principal["user"]["id"])
    return {"ok": True}


# ---------------------------------------------------------------------------
# Attachments
# ---------------------------------------------------------------------------
@router.post("/api/tasks/{task_id}/attachments", status_code=201)
async def upload_attachment(task_id: str, request: Request, file: UploadFile | None = File(None),
                            principal: dict = Depends(require_user),
                            c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    if file is None:
        raise bad_request("需要 multipart 文件字段 file")
    content = await file.read()
    if not content:
        raise bad_request("文件为空")
    filename, ctype = file.filename or "file", file.content_type

    def _store() -> dict:
        ctx = _task_ctx(principal["user"], task_id, "edit", dbm.conn())
        stored, path = at.store_upload(content, filename)
        try:
            with dbm.tx() as tx:
                return at.record_attachment(tx, ctx["task"], principal["user"]["id"],
                                            filename, stored, len(content), ctype)
        except BaseException:
            path.unlink(missing_ok=True)
            raise

    # Sync code must run in the same worker thread that owns the request connection.
    return await run_in_threadpool(_store)


@router.get("/api/attachments/{attachment_id}")
def download_attachment(attachment_id: int, principal: dict = Depends(require_user),
                        c: sqlite3.Connection = Depends(dbm.get_db)) -> FileResponse:
    row = at.get_attachment(c, attachment_id)
    ctx = _task_ctx(principal["user"], row["task_id"], "read")
    path = at.resolve_attachment_path(row)
    return FileResponse(
        path,
        media_type=row["content_type"] or "application/octet-stream",
        filename=row["filename"],
    )
