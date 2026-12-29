# Web Tracking

> **⚠️ 声明：本项目为 100% AI 生成内容。** 全部代码、文档与设计均由 AI（大语言模型）自动生成，未经过任何人工专业审查。本项目仅供个人自用与学习交流，**不提供任何质量、安全性或可维护性保证**，使用者需自行承担使用风险。

面向个人 / 家庭内网部署的日常打卡 Web 应用：React 前端 + Go 后端 + SQLite，Docker Compose 一键部署。账号、会话、受信设备与头像均已由真实后端持久化到服务端数据卷。

> **当前唯一遗留**：打卡（tracker）与每日次数数据目前仍保存在浏览器 `localStorage`（键名 `wt_trackers`，按用户名隔离），**更换浏览器或清除站点数据会丢失**；后端 trackers API 与数据表属于下一步规划。除此之外，登录、注册、会话与头像均为真实服务端存储。

## 功能

### 账号与鉴权（真实后端）

- **注册**：同一张卡片内切换，圆形头像（可选上传，≤ 1.5MB，仅 JPEG / PNG / GIF / WebP，按文件魔数校验）、用户名、设置密码、确认密码；提交 `multipart/form-data`，**注册成功即登录**（自动下发会话与设备 Cookie）。
- **登录**：用户名 + 密码；错误统一返回 401，同一用户名 15 分钟内失败 ≥ 5 次返回 429 限速（带 `Retry-After: 900`）。输入用户名时自动查询已注册用户头像用于识别（仅登录页显示，不提供上传；上传入口在注册页）。
- **登出**：删除服务端会话并清除 `wt_session` Cookie，保留受信设备 Cookie；即使后端登出失败，前端也回到登录画面。
- **会话恢复**：挂载时请求 `GET /api/auth/me`，刷新页面或重启容器不会掉登录；会话有效期 90 天，剩余不足 30 天时自动滑动续期并重发 Cookie。
- **受信设备免密切换**：`POST /api/auth/switch`；注册 / 密码登录成功会签发或续期 365 天 `wt_device` Cookie，受信设备上可直接切换到其他已存在用户而无需密码（`WT_TRUSTED_SWITCH=off` 可关闭）。
- **头像**：登录画面 / 头像菜单均从 `/api/avatars/{file}` 加载真实上传的头像；无头像时显示默认蓝色圆形 + 白色 person 图标。
- **表单与交互**：登录 / 注册以横向滑动 + 淡入淡出切换，字段下方显示红色校验提示，支持键盘操作与 `prefers-reduced-motion`。

后端接口、Cookie 策略、数据库表结构与错误码详见 [`docs/backend.md`](docs/backend.md)。

### 主应用（Tracker 工作台）

- **图标化侧边栏**（桌面端宽 60px）：
  - 每个 tracker 显示为带主题色的圆点 tab；悬停约 300ms 后在右侧显示名称提示卡片。
  - **右键 tab** 打开编辑弹层，可修改标题与颜色（保存后保留历史记录）。
  - 底部为新建（`+`）与 Manage 按钮；点击 Manage 进入管理模式：tab **抖动**、叠加删除徽标，整张卡片覆盖**全局灰暗遮罩**聚焦 tab，点击删除徽标（带移除动画）删除对应 tracker；再点对勾或按 Esc 退出。Manage 模式下不响应右键编辑与切换 tab。
- **新建 / 编辑气泡卡片**：点击侧边栏 `+` 或右键 tracker tab 时，在该按钮 / tab 旁边弹出与头像菜单同款的无遮罩卡片（不再压暗背景），卡片边缘带有指向触发按钮 / tab 的聊天气泡式小角；包含标题与 14 个 Catppuccin Latte 彩色色板，标题为空时禁用提交；点击卡片外部或按 Esc 关闭。
- **月历**：
  - 周一起始的 42 格月视图，支持上 / 下月切换；切换月份时若目标月包含今天则选中今天，否则选中该月 1 号；未来日期不可选。
  - 今天与普通格使用同一套热力填充与文字对比色，仅保留数字加粗，并在数字下方显示一个撞色小圆点（绝对定位，不改变格子布局）；小点颜色取主题色在 7×2 色板中同列另一行的配对色，配对对称且自定义色回退到最近色板色。
  - **选中态**由独立的描边环表达，与热力填充状态相互正交。
  - **自适应热力档位**：不再需要预设刻度，直接按当前 tracker 截至今天的历史单日最高次数计算“频繁”程度：0 次无色，≤ 25% 为 1 档，≤ 50% 为 2 档，≤ 75% 为 3 档，> 75%（含历史最高）为 4 档；只影响显示档位，不截断原始次数。
  - 4 档热力填充色：以 tracker 主题色与 Latte base 按 25% / 50% / 75% / 100% 混色。
  - 底部 `+1` / `−1` 调整选中日期次数（最低为 0），右侧显示当前选中日期的大号次数；次数变化会实时刷新历史最高基准与全部热力颜色。
  - `+1` / `−1` 点击反馈：按钮按压与标签回弹、按钮上方 `+1` / `−1` 浮字、右侧大数字按增减方向纵向滚动、选中日期格数字回弹与主题色波纹；仅次数真实变化时播放，连续点击并发响应且不改变布局，`prefers-reduced-motion` 下全部关闭。
