docker compose up -d --wait
```

二维码扫码过程仍只存在于当前进程中，重启后需要重新开始尚未完成的扫码。已确认的登录态在启用上述两个变量后可以恢复；未启用时仍会在重启后清除。

## Serverless 支持情况

**从 `@yakult-green-tea/qq-music-api` 3.0.0 起，Cloudflare Workers 与 Vercel 都可以用，不再需要常驻 Node 进程。** 本仓库已经内置两个平台的入口（`worker/qq.ts` / `api-ts/qq.ts`），部署时不需要自己写路由。

该包的 `./serverless` 导出提供 Web 标准的 `handleRequest(request, env)`，运行时不含 Koa、不含长连线、不含文件系统依赖，覆盖 Folia 使用的登录、用户集合、播放、歌单、歌曲、专辑和歌手路由，并用加密 sealed token 在请求之间携带登录态——服务端不保存任何凭证。

### 怎么配

| 平台 | 要做的事 |
| --- | --- |
| Cloudflare | 把 `QQ_SESSION_SECRET` 设成 Worker secret（`wrangler secret put QQ_SESSION_SECRET`）。路由已由 `wrangler.jsonc` 的 `run_worker_first: ["/api/*"]` 覆盖 |
| Vercel | 在项目环境变量里加 `QQ_SESSION_SECRET`。路由已由仓库根的 `vercel.json` rewrite 覆盖 |
| 两者共同 | 前端 `VITE_QQ_API_BASE` 填 `/api/qq` |

`QQ_SESSION_SECRET` 用一段足够长的随机字符串，例如 `openssl rand -base64 32`。可选的 `QQ_SESSION_SECRET_PREVIOUS` 只用于验证旧令牌，轮换 secret 时填上它可以避免把所有人一次性登出。

两个变量都是服务端密钥，**不加 `VITE_` 前缀**——加了会被编进前端资产。改动其中任何一个都要重新部署才生效。

### QQ 扫码登录（Cloudflare，可选）

默认的 serverless 部署只有微信扫码登录方式。QQ 扫码走 MQTT over WebSocket，CONNECT 请求的是 clean session、订阅是 unicast，断连期间上游既不保留也不补送，一次 request-scoped 的调用握不住这条连接。

Cloudflare 上可以用 Durable Object 补上它——DO 能跨调用持有那条连接。**这是可选的，要自己加绑定**：仓库里的 `wrangler.jsonc` 刻意不带它，因为那个文件是 README 上「Deploy to Cloudflare」按钮消费的，DO migration 一旦入库就会套用到每一个点按钮的人，而且 migration 有黏性（日后想去掉还得再写一条 delete migration）。

想要这条通道，在 `wrangler.jsonc` 里加上这两段再部署：

```jsonc
  "durable_objects": {
    "bindings": [{ "name": "QQ_QR_CHANNEL", "class_name": "QqQrChannel" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["QqQrChannel"] }]
```

绑定名必须是 `QQ_QR_CHANNEL`，类名必须是 `QqQrChannel`（`worker/index.ts` 导出的就是它）。加完之后 `GET /login/channels` 会宣告 `["qq", "wechat"]`，前端自动显示通道选择器；没加就还是只有微信——**这是能力声明，不是错误**，两种情况都不会报错。

几件需要知道的事：

- **DO 里不存凭证。** 它只搬运登录阶段的暂态：`qrcodeID`、二维码图，以及到目前为止收到的 MQTT 事件。凭证交换在请求侧完成，登录态仍旧封在 sealed token 里。
- **按 wall-clock 计费。** 出向 WebSocket 不支持 hibernation，二维码活着的时候（最多 3 分钟）DO 一直算在线。单次登录上限约 23 GB-s，Workers 付费方案每月含 400,000 GB-s，个人部署基本可以忽略。取消扫码、二维码过期和登录完成都会立刻释放连接。
- **Vercel 上没有这个选项**，Vercel Functions 没有能跨调用持有长连接的原语。
- 二维码在两次轮询之间由 DO 持有，所以关掉登录弹窗时前端发出的取消请求是有意义的——它会真的把连接关掉。

### 与常驻 Node 形态的逐条差异

| | 常驻 Node / Docker / Electron | Serverless |
| --- | --- | --- |
| 登录方式 | QQ 扫码、微信扫码 | 微信扫码；Cloudflare 绑定 DO 后增加 QQ 扫码 |
| 登录态 | 服务端进程内持有，token 只是查找键 | 加密封装在 token 里，服务端不存 |
| 登出 | 服务端真正删除会话 | 只能由客户端丢弃 token，旧 token 在到期前仍有效 |
| 未登录播放 | 回退到匿名链接 | `/getMusicPlay` 直接回 `401` |
| 未设 secret | 不影响 | 登录路由回 `501`，曲库路由照常 |

`GET /login/channels` 会如实声明当前 runtime 支持哪些通道，前端据此决定是否显示通道选择器。

## 多实例部署

不要让多个常驻 Node 实例共用同一份装置或登录态文件。Compose 之外自行编排时，各实例应各自指定 `QQ_AUTH_STATE_PATH`、`QQ_AUTH_SESSION_PATH` 和存储卷。

二维码扫码过程只存在于发起它的进程：多实例前面有负载均衡时，整个扫码流程仍必须落在同一个实例上。文件仓库解决的是单实例跨重启恢复，不是多实例实时会话同步。

## 常见错误

| 状态码 | 含义 | 处理 |
| --- | --- | --- |
| `409` | 有一个二维码正在被手机确认中（已扫码 / 正在换取凭证），或对同一个 key 重复调用了 `/login/qr/create` | 等确认完成或超时；**没有被扫过的旧二维码不会 409**，会被新的登录请求直接接管 |
| `404` | 二维码会话不存在或已过期（`/login/qr/create`、`/login/qr/check`） | 重新调用 `/login/qr/key` 换一个 |
| `429` | 建立会话前的失败触发了指数退避 | 按响应里的 `Retry-After` 等待后重试 |
| `502` | 装置注册（QIMEI / GetSession）或二维码创建向上游失败 | 首次返回 502 并附 `Retry-After`，随后转为 429；属于预期的退避行为 |

`GET /login/qr/cancel?key=<key>` 是幂等的，未知或已过期的 key 同样返回 200：客户端在关闭登录弹窗时会直接发送取消而不等待结果，不应该因此收到需要处理的错误。已经确认成功的会话不会被取消掉，留给它自然过期，以免还在途中的轮询把一次成功的登录读成过期。

3.1.3 起，扫码失败响应包含失败阶段、原因和上游状态；本地退避 `429` 保留前一次失败摘要，不包含登录凭证或响应正文。Folia 把这些字段原样写进扫码时间线，QQ 登录弹窗在失败后给出自检结论与诊断报告。

3.1.4 起，`/getSongListDetail` 在请求带登录会话时，会用凭据重读匿名接口读不到（`code: 10`）的官方算法歌单（百万收藏、歌手漫游、新歌推荐等），回应形状不变；`/user/playlist` 给收藏歌单补上原封面，官方歌单改用第一首歌的专辑图。未登录时行为与之前相同。

排查时先看容器日志：

```bash
docker compose logs --tail=200 qq-api
```
