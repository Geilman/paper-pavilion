# 纸间阁（Paper Pavilion）设计文档

- 日期：2026-12-08
- 状态：已确认（2026-12-08）
- 一句话：跑在 NAS Docker 里的自托管压缩包漫画库，NeeView 式阅读体验，文件名驱动的轻量管理。

## 1. 意图

用户有一批以 ZIP 打包的漫画（例：`/Users/geilman/Downloads/测试漫画.zip`，包内为平铺的 jpg 页），希望长期放在 NAS 上，通过桌面浏览器和手机浏览器阅读、整理。

参考两个项目：

- **NeeView**：Windows 桌面看图软件。要的是它的阅读手感——逐页/对开、键盘与鼠标操作、缩放平移、全屏沉浸。
- **nowen-reader**：Go + React 的 NAS 自托管漫画/小说库。要的是它的部署形态——单容器、低资源、NAS 友好。

不追求 nowen-reader 的在线元数据自动抓取、小说、OPDS。第一版解决「自己的 ZIP 漫画怎么看得舒服、管得顺手」。

成功标准：

1. 从打开首页到开始翻页不超过两次点击。
2. 桌面键盘翻页、滚轮缩放跟手；手机滑动、双指缩放可用。
3. NAS 上直接增删 ZIP，重新扫描即可同步；元数据可手改。
4. 整个服务在 J4125 上常驻内存低于 200 MB，镜像小于 80 MB。

## 2. 目标、非目标、反目标

### 目标（v1）

- 扫描漫画根目录中的 ZIP/CBZ，解析文件名得到作者与标题。
- 作者分组书架、全部漫画、搜索、标签与评分筛选排序。
- 响应式阅读器：单页/双页/连续滚动、左右阅读方向、适配模式、缩放平移、全屏、页面缩略图。
- 阅读进度、历史、继续阅读。
- 阅读中删除/重命名页（直接改写 ZIP）。
- 整本重命名、删除（回收站可恢复）、编辑元数据。
- 单用户认证，可关闭。
- 单个 Docker 镜像，amd64（顺带支持 arm64），docker compose 示例。

### 非目标（v1 不做）

- 小说（TXT/EPUB/MOBI 等）。
- RAR/7Z/PDF 等其他格式。
- 在线元数据抓取（AniList/Bangumi/MangaDex 等）。
- OPDS、KOReader 串流。
- 多用户、用户组、书库权限。
- 上传、WebDAV。
- 递归扫描子目录（用户明确所有漫画放在根目录）。
- Webtoon 专用切图/拼接、放大镜、幻灯片、自定义鼠标手势脚本、翻页动画。
- PWA 离线缓存与 Service Worker。
- 在线漫画源、下载器。

### 反目标（技术上能做，但做了算失败）

- 接管或搬动漫画根目录以外的文件。
- 静默改写压缩包：任何销毁性操作都要显式确认。
- 删除页提供恢复（用户明确不要）；只对整本删除提供回收站。
- 把文件系统变成数据库的从属：ZIP 文件仍是书的真相源。
- 任何遥测、外部网络请求、云同步。

## 3. 约束

- NAS：Intel Celeron J4125，4 核 2.7 GHz，amd64；内存未知，按 2 GB 可用设计。
- 部署：Docker；漫画目录必须读写挂载（页级改写），应用数据目录读写挂载。
- 文件：ZIP/CBZ；包内页可能带目录、可能含 `__MACOSX`、`.DS_Store`；文件名可能是 UTF-8 或 GBK。
- 根目录结构：所有 ZIP 平铺；隐藏目录 `.paper-pavilion/` 用于回收站。
- 客户端：桌面 Chrome/Edge/Safari，手机 Safari/Chrome。
- NAS 文件系统可能是网络挂载，不能依赖 inotify 实时监听；扫描为手动 + 启动时 + 可选定时。
- 单实例、单用户；不做多副本并发写。

## 4. 实现方案

### 候选

| 方案 | 优点 | 代价 |
|---|---|---|
| **A. Go 单二进制 + React 内嵌** | 单容器单端口；标准库 ZIP；低内存；交叉编译简单；与 nowen 同路线 | 前端改动需重建二进制；开发期靠 Vite 代理 |
| B. Go 后端 + 独立前端容器 | 前后端独立部署与缓存 | 多容器、多端口、反代与 CORS 配置更多 |
| C. Node/TS 全栈 | 一套语言 | ZIP 重写与图像处理不如 Go 稳；内存更高 |

### 选择

**A**。理由：ZIP 读写是核心能力，Go 标准库 `archive/zip` 成熟；单进程即可完成扫描、缩略图、读写与静态资源服务；J4125 上资源占用可控；部署形态最简单。Rust 性能更高，但瓶颈在磁盘 IO 与图像解码，收益不足以抵消开发与交叉编译成本。

### 技术栈