- **右下角头像菜单**：
  - `Switch user`：拉取 `/api/users` 并免密切换当前用户（受信设备策略）。
  - `Settings`：打开 Settings 弹层，当前包含 `General → Language`，可在 English / Deutsch / 日本語 间即时切换；语言偏好保存在浏览器 `localStorage`（键名 `wt_lang`），刷新、登出后保持，月份 / 星期与所有界面文案随语言切换。
  - `Manage tabs`：进入侧边栏管理模式。
  - `Sign out`：登出并回到登录画面。
- **布局**：桌面端主卡片固定 560px 高（矮屏由视口高度收口）；侧边栏与主区域在桌面端隐藏滚动条，仍可用滚轮 / 触控滚动；小屏（≤ 680px）自动改为上下布局。
- **文案**：界面支持 English（默认）/ Deutsch / 日本語，切换即时生效；代码注释与文档为中文。

### 主卡片内热图模式（GitHub 风格）

- 主卡片顶部居中的 tracker 标题是胶囊形、带阴影的切换按钮：点击后在「日历」与「热图」之间切换。切换时年月标题、月份切换按钮、星期行与网格一起滑出，热图从另一侧滑入，过渡复刻登录 / 注册画面的 300ms 横向滑动 + 淡入淡出，且保持底部次数显示、按钮与头像不动。
- 热图模式下底部 `+1` / `−1` 仅显示、不可用；切回日历后恢复。切换视图不丢失当前选中日期与可见月份，切换 tracker 时保留当前视图模式。
- 跟随当前激活的 tracker 展示**全部真实历史记录**：从最早记录的所在周一直延伸到真实「今天」，至少保留近 53 周（周一起始）；记录可无限向左延伸，并支持横向滚动（鼠标滚轮在热图区域内转换为带基础缓动的平滑横向滚动，到达两端后把滚动交还页面；`prefers-reduced-motion` 下退化为瞬时滚动；默认滚动到最右侧最新日期）。没有任何记录时展示 53 周空热图，不生成演示数据。
- 热图底部显示细滚动条：滑块取当前 tracker 主题色与 base 的最浅混色（25% 主题色 + 75% base，与热力 1 档一致），悬停时略微加深；切换 tracker 时随主题色同步变化。
- 顶部为年份与本地化月份两行标签，左侧固定显示 Mon / Wed / Fri（或对应语言）星期标签，不随热图横向滚动移出视野；下方为区间说明与 `Less → More` 5 级图例。
- 数据来自当前 tracker 的原始打卡次数，不截断、不跨 tracker 合并，按该 tracker 截至今天的历史最高单日次数实时计算比例分档。
- 4 档热力沿用站点颜色系统：取当前 tracker 主题色与 Catppuccin Latte base 按 25% / 50% / 75% / 100% 混色，切换 tracker 时颜色与历史区间同步变化；悬停单元格显示本地化日期与当日原始次数提示；未来日期不显示为可交互格。
- 顶部标题显示该 tracker 全部历史总次数（随 `+1` / `−1` 实时更新）；窄屏下热图在卡片内部横向滚动，不撑宽页面。语言切换后标题、日期、年份、月份、星期与图例同步本地化。

### 设计体系

