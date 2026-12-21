FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS build
ARG GOPROXY=https://goproxy.cn,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/internal/webui/dist ./internal/webui/dist
RUN CGO_ENABLED=0 GOOS=linux go build -buildvcs=false -trimpath -ldflags="-s -w" -o /out/paper-pavilion ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache tzdata su-exec
WORKDIR /app
COPY --from=build /out/paper-pavilion /app/paper-pavilion
COPY --chmod=755 docker-entrypoint.sh /app/docker-entrypoint.sh
EXPOSE 8080
ENV PORT=8080 \
    LIBRARY_DIR=/library \
    DATA_DIR=/data \
    TZ=Asia/Shanghai \
    PUID=1000 \
    PGID=1000 \
    AUTH_DISABLED=false \
    SCAN_ON_START=true
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/healthz" || exit 1
ENTRYPOINT ["/app/docker-entrypoint.sh"]