- 后端：Go 1.27（本机已装），`chi` 路由，`modernc.org/sqlite`（纯 Go，免 CGO），`gopkg.in/yaml.v3`，`archive/zip`，`golang.org/x/image`，`golang.org/x/text`（GBK 解码），`golang.org/x/crypto/argon2`。
- 前端：React 19 + TypeScript + Vite + Tailwind CSS v4 + React Router + TanStack Query；Radix Primitives 做对话框/菜单；构建产物 `go:embed` 进二进制。
- 部署：多阶段 Dockerfile；最终镜像 alpine（含 tzdata）或 distroless；无 CGO。
- 开发：`go run ./cmd/server` + Vite dev server 代理 `/api`；生产单端口。

## 5. 系统结构

```
┌──────────────────────────────┐
│ 浏览器 SPA（桌面 / 手机）      │
└──────────────┬───────────────┘
               │ REST /api
┌──────────────▼───────────────┐
│ Go 单进程                     │
│ ├─ 认证 / 会话                │
│ ├─ 扫描器（根目录 ZIP 索引）   │
│ ├─ 元数据层（library.yaml）    │
│ ├─ 书架 / 搜索 / 作者聚合      │
│ ├─ 阅读服务（ZIP 单页流式）    │
│ ├─ 缩略图队列（限并发）        │
│ ├─ 写操作（页/整本）           │
│ └─ 回收站                     │
└───────┬──────────────┬───────┘
        │              │
  /library (rw)    /data (rw)
  漫画 ZIP          SQLite、缩略图缓存、派生页缓存
  library.yaml
  .paper-pavilion/trash
```

### 模块边界

- `internal/scanner`：遍历、文件名解析、ZIP 目录读取、入库。
- `internal/archive`：ZIP 打开缓存、页列表、单页读取、重写（删除/改名）。
- `internal/library`：YAML 读写与合并、作者规范化、查询。
- `internal/reader`：进度、历史。
- `internal/thumbs`：缩略图与派生图缓存。
- `internal/trash`：整本删除与恢复。
- `internal/httpapi`：路由、认证、DTO、错误。
- `web/`：React SPA。

## 6. 数据模型

### 6.1 `library.yaml`（位于漫画根目录）

YAML 是补充元数据的人类可编辑真相层；文件名解析结果作为默认值，YAML 覆盖。

```yaml
version: 2
defaults:
  reading_direction: ltr   # ltr（默认）| rtl
  double_page_cover_single: true   # 双页模式封面单独一页（默认）
authors:
  "rokkaku yasosuke":
    english_name: Rokkaku Yasosuke
    japanese_name: ろっかくやすすけ
    aliases: ["六角八十助"]
books:
  "测试漫画.zip":
    title: 测试漫画
    title_aliases: ["テスト漫画"]
    english_title: Test Manga
    author: rokkaku yasosuke
    tags: ["同人"]
    rating: 4              # 整数 1-5，缺省为未评分
    series: "测试系列"       # 可选，系列名
    volume: "1"            # 可选，卷号（字符串，支持 1.5 / 外传）
    reading_direction: rtl
    cover: "1.jpg"         # 可选；缺省取自然排序第一页
    note: ""
```

规则：

- 书的键 = 根目录下的**文件名（含扩展名，大小写敏感）**。不做内容哈希。书身份只由文件名决定：在 NAS 文件管理器里改名视为新书，旧进度不自动迁移；应用内「重命名」保持书 id 与进度。
- 全局默认阅读方向的唯一真相源是 `defaults.reading_direction`；设置页修改写回此处。`defaults.double_page_cover_single` 同理控制双页模式封面是否单独一页（默认 `true`）。SQLite `settings` 只存密码哈希等应用状态，不存书库元数据。
- 阅读方向优先级：书的 `reading_direction` > `defaults.reading_direction` > 内置 `ltr`；双页封面单页优先级：书的 `double_page_cover_single` > `defaults.double_page_cover_single` > 内置 `true`。
- 版本 1 旧库迁移：只有全局 `rtl`、没有单本覆盖的，载入时改为 `ltr`，版本升到 2；单本显式 `rtl` 保持不变。
- `title` 缺省取文件名解析结果；`title_aliases` 用于搜索与其他语言标题；`language` 仅允许 `zh` / `en` / `ja` 或留空。
- `uncensored` 标记是否无修正；标题含「无修正」或「無修正」时自动视为无修正，元数据里也可手动开启。
- `author` 缺省取 `[作者]`；`authors` 映射把别名归一到规范名，界面按规范名分组。
- `english_title` 是可选的英文标题，展示在书详情页；作者条目的 `english_name`、`japanese_name` 展示在作者详情页，可在作者页编辑，`aliases` 同样可在作者页维护。
- `series` / `volume` 用于首页系列筛选与元数据展示。
- `double_page_cover_single` 可覆盖全局对开封面规则。
- 改名整本时同步迁移 YAML 键；外部改名会产生孤儿条目，设置页可见并支持重新绑定或删除。
- 程序写入采用临时文件 + fsync + 原子替换；写入前重新读取文件，单写者互斥。手改文件在每次读取时按 mtime 重新加载。程序重写后 YAML 注释与键顺序可能丢失，数据不丢。
- 未知字段原样保留（向前兼容）。

