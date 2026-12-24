# Web Tracking

面向个人部署场景的 Web 软件。当前为 **第一阶段**：完成账号登录 / 注册界面与 Docker 部署配置，账号数据暂由浏览器 `localStorage` 模拟，为后续接入真实后端与数据库预留结构。

## 当前阶段功能

- **登录画面（默认）**：自上而下依次为圆形头像、用户名输入框、密码输入框、「登 录」按钮、底部「去注册」小链接。
- **注册画面**：同一张卡片内切换为圆形头像、用户名、设置密码、确认密码、「注 册」按钮、底部「去登录」小链接。
- **头像上传与联动**：
  - 默认头像为 92px 蓝色圆形 + 内联白色 person SVG，不依赖外部图片。
  - 点击头像可上传本地图片（隐藏的 `<input type="file" accept="image/*">`，`FileReader` 读取为 dataURL），图片在圆内以 `object-fit: cover` 居中裁切。
  - 悬停（或键盘聚焦）时显示半透明遮罩「点击上传头像」。
  - 登录画面输入用户名时，若匹配到已注册用户，自动显示该用户注册时上传的头像；否则显示默认蓝色头像。
- **切换动画**：登录 / 注册画面以 300ms `ease` 横向滑动 + 淡入淡出切换，卡片本身位置、尺寸、高度保持不动；纯 CSS 实现。
- **表单校验**：输入框下方显示红色小字提示（用户名 / 密码为空、用户名已存在、两次密码不一致等）。
- **操作反馈**：
  - 注册成功：自动切回登录画面并预填用户名，显示「注册成功」。
  - 登录成功：显示「登录成功」，3 秒后自动消失。
  - 登录失败：显示「用户名或密码错误」。
- **极简文案**：静态界面不出现劝诱或解释性长句，底部切换链接仅保留小号蓝色文字「去注册」/「去登录」。
- **响应式与无障碍**：适配窄屏；支持键盘操作与焦点样式；遵循 `prefers-reduced-motion` 降低动画。
- **Docker 一键部署**：多阶段构建，Nginx 托管静态资源并支持 SPA 路由回退。

## 技术栈

| 类别 | 选型 |
| --- | --- |
| 前端框架 | React 19 + TypeScript 7 |
| 构建工具 | Vite 8（`@vitejs/plugin-react`） |
| 样式与动画 | 原生 CSS（无 UI 库、无动画库、无 Tailwind） |
| 运行时依赖 | 仅 `react`、`react-dom` |
| 开发依赖 | `vite`、`typescript`、`@vitejs/plugin-react`，以及 React 类型声明 `@types/react`、`@types/react-dom`（仅编译期使用，无运行时代码） |
| 部署 | Docker 多阶段构建：`node:20-alpine` → `nginx:alpine` |

> Vite 8 要求 Node.js `^20.19.0 || >=22.12.0`；本地开发与 `node:20-alpine` 构建镜像均需满足该版本要求。

## 项目结构

```text
web-tracking/
├── public/
│   └── favicon.svg                 # 站点图标（蓝底白色 person）
├── src/
│   ├── components/
│   │   └── AvatarUploader.tsx      # 头像上传：圆形预览、遮罩、隐藏 file input、FileReader
│   ├── lib/
│   │   └── userStore.ts            # 用户数据层（当前为 localStorage 模拟）
│   ├── App.tsx                     # 登录 / 注册画面、校验、提示与切换逻辑
│   ├── index.css                   # 全部样式、过渡动画与响应式规则
│   ├── main.tsx                    # React 入口
│   └── vite-env.d.ts               # Vite 类型引用
├── .dockerignore
├── .gitignore
├── Dockerfile                      # 多阶段构建：Node 构建 → Nginx 运行
├── docker-compose.yml              # 单服务，3000:80，restart: unless-stopped
├── index.html
├── nginx.conf                      # SPA try_files 回退，监听 80
├── package-lock.json
├── package.json
├── README.md
├── tsconfig.json
└── vite.config.ts
```

## 本地开发

前置条件：Node.js `^20.19.0 || >=22.12.0`、npm。

```bash
# 安装依赖
npm install

# 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 类型检查并构建生产包（输出到 dist/）
npm run build

# 本地预览生产包
npm run preview
```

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

启动后访问：**http://localhost:3000**

Compose 包含两个服务：

| 服务 | 容器名 | 说明 |
| --- | --- | --- |
| `web-tracking` | `web-tracking` | Nginx 托管前端静态资源（宿主机 `3000:80`），并把 `/api/` 同源反代到 `api:8080` |
| `api` | `web-tracking-api` | Go 后端（鉴权、会话、SQLite、头像存储），不直接暴露到局域网，仅绑定 `127.0.0.1:8081:8080` 供本机调试 |

