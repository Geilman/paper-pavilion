# 纸间阁

运行在 NAS Docker 中的 ZIP 漫画库与阅读器。把漫画压缩包放进一个目录，纸间阁负责扫描、整理书目、记录阅读进度，并在浏览器里直接阅读。

当前进度：**M5（书库管理与 AI 元数据助手）**。已有扫描、书目数据库、`library.yaml` 元数据、首页全部漫画（封面网格 / 作者或系列分组 / 无封面列表、多选批量编辑、行内元数据编辑、服务端搜索与作者 / 标签 / 系列 / 语言 / 评分 / 完整度筛选排序、服务端分页、封面/分组视图可调每行 6 / 8 / 10 部）、书详情页（不展示封面大图、文件名可下载、浮动编辑窗、语言与无修正元数据、裁剪页面新建封面、AI 补全建议、顶栏路径导航（漫画库 / 作者 / 漫画名称））、封面与列表条目右键菜单（编辑详情 / 删除）、作者详情页、单页 / 双页 / 连续滚动阅读（默认从左向右）、阅读进度、深色主题（固定深色 + 细线网格背景）、评分与元数据编辑、标签重命名 / 合并 / 删除、页改名 / 删除、整本改名 / 回收站 / 恢复 / 永久删除、缩略图密度、单用户密码认证、`BASE_PATH` 子路径、ZIP 读取缓存、非 root 容器与 Docker 镜像。界面打磨包括整体字号放大 50%、书库页顶部头图、手机筛选折叠、手机列表行内元数据、阅读器「显示」浮层、统一主 / 次 / 危险按钮层级与设置分区导航。

图片加载优化：ZIP 缓存内按条目名建索引、页列表只排一次；请求宽度不小于原图时直接返回原始字节，跳过解码与重编码；缩略图并发 4，小图使用更快的缩放算法；带版本参数的图片响应使用一年 immutable 缓存。

## 快速开始（Docker Compose）

```bash
mkdir -p library data
cp /path/to/*.zip library/
docker compose up -d --build
```

浏览器打开 `http://<NAS-IP>:8080`。默认无密码访问；首次启动会自动扫描，也可以在设置页重新扫描。

- `./library` 放漫画，挂载到容器 `/library`。
- `./data` 存数据库与缓存，挂载到容器 `/data`。
- 两个目录都需要读写权限：页改写、整本改名与回收站都会写回漫画目录。

## 目标设备

以一台四盘位 NAS 为部署目标，镜像按 `linux/amd64` 构建：

| 项目 | 规格 |
| --- | --- |
| 机型 | Z4 四盘位 NAS |
| CPU | Intel Celeron J4125，4 核 2.7 GHz |
| 核显 | Intel UHD Graphics 600 |
| 内存 | 8 GB DDR4 2400 MHz |
| 系统盘 | 16 GB eMMC 5.1 |
| 存储 | 3.5 英寸 SATA 3.0 ×4，M.2 NVMe ×1 |
| 网络 | 2.5GbE RJ-45 ×2 |
| 架构 | `linux/amd64` |

## NAS 部署配置（当前实例）

NAS Docker 里建容器时使用下面这组配置；`/library` 与 `/data` 都必须勾选读写，删除页、整本改名、回收站和新建封面都要写回漫画目录。

镜像已经把端口、目录、时区、`PUID/PGID`、无密码访问与启动扫描写成默认环境变量。NAS 的「环境」页可以留空，只需要正确设置端口映射和两个目录挂载；要改用户或密码时再覆盖对应变量。

| 项目 | 值 |
| --- | --- |
| 镜像 | `paper-pavilion:latest`（`linux/amd64`） |
| 端口 | 宿主 `18081` → 容器 `8080` |
| 漫画目录 | `/我的文件/漫画图集/本子/comics` → `/library`（读写） |
| 数据目录 | `/SSD/paper-pavilion/data` → `/data`（读写） |
| 运行用户 | `PUID=1000`、`PGID=1000` |
| 时区 | `TZ=Asia/Shanghai` |
| 访问密码 | `AUTH_DISABLED=true`（内网无密码） |
| 启动扫描 | `SCAN_ON_START=true` |