### 6.2 文件名解析

输入：`[rokkaku yasosuke] 我要让你彻底融化（无码）.zip`

- 去掉扩展名。
- 取开头连续的方括号组：`[...]` 或 `【...】`。第一组为作者；其余组忽略或并入别名。
- 剩余部分为标题，保留全角括号等原字符。
- 无方括号：整名为标题，作者记为「未知作者」。
- 解析结果写入 `parsed_author` / `parsed_title`，并记录 `parse_version`；解析规则升级后可重算。
- YAML 中的 `author` / `title` 覆盖解析结果。

### 6.3 SQLite（`/data/paper-pavilion.db`）

```sql
books(
  id INTEGER PRIMARY KEY,
  filename TEXT UNIQUE NOT NULL,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  cover_entry TEXT,
  parsed_title TEXT,
  parsed_author TEXT,
  parse_version INTEGER NOT NULL,
  missing INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

progress(
  book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL,
  page_name TEXT NOT NULL,
  finished INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

history(
  id INTEGER PRIMARY KEY,
  book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
  opened_at INTEGER NOT NULL
);

bookmarks(
  id INTEGER PRIMARY KEY,
  book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL,
  page_name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

trash(
  book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  trashed_name TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);

settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
sessions(token_hash TEXT PRIMARY KEY, created_at INTEGER, expires_at INTEGER);
```

- WAL 模式、`busy_timeout=5000`、外键开启。
- 整本删除采用软删除：`books.deleted_at` 非空即在回收站；书架、搜索、作者聚合一律过滤 `deleted_at IS NULL`。进度、历史保留。
- 标签、评分、作者别名只存 YAML；SQLite 不复制，读取时合并。搜索在内存/临时表中合并过滤（个人库规模，万级以内）。
- 进度用页序号 + 页名双存：删页导致序号变化时按页名纠正，找不到则夹取到有效范围。

## 7. 关键流程

### 7.1 扫描

1. 触发：启动时、手动按钮、`SCAN_INTERVAL` 定时（0 = 关闭）。
2. 遍历根目录第一层，忽略 `.paper-pavilion` 与其他隐藏项；匹配 `*.zip`、`*.cbz`（大小写不敏感）。
3. 打开 ZIP 读中央目录：统计图片页、确定封面候选、记录 size/mtime。不整包读取。
4. 文件名解析 + upsert。已存在且 size/mtime 未变则跳过深度处理；新增则入缩略图队列。
5. 数据库中已不在磁盘的书记 `missing=1`；文件恢复后清除。missing 书不在书架/搜索/作者页出现，只在设置页列出。YAML 条目一律保留。外部改名按新书处理，旧记录的进度保留但不迁移。
6. 并发限制 2；扫描状态 `idle/running/done/error` 通过 `/api/scan/status` 轮询；同一时间只允许一个扫描。

### 7.2 页列表与图片服务

- 页 = ZIP 内图片扩展名白名单：`.jpg .jpeg .png .webp .gif .bmp`；跳过目录项、`__MACOSX/`、`.DS_Store` 与隐藏文件。
- 排序：对完整条目名做自然排序（数字块按数值比较，大小写不敏感，稳定）。
- 条目名解码：ZIP 标志位标明 UTF-8 则直接使用；否则尝试 UTF-8 校验，失败按 GBK 解码用于显示。**所有写操作按条目索引定位**，不依赖显示名。
- 打开缓存：按「路径 + mtime」缓存 `zip.Reader` 的 LRU（上限 4），文件变化即失效。
- 图片接口：`GET /api/books/{id}/pages/{index}/image`，流式拷贝，不整页载入内存；`Content-Type` 按扩展名；`ETag` = mtime + size + index；`Cache-Control: private, max-age=86400, immutable`。
- 可选 `?w=1280`：按宽度生成 JPEG 派生图，缓存于 `/data/pages/`，LRU 上限 500 MB；桌面默认原图，手机默认 `w=1600`。生成失败回退原图。

### 7.3 缩略图

- 后台队列，并发 2；封面目标宽 480，页缩略图宽 160；JPEG quality 82；存 `/data/thumbs/<book_id>-<mtime>-<entry_index>.jpg`。
- 封面缺省 = 自然排序第一页，或 YAML `cover` 指定条目；封面变化时作废旧缓存。
- 前端封面、页面缩略图与裁切预览统一使用 B5 比例（182:257）外框；横图在框内完整显示。
- 解码失败显示占位图，不阻塞扫描。

### 7.4 阅读进度、历史

- 打开书时写一条 history（同一本书 30 分钟内去重）。
- 阅读中页码变化后 1 秒防抖 `PUT /api/books/{id}/progress`；到最后一页标记 finished。
- 书架「继续阅读」取最近进度未完成的 6 本。
- 所有状态服务端存储，桌面与手机同步。

### 7.5 页删除 / 重命名