`web-tracking` 通过 `depends_on` 等待 `api` 健康检查通过后启动；后端接口、Cookie 策略与环境变量详见 [`docs/backend.md`](docs/backend.md)。

```bash
# 查看运行状态与日志
docker compose ps                    # api 的 STATUS 应显示 healthy
docker compose logs -f web-tracking
docker compose logs -f api

# 健康检查（直连后端 / 经 Nginx 反代）
curl http://localhost:8081/api/health
curl http://localhost:3000/api/health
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

# 停止并移除容器与默认网络（不删除源码、本地镜像和数据卷 web-tracking-data）
docker compose down
```

`restart: unless-stopped` 表示：Docker 守护进程重启后，容器会自动启动；但若你手动执行过 `docker compose stop` 或 `docker compose down`，它不会被自动拉起，需要再次执行 `docker compose up -d`。

### 数据持久化与备份

后端数据保存在具名卷 **`web-tracking-data`**（默认完整名称为 `<compose 项目名>_web-tracking-data`，在本项目目录下通常为 `web-tracking_web-tracking-data`），对应容器内 `/data`：

- `web-tracking.db`（含 WAL 文件）：SQLite 数据库，保存账号、会话与受信设备；
- `avatars/`：用户上传的头像文件。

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
curl -I http://localhost:3000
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

然后从 Windows 浏览器访问 `http://localhost:3000`。如果 `localhost` 无法访问，可尝试 `http://127.0.0.1:3000`，或使用 WSL IP：`hostname -I | awk '{print $1}'`，访问 `http://<WSL-IP>:3000`。

> 提醒：在 WSL 中执行 `wsl --shutdown` 会停止 WSL 及其中运行的容器；重新进入后 `restart: unless-stopped` 会将未手动停止的容器拉起。如果此前执行过 `docker compose stop` 或 `docker compose down`，需要重新 `docker compose up -d`。

## 数据模拟与实现约定

- **存储位置**：`localStorage` 键名 `wt_users`，内容为数组：

  ```json
  [
    {
      "username": "alice",
      "password": "123456",
      "avatar": "data:image/png;base64,..."
    }
  ]
  ```

  未上传头像时 `avatar` 为 `null`。
- **重置本地账号**：在浏览器开发者工具 Console 中执行 `localStorage.removeItem('wt_users')`，或在 Application → Local Storage 中删除该键。数据保存在浏览器端，重建 Docker 容器不会丢失；清除站点数据、更换端口或域名后会视为全新环境。
- **用户名规则**：提交时去除首尾空格，精确匹配且区分大小写。密码不区分首尾空格以外不做处理（原样保存与比对）。
- **头像限制**：仅接受 `image/*`，单张不超过 1.5MB，避免 dataURL 过快占满 `localStorage`；读取失败或存储空间不足会在卡片内提示。
- **登录页头像上传**：登录页同样可以点击头像选择本地图片，但只作为本次登录画面的临时预览，不会写入账号；一旦修改用户名，头像重新按「匹配账号头像 → 默认蓝色头像」规则显示。
- **登录按钮**：按界面规格在密码框下方保留了撑满卡片宽度的蓝色主按钮「登 录」。它是明确的主操作入口，点击按钮或按 Enter 均可提交，没有省略成仅靠回车触发。
- **按钮与链接间距**：按钮与底部链接之间预留了一行提示区域，提示出现或消失时卡片高度不跳动。
- **切换链接**：底部仅使用小号蓝色文字「去注册」/「去登录」，不使用解释性长句。
- **安全说明**：当前为纯前端模拟，密码以明文保存在 `localStorage`，**仅用于本地界面演示，请勿用于公网或真实账号**。真实鉴权后端将在后续迭代接入，相关位置已在 `src/App.tsx`、`src/lib/userStore.ts`、`src/components/AvatarUploader.tsx` 中用 `TODO` 注释标明。

## 后续规划

1. **真实鉴权后端**：新增 API 服务，提供注册、登录、退出、当前用户接口；密码使用 Argon2 / bcrypt 哈希；使用 HttpOnly Cookie 会话或短期 Token；加入登录限流与 CSRF 防护。
2. **数据库**：先以 SQLite 单文件数据库适配个人部署，后续可平滑迁移到 PostgreSQL；用户表存储用户名唯一索引、密码哈希、头像地址与创建时间。
3. **头像上传服务化**：改为上传文件接口，由服务端校验类型与大小、压缩裁切并保存到持久化卷或对象存储，返回可访问 URL；前端不再保存 dataURL 到 localStorage。
4. **登录态与页面路由**：加入受保护的应用主页、路由守卫、退出登录与「记住我」；根据会话决定是否可进入后续追踪功能。
5. **部署增强**：后端与数据库纳入 Docker Compose；持久化卷、健康检查、HTTPS 反向代理、备份与环境变量模板；补充前端与接口自动化测试。
