package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
	"paper-pavilion/internal/store"
	"paper-pavilion/internal/thumbs"
)

type pageDTO struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Size  uint64 `json:"size"`
}

type progressDTO struct {
	Page      int       `json:"page"`
	PageName  string    `json:"pageName"`
	Finished  bool      `json:"finished"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type bookmarkDTO struct {
	ID        int64     `json:"id"`
	Page      int       `json:"page"`
	PageName  string    `json:"pageName"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"createdAt"`
}

func toProgressDTO(p model.Progress) progressDTO {
	return progressDTO{Page: p.Page, PageName: p.PageName, Finished: p.Finished, UpdatedAt: p.UpdatedAt}
}

func toBookmarkDTO(b model.Bookmark) bookmarkDTO {
	return bookmarkDTO{ID: b.ID, Page: b.Page, PageName: b.PageName, Note: b.Note, CreatedAt: b.CreatedAt}
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "bad_request", "请求内容无效")
		return false
	}
	return true
}

func parseBookID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, fmt.Errorf("书目标识无效")
	}
	return id, nil
}

// loadBook returns a readable book. Missing or deleted books are treated as
// absent so the reader never serves a stale archive.
func (d Deps) loadBook(w http.ResponseWriter, r *http.Request) (model.Book, bool) {
	id, err := parseBookID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return model.Book{}, false
	}
	b, err := d.Store.GetBook(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "书目不存在")
		return model.Book{}, false
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return model.Book{}, false
	}
	if b.Missing || b.DeletedAt != nil {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return model.Book{}, false
	}
	return b, true
}

func (d Deps) bookPath(b model.Book) (string, bool) {
	if filepath.Base(b.Filename) != b.Filename {
		return "", false
	}
	return filepath.Join(d.Config.LibraryDir, b.Filename), true
}

func (d Deps) downloadBook(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	path, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": b.Filename})
	if disposition != "" {
		w.Header().Set("Content-Disposition", disposition)
	}
	w.Header().Set("Content-Type", "application/zip")
	http.ServeFile(w, r, path)
}

func (d Deps) listPages(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	path, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	pages, err := d.listPagesFromArchive(path)
	if errors.Is(err, os.ErrNotExist) {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	if errors.Is(err, archive.ErrEncrypted) {
		writeError(w, http.StatusUnprocessableEntity, "encrypted_archive", "不支持加密压缩包")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	out := make([]pageDTO, 0, len(pages))
	for _, p := range pages {
		out = append(out, pageDTO{Index: p.Index, Name: p.Name, Size: p.Size})
	}
	writeJSON(w, http.StatusOK, map[string]any{"pages": out, "count": len(out)})
}

func (d Deps) pageImage(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	index, err := strconv.Atoi(chi.URLParam(r, "index"))
	if err != nil || index < 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "页码无效")
		return
	}
	width, ok := parseWidth(w, r, 0)
	if !ok {
		return
	}
	pages, ok := d.pagesFor(w, b)
	if !ok {
		return
	}
	if index >= len(pages) {
		writeError(w, http.StatusNotFound, "not_found", "页不存在")
		return
	}
	d.servePage(w, r, b, pages[index], width)
}

func (d Deps) coverImage(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	width, ok := parseWidth(w, r, 480)
	if !ok {
		return
	}
	pages, ok := d.pagesFor(w, b)
	if !ok {
		return
	}
	if len(pages) == 0 {
		writeError(w, http.StatusNotFound, "not_found", "漫画没有图片页")
		return
	}
	meta := d.Library.Snapshot().Books[b.Filename]
	page := pages[0]
	found := false
	for _, candidate := range []string{meta.Cover, b.CoverEntry} {
		if candidate == "" {
			continue
		}
		for _, p := range pages {
			if p.Name == candidate || p.RawName == candidate {
				page = p
				found = true
				break
			}
		}
		if found {
			break
		}
	}
	d.servePage(w, r, b, page, width)
}

func (d Deps) pagesFor(w http.ResponseWriter, b model.Book) ([]model.Page, bool) {
	path, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return nil, false
	}
	pages, err := d.listPagesFromArchive(path)
	if errors.Is(err, os.ErrNotExist) {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return nil, false
	}
	if errors.Is(err, archive.ErrEncrypted) {
		writeError(w, http.StatusUnprocessableEntity, "encrypted_archive", "不支持加密压缩包")
		return nil, false
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return nil, false
	}
	return pages, true
}

func parseWidth(w http.ResponseWriter, r *http.Request, fallback int) (int, bool) {
	raw := strings.TrimSpace(r.URL.Query().Get("w"))
	if raw == "" {
		return fallback, true
	}
	width, err := strconv.Atoi(raw)
	if err != nil || width < 1 || width > 4096 {
		writeError(w, http.StatusBadRequest, "bad_request", "w 必须在 1 到 4096 之间")
		return 0, false
	}
	return width, true
}

func (d Deps) servePage(w http.ResponseWriter, r *http.Request, b model.Book, page model.Page, width int) {
	path, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	etag := fmt.Sprintf(`"%x-%d-%d-%d"`, b.Mtime, b.Size, page.Index, width)
	if r.Header.Get("If-None-Match") == etag {
		w.Header().Set("ETag", etag)
		w.WriteHeader(http.StatusNotModified)
		return
	}

	if width > 0 && d.Thumbs != nil {
		key := thumbs.Key(b.ID, b.Mtime, b.Size, page.RawName, width)
		if data, ok := d.Thumbs.Get(key); ok {
			writeImageBytes(w, r, "image/jpeg", data, etag)
			return
		}

		rc, err := d.openArchiveEntry(path, page.RawName)
		if err != nil {
			writePageOpenError(w, err)
			return
		}
		raw, readErr := io.ReadAll(rc)
		_ = rc.Close()
		if readErr == nil && thumbs.ServesOriginal(raw, width) {
			writeImageBytes(w, r, imageContentType(page.Name), raw, etag)
			return
		}
		if readErr == nil {
			data, err := d.Thumbs.GetOrCreate(r.Context(), key, func() ([]byte, error) {
				return thumbs.RenderJPEG(bytes.NewReader(raw), width)
			})
			if err == nil {
				writeImageBytes(w, r, "image/jpeg", data, etag)
				return
			}
			if r.Context().Err() != nil {
				return
			}
		}
		// Decode or read failures fall back to the original image.
	}

	rc, err := d.openArchiveEntry(path, page.RawName)
	if errors.Is(err, archive.ErrPageNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "页不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	defer rc.Close()

	w.Header().Set("Content-Type", imageContentType(page.Name))
	if page.Size <= uint64(^uint64(0)>>1) {
		w.Header().Set("Content-Length", strconv.FormatUint(page.Size, 10))
	}
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", imageCacheControl(r))
	if r.Method == http.MethodHead {
		return
	}
	_, _ = io.Copy(w, rc)
}

func writePageOpenError(w http.ResponseWriter, err error) {
	if errors.Is(err, archive.ErrPageNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "页不存在")
		return
	}
	writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
}

func writeImageBytes(w http.ResponseWriter, r *http.Request, contentType string, data []byte, etag string) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", imageCacheControl(r))
	if r.Method == http.MethodHead {
		return
	}
	_, _ = w.Write(data)
}

func imageCacheControl(r *http.Request) string {
	if r.URL.Query().Get("v") != "" {
		return "private, max-age=31536000, immutable"
	}
	return "private, max-age=86400"
}

func imageContentType(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".bmp":
		return "image/bmp"
	default:
		return "application/octet-stream"
	}
}

func (d Deps) getProgress(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	p, err := d.Store.GetProgress(r.Context(), b.ID)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "没有阅读进度")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, toProgressDTO(p))
}

func (d Deps) putProgress(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	var body struct {
		Page     int    `json:"page"`
		PageName string `json:"pageName"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Page < 0 || (b.PageCount > 0 && body.Page >= b.PageCount) {
		writeError(w, http.StatusBadRequest, "bad_request", "页码超出范围")
		return
	}
	p := model.Progress{
		BookID:    b.ID,
		Page:      body.Page,
		PageName:  body.PageName,
		Finished:  b.PageCount > 0 && body.Page >= b.PageCount-1,
		UpdatedAt: time.Now(),
	}
	if err := d.Store.SetProgress(r.Context(), p); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, toProgressDTO(p))
}