- **配色**：完整 Catppuccin Latte 色板（26 色）CSS 变量，主色为 Latte Blue `#1e66f5`，浅色背景 `base / mantle / crust`。
- **字体**：
  - 西文 / 中文：**Inter Variable** + **Noto Sans SC Variable**，自托管于 `public/fonts/`，由 `src/fonts.css` 声明，运行时零外部字体请求；详见 [`docs/fonts.md`](docs/fonts.md)。
  - 数字：**Nunito Variable**（通过 `@fontsource-variable/nunito` 打包自托管），用于日历打卡数字。
  - 以上均为可变字重、SIL OFL 1.1 许可，`font-synthesis: none` 避免伪加粗。
- **样式**：原生 CSS（无 UI 库、无 Tailwind、无动画库）。

## 技术栈

| 类别 | 选型 |
| --- | --- |
| 前端框架 | React 19 + TypeScript 7 |
| 构建工具 | Vite 8（`@vitejs/plugin-react`） |
| 前端运行时依赖 | `react`、`react-dom`、`@fontsource-variable/nunito` |
| 样式与字体 | 原生 CSS；Catppuccin Latte 变量；自托管 Inter / Noto Sans SC / Nunito Variable |
| 后端 | Go 1.23+、`chi/v5`、`modernc.org/sqlite`（纯 Go，免 CGO）、`golang.org/x/crypto/argon2` |
| 鉴权 | Argon2id 密码哈希、HttpOnly Cookie 会话（90 天滑动续期）、受信设备 Cookie（365 天）、内存登录限速、CSRF 主机校验 |
| 数据存储 | SQLite（`/data/web-tracking.db`，WAL）+ 头像文件（`/data/avatars/`），挂载具名卷 `web-tracking-data` |
| 部署 | Docker Compose 双服务；前端多阶段 `node:20-alpine` → `nginx:alpine`，后端 `golang:1.23-alpine` → `alpine:3.20` |

> Vite 8 要求 Node.js `^20.19.0 || >=22.12.0`；本地开发与 `node:20-alpine` 构建镜像均需满足该版本要求。

## 项目结构

```text
web-tracking/
├── api/
│   ├── main.go                     # 入口、路由注册、优雅退出、后台过期清理
│   ├── config.go                   # 环境变量配置（WT_*）
│   ├── db.go                       # SQLite 连接、建表、用户 / 会话 / 设备数据访问
│   ├── auth.go                     # 随机 token、Argon2id 哈希与校验、登录限速器
│   ├── middleware.go               # CSRF、requireSession、Cookie 读写、JSON 辅助
│   ├── handlers.go                 # 注册 / 登录 / 登出 / 切换 / 用户 / 头像接口
│   ├── go.mod
│   ├── go.sum
│   └── Dockerfile                  # Go 多阶段构建：golang:1.23-alpine → alpine:3.20
├── docs/
│   ├── backend.md                  # 后端接口、表结构、Cookie、环境变量与安全说明
│   ├── fonts.md                    # 自托管字体方案、许可与同步流程
│   └── scale-research.md           # 已废弃的 Daily scale 三档调研归档
├── public/
│   ├── favicon.svg                 # 站点图标（蓝底白色 person）
│   └── fonts/                      # 自托管 Inter / Noto Sans SC woff2 与 OFL 许可证
├── scripts/
│   └── sync-fonts.mjs              # 字体同步与 src/fonts.css 生成脚本
├── src/
│   ├── components/
│   │   ├── app/
│   │   │   ├── AppView.tsx         # 工作台状态、tracker CRUD、打卡调整、Manage
│   │   │   ├── Sidebar.tsx         # 图标化侧边栏、悬停提示、右键编辑、删除徽标
│   │   │   ├── Calendar.tsx        # 周一起始月历、热力格、+1/−1 与大数字
│   │   │   ├── HeatmapView.tsx     # 主卡片内嵌热图视图（全历史横向滚动）
│   │   │   ├── NewTrackerPopover.tsx # 新建 / 编辑弹层（标题、颜色）
│   │   │   ├── SettingsDialog.tsx  # Settings 弹层（General → Language，三语即时切换）
│   │   │   └── AvatarMenu.tsx      # 头像菜单、Switch user、Settings、Manage tabs、Sign out
│   │   ├── auth/
│   │   │   └── AuthView.tsx        # 登录 / 注册双 pane、校验、提示、头像联动
│   │   └── AvatarUploader.tsx      # 头像展示 / 上传预览（注册页使用）
│   ├── lib/
│   │   ├── api.ts                  # 后端 API 封装（apiFetch、ApiError、鉴权与用户接口）
│   │   ├── color.ts                # Catppuccin Latte 混色、历史最高统计与自适应热力档位
│   │   ├── i18n.tsx                # i18n：英 / 德 / 日翻译表、语言 Context、错误文案映射
│   │   └── trackerStore.ts         # Tracker 数据层（当前为 localStorage，按用户名隔离）
│   ├── fonts.css                   # 自托管字体 @font-face 与字体栈（脚本生成）
│   ├── index.css                   # 全部样式、动画、响应式与主题变量
│   ├── App.tsx                     # 顶层状态机：会话恢复 / 登录 / 注册 / 主应用
│   ├── main.tsx                    # React 入口与样式导入
│   └── vite-env.d.ts               # Vite 类型引用
├── .dockerignore
├── .gitignore
├── Dockerfile                      # 前端多阶段构建：Node 构建 → Nginx 运行
├── docker-compose.yml              # 双服务：api 与 web-tracking，具名卷持久化
├── index.html
├── nginx.conf                      # 静态资源、SPA 回退、/api 反代、长缓存
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts                  # Vite 插件与 /api → 127.0.0.1:8081 开发代理
└── README.md
```

