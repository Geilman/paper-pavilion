# 纸间阁 M1：骨架与索引 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 交付可运行的 Go 单进程服务：扫描漫画根目录的 ZIP/CBZ，解析文件名，合并 `library.yaml` 元数据，通过 HTTP API 提供书架、作者聚合与扫描状态，前端书架可浏览；Docker 镜像可构建。

**架构：** Go 1.27 + chi 提供 REST API，`modernc.org/sqlite` 保存索引与状态，`library.yaml` 保存补充元数据；React SPA 构建产物嵌入二进制。扫描只读 ZIP 中央目录，不整包读取。

**技术栈：** Go 1.27、chi v5、modernc.org/sqlite、gopkg.in/yaml.v3、golang.org/x/text、React 19、TypeScript、Vite、Tailwind CSS v4、TanStack Query、React Router、Radix Primitives。

**规格：** `docs/superpowers/specs/2026-12-08-paper-pavilion-design.md`

## 全局约束

- 模块路径：`paper-pavilion`；所有内部导入以此开头。
- Go 1.27，`CGO_ENABLED=0`；不引入规格之外的第三方依赖。
- 仅支持 ZIP/CBZ；仅扫描 `LIBRARY_DIR` 第一层，忽略 `.paper-pavilion` 与隐藏项。
- ZIP 是书的真相源；M1 不提供任何改写 ZIP 的操作。
- `library.yaml` 是书库元数据唯一真相源；SQLite `settings` 不存书库元数据。
- 所有时间存 Unix 秒；界面按 `TZ` 显示。
- 界面文案中文；代码标识符、日志、错误码英文。
- 无出站网络请求。
- M1 暂不做认证；README 与启动日志必须警告「不要暴露到公网」，M4 补认证。
- 每个任务结束运行 `go test ./...` 并 commit。

## 审查重点（Review Focus）

- **加密 ZIP（通用标志位 bit 0）**：`archive.ListPages` 返回 `ErrEncrypted`；扫描记录该文件的错误并继续处理其他书，不能卡死或 panic。→ 任务 4、6 测试。
- **GBK/非 UTF-8 条目名**：显示名按 GBK 解码，排序稳定，写操作不依赖显示名；解码失败回退原始字节，不 panic。→ 任务 4 测试。
- **损坏 ZIP / 零图片 ZIP**：损坏包不写入书目、不阻塞其他书；零图片包入库且 `page_count=0`，前端显示占位封面。→ 任务 4、6 测试。
- **文件名大小写与扩展名**：`.ZIP`、`.CbZ` 均识别；YAML 键使用磁盘上的原始文件名，大小写敏感；同名不同大小写在大小写敏感文件系统可共存。→ 任务 3、5、6 测试。
- **并发扫描**：扫描进行中再次触发返回 false/409，状态计数单调递增，结束后状态为 `done` 或 `error`。→ 任务 6、7 测试。

---

## 文件结构

```
go.mod
cmd/server/main.go                     # 装配配置、存储、扫描器、HTTP
internal/config/config.go              # 环境变量解析与默认值
internal/model/model.go                # Book/Page/Progress 等共享类型
internal/store/store.go                # SQLite 打开、迁移、连接参数
internal/store/schema.sql              # 建表语句（go:embed）
internal/store/books.go                # 书 CRUD、缺失标记
internal/library/filename.go           # 文件名解析
internal/library/library.go            # library.yaml 读写、合并、作者规范化
internal/archive/natural.go            # 自然排序
internal/archive/pages.go              # ZIP 页列表、条目名解码、加密检测
internal/scanner/scanner.go            # 扫描、状态机、缺失标记
internal/httpapi/server.go             # 路由、静态资源、SPA 回退
internal/httpapi/books.go              # 书列表/详情/作者
internal/httpapi/scan.go               # 扫描触发与状态
internal/httpapi/respond.go            # JSON 与错误响应
internal/webui/embed.go                # go:embed 前端产物
internal/webui/dist/index.html         # 占位，Vite 构建覆盖
web/                                   # React SPA
Dockerfile
docker-compose.yml
.dockerignore
.gitignore
Makefile
README.md
```

测试文件与实现文件同目录，命名 `*_test.go`。

---

### 任务 1：Go 骨架、配置与健康检查

