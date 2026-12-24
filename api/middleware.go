package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ctxKey 为 context 键类型，避免与其它包的键冲突。
type ctxKey int

const (
	ctxKeyUser ctxKey = iota
	ctxKeySession
)

// errorResponse 为统一的错误响应体：{"error": "..."}。
type errorResponse struct {
	Error string `json:"error"`
}

// writeJSON 写出 JSON 响应。
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// writeError 写出统一的错误 JSON。
func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, errorResponse{Error: message})
}

// decodeJSON 解析请求体 JSON，并限制请求体最大 1MB，防止异常大包。
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	return json.NewDecoder(r.Body).Decode(dst)
}

// securityHeaders 为所有响应附加基础安全头。
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

// csrfMiddleware 为状态变更请求提供轻量 CSRF 防护：
// 浏览器跨站提交表单时通常带 Origin（或 Referer），若来源 host 与当前请求 host 不一致则拒绝。
// 若两个头都不存在（如 curl、部分旧客户端）则放行——真正的跨站浏览器请求无法省略 Origin。
//
// 注意：只比较主机名、忽略端口。因为 nginx 转发时 `proxy_set_header Host $host`
// 会去掉端口（如 localhost:3000 → localhost），而浏览器 Origin 带端口（http://localhost:3000），
// 若比较完整 host:port 会导致同源请求被误拒。SameSite=Lax 仍在 Cookie 层面阻断跨站携带。
func csrfMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
			source := r.Header.Get("Origin")
			if source == "" {
				source = r.Header.Get("Referer")
			}
			if source != "" && !sameHostname(source, r.Host) {
				writeError(w, http.StatusForbidden, "Cross-origin request forbidden")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// sameHostname 判断来源 URL（Origin 或 Referer）与请求 Host 的主机名是否一致。
func sameHostname(source, requestHost string) bool {
	u, err := url.Parse(source)
	if err != nil || u.Hostname() == "" {
		return false
	}
	return strings.EqualFold(u.Hostname(), normalizeHostname(requestHost))
}

// normalizeHostname 去掉端口与 IPv6 方括号并转小写，得到纯主机名。
func normalizeHostname(host string) string {
	host = strings.ToLower(strings.TrimSpace(host))
	if h, _, err := net.SplitHostPort(host); err == nil {
		return h
	}
	return strings.Trim(host, "[]")
}

// userFromContext 取出 requireSession 注入的当前用户。
func userFromContext(ctx context.Context) *User {
	u, _ := ctx.Value(ctxKeyUser).(*User)
	return u
}

// sessionFromContext 取出 requireSession 注入的当前会话。
func sessionFromContext(ctx context.Context) *Session {
	s, _ := ctx.Value(ctxKeySession).(*Session)
	return s
}

// requireSession 校验 wt_session Cookie：存在、DB 中有记录且未过期。
// 校验通过后：
//  1. 更新 last_seen_at；
//  2. 若剩余寿命不足 30 天，把 expires_at 顺延为 now + 90 天并重发 Cookie（滑动续期）；
//  3. 将用户与会话注入 context 供后续 handler 使用。
func (s *Server) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookieName)
		if err != nil || c.Value == "" {
			writeError(w, http.StatusUnauthorized, "Not authenticated")
			return
		}

		now := s.now().Unix()
		sess, user, err := s.store.GetSessionWithUser(c.Value)
		if err != nil {
			if errors.Is(err, ErrNotFound) {
				s.clearSessionCookie(w)
				writeError(w, http.StatusUnauthorized, "Not authenticated")
				return
			}
			s.logger.Printf("requireSession: query session: %v", err)
			writeError(w, http.StatusInternalServerError, "Internal server error")
			return
		}

		// 过期会话视为未登录，顺手清理数据库中的过期记录。
		if sess.ExpiresAt <= now {
			if err := s.store.DeleteSession(sess.ID); err != nil {
				s.logger.Printf("requireSession: delete expired session: %v", err)
			}
			s.clearSessionCookie(w)
			writeError(w, http.StatusUnauthorized, "Not authenticated")
			return
		}

		// 滑动续期：剩余寿命 < 30 天时顺延到 now + 90 天，并重发 Cookie。
		newExpires := sess.ExpiresAt
		renewed := false
		if sess.ExpiresAt-now < sessionRenewWindowSeconds {
			newExpires = now + sessionTTLSeconds
			renewed = true
		}
		if err := s.store.TouchSession(sess.ID, now, newExpires); err != nil {
			s.logger.Printf("requireSession: touch session: %v", err)
			writeError(w, http.StatusInternalServerError, "Internal server error")
			return
		}
		sess.LastSeenAt = now
		sess.ExpiresAt = newExpires
		if renewed {
			s.setSessionCookie(w, sess.ID)
		}

		ctx := context.WithValue(r.Context(), ctxKeyUser, user)
		ctx = context.WithValue(ctx, ctxKeySession, sess)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ---------- Cookie 读写 ----------

// setSessionCookie 下发会话 Cookie：HttpOnly、SameSite=Lax、Path=/、Max-Age 90 天。
// Secure 由 WT_SECURE_COOKIES 决定（默认关闭，HTTPS 部署时开启）。
func (s *Server) setSessionCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   sessionMaxAgeSeconds,
		HttpOnly: true,
		Secure:   s.cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
	})
}

// clearSessionCookie 让浏览器立即删除会话 Cookie（退出登录或会话失效时）。
func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: true,
		Secure:   s.cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
	})
}

// setDeviceCookie 下发受信设备 Cookie：HttpOnly、SameSite=Lax、Path=/、Max-Age 365 天。
func (s *Server) setDeviceCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     deviceCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   deviceMaxAgeSeconds,
		HttpOnly: true,
		Secure:   s.cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
	})
}
