# 26-PM-Board — 产品规格 v1（给实现者）

目标：一个**可部署的网页项目管理系统**，看板交互模型来自 Kanboard，数据语义贴合静月原点建厂/工艺/培训类项目：阶段门禁、里程碑、刚性节点、甘特、周报、文档链接。

- 中文界面（默认），亮色 Apple Liquid Glass 风格，无 CDN、无构建步骤、离线可运行。
- 单进程部署：FastAPI + SQLite，`./start.sh` 起在 `127.0.0.1:8050`；另给 Dockerfile。
- 多人可用：账号 + 会话；API Token 供 Hermes/cron 调用。

## 1. 目标用户与场景

| 场景 | 必须支持 |
|---|---|
| 产线总监每周过项目 | 仪表盘看到：逾期、本周到期、我负责、临近里程碑（含 ⭐刚性节点） |
| 项目例会 | 一个项目的看板（泳道=工作流/责任组，列=状态），当场拖卡改状态 |
| 排期 | 甘特视图按泳道分组，看到里程碑菱形与今天线，能发现"卡在等设备" |
| 汇报 | 一键生成本周周报（完成/进行中/下周计划/风险/里程碑），复制或下载 Markdown |
| 追溯 | 任何任务能看到：谁改的、什么时候、从哪列到哪列、停留多久 |
| 文档优先 | 任务上挂 vault 路径或飞书链接，点开即达 |

## 2. 数据模型（SQLite，DDL 由实现者落地，字段不得少于以下）

```sql
users(id PK, username TEXT UNIQUE, display_name TEXT, email TEXT, password_hash TEXT,
      role TEXT CHECK IN ('admin','manager','member','viewer'), is_active INT DEFAULT 1,
      api_token TEXT UNIQUE, color TEXT, created_at TEXT)

sessions(token TEXT PK, user_id INT, expires_at TEXT)

projects(id PK, key TEXT UNIQUE,          -- 如 FAB、TFLN、TRN
         name TEXT, description TEXT, owner_id INT,
         status TEXT CHECK IN ('active','paused','done') DEFAULT 'active',
         start_date TEXT, end_date TEXT, color TEXT,
         is_archived INT DEFAULT 0, created_at TEXT, updated_at TEXT)

project_members(project_id, user_id, role TEXT DEFAULT 'member', PRIMARY KEY(project_id,user_id))

swimlanes(id PK, project_id INT, name TEXT, position INT, wip_limit INT DEFAULT 0, is_active INT DEFAULT 1)
    -- 默认泳道 id=0 语义：不建行，直接铺满（见 5.2）

columns(id PK, project_id INT, title TEXT, position INT, wip_limit INT DEFAULT 0,
        is_done_column INT DEFAULT 0, color TEXT)

milestones(id PK, project_id INT, name TEXT, due_date TEXT, gate TEXT,   -- G0..G5 / PDR / APQP / 空
           owner_id INT, is_hard INT DEFAULT 0,                          -- ⭐刚性节点
           status TEXT CHECK IN ('planned','hit','missed') DEFAULT 'planned',
           notes TEXT, position INT)

tasks(id PK, project_id INT, column_id INT, swimlane_id INT DEFAULT 0,
      title TEXT NOT NULL, description TEXT, assignee_id INT, creator_id INT,
      priority INT DEFAULT 1,                 -- 0低 1中 2高 3紧急
      status TEXT CHECK IN ('open','closed') DEFAULT 'open',
      start_date TEXT, due_date TEXT, position REAL,
      estimate_hours REAL DEFAULT 0, spent_hours REAL DEFAULT 0,
      milestone_id INT, color TEXT, reference TEXT, doc_links TEXT,  -- JSON [{label,url}]
      created_at TEXT, updated_at TEXT, closed_at TEXT, moved_at TEXT)

subtasks(id PK, task_id INT, title TEXT, is_done INT DEFAULT 0, assignee_id INT, position INT)
comments(id PK, task_id INT, user_id INT, body TEXT, created_at TEXT)
tags(id PK, project_id INT, name TEXT, color TEXT, UNIQUE(project_id,name))
task_tags(task_id, tag_id, PRIMARY KEY(task_id,tag_id))
task_links(id PK, task_id INT, other_task_id INT, type TEXT CHECK IN ('blocks','relates','duplicates'))
attachments(id PK, task_id INT, filename TEXT, stored_name TEXT, size INT, content_type TEXT,
            uploaded_by INT, created_at TEXT)
activities(id PK, project_id INT, task_id INT, user_id INT, event TEXT, detail TEXT, created_at TEXT)
transitions(id PK, project_id INT, task_id INT, from_column_id INT, to_column_id INT,
            user_id INT, at TEXT, seconds_in_from REAL)
settings(key TEXT PK, value TEXT)
```

