package httpapi

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func writeImageZip(t *testing.T, dir, name string, pages int) {
	t.Helper()
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	for i := 1; i <= pages; i++ {
		w, err := zw.Create(fmt.Sprintf("%03d.png", i))
		if err != nil {
			t.Fatal(err)
		}
		img := image.NewRGBA(image.Rect(0, 0, 20, 10))
		for y := 0; y < 10; y++ {
			for x := 0; x < 20; x++ {
				img.Set(x, y, image.White.C)
			}
		}
		if err := png.Encode(w, img); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func doJSON(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestDownloadBook(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "下载测试.zip", 2)
	book := insertBook(t, d.Store, "下载测试.zip", "下载测试", "作者", 2)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/download")
	if rec.Code != http.StatusOK {
		t.Fatalf("download status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/zip" {
		t.Fatalf("download content type = %q", ct)
	}
	disposition := rec.Header().Get("Content-Disposition")
	if !strings.Contains(disposition, "attachment") || !strings.Contains(disposition, "filename") {
		t.Fatalf("download disposition = %q", disposition)
	}
	if !bytes.HasPrefix(rec.Body.Bytes(), []byte("PK")) {
		t.Fatalf("download body is not a zip: %q", rec.Body.Bytes()[:min(8, rec.Body.Len())])
	}
}

func TestDownloadMissingBook(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "gone.zip", "不存在", "作者", 1)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/download")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing download status = %d, want 404", rec.Code)
	}
}

func TestReaderPagesAndImages(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 3)
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 3)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/pages")
	if rec.Code != http.StatusOK {
		t.Fatalf("pages status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var pageBody struct {
		Pages []pageDTO `json:"pages"`
		Count int       `json:"count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &pageBody); err != nil {
		t.Fatal(err)
	}
	if pageBody.Count != 3 || len(pageBody.Pages) != 3 {
		t.Fatalf("pages = %+v", pageBody.Pages)
	}
	if pageBody.Pages[0].Name != "001.png" || pageBody.Pages[2].Name != "003.png" {
		t.Fatalf("page order = %+v", pageBody.Pages)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/pages/1/image?w=10")
	if rec.Code != http.StatusOK {
		t.Fatalf("image status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("content type = %q", ct)
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(rec.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 10 || cfg.Height != 5 {
		t.Fatalf("derived size = %dx%d, want 10x5", cfg.Width, cfg.Height)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/pages/9/image")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("out of range status = %d, want 404", rec.Code)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/cover")
	if rec.Code != http.StatusOK || !strings.HasPrefix(rec.Header().Get("Content-Type"), "image/") {
		t.Fatalf("cover status = %d type=%q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if _, _, err := image.DecodeConfig(bytes.NewReader(rec.Body.Bytes())); err != nil {
		t.Fatalf("cover image: %v", err)
	}
}

func TestProgressContinueAndHistory(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 3)
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 3)
	h := New(d)

	rec := doJSON(t, h, http.MethodPut, "/api/books/"+itoa64(book.ID)+"/progress",
		`{"page":1,"pageName":"002.png"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("put progress = %d; body=%s", rec.Code, rec.Body.String())
	}
	var p progressDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	if p.Page != 1 || p.PageName != "002.png" || p.Finished {
		t.Fatalf("progress = %+v", p)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/continue")
	if rec.Code != http.StatusOK {
		t.Fatalf("continue = %d", rec.Code)
	}
	var cont struct {
		Items []continueDTO `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &cont); err != nil {
		t.Fatal(err)
	}
	if len(cont.Items) != 1 || cont.Items[0].Book.ID != book.ID {
		t.Fatalf("continue items = %+v", cont.Items)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/books/"+itoa64(book.ID)+"/history", `{"page":1}`)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("history post = %d", rec.Code)
	}
	rec = doRequest(t, h, http.MethodGet, "/api/history")
	if rec.Code != http.StatusOK {
		t.Fatalf("history get = %d", rec.Code)
	}
	var hist struct {
		Items []historyDTO `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &hist); err != nil {
		t.Fatal(err)
	}
	if len(hist.Items) != 1 || hist.Items[0].Book.ID != book.ID || hist.Items[0].Page != 1 {
		t.Fatalf("history = %+v", hist.Items)
	}

	rec = doJSON(t, h, http.MethodPut, "/api/books/"+itoa64(book.ID)+"/progress",
		`{"page":2,"pageName":"003.png"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("finished progress = %d", rec.Code)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	if !p.Finished {
		t.Fatalf("progress should be finished: %+v", p)
	}
	rec = doRequest(t, h, http.MethodGet, "/api/continue")
	var empty struct {
		Items []continueDTO `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &empty); err != nil {
		t.Fatal(err)
	}
	if len(empty.Items) != 0 {
		t.Fatalf("continue should be empty: %+v", empty.Items)
	}

	rec = doJSON(t, h, http.MethodPut, "/api/books/"+itoa64(book.ID)+"/progress",
		`{"page":9,"pageName":"x"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad progress status = %d, want 400", rec.Code)
	}
}

func TestBookmarkEndpoints(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 2)
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 2)
	h := New(d)

	rec := doJSON(t, h, http.MethodPost, "/api/books/"+itoa64(book.ID)+"/bookmarks",
		`{"page":1,"pageName":"002.png","note":"记住"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("bookmark post = %d; body=%s", rec.Code, rec.Body.String())
	}
	var bm bookmarkDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &bm); err != nil {
		t.Fatal(err)
	}
	if bm.ID == 0 || bm.Page != 1 || bm.Note != "记住" {
		t.Fatalf("bookmark = %+v", bm)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/bookmarks")
	var list struct {
		Bookmarks []bookmarkDTO `json:"bookmarks"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Bookmarks) != 1 {
		t.Fatalf("bookmarks = %+v", list.Bookmarks)
	}

	rec = doRequest(t, h, http.MethodDelete,
		"/api/books/"+itoa64(book.ID)+"/bookmarks/"+strconv.FormatInt(bm.ID, 10))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete bookmark = %d", rec.Code)
	}
	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/bookmarks")
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Bookmarks) != 0 {
		t.Fatalf("bookmarks after delete = %+v", list.Bookmarks)
	}
}

func TestDirectionPersistsToYAML(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 1)
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 1)
	h := New(d)

	rec := doJSON(t, h, http.MethodPut, "/api/books/"+itoa64(book.ID)+"/direction", `{"direction":"ltr"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("direction = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Direction != "ltr" {
		t.Fatalf("direction = %q", got.Direction)
	}
	if d.Library.Snapshot().Books["A.zip"].ReadingDirection != "ltr" {
		t.Fatal("direction not persisted to library.yaml")
	}

	rec = doJSON(t, h, http.MethodPut, "/api/books/"+itoa64(book.ID)+"/direction", `{"direction":"sideways"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid direction = %d, want 400", rec.Code)
	}
}

func TestPagesRejectMissingBook(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "gone.zip", "标题", "作者", 1)
	if err := d.Store.MarkMissingExcept(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	h := New(d)
	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/pages")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
}
