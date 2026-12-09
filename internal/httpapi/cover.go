package httpapi

import (
	"bytes"
	"fmt"
	"image/jpeg"
	"io"
	"net/http"
	"strings"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
)

const (
	maxCoverUploadBytes = 8 << 20
	maxCoverDimension   = 4096
	minCoverDimension   = 50
)

// uploadCover accepts a cropped JPEG, stores it as the first ZIP entry, and
// makes it the book cover. Existing covers are never overwritten: an occupied
// 00.jpg becomes 000.jpg, then 0000.jpg, and so on.
func (d Deps) uploadCover(w http.ResponseWriter, r *http.Request) {
	b, ok := d.loadBook(w, r)
	if !ok {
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
	archivePath, ok := d.bookPath(b)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "漫画文件不存在")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxCoverUploadBytes)
	if err := r.ParseMultipartForm(maxCoverUploadBytes); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "封面图片读取失败")
		return
	}
	file, _, err := r.FormFile("image")
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "缺少封面图片")
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, maxCoverUploadBytes+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "封面图片读取失败")
		return
	}
	if len(raw) > maxCoverUploadBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", "封面图片不能超过 8 MB")
		return
	}

	img, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "封面图片必须是 JPEG")
		return
	}
	bounds := img.Bounds()
	if bounds.Dx() < minCoverDimension || bounds.Dy() < minCoverDimension {
		writeError(w, http.StatusBadRequest, "bad_request", "封面图片尺寸太小")
		return
	}
	if bounds.Dx() > maxCoverDimension || bounds.Dy() > maxCoverDimension {
		writeError(w, http.StatusBadRequest, "bad_request", "封面图片尺寸太大")
		return
	}
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, img, &jpeg.Options{Quality: 90}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}

	snapshot := d.Library.Snapshot()
	oldCover := snapshot.Books[b.Filename].Cover
	target := nextCoverEntry(pages, oldCover)
	if err := d.Library.UpdateBook(b.Filename, func(meta *library.BookMeta) {
		meta.Cover = target
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if err := archive.Rewrite(archivePath, archive.RewriteOptions{
		Adds: map[string][]byte{target: encoded.Bytes()},
	}); err != nil {
		// The archive is still unchanged, so restore the previous YAML cover.
		_ = d.Library.UpdateBook(b.Filename, func(meta *library.BookMeta) {
			meta.Cover = oldCover
		})
		d.writeRewriteError(w, err)
		return
	}
	d.invalidateArchive(archivePath)
	newPages, err := d.listPagesFromArchive(archivePath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if err := d.updateAfterPageChangeWithCover(r.Context(), b, pages, newPages, nil, nil, target); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	d.respondPages(w, r, b, newPages)
}

func nextCoverEntry(pages []model.Page, reserved ...string) string {
	used := make(map[string]bool, len(pages)*2+len(reserved))
	for _, p := range pages {
		used[strings.ToLower(p.Name)] = true
		used[strings.ToLower(p.RawName)] = true
	}
	for _, name := range reserved {
		if name != "" {
			used[strings.ToLower(name)] = true
		}
	}
	name := "00.jpg"
	for i := 0; i < 64; i++ {
		if !used[strings.ToLower(name)] {
			return name
		}
		name = "0" + name
	}
	return fmt.Sprintf("%s-%d.jpg", strings.TrimSuffix(name, ".jpg"), len(pages))
}