## 本地开发

前置条件：Node.js `^20.19.0 || >=22.12.0`、npm、Go 1.23+。

```bash
# 前端：安装依赖并启动开发服务器（默认 http://localhost:5173）
npm install
npm run dev

# 类型检查并构建生产包（输出到 dist/）
npm run build

# 本地预览生产包
npm run preview
```

后端单独启动（在 `api/` 目录下执行）：

```bash
cd api

# 需 Go 1.23+；数据默认写入 ./data（SQLite 与 avatars/）
WT_DATA_DIR=./data go run .

# 若通过前端 Vite 开发服务器访问，需监听 8081（vite.config.ts 已将 /api 代理到 127.0.0.1:8081）
WT_DATA_DIR=./data WT_LISTEN_ADDR=127.0.0.1:8081 go run .
```

`api` 默认监听 `:8080`（可通过 `WT_LISTEN_ADDR` 修改）；Vite 开发服务器会把 `/api` 原样代理到 `http://127.0.0.1:8081`，与生产 Nginx 行为一致，且不改写 `Host` 以通过后端 CSRF 主机校验。

在 WSL 中开发时，如果 Windows 浏览器无法直接访问 `http://localhost:5173`，可让 Vite 监听所有网卡后使用 WSL IP 访问：

```bash
npm run dev -- --host 0.0.0.0
hostname -I | awk '{print $1}'   # 例如 172.24.x.x，然后访问 http://<该IP>:5173
```

## Docker 部署

前置条件：已安装 Docker 与 Docker Compose v2（`docker compose version` 可用）。

```bash
# 构建镜像并在后台启动容器
docker compose up -d --build
```

启动后访问：**http://localhost:14173**

Compose 包含两个服务：

| 服务 | 容器名 | 说明 |
| --- | --- | --- |
| `web-tracking` | `web-tracking` | Nginx 托管前端静态资源（宿主机 `14173:80`），并把 `/api/` 同源反代到 `api:8080`（`client_max_body_size 2m`） |
| `api` | `web-tracking-api` | Go 后端（鉴权、会话、SQLite、头像存储），不直接暴露到局域网，仅绑定 `127.0.0.1:8081:8080` 供本机调试 |

`web-tracking` 通过 `depends_on` 等待 `api` 健康检查通过后启动；后端接口、Cookie 策略与环境变量详见 [`docs/backend.md`](docs/backend.md)。

后端环境变量（`docker-compose.yml` 中已显式配置，按需修改）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WT_DATA_DIR` | `/data` | 数据根目录；SQLite 为 `{WT_DATA_DIR}/web-tracking.db`，头像为 `{WT_DATA_DIR}/avatars/` |
| `WT_LISTEN_ADDR` | `:8080` | HTTP 监听地址，容器内一般无需修改 |
| `WT_SECURE_COOKIES` | `off` | 设为 `on` 时 Cookie 带 `Secure` 属性，仅 HTTPS 部署时开启 |
| `WT_TRUSTED_SWITCH` | `on` | 设为 `off` 时禁用受信设备免密切换；公网暴露时建议关闭 |

```bash
# 查看运行状态与日志
docker compose ps                    # api 的 STATUS 应显示 healthy
docker compose logs -f web-tracking
docker compose logs -f api

