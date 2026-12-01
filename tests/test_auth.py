"""Auth, setup, CSRF, sessions and role-based access."""
from __future__ import annotations

from app.auth import hash_password, verify_password


# 1
def test_health_and_setup_status(app_client):
    r = app_client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["version"]
    assert body["setup_needed"] is True
    assert app_client.get("/api/setup/status").json() == {"needs_setup": True}


# 2
def test_setup_creates_first_admin_then_blocks_second(app_client):
    r = app_client.raw.post("/api/setup", json={"username": "root", "password": "secret12"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "admin"
    assert "pm_session" in r.cookies
    me = app_client.raw.get("/api/me")
    assert me.status_code == 200
    assert me.json()["user"]["username"] == "root"
    assert me.json()["csrf_token"]
    assert me.json()["setup_needed"] is False
    again = app_client.raw.post("/api/setup", json={"username": "root2", "password": "secret12"})
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "setup_done"


# 3
def test_login_logout_and_me(seeded):
    client = seeded()
    assert client.get("/api/me").status_code == 401
    bad = client.raw.post("/api/login", json={"username": "zhangwei", "password": "nope"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "invalid_credentials"
    ok = client.login("zhangwei", "pm123456")
    assert ok.status_code == 200
    me = client.get("/api/me").json()
    assert me["user"]["username"] == "zhangwei"
    assert me["auth_method"] == "session"
    assert me["csrf_token"]
    assert "password_hash" not in me["user"]
    assert client.post("/api/logout").status_code == 200
    assert client.get("/api/me").status_code == 401


# 4
def test_session_cookie_flags(seeded):
    client = seeded()
    resp = client.raw.post("/api/login", json={"username": "admin", "password": "admin123"})
    cookie = resp.headers.get("set-cookie", "")
    assert "pm_session=" in cookie
    assert "HttpOnly" in cookie
    assert "samesite=lax" in cookie.lower()
    assert "Max-Age=2592000" in cookie  # 30 days


# 5
def test_csrf_required_for_writes(seeded):
    client = seeded()
    client.login_ok("admin", "admin123")
    no_csrf = client.raw.post("/api/projects", json={"key": "ZZZ", "name": "无CSRF"})
    assert no_csrf.status_code == 403
    assert no_csrf.json()["error"]["code"] == "csrf_failed"
    wrong = client.raw.post(
        "/api/projects", json={"key": "ZZZ", "name": "错CSRF"}, headers={"X-CSRF-Token": "bad"}
    )
    assert wrong.status_code == 403
    ok = client.post("/api/projects", json={"key": "ZZZ", "name": "ok"})
    assert ok.status_code == 201
    # X-Requested-With is accepted as the alternative CSRF signal
    alt = client.raw.patch("/api/projects/ZZZ", json={"name": "ok2"},
                           headers={"X-Requested-With": "XMLHttpRequest"})
    assert alt.status_code == 200
    # GET never needs CSRF
    assert client.raw.get("/api/projects").status_code == 200


# 6
def test_bearer_api_token_auth(seeded):
    admin = seeded().login_ok("admin", "admin123")
    users = admin.get("/api/users").json()
    lina = next(u for u in users if u["username"] == "lina")
    r = admin.patch(f"/api/users/{lina['id']}", json={"generate_token": True})
    assert r.status_code == 200
    token = r.json()["api_token"]
    assert token and r.json()["has_api_token"] is True
    client = seeded()  # token client carries no CSRF header / cookie
    r = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["user"]["username"] == "lina"
    assert r.json()["csrf_token"] is None
    # writes with a token need no CSRF header
    r = client.post("/api/projects/FAB/tasks", json={"title": "token 创建"},
                    headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 201, r.text
    bad = client.get("/api/me", headers={"Authorization": "Bearer not-a-token"})
    assert bad.status_code == 401


# 7
def test_scrypt_password_hash_format():
    stored = hash_password("pw123456")
    assert stored.startswith("scrypt$")
    assert verify_password("pw123456", stored)
    assert not verify_password("wrong", stored)
    assert not verify_password("pw123456", "garbage")


# 8
def test_viewer_is_read_only(seeded):
    viewer = seeded().login_ok("chenjing", "pm123456")
    assert viewer.get("/api/projects").status_code == 200
    assert viewer.get("/api/projects/FAB/board").status_code == 200
    r = viewer.post("/api/projects/FAB/tasks", json={"title": "viewer 不能建"})
    assert r.status_code == 403
    task = viewer.get("/api/projects/FAB/tasks").json()["tasks"][0]
    assert viewer.patch(f"/api/tasks/{task['id']}", json={"priority": 3}).status_code == 403
    assert viewer.post(f"/api/tasks/{task['id']}/move", json={"column_id": task["column_id"]}).status_code == 403


# 9
def test_non_member_cannot_see_project(seeded):
    admin = seeded().login_ok("admin", "admin123")
    r = admin.post("/api/projects", json={"key": "SEC", "name": "保密项目"})
    assert r.status_code == 201
    outsider = seeded().login_ok("wangqiang", "pm123456")
    assert outsider.get("/api/projects/SEC").status_code == 403
    assert outsider.get("/api/projects/SEC/board").status_code == 403
    keys = [p["key"] for p in outsider.get("/api/projects").json()]
    assert "SEC" not in keys


# 10
def test_member_can_only_create_project_if_manager_or_admin(seeded):
    member = seeded().login_ok("lina", "pm123456")
    assert member.post("/api/projects", json={"key": "NEW", "name": "x"}).status_code == 403
    manager = seeded().login_ok("zhangwei", "pm123456")
    assert manager.post("/api/projects", json={"key": "NEW", "name": "x"}).status_code == 201


# 11
def test_user_admin_endpoints(seeded):
    member = seeded().login_ok("lina", "pm123456")
    assert member.get("/api/users").status_code == 403
    admin = seeded().login_ok("admin", "admin123")
    created = admin.post("/api/users", json={
        "username": "newbie", "password": "pw123456", "role": "member", "display_name": "新人",
    })
    assert created.status_code == 201
    assert created.json()["role"] == "member"
    uid = created.json()["id"]
    assert admin.post("/api/users", json={"username": "newbie", "password": "pw123456"}).status_code == 409
    assert admin.patch(f"/api/users/{uid}", json={"role": "viewer"}).json()["role"] == "viewer"
    assert admin.patch(f"/api/users/{uid}", json={"is_active": 0}).json()["is_active"] == 0
    nb = seeded()
    assert nb.login("newbie", "pw123456").status_code == 401  # deactivated


# 12
def test_deactivated_session_is_rejected(seeded):
    admin = seeded().login_ok("admin", "admin123")
    lina_client = seeded(cookie_jar=True).login_ok("lina", "pm123456")
    assert lina_client.get("/api/me").status_code == 200
    lina = next(u for u in admin.get("/api/users").json() if u["username"] == "lina")
    assert admin.patch(f"/api/users/{lina['id']}", json={"is_active": False}).status_code == 200
    assert lina_client.get("/api/me").status_code == 401


# 13
def test_error_shape_is_unified(seeded):
    client = seeded()
    r = client.get("/api/projects/NOPE")
    assert r.status_code == 401
    assert set(r.json()["error"]) >= {"code", "message"}
    client.login_ok("admin", "admin123")
    r = client.get("/api/projects/NOPE")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "project_not_found"
    r = client.post("/api/projects", json={"key": "!!!", "name": "bad"})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "bad_request"