1. 界面二次确认（删除页不可恢复）。
2. 获 per-book 写锁；读取源 ZIP。
3. 在**同目录**创建临时文件，逐条目复制；删除时跳过目标条目，重命名时替换该条目的名字（保持顺序与其余条目元数据）。新名称禁止 `/`、`\`、空名，保留原扩展名（可改主名）。
4. fsync、关闭、`os.Rename` 原子替换；更新 size/mtime/page_count。
5. 按页名重映射进度：改名后进度跟随页名；删当前页则停到同位置下一页，最后一页被删则回退一页。重名导致的页码交换在同一事务内先临时移到负页码再落位。
6. 封面若被删/改名，重置封面候选并作废缩略图。
7. 任一步失败：删除临时文件，原 ZIP 不动。启动时清理遗留临时文件。
8. 新建封面：选择任意页，在前端按 B5 比例拖动/缩放裁切，导出 1600×2260 JPEG；服务端重编码后作为新条目写入 ZIP，文件名从 `00.jpg` 起，占用则继续补 `0`（`000.jpg`…），不覆盖已有页；写入后按页名重映射进度。

### 7.6 整本重命名

- 只改根目录下的文件名，不移动目录。新名做路径分隔符与保留名校验；目标已存在则拒绝。
- 成功后同步修改 YAML 键与数据库 `filename`；书 id 与进度不变。

### 7.7 整本删除与回收站

- 把 ZIP 移到 `/library/.paper-pavilion/trash/<UTC 时间戳>-<原文件名>`（同文件系统原子 rename）。
- 软删除：写 `books.deleted_at`，插入 `trash` 行（`book_id`、移入回收站的实际文件名、删除时间）。`library.yaml` 条目**保留到永久删除**，恢复时无需快照。进度、历史保留。
- 书架、搜索、作者聚合过滤 `deleted_at IS NULL`；回收站列表显示原文件名、大小、删除时间。
- 恢复：文件移回根目录并清 `deleted_at`；书 id、进度与 YAML 元数据继续可用。原名被占用时返回 409，由用户先处理冲突，不自动改名。
- 扫描时遇到与回收站条目同名的文件：拒绝 upsert 并计为扫描错误，避免新文件被隐藏或覆盖回收站记录。
- 永久删除：删 `books` 行（级联进度/`trash` 行）、移除 YAML 条目、删回收站文件。

### 7.8 元数据编辑

- `PATCH /api/books/{id}/metadata` 接收部分字段；校验评分 0-5（0 表示清除）、标签去重、方向枚举；空字符串清除覆盖值。
- 流程：加锁 → 重读 YAML → 修改该书条目 → 原子写回 → 返回合并结果。
- 元数据编辑窗口的底部「取消 / 保存」按钮固定，不随表单内容滚动；标题栏与底部按钮栏固定，中间内容区独立滚动。
- 外部编辑器同时修改时，以最后一次写入为准；写入前重读可最大限度减少覆盖。程序不做三方合并。

### 7.9 批量编辑与标签管理

- 列表视图支持多选当前页或跨页选择，底部浮动栏显示已选数量；批量编辑可设置作者、系列、卷号、评分，或追加/移除标签。每本书仍保留自己的其他标签。
- 批量修改在内存中合并后**只写一次 YAML**，避免逐本写盘；不存在的书跳过并计数，单次上限 500 本。
- 设置页标签管理列出标签与作品数，支持重命名（同名自动合并）、删除；只修改 `library.yaml` 中已有条目，不影响回收站或未收录文件。

## 8. 阅读器

### 8.1 显示模式

- 单页；双页对开（桌面默认双页，手机默认单页，可切）；连续滚动（所有页纵向堆叠，适合条漫与长页）。
- 连续滚动模式：单列、页间无缝衔接；支持「适宽 / 适高 / 整页」三种显示方式（适宽最大宽度 880px，适高与整页最大宽度 1200px）；不启用手势翻页、滚轮翻页与缩放；进度按视口上方三分之一处所在页记录。
- 阅读方向：`ltr`（默认，国漫/美漫）或 `rtl`（日漫）；每本可覆盖，阅读器内可即时切换并写回 YAML。
- 对开配对：默认「封面单页」——第 1 页单独显示，随后 `(2,3) (4,5) ...`；RTL 时视觉顺序为右页在前。尾页落单时单独显示。YAML `double_page_cover_single: false` 可改为从第 1 页开始两两配对。
- 适配模式：整页 / 适配宽 / 适配高 / 原始大小；滚轮或按钮切换。默认整页。

### 8.2 交互

桌面：

- 翻页：`←/→`（随阅读方向反转）、`Space` / `Shift+Space`、`PageUp/PageDown`、滚轮（普通滚动翻页）。
- `Home/End` 首尾页；`F` 全屏；`D` 切换双页；`S` 切换连续滚动；`T` 打开书详情页；`Esc` 退出全屏，否则返回书详情页。
- 缩放：`Ctrl/Cmd + 滚轮`、`+/-`；拖拽平移。
- 单击左右半屏翻页（可关，避免误触）。

手机：

- 左右滑动翻页；单击左右区域翻页；双指捏合缩放；放大后单指拖动平移。
- 顶部/底部工具栏自动隐藏，点按中间区域呼出。
- 页面使用 `<img>` + CSS transform，避免 Canvas 兼容问题。

通用：

- 预加载前后各 2 页（`new Image()`）。
- 底部进度条可拖动跳页；页码显示「当前 / 总数」。
- 页面缩略图位于书详情页：B5 比例缩略图格（`object-contain`，竖图、方图、横图均完整显示）、当前页标记、点击从该页开始阅读；每格右上角「⋯」菜单提供「重命名页」「删除页」，桌面默认悬停才显示，右键缩略图等同于点「⋯」。缩略图密度可切换每行 6 / 8 / 10 张（手机固定 3 张），选择存 `localStorage`。
- 读完后展示「已读完」并可返回书架。

### 8.3 页面操作后的状态

- 删除/改名成功后用写接口返回的最新 `book` 与 `pages` 更新缓存；进度按页名重映射后重新拉取。
- 大包重写期间写按钮显示 pending 并禁止重复提交；同一本书的并发写请求返回 409 `book_busy`。读请求继续使用旧文件或原子替换后的新文件。
- 封面与页面图片 URL 带 `v=<book mtime>`，重写后浏览器不会命中旧的 immutable 缓存。

## 9. 界面与信息架构

- **首页（全部漫画）**：根路径直接展示全部漫画，不再有独立书架页；作者通过详情页、列表或分组组名进入独立作者页。页头含站名、书库总数（分组视图显示作者总数）、封面/分组/列表切换与设置入口；吸顶工具栏左侧是作者选择浮层（可搜索、按作品数/名称排序）、标签/系列/语言/评分筛选、排序、封面视图的每行数量（6 / 8 / 10 部）、分组卡片的每行列数（2 / 3 列）与重置，右侧是书名/作者/标签搜索框（`?q=`，`/` 快捷键）。分组视图只显示平均评分筛选、排序、每行列数与重置；作者、标签、系列和语言等单书筛选在分组视图隐藏且不生效。手机端筛选默认折叠为「筛选」按钮，搜索框与「筛选」按钮固定在同一行，展开后下方显示筛选控件。封面与列表视图的搜索、筛选、排序和分页由服务端完成：封面每页 24 部，列表每页 50 部；默认无限下滚（滚动到底部自动加载下一页），可在设置页切换为翻页按钮模式，筛选变化回到第 1 页。离开书库进入详情等页面再返回时，恢复上次的页码/已加载页数、筛选排序与滚动位置（`sessionStorage` 快照）。分组视图按需读取一次全量书目元数据后在本地聚合，不加载整本封面。封面卡片与列表行支持右键菜单，可直接编辑详情或移入回收站。
- **封面视图**：自适应网格（手机固定 2 列，桌面按选择显示每行 6 / 8 / 10 部），B5 比例（182:257）封面；底部只显示两行范围内的标题和评分（标题字号与星星随卡片宽度等比例缩小，每行 8 / 10 部时自动变紧凑），不显示作者。悬停封面显示左上入库日期、左下文件大小（统一 MB）和右下页数（如 `22P`）；无修正作品在右上角常显「无修正」标签。作者详情页与分组展开的封面卡片同样显示悬停大小与页数。
- **作者分组视图**：按作者聚拢当前筛选结果，以卡片网格展示，每行可设 2 或 3 列（手机单列），不显示列表上方作者/作品汇总行。卡片顶部左侧为作者名（链接到作者页），右侧为作品数与均分（只统计已评分作品，未评分即 0 分不计入，全部未评分显示 —）；下方为最多 4 张作品缩略图（优先评分高的作品，点击进入书详情、支持右键菜单）；手机端 1–2 部时按两列放大、4 部时四列铺满卡片。不显示喜好标签、展开箭头与「只看 TA」按钮；点击卡片等同点击作者名，直接进入作者详情页查看全部作品。默认按均分降序（同分作品数多优先，未评定沉底），也可按作品数排序。评分修改后卡片均分与排序实时重算。分组视图的评分筛选按作者平均评分计算（未评定作者单独筛选）。
- **列表视图**：不展示封面，仅标题、作者、评分、页数、收录日期、大小；表头可点击排序；手机隐藏次要列，改为在标题下方显示作者、评分与首个标签，避免横向滚动。每行尾部的铅笔按钮在悬停/聚焦时出现，打开与书详情相同的元数据浮动编辑窗；右键行也能打开「编辑详情 / 删除」菜单。视图选择存 `localStorage`。
- **搜索与筛选**：搜索匹配标题、文件名、作者、英文标题、系列、卷号与标签，写入 URL 便于分享/刷新；额外提供系列筛选与「待完善」（缺作者/标签/评分）筛选；作者浮层与快捷胶囊、标签、评分、排序均作用于同一批结果；空结果保留工具栏并提供清除。
- **书详情**：顶栏用「漫画库 / 作者 / 漫画名称」路径导航替代站名与总数；手机端只显示「漫画库 / 作者 /」，不重复显示作品标题，设置按钮保持在右上角同一行；点「漫画库」返回来源列表（作者页、筛选后的书库或首页），点作者名进入作者页，漫画名称以粗体显示当前页；不展示封面大图，标题行只显示标题；元数据采用带柔和网格线的宽松不透明表格，第一行是作者（可点击进入作者页）与可点击评分，其后是英文标题与收录时间，文件名称（点击下载原始 ZIP，文件大小紧随其后）与标签各占两列、独立一行，最后是系列/卷号与备注；标签行先显示置顶标签：无修正（红底白字）与语言（强调色，位于无修正之后），其后为普通标签；页面缩略图区工具栏左侧是每行缩略图数量与总页数，右侧是「编辑元数据」与「移入回收站」；缩略图网格为 B5 比例、完整显示、点击任意一页进入阅读；每页 48 张，使用设置中的列表翻页方式（默认无限下滚，滚动到底部加载下一组；可切换为上一页/下一页）。编辑文件名（重命名漫画）、标题、英文标题、作者、系列、卷号、语言、无修正、标签、评分、备注在浮动窗口中进行；「新建封面」可选择任意页、按 B5 裁剪并写入 ZIP 第一张（已有 `00.jpg` 时自动补零，不覆盖）；页改名与删页保留。
- **作者详情页**：顶栏使用与书详情相同的「漫画库 / 作者名」路径导航，点「漫画库」返回书库；展示作者规范名、英文名、日文名、别名与作品数，以及该作者的全部作品封面网格（每页 24 部，与书库、页面缩略图共用设置中的列表翻页方式，默认无限下滚）；右上角「编辑信息」可在浮动窗口修改英文名、日文名与别名（作者规范名只读）。
- **阅读器**：全屏沉浸，独立路由，工具栏半透明浮层；初始模式按设置页默认阅览模式（自动按屏幕解析），初始适配与滚动适配取设置页默认值，阅读器中切换后写回本地偏好；左右翻页按钮提示随阅读方向联动（RTL 时上一页为 →、下一页为 ←）。左上角用返回图标回到书详情（不显示文字）；底部工具栏只保留翻页、单页/双页/滚动切换与「显示」；阅读方向、页面适配/滚动显示和缩放收进「显示」浮层，桌面与手机均保持单行。手机端控制栏显示时单击画面中央收起；隐藏后在中间区域（左右各 22% 翻页区之外）双击重新显示，单页/双页/滚动及放大状态下均生效，滑动、拖动不触发；桌面鼠标保留单击切换。
- **设置**：扫描状态与手动触发、列表翻页方式（书库、页面缩略图与作者作品共用，无限下滚 / 翻页切换，默认无限下滚）、阅读设置（默认阅览模式：自动 / 单页 / 双页 / 单页滚动，自动即桌面双页、手机单页；默认翻页方向写回 `defaults.reading_direction`；双页封面单独显示；单页/双页默认页面适配整页 / 适宽 / 适高 / 原始；滚动模式默认适宽 / 适高 / 整页；阅读器内切换会保存到本地并覆盖默认值，单本方向仍优先）、标签管理、回收站列表（恢复 / 永久删除，均需确认）、账户与访问（退出登录、修改密码）。
- **视觉**：固定深色主题，不再提供浅色模式。页面底色 `#121213`，抬升面 `#1f1f20`，主文本 `#f1f1f4`，次文本 `#a7a7aa`，强调蓝 `#7193ed`（参考 hipuku.dev）；页面固定背景为 44px 间距的细线网格（`#2b2b2c` 半透明 1px 横竖线），内容卡片与工具栏使用深灰实心或半透明表面。正文、元数据表格、按钮与一般标题用 Mochi Mono Ligature（Noto Sans Mono CJK SC 修改版）；站点名「纸间阁」、登录页品牌、漫画详情标题、作者详情作者名、404 大数字与封面占位首字使用不明体粗体（BuMing）作展示字；作者分组卡片的作者名使用普通正文字体；整套界面字号相对初版放大 50%；封面圆角 10px、卡片悬停上浮，留白充足；主操作使用强调蓝实心，次操作使用描边，危险操作使用红色描边/文字；移动端不使用底部导航；非首页的设置按钮与路径导航/站名保持同一行，列表复选框与编辑按钮扩大触控区域。

