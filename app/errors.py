"""Unified API error object: ``{"error": {"code", "message"}}``."""
from __future__ import annotations

from typing import Any


class ApiError(Exception):
    """Business/validation error raised by routes and models."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra

    def body(self) -> dict:
        payload: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.extra:
            payload.update(self.extra)
        return {"error": payload}


def bad_request(message: str, code: str = "bad_request") -> ApiError:
    return ApiError(400, code, message)


def not_found(message: str = "资源不存在", code: str = "not_found") -> ApiError:
    return ApiError(404, code, message)


def forbidden(message: str = "权限不足", code: str = "forbidden") -> ApiError:
    return ApiError(403, code, message)


def unauthorized(message: str = "未登录", code: str = "unauthorized") -> ApiError:
    return ApiError(401, code, message)


def conflict(message: str, code: str = "conflict") -> ApiError:
    return ApiError(409, code, message)
