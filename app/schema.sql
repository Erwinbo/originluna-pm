-- 26-PM-Board schema v1 (SQLite). Idempotent: every statement uses IF NOT EXISTS.
-- Timestamps: 'YYYY-MM-DDTHH:MM:SS' (local). Dates: 'YYYY-MM-DD'.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Identity and sessions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    display_name  TEXT,
    email         TEXT,
    password_hash TEXT,
    role          TEXT NOT NULL DEFAULT 'member'
                  CHECK (role IN ('admin', 'manager', 'member', 'viewer')),
    is_active     INTEGER NOT NULL DEFAULT 1,
    api_token     TEXT UNIQUE,
    color         TEXT,
    created_at    TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    csrf_token TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- ---------------------------------------------------------------------------
-- Projects, lanes, columns, milestones
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    key         TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT,
    owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status      TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'paused', 'done')),
    start_date  TEXT,
    end_date    TEXT,
    color       TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT,
    updated_at  TEXT
);

CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL DEFAULT 'member'
               CHECK (role IN ('manager', 'member', 'viewer')),
    PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS swimlanes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    wip_limit  INTEGER NOT NULL DEFAULT 0,
    is_active  INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_swimlanes_project ON swimlanes(project_id, position);

CREATE TABLE IF NOT EXISTS columns (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    position      INTEGER NOT NULL DEFAULT 0,
    wip_limit     INTEGER NOT NULL DEFAULT 0,
    is_done_column INTEGER NOT NULL DEFAULT 0,
    color         TEXT
);
CREATE INDEX IF NOT EXISTS idx_columns_project ON columns(project_id, position);

CREATE TABLE IF NOT EXISTS milestones (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    due_date   TEXT,
    gate       TEXT,
    owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    is_hard    INTEGER NOT NULL DEFAULT 0,
    status     TEXT NOT NULL DEFAULT 'planned'
               CHECK (status IN ('planned', 'hit', 'missed')),
    notes      TEXT,
    position   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id, due_date);

-- ---------------------------------------------------------------------------
-- Tasks and task children
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tasks (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    column_id     INTEGER NOT NULL REFERENCES columns(id),
    swimlane_id   INTEGER NOT NULL DEFAULT 0,
    title         TEXT NOT NULL,
    description   TEXT,
    assignee_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    creator_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    priority      INTEGER NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 3),
    status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    start_date    TEXT,
    due_date      TEXT,
    position      REAL NOT NULL DEFAULT 0,
    estimate_hours REAL NOT NULL DEFAULT 0,
    spent_hours   REAL NOT NULL DEFAULT 0,
    milestone_id  INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
    color         TEXT,
    reference     TEXT,
    doc_links     TEXT NOT NULL DEFAULT '[]',
    created_at    TEXT,
    updated_at    TEXT,
    closed_at     TEXT,
    moved_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_cell ON tasks(column_id, swimlane_id, position);
CREATE INDEX IF NOT EXISTS idx_tasks_milestone ON tasks(milestone_id);

CREATE TABLE IF NOT EXISTS subtasks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    is_done     INTEGER NOT NULL DEFAULT 0,
    assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_subtasks_task ON subtasks(task_id, position);

CREATE TABLE IF NOT EXISTS comments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_comments_task ON comments(task_id, created_at);

CREATE TABLE IF NOT EXISTS tags (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    color      TEXT,
    UNIQUE (project_id, name)
);

CREATE TABLE IF NOT EXISTS task_tags (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);

-- type='blocks' means: task_id blocks other_task_id.
CREATE TABLE IF NOT EXISTS task_links (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id       INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    other_task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    type          TEXT NOT NULL CHECK (type IN ('blocks', 'relates', 'duplicates')),
    UNIQUE (task_id, other_task_id, type),
    CHECK (task_id <> other_task_id)
);

CREATE TABLE IF NOT EXISTS attachments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id      INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    filename     TEXT NOT NULL,
    stored_name  TEXT NOT NULL,
    size         INTEGER NOT NULL DEFAULT 0,
    content_type TEXT,
    uploaded_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_attachments_task ON attachments(task_id);

CREATE TABLE IF NOT EXISTS activities (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id    INTEGER,
    user_id    INTEGER,
    event      TEXT NOT NULL,
    detail     TEXT,
    created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_activities_project ON activities(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activities_task ON activities(task_id);

CREATE TABLE IF NOT EXISTS transitions (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id          INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    from_column_id   INTEGER,
    to_column_id     INTEGER,
    user_id          INTEGER,
    at               TEXT NOT NULL,
    seconds_in_from  REAL
);
CREATE INDEX IF NOT EXISTS idx_transitions_task ON transitions(task_id);
CREATE INDEX IF NOT EXISTS idx_transitions_project ON transitions(project_id, at);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);