镜像内默认 `AUTH_DISABLED=true`。要启用密码，必须同时设置 `AUTH_DISABLED=false` 和 `AUTH_PASSWORD`；显式 `AUTH_DISABLED=true` 的优先级高于密码。

当前实例的删除 / 回收站已验证可用，前提是 `/library` 为读写挂载，且目录属主允许 `PUID:PGID` 创建文件。若仍报 `permission denied`：

1. 先确认「文件夹路径」里 `/library` 的「只读」没有勾选；Docker 的「能力」页不是挂载读写开关。
2. 把宿主机漫画目录属主改为 `1000:1000`；或在容器环境里加 `CHOWN_LIBRARY=true` 后**重新创建**容器（只重启不生效），入口脚本会非递归 chown 书库根目录。
3. 临时用 `PUID=0`、`PGID=0` 重建容器可快速判断是不是权限问题；root 能写而 1000 不能写，就是属主/ACL 问题。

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
version: 2
defaults:
  reading_direction: ltr   # ltr（默认，国漫/美漫）或 rtl（日漫）
authors:
  六角康:
    english_name: Rokkaku Yasushi
    japanese_name: 六角 康
    aliases: [rokkaku yasosuke]
books:
  "[六角康] 测试漫画.zip":
    title: 测试漫画
    english_title: Test Manga
    author: 六角康
    tags: [短篇, 黑白]
    rating: 4
    series: 测试系列
    volume: "1"
    language: zh
    uncensored: true
    reading_direction: rtl
    cover: pages/001.jpg
    note: 手写备注
```

- `title`、`english_title`、`author`、`tags`、`rating`（1–5）、`series`、`volume`、`language`（`zh` / `en` / `ja`）、`uncensored`、`reading_direction`、`cover`、`note` 可覆盖解析结果。`uncensored: true` 标记无修正；标题含「无修正」或「無修正」时自动视为无修正。
- 阅读方向优先级：书的 `reading_direction` > `defaults.reading_direction` > 内置 `ltr`。版本 1 的旧库如果只有全局 `rtl`、没有单本覆盖，载入时会迁移为 `ltr`；单本明确写了 `rtl` 的不变。
- `authors` 下的 `english_name`、`japanese_name` 展示在作者详情页；`aliases` 把不同写法归到规范名。
- 整本改名会同步移动 YAML 键；移入回收站时条目保留，永久删除时才移除。
- 程序写回 YAML 时会保留未知字段，但可能丢失注释与原始键序；手工编辑前建议先备份。

## 写操作与回收站

- 在书详情「编辑信息 → 新建封面」中可任选一页，按 B5 比例裁剪后写入压缩包第一张；已有 `00.jpg` 时自动补零为 `000.jpg`，不覆盖原图，进度按页名后移。
- 页改名 / 删除会原子重写 ZIP：先生成同目录临时包，成功后再替换；失败时原包不变。进度按页名重映射。
- 整本改名只改 ZIP 文件名，并同步 YAML 键与数据库；书 id 与进度保留。外部改名会被视为新书。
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
| `BASE_PATH` | 空 | 子路径部署，如 `/comics`；反向代理需转发到同一前缀 |
| `AUTH_PASSWORD` | 空 | 固定访问密码；设置后不能再在网页改密 |
| `AUTH_DISABLED` | `true` | 默认关闭密码；设为 `false` 启用单用户密码 |
| `PUID` / `PGID` | `1000` | 容器运行用户；需与 `library` 目录属主一致 |
| `CHOWN_LIBRARY` | `false` | 容器以 root 启动时，是否把 `LIBRARY_DIR` 根目录 chown 给 `PUID:PGID`（非递归） |

`BASE_PATH` 需以 `/` 开头，不能包含 `..`；末尾 `/` 会被去掉。`AUTH_PASSWORD` 不写入数据库，修改环境变量后重启即可生效。

## 认证与安全

- **默认无密码**，适合完全可信的内网。需要密码时设置 `AUTH_PASSWORD` 即可启用；或设置 `AUTH_DISABLED=false` 后首次访问在网页设置。
- 启用后为单用户密码登录，会话 30 天，HttpOnly + SameSite=Lax Cookie；登录失败按 IP 限速。密码以 bcrypt 哈希存在 `data/`；网页「设置 → 账户与访问」可改密或退出，改密会让其他设备下线。
- 容器默认以 `PUID:PGID` 运行；`DATA_DIR` 会自动 chown，`library` 目录需要提前给同一用户读写权限。若宿主机目录属主不对，可设 `CHOWN_LIBRARY=true` 让入口脚本只改书库根目录属主；大库不建议递归 chown。
- 放到公网时请在反向代理上启用 HTTPS 并启用密码（`AUTH_DISABLED=false` 或设置 `AUTH_PASSWORD`）；`BASE_PATH` 与 `X-Forwarded-Proto` 均已支持。

## AI 元数据助手

设置页可启用 AI 助手，目前只支持 DeepSeek 中国区 API（默认 `https://api.deepseek.com`、`deepseek-chat`）。它会用书名和作者查询 Bangumi / AniList 的公开资料，再把候选资料交给 DeepSeek 整理成结构化建议；书详情页的「AI 补全」会逐字段展示「现在 / 建议」，只有勾选的字段会写入 `library.yaml`。

