package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"paper-pavilion/internal/booklock"
	"paper-pavilion/internal/model"
)

type pagesResponseJSON struct {
	Book  bookJSON  `json:"book"`
	Pages []pageDTO `json:"pages"`
}

func decodePages(t *testing.T, body []byte) pagesResponseJSON {
	t.Helper()
	var got pagesResponseJSON
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatal(err)
	}
	return got
}

func TestRenameAndDeletePageRemapReadingState(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip": {title: 页操作}
`)
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 4)
	book := insertBook(t, d.Store, "A.zip", "页操作", "作者", 4)
	ctx := context.Background()
	if err := d.Store.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 2, PageName: "003.png"}); err != nil {
		t.Fatal(err)
	}
	bmRenamed, err := d.Store.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 1, PageName: "002.png"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Store.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 3, PageName: "004.png"}); err != nil {
		t.Fatal(err)
	}
	h := New(d)

	rec := doJSON(t, h, http.MethodPatch, "/api/books/"+itoa64(book.ID)+"/pages/1", `{"name":"renamed.png"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("rename status = %d; body=%s", rec.Code, rec.Body.String())
	}
	got := decodePages(t, rec.Body.Bytes())
	// Natural sorting places the renamed page last, because "renamed" sorts
	// after the numbered entries.
	if got.Pages[3].Name != "renamed.png" || got.Book.PageCount != 4 {
		t.Fatalf("renamed pages = %+v", got)
	}
	bms, err := d.Store.ListBookmarks(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	moved := bookmarkByID(t, bms, bmRenamed.ID)
	if moved.Page != 3 || moved.PageName != "renamed.png" {
		t.Fatalf("bookmarks after rename = %+v", bms)
	}

	rec = doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID)+"/pages/0", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("delete status = %d; body=%s", rec.Code, rec.Body.String())
	}
	got = decodePages(t, rec.Body.Bytes())
	if len(got.Pages) != 3 || got.Pages[0].Name != "003.png" {
		t.Fatalf("pages after delete = %+v", got.Pages)
	}
	if got.Book.PageCount != 3 {
		t.Fatalf("page count = %d", got.Book.PageCount)
	}
	p, err := d.Store.GetProgress(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if p.Page != 0 || p.PageName != "003.png" {
		t.Fatalf("progress after delete = %+v", p)
	}
	bms, err = d.Store.ListBookmarks(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(bms) != 2 {
		t.Fatalf("bookmarks after delete = %+v", bms)
	}
	if moved := bookmarkByID(t, bms, bmRenamed.ID); moved.Page != 2 || moved.PageName != "renamed.png" {
		t.Fatalf("renamed bookmark after delete = %+v", moved)
	}
	if other := bookmarkByID(t, bms, bmRenamed.ID+1); other.Page != 1 || other.PageName != "004.png" {
		t.Fatalf("other bookmark after delete = %+v", other)
	}
	rec = doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID)+"/pages/2", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("delete bookmarked page status = %d; body=%s", rec.Code, rec.Body.String())
	}
	got = decodePages(t, rec.Body.Bytes())
	if len(got.Pages) != 2 {
		t.Fatalf("pages after second delete = %+v", got.Pages)
	}
	bms, err = d.Store.ListBookmarks(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(bms) != 1 || bms[0].PageName != "004.png" {
		t.Fatalf("bookmarks after deleting bookmarked page = %+v", bms)
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "A.zip")); err != nil {
		t.Fatal(err)
	}
}

func bookmarkByID(t *testing.T, bookmarks []model.Bookmark, id int64) model.Bookmark {
	t.Helper()
	for _, bm := range bookmarks {
		if bm.ID == id {
			return bm
		}
	}
	t.Fatalf("bookmark %d not found in %+v", id, bookmarks)
	return model.Bookmark{}
}

func TestDeleteLastPageRejected(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 1)
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	h := New(d)
	rec := doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID)+"/pages/0", "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestRenamePageRejectsBadNames(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 3)
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 3)
	h := New(d)
	for _, body := range []string{
		`{"name":"../x.png"}`,
		`{"name":".hidden.png"}`,
		`{"name":"x.txt"}`,
		`{"name":"003.png"}`,
	} {
		want := http.StatusBadRequest
		if strings.Contains(body, "003.png") {
			want = http.StatusConflict
		}
		rec := doJSON(t, h, http.MethodPatch, "/api/books/"+itoa64(book.ID)+"/pages/1", body)
		if rec.Code != want {
			t.Fatalf("body %s status = %d, want %d; body=%s", body, rec.Code, want, rec.Body.String())
		}
	}
}

