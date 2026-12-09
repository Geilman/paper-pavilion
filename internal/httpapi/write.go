package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
	"paper-pavilion/internal/store"
)

const trashDirName = ".paper-pavilion"

type pageRenameRequest struct {
	Name string `json:"name"`
}

type bookRenameRequest struct {
	Filename string `json:"filename"`
}

type trashDTO struct {
	Book        bookDTO   `json:"book"`
	TrashedName string    `json:"trashedName"`
	DeletedAt   time.Time `json:"deletedAt"`
}

type pagesResponse struct {
	Book  bookDTO   `json:"book"`
	Pages []pageDTO `json:"pages"`
}

func (d Deps) tryWriteLock(w http.ResponseWriter, id int64) (func(), bool) {
	if d.Locks == nil {
		return func() {}, true
	}
	unlock, ok := d.Locks.TryLock(id)
	if !ok {
		writeError(w, http.StatusConflict, "book_busy", "这本书正在写入，请稍后再试")
		return nil, false
	}
	return unlock, true
}

func (d Deps) pagesDTO(pages []model.Page) []pageDTO {
	out := make([]pageDTO, 0, len(pages))
	for _, p := range pages {
		out = append(out, pageDTO{Index: p.Index, Name: p.Name, Size: p.Size})
	}
	return out
}

func (d Deps) renamePage(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	index, err := strconv.Atoi(chi.URLParam(r, "index"))
	if err != nil || index < 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "页码无效")
		return
	}
	var body pageRenameRequest
	if !decodeJSON(w, r, &body) {
		return
	}

	unlock, ok := d.tryWriteLock(w, b.ID)
	if !ok {
		return
	}
	defer unlock()

	pages, ok := d.pagesFor(w, b)
	if !ok {
		return
	}
	if index >= len(pages) {
		writeError(w, http.StatusNotFound, "not_found", "页不存在")
		return
	}
	current := pages[index]
	target, err := pageRenameTarget(current, body.Name)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if target == current.Name || target == current.RawName {
		d.respondPages(w, r, b, pages)
		return
	}
	for i, p := range pages {
		if i == index {
			continue
		}
		if strings.EqualFold(target, p.Name) || strings.EqualFold(target, p.RawName) {
			writeError(w, http.StatusConflict, "conflict", "已存在同名页")
			return
		}
	}

	archivePath, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	if err := archive.Rewrite(archivePath, archive.RewriteOptions{
		Renames: map[string]string{current.RawName: target},
	}); err != nil {
		d.writeRewriteError(w, err)
		return
	}
	d.invalidateArchive(archivePath)
	newPages, err := d.listPagesFromArchive(archivePath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	renamed := map[string]string{current.Name: target}
	if err := d.updateAfterPageChange(r.Context(), b, pages, newPages, renamed, nil); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.respondPages(w, r, b, newPages)
}

func (d Deps) deletePage(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	index, err := strconv.Atoi(chi.URLParam(r, "index"))
	if err != nil || index < 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "页码无效")
		return
	}

	unlock, ok := d.tryWriteLock(w, b.ID)
	if !ok {
		return
	}
	defer unlock()

	pages, ok := d.pagesFor(w, b)
	if !ok {
		return
	}
	if index >= len(pages) {
		writeError(w, http.StatusNotFound, "not_found", "页不存在")
		return
	}
	if len(pages) <= 1 {
		writeError(w, http.StatusConflict, "last_page", "不能删除最后一页")
		return
	}
	removed := pages[index]
	archivePath, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	if err := archive.Rewrite(archivePath, archive.RewriteOptions{
		Deletes: map[string]bool{removed.RawName: true},
	}); err != nil {
		d.writeRewriteError(w, err)
		return
	}
	d.invalidateArchive(archivePath)
	newPages, err := d.listPagesFromArchive(archivePath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if err := d.updateAfterPageChange(r.Context(), b, pages, newPages, nil, map[string]bool{removed.Name: true}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.respondPages(w, r, b, newPages)
}

func pageRenameTarget(current model.Page, raw string) (string, error) {
	name := strings.TrimSpace(raw)
	if name == "" {
		return "", fmt.Errorf("页名不能为空")
	}
	if name == "." || name == ".." || strings.HasPrefix(name, ".") {
		return "", fmt.Errorf("页名无效")
	}
	if strings.ContainsAny(name, "/\\") || path.Base(name) != name {
		return "", fmt.Errorf("页名只能包含文件名")
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return "", fmt.Errorf("页名包含控制字符")
		}
	}
	if path.Ext(name) == "" {
		name += path.Ext(current.Name)
	}
	if !archive.IsImageEntry(name) {
		return "", fmt.Errorf("不支持的图片格式")
	}
	dir := path.Dir(current.Name)
	if dir == "." || dir == "" {
		return name, nil
	}
	return dir + "/" + name, nil
}

