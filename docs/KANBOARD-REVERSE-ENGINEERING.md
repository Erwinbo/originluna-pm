# Kanboard 逆向分析（源码级）

源：https://github.com/kanboard/kanboard，本地 clone `~/Projects/pm-ref/kanboard`，HEAD `00d19f0`（2026-11-29）。
方法：直接读源码与 SQLite schema（开源 PHP 应用，属普通仓库架构分析，未使用 REA 二进制逆向）。

## 1. 技术形态

| 项 | 结论 |
|---|---|
| 语言/运行时 | PHP（无框架，自带微型 DI/路由/Hook 容器） |
| 目录约定 | `app/{Controller,Model,Template,Helper,Filter,Schema,Action,Event,Validator,Notification,Import,Export,Api}` |
| 持久化 | SQLite / MySQL / Postgres（`app/Schema/{Sqlite,Mysql,Postgres,Mssql}.php`，迁移函数 `version_NNN`） |
| 前端 | 服务端渲染 PHP 模板 + jQuery 拖拽 + 手写 CSS，无构建链 |
| 交互模型 | 全页导航 + 模态框 AJAX + 看板拖拽（`data-task-id/data-column-id/data-swimlane-id/data-position`） |

它的可移植价值在**数据模型与看板交互模型**，不在 PHP 实现。

## 2. 核心数据模型（SQLite schema 提取）

```
users(id, username, password, role, is_active, api_access_token, avatar_path, language, timezone, ...)
projects(id, name, is_active, is_private, is_public, is_everybody_allowed, token,
         owner_id, identifier, start_date, end_date, description, task_limit,
         per_swimlane_task_limits, priority_default/start/end, default_swimlane,
         show_default_swimlane, enable_global_tags, last_modified)
columns(id, title, position, project_id, task_limit, description, hide_in_dashboard)   -- 列=状态，每项目自定义
swimlanes(id, name, position, is_active, project_id, task_limit)                        -- 泳道=并行流
tasks(id, title, description, project_id, column_id, swimlane_id, owner_id, creator_id,
      position, is_active, date_creation, date_modification, date_moved, date_due,
      date_started, date_completed, color_id, category_id, score, priority, reference,
      time_estimated, time_spent, recurrence_*, external_provider, external_uri)
task_has_subtasks(id, title, status, position, task_id, user_id, time_estimated, time_spent)
comments(id, task_id, user_id, date_creation, date_modification, comment, reference)
tags(id, name, project_id, color_id) / task_has_tags(task_id, tag_id)
project_has_categories(id, name, project_id, color_id)
links(id, label, opposite_id) / task_has_links(link_id, task_id, opposite_task_id)  -- blocks/duplicates/relates
transitions(id, user_id, project_id, task_id, src_column_id, dst_column_id, date, time_spent) -- 列流转审计
project_activities(id, date_creation, event_name, creator_id, project_id, task_id, data)
project_daily_summaries(day, project_id, column_id, total)  -- 每日列计数快照
actions(id, project_id, event_name, action_name) / action_has_params  -- 事件驱动自动化
project_has_users(project_id, user_id, role, is_owner) / groups / project_has_roles
column_has_restrictions(role_id, column_id, rule) / column_has_move_restrictions(...)
sessions / remember_me / last_logins / password_reset / settings / *_has_metadata
```

设计要点：
- **列属于项目**（不是全局），项目可自定义工作流；`position` 决定顺序，`task_limit` 是 WIP 上限。
- **任务位置 = (swimlane_id, column_id, position)**，拖拽只改这三元组 + `date_moved`，并写一条 `transitions`。
- **软状态**：任务不是删除而是 `is_active=0`（`date_completed` 记关闭时间），看板可隐藏但可查。
- **一切可扩展**：`project/task/user_has_metadata` 键值表 + `project_has_roles` 自定义角色 + 插件 schema 表。
- **审计独立**：`transitions` 表让"每列停留时长/周期时间"可算，`project_daily_summaries` 让燃尽/累积流图可算，与任务表解耦。

## 3. 功能清单（按代码证据）

