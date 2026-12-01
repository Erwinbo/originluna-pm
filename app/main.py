"""FastAPI assembly: lifespan init, routers, static mount, unified errors."""
from __future__ import annotations

import sqlite3
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import api_auth, api_misc, api_projects, api_tasks
from . import db as dbm
from .errors import ApiError
from .middleware import BufferJsonBody

STATIC_DIR = dbm.BASE_DIR / "app" / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    dbm.init_db()
    yield
    dbm.release()


def create_app() -> FastAPI:
    app = FastAPI(title="Originluna PM", version=dbm.APP_VERSION, lifespan=lifespan,
                  docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.include_router(api_auth.router)
    app.include_router(api_projects.router)
    app.include_router(api_tasks.router)
    app.include_router(api_misc.router)
    app.add_middleware(BufferJsonBody)

    @app.exception_handler(ApiError)
    async def api_error_handler(_request: Request, exc: ApiError):
        return JSONResponse(status_code=exc.status, content=exc.body())

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(_request: Request, exc: StarletteHTTPException):
        return _error(exc.status_code, _HTTP_CODES.get(exc.status_code, "error"), str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_request: Request, exc: RequestValidationError):
        first = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(x) for x in first.get("loc", []))
        return _error(422, "validation_error", f"参数校验失败: {loc} {first.get('msg', '')}".strip())

    @app.exception_handler(sqlite3.Error)
    async def db_error_handler(_request: Request, exc: sqlite3.Error):
        dbm.release()
        return _error(500, "database_error", f"数据库错误: {exc}")

    @app.get("/", include_in_schema=False)
    def index():
        page = STATIC_DIR / "index.html"
        if page.exists():
            return FileResponse(page, media_type="text/html")
        return JSONResponse({"app": "Originluna PM", "version": dbm.APP_VERSION,
                             "message": "静态前端（阶段 B）尚未安装，API 可用"})

    @app.get("/api", include_in_schema=False)
    def api_root() -> dict:
        return {"name": "Originluna PM API", "version": dbm.APP_VERSION}

    if STATIC_DIR.exists():
        from fastapi.staticfiles import StaticFiles

        # ES modules / CSS / icons live under /app/* (outside /static so browsers
        # inline "text/plain" HTML can never intercept module loads).
        for sub in ("icons", "app"):
            (STATIC_DIR / sub).mkdir(parents=True, exist_ok=True)
            app.mount(f"/{sub}", StaticFiles(directory=str(STATIC_DIR / sub)), name=sub)

    @app.get("/{spa_path:path}", include_in_schema=False)
    def spa_fallback(spa_path: str):
        """Serve index.html for client-side routes (/p/FAB, /report, ...).

        Registered last: real API routes and the /static, /app mounts win first.
        Anything under /api is never a page -> JSON 404; a real file under the
        static dir is served as-is; everything else is the SPA shell.
        """
        if spa_path == "api" or spa_path.startswith("api/"):
            return _error(404, "not_found", "接口不存在")
        if is_static_asset(spa_path):
            target = (STATIC_DIR / spa_path).resolve()
            if STATIC_DIR.resolve() in target.parents and target.is_file():
                return FileResponse(target)
            return _error(404, "not_found", f"静态资源不存在: /{spa_path}")
        page = STATIC_DIR / "index.html"
        if page.exists():
            return FileResponse(page, media_type="text/html",
                                headers={"Cache-Control": "no-cache"})
        return _error(404, "not_found", "前端尚未安装")
    return app


# Extensions that are always treated as static assets, never as SPA routes.
STATIC_EXTS = {
    ".js", ".mjs", ".css", ".json", ".map", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".ico", ".woff", ".woff2", ".ttf", ".otf", ".txt", ".html", ".webmanifest",
}


def is_static_asset(path: str) -> bool:
    """True when ``path`` looks like a file request (has a known asset extension)."""
    suffix = ("." + path.rsplit(".", 1)[1].lower()) if "." in path.rsplit("/", 1)[-1] else ""
    return suffix in STATIC_EXTS


_HTTP_CODES = {
    400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
    405: "method_not_allowed", 409: "conflict", 413: "payload_too_large",
    422: "validation_error", 500: "internal_error",
}


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


app = create_app()