**文件：**
- 创建：`go.mod`、`.gitignore`、`cmd/server/main.go`、`internal/config/config.go`、`internal/config/config_test.go`、`internal/httpapi/server.go`、`internal/httpapi/health_test.go`

- [ ] **步骤 0：初始化 git 仓库并提交设计文档（若尚未初始化）**

```bash
git init
printf '%s\n' 'web/node_modules/' '/data/' '/library/' '.DS_Store' '*.log' > .gitignore
git add .gitignore docs
git commit -m "docs: add design and M1 implementation plan"
```

- [ ] **步骤 1：初始化模块与配置测试**

运行：

```bash
go mod init paper-pavilion
```

创建 `internal/config/config_test.go`：

```go
func TestLoadDefaults(t *testing.T) {
	for _, k := range []string{"PORT", "LIBRARY_DIR", "DATA_DIR", "BASE_PATH", "AUTH_PASSWORD", "AUTH_DISABLED", "SCAN_INTERVAL", "SCAN_ON_START", "PUID", "PGID", "TZ"} {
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
```

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/config -run TestLoad -v`
预期：FAIL，`undefined: Load`。

- [ ] **步骤 3：实现 `internal/config/config.go`**

```go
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

func Load() (Config, error)
```

规则：空环境变量视为未设置；`SCAN_INTERVAL` 用 `time.ParseDuration`，空为 0；`SCAN_ON_START` 空为 true，`false/0/no` 为 false；`AUTH_DISABLED` 仅 `true/1/yes` 为 true；`PUID/PGID` 空为 1000；`BASE_PATH` 必须为空或以 `/` 开头，去掉尾部 `/`，不允许 `..`。

- [ ] **步骤 4：创建最小 HTTP 服务**

`internal/httpapi/server.go`：

```go
func New(cfg config.Config) http.Handler
```

返回 chi 路由，注册 `GET /healthz` → `200 {"status":"ok"}`。`health_test.go` 用 `httptest` 断言状态码与 JSON。

`cmd/server/main.go`：加载配置、创建 `LIBRARY_DIR`/`DATA_DIR`（`0755`）、`http.ListenAndServe(":"+cfg.Port, httpapi.New(cfg))`；日志打印监听地址与「M1 无认证，不要暴露公网」警告。

- [ ] **步骤 5：运行测试与构建**

运行：`go test ./... && go build ./cmd/server`
预期：PASS，构建成功。

- [ ] **步骤 6：Commit**

```bash
git add go.mod cmd internal
git commit -m "feat: bootstrap Go server with config and health check"
```

---

### 任务 2：SQLite 存储与书目 CRUD

**文件：**
- 创建：`internal/model/model.go`、`internal/store/store.go`、`internal/store/schema.sql`、`internal/store/books.go`、`internal/store/books_test.go`

- [ ] **步骤 1：定义共享类型**

`internal/model/model.go`：

```go
type Book struct {
	ID           int64
	Filename     string
	Size         int64
	Mtime        int64
	PageCount    int
	CoverEntry   string
	ParsedTitle  string
	ParsedAuthor string
	ParseVersion int
	Missing      bool
	DeletedAt    *int64
	CreatedAt    int64
	UpdatedAt    int64
}

type Page struct {
	Index int
	Name  string
	Size  uint64
}
```

- [ ] **步骤 2：编写失败测试**

`internal/store/books_test.go` 覆盖：

```go
func TestUpsertBookIsIdempotentByFilename(t *testing.T)
// 第一次返回 created=true；第二次同 filename 返回 created=false 且 id 不变，size/mtime/page_count 更新

func TestListBooksFiltersDeletedAndMissing(t *testing.T)
// 默认过滤 deleted_at 非空与 missing=1；BookFilter{IncludeDeleted:true} 才返回已删除书

func TestMarkMissingExcept(t *testing.T)
// 库中 A、B；传入 [A] 后 B.missing=true，A.missing=false

