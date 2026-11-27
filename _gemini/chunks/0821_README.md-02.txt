npm run deploy:cf -- --config wrangler.local.toml
```

---

## 方案二：Docker 部署

Docker 资产已统一迁移到仓库的 `deploy/docker` 目录。完整 Web 堆栈与 HTTPS 说明见 [`deploy/docker/README.md`](../deploy/docker/README.md)；这里只保留 Sync Server 单独构建方式。

### 1. 准备配置

进入 Sync Server 目录并创建 `.env`：

```bash
cd sync-server
touch .env
```

在同级目录下新建 `.env` 文件，配置 Token：

```env
# 必填：客户端鉴权 Token (至少 8 位)
SYNC_TOKEN="你的_SYNC_TOKEN"

# 选填：网页看板访问 Token (至少 16 位)
DASHBOARD_TOKEN="你的_DASHBOARD_TOKEN"
```

### 2. 从仓库根目录启动服务

```bash
cd ..
docker compose -f deploy/docker/compose.sync.yaml up -d --build
```
启动后，服务监听容器内的 `3000` 端口，并映射到宿主机的 `13000` 端口；数据库文件持久化在 `sync-server/data/folia-sync.db`。

---

## 方案三：Node.js 自托管部署

使用 Node.js 运行，底层使用 `better-sqlite3`。

### 前置要求
- Node.js >= 24（与根项目和 `sync-server/package.json` 的 engine 一致）
- npm / pnpm

### 1. 配置环境变量

在 `sync-server` 目录下创建一个 `.env` 文件，填入你的 Token 和配置：

```env
# 必填：客户端同步密钥（最少 8 位）
SYNC_TOKEN="你的_SYNC_TOKEN"

# 选填：网页看板的访问密钥
DASHBOARD_TOKEN="你的_DASHBOARD_TOKEN"

# 选填：服务运行端口（默认 3000）
PORT=3000

# 选填：SQLite 数据库保存路径（默认在当前目录生成 folia-sync.db）
DB_PATH="./folia-sync.db"
```

### 2. 安装并启动

```bash
cd sync-server
npm install
npm run start:node
```

你可以使用 PM2 或 Docker 来进行持久化管理。

---

## 客户端接入与 API

Folia 客户端的“存储设置”使用 `workerBaseUrl` 和 `SYNC_TOKEN` 连接服务端。地址填写服务根地址，例如：

```text
https://folia-sync.example.workers.dev
http://127.0.0.1:13000
```

`SYNC_TOKEN` 通过 `Authorization: Bearer <SYNC_TOKEN>` 发送。除 `GET /health` 外，API 均需要鉴权；根路径 `/?token=<DASHBOARD_TOKEN>` 是只读网页看板，不是客户端 API。

当前 API：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/health` | 连通性和 schema 版本检查 |
| `GET` | `/state` | 读取设置/主题更新时间和主题数量 |
| `GET` / `PUT` | `/settings` | 读取或按时间戳更新视觉设置快照 |
| `GET` | `/themes/manifest` | 读取 256 个主题 bucket 摘要 |
| `POST` | `/themes/get` | 按稳定 fingerprint 读取主题 |
| `POST` | `/themes/put` | 批量写入主题，旧时间戳不会覆盖新记录 |
| `POST` | `/themes/bucket` | 按 bucket 拉取主题，用于增量同步 |
| `POST` | `/themes/list` | 分页读取完整主题库，用于导出 |

客户端是本地优先的：AI 主题和主题同步 registry 保存在本机 IndexedDB，启动时会自动做主题同步；视觉设置的拉取/推送、完整 sync library 的 zip 导入导出由存储设置页面或命令面板触发。主题 registry 从旧 localStorage 迁移到 IndexedDB 时会执行一次性兼容迁移。

服务端实现位于 `src/app.ts`，Node 入口位于 `src/node.ts`，Cloudflare 入口位于 `src/cloudflare.ts`；`src/d1-emulator.ts` 为 Node 环境提供 D1 兼容实现。三种部署方式共用同一套路由和 D1/SQLite 兼容的数据访问模型。Cloudflare 配置模板是 `wrangler.toml`，安装脚本生成的 `wrangler.local.toml` 不应提交。

实现定位：

- `src/app.ts`：Hono 路由、Bearer/dashboard 鉴权、schema 版本、设置和主题同步 API。
- `src/node.ts`：Node server 与 SQLite 启动入口。
- `src/cloudflare.ts`：Worker/D1 适配入口。
- `src/d1-emulator.ts`：本地 Node 对 D1 风格存储的兼容层。
- `install.sh` / `install.ps1`：Node、Docker、Cloudflare 三种部署菜单。

当前协议约束：schema version 为 `1`，主题 manifest 固定为 `256` 个 bucket；主题批量写入上限为 `500`，bucket 请求最多 `32` 个，完整主题 list 最多 `1000` 条。修改这些限制或路由时必须同步客户端 `src/services/sync/*` 和本 README。

---

## 🖥 网页看板与跨端配置

如果你在部署时配置了 `DASHBOARD_TOKEN`，你可以通过浏览器访问隐藏看板：

**访问地址**: `http://你的服务域名/?token=你的_DASHBOARD_TOKEN`

如果 Token 正确，你将看到一个极简的状态看板，展示当前数据库中存储的主题数量和最近更新时间。此页面仅作信息展示，无任何敏感交互。