| 域 | 能力 | 证据 |
|---|---|---|
| 看板 | 列×泳道矩阵、拖拽改状态/泳道/顺序、列折叠、WIP 超限高亮、按 id/优先级/负责人/截止日重排、批量建任务、整列关闭 | `app/Helper/BoardHelper.php`、`app/Template/board/*` |
| 任务 | 标题/描述(Markdown)/负责人/创建人/颜色/类别/优先级/评分/参考号/起止与截止日/预估与实际工时/子任务(带状态与计时)/评论/附件/标签/任务间链接/循环任务/外部链接 | `app/Model/{Task*,Subtask*,Comment*,File*,Tag*,Link*,Category*,Color*,TaskRecurrence*}` |
| 项目 | 私有/公开、项目成员与角色(manager/member/viewer)、项目复制、公开只读看板(token 链接)、项目级任务上限、每日统计 | `ProjectModel`、`ProjectDuplicationModel`、`ProjectDailyStatsModel` |
| 权限 | 应用级 admin/manager/user + 项目级角色 + 列级创建/开关限制 + 列移动限制 | `app/User/Role.php`、`ColumnRestrictionModel`、`ColumnMoveRestrictionModel` |
| 视图 | 看板、列表、日历(iCal 订阅)、活动流、分析(平均每列时长/周期/交付)、搜索(专用过滤 DSL)、自定义过滤器 | `app/Controller/{BoardView,TaskList,Calendar,Analytic,Search,CustomFilter}*` |
| 自动化 | 事件(任务创建/移动/关闭…)×动作(改负责人/关闭/加评论/发通知)规则表 | `app/Action/*`、`actions` 表 |
| 集成 | JSON-RPC API、Webhook、邮件通知、Slack/Telegram 等插件、LDAP/OAuth/2FA、CSV 导入导出 | `app/Api`、`app/Import`、`app/Export`、`app/Auth` |
| 定时 | cronjob 容器：通知、每日统计、循环任务、webhook 重试 | `app/Console`、`app/Job` |

**没有的（社区靠插件补）**：里程碑/门禁、甘特图、项目组合层、依赖关键路径、周报。

## 4. 交互模型的可复用结论

1. 看板是最小可用单元，但**"列"必须项目内可配**，否则建厂/工艺/培训三类流程无法共用。
2. 拖拽是唯一高频写路径 → 拖拽必须乐观更新 + 失败回滚 + 服务端返回新 position。
3. 任务卡片信息密度：`#id · 负责人 · 标题 · 截止(逾期红) · 子任务进度 3/7 · 标签 · 里程碑`。Kanboard 的卡片只有前 4 项，不够用。
4. 过滤器 DSL（`assignee:me due:today status:open #123`）比多级下拉菜单快，保留。
5. 每个状态变更写 `transitions`，否则"卡了多久"无法回答——这是 Kanboard 最被低估的设计。

## 5. 我们移植 / 改造 / 砍掉

| Kanboard | 本项目 v1 | 理由 |
|---|---|---|
| 项目 / 泳道 / 列 / 任务 / 子任务 / 标签 / 评论 / 附件 / 链接 / 活动 / 流转审计 | 移植（SQLite，Python 实现） | 直接可用 |
| 项目级列定义、WIP 上限、列折叠、卡片信息密度、过滤器 DSL | 移植 + 强化 | 高频 |
| 应用级+项目级角色、列级限制 | 简化为 admin/manager/member/viewer + 项目成员 | v1 不做列级规则 |
| 里程碑 / 门禁 / 刚性节点 | **新增一等公民** | 我们是阶段门禁驱动（G0–G5、PDR/APQP） |
| 甘特/时间线 | **新增** | Kanboard 只靠插件，我们必须内置 |
| 依赖关系（阻塞/被阻塞） | 移植 + 环检测 | 建厂/设备/工艺强依赖 |
| 周报生成 | **新增**（本周完成/进行中/下周计划/风险 → Markdown） | 现有周报流程 |
| 文档链接（vault 路径 / 飞书 URL） | 新增 `doc_links` 字段 | 文档优先工作方式 |
| Markdown 任务清单导入 | 新增 | 从 00-Status.md / 待办 迁移 |
| JSON-RPC、插件系统、邮件、LDAP/OAuth/2FA、循环任务、CSV 导入、iCal | 砍掉 | v1 范围外；留 REST + token 供 Hermes 调用 |
| 自动动作规则表 | 砍掉（保留 webhook 出站） | 复杂度高、收益低 |
| PHP / 服务端渲染模板 | 换 FastAPI + SQLite + 静态 SPA | 与现有 08/22 系统同栈，易部署易维护 |