func (d Deps) updateAfterPageChange(ctx context.Context, b model.Book, oldPages, newPages []model.Page, renamed map[string]string, deleted map[string]bool) error {
	return d.updateAfterPageChangeWithCover(ctx, b, oldPages, newPages, renamed, deleted, "")
}

func (d Deps) updateAfterPageChangeWithCover(ctx context.Context, b model.Book, oldPages, newPages []model.Page, renamed map[string]string, deleted map[string]bool, coverOverride string) error {
	archivePath, ok := d.bookPath(b)
	if !ok {
		return fmt.Errorf("漫画文件不存在")
	}
	info, err := os.Stat(archivePath)
	if err != nil {
		return err
	}

	coverEntry := coverOverride
	if len(newPages) > 0 && coverEntry == "" {
		for i, p := range oldPages {
			if p.RawName != b.CoverEntry && p.Name != b.CoverEntry {
				continue
			}
			if !deleted[p.Name] {
				name := p.Name
				if renamedName, ok := renamed[name]; ok {
					name = renamedName
				}
				for _, np := range newPages {
					if np.Name == name {
						coverEntry = np.RawName
						break
					}
				}
			}
			if coverEntry == "" && i < len(newPages) {
				coverEntry = newPages[i].RawName
			}
			break
		}
		if coverEntry == "" {
			coverEntry = newPages[0].RawName
		}
	}
	if err := d.Store.UpdateFileInfo(ctx, b.ID, info.Size(), info.ModTime().Unix(), len(newPages), coverEntry); err != nil {
		return err
	}
	return d.remapReadingState(ctx, b.ID, oldPages, newPages, renamed, deleted)
}

func (d Deps) remapReadingState(ctx context.Context, bookID int64, oldPages, newPages []model.Page, renamed map[string]string, deleted map[string]bool) error {
	if len(newPages) == 0 {
		return nil
	}
	mapPage := func(oldIndex int, pageName string) (model.Page, bool) {
		oldIdx := -1
		if pageName != "" {
			for i, p := range oldPages {
				if p.Name == pageName || p.RawName == pageName {
					oldIdx = i
					break
				}
			}
		}
		if oldIdx < 0 && oldIndex >= 0 && oldIndex < len(oldPages) {
			oldIdx = oldIndex
		}
		if oldIdx < 0 {
			target := pageIndexForClamp(oldIndex, len(newPages))
			return newPages[target], true
		}
		oldPage := oldPages[oldIdx]
		if deleted[oldPage.Name] {
			return newPages[pageIndexForClamp(oldIdx, len(newPages))], true
		}
		name := oldPage.Name
		if renamedName, ok := renamed[name]; ok {
			name = renamedName
		}
		for _, p := range newPages {
			if p.Name == name || p.RawName == name {
				return p, true
			}
		}
		return newPages[pageIndexForClamp(oldIdx, len(newPages))], true
	}

	progress, err := d.Store.GetProgress(ctx, bookID)
	if err == nil {
		page, ok := mapPage(progress.Page, progress.PageName)
		if ok {
			progress.Page = page.Index
			progress.PageName = page.Name
			if err := d.Store.SetProgress(ctx, progress); err != nil {
				return err
			}
		}
	} else if !errors.Is(err, store.ErrNotFound) {
		return err
	}

	bookmarks, err := d.Store.ListBookmarks(ctx, bookID)
	if err != nil {
		return err
	}
	moves := make([]store.BookmarkMove, 0, len(bookmarks))
	deletes := make([]int64, 0)
	for _, bm := range bookmarks {
		if bm.PageName != "" && deleted[bm.PageName] {
			deletes = append(deletes, bm.ID)
			continue
		}
		page, ok := mapPage(bm.Page, bm.PageName)
		if !ok {
			continue
		}
		moves = append(moves, store.BookmarkMove{ID: bm.ID, Page: page.Index, PageName: page.Name})
	}
	if len(moves) == 0 && len(deletes) == 0 {
		return nil
	}
	return d.Store.RemapBookmarks(ctx, bookID, moves, deletes)
}

