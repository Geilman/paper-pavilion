package archive

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/text/encoding/simplifiedchinese"
)

type zipEntry struct {
	name    string
	body    string
	flags   uint16
	nonUTF8 bool
}

func writeZip(t *testing.T, entries []zipEntry) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "book.zip")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	for _, e := range entries {
		h := &zip.FileHeader{Name: e.name, Method: zip.Store, Flags: e.flags, NonUTF8: e.nonUTF8}
		w, err := zw.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(e.body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestListPagesSortsNaturallyAndFiltersJunk(t *testing.T) {
	path := writeZip(t, []zipEntry{
		{name: "page 10.jpg", body: "x"},
		{name: "page 2.jpg", body: "x"},
		{name: "page 1.jpg", body: "x"},
		{name: "__MACOSX/._1.jpg", body: "x"},
		{name: ".DS_Store", body: "x"},
		{name: "cover.txt", body: "x"},
		{name: "sub/.hidden.jpg", body: "x"},
	})

	pages, err := ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"page 1.jpg", "page 2.jpg", "page 10.jpg"}
	if len(pages) != len(want) {
		t.Fatalf("got %d pages %+v, want %d", len(pages), pages, len(want))
	}
	for i, name := range want {
		if pages[i].Name != name || pages[i].Index != i {
			t.Fatalf("page %d = %+v, want name %q index %d", i, pages[i], name, i)
		}
	}
}

func TestListPagesAcceptsUppercaseExtensions(t *testing.T) {
	path := writeZip(t, []zipEntry{{name: "PAGE.JPG", body: "x"}})
	pages, err := ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 1 || pages[0].Name != "PAGE.JPG" {
		t.Fatalf("pages = %+v", pages)
	}
}

func TestListPagesEmptyArchive(t *testing.T) {
	path := writeZip(t, []zipEntry{{name: "readme.txt", body: "x"}})
	pages, err := ListPages(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 0 {
		t.Fatalf("pages = %+v, want empty", pages)
	}
}

func TestListPagesRejectsEncryptedArchive(t *testing.T) {
	path := writeZip(t, []zipEntry{{name: "1.jpg", body: "x", flags: 0x1}})
	if _, err := ListPages(path); !errors.Is(err, ErrEncrypted) {
		t.Fatalf("err = %v, want ErrEncrypted", err)
	}
}

func TestListPagesRejectsCorruptArchive(t *testing.T) {
	path := filepath.Join(t.TempDir(), "broken.zip")
	if err := os.WriteFile(path, []byte("this is not a zip file"), 0o644); err != nil {
		t.Fatal(err)
	}
	_, err := ListPages(path)
	if err == nil {
		t.Fatal("want error")
	}
	if errors.Is(err, ErrEncrypted) {
		t.Fatalf("corrupt zip should not be ErrEncrypted: %v", err)
	}
}

func TestDecodeEntryNameGBK(t *testing.T) {
	encoded, err := simplifiedchinese.GBK.NewEncoder().Bytes([]byte("第一页.jpg"))
	if err != nil {
		t.Fatal(err)
	}
	f := &zip.File{FileHeader: zip.FileHeader{Name: string(encoded), NonUTF8: true}}
	if got := DecodeEntryName(f); got != "第一页.jpg" {
		t.Fatalf("DecodeEntryName = %q, want 第一页.jpg", got)
	}
}

func TestDecodeEntryNameFallsBackToRawName(t *testing.T) {
	f := &zip.File{FileHeader: zip.FileHeader{Name: "\xff\xfe.jpg", NonUTF8: true}}
	if got := DecodeEntryName(f); got != f.Name {
		t.Fatalf("DecodeEntryName = %q, want raw %q", got, f.Name)
	}
}

func TestDecodeEntryNameLeavesValidUTF8WithoutFlag(t *testing.T) {
	f := &zip.File{FileHeader: zip.FileHeader{Name: "封面.jpg", NonUTF8: true}}
	if got := DecodeEntryName(f); got != "封面.jpg" {
		t.Fatalf("DecodeEntryName = %q, want 封面.jpg", got)
	}
}

func TestNaturalLess(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"a2", "a10", true},
		{"a10", "a2", false},
		{"A2", "a10", true},
		{"page 2", "page 10", true},
		{"2.jpg", "10.jpg", true},
		{"a", "a1", true},
		{"a1", "a1", false},
		{"001", "1", true},
		{"1", "001", false},
		{"000.jpg", "00.jpg", true},
		{"00.jpg", "000.jpg", false},
	}
	for _, c := range cases {
		if got := NaturalLess(c.a, c.b); got != c.want {
			t.Errorf("NaturalLess(%q, %q) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}