## 10. HTTP API（v1）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/books` | 列表；带 `page`/`pageSize` 时服务端搜索/筛选/排序/分页并返回作者、标签、系列、语言 facets；支持 `series`、`language`、`incomplete`；不带参数时兼容返回全量 `{books}` |
| POST | `/api/books/batch` | 批量修改作者/系列/卷号/评分与标签增删 |
| GET | `/api/tags` | 全部标签与作品数 |
| POST | `/api/tags/rename` | 标签重命名或合并 |
| POST | `/api/tags/delete` | 删除标签 |
| GET | `/api/stats` | 可见书目总数，供页头轻量计数 |
| GET | `/api/books/{id}` | 详情（合并 YAML） |
| GET | `/api/books/{id}/download` | 下载原始 ZIP |
| PATCH | `/api/books/{id}/metadata` | 编辑元数据 |
| GET/PUT | `/api/settings/reader` | 读写默认阅览模式设置（阅读方向、双页封面单独显示） |
| POST | `/api/books/{id}/rename` | 整本重命名 |
| DELETE | `/api/books/{id}` | 移入回收站 |
| GET | `/api/authors` | 作者聚合 |
| GET | `/api/authors/{name}` | 作者资料与作品列表 |
| PUT | `/api/authors/{name}` | 更新作者英文名、日文名与别名 |
| GET | `/api/books/{id}/pages` | 页列表（索引、显示名、尺寸可选） |
| GET | `/api/books/{id}/pages/{index}/image` | 流式页面；`w` 可选 |
| PATCH | `/api/books/{id}/pages/{index}` | 页重命名；返回 `{book, pages}` |
| DELETE | `/api/books/{id}/pages/{index}` | 页删除；返回 `{book, pages}`，最后一页返回 409 |
| POST | `/api/books/{id}/cover` | 上传 JPEG 封面；服务端重编码后写入 ZIP 第一张，自动避让已有页名，返回 `{book, pages}` |
| GET/PUT | `/api/books/{id}/progress` | 读写进度 |
| GET | `/api/history` | 历史 |
| GET | `/api/trash` | 回收站列表 |
| POST | `/api/trash/{id}/restore` | 恢复 |
| DELETE | `/api/trash/{id}` | 永久删除 |
| POST | `/api/scan` | 触发扫描 |
| GET | `/api/scan/status` | 扫描状态 |
| GET | `/api/auth/status` | 登录 / 禁用状态与账户名 |
| POST | `/api/auth/login` | 用户名 + 密码登录 |
| POST | `/api/auth/logout` | 退出当前会话 |
| POST | `/api/auth/password` | 修改密码，注销其他会话 |
| GET | `/healthz` | 健康检查（始终在根路径） |

