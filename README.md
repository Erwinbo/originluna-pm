# Originluna PM · 项目看板

面向建厂 / 工艺线 / 培训体系的项目管理系统：**看板（泳道 × 列）+ 里程碑门禁 + 甘特 + 周报**。
交互模型取自 [Kanboard](https://github.com/kanboard/kanboard)，按我们的项目管理方式重做（里程碑、⭐刚性节点、甘特、周报、文档链接是 Kanboard 没有的）。

- 技术栈：FastAPI + SQLite(WAL) + 原生 ES modules SPA，**无 ORM、无 CDN、无构建步骤、断网可用**
- 单进程部署：`./start.sh` → <http://127.0.0.1:8050>
- 中文界面，亮色 Liquid Glass 风格

设计依据见 [`docs/KANBOARD-REVERSE-ENGINEERING.md`](docs/KANBOARD-REVERSE-ENGINEERING.md)（逆向分析）与 [`docs/PRODUCT-SPEC-v1.md`](docs/PRODUCT-SPEC-v1.md)（产品规格）。

## 功能

| 模块 | 能力 |
|---|---|
| 看板 | 泳道 × 列表格、拖拽改状态/泳道/排序、WIP 上限提示、列折叠、快速加任务、筛选 chips 与过滤器 DSL |
| 任务 | 标题/描述(Markdown)/负责人/优先级/起止与截止/预估与实际工时/子任务/评论/附件(≤20MB)/标签/依赖/文档链接 |
| 里程碑 | 门禁 G0–G5/PDR/APQP、⭐刚性节点、计划/达成/延期、下一个刚性节点倒计时、关联任务 |
| 甘特 | 周/月缩放、按泳道或负责人分组、今日线、里程碑菱形、逾期红边 |
| 日历 | 按截止日落卡，点空白日新建 |
| 仪表盘 | 逾期 / 今日本周到期 / 我负责 / 临近 30 天里程碑 / 最近活动 |
| 周报 | 本周完成、进行中（按泳道）、下周计划、风险与阻塞、里程碑 → Markdown / .md / 自包含 .html |
| 追溯 | 每次跨列移动写 `transitions`（含上一列停留秒数），任务抽屉可见流转记录 |
| 权限 | admin / manager / member / viewer，项目成员制；API Token 供脚本调用 |
| 导入导出 | Markdown 任务清单导入、项目 JSON 导出、CSV 导出、整库备份 |

## 快速启动

```bash
cd ~/Hermes/Projects/26-PM-Board
cp .env.example .env      # 可选
./start.sh                # http://127.0.0.1:8050
```

首次启动：空库会引导创建管理员（`/setup`）。

**当前在库中的组合（真实数据）**：`FAB 建厂与产线（18 个月）` / `CQ 重庆锐石创芯` / `HF 合肥芯投微`。

```bash
python3 -m app.seed_real    # 从 app/seed_data/real-projects-2026-12.json 重建这三个项目（自动备份 data/pm.db）
python3 -m app.seed         # 仅用于演示：FAB/TFLN/TRN + 随机任务（会覆盖全库，慎用）
```

`seed_real` 的数据来源（可用 `python3 -m app.seed_real --dry-run` 查看将要做的事）：

| 项目 | 来源 | 内容 |
|---|---|---|
| FAB | `24-Originluna-Fab/02-建厂与产线/02-工程建设/工程建设全流程计划-填充版v3-18个月-0930启动.xlsx` | 7 个阶段 = 泳道，44 个一级节点 = 任务（二级工序为检查清单），6 个门禁里程碑（施工许可、洁净室机电为 ⭐ 刚性） |
| CQ | `24-Originluna-Fab/02-建厂与产线/01-产线规划/TFLN-LNOI推进甘特图.xlsx`（设备工艺推进清单） | 9 项（套刻量测/CD-SEM/刻蚀/PECVD/金属化/测试/AFM），需验证→验证中、不达标→不达标列，12/31 收敛为 ⭐ 门禁 |
| HF | 同上 | 10 项（DUV 光刻/刻蚀/清洗/去胶/PECVD/金属化/测试/AFM），同上 |

数据口径以这两个工作簿为准；工作簿更新后重新生成 JSON 再跑 `seed_real` 即可。

| 账号 | 密码 | 角色 |
|---|---|---|
| `admin` | `admin123` | 管理员 |
| `zhangwei` / `lina` / `wangqiang` / `chenjing` | `pm123456` | 项目经理 / 成员 |

> 上生产前务必改密码：系统设置 → 用户管理 → 重置密码。

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `PM_HOST` | `127.0.0.1` | 监听地址；容器内用 `0.0.0.0` |
| `PM_PORT` | `8050` | 端口 |
| `PM_DB_PATH` | `data/pm.db` | SQLite 路径（相对项目根） |
| `PM_UPLOADS_DIR` | `data/uploads` | 附件目录 |
| `PM_SESSION_DAYS` | `30` | 会话有效期 |

## 部署

### Docker

```bash
docker build -t originluna-pm .
docker run -d --name pm -p 8050:8050 -v "$PWD/data:/app/data" originluna-pm
```

### systemd（Linux 服务器）

```ini
# /etc/systemd/system/originluna-pm.service
[Unit]
Description=Originluna PM
After=network.target

[Service]
User=pm
WorkingDirectory=/opt/26-PM-Board
Environment=PM_HOST=127.0.0.1 PM_PORT=8050 PM_DB_PATH=data/pm.db
ExecStart=/usr/bin/python3 -m uvicorn app.main:app --host 127.0.0.1 --port 8050
Restart=always

[Install]
WantedBy=multi-user.target
```

### nginx 反向代理

```nginx
server {
    listen 80;
    server_name pm.example.com;
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:8050;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

> 只跑**单进程**。SQLite 写操作靠 `BEGIN IMMEDIATE` 串行化，多 worker 会互相锁；要横向扩展请先换 Postgres。

## 备份与恢复

```bash
# 在线备份（WAL 安全）：停写或直接复制三件套
sqlite3 data/pm.db ".backup 'backup-$(date +%F).db'"
tar czf uploads-$(date +%F).tgz data/uploads
```

或登录后 `GET /api/admin/backup.json` 导出整库 JSON（不含密码哈希与 Token）。
恢复：停服务 → 替换 `data/pm.db` 与 `data/uploads/` → 启动。

## API

Cookie 会话（`pm_session`，HttpOnly）或 `Authorization: Bearer <api_token>`（系统设置 → 用户管理生成）。
写操作需 `X-CSRF-Token`（登录响应的 `csrf_token`），Bearer 调用免除。

```bash
TOKEN=...   # 用户管理里生成
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8050/api/projects
curl -s -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"title":"新任务","column_id":1,"swimlane_id":0}' \
     http://127.0.0.1:8050/api/projects/FAB/tasks
