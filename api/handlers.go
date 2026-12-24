package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
)

// ===== 常量 =====

const (
	sessionCookieName = "wt_session"
	deviceCookieName  = "wt_device"

	// 会话有效期 90 天；剩余不足 30 天时滑动续期。
	sessionTTLSeconds         int64 = 90 * 24 * 3600
	sessionRenewWindowSeconds int64 = 30 * 24 * 3600
	sessionMaxAgeSeconds      int   = 90 * 24 * 3600

	// 受信设备有效期 365 天；每次密码登录成功即续期。
	deviceTTLSeconds    int64 = 365 * 24 * 3600
	deviceMaxAgeSeconds int   = 365 * 24 * 3600

	// 头像大小上限 1.5MB；请求体再预留 512KB 给 multipart 边界与表单字段。
	maxAvatarBytes       = 1536 * 1024
	maxMultipartOverhead = 512 * 1024

	// JSON 请求体上限 1MB。
	maxJSONBodyBytes = 1 << 20
)

// userPayload 为对外返回的用户公开信息。
// AvatarURL 无头像时为 null，前端据此显示默认头像。
type userPayload struct {
	Username  string  `json:"username"`
	AvatarURL *string `json:"avatarUrl"`
}

// payloadFromUser 将数据库用户转换为对外响应。
func payloadFromUser(u *User) userPayload {
	p := userPayload{Username: u.Username}
	if u.AvatarPath.Valid && u.AvatarPath.String != "" {
		// 头像文件名形如 "1.png"，对外 URL 为 /api/avatars/1.png
		v := "/api/avatars/" + url.PathEscape(u.AvatarPath.String)
		p.AvatarURL = &v
	}
	return p
}

// ===== 健康检查 =====

// handleHealth 供 Docker healthcheck 与运维探活使用。
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ===== 注册 =====