func TestRenameBookMovesFileMetadataAndProgress(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip": {title: 我的书}
`)
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 2)
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 2)
	ctx := context.Background()
	if err := d.Store.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 1, PageName: "002.png"}); err != nil {
		t.Fatal(err)
	}
	h := New(d)

	rec := doJSON(t, h, http.MethodPost, "/api/books/"+itoa64(book.ID)+"/rename", `{"filename":"B.cbz"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("rename status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Filename != "B.cbz" || got.ID != book.ID {
		t.Fatalf("book = %+v", got)
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "B.cbz")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "A.zip")); !os.IsNotExist(err) {
		t.Fatalf("old file still exists: %v", err)
	}
	snap := d.Library.Snapshot()
	if _, ok := snap.Books["A.zip"]; ok {
		t.Fatal("old YAML key present")
	}
	if snap.Books["B.cbz"].Title != "我的书" {
		t.Fatalf("YAML = %+v", snap.Books["B.cbz"])
	}
	p, err := d.Store.GetProgress(ctx, book.ID)
	if err != nil || p.Page != 1 {
		t.Fatalf("progress = %+v, err = %v", p, err)
	}

	writeImageZip(t, d.Config.LibraryDir, "C.zip", 1)
	other := insertBook(t, d.Store, "C.zip", "C", "作者", 1)
	rec = doJSON(t, h, http.MethodPost, "/api/books/"+itoa64(other.ID)+"/rename", `{"filename":"B.cbz"}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d; body=%s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, h, http.MethodPost, "/api/books/"+itoa64(other.ID)+"/rename", `{"filename":"D.tar"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestTrashRestoreAndPermanentDelete(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip": {title: 回收测试}
`)
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 2)
	book := insertBook(t, d.Store, "A.zip", "回收测试", "作者", 2)
	ctx := context.Background()
	if err := d.Store.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 1, PageName: "002.png"}); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Store.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 0, PageName: "001.png"}); err != nil {
		t.Fatal(err)
	}
	h := New(d)

	if rec := doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID), ""); rec.Code != http.StatusNoContent {
		t.Fatalf("trash status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "A.zip")); !os.IsNotExist(err) {
		t.Fatalf("library file still exists: %v", err)
	}
	matches, err := filepath.Glob(filepath.Join(d.Config.LibraryDir, ".paper-pavilion", "trash", "*-A.zip"))
	if err != nil || len(matches) != 1 {
		t.Fatalf("trash files = %v, err = %v", matches, err)
	}
	if rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/pages"); rec.Code != http.StatusNotFound {
		t.Fatalf("pages of trashed book = %d", rec.Code)
	}
	rec := doRequest(t, h, http.MethodGet, "/api/trash")
	if rec.Code != http.StatusOK {
		t.Fatalf("list trash = %d; body=%s", rec.Code, rec.Body.String())
	}
	var trashBody struct {
		Items []struct {
			Book        bookJSON `json:"book"`
			TrashedName string   `json:"trashedName"`
			DeletedAt   string   `json:"deletedAt"`
		} `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &trashBody); err != nil {
		t.Fatal(err)
	}
	if len(trashBody.Items) != 1 || trashBody.Items[0].Book.ID != book.ID || trashBody.Items[0].TrashedName == "" {
		t.Fatalf("trash = %+v", trashBody.Items)
	}

	if rec := doJSON(t, h, http.MethodPost, "/api/trash/"+itoa64(book.ID)+"/restore", ""); rec.Code != http.StatusOK {
		t.Fatalf("restore status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "A.zip")); err != nil {
		t.Fatalf("restored file: %v", err)
	}
	p, err := d.Store.GetProgress(ctx, book.ID)
	if err != nil || p.Page != 1 {
		t.Fatalf("progress after restore = %+v, err = %v", p, err)
	}
	if bms, err := d.Store.ListBookmarks(ctx, book.ID); err != nil || len(bms) != 1 {
		t.Fatalf("bookmarks after restore = %+v, err = %v", bms, err)
	}

	if rec := doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID), ""); rec.Code != http.StatusNoContent {
		t.Fatalf("second trash status = %d", rec.Code)
	}
	if rec := doJSON(t, h, http.MethodDelete, "/api/trash/"+itoa64(book.ID), ""); rec.Code != http.StatusNoContent {
		t.Fatalf("permanent delete status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if _, err := d.Store.GetBook(ctx, book.ID); err == nil {
		t.Fatal("book still in DB")
	}
	if _, err := os.Stat(filepath.Join(d.Config.LibraryDir, "A.zip")); !os.IsNotExist(err) {
		t.Fatalf("library file exists after permanent delete: %v", err)
	}
	matches, _ = filepath.Glob(filepath.Join(d.Config.LibraryDir, ".paper-pavilion", "trash", "*-A.zip"))
	if len(matches) != 0 {
		t.Fatalf("trash files remain: %v", matches)
	}
	snap := d.Library.Snapshot()
	if _, ok := snap.Books["A.zip"]; ok {
		t.Fatal("YAML entry remains after permanent delete")
	}
}

func TestWriteLockReturnsConflict(t *testing.T) {
	d := newTestDeps(t, "")
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 2)
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 2)
	d.Locks = booklock.New()
	h := New(d)

	unlock, ok := d.Locks.TryLock(book.ID)
	if !ok {
		t.Fatal("could not hold lock")
	}
	defer unlock()
	rec := doJSON(t, h, http.MethodDelete, "/api/books/"+itoa64(book.ID)+"/pages/0", "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "book_busy") {
		t.Fatalf("body = %s", rec.Body.String())
	}
}
