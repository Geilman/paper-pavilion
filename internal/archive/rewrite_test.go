package archive

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func writeTestArchive(t *testing.T, path string, entries map[string]string, order []string) {
	t.Helper()
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	if err := zw.SetComment("test comment"); err != nil {
		t.Fatal(err)
	}
	for _, name := range order {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(w, entries[name]); err != nil {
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

func readTestArchive(t *testing.T, path string) (map[string]string, string) {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	entries := make(map[string]string)
	for _, f := range r.File {
		if f.FileInfo().IsDir() {
			entries[f.Name] = ""
			continue
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(rc)
		if err != nil {
			_ = rc.Close()
			t.Fatal(err)
		}
		_ = rc.Close()
		entries[f.Name] = string(data)
	}
	return entries, r.Comment
}

func TestRewriteRenamesAndDeletesEntries(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path,
		map[string]string{"001.png": "one", "002.png": "two", "notes.txt": "note", "sub/": ""},
		[]string{"001.png", "002.png", "notes.txt", "sub/"})

	if err := Rewrite(path, RewriteOptions{
		Renames: map[string]string{"002.png": "010.png"},
		Deletes: map[string]bool{"001.png": true},
	}); err != nil {
		t.Fatal(err)
	}

	entries, comment := readTestArchive(t, path)
	if comment != "test comment" {
		t.Fatalf("comment = %q", comment)
	}
	if _, ok := entries["001.png"]; ok {
		t.Fatal("deleted entry still present")
	}
	if entries["010.png"] != "two" {
		t.Fatalf("renamed entry = %q", entries["010.png"])
	}
	if entries["notes.txt"] != "note" {
		t.Fatalf("non-image entry = %q", entries["notes.txt"])
	}
	if _, ok := entries["sub/"]; !ok {
		t.Fatal("directory entry missing")
	}
}

func TestRewriteRejectsCollisionWithoutTouchingSource(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path,
		map[string]string{"001.png": "one", "002.png": "two"},
		[]string{"001.png", "002.png"})
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	err = Rewrite(path, RewriteOptions{Renames: map[string]string{"001.png": "002.png"}})
	if err == nil {
		t.Fatal("expected collision error")
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("source archive changed after failed rewrite")
	}
}

func TestRewriteRejectsUnknownTarget(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path, map[string]string{"001.png": "one"}, []string{"001.png"})

	if err := Rewrite(path, RewriteOptions{Deletes: map[string]bool{"missing.png": true}}); err == nil {
		t.Fatal("expected missing target error")
	}
	if err := Rewrite(path, RewriteOptions{Renames: map[string]string{"missing.png": "002.png"}}); err == nil {
		t.Fatal("expected missing rename source error")
	}
}

func TestRewriteNoopLeavesFileAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path, map[string]string{"001.png": "one"}, []string{"001.png"})
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := Rewrite(path, RewriteOptions{}); err != nil {
		t.Fatal(err)
	}
	after, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if !info.ModTime().Equal(after.ModTime()) {
		t.Fatal("noop rewrite changed the file")
	}
}

func TestCleanupTempsRemovesOnlyRewriteFiles(t *testing.T) {
	dir := t.TempDir()
	keep := filepath.Join(dir, "book.zip")
	temp := filepath.Join(dir, ".pp-rewrite-123.zip")
	other := filepath.Join(dir, ".pp-rewrite-123.zip.bak")
	for _, name := range []string{keep, temp, other} {
		if err := os.WriteFile(name, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	removed, err := CleanupTemps(dir)
	if err != nil {
		t.Fatal(err)
	}
	if removed != 1 {
		t.Fatalf("removed = %d", removed)
	}
	if _, err := os.Stat(temp); !os.IsNotExist(err) {
		t.Fatalf("temp still exists: %v", err)
	}
	for _, name := range []string{keep, other} {
		if _, err := os.Stat(name); err != nil {
			t.Fatalf("%s removed: %v", name, err)
		}
	}
}

func TestRewriteAddsEntry(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path,
		map[string]string{"00.jpg": "old cover", "001.png": "one"},
		[]string{"00.jpg", "001.png"})

	if err := Rewrite(path, RewriteOptions{
		Adds: map[string][]byte{"000.jpg": []byte("new cover")},
	}); err != nil {
		t.Fatal(err)
	}

	entries, _ := readTestArchive(t, path)
	if entries["000.jpg"] != "new cover" {
		t.Fatalf("added entry = %q", entries["000.jpg"])
	}
	if entries["00.jpg"] != "old cover" || entries["001.png"] != "one" {
		t.Fatalf("existing entries changed: %+v", entries)
	}
	pages, err := ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 3 || pages[0].Name != "000.jpg" {
		t.Fatalf("pages = %+v", pages)
	}
}

func TestRewriteRejectsAddedEntryCollision(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.zip")
	writeTestArchive(t, path,
		map[string]string{"00.jpg": "old cover"},
		[]string{"00.jpg"})

	err := Rewrite(path, RewriteOptions{Adds: map[string][]byte{"00.JPG": []byte("new")}})
	if err == nil {
		t.Fatal("expected collision error")
	}
}