- 错误统一 `{ "error": "code", "message": "..." }`，中文提示由前端映射。
- 修改类请求校验 `Origin` 与 `SameSite=Lax` 会话，防 CSRF。
- 支持 `BASE_PATH`：所有路由挂在前缀下，前端构建注入相同 base。

## 11. 认证与安全

- 单账户，无注册入口。默认启用登录页（`AUTH_DISABLED=false`），首次启动自动创建用户名 `root`、密码 `123456`（只保存 bcrypt 哈希），登录后可在设置中改密。环境变量 `AUTH_USERNAME` / `AUTH_PASSWORD` 可覆盖并优先于数据库。
- 密码用 bcrypt 哈希；登录失败按客户端 IP 限速（15 分钟内 10 次），成功后清零。
- 会话：32 字节随机 token，数据库只存 SHA-256 摘要；HttpOnly、SameSite=Lax、Secure（HTTPS 时）；固定 30 天过期，服务端每次登录清理过期会话。
- 文件名/页名校验：拒绝路径分隔符、`..`、控制字符；绝不把 ZIP 条目名拼成文件系统路径。
- 容器以非 root 运行；`PUID/PGID` 入口脚本降权；文件权限错误返回 403 `library_read_only` 并提示检查 `/library` 挂载与属主；`CHOWN_LIBRARY=true` 可只 chown 书库根目录。
- 默认无出站网络请求。

