package store

import (
	"context"
	"errors"
	"testing"
	"time"

	"paper-pavilion/internal/model"
)

func TestTrashAndRestoreKeepsReadingState(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	book, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 2, PageName: "003.png"}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 0, PageName: "001.png", Note: "起点"}); err != nil {
		t.Fatal(err)
	}

	at := time.Now().UTC().Truncate(time.Second)
	if err := st.TrashBook(ctx, book.ID, "2026-01-01T00-00-00Z-A.zip", at); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetBook(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.DeletedAt == nil {
		t.Fatal("deleted_at not set")
	}
	items, err := st.ListTrash(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Book.ID != book.ID || items[0].TrashedName == "" {
		t.Fatalf("trash = %+v", items)
	}
	books, err := st.ListBooks(ctx, BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(books) != 0 {
		t.Fatalf("trashed book listed: %+v", books)
	}

	if err := st.RestoreBook(ctx, book.ID); err != nil {
		t.Fatal(err)
	}
	got, err = st.GetBook(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.DeletedAt != nil || got.Missing {
		t.Fatalf("restored book = %+v", got)
	}
	p, err := st.GetProgress(ctx, book.ID)
	if err != nil || p.Page != 2 {
		t.Fatalf("progress = %+v, err = %v", p, err)
	}
	bms, err := st.ListBookmarks(ctx, book.ID)
	if err != nil || len(bms) != 1 {
		t.Fatalf("bookmarks = %+v, err = %v", bms, err)
	}
	items, err = st.ListTrash(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 0 {
		t.Fatalf("trash after restore = %+v", items)
	}
}

func TestPermanentDeleteCascadesReadingState(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	book, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 0}); err != nil {
		t.Fatal(err)
	}
	if err := st.TrashBook(ctx, book.ID, "trashed-A.zip", time.Now()); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteBookPermanently(ctx, book.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetBook(ctx, book.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("GetBook err = %v", err)
	}
	if _, err := st.GetProgress(ctx, book.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("progress still present: %v", err)
	}
	if bms, err := st.ListBookmarks(ctx, book.ID); err != nil || len(bms) != 0 {
		t.Fatalf("bookmarks = %+v, err = %v", bms, err)
	}
	if items, err := st.ListTrash(ctx); err != nil || len(items) != 0 {
		t.Fatalf("trash = %+v, err = %v", items, err)
	}
}

func TestRenameBookRejectsConflict(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	a, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.UpsertBook(ctx, sampleBook("B.zip")); err != nil {
		t.Fatal(err)
	}
	if err := st.RenameBook(ctx, a.ID, "B.zip"); !errors.Is(err, ErrConflict) {
		t.Fatalf("conflict err = %v", err)
	}
	if err := st.RenameBook(ctx, a.ID, "C.zip"); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetBook(ctx, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Filename != "C.zip" {
		t.Fatalf("filename = %q", got.Filename)
	}
}

func TestUpdateFileInfoAndBookmarkPage(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	book, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.UpdateFileInfo(ctx, book.ID, 999, 1_800_000_000, 5, "005.png"); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetBook(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Size != 999 || got.Mtime != 1_800_000_000 || got.PageCount != 5 || got.CoverEntry != "005.png" {
		t.Fatalf("file info = %+v", got)
	}

	bm, err := st.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 0, PageName: "001.png"})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.UpdateBookmarkPage(ctx, book.ID, bm.ID, 4, "005.png"); err != nil {
		t.Fatal(err)
	}
	bms, err := st.ListBookmarks(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(bms) != 1 || bms[0].Page != 4 || bms[0].PageName != "005.png" {
		t.Fatalf("bookmarks = %+v", bms)
	}
}

func TestUpsertRejectsTrashedFilename(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	book, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.TrashBook(ctx, book.ID, "2026-01-01T00-00-00Z-A.zip", time.Now()); err != nil {
		t.Fatal(err)
	}
	replacement := sampleBook("A.zip")
	replacement.Size = book.Size + 1
	if _, _, err := st.UpsertBook(ctx, replacement); !errors.Is(err, ErrConflict) {
		t.Fatalf("upsert over trashed filename err = %v", err)
	}
	got, err := st.GetBook(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Size == replacement.Size {
		t.Fatalf("trashed book was mutated: %+v", got)
	}
}
