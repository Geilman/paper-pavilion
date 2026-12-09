package library

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"paper-pavilion/internal/model"
)

func writeLibraryYAML(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestOpenMissingCreatesDefaultsOnLoad(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	snap := lib.Snapshot()
	if snap.Version != currentVersion {
		t.Fatalf("version = %d, want %d", snap.Version, currentVersion)
	}
	if snap.Defaults.ReadingDirection != "ltr" {
		t.Fatalf("direction = %q, want ltr", snap.Defaults.ReadingDirection)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("Open should not create file, stat err = %v", err)
	}
}

func TestLoadMigratesOldRightToLeftDefault(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
defaults:
  reading_direction: rtl
books:
  "A.zip":
    reading_direction: rtl
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	snap := lib.Snapshot()
	if snap.Version != currentVersion {
		t.Fatalf("version = %d, want %d", snap.Version, currentVersion)
	}
	if snap.Defaults.ReadingDirection != "ltr" {
		t.Fatalf("default direction = %q, want ltr", snap.Defaults.ReadingDirection)
	}
	if got := snap.Books["A.zip"].ReadingDirection; got != "rtl" {
		t.Fatalf("per-book direction = %q, want rtl", got)
	}
}

func TestLoadMergesBookMetadata(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
defaults:
  reading_direction: ltr
books:
  "A.zip":
    title: 覆盖标题
    author: 作者
    tags: [同人]
    rating: 4
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	snap := lib.Snapshot()
	if snap.Defaults.ReadingDirection != "ltr" {
		t.Fatalf("direction = %q", snap.Defaults.ReadingDirection)
	}
	meta := snap.Books["A.zip"]
	if meta.Title != "覆盖标题" || meta.Author != "作者" || meta.Rating != 4 || len(meta.Tags) != 1 {
		t.Fatalf("meta = %+v", meta)
	}
}

func TestSnapshotPreservesEnglishTitleAndAuthorNames(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
authors:
  "六角康":
    english_name: Rokkaku Yasushi
    japanese_name: 六角 康
    aliases: [六角]
books:
  "A.zip":
    english_title: Test Manga
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	snap := lib.Snapshot()
	if snap.Books["A.zip"].EnglishTitle != "Test Manga" {
		t.Fatalf("english title = %q", snap.Books["A.zip"].EnglishTitle)
	}
	info := snap.Authors["六角康"]
	if info.EnglishName != "Rokkaku Yasushi" || info.JapaneseName != "六角 康" ||
		len(info.Aliases) != 1 || info.Aliases[0] != "六角" {
		t.Fatalf("author info = %+v", info)
	}
}

func TestUpdateBookWritesAtomicallyAndReloads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := lib.UpdateBook("A.zip", func(m *BookMeta) {
		m.Title = "新标题"
		m.Tags = append(m.Tags, "标签")
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("file not written: %v", err)
	}
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".library-") {
			t.Fatalf("temp file left behind: %s", e.Name())
		}
	}

	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	meta := reopened.Snapshot().Books["A.zip"]
	if meta.Title != "新标题" || len(meta.Tags) != 1 {
		t.Fatalf("meta = %+v", meta)
	}
}

func TestRenameBookMovesMetadata(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
books:
  "A.zip":
    title: 原标题
    tags: [标签]
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := lib.RenameBook("A.zip", "B.zip"); err != nil {
		t.Fatal(err)
	}
	snap := lib.Snapshot()
	if _, ok := snap.Books["A.zip"]; ok {
		t.Fatal("old metadata key still present")
	}
	if got := snap.Books["B.zip"]; got.Title != "原标题" || len(got.Tags) != 1 {
		t.Fatalf("renamed metadata = %+v", got)
	}
	if err := lib.RenameBook("B.zip", "B.zip"); err != nil {
		t.Fatal(err)
	}
}

func TestRenameBookRejectsExistingMetadata(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
books:
  "A.zip": {title: A}
  "B.zip": {title: B}
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := lib.RenameBook("A.zip", "B.zip"); !errors.Is(err, ErrMetadataExists) {
		t.Fatalf("err = %v, want ErrMetadataExists", err)
	}
}