# 健康检查（直连后端 / 经 Nginx 反代）
curl http://localhost:8081/api/health
curl http://localhost:14173/api/health
```

### 更新与重建

代码更新后（若使用 Git 管理，先执行 `git pull`），在项目根目录重新构建并替换容器：

```bash
docker compose up -d --build
```

需要完全忽略构建缓存时：

```bash
docker compose build --no-cache web-tracking api
docker compose up -d
```

### 停止与清理

```bash
# 仅停止容器（保留容器，可用 docker compose start 恢复）
docker compose stop

# 停止并移除容器与默认网络（不删除源码、本地镜像和数据卷 web-tracking_web-tracking-data）
docker compose down
```

`restart: unless-stopped` 表示：Docker 守护进程重启后，容器会自动启动；但若你手动执行过 `docker compose stop` 或 `docker compose down`，它不会被自动拉起，需要再次执行 `docker compose up -d`。

### 数据持久化与备份

后端数据保存在具名卷 **`web-tracking-data`**（默认完整名称为 `<compose 项目名>_web-tracking-data`，在本项目目录下通常为 `web-tracking_web-tracking-data`），对应容器内 `/data`：

- `web-tracking.db`（含 WAL 文件）：SQLite 数据库，保存账号、会话与受信设备；
- `avatars/`：用户上传的头像文件。

> 注意：tracker 打卡数据**不在**该数据卷中，而保存在各浏览器自己的 `localStorage`（`wt_trackers`）。

`docker compose down` 不会删除该数据卷，但 `docker compose down -v` 或手动 `docker volume rm` 会永久删除账号与头像。备份 / 恢复前先停止 `api`，确保 SQLite 数据一致：

```bash
# 备份：停止 api → 打包数据卷到当前目录 → 重新启动
docker compose stop api
docker run --rm -v web-tracking_web-tracking-data:/data:ro -v "$PWD":/backup \
  docker.m.daocloud.io/library/alpine:3.20 \
  tar czf /backup/web-tracking-data-$(date +%F).tar.gz -C /data .
docker compose start api

# 恢复：停止 api → 清空数据卷并解压备份 → 重新启动
docker compose stop api
docker run --rm -v web-tracking_web-tracking-data:/data -v "$PWD":/backup \
  docker.m.daocloud.io/library/alpine:3.20 \
  sh -c 'rm -rf /data/* && tar xzf /backup/web-tracking-data-YYYY-MM-DD.tar.gz -C /data'
docker compose start api

# 可选：彻底清空数据（删除全部账号、会话与头像，不可恢复）
docker compose down
docker volume rm web-tracking_web-tracking-data
```

> 若修改过 compose 项目名（`COMPOSE_PROJECT_NAME` 或 `-p`）或目录名，请先用 `docker volume ls` 确认数据卷的实际名称；若本机已配置 Docker 镜像加速，备份命令中的 `alpine` 镜像可替换为 `alpine:3.20`。

## WSL 场景说明

以下两种方式任选其一即可。**方案 A** 最省事；**方案 B** 适合不想常驻 Docker Desktop 的情况。

### 方案 A：Windows Docker Desktop + WSL Integration（推荐）

1. 在 Windows 上安装 Docker Desktop，安装时选择使用 WSL 2 后端。
2. 打开 Docker Desktop：
   - **Settings → General**：勾选 `Start Docker Desktop when you sign in`（随 Windows 登录自启）。
   - **Settings → Resources → WSL Integration**：打开当前使用的发行版（如 Ubuntu）开关，点击 `Apply & restart`。
3. 在 WSL 终端验证：

   ```bash
   docker version
   docker compose version
   ```

4. 以后只要 Windows 登录后 Docker Desktop 自动启动，WSL 中的 `docker` / `docker compose` 命令即可使用。若尚未启动，从开始菜单打开 Docker Desktop，等左下角显示 Engine running，再执行：

   ```bash
   cd ~/project/web-tracking
   docker compose up -d --build
   ```

在这种方式下，不需要在 WSL 内单独运行 `systemctl enable docker`，也不需要额外创建开机任务；WSL 集成由 Docker Desktop 负责拉起。

### 方案 B：在 WSL2 内直接安装 Docker Engine（systemd 自启）

以 Ubuntu 发行版为例，以下命令默认在 WSL 终端内执行，特别标注的除外。

#### 1. 确认 WSL2 并启用 systemd

先在 **Windows PowerShell** 中确认发行版使用 WSL 2：

```powershell
wsl --version
wsl --set-default-version 2
wsl --list --verbose
```

然后在 **WSL 终端** 中开启 systemd：

```bash
sudo tee /etc/wsl.conf >/dev/null <<'EOF'
[boot]
systemd=true
EOF
```

配置 `/etc/wsl.conf` 后，需要回到 **Windows PowerShell** 完全重启 WSL 才会生效：

```powershell
wsl --shutdown
```

重新打开 WSL 终端并验证：

```bash
ps -p 1 -o comm=               # 应输出 systemd
systemctl is-system-running    # 输出 running 或 degraded 均说明 systemd 已接管
```

#### 2. 安装 Docker Engine 与 Compose 插件

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

> 非 Ubuntu 发行版请将软件源替换为对应系统的 Docker 官方源。如果所在网络无法直接访问 Docker Hub，请先为 Docker 配置可用的镜像加速器（Docker Desktop 在 Settings → Docker Engine 中配置；Engine 方式写入 `/etc/docker/daemon.json` 的 `registry-mirrors`，然后执行 `sudo systemctl restart docker`）。

#### 3. 启动 Docker 并设为开机自启

```bash
# 设置 containerd 与 docker 随 systemd 自启，并立即启动
sudo systemctl enable --now containerd
sudo systemctl enable --now docker

