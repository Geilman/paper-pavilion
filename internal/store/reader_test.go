package store

import (
	"context"
	"errors"
	"testing"
	"time"

	"paper-pavilion/internal/model"
)

func TestProgressRoundTrip(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	b, _, err := st.UpsertBook(ctx, sampleBook("A.zip"))
	if err != nil {
		t.Fatal(err)
	}

	if _, err := st.GetProgress(ctx, b.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("empty progress err = %v, want ErrNotFound", err)
	}

	want := model.Progress{BookID: b.ID, Page: 2, PageName: "003.jpg", Finished: true}
	if err := st.SetProgress(ctx, want); err != nil {
		t.Fatal(err)
	}
	got, err := st.GetProgress(ctx, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Page != 2 || got.PageName != "003.jpg" || !got.Finished {
		t.Fatalf("progress = %+v", got)
	}

	want.Page = 1
	want.Finished = false
	if err := st.SetProgress(ctx, want); err != nil {
		t.Fatal(err)
	}
	got, err = st.GetProgress(ctx, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Page != 1 || got.Finished {
		t.Fatalf("updated progress = %+v", got)
	}
}

func TestAddHistoryCollapsesWithinWindow(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	a, _, _ := st.UpsertBook(ctx, sampleBook("A.zip"))
	other, _, _ := st.UpsertBook(ctx, sampleBook("B.zip"))
	base := time.Unix(1_700_000_000, 0)

	if err := st.AddHistory(ctx, a.ID, 0, base); err != nil {
		t.Fatal(err)
	}
	if err := st.AddHistory(ctx, a.ID, 1, base.Add(5*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if err := st.AddHistory(ctx, other.ID, 0, base.Add(10*time.Minute)); err != nil {
		t.Fatal(err)
	}
	rows, err := st.ListHistory(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 {
		t.Fatalf("history rows = %d, want 2", len(rows))
	}
	if rows[1].BookID != a.ID || rows[1].Page != 1 {
		t.Fatalf("collapsed entry = %+v", rows[1])
	}

	if err := st.AddHistory(ctx, a.ID, 2, base.Add(40*time.Minute)); err != nil {
		t.Fatal(err)
	}
	rows, err = st.ListHistory(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 {
		t.Fatalf("history rows after window = %d, want 3", len(rows))
	}
	if rows[0].BookID != a.ID || rows[0].Page != 2 {
		t.Fatalf("newest entry = %+v", rows[0])
	}
}

func TestBookmarkLifecycle(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	a, _, _ := st.UpsertBook(ctx, sampleBook("A.zip"))
	b, _, _ := st.UpsertBook(ctx, sampleBook("B.zip"))

	first, err := st.AddBookmark(ctx, model.Bookmark{
		BookID: a.ID, Page: 1, PageName: "002.jpg", Note: "第一处",
	})
	if err != nil {
		t.Fatal(err)
	}
	if first.ID == 0 {
		t.Fatal("bookmark id is zero")
	}
	second, err := st.AddBookmark(ctx, model.Bookmark{
		BookID: a.ID, Page: 1, PageName: "002.jpg", Note: "改过",
	})
	if err != nil {
		t.Fatal(err)
	}
	if second.ID != first.ID || second.Note != "改过" {
		t.Fatalf("upsert bookmark = %+v", second)
	}

	list, err := st.ListBookmarks(ctx, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].Note != "改过" {
		t.Fatalf("bookmarks = %+v", list)
	}

	if err := st.DeleteBookmark(ctx, b.ID, first.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("wrong book delete err = %v, want ErrNotFound", err)
	}
	if err := st.DeleteBookmark(ctx, a.ID, first.ID); err != nil {
		t.Fatal(err)
	}
	list, err = st.ListBookmarks(ctx, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 0 {
		t.Fatalf("bookmarks after delete = %+v", list)
	}
}

func TestContinueReadingFiltersFinishedMissingAndDeleted(t *testing.T) {
	st := openTestStore(t)
	ctx := context.Background()
	a, _, _ := st.UpsertBook(ctx, sampleBook("A.zip"))
	b, _, _ := st.UpsertBook(ctx, sampleBook("B.zip"))
	c, _, _ := st.UpsertBook(ctx, sampleBook("C.zip"))

	if err := st.SetProgress(ctx, model.Progress{BookID: a.ID, Page: 1}); err != nil {
		t.Fatal(err)
	}
	if err := st.SetProgress(ctx, model.Progress{BookID: b.ID, Page: 2, Finished: true}); err != nil {
		t.Fatal(err)
	}
	if err := st.SetProgress(ctx, model.Progress{BookID: c.ID, Page: 0}); err != nil {
		t.Fatal(err)
	}
	if err := st.MarkMissingExcept(ctx, []string{"A.zip", "B.zip"}); err != nil {
		t.Fatal(err)
	}

	items, err := st.ContinueReading(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Book.ID != a.ID {
		t.Fatalf("continue = %+v, want only A", items)
	}

	if _, err := st.db.ExecContext(ctx, `UPDATE books SET deleted_at = 123 WHERE id = ?`, a.ID); err != nil {
		t.Fatal(err)
	}
	items, err = st.ContinueReading(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 0 {
		t.Fatalf("continue after delete = %+v", items)
	}
}
