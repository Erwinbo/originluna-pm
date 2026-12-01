"""Projects: CRUD, detail, members, columns, swimlanes, milestones, tags,
board / timeline / calendar / report / export views."""
from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Request

from . import board_config as bc
from . import db as dbm
from . import models as m
from . import report as rp
from . import views
from .auth import access_for, require_project, require_user
from .errors import ApiError, forbidden
from .root_export import export_project
from .tags import delete_tag, get_or_create_tag, list_tags, update_tag
from .util import body

router = APIRouter()


@router.get("/api/projects")
def list_projects(include_archived: bool = False, principal: dict = Depends(require_user),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> list:
    return m.list_projects(c, principal["user"], include_archived)


@router.post("/api/projects", status_code=201)
def create_project(request: Request, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    user = principal["user"]
    if user["role"] not in ("admin", "manager"):
        raise forbidden("只有管理员或项目经理可以创建项目")
    data = body(request)
    with dbm.tx() as tx:
        project = m.create_project(tx, user["id"], data)
        return m.project_payload(tx, project, user["id"])


@router.get("/api/projects/{key}")
def project_detail(key: str, principal: dict = Depends(require_user),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    project = c.execute("SELECT * FROM projects WHERE key = ?", (key,)).fetchone()
    if not project:
        raise ApiError(404, "project_not_found", f"项目 {key} 不存在")
    user = principal["user"]
    access = access_for(c, user, project)
    if access["role"] is None:
        raise forbidden("你不是该项目成员")
    return {
        "project": m.project_payload(c, project, user["id"]),
        "columns": bc.list_columns(c, project["id"]),
        "swimlanes": bc.list_swimlanes(c, project["id"]),
        "milestones": m.list_milestones(c, project["id"]),
        "members": m.project_members(c, project["id"]),
        "tags": list_tags(c, project["id"]),
        "access": access,
    }


@router.patch("/api/projects/{key}")
def patch_project(request: Request, ctx: dict = Depends(require_project("manage")),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    project = ctx["project"]
    if ctx["role"] != "admin":
        allowed = {"name", "description", "owner_id", "status", "start_date", "end_date", "color"}
        if "key" in data or "is_archived" in data:
            raise forbidden("只有管理员可以修改项目 Key 或归档")
        data = {k: v for k, v in data.items() if k in allowed}
    with dbm.tx() as tx:
        project = m.update_project(tx, project["id"], ctx["user"]["id"], data)
        return m.project_payload(tx, project, ctx["user"]["id"])


# ---------------------------------------------------------------------------
# Views
# ---------------------------------------------------------------------------
@router.get("/api/projects/{key}/board")
def get_board(filters: str | None = None, status: str | None = None,
              ctx: dict = Depends(require_project("read")),
              c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    return views.project_board(c, ctx["project"], filters, ctx["user"]["id"], status)


@router.get("/api/projects/{key}/timeline")
def get_timeline(ctx: dict = Depends(require_project("read")),
                 c: sqlite3.Connection = Depends(dbm.get_db)) -> list:
    return views.project_timeline(c, ctx["project"], ctx["user"]["id"])


@router.get("/api/projects/{key}/calendar")
def get_calendar(context: Request, date_from: str | None = None, date_to: str | None = None,
                 ctx: dict = Depends(require_project("read")),
                 c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    # accept both ``date_from/date_to`` and the spec's ``from/to``
    start = date_from or context.query_params.get("from")
    end = date_to or context.query_params.get("to")
    rows = views.project_calendar(c, ctx["project"], start, end, ctx["user"]["id"])
    return {"from": start, "to": end, "tasks": rows}


@router.get("/api/projects/{key}/report/weekly")
def weekly_report(week: str | None = None, ctx: dict = Depends(require_project("read")),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return rp.build_weekly_report(tx, ctx["project"]["key"], week)


@router.get("/api/projects/{key}/export.json")
def export_json(ctx: dict = Depends(require_project("read")),
                c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return export_project(tx, ctx["project"])


# ---------------------------------------------------------------------------
# Members
# ---------------------------------------------------------------------------
@router.post("/api/projects/{key}/members", status_code=201)
def add_member(request: Request, ctx: dict = Depends(require_project("manage")),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return m.add_project_member(tx, ctx["project"]["id"], ctx["user"]["id"], body(request))


@router.delete("/api/projects/{key}/members/{user_id}")
def remove_member(user_id: int, ctx: dict = Depends(require_project("manage")),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        m.remove_project_member(tx, ctx["project"]["id"], ctx["user"]["id"], user_id)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Columns
# ---------------------------------------------------------------------------
@router.post("/api/projects/{key}/columns", status_code=201)
def create_column(request: Request, ctx: dict = Depends(require_project("manage")),
                  c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return bc.create_column(tx, ctx["project"]["id"], body(request), ctx["user"]["id"])


@router.patch("/api/projects/{key}/columns/{column_id}")
def patch_column(column_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
                 c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return bc.update_column(tx, ctx["project"]["id"], column_id, body(request), ctx["user"]["id"])


# ---------------------------------------------------------------------------
# Swimlanes
# ---------------------------------------------------------------------------
@router.post("/api/projects/{key}/swimlanes", status_code=201)
def create_swimlane(request: Request, ctx: dict = Depends(require_project("manage")),
                    c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return bc.create_swimlane(tx, ctx["project"]["id"], body(request), ctx["user"]["id"])


@router.patch("/api/projects/{key}/swimlanes/{swimlane_id}")
def patch_swimlane(swimlane_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
                   c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return bc.update_swimlane(tx, ctx["project"]["id"], swimlane_id, body(request), ctx["user"]["id"])


@router.delete("/api/projects/{key}/swimlanes/{swimlane_id}")
def delete_swimlane(swimlane_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
                    c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    target = data.get("target_swimlane_id", request.query_params.get("target_swimlane_id", 0))
    with dbm.tx() as tx:
        return bc.delete_swimlane(tx, ctx["project"]["id"], swimlane_id, ctx["user"]["id"], target)


# ---------------------------------------------------------------------------
# Milestones
# ---------------------------------------------------------------------------
@router.post("/api/projects/{key}/milestones", status_code=201)
def create_milestone(request: Request, ctx: dict = Depends(require_project("manage")),
                     c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return m.create_milestone(tx, ctx["project"]["id"], body(request), ctx["user"]["id"])


@router.patch("/api/projects/{key}/milestones/{milestone_id}")
def patch_milestone(milestone_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
                    c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return m.update_milestone(tx, ctx["project"]["id"], milestone_id, body(request), ctx["user"]["id"])


@router.delete("/api/projects/{key}/milestones/{milestone_id}")
def delete_milestone(milestone_id: int, ctx: dict = Depends(require_project("manage")),
                     c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        m.delete_milestone(tx, ctx["project"]["id"], milestone_id, ctx["user"]["id"])
    return {"ok": True}


# ---------------------------------------------------------------------------
# Tags
# ---------------------------------------------------------------------------
@router.post("/api/projects/{key}/tags", status_code=201)
def create_tag(request: Request, ctx: dict = Depends(require_project("manage")),
               c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    data = body(request)
    with dbm.tx() as tx:
        row = get_or_create_tag(tx, ctx["project"]["id"], data.get("name") or "", data.get("color"))
        return dict(row)


@router.patch("/api/projects/{key}/tags/{tag_id}")
def patch_tag(tag_id: int, request: Request, ctx: dict = Depends(require_project("manage")),
              c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        return update_tag(tx, ctx["project"]["id"], tag_id, body(request), ctx["user"]["id"])


@router.delete("/api/projects/{key}/tags/{tag_id}")
def delete_tag_route(tag_id: int, ctx: dict = Depends(require_project("manage")),
                     c: sqlite3.Connection = Depends(dbm.get_db)) -> dict:
    with dbm.tx() as tx:
        delete_tag(tx, ctx["project"]["id"], tag_id, ctx["user"]["id"])
    return {"ok": True}
