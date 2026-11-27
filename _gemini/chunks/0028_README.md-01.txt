# QQ 音乐 API 服务（`qq-api`）

`qq-api` 是 Web 堆栈里的 QQ 音乐后端，提供搜索、歌词、专辑、歌手、微信扫码和 QQ 扫码登录，以及登录后的账号歌单、我喜欢、收藏的专辑与播放链接。

本文只说明 Docker 镜像、常驻 Node 服务、卷和状态文件。Vercel、Cloudflare、Durable Object 与面向普通用户的完整步骤见 [QQ 音乐部署指南](../../../docs/qq-music-deployment.md)。

服务本体来自 npm 包，本目录只有一份锁定版本的 `package.json` 与 `package-lock.json`，与 `netease-api`、`kugou-api` 的做法一致，仓库里不放任何后端源码。

| 项 | 内容 |
| --- | --- |
| npm 包 | [`@yakult-green-tea/qq-music-api`](https://www.npmjs.com/package/@yakult-green-tea/qq-music-api) |
| 版本 | `3.1.4`，锁定在 [`package.json`](./package.json) 与 `package-lock.json` |
| 原始上游 | [Rain120/qq-music-api](https://github.com/Rain120/qq-music-api)，作者 Rain120 |
| 许可证 | MIT；全文随包安装在 `node_modules/@yakult-green-tea/qq-music-api/LICENSE` |
| 镜像定义 | [`images/qq-api.Dockerfile`](../images/qq-api.Dockerfile) |
| 启动入口 | `dist/src/app.js`（包的 `main`），Koa 服务 |
| Node 要求 | `>=20`；镜像用 `node:24-alpine` |

该包是上游的 fork，相对上游增加了微信扫码和 QQ 扫码登录、二维码会话的取消与抢占、账号歌单 / 我喜欢 / 收藏的专辑等接口，并把编译产物发布成可直接 `require()` 的 npm 包。完整差异见包自带 README 的「关于本 fork」一节。

后端改动应先在 `qq-music-api` 仓库完成并发布新版本，再回到本目录升级版本号并重新生成 lockfile。

## 部署方式

### Docker Compose（本仓库堆栈）

`qq-api` 已经写在 [`compose.yaml`](../compose.yaml) 里，随整套堆栈启动，不需要额外配置：

```bash
docker compose up -d --wait
docker compose ps qq-api
```

镜像内监听 `3000`，不发布宿主机端口，只经 gateway 的 `/qq/` 前缀暴露。健康检查打的是容器内的 `/login/status`，从外部验证用：

```bash
curl http://127.0.0.1:18080/qq/login/status
```

本地构建镜像见 [`../README.md`](../README.md) 的「本地镜像验证」一节。

### 独立 Docker

只想要这个 API、不需要 Folia 其余服务时，可以单独构建并运行。构建上下文是仓库根目录：

```bash
docker build -f deploy/docker/images/qq-api.Dockerfile -t folia-qq-api:local .

docker run -d --name qq-api \
  -p 3200:3000 \
  -v qq-api-state:/app/.auth-state \
  folia-qq-api:local

curl http://127.0.0.1:3200/login/status
```

### 裸 Node（VPS / NAS）

不使用 Docker 时直接装包运行，同样只需要一个常驻 Node 进程：

```bash
mkdir qq-api && cd qq-api
npm init -y
npm i @yakult-green-tea/qq-music-api

PORT=3200 \
  QQ_AUTH_STATE_PATH=./.auth-state/qq-device.json \
  QQ_AUTH_SESSION_PATH=./.auth-state/qq-session.enc \
  QQ_SESSION_SECRET='<至少 32 字节的随机密钥>' \
  node node_modules/@yakult-green-tea/qq-music-api/dist/src/app.js
```

该包在被 `require()` 时就会 `app.listen()`，并导出 http server 句柄 `server`。嵌入到其他 Node 进程时应等 `listening` 事件确认端口绑定成功、挂 `error` 监听避免绑定失败变成未处理异常，退出时主动 `close()`；因为 `require` 有模块缓存，同一进程内只应该 `require()` 一次。Electron 版走的正是这条路径（见 [`electron/qqApiStartup.cjs`](../../../electron/qqApiStartup.cjs)），端口动态分配，装置状态写在 `userData/qq-auth-state/qq-device.json`。

### Web 版接法

把 `VITE_QQ_API_BASE` 指向你的实例，然后重启 Vite 或重新构建前端：

```env
VITE_QQ_API_BASE=http://localhost:3200
```

该变量留空时 QQ 入口仍然可见但不可用。经 gateway 部署时前端已经通过同源的 `/qq/` 访问，不需要设置这个变量。

## 环境变量

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PORT` | `3200`（镜像内设为 `3000`） | HTTP 监听端口 |
| `QQ_AUTH_STATE_PATH` | 相对工作目录的 `.auth-state/qq-device.json` | 装置标识的持久化路径；设为 `memory` 则完全不落盘 |
| `QQ_AUTH_SESSION_PATH` | 未设置 | 加密登录态文件路径；必须与 `QQ_SESSION_SECRET` 同时设置 |
| `QQ_SESSION_SECRET` | 未设置 | 登录态加密密钥；至少使用 32 字节随机值，不得提交到仓库或写进镜像 |
| `QQ_ENABLE_UPDATE_CHECK` | 未设置 | 设为 `true` 时启动会向 npm registry 查询新版本；默认不查 |
| `QQ_DISABLE_UPDATE_CHECK` | 未设置 | 设为 `true` 强制关闭版本检查，优先级高于上一项 |
| `AUTO_OPEN_EXPLORER` | 未设置 | 设为 `true` 时启动自动打开内置 API Explorer；存在 `CI` 环境变量时永不打开 |
| `LOG_LEVEL` | `info` | 日志级别 |

版本检查默认关闭：这个包会被当作依赖 `require()` 进宿主进程（Docker 镜像、Electron 主进程），在 import 期 spawn `npm` 是不受欢迎的副作用。已经在部署里写了 `QQ_DISABLE_UPDATE_CHECK=true` 的不必改，它仍然有效。

## 装置状态与登录态持久化

QQ 扫码协议要求 QIMEI 引导和后续调用跑在同一个稳定的装置身份上，因此该身份需要跨进程重启保留。

Compose 里它挂在具名卷 `qq-api-state` 上（容器内 `/app/.auth-state/qq-device.json`，文件权限 `0600`）。该文件**只存 Android device 识别值，不含 `musickey`、MQTT token 或任何账号凭证**；写入失败时上游代码会降级成进程内状态而不阻断登录。

3.0.0 起还可以把登录态加密写入同一个卷。默认配置保持内存模式；要跨容器重启恢复登录，在 `deploy/docker/.env` 同时填写：

```env
QQ_AUTH_SESSION_PATH=/app/.auth-state/qq-session.enc
QQ_SESSION_SECRET=<至少 32 字节的随机密钥>
```

可用 `openssl rand -base64 32` 生成密钥。服务使用 HKDF-SHA256 与 AES-256-GCM 加密会话文件，并以临时文件加原子替换写入。不要轮换或丢失密钥；旧文件无法用新密钥解开，但服务仍会允许用户重新扫码并写入新会话。

需要更换装置身份时删除该卷：

```bash
docker compose down
docker volume rm folia_qq-api-state