索引：`tasks(project_id,status)`, `tasks(assignee_id,status)`, `tasks(due_date)`, `activities(project_id,created_at)`, `transitions(task_id)`。
时间统一 ISO8601 本地日期 `YYYY-MM-DD`（日期）与 `YYYY-MM-DDTHH:MM:SS`（时间戳），前端按本地时区显示。

## 3. 业务规则

1. **列即状态**：任务只在某一列；移动到 `is_done_column=1` 的列时自动 `status='closed'` 且写 `closed_at`；移出则重开。删列前必须先把任务移到别的列（或显式指定目标列），不得丢任务。
2. **WIP 上限**：`columns.wip_limit>0` 且该列 open 任务数 ≥ 上限时，拖入要二次确认（前端 confirm，后端返回 `{"warning":"wip_limit"}` 但仍允许，并记活动）。不做硬阻断。
3. **位置**：拖拽后前端只提交 `{column_id, swimlane_id, before_task_id|after_task_id}`，后端重排该列 position（浮点或重排整数），返回该列任务顺序。
4. **流转审计**：任何 column 变化写 `transitions`，`seconds_in_from = now - moved_at`；同时写 `activities`。
5. **依赖**：`type='blocks'` 表示 task 阻塞 other_task；禁止自环与 A→B→A 环（建链时检测，返回 409）。任务的"被阻塞"状态只做展示（红点+提示），不阻断拖拽。
6. **里程碑**：`is_hard=1` 在 UI 加 ⭐；过期未 hit 自动标 `missed`（读取时计算并回写，或后台计算均可，需一致）。任务可挂里程碑，看板卡片显示里程碑缩写。
7. **权限**：admin 全权；manager 可建项目并管理自己所属项目；member 只能改自己所属项目内任务；viewer 只读。所有写接口必须校验项目成员资格，admin 例外。
8. **任务编号**：对外展示用 `KEY-<id>`（如 `FAB-42`），唯一、稳定、不可重排。
9. **删除**：任务软删除不做，直接硬删（v1 从简）但写 activity；项目归档不删。
10. **附件**：存 `data/uploads/<uuid><ext>`，单文件 ≤ 20MB，下载需登录。

## 4. API（REST，JSON，统一错误 `{"error":{"code","message"}}`）

认证：Cookie 会话 `pm_session`（HttpOnly, SameSite=Lax）；或 `Authorization: Bearer <api_token>`。
CSRF：写操作要求 `X-Requested-With: XMLHttpRequest` 或 `X-CSRF-Token`（登录后 `/api/me` 返回）。

