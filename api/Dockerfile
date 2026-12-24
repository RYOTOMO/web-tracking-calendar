# syntax=docker/dockerfile:1

# ---------- 构建阶段 ----------
# 使用 daocloud 镜像源获取 golang 镜像（本机直连 Docker Hub 超时）
FROM docker.m.daocloud.io/library/golang:1.23-alpine AS builder

# 国内网络环境：通过 goproxy.cn 拉取 Go 模块；纯 Go 编译，关闭 CGO
ENV GOPROXY=https://goproxy.cn,direct \
    GOSUMDB=sum.golang.google.cn \
    GOTOOLCHAIN=local \
    CGO_ENABLED=0

WORKDIR /app

# 先复制依赖清单并下载，源码变动时可复用依赖缓存层
COPY go.mod go.sum ./
RUN go mod download

# 再复制源码并编译静态二进制（-s -w 去除符号表以减小体积）
COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /out/server .

# ---------- 运行阶段 ----------
FROM docker.m.daocloud.io/library/alpine:3.20

# 创建数据目录（SQLite 数据库与头像文件）并交给 nobody 用户
RUN mkdir -p /data/avatars && chown -R nobody:nobody /data

COPY --from=builder /out/server /usr/local/bin/server

# 以非 root 用户 nobody 运行
USER nobody

ENV WT_DATA_DIR=/data

EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/server"]
