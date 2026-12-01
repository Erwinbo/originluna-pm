"""Concurrency guard: a real uvicorn (multi-threaded worker pool) must serve
parallel requests without cross-thread SQLite errors.

The in-process TestClient cannot reproduce this: it serialises requests on a
single portal thread, so a shared sqlite3.Connection looked fine while the real
server returned 500 for most parallel requests. This test boots uvicorn on a
free port and fires a burst of requests.
"""
from __future__ import annotations

import concurrent.futures
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parent.parent


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_server(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("live")
    port = _free_port()
    env = {
        **os.environ,
        "PM_DB_PATH": str(tmp / "pm.db"),
        "PM_UPLOADS_DIR": str(tmp / "uploads"),
        "PM_SESSION_DAYS": "1",
    }
    env.pop("HTTP_PROXY", None)
    env.pop("HTTPS_PROXY", None)
    env.pop("ALL_PROXY", None)

    seed = subprocess.run([sys.executable, "-m", "app.seed"], cwd=ROOT, env=env,
                          capture_output=True, text=True, timeout=120)
    assert seed.returncode == 0, seed.stderr

    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
         "--port", str(port), "--log-level", "warning"],
        cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    base = f"http://127.0.0.1:{port}"
    deadline = time.time() + 30
    while time.time() < deadline:
        if proc.poll() is not None:
            out = proc.stdout.read() if proc.stdout else ""
            raise RuntimeError(f"server exited early:\n{out}")
        try:
            if httpx.get(base + "/api/health", timeout=1, trust_env=False).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.25)
    else:
        proc.terminate()
        raise RuntimeError("server never became healthy")

    yield base
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:  # pragma: no cover
        proc.kill()


def test_parallel_requests_do_not_cross_threads(live_server):
    base = live_server
    with httpx.Client(base_url=base, timeout=20, trust_env=False) as client:
        login = client.post("/api/login", json={"username": "admin", "password": "admin123"})
        assert login.status_code == 200, login.text          # populates the cookie jar

        paths = ["/api/projects", "/api/dashboard", "/api/projects/FAB",
                 "/api/projects/FAB/board", "/api/me", "/api/projects",
                 "/api/projects/TFLN/board", "/api/dashboard"]

        def hit(path):
            r = client.get(path)
            return path, r.status_code, r.text[:200]

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(hit, paths * 2))

        bad = [r for r in results if r[1] != 200]
        assert not bad, f"{len(bad)}/{len(results)} failed: {bad[:3]}"