func TestFilenamesAreCaseSensitive(t *testing.T)
// A.zip 与 a.zip 可同时插入并各自查到
```

用 `t.TempDir()` 调 `Open`。

- [ ] **步骤 3：运行测试验证失败**

运行：`go test ./internal/store -v`
预期：FAIL，`undefined: Open`。

- [ ] **步骤 4：实现 `internal/store`**

依赖 `modernc.org/sqlite`；驱动名 `"sqlite"`；DSN：

```go
file:<dataDir>/paper-pavilion.db?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)
```

`schema.sql` 使用规格 6.3 的六张表（`books/progress/history/bookmarks/trash/settings/sessions`），用 `//go:embed schema.sql` 在 `Open` 时执行 `CREATE TABLE IF NOT EXISTS`。

`Open(dataDir string) (*Store, error)`：创建目录、打开、`Ping`、迁移。`Close()`。

`books.go`：

```go
type BookFilter struct {
	IncludeDeleted bool
	IncludeMissing bool
}

func (s *Store) UpsertBook(ctx context.Context, b model.Book) (model.Book, bool, error)
func (s *Store) GetBook(ctx context.Context, id int64) (model.Book, error)
func (s *Store) GetBookByFilename(ctx context.Context, filename string) (model.Book, error)
func (s *Store) ListBooks(ctx context.Context, f BookFilter) ([]model.Book, error)
func (s *Store) MarkMissingExcept(ctx context.Context, keep []string) error
```

Upsert 按 `filename` 冲突更新 `size/mtime/page_count/cover_entry/parsed_title/parsed_author/parse_version/missing=0/updated_at`，保留 `id/created_at/deleted_at`。查询用 `sql.ErrNoRows` 包装成 `ErrNotFound`。

- [ ] **步骤 5：运行测试**

运行：`go test ./internal/store -v`
预期：PASS。

- [ ] **步骤 6：Commit**

```bash
git add internal/model internal/store go.mod go.sum
git commit -m "feat: add sqlite store and book repository"
```

---

### 任务 3：文件名解析

**文件：**
- 创建：`internal/library/filename.go`、`internal/library/filename_test.go`

- [ ] **步骤 1：编写表驱动测试**

```go
func TestParseFilename(t *testing.T) {
	cases := []struct{ in, author, title string }{
		{"[rokkaku yasosuke] 我要让你彻底融化（无码）.zip", "rokkaku yasosuke", "我要让你彻底融化（无码）"},
		{"【六角八十助】测试漫画.CBZ", "六角八十助", "测试漫画"},
		{"[作者] [社团] 标题.zip", "作者", "标题"},
		{"没有作者.zip", "未知作者", "没有作者"},
		{"[作者]标题.zip", "作者", "标题"},
		{"[ 作者 ]  标题 .zip", "作者", "标题"},
	}
	for _, c := range cases { ... }
}
```

同时断言 `ParseVersion == 1`、空字符串返回 `{未知作者, ""}`。

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/library -run TestParseFilename -v`
预期：FAIL，`undefined: ParseFilename`。

- [ ] **步骤 3：实现**

```go
const ParseVersion = 1
const UnknownAuthor = "未知作者"

type ParsedName struct {
	Author string
	Title  string
}

func ParseFilename(filename string) ParsedName
```

规则：`filepath.Ext` 去扩展名；循环读取开头连续的 `[...]`/`【...】`；第一组为作者，其余组丢弃；剩余部分 `TrimSpace` 为标题；无方括号整名为标题。作者/标题为空时回退 `未知作者`/原标题。

- [ ] **步骤 4：运行测试**

运行：`go test ./internal/library -run TestParseFilename -v`
预期：PASS。

- [ ] **步骤 5：Commit**

```bash
git add internal/library/filename.go internal/library/filename_test.go
git commit -m "feat: parse author and title from comic filenames"
```

---

### 任务 4：ZIP 页列表与自然排序

**文件：**
- 创建：`internal/archive/natural.go`、`internal/archive/pages.go`、`internal/archive/pages_test.go`

- [ ] **步骤 1：编写自然排序与页列表测试**

测试内联创建 ZIP：

```go
func writeZip(t *testing.T, entries map[string]string) string
// 用 archive/zip 写入临时 .zip；entries 的 value 写入 1x1 PNG 或任意字节
```

断言：

- `page 1.jpg`、`page 2.jpg`、`page 10.jpg` 排序为 1、2、10。
- `__MACOSX/._1.jpg`、`.DS_Store`、目录项、`cover.txt` 被过滤。
- 扩展名白名单大小写不敏感（`.JPG` 收）。
- 零图片包返回空切片、无错误。
- 加密标志位：构造 `zip.FileHeader.Flags |= 0x1` 的文件，`ListPages` 返回 `ErrEncrypted`。
- 损坏文件：随机字节写 `.zip`，返回错误且不是 `ErrEncrypted`。
- GBK：用 `simplifiedchinese.GBK.NewEncoder().Bytes([]byte("第一页.jpg"))` 写入 `NonUTF8: true`，`DecodeEntryName` 返回「第一页.jpg」。
- 自然排序：`func NaturalLess(a, b string) bool` 直接测 `a2 < a10`、大小写不敏感、数字前缀。

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/archive -v`
预期：FAIL，`undefined: ListPages`。

