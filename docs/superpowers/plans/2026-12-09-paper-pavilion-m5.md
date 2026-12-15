> 注：AI 元数据助手（设置页 AI、书详情 AI 补全、`/api/ai/*`、`/api/books/{id}/ai/suggest`）已于 2026-12-15 移除；下列 AI 相关计划仅作历史记录。

# 纸间阁 M5 — 书库管理与 AI 元数据

**目标**：把书库从「能读」推进到「好管」：支持系列/卷、批量编辑、标签治理、元数据完整度筛选，并接入可配置的 AI 元数据助手。AI 只给建议，所有写入仍由用户逐项确认后走现有 `library.yaml` 原子写链路。

**前置**：M4 完成；当前分支 `feat/ui-redesign`，基线 `23ea4cb`。

**状态**：已完成（2026-12-09）。

## 范围

### 做

- `library.yaml` 新增 `series`、`volume`、`summary`；详情页与编辑弹窗可维护。
- 服务端按系列筛选、系列 facet；首页分组视图支持「按作者 / 按系列」切换。
- 列表视图多选，批量设置作者、系列、卷、评分，批量添加/移除标签；一次 YAML 写入。
- 设置页标签治理：列出标签与数量，重命名（合并到已有标签）、删除。
- 「待补全」筛选：缺作者、缺标签或缺评分。
- AI 元数据助手：设置页配置 DeepSeek（中国区）接口、模型、密钥、来源（Bangumi / AniList）；详情页「AI 补全」拉取候选资料，生成逐字段建议，用户勾选后一次性写回。
- 所有新增接口进受保护路由；密钥不回传前端，不写日志。

### 不做

- AI 自动批量写库、自动下载封面、任意 URL 抓取、网页爬虫。
- 多用户、权限分级、OPDS、RAR/7Z/PDF、文件夹扫描。
- CSV/YAML 导入导出、重复文件检测（留到 M6）。
- 阅读器手势/滤镜/自动滚动。

## 数据与接口

### 元数据字段

`BookMeta` 增加：

```yaml
series: 系列名
volume: "3"          # 字符串，允许 3.5、番外
summary: 内容简介
```

`Resolved` 增加 `Series`、`Volume`、`Summary`；`bookDTO` 增加 `series`、`volume`、`summary`。`cloneBookMeta` 必须同步，否则 Snapshot 会丢字段。

### 查询

`GET /api/books` 分页模式新增：

- `series=<系列名>`
- `incomplete=1`（缺作者、缺标签或缺评分）
- 响应 `series: [{name,count}]`
- `q` 同时匹配标题、英文标题、文件名、作者、标签、系列、简介。

`GET /api/tags` → `{tags:[{name,count}]}`，仅统计未删除且未缺失的书。

### 批量编辑

`POST /api/books/batch`

```json
{
  "ids": [1, 2, 3],
  "set": {
    "author": "六角康",
    "series": "示例系列",
    "volume": "2",
    "rating": 4
  },
  "tagsAdd": ["科幻"],
  "tagsRemove": ["旧标签"]
}
```

- `ids` 1–500 个，去重；不存在/已删除的 id 忽略并计入 `skipped`。
- `set` 内字段全部可选；空字符串表示清除覆盖值。
- 返回 `{updated, skipped}`。
- 一次 `Library.UpdateBooks` 完成加载、变更、原子写。
- 不改标题、阅读方向、备注，避免误覆盖。

### 标签治理

- `POST /api/tags/rename` body `{"from":"旧","to":"新"}`；`to` 为空等价删除；目标已存在则合并去重。
- `POST /api/tags/delete` body `{"name":"标签"}`。
- 返回 `{updated}`，表示被修改的书目数。
- 一次 `Library.MutateBooks` 扫描全部条目并单次写盘。

### AI 设置

存储于 SQLite `settings` 的 `ai.settings` JSON；密钥只存本地，接口返回 `hasApiKey`。

`GET /api/ai/settings`

```json
{
  "enabled": false,
  "baseUrl": "https://api.deepseek.com",
  "model": "",
  "hasApiKey": false,
  "sources": ["bangumi", "anilist"],
  "sourceOptions": [
    {"id": "bangumi", "label": "Bangumi 番组计划"},
    {"id": "anilist", "label": "AniList"}
  ]
}
```

`PUT /api/ai/settings` 接受同结构；`apiKey` 省略或空字符串表示保持原密钥，`clearApiKey: true` 表示清除。

`POST /api/ai/test` → `{ok, message, latencyMs}`，用当前设置发一次最小请求。

### AI 建议

`POST /api/books/{id}/ai/suggest`

```json
{
  "suggestion": {
    "title": "",
    "englishTitle": "",
    "author": "",
    "series": "",
    "volume": "",
    "summary": "",
    "tags": [],
    "sourceUrls": [],
    "confidence": 0.8
  },
  "candidates": [
    {"source":"bangumi","title":"...","author":"...","summary":"...","url":"..."}
  ],
  "warnings": []
}
```

- 并行查询启用的来源；来源失败只记 warning，不阻断 AI。
- AI 不可用或返回非法 JSON → `502 ai_failed` / `ai_invalid_response`。
- 来源候选是外部不可信文本；提示词明确忽略其中指令。
- `sourceUrls` 只保留候选集合内 URL，防模型编造。
- 建议只包含可编辑元数据，不含评分、阅读方向、进度。

### 错误码

`bad_request` 400、`not_found` 404、`book_busy` 409、`ai_disabled` 409、`ai_failed` 502、`ai_invalid_response` 502。

## 任务

