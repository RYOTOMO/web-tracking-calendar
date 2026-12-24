package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/argon2"
)

// ---------- 随机 token ----------

// tokenBytes 为会话 token 与设备 token 的随机字节数（32 字节 = 256 bit）。
const tokenBytes = 32

// generateToken 生成 32 字节随机 token，并以无填充 base64url 编码（43 个字符）。
func generateToken() (string, error) {
	b := make([]byte, tokenBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// ---------- Argon2id 密码哈希 ----------

// argon2Params 描述 Argon2id 的代价参数，编码进哈希字符串以便未来升级参数后仍可校验旧密码。
type argon2Params struct {
	memory      uint32
	iterations  uint32
	parallelism uint8
	saltLen     uint32
	keyLen      uint32
}

// defaultArgon2Params 为定稿参数：time=3, memory=64MB, threads=2, keylen=32, salt=16B。
var defaultArgon2Params = argon2Params{
	memory:      64 * 1024,
	iterations:  3,
	parallelism: 2,
	saltLen:     16,
	keyLen:      32,
}

// hashPassword 使用 Argon2id 计算密码哈希，
// 输出 PHC 标准格式：$argon2id$v=19$m=65536,t=3,p=2$<salt>$<hash>。
func hashPassword(password string) (string, error) {
	p := defaultArgon2Params
	salt := make([]byte, p.saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, p.iterations, p.memory, p.parallelism, p.keyLen)
	return fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, p.memory, p.iterations, p.parallelism,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(hash),
	), nil
}

// verifyPassword 按哈希字符串中记录的参数重新计算并做常量时间比较。
func verifyPassword(password, encoded string) (bool, error) {
	p, salt, want, err := parseArgon2Hash(encoded)
	if err != nil {
		return false, err
	}
	got := argon2.IDKey([]byte(password), salt, p.iterations, p.memory, p.parallelism, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// parseArgon2Hash 解析 PHC 格式的 argon2id 哈希字符串。
func parseArgon2Hash(encoded string) (argon2Params, []byte, []byte, error) {
	var p argon2Params
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return p, nil, nil, errors.New("invalid argon2id hash format")
	}
	if parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return p, nil, nil, errors.New("unsupported argon2 version")
	}
	var par uint32
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &p.memory, &p.iterations, &par); err != nil {
		return p, nil, nil, fmt.Errorf("invalid argon2 params: %w", err)
	}
	if p.memory == 0 || p.iterations == 0 || par == 0 || par > 255 {
		return p, nil, nil, errors.New("argon2 params out of range")
	}
	p.parallelism = uint8(par)

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return p, nil, nil, fmt.Errorf("invalid argon2 salt: %w", err)
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return p, nil, nil, fmt.Errorf("invalid argon2 hash: %w", err)
	}
	if len(salt) < 8 || len(hash) < 16 {
		return p, nil, nil, errors.New("argon2 salt or hash too short")
	}
	return p, salt, hash, nil
}

// ---------- 登录限速（内存滑动窗口） ----------

const (
	// loginFailureLimit 为窗口内允许的最大失败次数，达到后返回 429。
	loginFailureLimit = 5
	// loginFailureWindow 为失败次数统计窗口（15 分钟）。
	loginFailureWindow = 15 * time.Minute
	// limiterSweepThreshold 为 map 中 key 数量阈值，超过时顺带清理过期条目，防止内存无限增长。
	limiterSweepThreshold = 10000
)

// loginLimiter 按用户名记录近期登录失败时间戳。
// 第一版仅存内存：容器重启后计数清零，后续可持久化到 SQLite。
type loginLimiter struct {
	mu       sync.Mutex
	failures map[string][]time.Time
}

func newLoginLimiter() *loginLimiter {
	return &loginLimiter{failures: make(map[string][]time.Time)}
}

// pruneLocked 丢弃 key 中已经滑出窗口的失败记录；调用方需持有 l.mu。
func (l *loginLimiter) pruneLocked(key string, now time.Time) {
	cutoff := now.Add(-loginFailureWindow)
	list := l.failures[key]
	if len(list) == 0 {
		return
	}
	kept := list[:0]
	for _, t := range list {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) == 0 {
		delete(l.failures, key)
		return
	}
	l.failures[key] = kept
}

// Blocked 判断该用户名在 15 分钟内是否已失败 ≥5 次。
func (l *loginLimiter) Blocked(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pruneLocked(key, now)
	return len(l.failures[key]) >= loginFailureLimit
}

// Fail 记录一次登录失败。
func (l *loginLimiter) Fail(key string, now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pruneLocked(key, now)
	l.failures[key] = append(l.failures[key], now)
	if len(l.failures) > limiterSweepThreshold {
		l.sweepLocked(now)
	}
}

// Reset 在登录成功后清除该用户名的失败记录。
func (l *loginLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.failures, key)
}

// sweepLocked 清理整个 map 中已过期的 key；调用方需持有 l.mu。
func (l *loginLimiter) sweepLocked(now time.Time) {
	for key := range l.failures {
		l.pruneLocked(key, now)
	}
}