func TestUnknownFieldsSurviveRewrite(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
future_key: 1
books:
  "A.zip":
    title: 原标题
    future_book_key: hello
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := lib.UpdateBook("A.zip", func(m *BookMeta) { m.Title = "改过" }); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	for _, want := range []string{"future_key", "future_book_key", "改过"} {
		if !strings.Contains(text, want) {
			t.Fatalf("rewritten yaml missing %q:\n%s", want, text)
		}
	}
}

func TestMalformedYAMLReturnsError(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, "books: [\n")
	if _, err := Open(path); !errors.Is(err, ErrInvalidYAML) {
		t.Fatalf("err = %v, want ErrInvalidYAML", err)
	}
}

func TestCanonicalAuthorUsesAliases(t *testing.T) {
	d := Data{Authors: map[string]AuthorInfo{
		"rokkaku yasosuke": {Aliases: []string{"六角八十助", "ろっかくやすすけ"}},
	}}
	if got := d.CanonicalAuthor("六角八十助"); got != "rokkaku yasosuke" {
		t.Fatalf("alias -> %q", got)
	}
	if got := d.CanonicalAuthor("rokkaku yasosuke"); got != "rokkaku yasosuke" {
		t.Fatalf("canonical -> %q", got)
	}
	if got := d.CanonicalAuthor("别人"); got != "别人" {
		t.Fatalf("unknown -> %q", got)
	}
	if got := d.CanonicalAuthor(""); got != UnknownAuthor {
		t.Fatalf("empty -> %q", got)
	}
}

func TestResolvePriority(t *testing.T) {
	b := model.Book{Filename: "x.zip", ParsedTitle: "解析标题", ParsedAuthor: "六角八十助"}
	d := Data{
		Defaults: Defaults{ReadingDirection: "rtl"},
		Authors: map[string]AuthorInfo{
			"rokkaku yasosuke": {Aliases: []string{"六角八十助"}},
		},
		Books: map[string]BookMeta{
			"x.zip": {Title: "覆盖标题", ReadingDirection: "ltr"},
		},
	}
	got := Resolve(b, d)
	if got.Title != "覆盖标题" || got.Author != "rokkaku yasosuke" || got.Direction != "ltr" {
		t.Fatalf("resolved = %+v", got)
	}

	got = Resolve(model.Book{Filename: "y.zip", ParsedTitle: "解析", ParsedAuthor: "作者"}, Data{
		Defaults: Defaults{ReadingDirection: "ltr"},
	})
	if got.Direction != "ltr" || got.Title != "解析" || got.Author != "作者" {
		t.Fatalf("resolved = %+v", got)
	}

	got = Resolve(model.Book{Filename: "z.zip"}, Data{})
	if got.Direction != "ltr" || got.Title != "z" || got.Author != UnknownAuthor {
		t.Fatalf("resolved = %+v", got)
	}
}

func TestResolveUncensoredFromTitleOrMetadata(t *testing.T) {
	got := Resolve(model.Book{Filename: "a.zip", ParsedTitle: "闪耀娘 无修正 Vol.4"}, Data{})
	if !got.Uncensored {
		t.Fatalf("title marker should enable uncensored: %+v", got)
	}

	got = Resolve(model.Book{Filename: "b.zip", ParsedTitle: "普通标题"}, Data{})
	if got.Uncensored {
		t.Fatalf("plain title should not enable uncensored: %+v", got)
	}

	got = Resolve(model.Book{Filename: "c.zip", ParsedTitle: "普通标题"}, Data{
		Books: map[string]BookMeta{"c.zip": {Uncensored: true}},
	})
	if !got.Uncensored {
		t.Fatalf("metadata flag should enable uncensored: %+v", got)
	}
}

