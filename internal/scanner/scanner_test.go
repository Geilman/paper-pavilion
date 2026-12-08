package scanner

import (
	"archive/zip"
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
	"paper-pavilion/internal/store"
)

func writeZipFile(t *testing.T, dir, name string, pages int) {
	t.Helper()
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	if pages == 0 {
		w, err := zw.Create("readme.txt")
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte("no images"))
	}
	for i := 1; i <= pages; i++ {
		w, err := zw.Create(filepath.Base(name) + "-page-" + itoa(i) + ".jpg")
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte("image"))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func writeEncryptedZip(t *testing.T, dir, name string) {
	t.Helper()
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, err := zw.CreateHeader(&zip.FileHeader{Name: "1.jpg", Method: zip.Store, Flags: 0x1})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w.Write([]byte("x"))
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}

func TestScanLibrary(t *testing.T) {
	libDir := t.TempDir()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	ctx := context.Background()

	writeZipFile(t, libDir, "[作者A] 第一本.zip", 3)
	writeZipFile(t, libDir, "[作者B] 第二本.CBZ", 1)
	writeZipFile(t, libDir, "[作者C] 空本.zip", 0)
	writeEncryptedZip(t, libDir, "加密包.zip")
	if err := os.WriteFile(filepath.Join(libDir, "坏包.zip"), []byte("not a zip"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(libDir, "notes.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(libDir, ".hidden.zip"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	trash := filepath.Join(libDir, ".paper-pavilion", "trash")
	if err := os.MkdirAll(trash, 0o755); err != nil {
		t.Fatal(err)
	}
	writeZipFile(t, trash, "x.zip", 1)

	sc := New(st, libDir)
	res, err := sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 3 || res.Errors != 2 {
		t.Fatalf("result = %+v, want added=3 errors=2", res)
	}

	books, err := st.ListBooks(ctx, store.BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(books) != 3 {
		t.Fatalf("got %d books, want 3", len(books))
	}
	byName := booksByName(books)
	first := byName["[作者A] 第一本.zip"]
	if first.ParsedAuthor != "作者A" || first.PageCount != 3 {
		t.Fatalf("first book = %+v", first)
	}
	if byName["[作者C] 空本.zip"].PageCount != 0 {
		t.Fatalf("empty book page count = %d", byName["[作者C] 空本.zip"].PageCount)
	}
	ids := map[string]int64{}
	for _, b := range books {
		ids[b.Filename] = b.ID
	}

	res, err = sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 0 || res.Errors != 2 {
		t.Fatalf("second scan = %+v, want added=0 errors=2", res)
	}
	again, err := st.ListBooks(ctx, store.BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range again {
		if ids[b.Filename] != b.ID {
			t.Fatalf("id of %s changed: %d -> %d", b.Filename, ids[b.Filename], b.ID)
		}
	}

	secondPath := filepath.Join(libDir, "[作者B] 第二本.CBZ")
	if err := os.Remove(secondPath); err != nil {
		t.Fatal(err)
	}
	res, err = sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Missing != 1 {
		t.Fatalf("missing = %d, want 1", res.Missing)
	}
	missingBook, err := st.GetBookByFilename(ctx, "[作者B] 第二本.CBZ")
	if err != nil {
		t.Fatal(err)
	}
	if !missingBook.Missing {
		t.Fatal("book should be marked missing")
	}
	visible, err := st.ListBooks(ctx, store.BookFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(visible) != 2 {
		t.Fatalf("visible books = %d, want 2", len(visible))
	}

	writeZipFile(t, libDir, "[作者B] 第二本.CBZ", 2)
	res, err = sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Missing != 0 {
		t.Fatalf("missing after restore = %d, want 0", res.Missing)
	}
	restored, err := st.GetBookByFilename(ctx, "[作者B] 第二本.CBZ")
	if err != nil {
		t.Fatal(err)
	}
	if restored.Missing || restored.PageCount != 2 {
		t.Fatalf("restored = %+v", restored)
	}

	status := sc.Status()
	if status.State != "done" {
		t.Fatalf("state = %q", status.State)
	}
	if status.Total != 5 || status.Done != 5 {
		t.Fatalf("status = %+v, want total=5 done=5", status)
	}
}

func TestStartRejectsConcurrentScan(t *testing.T) {
	libDir := t.TempDir()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	for i := 0; i < 30; i++ {
		writeZipFile(t, libDir, "book-"+itoa(i)+".zip", 1)
	}
	sc := New(st, libDir)
	if !sc.Start(context.Background()) {
		t.Fatal("first Start should succeed")
	}
	if sc.Start(context.Background()) {
		t.Fatal("second Start should be rejected")
	}
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if sc.Status().State != "running" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("scan did not finish")
}

func booksByName(books []model.Book) map[string]model.Book {
	out := make(map[string]model.Book, len(books))
	for _, b := range books {
		out[b.Filename] = b
	}
	return out
}

func TestScanKeepsBookWhenArchiveBecomesUnreadable(t *testing.T) {
	libDir := t.TempDir()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	ctx := context.Background()

	const name = "损坏测试.zip"
	writeZipFile(t, libDir, name, 1)
	sc := New(st, libDir)
	if _, err := sc.Scan(ctx); err != nil {
		t.Fatal(err)
	}

	path := filepath.Join(libDir, name)
	if err := os.WriteFile(path, []byte("not a zip anymore"), 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(path, later, later); err != nil {
		t.Fatal(err)
	}

	res, err := sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Errors != 1 {
		t.Fatalf("errors = %d, want 1", res.Errors)
	}
	book, err := st.GetBookByFilename(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	if book.Missing {
		t.Fatal("existing book with unreadable archive must not be marked missing")
	}
}

func TestScanReparsesBooksWithOldParseVersion(t *testing.T) {
	libDir := t.TempDir()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	ctx := context.Background()

	const name = "[作者] 书名.zip"
	writeZipFile(t, libDir, name, 1)
	info, err := os.Stat(filepath.Join(libDir, name))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.UpsertBook(ctx, model.Book{
		Filename:     name,
		Size:         info.Size(),
		Mtime:        info.ModTime().Unix(),
		PageCount:    1,
		ParsedTitle:  "旧标题",
		ParsedAuthor: "旧作者",
		ParseVersion: 0,
	}); err != nil {
		t.Fatal(err)
	}

	sc := New(st, libDir)
	res, err := sc.Scan(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if res.Updated != 1 {
		t.Fatalf("updated = %d, want 1", res.Updated)
	}
	book, err := st.GetBookByFilename(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	if book.ParseVersion != library.ParseVersion || book.ParsedTitle != "书名" || book.ParsedAuthor != "作者" {
		t.Fatalf("book = %+v", book)
	}
}
