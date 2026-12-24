# Web Tracking 后端（v1：鉴权与会话）

第一版 Go 后端，负责账号注册 / 登录、会话管理、受信设备免密切换、公开用户信息与头像文件服务。定位为**个人 / 家庭内网部署**，前端与后端通过同一个 Nginx 端口（3000）同源访问。

## 1. 架构

```text
浏览器
  │  http://<host>:3000  （同源，仅暴露 web 容器的 80 端口）
  ▼
┌───────────────────────────── web-tracking（nginx）─────────────────────────────┐
│  /            → /usr/share/nginx/html 静态前端（SPA try_files 回退）            │
│  /api/        → proxy_pass http://api:8080（保留 /api/... 路径，client_max_body_size 2m）│
└───────────────────────────────────────┬────────────────────────────────────────┘
                                        │ compose 内网 web-tracking_default
                                        ▼
┌─────────────────────── web-tracking-api（Go 1.23 + chi，:8080）───────────────────────┐
│  chi 中间件：RequestID → RealIP → Logger → Recoverer → 安全头 → CSRF 校验              │
│  路由：/api/health、/api/auth/*、/api/users*、/api/avatars/{file}                        │
│  鉴权：requireSession（Cookie → sessions 表 → 未过期校验 → last_seen / 滑动续期）        │
│  存储：modernc.org/sqlite（纯 Go，免 CGO）                                               │
│        /data/web-tracking.db（WAL） + /data/avatars/{userId}.{ext}                       │
└──────────────────────────────────────────────────────────────────────────────────────┘
                                        │
                                        ▼
                        具名数据卷 web-tracking-data（挂载到 /data）
```