- [ ] **步骤 3：实现自然排序**

`natural.go`：按 rune 扫描，连续数字段转整数比较（超过 int64 时按长度/字符串比较），其余段 `strings.ToLower` 后比较；相等返回 false 以保持稳定排序。

- [ ] **步骤 4：实现页列表**

```go
var ErrEncrypted = errors.New("encrypted zip is not supported")

func ListPages(path string) ([]model.Page, error)
func DecodeEntryName(f *zip.File) string
func IsImageEntry(name string) bool
```

流程：`zip.OpenReader`；遍历 `File`；`f.FileInfo().IsDir()` 跳过；`f.Flags&0x1 != 0` 返回 `ErrEncrypted`；`IsImageEntry` 白名单 `.jpg .jpeg .png .webp .gif .bmp`；跳过路径中含 `__MACOSX/`、任一段以 `.` 开头的条目；解码名；按解码名 `NaturalLess` 稳定排序；生成 `Index` 从 0 开始。

`DecodeEntryName`：`f.NonUTF8` 为 false 直接返回 `f.Name`；否则尝试 `GBK.NewDecoder().Bytes`，失败回退 `f.Name`。

- [ ] **步骤 5：运行测试**

运行：`go test ./internal/archive -v`
预期：PASS。

- [ ] **步骤 6：Commit**

```bash
git add internal/archive
git commit -m "feat: list and naturally sort image pages from zip archives"
```

---

### 任务 5：`library.yaml` 读写、合并与原子写

**文件：**
- 创建：`internal/library/library.go`、`internal/library/library_test.go`

- [ ] **步骤 1：编写测试**

覆盖：

```go
func TestOpenMissingCreatesDefaultsOnLoad(t *testing.T) // 不写文件；Snapshot 的 Version=1、Direction=rtl
func TestLoadMergesBookMetadata(t *testing.T)          // YAML 含 book 条目，Snapshot 可读
func TestUpdateBookWritesAtomicallyAndReloads(t *testing.T)
func TestUnknownTopLevelFieldSurvivesRewrite(t *testing.T) // 手写 future_key: 1，UpdateBook 后仍在
func TestMalformedYAMLReturnsError(t *testing.T)          // Open 返回 ErrInvalidYAML
func TestCanonicalAuthorUsesAliases(t *testing.T)         // authors 映射把别名归一
func TestResolvePriority(t *testing.T)                    // 书方向 > defaults > rtl；title/author 覆盖解析值
```

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/library -v`
预期：FAIL，`undefined: Open`。

- [ ] **步骤 3：实现数据结构与读取**

```go
type BookMeta struct {
	Title                 string         `yaml:"title,omitempty"`
	TitleAliases          []string       `yaml:"title_aliases,omitempty"`
	Author                string         `yaml:"author,omitempty"`
	Tags                  []string       `yaml:"tags,omitempty"`
	Rating                int            `yaml:"rating,omitempty"`
	ReadingDirection      string         `yaml:"reading_direction,omitempty"`
	Cover                 string         `yaml:"cover,omitempty"`
	Note                  string         `yaml:"note,omitempty"`
	DoublePageCoverSingle *bool          `yaml:"double_page_cover_single,omitempty"`
	Extra                 map[string]any `yaml:",inline"`
}

type Data struct {
	Version  int                   `yaml:"version"`
	Defaults Defaults              `yaml:"defaults"`
	Authors  map[string]AuthorInfo `yaml:"authors,omitempty"`
	Books    map[string]BookMeta   `yaml:"books,omitempty"`
	Extra    map[string]any        `yaml:",inline"`
}