func pageIndexForClamp(index, length int) int {
	if length <= 0 {
		return 0
	}
	if index < 0 {
		return 0
	}
	if index >= length {
		return length - 1
	}
	return index
}

func (d Deps) respondPages(w http.ResponseWriter, r *http.Request, b model.Book, pages []model.Page) {
	book, err := d.Store.GetBook(r.Context(), b.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, pagesResponse{
		Book:  toBookDTO(library.Resolve(book, d.Library.Snapshot())),
		Pages: d.pagesDTO(pages),
	})
}

func (d Deps) writeRewriteError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, archive.ErrEncrypted):
		writeError(w, http.StatusUnprocessableEntity, "encrypted_archive", "不支持加密压缩包")
	case errors.Is(err, os.ErrPermission):
		d.writeLibraryError(w, err)
	case strings.Contains(err.Error(), "collides"):
		writeError(w, http.StatusConflict, "conflict", "页名冲突")
	default:
		writeError(w, http.StatusInternalServerError, "rewrite_failed", err.Error())
	}
}

func (d Deps) writeLibraryError(w http.ResponseWriter, err error) {
	if errors.Is(err, os.ErrPermission) {
		writeError(w, http.StatusForbidden, "library_read_only", "漫画目录不可写，请检查 /library 是否为读写挂载，以及 PUID/PGID 是否有目录写权限")
		return
	}
	writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
}

