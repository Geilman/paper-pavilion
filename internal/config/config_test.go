package config

import "testing"

func TestLoadDefaults(t *testing.T) {
	for _, k := range []string{"PORT", "LIBRARY_DIR", "DATA_DIR", "BASE_PATH", "AUTH_USERNAME", "AUTH_PASSWORD", "AUTH_DISABLED", "SCAN_INTERVAL", "SCAN_ON_START", "PUID", "PGID", "TZ"} {
		t.Setenv(k, "")
	}
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Port != "8080" || cfg.LibraryDir != "./library" || cfg.DataDir != "./data" {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
	if cfg.ScanInterval != 0 || !cfg.ScanOnStart || cfg.AuthDisabled {
		t.Fatalf("unexpected feature defaults: %+v", cfg)
	}
	if cfg.AuthUsername != "root" || cfg.AuthPassword != "" {
		t.Fatalf("unexpected auth defaults: %+v", cfg)
	}
}

func TestLoadNormalizesBasePath(t *testing.T) {
	t.Setenv("BASE_PATH", "/comics/")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.BasePath != "/comics" {
		t.Fatalf("got %q", cfg.BasePath)
	}
}

func TestLoadRejectsBasePathWithoutSlash(t *testing.T) {
	t.Setenv("BASE_PATH", "comics")
	if _, err := Load(); err == nil {
		t.Fatal("expected error")
	}
}

func TestLoadAuthUsernameEnv(t *testing.T) {
	t.Setenv("AUTH_USERNAME", "alice")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.AuthUsername != "alice" {
		t.Fatalf("got %q", cfg.AuthUsername)
	}
}

func TestLoadExplicitAuthDisabledWins(t *testing.T) {
	t.Setenv("AUTH_PASSWORD", "env password")
	t.Setenv("AUTH_DISABLED", "true")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.AuthDisabled {
		t.Fatal("AUTH_DISABLED=true should override AUTH_PASSWORD")
	}
}
