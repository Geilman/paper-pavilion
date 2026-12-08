package store

import (
	"context"
	"errors"
	"testing"

	"paper-pavilion/internal/model"
)

func openTestStore(t *testing.T) *Store {
	t.Helper()
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func sampleBook(filename string) model.Book {
	return model.Book{
		Filename:     filename,
		Size:         100,
		Mtime:        1_700_000_000,
		PageCount:    3,
		ParsedTitle:  "标题",
		ParsedAuthor: "作者",
		ParseVersion: 1,
	}
}

func TestUpsertBookIsIdempotentByFilename(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()

	first, created, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}
	if !created {
		t.Fatal("first upsert should be created")
	}
	if first.ID == 0 {
		t.Fatal("id should be assigned")
	}

	second := sampleBook("A.zip")
	second.Size = 200
	second.Mtime = 1_700_000_100
	second.PageCount = 5

	got, created, err := st.UpsertBook(ctx, second)
	if err != nil {
		t.Fatal(err)
	}
	if created {
		t.Fatal("second upsert should not be created")
	}
	if got.ID != first.ID {
		t.Fatalf("id changed: %d -> %d", first.ID, got.ID)
	}
	if got.Size != 200 || got.Mtime != 1_700_000_100 || got.PageCount != 5 {
		t.Fatalf("stats not updated: %+v", got)
	}
}

func TestListBooksFiltersDeletedAndMissing(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()

	for _, name := range []string{"A.zip", "B.zip", "C.zip"} {
		if _, _, err := st.UpsertBook(ctx, sampleBook(name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := st.MarkMissingExcept(ctx, []string{"A.zip", "C.zip"}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.ExecContext(ctx, `UPDATE books SET deleted_at = 123 WHERE filename = 'C.zip'`); err != nil {
		t.Fatal(err)
	}

	got, err := st.ListBooks(ctx, BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Filename != "A.zip" {
		t.Fatalf("default filter = %+v, want only A.zip", got)
	}

	got, err = st.ListBooks(ctx, BookFilter{IncludeMissing: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("include missing = %d books, want 2", len(got))
	}

	got, err = st.ListBooks(ctx, BookFilter{IncludeDeleted: true, IncludeMissing: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 {
		t.Fatalf("include all = %d books, want 3", len(got))
	}
}

func TestMarkMissingExceptClearsReturnedBooks(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()

	for _, name := range []string{"A.zip", "B.zip"} {
		if _, _, err := st.UpsertBook(ctx, sampleBook(name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := st.MarkMissingExcept(ctx, []string{"A.zip"}); err != nil {
		t.Fatal(err)
	}
	b, err := st.GetBookByFilename(ctx, "B.zip")
	if err != nil {
		t.Fatal(err)
	}
	if !b.Missing {
		t.Fatal("B.zip should be missing")
	}
	if err := st.MarkMissingExcept(ctx, []string{"A.zip", "B.zip"}); err != nil {
		t.Fatal(err)
	}
	b, err = st.GetBookByFilename(ctx, "B.zip")
	if err != nil {
		t.Fatal(err)
	}
	if b.Missing {
		t.Fatal("B.zip should no longer be missing")
	}
}

func TestGetBookNotFound(t *testing.T) {
	st := openTestStore(t)
	if _, err := st.GetBook(context.Background(), 42); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
}

func TestFilenamesAreCaseSensitive(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()

	for _, name := range []string{"A.zip", "a.zip"} {
		if _, _, err := st.UpsertBook(ctx, sampleBook(name)); err != nil {
			t.Fatal(err)
		}
	}
	books, err := st.ListBooks(ctx, BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(books) != 2 {
		t.Fatalf("got %d books, want 2", len(books))
	}
}