type Library struct { /* path, mu, data, mtime */ }

func Open(path string) (*Library, error)
func (l *Library) Snapshot() Data
func (l *Library) Reload() error
```

`Open` 文件不存在时返回空库（内存中 `Version:1`、`Defaults.ReadingDirection:"rtl"`），不创建文件。存在则 `yaml.Unmarshal` 到 `Data`；解析失败返回 `fmt.Errorf("%w: %v", ErrInvalidYAML, err)`。读取时比较 mtime，变化则重载。`Snapshot` 必须深拷贝 `Books/Authors/Extra` 与切片，避免调用方与后续重载竞争。

- [ ] **步骤 4：实现写入与合并**

```go
func (l *Library) UpdateBook(filename string, mutate func(*BookMeta)) error
func (l *Library) SetBook(filename string, meta BookMeta) error
func (l *Library) RemoveBook(filename string) (BookMeta, bool, error)
func (l *Library) SetDefaultDirection(dir string) error
```

写入流程：加锁 → 从磁盘重读（不存在则空）→ 修改 → `yaml.Marshal` → 同目录 `os.CreateTemp` → 写入 → `Sync` → `Close` → `os.Rename` → 更新内存与 mtime。任何错误删除临时文件并返回。`SetDefaultDirection` 仅接受 `rtl`/`ltr`。

- [ ] **步骤 5：实现作者归一与合并结果**

```go
type Resolved struct {
	Book      model.Book
	Meta      BookMeta
	Title     string
	Author    string
	Direction string
}

func Resolve(b model.Book, d Data) Resolved
func (d Data) CanonicalAuthor(name string) string
```

`Resolve`：`Title = Meta.Title` 否则 `ParsedTitle` 否则去扩展名文件名；`Author = Meta.Author` 否则 `ParsedAuthor` 否则 `UnknownAuthor`，再经 `CanonicalAuthor`；`Direction = Meta.ReadingDirection` > `Defaults.ReadingDirection` > `rtl`。`CanonicalAuthor` 构建 alias→规范名映射，命中返回规范名，否则原样；空作者返回 `UnknownAuthor`。

- [ ] **步骤 6：运行测试**

运行：`go test ./internal/library -v`
预期：PASS。

- [ ] **步骤 7：Commit**

```bash
git add internal/library
git commit -m "feat: read, merge and atomically write library metadata"
```

---

### 任务 6：扫描器与缺失标记

**文件：**
- 创建：`internal/scanner/scanner.go`、`internal/scanner/scanner_test.go`
- 修改：`internal/store/books.go`（如需要补充查询）

- [ ] **步骤 1：编写集成测试**

用 `t.TempDir()` 建库目录，写入 3 个 ZIP：

- `[作者A] 第一本.zip`：3 页。
- `[作者B] 第二本.CBZ`：1 页。
- `[作者C] 空本.zip`：0 页（只有非图片条目）。
- `坏包.zip`：随机字节。
- 加密包：写一个 `Flags |= 0x1` 的条目。
- 目录下再放 `notes.txt`、`.hidden.zip`、`.paper-pavilion/trash/x.zip`。

断言：

```go
res, err := sc.Scan(ctx)
// res.Added == 3, res.Errors == 2（坏包 + 加密包）
// store 中恰好 3 本；第一本 parsed_author=作者A、page_count=3；空本 page_count=0
// 第二次扫描 res.Added==0，书 id 不变
// 删除第二本文件后再扫，该书 missing=true，ListBooks(默认) 不返回
// 恢复第二本文件（size/mtime 变）后再扫，missing 清除
// 状态最终为 done，Total/Done 合理
```

并发测试：启动 `Start` 后立即再次 `Start` 返回 false。

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/scanner -v`
预期：FAIL，`undefined: New`。

- [ ] **步骤 3：实现扫描器**

```go
type Result struct {
	Added   int `json:"added"`
	Updated int `json:"updated"`
	Missing int `json:"missing"`
	Errors  int `json:"errors"`
}

type Status struct {
	State      string `json:"state"` // idle|running|done|error
	Total      int    `json:"total"`
	Done       int    `json:"done"`
	Error      string `json:"error,omitempty"`
	StartedAt  int64  `json:"startedAt,omitempty"`
	FinishedAt int64  `json:"finishedAt,omitempty"`
}

func New(st *store.Store, libDir string) *Scanner
func (s *Scanner) Scan(ctx context.Context) (Result, error)
func (s *Scanner) Start(ctx context.Context) bool
func (s *Scanner) Status() Status
```