```

完整路由见 `docs/PRODUCT-SPEC-v1.md` §4 与 `/docs`（FastAPI 自动生成的 OpenAPI）。

## 开发与自检

```bash
python3 -m pytest -q          # 46+ 用例：认证/权限/任务/看板/甘特/周报/导入/附件
python3 -m app.seed           # 重建演示数据（覆盖 data/pm.db）
```

手工验收清单：[`docs/SMOKE-TEST.md`](docs/SMOKE-TEST.md)。

## 目录

```
app/
  main.py           FastAPI 装配、SPA fallback、启动建库
  db.py             连接（按线程隔离）、事务、迁移
  schema.sql        全量 DDL
  auth.py           会话 / Bearer / CSRF / 权限依赖
  models.py         项目、成员、里程碑
  tasks.py          任务读写、move、WIP、流转
  views.py          看板 / 甘特 / 日历 / 仪表盘 / 搜索
  report.py         周报 Markdown
  filters.py        过滤器 DSL
  markdown_import.py
  seed.py
  static/           原生 JS SPA（app/*.js + styles.css）
tests/
data/               pm.db + uploads（不入库）
docs/
```

## 已知边界（v1）

- 不做邮件/IM 通知、LDAP/OAuth/2FA、实时协同、插件系统、工时审批、跨项目组合甘特
- 甘特图不画依赖连线（依赖关系在任务抽屉里维护与展示）
- 只能单进程；附件 20MB 上限在读取完整请求体后校验
