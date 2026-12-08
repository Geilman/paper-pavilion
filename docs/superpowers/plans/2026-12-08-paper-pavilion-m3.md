# 纸间阁 M3 — 写操作与回收站

**目标**：在不破坏原 ZIP、不丢阅读进度与书签的前提下，支持页删除/改名、整本改名、整本软删除、回收站恢复与永久删除。

**前置**：M2 完成（`5477708`）；UI 密度/列表视图分支 `feat/ui-density` 独立合并。

**状态**：已完成（2026-12-08）。后端 `bc0b33a`，前端 `b332e1a`，合并 `6c76ad8`；验收项全部通过。

## 任务

1. **归档重写**
   - `internal/archive/rewrite.go`：同目录临时 ZIP 逐条复制、fsync、原子 rename；失败原包不动，临时文件清理。
   - `RewriteOptions{Renames map[string]string, Deletes map[string]bool}`，保留未目标条目与压缩方式。
   - 测试：改名、删除、目录/非图片条目保留、非法目标不动原包。

2. **Store 扩展**
   - `trash` 表：`book_id UNIQUE`、`trashed_name`、`deleted_at`，外键级联。
   - `ErrConflict`；`UpdateFileInfo`、`RenameBook`、`TrashBook`、`ListTrash`、`RestoreBook`、`DeleteBookPermanently`、`UpdateBookmarkPage`。
   - 测试：重命名唯一冲突、软删除保留进度/书签、恢复保留 id、永久删除级联。

3. **按书写锁**
   - `internal/booklock`：按 book id 的 TryLock；`Deps` 在 `New` 中初始化。
   - 占用时返回 `409 book_busy`。

4. **页面 API**
   - `PATCH /api/books/{id}/pages/{index}` body `{"name":"002.jpg"}`；保留原目录与扩展名（省略时），拒绝分隔符/控制字符/隐藏名/不支持扩展/重名。
   - `DELETE /api/books/{id}/pages/{index}`；拒绝删除最后一页。
   - 重写后更新 size/mtime/page_count/cover_entry；按 `page_name` 重映射进度与书签，删除已删页书签，夹取进度，finished 重算。
   - 错误：400 参数、404 页不存在、409 busy、422 加密。

5. **整本 API**
   - `POST /api/books/{id}/rename` body `{"filename":"新名.zip"}`：同名目录内改文件、DB filename、YAML 键；失败回滚；返回新 book。
   - `DELETE /api/books/{id}`：文件移到 `.paper-pavilion/trash/<UTC>-<原名>`，软删除，保留 YAML/进度/书签。
   - `GET /api/trash`；`POST /api/trash/{id}/restore`；`DELETE /api/trash/{id}`（永久删除文件、DB、YAML）。
   - 目标已存在返回 409。

6. **前端**
   - 详情页缩略图操作菜单：从该页阅读、重命名页、删除页。
   - 详情页整本重命名、删除（确认）；删除后回书架。
   - 设置页启用：扫描状态、回收站列表、恢复/永久删除。
   - 所有写操作 loading/禁用、错误提示、成功后 invalidate 相关 query。

7. **验收**
   - `go test ./...`、`go test -race ./...`、`go vet ./...`、`npm test`、`npm run build`。
   - Playwright：页改名后进度/书签仍在；删页后进度夹取；整本改名后 id/进度保留；删除→回收站→恢复；永久删除。
   - Docker/本地实例冒烟；README 与设计文档同步。

## 非目标（M4）

认证、搜索筛选、BASE_PATH、ZIP LRU、性能调优、NAS 真机验收。