# 查看状态
systemctl is-active docker
systemctl is-active containerd

# 可选：将当前用户加入 docker 组，之后执行 docker 命令无需 sudo
sudo usermod -aG docker "$USER"
newgrp docker        # 立即生效；或执行 wsl --shutdown 后重新进入 WSL

# 验证
docker version
docker compose version
```

以后每次这个 WSL 发行版启动，systemd 都会自动启动 Docker。若暂时没有启用 systemd，可临时用 `sudo service docker start` 启动，但这种方式不会随 systemd 自启。

#### 4. 部署并验证容器自启

```bash
cd ~/project/web-tracking
docker compose up -d --build
curl -I http://localhost:14173
```

自启链路为：

```text
Windows 登录（可选的开机任务）→ WSL 发行版启动 → /etc/wsl.conf 的 systemd=true 启动 systemd
→ docker.service 自启 → restart: unless-stopped 让 web-tracking 容器随 Docker 自动启动
```

**让 WSL 随 Windows 登录自动启动：** WSL 发行版本身不会随 Windows 开机自动运行。在方案 B 下，可用 Windows 任务计划程序创建一个登录时触发的任务来启动发行版。以管理员身份打开 **Windows PowerShell**：

```powershell
schtasks /Create /TN "Start WSL Ubuntu" /SC ONLOGON /TR "C:\Windows\System32\wsl.exe -d Ubuntu --exec /bin/true"
```

将 `Ubuntu` 替换为 `wsl --list --quiet` 显示的实际发行版名称。也可以在「任务计划程序」图形界面中创建：触发器选「登录时」，操作选「启动程序」，程序填 `C:\Windows\System32\wsl.exe`，参数填 `-d Ubuntu --exec /bin/true`。

如果登录后发现发行版被系统提前回收、`docker ps` 看不到容器，可把任务参数改为下面这样，让一个常驻进程维持发行版运行，并显式启动 Docker：

```text
-d Ubuntu -u root --exec /bin/sh -c "systemctl start docker; exec sleep infinity"
```

创建后，在 **Windows PowerShell** 中执行 `wsl --shutdown`，再重新打开 WSL，验证：

```bash
systemctl is-active docker          # active
docker ps --filter name=web-tracking
```

然后从 Windows 浏览器访问 `http://localhost:14173`。如果 `localhost` 无法访问，可尝试 `http://127.0.0.1:14173`，或使用 WSL IP：`hostname -I | awk '{print $1}'`，访问 `http://<WSL-IP>:14173`。

> 提醒：在 WSL 中执行 `wsl --shutdown` 会停止 WSL 及其中运行的容器；重新进入后 `restart: unless-stopped` 会将未手动停止的容器拉起。如果此前执行过 `docker compose stop` 或 `docker compose down`，需要重新 `docker compose up -d`。

