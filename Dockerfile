# syntax=docker/dockerfile:1

# ---------- 阶段 1：构建前端静态资源 ----------
FROM node:20-alpine AS build

WORKDIR /app

# 先拷贝依赖清单，充分利用 Docker 层缓存
COPY package*.json ./

# 有 package-lock.json 时用 npm ci 保证可复现安装；没有时回退到 npm install
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .
RUN npm run build

# ---------- 阶段 2：使用 Nginx 提供静态站点 ----------
FROM nginx:alpine AS runtime

# SPA 路由回退到 index.html，监听 80 端口
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
