package main

import (
	"log"
	"net/http"
	"os"

	"paper-pavilion/internal/config"
	"paper-pavilion/internal/httpapi"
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

	log.Printf("纸间阁监听 :%s，漫画目录 %s，数据目录 %s", cfg.Port, cfg.LibraryDir, cfg.DataDir)
	log.Printf("警告：M1 尚未实现认证，请勿将服务暴露到公网")

	if err := http.ListenAndServe(":"+cfg.Port, httpapi.New(cfg)); err != nil {
		log.Fatalf("服务启动失败: %v", err)
	}
}