- 默认关闭；API Key 只存服务端 SQLite，接口返回不回传 Key。
- 不会自动写入、不会修改评分 / 阅读进度 / 阅读方向，也不会自动下载封面。
- 来源查询失败只显示警告，仍可返回模型基于现有信息的建议。
- 只访问设置中的 API 地址与 Bangumi / AniList 固定接口，不抓取任意 URL。
- 如把建议用于公开站点，请自行确认资料来源与授权。

## 备份

漫画 ZIP 是书的真相源；纸间阁的附加数据是：

- `library/library.yaml`：标题、作者、标签、评分等元数据
- `data/`：SQLite 数据库（阅读进度、历史、回收站索引、AI 设置与 API Key（明文存于 SQLite，仅用于服务端调用））、缩略图缓存
- `library/.paper-pavilion/`：回收站文件

定期一起备份即可。`data/` 丢失不会损坏漫画文件，但会丢失阅读记录。

## 技术结构

- 后端：Go 单二进制 + `chi` + 纯 Go SQLite（`modernc.org/sqlite`），前端构建产物通过 `go:embed` 内嵌。
- 前端：React 19、TypeScript、Vite、Tailwind CSS v4、TanStack Query。
- 字体：LXGW WenKai（霞鹜文楷），WOFF2 自托管，SIL Open Font License 1.1，许可证见 `web/public/fonts/OFL.txt`。

```
cmd/server/          程序入口
internal/ai/         AI 元数据建议与设置存储
internal/archive/    ZIP 页列表、自然排序、编码处理、原子重写、读取缓存
internal/auth/       单用户密码、bcrypt 与会话
internal/booklock/   按书的写操作锁
internal/config/     环境变量
internal/httpapi/    HTTP API 与 SPA 静态资源
internal/library/    library.yaml 读写与书名解析
internal/metasearch/ Bangumi / AniList 公开资料查询
internal/scanner/    书库扫描与缺失标记
internal/store/      SQLite
internal/webui/      内嵌前端产物
web/                 React 前端源码
```

## 里程碑

- **M1**：扫描、SQLite、library.yaml、书架 / 作者页 / 全部漫画、Docker。
- **M2**：书详情与页面缩略图、单页 / 双页 / 连续滚动阅读器、阅读进度、历史、深色模式、评分与元数据编辑。
- **M3**：页删除 / 改名、整本改名 / 删除 / 回收站、缩略图密度、首页全部漫画改版（搜索、作者 / 标签 / 评分筛选、封面与列表视图）、设置页。
- **M4**：单用户认证、`BASE_PATH`、ZIP 读取缓存、服务端分页/搜索/筛选、非 root 容器与 PUID/PGID、手机细节、错误提示与测试补齐。
- **M5（当前）**：系列 / 卷号、按系列分组、标签管理与多选批量编辑、完整度筛选、AI 元数据助手（DeepSeek 中国区 + Bangumi / AniList，逐字段确认写入）。
