package main

import (
	"database/sql"
	"errors"
	"net/url"
	"strings"

	_ "modernc.org/sqlite" // 纯 Go SQLite 驱动，无需 CGO，便于在 alpine 中静态编译
)

var (
	// ErrNotFound 表示查询的记录不存在。
	ErrNotFound = errors.New("not found")
	// errUsernameExists 表示用户名已被占用（注册冲突）。
	errUsernameExists = errors.New("username already exists")
)

// schemaSQL 为首次启动时执行的建表语句（幂等）。
// 时间字段统一使用 Unix 秒（INTEGER），避免时区与格式解析问题。
const schemaSQL = `
CREATE TABLE IF NOT EXISTS users (
	id            INTEGER PRIMARY KEY AUTOINCREMENT,
	username      TEXT    UNIQUE NOT NULL,
	password_hash TEXT    NOT NULL,
	avatar_path   TEXT,
	created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
	id           TEXT    PRIMARY KEY,
	user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	device_id    TEXT    NOT NULL,
	created_at   INTEGER NOT NULL,
	last_seen_at INTEGER NOT NULL,
	expires_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS devices (
	id         TEXT    PRIMARY KEY,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_expires_at ON devices(expires_at);
`

// DB 封装 SQLite 连接与数据访问方法。
type DB struct {
	sql *sql.DB
}

// querier 抽象 *sql.DB 与 *sql.Tx 的公共能力，
// 使同一套查询函数既能在事务内使用，也能直接使用。
type querier interface {
	Exec(query string, args ...any) (sql.Result, error)
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
}

// User 对应 users 表的一行。
type User struct {
	ID           int64
	Username     string
	PasswordHash string
	AvatarPath   sql.NullString // 头像文件名（如 "1.png"），无头像时为 NULL
	CreatedAt    int64
}

// Session 对应 sessions 表的一行。
type Session struct {
	ID         string
	UserID     int64
	DeviceID   string
	CreatedAt  int64
	LastSeenAt int64
	ExpiresAt  int64
}

// Device 对应 devices 表的一行（受信设备）。
type Device struct {
	ID        string
	CreatedAt int64
	ExpiresAt int64
}

// openDB 打开 SQLite 数据库并自动建表。
// DSN 通过 _pragma 参数启用 WAL、busy_timeout 与外键约束。
func openDB(path string) (*DB, error) {
	u := url.URL{Scheme: "file", Path: path}
	q := url.Values{}
	q.Add("_pragma", "journal_mode(WAL)")
	q.Add("_pragma", "busy_timeout(5000)")
	q.Add("_pragma", "foreign_keys(1)")
	q.Add("_pragma", "synchronous(NORMAL)")
	u.RawQuery = q.Encode()

	sqlDB, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, err
	}
	// 个人部署场景并发很低：单连接即可彻底避免 SQLITE_BUSY，
	// 同时保证每个连接上的 PRAGMA 设置一致。
	sqlDB.SetMaxOpenConns(1)

	if err := sqlDB.Ping(); err != nil {
		sqlDB.Close()
		return nil, err
	}
	if _, err := sqlDB.Exec(schemaSQL); err != nil {
		sqlDB.Close()
		return nil, err
	}
	return &DB{sql: sqlDB}, nil
}

// Close 关闭数据库连接。
func (d *DB) Close() error {
	return d.sql.Close()
}

// InTx 在一个事务中执行 fn；fn 返回错误时自动回滚。
func (d *DB) InTx(fn func(q querier) error) error {
	tx, err := d.sql.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() // 已提交后 Rollback 返回 ErrTxDone，可安全忽略
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// CleanupExpired 清理已过期的会话与设备记录（由后台定时任务调用）。
func (d *DB) CleanupExpired(now int64) error {
	if _, err := d.sql.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, now); err != nil {
		return err
	}
	if _, err := d.sql.Exec(`DELETE FROM devices WHERE expires_at <= ?`, now); err != nil {
		return err
	}
	return nil
}

// ---------- 用户 ----------