```
POST   /api/login {username,password}        -> {user}
POST   /api/logout
GET    /api/me                               -> {user, csrf_token}
GET    /api/users                            -> [user]            (admin)
POST   /api/users                            (admin)
PATCH  /api/users/{id}                       (admin: 改角色/停用/重置密码/生 token)
GET    /api/projects                         -> [{...,counts:{open,overdue,mine}}]
POST   /api/projects
GET    /api/projects/{key}                   -> {project, columns, swimlanes, milestones, members, tags}
PATCH  /api/projects/{key}
GET    /api/projects/{key}/board?filters=    -> {swimlanes:[{...,columns:[{...,tasks:[]}]}]}
GET    /api/projects/{key}/tasks?view=list&filters=&sort=&page=
POST   /api/projects/{key}/tasks             {title,column_id,swimlane_id,...}
GET    /api/tasks/{id}                       -> {task, subtasks, comments, links, attachments, activities}
PATCH  /api/tasks/{id}
POST   /api/tasks/{id}/move                  {column_id, swimlane_id, before_task_id?, after_task_id?} -> {tasks:[...] }
POST   /api/tasks/{id}/close | /open
GET    /api/projects/{key}/timeline          -> [{id,key,title,swimlane,start,due,milestone,assignee,progress}]
GET    /api/projects/{key}/calendar?from=&to=
GET    /api/dashboard                        -> {overdue:[],today:[],week:[],mine:[],milestones:[]}
GET    /api/search?q=
POST   /api/tasks/{id}/subtasks  PATCH/DELETE /api/subtasks/{id}
POST   /api/tasks/{id}/comments  DELETE /api/comments/{id}
POST   /api/tasks/{id}/attachments (multipart) GET /api/attachments/{id}
POST   /api/tasks/{id}/links     DELETE /api/task-links/{id}
POST   /api/projects/{key}/columns  PATCH/DELETE
POST   /api/projects/{key}/swimlanes PATCH/DELETE
POST   /api/projects/{key}/milestones PATCH/DELETE
POST   /api/projects/{key}/tags PATCH/DELETE
POST   /api/projects/{key}/members
GET    /api/projects/{key}/report/weekly?week=2026-W49 -> {markdown, stats}
GET    /api/projects/{key}/export.json
POST   /api/import/markdown                  {project_key, text}   -- 解析 - [ ] 标题 @人 #tag !2026-12-01
GET    /api/health                           -> {ok:true, version}
```

过滤器语法（`filters` 参数，空格分隔，可组合）：`assignee:me|@username|none`、`due:today|week|overdue|none|2026-12-01`、`status:open|closed|all`、`priority:0..3`、`tag:xxx`、`milestone:xxx`、`swimlane:xxx`、`column:xxx`、`q:自由文本`。

## 5. 界面（中文，亮色 Liquid Glass；≤2 层导航）

全局：左侧固定侧栏（仪表盘 / 项目列表 / 搜索 / 周报 / 设置），顶部面包屑 + 搜索框 + 用户菜单。
禁止顶部横向主导航。所有列表空态给出下一步动作文案。键盘：`/` 聚焦搜索，`n` 新建任务，`Esc` 关抽屉。

### 5.1 登录页
单卡片居中，品牌名 `Originluna PM`，用户名/密码，错误内联提示。首次启动若库空，`/setup` 创建管理员。

### 5.2 看板 `/p/{key}`
- 顶部：项目名、状态、成员头像组、视图切换（看板/列表/甘特/日历/里程碑/设置）、`+ 新建任务`。
- 结构：`swimlane` 行 × `column` 列。默认泳道（id=0）不显示行标题，任务直接铺在列里；有命名泳道时每行左侧显示泳道名 + 任务数 + WIP。
- 列头：标题、计数 `n`、WIP `n/上限`（超限橙色）、`+` 快速加任务、折叠按钮。折叠后列宽 44px 竖排标题。
- 卡片：`KEY-id` 灰色小字、优先级色条（左 3px）、标题（≤2 行）、截止日（逾期红/今日蓝）、负责人头像（首字母）、子任务 `3/7`、标签 chips（≤2 + `+n`）、里程碑 chip（⭐）、附件/评论图标。
- 拖拽：跨列、跨泳道、列内排序；乐观更新；失败回滚并 toast。
- 点击卡片 → 右侧抽屉（详情）：标题可编辑、描述 Markdown 预览、状态/负责人/优先级/起止日/预估工时、里程碑下拉、标签、子任务清单（可勾选/添加/删除）、评论流（含活动事件）、附件上传/下载、依赖关系（阻塞/被阻塞）、文档链接。
- 筛选条：保存的视图 chips（我负责 / 逾期 / 本周 / 全部）+ 过滤器输入框。

### 5.3 列表视图
表格：编号、标题、状态、泳道、负责人、优先级、开始、截止、里程碑、进度、更新时间。列可排序，行内改状态/负责人/截止，支持批量选择改状态/负责人。导出 CSV。

