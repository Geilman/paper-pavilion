# M2 阅读器与阅读状态实施计划

> 依据 `docs/superpowers/specs/2026-12-08-paper-pavilion-design.md`，M1 已完成。

## 目标

打开一本书能读：页列表、原图/缩略图、单页/双页、RTL/LTR、缩放、键盘/滚轮/触摸、进度、历史、书签、继续阅读。

## 后端

1. SQLite 迁移：`progress` 增加 `page_name`、`finished`；`bookmarks` 增加 `page_name`。保留 `page` 列作为索引，避免重建表。
2. `store` 阅读状态：`GetProgress`、`SetProgress`、`AddHistory`（同书 30 分钟内合并）、`ListHistory`、`ContinueReading`、`AddBookmark`、`ListBookmarks`、`DeleteBookmark`。
3. `archive.OpenEntry`：按 ZIP 原始条目名取流；`model.Page` 增加 `RawName`（不输出 JSON），避免 GBK 显示名无法定位条目。
4. `internal/thumbs`：按宽度生成 JPEG（q82），磁盘缓存 `data/thumbs`，并发上限 2，超过 500MB 按修改时间淘汰。原图失败时派生图回退原图。
5. API：
   - `GET /api/books/{id}/pages`
   - `GET /api/books/{id}/pages/{index}/image?w=`
   - `GET /api/books/{id}/cover`
   - `GET|PUT /api/books/{id}/progress`
   - `POST /api/books/{id}/history`
   - `GET /api/history?limit=`
   - `GET /api/continue?limit=`
   - `GET|POST /api/books/{id}/bookmarks`
   - `DELETE /api/books/{id}/bookmarks/{bookmarkId}`
   - `PUT /api/books/{id}/direction`
6. 图片 ETag、`If-None-Match`、`Cache-Control: private`；页索引越界 404，非法 id 400。

## 前端

1. 路由 `/books/:id/read`，书架卡片进入阅读器。
2. 阅读器：单页/双页、封面单页、RTL/LTR、整页/适宽/适高/原始、缩放与拖动、键盘、滚轮、点击区、触摸滑动、双击缩放、全屏。
3. 预加载前后各 2 页；缩略图抽屉（`w=160`）；书签面板。
4. 进度：进入读取，切页防抖 1 秒写入；最后一页标记完成；方向切换立即写 YAML。
5. 书架增加“继续阅读”，显示最近未读完的书与页码。
6. 手机：单页默认、工具栏自动隐藏、底部进度条。

## 验收

- `go test ./...`、`go test -race ./...`、`npm test`、`npm run build` 全绿。
- 本地打开样例 ZIP：翻页、双页、方向、缩放、书签、刷新后进度恢复。
- 删除书签、改方向后刷新仍生效。
- Docker 等价运行镜像可访问阅读器。