## 12. 部署

```yaml
services:
  paper-pavilion:
    image: paper-pavilion:latest
    container_name: paper-pavilion
    ports:
      - "8080:8080"
    environment:
      TZ: Asia/Shanghai
      LIBRARY_DIR: /library
      DATA_DIR: /data
      SCAN_INTERVAL: "0"      # 例：30m
      # AUTH_USERNAME: "root"
      # AUTH_PASSWORD: "change-me"
    volumes:
      - /volume1/comics:/library       # 读写
      - ./paper-pavilion-data:/data    # 读写
    restart: unless-stopped
```

- 环境变量：`PORT`、`LIBRARY_DIR`、`DATA_DIR`、`BASE_PATH`、`AUTH_USERNAME`、`AUTH_PASSWORD`、`AUTH_DISABLED`、`SCAN_INTERVAL`、`SCAN_ON_START`、`PUID`、`PGID`、`CHOWN_LIBRARY`、`TZ`。
- Dockerfile 多阶段：Node 构建前端 → Go 构建（`CGO_ENABLED=0`）→ 运行镜像；暴露 8080；`HEALTHCHECK /healthz`。
- 镜像目标 < 80 MB；同时输出 `linux/amd64` 与 `linux/arm64`。
- 备份建议：`library.yaml` + `/data`（数据库与缓存）；缩略图缓存可丢。

## 13. 性能预算