// scanUser 从单行结果中读取用户字段；列顺序必须与查询语句一致。
func scanUser(scan func(dest ...any) error) (*User, error) {
	var u User
	if err := scan(&u.ID, &u.Username, &u.PasswordHash, &u.AvatarPath, &u.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &u, nil
}

const userColumns = `id, username, password_hash, avatar_path, created_at`

// UsernameExists 判断用户名是否已存在（用于注册前的快速检查）。
func (d *DB) UsernameExists(username string) (bool, error) {
	var one int
	err := d.sql.QueryRow(`SELECT 1 FROM users WHERE username = ?`, username).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// GetUserByUsername 按用户名精确查询（区分大小写）。
func (d *DB) GetUserByUsername(username string) (*User, error) {
	return findUserByUsername(d.sql, username)
}

// ListUsers 按注册顺序返回所有公开用户信息。
func (d *DB) ListUsers() ([]*User, error) {
	rows, err := d.sql.Query(`SELECT ` + userColumns + ` FROM users ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]*User, 0)
	for rows.Next() {
		u, err := scanUser(rows.Scan)
		if err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func findUserByUsername(q querier, username string) (*User, error) {
	row := q.QueryRow(`SELECT `+userColumns+` FROM users WHERE username = ?`, username)
	return scanUser(row.Scan)
}

// insertUser 插入新用户并返回自增 id。
// 唯一约束冲突统一转换为 errUsernameExists，便于上层返回 409。
func insertUser(q querier, username, passwordHash string, now int64) (int64, error) {
	res, err := q.Exec(
		`INSERT INTO users (username, password_hash, avatar_path, created_at) VALUES (?, ?, NULL, ?)`,
		username, passwordHash, now,
	)
	if err != nil {
		if isUniqueConstraintErr(err) {
			return 0, errUsernameExists
		}
		return 0, err
	}
	return res.LastInsertId()
}

func setUserAvatar(q querier, userID int64, avatarPath string) error {
	_, err := q.Exec(`UPDATE users SET avatar_path = ? WHERE id = ?`, avatarPath, userID)
	return err
}

// isUniqueConstraintErr 判断是否 SQLite 唯一约束冲突。
func isUniqueConstraintErr(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "UNIQUE constraint failed") || strings.Contains(msg, "constraint failed")
}

// ---------- 会话 ----------

// GetSessionWithUser 查询会话及其所属用户（一次 JOIN，避免两次往返）。
func (d *DB) GetSessionWithUser(sessionID string) (*Session, *User, error) {
	return sessionWithUser(d.sql, sessionID)
}

func sessionWithUser(q querier, sessionID string) (*Session, *User, error) {
	row := q.QueryRow(`
		SELECT s.id, s.user_id, s.device_id, s.created_at, s.last_seen_at, s.expires_at,
		       u.id, u.username, u.password_hash, u.avatar_path, u.created_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.id = ?`, sessionID)

	var s Session
	var u User
	err := row.Scan(
		&s.ID, &s.UserID, &s.DeviceID, &s.CreatedAt, &s.LastSeenAt, &s.ExpiresAt,
		&u.ID, &u.Username, &u.PasswordHash, &u.AvatarPath, &u.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	return &s, &u, nil
}

// insertSession 写入新会话，初始 expiresAt = now + 90 天。
func insertSession(q querier, token string, userID int64, deviceID string, now int64) error {
	_, err := q.Exec(
		`INSERT INTO sessions (id, user_id, device_id, created_at, last_seen_at, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		token, userID, deviceID, now, now, now+sessionTTLSeconds,
	)
	return err
}

// TouchSession 更新会话的 last_seen_at 与 expires_at（滑动续期时使用）。
func (d *DB) TouchSession(sessionID string, lastSeenAt, expiresAt int64) error {
	_, err := d.sql.Exec(
		`UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?`,
		lastSeenAt, expiresAt, sessionID,
	)
	return err
}

// DeleteSession 删除单个会话（退出登录时使用）。
func (d *DB) DeleteSession(sessionID string) error {
	_, err := d.sql.Exec(`DELETE FROM sessions WHERE id = ?`, sessionID)
	return err
}

// ---------- 设备 ----------

func findDeviceByID(q querier, id string) (*Device, error) {
	var dev Device
	err := q.QueryRow(`SELECT id, created_at, expires_at FROM devices WHERE id = ?`, id).
		Scan(&dev.ID, &dev.CreatedAt, &dev.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &dev, nil
}

func insertDevice(q querier, id string, now, expiresAt int64) error {
	_, err := q.Exec(
		`INSERT INTO devices (id, created_at, expires_at) VALUES (?, ?, ?)`,
		id, now, expiresAt,
	)
	return err
}

func updateDeviceExpiry(q querier, id string, expiresAt int64) error {
	_, err := q.Exec(`UPDATE devices SET expires_at = ? WHERE id = ?`, expiresAt, id)
	return err
}

func deleteDeviceByID(q querier, id string) error {
	_, err := q.Exec(`DELETE FROM devices WHERE id = ?`, id)
	return err
}
