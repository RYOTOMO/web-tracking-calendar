package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

// Server 聚合配置、数据库、限速器、时钟与日志，供各 handler 使用。
type Server struct {
	cfg       Config
	store     *DB
	limiter   *loginLimiter
	now       func() time.Time
	dummyHash string // 用于“用户不存在”时执行等价 Argon2 计算，防止时序枚举
	logger    *log.Logger
}

// newServer 构建 Server 并预生成一份 dummy 密码哈希。
func newServer(cfg Config, store *DB, logger *log.Logger) (*Server, error) {
	dummy, err := hashPassword("web-tracking-dummy-password")
	if err != nil {
		return nil, err
	}
	return &Server{
		cfg:       cfg,
		store:     store,
		limiter:   newLoginLimiter(),
		now:       time.Now,
		dummyHash: dummy,
		logger:    logger,
	}, nil
}

// routes 注册所有路由与中间件。
func (s *Server) routes() http.Handler {
	r := chi.NewRouter()

	// 全局中间件：请求 ID、真实 IP（反代场景）、访问日志、panic 恢复、安全头、CSRF 校验。
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(securityHeaders)
	r.Use(csrfMiddleware)

	r.Route("/api", func(r chi.Router) {
		// 健康检查（Docker healthcheck / 运维探活）
		r.Get("/health", s.handleHealth)

		// 无需登录的鉴权入口
		r.Post("/auth/register", s.handleRegister)
		r.Post("/auth/login", s.handleLogin)

		// 需要有效会话的接口（requireSession 负责校验、last_seen 更新与滑动续期）
		r.Group(func(r chi.Router) {
			r.Use(s.requireSession)
			r.Get("/auth/me", s.handleMe)
			r.Post("/auth/logout", s.handleLogout)
			r.Post("/auth/switch", s.handleSwitch)
		})

		// 公开信息：切换用户与登录页头像联动
		r.Get("/users", s.handleListUsers)
		r.Get("/users/{name}", s.handleGetUser)

		// 头像静态文件
		r.Get("/avatars/{file}", s.handleAvatar)
	})

	// 统一 JSON 形式的 404 / 405
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "Not found")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
	})

	return r
}

func main() {
	cfg := loadConfig()
	logger := log.New(os.Stdout, "[api] ", log.LstdFlags|log.Lmsgprefix)

	// 确保头像目录存在（数据目录可能由具名卷挂载）。
	if err := os.MkdirAll(cfg.AvatarDir, 0o755); err != nil {
		logger.Fatalf("create avatar dir %s: %v", cfg.AvatarDir, err)
	}

	store, err := openDB(cfg.DBPath)
	if err != nil {
		logger.Fatalf("open database %s: %v", cfg.DBPath, err)
	}
	defer store.Close()

	srv, err := newServer(cfg, store, logger)
	if err != nil {
		logger.Fatalf("init server: %v", err)
	}

	// 后台定时清理过期会话与设备记录（每小时一次）。
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for t := range ticker.C {
			if err := store.CleanupExpired(t.Unix()); err != nil {
				logger.Printf("cleanup expired records: %v", err)
			}
		}
	}()

	httpServer := &http.Server{
		Addr:              cfg.Addr,
		Handler:           srv.routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// 优雅退出：收到 SIGINT/SIGTERM 后停止接收新请求，最多等待 10 秒。
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		logger.Printf("listening on %s | data dir=%s | secure cookies=%v | trusted switch=%v",
			cfg.Addr, cfg.DataDir, cfg.SecureCookies, cfg.TrustedSwitch)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done()
	logger.Printf("shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		logger.Printf("shutdown: %v", err)
	}
}