- 常驻内存 < 150 MB（上限 200 MB）；SQLite WAL。
- 扫描并发 2；缩略图并发 4；单页流式输出，无整页缓冲。
- 首页列表服务端分页（封面 24 / 列表 50），页头计数走 `COUNT(*)`，不再为页头拉取全部书目；列表格搜索 250ms 防抖。
- ZIP 打开缓存 LRU 4，缓存内按入口名建索引、页列表只排一次；重写、改名、回收、恢复后立即失效。
- 请求宽度不小于原图宽度时直接返回原始字节，跳过解码与重编码；带 `?v=` 的图片响应使用一年 immutable 缓存，其余缓存一天。
- 页派生图缓存 500 MB；缩略图缓存无硬上限（小文件），随书删除清理。
- 大 ZIP（>2 GB）重写可能耗时数十秒：前端显示进度，服务端逐条复制并定期写进度到内存状态；不阻塞其他书。
- 手机默认下采样宽度 1600，降低蜂窝/弱 Wi-Fi 流量。

## 14. 错误与边界

- ZIP 加密：不支持，书详情提示「加密压缩包」。
- ZIP 损坏/无法读取：标记错误，不阻止其他书扫描。
- 包内零图片：占位封面，详情提示。
- 包内多层目录：扁平化后自然排序；`__MACOSX`、`.DS_Store`、隐藏项忽略。
- 重复文件名（大小写差异）在大小写敏感文件系统可共存：以完整文件名为键；大小写不敏感文件系统上不可能出现。
- 外部改名/移走：标记 `missing`，元数据保留；设置页提供孤儿清理。
- 重写期间断电/崩溃：原文件未替换则完好；临时文件启动时清理；替换后写库失败则下次扫描按 mtime 修复。
- 磁盘满：写操作失败并提示，原 ZIP 保留。
- 时钟/时区：数据库存 Unix 时间戳，界面按 `TZ` 显示。

## 15. 测试

- Go 单元：文件名解析（方括号、全角、无作者、特殊字符）、自然排序、GBK 条目名、ZIP 重写（删除/改名/顺序/失败回滚）、YAML 合并与原子写、回收站恢复、进度夹取。
- 集成：临时目录生成 ZIP，httptest 跑扫描→列表→页读取→删页→改名→整本删除恢复。
- 前端：Vitest 测工具函数与 BASE_PATH 推导；Playwright 冒烟（首次设密、登录/退出、书架、阅读翻页、双页切换、进度恢复）。
- 手动：桌面 Chrome/Safari、手机 iOS Safari/Android Chrome；大 ZIP（>1 GB）与含 GBK 文件名的包。
- 性能：J4125 上测冷扫描 1000 个 ZIP、缩略图生成、翻页首字节时间。
- 验收环境：开发机为 arm64 Mac；用 `docker buildx` 产出 amd64 镜像。J4125 真机指标（常驻内存、冷扫耗时、翻页首字节）需部署到用户 NAS 后执行。未接入 NAS 前，M1–M3 以本地运行 + 交叉构建验证；真机验收作为 M4 的独立任务，不阻塞前三个里程碑。

## 16. 里程碑

1. **M1 骨架与索引**：Go 服务、SQLite、扫描、文件名解析、`library.yaml` 读写、书架列表与作者页、Docker 初版。
2. **M2 阅读与进度**：ZIP 页流式、阅读器（单页/双页/缩放/键盘/触摸）、缩略图、进度/历史/继续阅读。
3. **M3 写操作**：页删除/重命名、整本重命名/删除、回收站、元数据编辑界面。
4. **M4 打磨（已完成）**：首页搜索/标签/评分筛选、单用户认证、`BASE_PATH`、ZIP 读取缓存、PUID/PGID 非 root 容器、手机适配细节、错误提示、测试补齐、镜像瘦身。
5. **M5 书库管理（已完成）**：系列/卷号、系列筛选、标签重命名合并删除、列表多选批量编辑。

每个里程碑结束都应可运行、可部署、可回退。

## 17. 留给建造者决定

- 缩略图尺寸、缓存淘汰策略的具体参数。
- 对开配对的极端情况（总页数、封面单页开关）的默认值微调。
- YAML 重写是否用 `yaml.v3 Node` 保留注释与键序。
- 会话时长、密码重置方式（环境变量覆盖 / 删除数据库）。
- 前端组件拆分与视觉细节；是否加入基础翻页过渡动画。
- 扫描时是否预读图片尺寸（用于占位比例）；默认不预读。

## 18. 已由本设计确定、无需再问的选择

- 仅 ZIP/CBZ；仅根目录；仅单用户。
- 元数据混合模型：YAML 存书信息，SQLite 存进度/历史/回收站。
- 评分 1–5；标签自由文本。
- 阅读方向默认 RTL，可按书覆盖。
- 页删除不可恢复；整本删除进回收站。
- 整本「重命名」指改 ZIP 文件名，显示标题在元数据里单独改。
- 缩略图用 JPEG，避免 CGO 与 WebP 编码依赖。
- Go + React 单二进制、无 CGO。