func (d Deps) addHistory(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	var body struct {
		Page *int `json:"page"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	page := 0
	if body.Page != nil {
		page = *body.Page
	}
	if page < 0 || (b.PageCount > 0 && page >= b.PageCount) {
		writeError(w, http.StatusBadRequest, "bad_request", "页码超出范围")
		return
	}
	if err := d.Store.AddHistory(r.Context(), b.ID, page, time.Now()); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type historyDTO struct {
	ID       int64     `json:"id"`
	Book     bookDTO   `json:"book"`
	Page     int       `json:"page"`
	OpenedAt time.Time `json:"openedAt"`
}

func (d Deps) listHistory(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	entries, err := d.Store.ListHistory(r.Context(), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	out := make([]historyDTO, 0, len(entries))
	for _, e := range entries {
		b, err := d.Store.GetBook(r.Context(), e.BookID)
		if err != nil || b.Missing || b.DeletedAt != nil {
			continue
		}
		out = append(out, historyDTO{
			ID: e.ID, Book: toBookDTO(library.Resolve(b, snapshot)), Page: e.Page, OpenedAt: e.OpenedAt,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": out})
}

type continueDTO struct {
	Book     bookDTO     `json:"book"`
	Progress progressDTO `json:"progress"`
}

func (d Deps) listContinue(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := d.Store.ContinueReading(r.Context(), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	out := make([]continueDTO, 0, len(items))
	for _, item := range items {
		out = append(out, continueDTO{
			Book:     toBookDTO(library.Resolve(item.Book, snapshot)),
			Progress: toProgressDTO(item.Progress),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": out})
}

func (d Deps) listBookmarks(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	bookmarks, err := d.Store.ListBookmarks(r.Context(), b.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	out := make([]bookmarkDTO, 0, len(bookmarks))
	for _, bm := range bookmarks {
		out = append(out, toBookmarkDTO(bm))
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmarks": out})
}

func (d Deps) addBookmark(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	var body struct {
		Page     int    `json:"page"`
		PageName string `json:"pageName"`
		Note     string `json:"note"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Page < 0 || (b.PageCount > 0 && body.Page >= b.PageCount) {
		writeError(w, http.StatusBadRequest, "bad_request", "页码超出范围")
		return
	}
	bm, err := d.Store.AddBookmark(r.Context(), model.Bookmark{
		BookID: b.ID, Page: body.Page, PageName: body.PageName, Note: body.Note,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, toBookmarkDTO(bm))
}

func (d Deps) deleteBookmark(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "bookmarkId"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "书签标识无效")
		return
	}
	err = d.Store.DeleteBookmark(r.Context(), b.ID, id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "书签不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (d Deps) setDirection(w http.ResponseWriter, r *http.Request) {
	id, err := parseBookID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	b, err := d.Store.GetBook(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) || (err == nil && b.DeletedAt != nil) {
		writeError(w, http.StatusNotFound, "not_found", "书目不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	var body struct {
		Direction string `json:"direction"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Direction != "ltr" && body.Direction != "rtl" {
		writeError(w, http.StatusBadRequest, "bad_request", "阅读方向必须是 ltr 或 rtl")
		return
	}
	if err := d.Library.UpdateBook(b.Filename, func(m *library.BookMeta) {
		m.ReadingDirection = body.Direction
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, toBookDTO(library.Resolve(b, d.Library.Snapshot())))
}