## 数据与安全

### 数据存储现状

| 数据 | 存储位置 | 说明 |
| --- | --- | --- |
| 账号、密码哈希、头像文件名 | 服务端 SQLite `users` 表 | 真实持久化，位于数据卷 `web-tracking_web-tracking-data` |
| 登录会话（`sessions`）、受信设备（`devices`） | 服务端 SQLite 对应表 | 重启容器 / 刷新页面后仍有效；每小时清理过期记录 |
| 头像文件 | 数据卷内 `/data/avatars/{userId}.{ext}` | 服务端校验魔数与大小，原子写入 |
| Tracker 与每日打卡次数 | **浏览器 `localStorage`**，键名 `wt_trackers` | **唯一遗留模拟项**；按用户名隔离，结构为 `{ [username]: Tracker[] }`；换浏览器、清站点数据或换域名/端口会丢失 |

重置本地 tracker 数据：在浏览器开发者工具 Console 执行 `localStorage.removeItem('wt_trackers')`，或在 Application → Local Storage 中删除该键。

服务端数据重置：`docker compose down && docker volume rm web-tracking_web-tracking-data`（会永久删除账号、会话与头像）。

### 安全说明

- **部署定位**：个人 / 家庭内网使用。`/api/users`、`/api/users/{name}` 会公开用户名与头像，用于登录页头像联动与切换用户，请勿直接用于不可信的多租户或公网环境。
- **公网暴露建议**：
  1. 通过支持 HTTPS 的反向代理终止 TLS，并设置 `WT_SECURE_COOKIES=on`（Cookie 带 `Secure`）；
  2. 设置 `WT_TRUSTED_SWITCH=off` 关闭受信设备免密切换（当前无 PIN 码；任何持有受信设备 Cookie 的浏览器都可免密切换任意账号）；
  3. 增加访问控制（VPN、IP 白名单、Basic Auth 等）。
- **密码**：Argon2id（`time=3`、`memory=64MB`、`threads=2`、随机盐 16 字节），仅存 PHC 哈希；登录失败统一 401，对不存在用户执行 dummy 哈希降低用户名枚举与时序泄漏。
- **会话与 Cookie**：`wt_session` / `wt_device` 为 256 bit 随机 token，`HttpOnly; SameSite=Lax; Path=/`，`Secure` 由 `WT_SECURE_COOKIES` 控制；token 明文存于 SQLite 数据卷，需保护好宿主机与备份文件。
- **登录限速**：同一用户名 15 分钟内失败 ≥ 5 次返回 429（`Retry-After: 900`）；计数存于内存，容器重启后清零，且仅按用户名维度、不防分布式暴力破解。
- **CSRF 防护**：`SameSite=Lax` + 全局中间件对 `/api` 下 `POST/PUT/PATCH/DELETE` 比较 `Origin`（或 `Referer`）与 `Host` 的主机名（忽略端口），不一致返回 403；未启用 CORS 头。
- **头像安全**：仅接受 JPEG / PNG / GIF / WebP 文件魔数，拒绝 SVG；文件名仅允许 `{数字}.{扩展名}` 防路径穿越；响应带 `X-Content-Type-Options: nosniff` 与一年强缓存；Go 侧 1.5MB、Nginx 侧请求体 2m 双重限制。

## 后续规划

1. **Trackers 迁至后端**：在 SQLite 新增 trackers / records 表与 `/api/trackers` 系列接口（`GET/POST /api/trackers`、`PATCH/DELETE /api/trackers/:id`、`PUT /api/trackers/:id/records`），按会话用户隔离，替换 `src/lib/trackerStore.ts` 的 localStorage 实现，使打卡数据跨浏览器持久化。
2. **管理员用户管理**：登录页齿轮按钮进入用户管理（增删用户、重置密码等）。
3. **Settings 扩展**：在 General → Language 基础上补齐账号与其余偏好设置（语言目前仅存于当前浏览器，后续可随用户同步到后端）。
4. **头像处理**：服务端压缩、居中裁切、生成缩略图 / WebP，并提供头像更新接口与缓存失效策略。
5. **HTTPS**：补齐 TLS 反向代理配置模板，配合 `WT_SECURE_COOKIES=on`；公网场景进一步考虑切换用户 PIN / 二次验证、限速持久化与按 IP 限速。