- 技术选型：Go 1.23、[`github.com/go-chi/chi/v5`](https://github.com/go-chi/chi) v5.2.3、`modernc.org/sqlite` v1.39.0（纯 Go SQLite，`CGO_ENABLED=0` 静态编译）、`golang.org/x/crypto/argon2` v0.41.0。
- 依赖版本特意固定在仍支持 Go 1.23 的版本（更新的 `modernc.org/sqlite` / `x/crypto` / `chi` 已要求 Go 1.24+），Docker 构建镜像为 `golang:1.23-alpine`。
- 后端容器以 `nobody`（uid 65534）运行，不暴露到局域网；`docker-compose.yml` 仅把 `127.0.0.1:8081 -> 8080` 绑定在宿主机回环地址上，便于本机 curl 调试。局域网访问统一走 `web-tracking` 容器的 3000 端口。
- 后端目录结构：

```text
api/
├── main.go        # 入口、路由注册、优雅退出、后台过期清理
├── config.go      # 环境变量配置
├── db.go          # SQLite 连接、建表、数据访问（用户 / 会话 / 设备）
├── auth.go        # 随机 token、Argon2id 哈希与校验、内存登录限速器
├── middleware.go  # CSRF、requireSession、Cookie 读写、JSON 辅助
├── handlers.go    # 各接口 handler、头像校验与存储、受信设备签发
├── go.mod / go.sum
└── Dockerfile     # 多阶段构建：golang:1.23-alpine → alpine:3.20
```

## 2. 数据存储与表结构

- 数据目录由 `WT_DATA_DIR` 指定（默认 `/data`，compose 中挂载具名卷 `web-tracking-data`）。
- SQLite 文件：`$WT_DATA_DIR/web-tracking.db`；头像目录：`$WT_DATA_DIR/avatars/`。
- DSN 通过 `_pragma` 参数启用：`journal_mode(WAL)`、`busy_timeout(5000)`、`foreign_keys(1)`、`synchronous(NORMAL)`。进程内设置 `SetMaxOpenConns(1)`（个人部署并发极低，单连接可彻底避免 `SQLITE_BUSY` 并保证 PRAGMA 设置一致）。
- 启动时执行幂等 `CREATE TABLE IF NOT EXISTS` 自动建表；所有时间字段为 **Unix 秒（INTEGER）**。

```sql
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    UNIQUE NOT NULL,
    password_hash TEXT    NOT NULL,          -- Argon2id PHC 字符串
    avatar_path   TEXT,                      -- 头像文件名，如 "1.png"；无头像为 NULL
    created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id           TEXT    PRIMARY KEY,        -- wt_session token（32 字节随机数的 base64url）
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id    TEXT    NOT NULL,           -- 创建该会话所用的设备 token
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS devices (
    id         TEXT    PRIMARY KEY,          -- wt_device token（即受信设备 id）
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_expires_at ON devices(expires_at);
```

| 表 | 用途 | 关键约定 |
| --- | --- | --- |
| `users` | 账号 | 用户名去首尾空格后**精确、区分大小写**唯一；密码只存 Argon2id 哈希；头像只存文件名，完整路径由 `WT_DATA_DIR/avatars` 拼接 |
| `sessions` | 登录会话 | 每个 session token 一行；`last_seen_at` 每次带会话请求都更新；过期记录由后台每小时清理，过期会话访问时也会立即删除 |
| `devices` | 受信设备 | 任意一次密码登录 / 注册成功即插入或续期；免密切换时校验其存在且未过期 |

> 第一版将 session / device token 明文作为主键存入 SQLite（便于按 token 直查）。数据库文件本身只保存在服务端数据卷内；若未来有更高安全要求，可改为仅存 token 的 SHA-256 摘要。

## 3. 鉴权与会话策略

### 3.1 密码哈希

- 算法 Argon2id，参数：`time=3`、`memory=64*1024 KiB (64MB)`、`threads=2`、`keylen=32`、随机盐 16 字节。
- 存储格式（PHC）：`$argon2id$v=19$m=65536,t=3,p=2$<salt>$<hash>`（标准 base64 无填充）。
- 校验时从哈希串解析参数重新计算并做常量时间比较；未来提高参数后旧哈希仍可验证。
- 登录时若用户不存在，也会对一个预生成的 dummy 哈希执行一次同等代价的 Argon2id 计算，避免通过响应耗时枚举用户名。

### 3.2 Cookie 一览

| Cookie | 内容 | 属性 | 有效期 |
| --- | --- | --- | --- |
| `wt_session` | 会话 token（32 字节随机 → base64url，43 字符） | `HttpOnly; SameSite=Lax; Path=/`，`Secure` 由 `WT_SECURE_COOKIES` 决定（默认关） | `Max-Age=7776000`（90 天），滑动续期时重发 |
| `wt_device` | 设备 token（同样 32 字节随机 → base64url） | `HttpOnly; SameSite=Lax; Path=/`，`Secure` 同上 | `Max-Age=31536000`（365 天），每次密码登录成功重发/续期 |

- 退出登录只清除 `wt_session` 并删除对应 session 行；`wt_device` 保留（受信设备不因退出而失效）。
- 会话失效（数据库无记录或已过期）时，响应 401 并同时下发清除 `wt_session` 的 `Set-Cookie`。

### 3.3 会话生命周期（90 天滑动续期）

1. **创建**：注册成功、密码登录成功、受信设备 switch 成功都会生成新的 32 字节随机 token，写入 `sessions`（`created_at = last_seen_at = now`，`expires_at = now + 90 天`），并下发 `wt_session`。
2. **每次带会话的请求**（`requireSession`，覆盖 `/api/auth/me`、`/api/auth/logout`、`/api/auth/switch`）：
   - 读取 Cookie → JOIN 查询 `sessions` 与 `users`；无记录或 `expires_at <= now` → 401 `Not authenticated`（过期记录顺手删除）。
   - 更新 `last_seen_at = now`。
   - 若剩余寿命 `< 30 天`（`expires_at - now < 30 天`），把 `expires_at` 顺延为 `now + 90 天`，并**重发** `wt_session` Cookie（新的 `Max-Age=7776000`）。剩余寿命 ≥30 天时不重发 Cookie、不顺延。
3. **清理**：后台协程每小时删除 `expires_at <= now` 的 sessions 与 devices；进程重启不影响已持久化的会话。

### 3.4 受信设备与免密切换（365 天）

- **签发 / 续期**：注册成功或密码登录成功时：
  - 请求携带的 `wt_device` 在 `devices` 表中存在且未过期 → 沿用原 token，把 `expires_at` 续期为 `now + 365 天`，并重发 `wt_device` Cookie；
  - 否则（无 Cookie、无效或已过期）→ 生成新 token 写入 `devices`，下发新的 `wt_device`（365 天）。已过期的旧记录会被删除。
- **免密切换** `POST /api/auth/switch`：
  - 需要**有效会话**（`requireSession`，否则 401）**且**携带有效 `wt_device`（否则 403 `Device not trusted`）。
  - 目标用户存在（否则 404 `User not found`）时，直接为该用户新建一个 90 天会话并下发 `wt_session`，无需密码；`wt_device` 保持不变。原会话不会被删除，只是浏览器 Cookie 被新会话覆盖。
  - 这是用户明确选择的策略：个人 / 家庭内网的受信设备上，所有账号可免密切换。
- **关闭开关**：`WT_TRUSTED_SWITCH=off` 时，`/api/auth/switch` 返回 403 `Trusted switch is disabled`（密码登录/注册仍会维护 `wt_device`，只是不再允许免密切换）。

### 3.5 登录限速

- 内存中按**去空格后的用户名**记录失败时间戳（`loginLimiter`，`sync.Mutex` 保护）。
- 滑动窗口 15 分钟：窗口内失败次数 `>= 5` 时，该用户名后续登录直接返回 `429`、`{"error":"Too many attempts, try again later"}`，并带 `Retry-After: 900`；被限速期间即使密码正确也不放行。
- 触发限速后不再累计失败时间；15 分钟窗口滑过（最早失败记录过期）后自动恢复。登录成功会清空该用户名的失败记录。
- 用户名不存在与密码错误都计为失败。超过 10000 个 key 时顺带清理全表过期条目，避免随机用户名撑爆内存。**限制**：计数只存在内存，容器重启后清零（后续规划持久化到 SQLite）。

### 3.6 CSRF 轻量防护

- Cookie 层：`SameSite=Lax` + `HttpOnly`，跨站 POST 不会自动携带 Cookie。
- 中间件层（`csrfMiddleware`，全局作用于 `/api` 下的 `POST/PUT/PATCH/DELETE`）：若请求带 `Origin`（否则取 `Referer`），解析其主机名并与请求 `Host` 的主机名比较；不一致（含 `Origin: null` 等无法解析来源）→ 403 `Cross-origin request forbidden`；两个头都不存在（如 curl）则放行。
- **只比较主机名、忽略端口**：`nginx.conf` 按定稿使用 `proxy_set_header Host $host`，该变量不带端口（`localhost:3000` → `localhost`），而浏览器 `Origin` 带端口（`http://localhost:3000`）。若比较完整 `host:port` 会误拒所有经 Nginx 的同源 POST。跨站攻击者无法把自己的页面挂到同一主机名上，且 SameSite=Lax 已阻断跨站 Cookie，因此按主机名比较在本部署下足够。
- 未启用 CORS 响应头，浏览器跨源读取响应同样被同源策略阻断。

## 4. 接口文档

- 基础路径：`/api`；经 Nginx 访问为 `http://localhost:3000/api/...`，本机调试可直连 `http://localhost:8081/api/...`。
- 除注册（`multipart/form-data`）外，请求与响应均为 JSON（UTF-8）。
- 错误响应统一为 `{"error": "..."}`。
- 用户对象：`{"username": "alice", "avatarUrl": "/api/avatars/1.png"}`；未上传头像时 `avatarUrl` 为 `null`。
- 字段规则：用户名提交时去除首尾空格（最大 100 字符），区分大小写精确匹配；密码原样使用（最大 1024 字节，无最小长度限制，仅要求非空）。

### 4.1 `GET /api/health`

无需鉴权。返回 `200 {"ok":true}`。供 Docker healthcheck 与运维探活使用。

```bash
curl http://localhost:8081/api/health
```

### 4.2 `POST /api/auth/register`

无需鉴权。`multipart/form-data`：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `username` | 是 | 去首尾空格后非空；已存在返回 409 |
| `password` | 是 | 非空 |
| `avatar` | 否 | 图片文件，≤ 1.5MB（1,572,864 字节），仅接受 JPEG / PNG / GIF / WebP，服务端按**文件魔数**识别，不信任客户端声明的 Content-Type；不支持 SVG |

- 成功：`201`，返回 `{username, avatarUrl}`，同时下发 `wt_session`（90 天）与 `wt_device`（365 天，续期或新建）Cookie。
- 头像保存为 `$WT_DATA_DIR/avatars/{userId}.{ext}`（`ext` 为 `jpg/png/gif/webp`），数据库 `avatar_path` 存文件名；写文件采用「临时文件 + rename」原子写入，失败时回滚事务并清理文件。

| 状态 | 场景 / `error` |
| --- | --- |
| 400 | `Invalid multipart form`、`Username is required`、`Username is too long`、`Password is required`、`Password is too long`、`Failed to read avatar`、`Avatar file is empty`、`Unsupported image type (allowed: JPEG, PNG, GIF, WebP)`、`Invalid avatar upload` |
| 409 | `Username already exists` |
| 413 | `Avatar too large (max 1.5MB)`（请求体超过上限或头像文件超过 1.5MB） |

```bash
# 带 PNG 头像
curl -i -c cookies.txt -X POST http://localhost:8081/api/auth/register \
  -F username=alice -F password=secret123 -F 'avatar=@avatar.png;type=image/png'

# 不带头像
curl -i -c cookies.txt -X POST http://localhost:8081/api/auth/register \
  -F username=bob -F password=bobpass
```

### 4.3 `POST /api/auth/login`

无需鉴权。JSON：`{"username": "...", "password": "..."}`。

- 成功：`200`，返回 `{username, avatarUrl}`；下发新的 `wt_session`，并续期（沿用原 token）或新发 `wt_device`；清空该用户名的失败计数。
- 失败：`401 {"error":"Incorrect username or password"}`（用户不存在与密码错误不区分）；记录一次失败。窗口内失败 ≥5 次后先返回 `429`。
- 缺少字段 / JSON 非法：`400`（`Username and password are required` / `Invalid request body`）。

```bash
curl -i -c cookies.txt -X POST http://localhost:8081/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"alice","password":"secret123"}'
```

### 4.4 `POST /api/auth/logout`

需要有效会话（`wt_session`）。删除当前 session 行，下发清除 `wt_session` 的 Cookie，返回 `204` 无响应体。`wt_device` 保留。无会话或会话过期：`401 {"error":"Not authenticated"}`。

```bash
curl -i -b cookies.txt -c cookies.txt -X POST http://localhost:8081/api/auth/logout
```

### 4.5 `GET /api/auth/me`

需要有效会话。返回 `200 {username, avatarUrl}`；未登录 / 会话过期 / 会话已删除：`401 {"error":"Not authenticated"}`。每次调用都会更新 `last_seen_at`，必要时触发滑动续期并重发 `wt_session`。

```bash
curl -b cookies.txt http://localhost:8081/api/auth/me
```

### 4.6 `POST /api/auth/switch`

需要有效会话（否则 401 `Not authenticated`）**以及**有效 `wt_device`。JSON：`{"username": "目标用户名"}`。

- 成功：`200 {username, avatarUrl}`，为目标用户新建 90 天会话并下发 `wt_session`；`wt_device` 不变。
- 开关关闭（`WT_TRUSTED_SWITCH=off`）：`403 {"error":"Trusted switch is disabled"}`。
- 无 `wt_device` Cookie、设备不存在或已过期：`403 {"error":"Device not trusted"}`。
- 目标用户不存在：`404 {"error":"User not found"}`。
- JSON 非法 / 用户名为空：`400`。

```bash
# 已登录 alice 且处于受信设备，直接切到 bob
curl -i -b cookies.txt -c cookies.txt -X POST http://localhost:8081/api/auth/switch \
  -H 'Content-Type: application/json' -d '{"username":"bob"}'
curl -b cookies.txt http://localhost:8081/api/auth/me   # => {"username":"bob",...}
```

### 4.7 `GET /api/users`

无需鉴权。按注册顺序返回全部用户公开信息：`200 [{"username","avatarUrl"}, ...]`（无用户时为 `[]`）。用于切换用户列表与登录页头像联动。

```bash
curl http://localhost:8081/api/users
```

### 4.8 `GET /api/users/{name}`

无需鉴权。按用户名精确查询单个用户公开信息：`200 {username, avatarUrl}`；不存在：`404 {"error":"User not found"}`。

```bash
curl http://localhost:8081/api/users/alice
```

### 4.9 `GET /api/avatars/{file}`

无需鉴权。`{file}` 必须匹配 `^[0-9]+\.[a-z0-9]+$`（如 `1.png`），否则 404，避免路径穿越。响应显式设置 `Content-Type`（`image/jpeg`、`image/png`、`image/gif`、`image/webp`）与 `Cache-Control: public, max-age=31536000, immutable`（一年强缓存），并带 `X-Content-Type-Options: nosniff`；不存在返回 `404 {"error":"Avatar not found"}`。

```bash
curl -I http://localhost:8081/api/avatars/1.png
```

### 4.10 错误码汇总

| 状态码 | 说明 |
| --- | --- |
| 400 | 请求格式 / 字段 / 图片校验失败 |
| 401 | 登录凭据错误（`Incorrect username or password`）或未认证（`Not authenticated`） |
| 403 | CSRF 来源不符（`Cross-origin request forbidden`）、设备不受信（`Device not trusted`）、免密切换已关闭（`Trusted switch is disabled`） |
| 404 | 用户、头像或路由不存在（`User not found` / `Avatar not found` / `Not found`） |
| 405 | 方法不允许（`Method not allowed`） |
| 409 | 注册用户名冲突（`Username already exists`） |
| 413 | 头像或请求体过大（`Avatar too large (max 1.5MB)`） |
| 429 | 登录失败次数过多（`Too many attempts, try again later`，带 `Retry-After: 900`） |
| 500 | 服务端内部错误（`Internal server error`，详情只写入容器日志） |

## 5. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WT_DATA_DIR` | `/data` | 数据根目录；SQLite 为 `{WT_DATA_DIR}/web-tracking.db`，头像为 `{WT_DATA_DIR}/avatars/`；docker-compose 中为 `/data` |
| `WT_LISTEN_ADDR` | `:8080` | HTTP 监听地址（容器内一般无需修改） |
| `WT_SECURE_COOKIES` | `off` | `on/1/true/yes` 时 `wt_session`、`wt_device` 均带 `Secure`；HTTPS 部署时开启，纯 HTTP 内网访问保持关闭 |
| `WT_TRUSTED_SWITCH` | `on` | `off/0/false/no` 时禁用受信设备免密切换（`/api/auth/switch` 返回 403）；默认开启以符合“个人/家庭内网全设备免密”的定稿策略 |

docker-compose 中 `api` 服务已显式写出 `WT_DATA_DIR=/data`、`WT_SECURE_COOKIES=off`、`WT_TRUSTED_SWITCH=on`，按部署需要修改即可。

## 6. Docker 与运行

- `api/Dockerfile` 多阶段构建：
  - 构建阶段：`docker.m.daocloud.io/library/golang:1.23-alpine`，`GOPROXY=https://goproxy.cn,direct`、`GOSUMDB=sum.golang.google.cn`、`GOTOOLCHAIN=local`、`CGO_ENABLED=0`；先 `COPY go.mod go.sum` + `go mod download`，再 `COPY` 源码，`go build -trimpath -ldflags="-s -w" -o /out/server .`。
  - 运行阶段：`docker.m.daocloud.io/library/alpine:3.20`，创建 `/data/avatars` 并 `chown nobody:nobody`，以 `USER nobody` 运行，`EXPOSE 8080`。
- `docker-compose.yml`：
  - `api`：`build: ./api`、`container_name: web-tracking-api`、卷 `web-tracking-data:/data`、`restart: unless-stopped`、`ports: 127.0.0.1:8081:8080`（仅宿主机回环，供调试；不暴露给局域网）、healthcheck 使用 alpine 自带 busybox `wget -q -O /dev/null http://127.0.0.1:8080/api/health`（30s 间隔，5s 超时，3 次重试，5s 启动宽限）。
  - `web-tracking`：新增 `depends_on: api: condition: service_healthy`，即 API 健康后才启动 Nginx 容器；`nginx.conf` 中 `location /api/` 反代到 `http://api:8080`，并设置 `client_max_body_size 2m`（Nginx 默认 1m 会误拦 1.5MB 头像上传）。
  - 具名卷：`web-tracking-data`（实际名称默认为 `web-tracking_web-tracking-data`）。`docker compose down` 不会删除该卷。

```bash
# 构建并启动
docker compose up -d --build

# 本机验证
curl http://localhost:8081/api/health          # 直连 api（回环端口）
curl http://localhost:3000/api/health          # 经 nginx 反代
docker compose ps                              # api 应为 healthy
docker compose logs -f api
```

## 7. 安全说明

- **部署定位**：个人 / 家庭内网使用。`/api/users`、`/api/users/{name}` 公开列出用户名与头像，登录接口区分 409（注册重名）与 401；这些是登录页头像联动与切换用户功能所需的公开信息，请勿在不可信的多租户环境直接使用。
- **免密切换风险**：任何获得某一受信设备 `wt_device` Cookie（或能物理/远程操作已登录过该站点的浏览器）的人，都可以无需密码切换到任意账号。当前没有 PIN 码。
- **公网暴露建议**：
  1. 通过支持 HTTPS 的反向代理（Caddy / Traefik / Nginx + 证书）终止 TLS，并设置 `WT_SECURE_COOKIES=on`；
  2. 设置 `WT_TRUSTED_SWITCH=off` 关闭免密切换（公网场景可进一步考虑加 PIN / 二次验证，目前仅预留开关，未实现 PIN）；
  3. 增加访问控制（VPN、IP 白名单、Basic Auth 等）。
- 密码使用 Argon2id（参数见 3.1）；登录失败返回统一 401 并对不存在用户执行 dummy 哈希，降低用户名枚举与时序泄漏。
- 头像仅允许 JPEG / PNG / GIF / WebP 魔数匹配的文件，拒绝 SVG / HTML 等可执行内容；文件名只允许 `{数字}.{扩展名}`，防路径穿越；响应带 `nosniff`。
- 头像上传大小限制在 Go 侧（1.5MB）与 Nginx 侧（2m 请求体）双重约束；请求体超 2MB 时由 Nginx 直接返回 413（HTML，非 JSON）。
- 会话 / 设备 token 为 256 bit 随机数，`HttpOnly` + `SameSite=Lax`，HTTPS 下开启 `Secure`；token 明文存于 SQLite 数据卷，需保护好宿主机与备份文件。
- 登录限速仅按用户名维度、存于内存：不防分布式暴力破解，重启后清零；内网场景下可接受。
- 管理接口无 CORS 头，仅同源可用；所有状态变更请求做 Origin/Referer 主机名比对（见 3.6）。
- 示例账号、验证用测试数据不应保留在生产数据卷中。

## 8. 后续规划

1. **Trackers API**：追踪项 / 记录 CRUD、统计聚合接口与对应数据表迁移。
2. **限速持久化**：把登录失败计数落入 SQLite（或统一网关限速），并补充按 IP 维度限速、滑动窗口清理。
3. **头像处理**：服务端压缩、居中裁切、生成缩略图 / WebP，避免前端加载原图；头像更新接口与缓存失效策略（当前头像文件名固定为 `{userId}.{ext}` 且一年强缓存，更换头像需换扩展名或加版本参数）。
4. **受信设备管理**：设备列表、命名、单独吊销、退出全部设备；`wt_device` 与 `sessions` 管理界面。
5. **公网加固**：切换用户 PIN 码 / 二次验证；会话与设备 token 改为只存哈希；可选的 CSRF token；HTTPS 配置模板。
6. **测试与工程化**：Go 单元测试与 httptest 接口测试、前端 E2E、数据库迁移版本管理（当前为启动时 `CREATE TABLE IF NOT EXISTS`）；如需多实例部署可迁移到 PostgreSQL。
