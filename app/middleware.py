"""Pure ASGI middleware that buffers JSON request bodies.

Sync route handlers cannot ``await request.body()``, so for JSON verbs the raw
bytes are read once here, stashed on ``scope["pm_body"]`` and replayed to the
downstream app. JSON endpoints take no body parameters (they read
``util.body(request)``), so replaying is enough; multipart bodies pass through
untouched.
"""
from __future__ import annotations

JSON_METHODS = {"POST", "PATCH", "PUT", "DELETE"}


class BufferJsonBody:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope["method"] not in JSON_METHODS:
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        ctype = headers.get("content-type", "").split(";")[0].strip().lower()
        if ctype != "application/json":
            await self.app(scope, receive, send)
            return
        chunks: list[bytes] = []
        more = True
        while more:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunks.append(message.get("body", b""))
            more = message.get("more_body", False)
        raw = b"".join(chunks)
        scope["pm_body"] = raw

        async def replay():
            return {"type": "http.request", "body": raw, "more_body": False}

        await self.app(scope, replay, send)
