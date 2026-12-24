package main

import (
	"os"
	"path/filepath"
	"strings"
)

// Config 保存后端运行所需的全部配置，全部来自环境变量，便于容器化部署。
type Config struct {
	// DataDir 数据根目录，SQLite 数据库与头像文件都存放在这里（默认 /data）。
	DataDir string
	// DBPath SQLite 数据库文件路径（默认 {DataDir}/web-tracking.db）。
	DBPath string
	// AvatarDir 头像文件目录（默认 {DataDir}/avatars）。
	AvatarDir string
	// Addr HTTP 监听地址（默认 :8080）。
	Addr string
	// SecureCookies 为 true 时 Cookie 带 Secure 属性，仅在 HTTPS 部署时开启。
	SecureCookies bool
	// TrustedSwitch 控制是否允许受信设备免密切换用户（默认开启；公网暴露时可关闭）。
	TrustedSwitch bool
}

// loadConfig 从环境变量读取配置并填充默认值。
func loadConfig() Config {
	dataDir := strings.TrimSpace(os.Getenv("WT_DATA_DIR"))
	if dataDir == "" {
		dataDir = "/data"
	}
	addr := strings.TrimSpace(os.Getenv("WT_LISTEN_ADDR"))
	if addr == "" {
		addr = ":8080"
	}
	return Config{
		DataDir:       dataDir,
		DBPath:        filepath.Join(dataDir, "web-tracking.db"),
		AvatarDir:     filepath.Join(dataDir, "avatars"),
		Addr:          addr,
		SecureCookies: envBool("WT_SECURE_COOKIES", false),
		TrustedSwitch: envBool("WT_TRUSTED_SWITCH", true),
	}
}

// envBool 解析布尔环境变量：on/1/true/yes 视为真，off/0/false/no 视为假；
// 未设置或无法识别时返回默认值 def。
func envBool(key string, def bool) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	switch v {
	case "on", "1", "true", "yes":
		return true
	case "off", "0", "false", "no":
		return false
	default:
		return def
	}
}
