"""Shared fixtures: every test runs against an isolated temporary database."""
from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

# The database path must be a temp dir *before* app.db is imported anywhere.
_TMP_ROOT = Path(tempfile.mkdtemp(prefix="pmboard-test-"))


def _isolate():
    """Point PM_* at a *fresh* database file.

    A new file name (instead of deleting data/pm.db) guarantees that no cached
    sqlite connection or pooled worker thread from an earlier test can keep
    using an old, now-deleted inode.
    """
    name = uuid.uuid4().hex[:12]
    os.environ["PM_DB_PATH"] = str(_TMP_ROOT / f"pm-{name}.db")
    os.environ["PM_UPLOADS_DIR"] = str(_TMP_ROOT / f"up-{name}")
    return _TMP_ROOT


_isolate()

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.db as dbm  # noqa: E402
from app import seed as seed_mod  # noqa: E402
from app.main import create_app  # noqa: E402


class Client:
    """TestClient wrapper that remembers the CSRF token and current user."""

    def __init__(self, app, isolated_cookies=False):
        # a per-client httpx jar lets several users be logged in at once
        self.raw = TestClient(app, cookies=None if isolated_cookies else {})
        self.csrf: str | None = None
        self.user: dict | None = None

    def _headers(self, headers):
        merged = {"X-CSRF-Token": self.csrf} if self.csrf else {}
        if headers:
            merged.update(headers)
        return merged

    def get(self, url, **kw):
        return self.raw.get(url, **kw)

    def params(self, **query):
        return {"params": query}

    def post(self, url, json=None, headers=None, **kw):
        return self.raw.post(url, json=json, headers=self._headers(headers), **kw)

    def patch(self, url, json=None, headers=None, **kw):
        return self.raw.patch(url, json=json, headers=self._headers(headers), **kw)

    def delete(self, url, json=None, headers=None, **kw):
        headers = self._headers(headers)
        if json is not None:
            return self.raw.request("DELETE", url, json=json, headers=headers, **kw)
        return self.raw.delete(url, headers=headers, **kw)

    def login(self, username, password):
        await_csrf = self.csrf
        resp = self.raw.post("/api/login", json={"username": username, "password": password})
        if resp.status_code == 200:
            self.csrf = resp.json()["csrf_token"]
            self.user = resp.json()["user"]
        else:
            self.csrf = await_csrf
        return resp

    def login_ok(self, username, password):
        resp = self.login(username, password)
        assert resp.status_code == 200, resp.text
        return self


def _new_db():
    _isolate()
    dbm.release()  # drop any cached connection from an earlier test
    dbm.init_db()


@pytest.fixture()
def seeded():
    """Fresh database + seeded demo data; returns a function giving clients."""
    _new_db()
    seed_mod.run(verbose=False)
    app = create_app()
    clients = []

    def make_client(cookie_jar=False):
        c = Client(app, isolated_cookies=cookie_jar)
        clients.append(c)
        return c

    yield make_client
    for c in clients:
        c.raw.close()
    dbm.release()


@pytest.fixture()
def app_client():
    """Fresh empty database + app client bound to it (for setup/login tests)."""
    _new_db()
    app = create_app()
    client = Client(app)
    yield client
    client.raw.close()
    dbm.release()


@pytest.fixture()
def admin(seeded):
    return seeded().login_ok("admin", "admin123")


@pytest.fixture()
def conn(seeded):
    """Direct sqlite connection to the current temp database."""
    dbm.release()
    c = dbm.connect()
    yield c
    c.close()


def project_ids(client: Client, key: str) -> dict:
    """Column/swimlane/milestone id lookup for a project."""
    body = client.get(f"/api/projects/{key}").json()
    return {
        "columns": {c["title"]: c for c in body["columns"]},
        "swimlanes": {s["name"]: s for s in body["swimlanes"]},
        "milestones": {m["name"]: m for m in body["milestones"]},
        "project": body["project"],
    }
