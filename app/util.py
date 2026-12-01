"""Request body helper shared by the route modules."""
from __future__ import annotations

import json

from fastapi import Request

from .errors import bad_request


def body(request: Request) -> dict:
    """Already-buffered JSON body as a dict (empty body -> ``{}``)."""
    raw = request.scope.get("pm_body") or b""
    if not raw.strip():
        return {}
    try:
        data = json.loads(raw)
    except ValueError:
        raise bad_request("请求体必须是合法 JSON")
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise bad_request("请求体必须是 JSON 对象")
    return data