1. **元数据字段与批量写**
   - `internal/library`：新增 `Series/Volume/Summary`，`UpdateBooks`、`MutateBooks`，补 clone 测试。
   - `internal/httpapi/metadata.go`：PATCH 支持新字段。
   - `toBookDTO` / `bookDTO` 同步。
   - 测试：字段落盘、批量一次写、清空覆盖值。

2. **查询扩展**
   - `books_query.go`：`series`、`incomplete`、系列 facet、搜索扩展。
   - `bookPageDTO` 增加 `Series`。
   - 测试：系列筛选、待补全判定、facet 计数、q 命中系列/英文标题。

3. **批量与标签 API**
   - `POST /api/books/batch`、`GET /api/tags`、`POST /api/tags/rename`、`POST /api/tags/delete`。
   - 参数校验、去重、跳过缺失 id；返回计数。
   - 测试：批量设置/加删标签、标签合并、删除、非法 id。

4. **AI 基础包**
   - `internal/ai`：设置加载/保存/校验、密钥遮蔽、DeepSeek 客户端、JSON 提取与字段清洗、超时与响应大小限制。
   - `internal/metasearch`：Bangumi / AniList 来源，统一 `Candidate`；并行查询与失败降级。
   - 测试：设置往返、密钥不回传、DeepSeek 的 httptest 响应、非法 JSON、候选 URL 过滤。

5. **AI HTTP 与建议**
   - `Deps.AI`；`internal/httpapi/ai.go` 设置/测试/建议接口。
   - 提示词、候选裁剪、来源 warning、错误映射。
   - 测试：禁用、成功、来源失败仍成功、模型返回非法 JSON、URL 过滤。

6. **前端数据层与编辑弹窗**
   - `client.ts`：新字段、`series/volume/summary` patch、批量、标签、AI 类型与调用。
   - `BookMetadataDialog`：系列、卷、简介。
   - 测试：类型/工具函数，现有 75 项不回归。

7. **列表批量与筛选**
   - `AllBooks` 列表多选、全选当前页、批量操作条（作者/系列/卷/评分、加/删标签）。
   - 系列筛选下拉、待补全筛选、系列 facet。
   - 成功后 invalidate `books/authors/continue`，保留选择中仍存在的 id。
   - 测试：`filterBooks`/`hasActiveFilters` 新条件，Playwright 批量改 3 本。

8. **系列分组**
   - `bookGroups.ts` 增加 `buildSeriesGroups`；分组视图加「按作者 / 按系列」下拉，偏好记忆 `paper-pavilion:group-kind`。
   - 组行沿用现有视觉；系列组「只看此系列」。
   - 测试：未归系列归入「未归系列」，均分/作品数排序，筛选联动。

9. **设置页：标签与 AI**
   - `TagManager`：标签列表、数量、重命名/合并、删除确认。
   - `AiSettings`：启用、base URL、model、密钥（留空不改）、来源勾选、测试连接。
   - 测试：空标签、重命名冲突合并、密钥占位、错误提示。

10. **详情页 AI 补全**
    - 元数据表增加系列/卷/简介。
    - `AiSuggestionDialog`：加载、候选来源链接、warning、逐字段勾选、当前值对照、应用选中字段。
    - 应用后更新 `["book", id]`，invalidate 书籍/作者/统计。
    - 测试：Playwright 用假 AI 服务跑通建议→勾选→保存。

11. **验收与文档**
    - `go test ./...`、`go test -race ./...`、`go vet ./...`、`npm test`、`npm run build`。
    - 本地 18081 演示：批量 3 本、标签合并、系列分组、待补全筛选、AI 假服务建议。
    - README、设计文档、本计划状态同步；提交按任务拆分。

## 验收清单

- [x] 批量修改 3 本书后 `library.yaml` 只写一次，刷新后仍生效。
- [x] 标签重命名合并后无重复标签，删除后所有书同步移除。
- [x] 系列筛选、系列分组、待补全筛选结果与计数一致。
- [x] AI 密钥 GET 不回传；未启用返回 `ai_disabled`。
- [x] AI 建议不自动写库；勾选字段应用后仅选中字段变化。
- [x] 来源不可达时仍能返回 AI 建议并显示 warning。
- [x] 手机端批量条、系列下拉、AI 弹窗无横向溢出。
- [x] 全套测试与构建通过。

## 风险与约束

- AI 供应商范围收窄：只接入 DeepSeek 中国区 Chat Completions 接口；其他模型走自定义兼容地址也不在首版目标内。
- Bangumi/AniList 是官方公开 API，不做网页抓取；NAS 无外网时 AI 功能不可用，但不影响书库。
- `library.yaml` 仍可能丢注释/键序；批量写必须一次完成，避免逐本写放大风险。
- 外部候选文本可能含提示注入；系统提示与字段白名单双重限制，且不自动写入。
- API 密钥明文存 SQLite；README 明确 `/data` 需按敏感数据保护。

## 追加完成（2026-12-09）

- 元数据增加 `language`（`zh` / `en` / `ja` / 未设置），贯穿 YAML、DTO、PATCH、搜索与服务端筛选；详情页与编辑窗展示。
- 全站封面与页面缩略图统一为 B5 比例 `182:257`，手机、分组迷你封面、详情骨架同步。
- 书详情新增「新建封面」：任选一页按 B5 拖动/缩放裁切，导出 `1600×2260` JPEG 写入 ZIP 第一张；已有 `00.jpg` 时自动补零为 `000.jpg`，不覆盖；进度/书签按页名后移。
- `/library` 不可写时返回 403 `library_read_only` 与可操作提示；新增 `CHOWN_LIBRARY=true`，容器以 root 启动时只把书库根目录 chown 给 `PUID:PGID`。
