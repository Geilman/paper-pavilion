package archive

import (
	"io"
	"testing"
)

func TestCacheListsPagesAndOpensEntries(t *testing.T) {
	path := writeZip(t, []zipEntry{
		{name: "1.jpg", body: "one"},
		{name: "2.jpg", body: "two"},
	})
	c := NewCache(2)
	defer c.Close()

	pages, err := c.ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 2 || pages[0].Name != "1.jpg" {
		t.Fatalf("pages = %+v", pages)
	}
	rc, err := c.OpenEntry(path, pages[1].RawName)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(rc)
	if err != nil {
		t.Fatal(err)
	}
	if err := rc.Close(); err != nil {
		t.Fatal(err)
	}
	if string(body) != "two" {
		t.Fatalf("body = %q", body)
	}
}

func TestCacheSeesRewrittenArchive(t *testing.T) {
	path := writeZip(t, []zipEntry{
		{name: "1.jpg", body: "one"},
		{name: "2.jpg", body: "two"},
	})
	c := NewCache(2)
	defer c.Close()
	if _, err := c.ListPages(path); err != nil {
		t.Fatal(err)
	}
	if err := Rewrite(path, RewriteOptions{Deletes: map[string]bool{"2.jpg": true}}); err != nil {
		t.Fatal(err)
	}
	// The cache also detects mtime/size changes on its own, but write paths
	// invalidate explicitly so the old reader is closed promptly.
	c.Invalidate(path)
	pages, err := c.ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 1 || pages[0].Name != "1.jpg" {
		t.Fatalf("pages after rewrite = %+v", pages)
	}
}

func TestCacheMissingEntryReturnsPageNotFound(t *testing.T) {
	path := writeZip(t, []zipEntry{{name: "1.jpg", body: "one"}})
	c := NewCache(1)
	defer c.Close()
	if _, err := c.OpenEntry(path, "nope.jpg"); err != ErrPageNotFound {
		t.Fatalf("err = %v, want ErrPageNotFound", err)
	}
}
