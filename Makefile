.PHONY: dev web build test docker

dev: ## 本地运行（需先构建前端）
	go run ./cmd/server

web: ## 构建前端并写入 internal/webui/dist
	cd web && npm run build

build: web ## 构建本机二进制
	go build -buildvcs=false -o bin/paper-pavilion ./cmd/server

test: ## 运行 Go 测试
	go test ./...

docker: ## 构建 Docker 镜像
	docker build -t paper-pavilion:dev .