`Scan` 流程：`os.ReadDir`；跳过目录、隐藏名、`.paper-pavilion`；扩展名 `.zip/.cbz` 大小写不敏感；`os.Stat` 取 size/mtime；`store.GetBookByFilename`，size/mtime 未变且 `Missing=false` 则计入已见并跳过；未变但 `Missing=true` 则仍 `UpsertBook` 以清除缺失；`archive.ListPages` 失败则 `Errors++`、记录日志并继续（**不写库**）；成功则 `library.ParseFilename` + `store.UpsertBook`；收集所有成功文件名；最后 `store.MarkMissingExcept(filenames)`。

`Start` 用 `atomic.CompareAndSwap` 防重入，起 goroutine 执行 `Scan` 并写状态；`Scan` 同步执行时也更新状态。`Total` 为发现的候选数，`Done` 每处理一个递增。

- [ ] **步骤 4：运行测试**

运行：`go test ./internal/scanner -v`
预期：PASS。

- [ ] **步骤 5：Commit**

```bash
git add internal/scanner internal/store
git commit -m "feat: scan library directory and track missing books"
```

---

### 任务 7：书目、作者与扫描 HTTP API

**文件：**
- 修改：`internal/httpapi/server.go`（改为依赖注入）、`internal/httpapi/health_test.go`
- 创建：`internal/httpapi/books.go`、`internal/httpapi/scan.go`、`internal/httpapi/respond.go`、`internal/httpapi/books_test.go`、`internal/webui/embed.go`、`internal/webui/dist/index.html`

- [ ] **步骤 1：编写 API 测试**

用临时 store/library/scanner 构造 `New(Deps{...})`，`httptest` 断言：

- `GET /healthz` → 200。
- `GET /api/books` → `{"books":[...]}`，字段含 `id/filename/title/author/tags/rating/pageCount/direction`；YAML 标题/作者覆盖解析值。
- `GET /api/books/{id}` → 200；不存在 → 404 `{"error":"not_found"}`。
- `GET /api/authors` → 按规范作者聚合计数，排序按 count 降序、名字升序。
- `POST /api/scan` → 202；扫描中再次 POST → 409。
- `GET /api/scan/status` → 状态 JSON。

- [ ] **步骤 2：运行测试验证失败**

运行：`go test ./internal/httpapi -v`
预期：FAIL，`undefined: Deps`。

- [ ] **步骤 3：实现依赖注入与 DTO**

```go
type Deps struct {
	Config  config.Config
	Store   *store.Store
	Library *library.Library
	Scanner *scanner.Scanner
}

func New(d Deps) http.Handler
```

`server.go`：chi 路由；`/api` 下挂 books/authors/scan；静态资源从 `webui.FS()` 提供，非 `/api`、非 `/healthz` 的路径回退 `index.html`（`http.FileServer` + `fs.Stat` 判断）。M1 不加认证中间件。本任务同时创建 `internal/webui/embed.go`（`//go:embed all:dist`）与占位 `internal/webui/dist/index.html`（内容：`<!doctype html><title>纸间阁</title>`），供任务 8 覆盖。

DTO：

```go
type bookDTO struct {
	ID           int64    `json:"id"`
	Filename     string   `json:"filename"`
	Title        string   `json:"title"`
	Author       string   `json:"author"`
	Tags         []string `json:"tags"`
	Rating       int      `json:"rating"`
	PageCount    int      `json:"pageCount"`
	Direction    string   `json:"direction"`
	Missing      bool     `json:"missing"`
}
```

`GET /api/books` 读 `store.ListBooks(ctx, store.BookFilter{})`，对每本 `library.Snapshot()` 一次取快照后 `Resolve`；按 `created_at` 降序、`id` 升序。`authors` 用 `map[string]int` 聚合。`GET /api/books/{id}` 使用 `chi.URLParam` + `strconv.ParseInt`。

`respond.go`：

```go
func writeJSON(w http.ResponseWriter, status int, v any)
func writeError(w http.ResponseWriter, status int, code, message string)
```