func (d Deps) renameBook(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	var body bookRenameRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	filename := strings.TrimSpace(body.Filename)
	if err := validateBookFilename(filename); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}

	unlock, ok := d.tryWriteLock(w, b.ID)
	if !ok {
		return
	}
	defer unlock()

	if filename == b.Filename {
		d.respondBook(w, r, b.ID)
		return
	}
	if existing, err := d.Store.GetBookByFilename(r.Context(), filename); err == nil && existing.ID != b.ID {
		writeError(w, http.StatusConflict, "conflict", "已存在同名漫画")
		return
	} else if err != nil && !errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if snap := d.Library.Snapshot(); snap.Books != nil {
		if _, exists := snap.Books[filename]; exists {
			writeError(w, http.StatusConflict, "conflict", "目标书名已有元数据")
			return
		}
	}

	oldPath, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	newPath := filepath.Join(d.Config.LibraryDir, filename)
	if _, err := os.Stat(newPath); err == nil {
		writeError(w, http.StatusConflict, "conflict", "目标文件已存在")
		return
	} else if !errors.Is(err, os.ErrNotExist) {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.invalidateArchive(oldPath)
	if err := os.Rename(oldPath, newPath); err != nil {
		d.writeLibraryError(w, err)
		return
	}
	if err := d.Store.RenameBook(r.Context(), b.ID, filename); err != nil {
		_ = os.Rename(newPath, oldPath)
		d.invalidateArchive(oldPath)
		d.invalidateArchive(newPath)
		if errors.Is(err, store.ErrConflict) {
			writeError(w, http.StatusConflict, "conflict", "已存在同名漫画")
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if err := d.Library.RenameBook(b.Filename, filename); err != nil {
		_ = d.Store.RenameBook(r.Context(), b.ID, b.Filename)
		_ = os.Rename(newPath, oldPath)
		d.invalidateArchive(oldPath)
		d.invalidateArchive(newPath)
		if errors.Is(err, library.ErrMetadataExists) {
			writeError(w, http.StatusConflict, "conflict", "目标书名已有元数据")
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.respondBook(w, r, b.ID)
}

func validateBookFilename(name string) error {
	if name == "" {
		return fmt.Errorf("文件名不能为空")
	}
	if strings.HasPrefix(name, ".") || name == "." || name == ".." {
		return fmt.Errorf("文件名无效")
	}
	if strings.ContainsAny(name, "/\\") || filepath.Base(name) != name {
		return fmt.Errorf("文件名只能包含文件名")
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return fmt.Errorf("文件名包含控制字符")
		}
	}
	ext := strings.ToLower(filepath.Ext(name))
	if ext != ".zip" && ext != ".cbz" {
		return fmt.Errorf("只支持 .zip 或 .cbz")
	}
	return nil
}

func (d Deps) respondBook(w http.ResponseWriter, r *http.Request, id int64) {
	book, err := d.Store.GetBook(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "书目不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, toBookDTO(library.Resolve(book, d.Library.Snapshot())))
}

func (d Deps) trashPath(name string) string {
	return filepath.Join(d.Config.LibraryDir, trashDirName, "trash", name)
}

func (d Deps) trashBook(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	unlock, ok := d.tryWriteLock(w, b.ID)
	if !ok {
		return
	}
	defer unlock()

	oldPath, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}
	dir := filepath.Join(d.Config.LibraryDir, trashDirName, "trash")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		d.writeLibraryError(w, err)
		return
	}
	now := time.Now().UTC()
	trashed := uniqueTrashedName(dir, now, b.Filename)
	d.invalidateArchive(oldPath)
	if err := os.Rename(oldPath, filepath.Join(dir, trashed)); err != nil {
		d.writeLibraryError(w, err)
		return
	}
	if err := d.Store.TrashBook(r.Context(), b.ID, trashed, now); err != nil {
		_ = os.Rename(filepath.Join(dir, trashed), oldPath)
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func uniqueTrashedName(dir string, at time.Time, filename string) string {
	base := at.Format("20060102T150405Z") + "-" + filename
	name := base
	for i := 2; ; i++ {
		if _, err := os.Stat(filepath.Join(dir, name)); errors.Is(err, os.ErrNotExist) {
			return name
		}
		name = fmt.Sprintf("%s-%d%s", strings.TrimSuffix(base, filepath.Ext(base)), i, filepath.Ext(base))
	}
}

func (d Deps) listTrash(w http.ResponseWriter, r *http.Request) {
	items, err := d.Store.ListTrash(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	out := make([]trashDTO, 0, len(items))
	for _, item := range items {
		out = append(out, trashDTO{
			Book:        toBookDTO(library.Resolve(item.Book, snapshot)),
			TrashedName: item.TrashedName,
			DeletedAt:   item.DeletedAt,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": out})
}

func (d Deps) restoreTrash(w http.ResponseWriter, r *http.Request) {
	id, err := parseBookIDFromTrash(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	item, err := d.Store.GetTrash(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "回收站里没有这本书")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	unlock, ok := d.tryWriteLock(w, id)
	if !ok {
		return
	}
	defer unlock()

	if err := validateBookFilename(item.Book.Filename); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	target := filepath.Join(d.Config.LibraryDir, item.Book.Filename)
	if _, err := os.Stat(target); err == nil {
		writeError(w, http.StatusConflict, "conflict", "书库中已有同名文件")
		return
	} else if !errors.Is(err, os.ErrNotExist) {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	source := d.trashPath(item.TrashedName)
	if filepath.Base(item.TrashedName) != item.TrashedName {
		writeError(w, http.StatusInternalServerError, "internal_error", "回收站文件名无效")
		return
	}
	d.invalidateArchive(target)
	if err := os.Rename(source, target); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeError(w, http.StatusNotFound, "not_found", "回收站文件不存在")
			return
		}
		d.writeLibraryError(w, err)
		return
	}
	if err := d.Store.RestoreBook(r.Context(), id); err != nil {
		_ = os.Rename(target, source)
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.respondBook(w, r, id)
}

func parseBookIDFromTrash(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, fmt.Errorf("书目标识无效")
	}
	return id, nil
}

func (d Deps) deleteTrash(w http.ResponseWriter, r *http.Request) {
	id, err := parseBookIDFromTrash(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	item, err := d.Store.GetTrash(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "回收站里没有这本书")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	unlock, ok := d.tryWriteLock(w, id)
	if !ok {
		return
	}
	defer unlock()

	// Delete the database row first. If cleanup of the file or YAML fails
	// afterwards, the book is already gone from the UI and the leftovers can
	// be removed by hand instead of leaving a trash entry that cannot restore.
	if err := d.Store.DeleteBookPermanently(r.Context(), id); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if _, _, err := d.Library.RemoveBook(item.Book.Filename); err != nil {
		log.Printf("永久删除后移除元数据失败 %s: %v", item.Book.Filename, err)
	}
	if filepath.Base(item.TrashedName) == item.TrashedName {
		if err := os.Remove(d.trashPath(item.TrashedName)); err != nil && !errors.Is(err, os.ErrNotExist) {
			log.Printf("永久删除后移除文件失败 %s: %v", item.TrashedName, err)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}