### 5.4 甘特 `/p/{key}/timeline`
横向时间轴（周/月缩放），按泳道或负责人分组，任务条从 `start_date` 到 `due_date`（缺 start 用 created_at 当天，缺 due 用 start+3 天，虚线表示估算区间），今日竖线，里程碑菱形（⭐ 加粗）落在所属日期。点击条打开抽屉。逾期条红色描边。无依赖连线（v1 明确不做）。

### 5.5 日历
月网格，按 due_date 落卡；点日期新建任务。

### 5.6 里程碑
表格：名称、门禁、日期、⭐、负责人、状态（计划/达成/延期）、关联任务数。行内改状态。顶部显示"下一个刚性节点倒计时"。

### 5.7 仪表盘 `/`
四块：逾期任务（按项目分组，红）、今日/本周到期、我负责的 open 任务（按截止排序）、临近 30 天里程碑（⭐ 优先）。右侧活动流（最近 20 条）。

### 5.8 周报 `/report`
选项目 + 周次 → 生成 Markdown：本周完成（closed_at 在本周）、进行中（按泳道分组，含截止与本列停留天数）、下周计划（due 在下周或未完成高优）、风险与阻塞（逾期 + 被阻塞 + 里程碑临近）、里程碑状态。按钮：复制、下载 .md、下载 .html（自包含亮色）。

### 5.9 设置
项目：名称/Key/描述/起止/状态/颜色/归档；列管理（增删改序、WIP、完成列标记）；泳道管理；里程碑 CRUD；标签 CRUD；成员与角色。
系统（admin）：用户管理、API Token、数据备份下载（整库 JSON）、系统信息。

## 6. 非目标（v1 明确不做）

邮件/IM 通知、LDAP/OAuth/2FA、实时协同与 WebSocket、插件系统、依赖箭头画线、工时审批、跨项目组合甘特、移动端专门布局（响应式到 1024px 即可）、i18n 切换（中文硬编码但文案集中）。

## 7. 交付与验收（实现者必须自检，逐条给出命令与输出）

1. `./start.sh` 冷启动成功，`curl -s localhost:8050/api/health` 返回 ok；日志无异常。
2. 空库首启可 `/setup` 建管理员；随后可用该账号登录并拿到 `/api/me`。
3. `pytest -q` 全绿，覆盖：登录/权限、项目 CRUD、任务 CRUD、move（含跨泳道/排序/关闭列联动）、WIP 警告、依赖环拒绝、里程碑过期判定、周报生成、Markdown 导入、过滤器解析、附件上传下载。
4. 种子数据：3 个项目（`FAB` 建厂与产线、`TFLN` 工艺线、`TRN` 培训体系），每项目 3 泳道、6 列、≥12 任务、≥3 里程碑（含 1 个 ⭐），任务分散在各列且含逾期项；`python -m app.seed` 可重建。
5. 页面无 404/无 JS 控制台报错：`/`、`/p/FAB`、`/p/FAB?view=list`、`/p/FAB/timeline`、`/report`、`/admin`。
6. 拖拽后刷新页面顺序保持；`transitions` 表有记录。
7. 周报接口产出的 Markdown 含四个小节且引用了真实任务编号。
8. 无外网依赖：断网启动、断网使用全部页面正常（字体/图标本地）。
9. `Dockerfile` 可 `docker build`（若环境无 docker，至少给出并说明未验证）。
10. README：启动、部署（含 systemd/nginx 反代示例）、账号初始化、备份恢复、API Token 用法。

## 8. 目录结构

```
26-PM-Board/
├── app/
│   ├── main.py          # FastAPI 装配、静态托管、启动钩子
│   ├── db.py            # 连接、迁移、事务
│   ├── schema.sql       # 全量 DDL
│   ├── auth.py          # 会话、密码、权限依赖
│   ├── models.py        # 查询与业务规则（纯函数为主）
│   ├── api_*.py         # 路由：auth/projects/tasks/board/dashboard/report/admin
│   ├── seed.py          # 种子数据
│   ├── report.py        # 周报生成
│   ├── filters.py       # 过滤器 DSL 解析
│   └── static/{index.html, app.js, board.js, timeline.js, styles.css, icons/}
├── tests/
├── data/                # pm.db + uploads/（gitignore）
├── docs/                # 本规格 + 逆向报告
├── start.sh  Dockerfile  pyproject.toml  README.md  .env.example
```