// handleRegister 处理 POST /api/auth/register（multipart/form-data）：
// 字段 username、password，可选 avatar 文件。
// 成功后直接建立会话与受信设备（与登录一致，201）。
func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	// 限制整体请求体：头像 1.5MB + multipart 余量。
	r.Body = http.MaxBytesReader(w, r.Body, maxAvatarBytes+maxMultipartOverhead)

	if err := r.ParseMultipartForm(maxAvatarBytes + maxMultipartOverhead); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			writeError(w, http.StatusRequestEntityTooLarge, "Avatar too large (max 1.5MB)")
			return
		}
		writeError(w, http.StatusBadRequest, "Invalid multipart form")
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	username := strings.TrimSpace(r.FormValue("username"))
	password := r.FormValue("password")
	if username == "" {
		writeError(w, http.StatusBadRequest, "Username is required")
		return
	}
	if len([]rune(username)) > 100 {
		writeError(w, http.StatusBadRequest, "Username is too long")
		return
	}
	if password == "" {
		writeError(w, http.StatusBadRequest, "Password is required")
		return
	}
	if len(password) > 1024 {
		writeError(w, http.StatusBadRequest, "Password is too long")
		return
	}

	// 读取可选头像，并做大小与魔数校验（不信任客户端声明的 Content-Type）。
	var avatarData []byte
	var avatarExt string
	avatarProvided := false
	file, _, err := r.FormFile("avatar")
	switch {
	case err == nil:
		defer file.Close()
		avatarProvided = true
		data, readErr := io.ReadAll(io.LimitReader(file, maxAvatarBytes+1))
		if readErr != nil {
			writeError(w, http.StatusBadRequest, "Failed to read avatar")
			return
		}
		if len(data) > maxAvatarBytes {
			writeError(w, http.StatusRequestEntityTooLarge, "Avatar too large (max 1.5MB)")
			return
		}
		if len(data) == 0 {
			writeError(w, http.StatusBadRequest, "Avatar file is empty")
			return
		}
		ext, ok := detectImage(data)
		if !ok {
			writeError(w, http.StatusBadRequest, "Unsupported image type (allowed: JPEG, PNG, GIF, WebP)")
			return
		}
		avatarData = data
		avatarExt = ext
	case errors.Is(err, http.ErrMissingFile):
		// 未上传头像：允许。
	default:
		writeError(w, http.StatusBadRequest, "Invalid avatar upload")
		return
	}

	// 预检查用户名是否存在，避免重复用户名也白算一次 Argon2。
	exists, err := s.store.UsernameExists(username)
	if err != nil {
		s.logger.Printf("register: check username: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	if exists {
		writeError(w, http.StatusConflict, "Username already exists")
		return
	}

	// Argon2id 哈希较耗时，放在事务外计算。
	hash, err := hashPassword(password)
	if err != nil {
		s.logger.Printf("register: hash password: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	now := s.now().Unix()
	var (
		usernameFinal string
		avatarFile    string // 头像文件名（如 "1.png"），写入后用于返回 avatarUrl
		avatarAbsPath string // 绝对路径，事务失败时用于清理已写文件
		sessionToken  string
		deviceID      string
	)

	err = s.store.InTx(func(q querier) error {
		// 事务内再次确认唯一性（唯一约束是最终兜底）。
		if _, err := findUserByUsername(q, username); err == nil {
			return errUsernameExists
		} else if !errors.Is(err, ErrNotFound) {
			return err
		}

		id, err := insertUser(q, username, hash, now)
		if err != nil {
			return err
		}

		if avatarProvided {
			// 头像保存为 /data/avatars/{userId}.{ext}
			filename := fmt.Sprintf("%d.%s", id, avatarExt)
			absPath := filepath.Join(s.cfg.AvatarDir, filename)
			if err := writeAvatarFile(absPath, avatarData); err != nil {
				return err
			}
			avatarAbsPath = absPath
			if err := setUserAvatar(q, id, filename); err != nil {
				return err
			}
			avatarFile = filename
		}

		// 建立/续期受信设备，并为新用户创建会话。
		deviceID, err = s.issueDeviceForPasswordLogin(q, r, now)
		if err != nil {
			return err
		}
		sessionToken, err = generateToken()
		if err != nil {
			return err
		}
		if err := insertSession(q, sessionToken, id, deviceID, now); err != nil {
			return err
		}
		usernameFinal = username
		return nil
	})
	if err != nil {
		// 事务回滚后清理可能已经落盘的头像文件。
		if avatarAbsPath != "" {
			_ = os.Remove(avatarAbsPath)
		}
		if errors.Is(err, errUsernameExists) {
			writeError(w, http.StatusConflict, "Username already exists")
			return
		}
		s.logger.Printf("register: tx: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	// 事务提交成功后再下发 Cookie。
	s.setSessionCookie(w, sessionToken)
	s.setDeviceCookie(w, deviceID)

	payload := userPayload{Username: usernameFinal}
	if avatarFile != "" {
		v := "/api/avatars/" + url.PathEscape(avatarFile)
		payload.AvatarURL = &v
	}
	writeJSON(w, http.StatusCreated, payload)
}

// ===== 登录 =====

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// handleLogin 处理 POST /api/auth/login（JSON {username, password}）。
// 用户名不存在与密码错误统一返回 401，避免账号枚举。
func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	username := strings.TrimSpace(req.Username)
	password := req.Password
	if username == "" || password == "" {
		writeError(w, http.StatusBadRequest, "Username and password are required")
		return
	}

	now := s.now()
	// 同一用户名 15 分钟内失败 ≥5 次 → 直接 429（不等待密码校验）。
	if s.limiter.Blocked(username, now) {
		w.Header().Set("Retry-After", "900")
		writeError(w, http.StatusTooManyRequests, "Too many attempts, try again later")
		return
	}

	user, err := s.store.GetUserByUsername(username)
	if err != nil && !errors.Is(err, ErrNotFound) {
		s.logger.Printf("login: query user: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	// 用户不存在时也跑一次同等代价的 Argon2 校验，避免通过响应耗时枚举用户名。
	var ok bool
	if user == nil {
		_, _ = verifyPassword(password, s.dummyHash)
	} else {
		ok, err = verifyPassword(password, user.PasswordHash)
		if err != nil {
			s.logger.Printf("login: verify password for user %d: %v", user.ID, err)
			ok = false
		}
	}
	if user == nil || !ok {
		s.limiter.Fail(username, now)
		writeError(w, http.StatusUnauthorized, "Incorrect username or password")
		return
	}
	s.limiter.Reset(username)

	ts := now.Unix()
	var (
		sessionToken string
		deviceID     string
	)
	err = s.store.InTx(func(q querier) error {
		var txErr error
		deviceID, txErr = s.issueDeviceForPasswordLogin(q, r, ts)
		if txErr != nil {
			return txErr
		}
		sessionToken, txErr = generateToken()
		if txErr != nil {
			return txErr
		}
		return insertSession(q, sessionToken, user.ID, deviceID, ts)
	})
	if err != nil {
		s.logger.Printf("login: create session: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}

	// 密码登录成功：下发新会话 Cookie，并续期/下发设备 Cookie。
	s.setSessionCookie(w, sessionToken)
	s.setDeviceCookie(w, deviceID)

	writeJSON(w, http.StatusOK, payloadFromUser(user))
}

// ===== 退出登录 =====

// handleLogout 处理 POST /api/auth/logout：删除当前会话并清空 wt_session Cookie。
// 受信设备 Cookie（wt_device）保留，方便下次免密登录/切换。
func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	sess := sessionFromContext(r.Context())
	if sess == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	if err := s.store.DeleteSession(sess.ID); err != nil {
		s.logger.Printf("logout: delete session: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}

// ===== 当前用户 =====

// handleMe 处理 GET /api/auth/me。
func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := userFromContext(r.Context())
	if user == nil {
		writeError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	writeJSON(w, http.StatusOK, payloadFromUser(user))
}

// ===== 受信设备免密切换 =====

type switchRequest struct {
	Username string `json:"username"`
}

// handleSwitch 处理 POST /api/auth/switch（JSON {username}）：
// 当前请求需带有效会话（由 requireSession 保证）与有效 wt_device。
// 受信设备可为任意已存在用户直接建立新会话（无需密码），实现家庭/个人内网免密切换。
func (s *Server) handleSwitch(w http.ResponseWriter, r *http.Request) {
	if !s.cfg.TrustedSwitch {
		writeError(w, http.StatusForbidden, "Trusted switch is disabled")
		return
	}

	deviceCookie, err := r.Cookie(deviceCookieName)
	if err != nil || deviceCookie.Value == "" {
		writeError(w, http.StatusForbidden, "Device not trusted")
		return
	}

	var req switchRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	username := strings.TrimSpace(req.Username)
	if username == "" {
		writeError(w, http.StatusBadRequest, "Username is required")
		return
	}

	errDeviceNotTrusted := errors.New("device not trusted")
	errUserNotFound := errors.New("user not found")

	now := s.now().Unix()
	var (
		newToken string
		target   *User
	)
	err = s.store.InTx(func(q querier) error {
		dev, err := findDeviceByID(q, deviceCookie.Value)
		if err != nil {
			if errors.Is(err, ErrNotFound) {
				return errDeviceNotTrusted
			}
			return err
		}
		if dev.ExpiresAt <= now {
			return errDeviceNotTrusted
		}

		u, err := findUserByUsername(q, username)
		if err != nil {
			if errors.Is(err, ErrNotFound) {
				return errUserNotFound
			}
			return err
		}

		token, err := generateToken()
		if err != nil {
			return err
		}
		if err := insertSession(q, token, u.ID, dev.ID, now); err != nil {
			return err
		}
		newToken = token
		target = u
		return nil
	})
	if err != nil {
		switch {
		case errors.Is(err, errDeviceNotTrusted):
			writeError(w, http.StatusForbidden, "Device not trusted")
		case errors.Is(err, errUserNotFound):
			writeError(w, http.StatusNotFound, "User not found")
		default:
			s.logger.Printf("switch: tx: %v", err)
			writeError(w, http.StatusInternalServerError, "Internal server error")
		}
		return
	}

	s.setSessionCookie(w, newToken)
	writeJSON(w, http.StatusOK, payloadFromUser(target))
}

// ===== 公开用户查询 =====

// handleListUsers 处理 GET /api/users：按注册顺序返回所有用户公开信息。
func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.store.ListUsers()
	if err != nil {
		s.logger.Printf("list users: %v", err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	list := make([]userPayload, 0, len(users))
	for _, u := range users {
		list = append(list, payloadFromUser(u))
	}
	writeJSON(w, http.StatusOK, list)
}

// handleGetUser 处理 GET /api/users/{name}：用于登录页输入用户名时的头像联动。
func (s *Server) handleGetUser(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	user, err := s.store.GetUserByUsername(name)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			writeError(w, http.StatusNotFound, "User not found")
			return
		}
		s.logger.Printf("get user %q: %v", name, err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	writeJSON(w, http.StatusOK, payloadFromUser(user))
}

// ===== 头像静态服务 =====

// avatarFilePattern 只允许 "{数字}.{小写扩展名}" 形式的文件名，防止路径穿越。
var avatarFilePattern = regexp.MustCompile(`^[0-9]+\.[a-z0-9]+$`)

// avatarContentTypes 明确指定 Content-Type，不依赖运行镜像中的 mime.types。
var avatarContentTypes = map[string]string{
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
	".gif":  "image/gif",
	".webp": "image/webp",
}

// handleAvatar 处理 GET /api/avatars/{file}：
// 返回头像文件并设置一年强缓存（文件名与用户 id 绑定，适合长期缓存）。
func (s *Server) handleAvatar(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "file")
	if !avatarFilePattern.MatchString(name) {
		writeError(w, http.StatusNotFound, "Avatar not found")
		return
	}
	contentType, ok := avatarContentTypes[strings.ToLower(filepath.Ext(name))]
	if !ok {
		writeError(w, http.StatusNotFound, "Avatar not found")
		return
	}

	f, err := os.Open(filepath.Join(s.cfg.AvatarDir, name))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeError(w, http.StatusNotFound, "Avatar not found")
			return
		}
		s.logger.Printf("open avatar %q: %v", name, err)
		writeError(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		writeError(w, http.StatusNotFound, "Avatar not found")
		return
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, name, stat.ModTime(), f)
}

// ===== 头像与设备辅助函数 =====

// detectImage 通过文件魔数识别图片类型，仅接受 JPEG / PNG / GIF / WebP（不支持 SVG，避免 XSS）。
func detectImage(data []byte) (ext string, ok bool) {
	switch {
	case len(data) >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF:
		return "jpg", true
	case len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}):
		return "png", true
	case len(data) >= 6 && (string(data[:6]) == "GIF87a" || string(data[:6]) == "GIF89a"):
		return "gif", true
	case len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		return "webp", true
	default:
		return "", false
	}
}

// writeAvatarFile 以“临时文件 + 重命名”的方式原子写入头像，避免异常中断留下半个文件。
func writeAvatarFile(absPath string, data []byte) error {
	dir := filepath.Dir(absPath)
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
	}
	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Chmod(0o644); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	if err := os.Rename(tmpName, absPath); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	return nil
}

// issueDeviceForPasswordLogin 在事务内完成“密码登录/注册成功后的受信设备处理”：
//   - 请求携带的 wt_device 存在且未过期：沿用原 token，并把 expires_at 续期为 now + 365 天；
//   - 否则：生成新的 32 字节随机 device token 并写入 devices 表。
//
// 返回值即 device token（同时作为 devices.id）。调用方在事务提交后下发 Cookie。
func (s *Server) issueDeviceForPasswordLogin(q querier, r *http.Request, now int64) (string, error) {
	if c, err := r.Cookie(deviceCookieName); err == nil && c.Value != "" {
		dev, err := findDeviceByID(q, c.Value)
		switch {
		case err == nil && dev.ExpiresAt > now:
			if err := updateDeviceExpiry(q, dev.ID, now+deviceTTLSeconds); err != nil {
				return "", err
			}
			return dev.ID, nil
		case err == nil:
			// 已过期：顺手删除旧记录，随后签发新设备。
			if err := deleteDeviceByID(q, dev.ID); err != nil {
				return "", err
			}
		case !errors.Is(err, ErrNotFound):
			return "", err
		}
	}

	token, err := generateToken()
	if err != nil {
		return "", err
	}
	if err := insertDevice(q, token, now, now+deviceTTLSeconds); err != nil {
		return "", err
	}
	return token, nil
}