func TestSetDefaultDirectionAfterMigrationPersists(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
defaults:
  reading_direction: rtl
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := lib.Snapshot().Defaults.ReadingDirection; got != "ltr" {
		t.Fatalf("migrated direction = %q, want ltr", got)
	}
	if err := lib.SetDefaultDirection("rtl"); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := reopened.Snapshot().Defaults.ReadingDirection; got != "rtl" {
		t.Fatalf("reopened direction = %q, want rtl", got)
	}
}

func TestSetDefaultDirectionRejectsInvalid(t *testing.T) {
	lib, err := Open(filepath.Join(t.TempDir(), "library.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	if err := lib.SetDefaultDirection("up"); err == nil {
		t.Fatal("want error for invalid direction")
	}
	if err := lib.SetDefaultDirection("ltr"); err != nil {
		t.Fatal(err)
	}
	if got := lib.Snapshot().Defaults.ReadingDirection; got != "ltr" {
		t.Fatalf("direction = %q", got)
	}
}

func TestSnapshotIsDeepCopy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
books:
  "A.zip":
    title: 原
    tags: [a]
    future: {nested: value}
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	first := lib.Snapshot()
	first.Books["A.zip"].Tags[0] = "changed"
	first.Books["A.zip"].Extra["future"].(map[string]any)["nested"] = "changed"
	second := lib.Snapshot()
	if second.Books["A.zip"].Tags[0] != "a" {
		t.Fatal("snapshot shares tags slice")
	}
	if second.Books["A.zip"].Extra["future"].(map[string]any)["nested"] != "value" {
		t.Fatal("snapshot shares nested extra map")
	}
}

func TestSnapshotPreservesSeriesVolumeSummary(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
books:
  "A.zip":
    series: 测试系列
    volume: "2.5"
    summary: 一段简介
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	got := lib.Snapshot().Books["A.zip"]
	if got.Series != "测试系列" || got.Volume != "2.5" || got.Summary != "一段简介" {
		t.Fatalf("meta = %+v", got)
	}
	resolved := Resolve(model.Book{Filename: "A.zip"}, lib.Snapshot())
	if resolved.Series != "测试系列" || resolved.Volume != "2.5" || resolved.Summary != "一段简介" {
		t.Fatalf("resolved = %+v", resolved)
	}
}

func TestUpdateBooksWritesAllEntriesOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	count, err := lib.UpdateBooks([]string{"A.zip", "B.zip", "A.zip", ""}, func(meta *BookMeta) {
		meta.Series = "系列"
		meta.Tags = append(meta.Tags, "批量")
	})
	if err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("count = %d, want 2", count)
	}
	snap := lib.Snapshot()
	if snap.Books["A.zip"].Series != "系列" || snap.Books["B.zip"].Series != "系列" {
		t.Fatalf("books = %+v", snap.Books)
	}
	if len(snap.Books["A.zip"].Tags) != 1 {
		t.Fatalf("tags = %+v", snap.Books["A.zip"].Tags)
	}
}

func TestMutateBooksChangesOnlyReportedEntries(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.yaml")
	writeLibraryYAML(t, path, `
version: 1
books:
  "A.zip":
    tags: [旧, 保留]
  "B.zip":
    tags: [保留]
`)
	lib, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	count, err := lib.MutateBooks(func(meta *BookMeta) bool {
		next, changed := normalizeTestTags(meta.Tags, "旧", "新")
		if !changed {
			return false
		}
		meta.Tags = next
		return true
	})
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("count = %d, want 1", count)
	}
	got := lib.Snapshot().Books["A.zip"].Tags
	if len(got) != 2 || got[0] != "新" || got[1] != "保留" {
		t.Fatalf("tags = %+v", got)
	}
}

func normalizeTestTags(tags []string, from, to string) ([]string, bool) {
	out := make([]string, 0, len(tags))
	seen := map[string]bool{}
	changed := false
	for _, tag := range tags {
		if tag == from {
			tag = to
			changed = true
		}
		if tag == "" || seen[tag] {
			changed = true
			continue
		}
		seen[tag] = true
		out = append(out, tag)
	}
	return out, changed
}