- [ ] **步骤 4：实现扫描端点**

`POST /api/scan`：`scanner.Start(r.Context())`；true → 202 `{"state":"running"}`，false → 409 `{"error":"scan_in_progress"}`。`GET /api/scan/status` → 200 `Status`。

- [ ] **步骤 5：更新 `main.go` 装配**

打开 store（`store.Open(cfg.DataDir)`）、library（`library.Open(filepath.Join(cfg.LibraryDir, "library.yaml"))`）、scanner（`scanner.New(st, cfg.LibraryDir)`）；`SCAN_ON_START` 为 true 时 `scanner.Start`；`SCAN_INTERVAL > 0` 时启动 ticker 周期调用 `scanner.Start`。失败时 `log.Fatal` 并给出中文提示。

- [ ] **步骤 6：运行测试**

运行：`go test ./...`
预期：PASS。

- [ ] **步骤 7：Commit**

```bash
git add cmd internal/httpapi
git commit -m "feat: expose books, authors and scan APIs"
```

---

### 任务 8：前端书架、作者页与全部漫画

**文件：**
- 创建：`web/package.json`、`web/package-lock.json`、`web/vite.config.ts`、`web/tsconfig.json`、`web/index.html`、`web/src/main.tsx`、`web/src/App.tsx`、`web/src/styles.css`、`web/src/api/client.ts`、`web/src/components/Layout.tsx`、`web/src/components/BookCard.tsx`、`web/src/pages/Bookshelf.tsx`、`web/src/pages/AuthorPage.tsx`、`web/src/pages/AllBooks.tsx`
- 修改：`internal/webui/embed.go`、`internal/webui/dist/index.html`（构建覆盖）

- [ ] **步骤 1：初始化 Vite 工程**

`web/package.json` 依赖：`react`、`react-dom`、`react-router-dom`、`@tanstack/react-query`、`@radix-ui/react-dialog`、`@radix-ui/react-dropdown-menu`；开发依赖：`vite`、`@vitejs/plugin-react`、`typescript`、`tailwindcss`、`@tailwindcss/vite`、`vitest`、`@types/react`、`@types/react-dom`、`jsdom`。

`vite.config.ts`：

```ts
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "../internal/webui/dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:8080" } },
})
```

`styles.css` 用 `@import "tailwindcss";`，定义纸感暖白 `--color-paper: #f7f3ea`、墨色 `--color-ink: #24211d`，支持 `prefers-color-scheme: dark`。

- [ ] **步骤 2：实现 API 客户端与类型**

```ts
export type Book = {
  id: number; filename: string; title: string; author: string;
  tags: string[]; rating: number; pageCount: number;
  direction: "rtl" | "ltr"; missing: boolean;
}
export async function fetchBooks(): Promise<Book[]>
export async function fetchBook(id: number): Promise<Book>
export async function fetchAuthors(): Promise<{ name: string; count: number }[]>
export async function triggerScan(): Promise<void>
```

统一处理非 2xx：抛出 `ApiError { status, code, message }`。

- [ ] **步骤 3：实现路由与布局**

`App.tsx`：`QueryClientProvider` + `BrowserRouter`；路由 `/`（书架）、`/books`（全部）、`/authors/:name`（作者）、`*` → 404。`Layout` 顶部标题「纸间阁」、搜索框占位（M4 接搜索）、导航「书架 / 全部漫画 / 设置」；移动端底部导航。

- [ ] **步骤 4：实现书架**

`Bookshelf` 拉 `fetchBooks`：顶部「最近添加」网格（最多 12 本），下方作者索引（首字圆形 + 姓名 + 作品数，点击进作者页）。空库显示「把 ZIP 放进漫画目录，然后点击扫描」，带「扫描书库」按钮，触发 `triggerScan` 后轮询 `/api/scan/status` 直到 `done` 并 invalidate 查询。

`BookCard`：封面占位用标题首字 + 渐变色（M2 换真实封面），显示标题、作者、页数、评分星。

`AllBooks`：同一数据源，网格；M4 加筛选。

`AuthorPage`：按 `:name` 过滤，显示作品网格与计数。

- [ ] **步骤 5：确认嵌入资源**

`internal/webui/embed.go` 由任务 7 建立，保持：

