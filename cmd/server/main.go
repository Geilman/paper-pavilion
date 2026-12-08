package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/config"
	"paper-pavilion/internal/httpapi"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/scanner"
	"paper-pavilion/internal/store"
	"paper-pavilion/internal/thumbs"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("配置错误: %v", err)
	}
	if err := os.MkdirAll(cfg.LibraryDir, 0o755); err != nil {
		log.Fatalf("无法创建漫画目录 %s: %v", cfg.LibraryDir, err)
	}
	if err := os.MkdirAll(cfg.DataDir, 0o755); err != nil {
		log.Fatalf("无法创建数据目录 %s: %v", cfg.DataDir, err)
	}

	st, err := store.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("无法打开数据库: %v", err)
	}
	defer st.Close()

	lib, err := library.Open(filepath.Join(cfg.LibraryDir, "library.yaml"))
	if err != nil {
		log.Fatalf("无法读取 library.yaml: %v", err)
	}
	if removed, err := archive.CleanupTemps(cfg.LibraryDir); err != nil {
		log.Printf("清理临时文件失败: %v", err)
	} else if removed > 0 {
		log.Printf("已清理 %d 个未完成的压缩包临时文件", removed)
	}
	sc := scanner.New(st, cfg.LibraryDir)
	th, err := thumbs.New(filepath.Join(cfg.DataDir, "thumbs"))
	if err != nil {
		log.Fatalf("无法初始化缩略图缓存: %v", err)
	}

	ctx := context.Background()
	if cfg.ScanOnStart {
		sc.Start(ctx)
	}
	if cfg.ScanInterval > 0 {
		go func() {
			ticker := time.NewTicker(cfg.ScanInterval)
			defer ticker.Stop()
			for range ticker.C {
				sc.Start(ctx)
			}
		}()
	}

	log.Printf("纸间阁监听 :%s，漫画目录 %s，数据目录 %s", cfg.Port, cfg.LibraryDir, cfg.DataDir)
	log.Printf("警告：尚未实现认证，请勿将服务暴露到公网")

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           httpapi.New(httpapi.Deps{Config: cfg, Store: st, Library: lib, Scanner: sc, Thumbs: th}),
		ReadHeaderTimeout: 10 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("服务启动失败: %v", err)
	}
}
