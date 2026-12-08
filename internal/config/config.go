package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config is the process configuration loaded from environment variables.
type Config struct {
	Port         string
	LibraryDir   string
	DataDir      string
	BasePath     string
	AuthPassword string
	AuthDisabled bool
	ScanInterval time.Duration
	ScanOnStart  bool
	PUID         int
	PGID         int
	TZ           string
}

// Load reads configuration from the environment. Empty values use defaults.
func Load() (Config, error) {
	cfg := Config{
		Port:         envOr("PORT", "8080"),
		LibraryDir:   envOr("LIBRARY_DIR", "./library"),
		DataDir:      envOr("DATA_DIR", "./data"),
		AuthPassword: os.Getenv("AUTH_PASSWORD"),
		ScanOnStart:  true,
		// Passwordless is the default for a trusted home LAN. Setting
		// AUTH_PASSWORD opts back in; AUTH_DISABLED can override either way.
		AuthDisabled: true,
		PUID:         1000,
		PGID:         1000,
		TZ:           envOr("TZ", "Asia/Shanghai"),
	}

	base, err := normalizeBasePath(os.Getenv("BASE_PATH"))
	if err != nil {
		return Config{}, err
	}
	cfg.BasePath = base

	if raw := strings.TrimSpace(os.Getenv("SCAN_INTERVAL")); raw != "" {
		d, err := time.ParseDuration(raw)
		if err != nil {
			return Config{}, fmt.Errorf("SCAN_INTERVAL: %w", err)
		}
		if d < 0 {
			return Config{}, fmt.Errorf("SCAN_INTERVAL must not be negative")
		}
		cfg.ScanInterval = d
	}

	if raw := strings.TrimSpace(os.Getenv("SCAN_ON_START")); raw != "" {
		v, err := parseBool(raw)
		if err != nil {
			return Config{}, fmt.Errorf("SCAN_ON_START: %w", err)
		}
		cfg.ScanOnStart = v
	}

	if raw := strings.TrimSpace(os.Getenv("AUTH_DISABLED")); raw != "" {
		v, err := parseBool(raw)
		if err != nil {
			return Config{}, fmt.Errorf("AUTH_DISABLED: %w", err)
		}
		cfg.AuthDisabled = v
	} else if cfg.AuthPassword != "" {
		cfg.AuthDisabled = false
	}

	if raw := strings.TrimSpace(os.Getenv("PUID")); raw != "" {
		v, err := parseID(raw, "PUID")
		if err != nil {
			return Config{}, err
		}
		cfg.PUID = v
	}
	if raw := strings.TrimSpace(os.Getenv("PGID")); raw != "" {
		v, err := parseID(raw, "PGID")
		if err != nil {
			return Config{}, err
		}
		cfg.PGID = v
	}

	return cfg, nil
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func parseBool(raw string) (bool, error) {
	switch strings.ToLower(raw) {
	case "true", "1", "yes":
		return true, nil
	case "false", "0", "no":
		return false, nil
	default:
		return false, fmt.Errorf("invalid boolean %q", raw)
	}
}

func parseID(raw, name string) (int, error) {
	v, err := strconv.Atoi(raw)
	if err != nil || v < 0 {
		return 0, fmt.Errorf("%s must be a non-negative integer", name)
	}
	return v, nil
}

func normalizeBasePath(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "/" {
		return "", nil
	}
	if !strings.HasPrefix(raw, "/") {
		return "", fmt.Errorf("BASE_PATH must start with /")
	}
	if strings.Contains(raw, "..") {
		return "", fmt.Errorf("BASE_PATH must not contain ..")
	}
	return strings.TrimRight(raw, "/"), nil
}