```go
//go:embed all:dist
var dist embed.FS

func FS() (fs.FS, error) { return fs.Sub(dist, "dist") }
```

`npm run build` 会清空并覆盖 `internal/webui/dist`。

- [ ] **步骤 6：构建并验证**

运行：

```bash
cd web && npm install && npm run build
cd .. && go build ./cmd/server
```

预期：`internal/webui/dist/index.html` 与 assets 生成，Go 构建成功。

- [ ] **步骤 7：手工冒烟**

准备临时库：

```bash
mkdir -p /tmp/pp-lib && cp "/Users/geilman/Downloads/测试漫画.zip" /tmp/pp-lib/
LIBRARY_DIR=/tmp/pp-lib DATA_DIR=/tmp/pp-data go run ./cmd/server
```

浏览器 `http://localhost:8080`：看到「测试漫画」，作者显示 `rokkaku yasosuke`；作者页可进入；`/api/authors` 有 1 条。

- [ ] **步骤 8：Commit**

```bash
git add web internal/webui
git commit -m "feat: add bookshelf, author index and all-books SPA"
```

---

### 任务 9：Docker 镜像、Compose 与文档

**文件：**
- 创建：`Dockerfile`、`docker-compose.yml`、`.dockerignore`、`Makefile`、`README.md`
- 修改：`.gitignore`

- [ ] **步骤 1：编写 Dockerfile**

三阶段：

```dockerfile
FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/internal/webui/dist ./internal/webui/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/paper-pavilion ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache tzdata
WORKDIR /app
COPY --from=build /out/paper-pavilion /app/paper-pavilion
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/app/paper-pavilion"]
```

M1 以 root 运行并在 README 标注 M4 改非 root；`.dockerignore` 排除 `web/node_modules`、`.git`、`data`、`library`、`docs`。

- [ ] **步骤 2：编写 Compose 与 Makefile**

`docker-compose.yml` 按规格 12 节；先注释 `AUTH_PASSWORD`。`Makefile`：

```make
dev:        ## go run + 前端已构建
	go run ./cmd/server
web:
	cd web && npm run build
test:
	go test ./...
docker:
	docker build -t paper-pavilion:dev .
```

- [ ] **步骤 3：编写 README**

包含：项目定位、截图占位、快速开始（Docker / 本地）、目录结构、`library.yaml` 示例、环境变量表、M1 范围与「无认证，勿暴露公网」警告、备份说明（`library.yaml` + `/data`）、开发命令。

- [ ] **步骤 4：构建并运行容器（OrbStack）**

```bash
docker build -t paper-pavilion:dev .
docker run --rm -p 18080:8080 \
  -v /tmp/pp-lib:/library:ro -v /tmp/pp-data:/data \
  -e LIBRARY_DIR=/library -e DATA_DIR=/data \
  paper-pavilion:dev
```

另一终端：

```bash
curl -s http://localhost:18080/healthz
curl -s http://localhost:18080/api/books
```

预期：`{"status":"ok"}`；书目 JSON 含「测试漫画」。容器日志显示启动警告。

- [ ] **步骤 5：检查镜像体积**

运行：`docker images paper-pavilion:dev --format '{{.Size}}'`
预期：≤ 80 MB（M1 目标；M4 继续瘦身）。

- [ ] **步骤 6：Commit**

```bash
git add Dockerfile docker-compose.yml .dockerignore .gitignore Makefile README.md
git commit -m "build: add multi-stage Docker image and deployment docs"
```

---

## 里程碑验收

- [x] `go test ./...` 全绿。
- [x] `cd web && npm run build` 成功。
- [x] 本地 `go run ./cmd/server` 扫描样例库，书架显示书名与作者。
- [x] OrbStack `docker run` 后 `/healthz` 与 `/api/books` 正常（用本地 linux/arm64 二进制 + `alpine:3.22` 构建等价运行镜像验证；本机 registry mirror 故障，官方多阶段 Dockerfile 未能在本机完整构建）。
- [x] 删除样例 ZIP 再扫描，书目从书架消失（missing），恢复文件后重新出现。
- [x] `library.yaml` 手改标题后刷新页面生效。

## 后续计划

M2（阅读器）、M3（写操作）、M4（搜索/认证/打磨）各自单独成计划，在上一里程碑验收后编写，避免接口在实现前被过度假设。
