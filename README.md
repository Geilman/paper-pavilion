# 纸间阁

运行在 NAS Docker 中的 ZIP 漫画库与阅读器。把漫画压缩包放进一个目录，纸间阁负责扫描、整理书目、记录阅读进度，并在浏览器里直接阅读。

当前进度：**M3（写操作）**。已有扫描、书目数据库、`library.yaml` 元数据、首页全部漫画（封面网格 / 列表、搜索、作者 / 标签 / 评分筛选与排序）、书详情页、单页 / 双页 / 连续滚动阅读、阅读进度与书签、深色模式、评分与元数据编辑、页改名 / 删除、整本改名 / 回收站 / 恢复 / 永久删除、缩略图密度、Docker 镜像；认证与服务端搜索将在 M4 加入。

## 快速开始（Docker Compose）

```bash
mkdir -p library data
cp /path/to/*.zip library/
docker compose up -d --build
```

浏览器打开 `http://<NAS-IP>:8080`。首次启动会自动扫描，也可以点页面上的「扫描书库」。

- `./library` 放漫画，挂载到容器 `/library`。
- `./data` 存数据库与缓存，挂载到容器 `/data`。
- 两个目录都需要读写权限：页改写、整本改名与回收站都会写回漫画目录。

## 本地开发

依赖 Go 1.27+、Node.js 22+。

```bash
cd web && npm ci && npm run build
cd .. && go run ./cmd/server
```

默认读取 `./library` 与 `./data`。也可以：

```bash
make web    # 构建前端
make test   # go test ./...
make build  # 构建到 bin/paper-pavilion
make docker # 构建镜像 paper-pavilion:dev
```

## 书库目录

扫描只处理书库根目录第一层的 `.zip` / `.cbz`，不递归子目录，忽略隐藏文件与 `.paper-pavilion/`。

```
library/
├── [作者A] 第一本.zip
├── [作者B] 第二本.cbz
├── library.yaml
└── .paper-pavilion/
    └── trash/              # 移入回收站的压缩包
```

书名解析：去掉扩展名后，开头的连续 `[...]` / `【...】` 中第一组是作者，其余组丢弃，剩余部分为标题；没有括号时整个名字作标题，作者记为「未知作者」。`library.yaml` 中的显式字段优先。

## library.yaml

以**根目录下的文件名（含扩展名）**为键，大小写敏感。文件可以手改，服务会在下一次请求时检测 mtime 并重新载入。

```yaml
version: 1
defaults:
  reading_direction: rtl   # rtl（日漫）或 ltr（美漫/国漫）
authors:
  六角康:
    aliases: [rokkaku yasosuke]
books:
  "[六角康] 测试漫画.zip":
    title: 测试漫画
    author: 六角康
    tags: [短篇, 黑白]
    rating: 4
    reading_direction: rtl
    cover: pages/001.jpg
    note: 手写备注
```

- `title`、`author`、`tags`、`rating`（1–5）、`reading_direction`、`cover`、`note` 可覆盖解析结果。
- 整本改名会同步移动 YAML 键；移入回收站时条目保留，永久删除时才移除。
- `authors` 的 `aliases` 把不同写法的作者归到规范名。
- 程序写回 YAML 时会保留未知字段，但可能丢失注释与原始键序；手工编辑前建议先备份。

## 写操作与回收站

- 页改名 / 删除会原子重写 ZIP：先生成同目录临时包，成功后再替换；失败时原包不变。进度与书签按页名重映射，被删页上的书签一并清除。
- 整本改名只改 ZIP 文件名，并同步 YAML 键与数据库；书 id、进度、书签保留。外部改名会被视为新书。
- 「移入回收站」把文件移到 `.paper-pavilion/trash/`，可恢复；原文件名被占用时恢复返回冲突，不会自动改名。永久删除会移除 ZIP、数据库记录与 YAML 条目。
- 写操作期间同一本书加锁，重复请求返回 `book_busy`；扫描遇到与回收站同名的文件会报错而不是覆盖记录。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 监听端口 |
| `LIBRARY_DIR` | `./library` | 漫画目录 |
| `DATA_DIR` | `./data` | 数据目录（SQLite、缩略图） |
| `SCAN_ON_START` | `true` | 启动时扫描 |
| `SCAN_INTERVAL` | `0` | 定时扫描间隔，如 `30m`；`0` 关闭 |
| `TZ` | `Asia/Shanghai` | 时区 |

以下变量已被配置层接受，但对应功能尚未实现：`BASE_PATH`、`AUTH_PASSWORD`、`AUTH_DISABLED`、`PUID`、`PGID`。

## 安全提示

**当前版本没有登录认证。** 只应在可信内网使用，不要把端口直接映射到公网。认证、反向代理子路径与速率限制计划在 M4 完成。

## 备份

漫画 ZIP 是书的真相源；纸间阁的附加数据是：

- `library/library.yaml`：标题、作者、标签、评分等元数据
- `data/`：SQLite 数据库（阅读进度、历史、书签、回收站索引）、缩略图缓存
- `library/.paper-pavilion/`：回收站文件

定期一起备份即可。`data/` 丢失不会损坏漫画文件，但会丢失阅读记录。

## 技术结构

- 后端：Go 单二进制 + `chi` + 纯 Go SQLite（`modernc.org/sqlite`），前端构建产物通过 `go:embed` 内嵌。
- 前端：React 19、TypeScript、Vite、Tailwind CSS v4、TanStack Query。
- 字体：LXGW WenKai（霞鹜文楷），WOFF2 自托管，SIL Open Font License 1.1，许可证见 `web/public/fonts/OFL.txt`。

```
cmd/server/          程序入口
internal/archive/    ZIP 页列表、自然排序、编码处理、原子重写
internal/booklock/   按书的写操作锁
internal/config/     环境变量
internal/httpapi/    HTTP API 与 SPA 静态资源
internal/library/    library.yaml 读写与书名解析
internal/scanner/    书库扫描与缺失标记
internal/store/      SQLite
internal/webui/      内嵌前端产物
web/                 React 前端源码
```

## 里程碑

- **M1**：扫描、SQLite、library.yaml、书架 / 作者页 / 全部漫画、Docker。
- **M2**：书详情与页面缩略图、单页 / 双页 / 连续滚动阅读器、阅读进度、历史、书签、深色模式、评分与元数据编辑。
- **M3（当前）**：页删除 / 改名、整本改名 / 删除 / 回收站、缩略图密度、首页全部漫画改版（搜索、作者 / 标签 / 评分筛选、封面与列表视图）、设置页。
- **M4**：服务端搜索、认证、移动端打磨、`BASE_PATH`、镜像瘦身。
