package httpapi

import (
	"archive/zip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"paper-pavilion/internal/config"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
	"paper-pavilion/internal/scanner"
	"paper-pavilion/internal/store"
	"paper-pavilion/internal/thumbs"
)

func newTestDeps(t *testing.T, yamlBody string) Deps {
	t.Helper()
	libDir := t.TempDir()
	if yamlBody != "" {
		if err := os.WriteFile(filepath.Join(libDir, "library.yaml"), []byte(yamlBody), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	lib, err := library.Open(filepath.Join(libDir, "library.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	sc := scanner.New(st, libDir)
	th, err := thumbs.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return Deps{
		Config:  config.Config{LibraryDir: libDir, DataDir: t.TempDir(), AuthDisabled: true},
		Store:   st,
		Library: lib,
		Scanner: sc,
		Thumbs:  th,
	}
}

func insertBook(t *testing.T, st *store.Store, filename, title, author string, pages int) model.Book {
	t.Helper()
	b, _, err := st.UpsertBook(context.Background(), model.Book{
		Filename:     filename,
		PageCount:    pages,
		ParsedTitle:  title,
		ParsedAuthor: author,
		ParseVersion: library.ParseVersion,
	})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func doRequest(t *testing.T, h http.Handler, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

type bookJSON struct {
	ID           int64    `json:"id"`
	Filename     string   `json:"filename"`
	Title        string   `json:"title"`
	EnglishTitle string   `json:"englishTitle"`
	Author       string   `json:"author"`
	Tags         []string `json:"tags"`
	Rating       int      `json:"rating"`
	PageCount    int      `json:"pageCount"`
	Direction    string   `json:"direction"`
	Language     string   `json:"language"`
	Uncensored   bool     `json:"uncensored"`
	Missing      bool     `json:"missing"`
}

func TestListBooksAppliesLibraryMetadata(t *testing.T) {
	d := newTestDeps(t, `
version: 2
defaults:
  reading_direction: rtl
books:
  "A.zip":
    title: YAML标题
    author: Alice
    tags: [同人]
    rating: 4
`)
	book := insertBook(t, d.Store, "A.zip", "解析标题", "解析作者", 7)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Books []bookJSON `json:"books"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Books) != 1 {
		t.Fatalf("books = %+v", body.Books)
	}
	got := body.Books[0]
	if got.ID != book.ID || got.Filename != "A.zip" || got.Title != "YAML标题" ||
		got.Author != "Alice" || got.Rating != 4 || got.PageCount != 7 ||
		got.Direction != "rtl" || len(got.Tags) != 1 || got.Tags[0] != "同人" {
		t.Fatalf("book = %+v", got)
	}
}

func TestGetBookByID(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    title: 标题
`)
	book := insertBook(t, d.Store, "A.zip", "解析", "作者", 3)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.ID != book.ID || got.Title != "标题" || got.PageCount != 3 {
		t.Fatalf("book = %+v", got)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/999999")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	var errBody map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errBody); err != nil {
		t.Fatal(err)
	}
	if errBody["error"] != "not_found" {
		t.Fatalf("error = %q", errBody["error"])
	}
}

func TestAuthorsAggregateCanonicalNames(t *testing.T) {
	d := newTestDeps(t, `
version: 1
authors:
  "Alice":
    aliases: ["alice-alias"]
books:
  "A.zip": {author: alice-alias}
  "B.zip": {author: alice-alias}
  "C.zip": {author: Bob}
  "D.zip": {author: Bob}
`)
	insertBook(t, d.Store, "A.zip", "A", "解析", 1)
	insertBook(t, d.Store, "B.zip", "B", "解析", 1)
	insertBook(t, d.Store, "C.zip", "C", "解析", 1)
	insertBook(t, d.Store, "D.zip", "D", "解析", 1)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/authors")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Authors []struct {
			Name  string `json:"name"`
			Count int    `json:"count"`
		} `json:"authors"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Authors) != 2 {
		t.Fatalf("authors = %+v", body.Authors)
	}
	if body.Authors[0].Name != "Alice" || body.Authors[0].Count != 2 {
		t.Fatalf("first = %+v", body.Authors[0])
	}
	if body.Authors[1].Name != "Bob" || body.Authors[1].Count != 2 {
		t.Fatalf("second = %+v", body.Authors[1])
	}
}

func TestGetAuthorDetail(t *testing.T) {
	d := newTestDeps(t, `
version: 1
authors:
  "Alice":
    english_name: Alice Liddell
    japanese_name: アリス
    aliases: ["alice-alias"]
books:
  "A.zip": {author: alice-alias}
  "B.zip": {author: Alice}
  "C.zip": {author: Bob}
`)
	insertBook(t, d.Store, "A.zip", "Alpha", "解析", 1)
	insertBook(t, d.Store, "B.zip", "Beta", "解析", 1)
	insertBook(t, d.Store, "C.zip", "Gamma", "解析", 1)
	h := New(d)

	for _, name := range []string{"Alice", "alice-alias"} {
		rec := doRequest(t, h, http.MethodGet, "/api/authors/"+name)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d; body=%s", name, rec.Code, rec.Body.String())
		}
		var body struct {
			Name         string     `json:"name"`
			EnglishName  string     `json:"englishName"`
			JapaneseName string     `json:"japaneseName"`
			Aliases      []string   `json:"aliases"`
			Count        int        `json:"count"`
			Books        []bookJSON `json:"books"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if body.Name != "Alice" || body.EnglishName != "Alice Liddell" ||
			body.JapaneseName != "アリス" || body.Count != 2 || len(body.Books) != 2 {
			t.Fatalf("%s author = %+v", name, body)
		}
		if len(body.Aliases) != 1 || body.Aliases[0] != "alice-alias" {
			t.Fatalf("%s aliases = %+v", name, body.Aliases)
		}
		if body.Books[0].Title != "Alpha" || body.Books[1].Title != "Beta" {
			t.Fatalf("%s books = %+v", name, body.Books)
		}
	}

	rec := doRequest(t, h, http.MethodGet, "/api/authors/Nobody")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown author status = %d, want 404", rec.Code)
	}
}

func TestBookEnglishTitle(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    english_title: The English Title
`)
	book := insertBook(t, d.Store, "A.zip", "中文标题", "作者", 1)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.EnglishTitle != "The English Title" {
		t.Fatalf("englishTitle = %q", got.EnglishTitle)
	}

	rec = doJSON(t, h, http.MethodPatch, "/api/books/"+itoa64(book.ID)+"/metadata",
		`{"englishTitle":"  New English Title  "}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.EnglishTitle != "New English Title" {
		t.Fatalf("patched englishTitle = %q", got.EnglishTitle)
	}
}

func TestScanEndpoints(t *testing.T) {
	d := newTestDeps(t, "")
	for i := 0; i < 200; i++ {
		writeTestZip(t, d.Config.LibraryDir, "book-"+itoa64(int64(i))+".zip")
	}
	h := New(d)

	rec := doRequest(t, h, http.MethodPost, "/api/scan")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("first scan status = %d; body=%s", rec.Code, rec.Body.String())
	}
	rec = doRequest(t, h, http.MethodPost, "/api/scan")
	if rec.Code != http.StatusConflict {
		t.Fatalf("second scan status = %d, want 409", rec.Code)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/scan/status")
	if rec.Code != http.StatusOK {
		t.Fatalf("status endpoint = %d", rec.Code)
	}
	var status scanner.Status
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatal(err)
	}
	if status.State == "" {
		t.Fatal("empty scan state")
	}
	waitForScan(t, d.Scanner)
}

func waitForScan(t *testing.T, sc *scanner.Scanner) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if sc.Status().State != "running" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("scan did not finish")
}

func writeTestZip(t *testing.T, dir, name string) {
	t.Helper()
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, err := zw.Create("1.jpg")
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

func itoa64(n int64) string {
	return strconv.FormatInt(n, 10)
}

func TestGetBookRejectsInvalidID(t *testing.T) {
	d := newTestDeps(t, "")
	h := New(d)
	rec := doRequest(t, h, http.MethodGet, "/api/books/not-a-number")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body=%s", rec.Code, rec.Body.String())
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "bad_request" {
		t.Fatalf("error = %q, want bad_request", body["error"])
	}
}

func TestListBooksPaginatedFiltersAndFacets(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    title: Alpha
    author: Alice
    tags: [SF]
    rating: 5
  "B.zip":
    title: Beta
    author: Bob
    tags: [SF, Drama]
    rating: 0
  "C.zip":
    title: Gamma
    author: Alice
    tags: [Drama]
    rating: 3
  "D.zip":
    title: Delta
    author: Carol
    tags: [SF]
    rating: 4
`)
	for _, name := range []string{"A.zip", "B.zip", "C.zip", "D.zip"} {
		insertBook(t, d.Store, name, name, "", 10)
	}
	h := New(d)

	type pageBody struct {
		Books    []bookJSON `json:"books"`
		Total    int        `json:"total"`
		Filtered int        `json:"filtered"`
		Page     int        `json:"page"`
		PageSize int        `json:"pageSize"`
		Authors  []struct {
			Name  string `json:"name"`
			Count int    `json:"count"`
		} `json:"authors"`
		Tags []struct {
			Name  string `json:"name"`
			Count int    `json:"count"`
		} `json:"tags"`
	}
	get := func(path string) pageBody {
		t.Helper()
		rec := doRequest(t, h, http.MethodGet, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d; body=%s", path, rec.Code, rec.Body.String())
		}
		var body pageBody
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	first := get("/api/books?page=1&pageSize=2&sort=title:asc")
	if first.Total != 4 || first.Filtered != 4 || first.Page != 1 || first.PageSize != 2 {
		t.Fatalf("page meta = %+v", first)
	}
	if len(first.Books) != 2 || first.Books[0].Title != "Alpha" || first.Books[1].Title != "Beta" {
		t.Fatalf("first page = %+v", first.Books)
	}
	if len(first.Authors) != 3 || first.Authors[0].Name != "Alice" || first.Authors[0].Count != 2 {
		t.Fatalf("authors = %+v", first.Authors)
	}
	tagCounts := map[string]int{}
	for _, tag := range first.Tags {
		tagCounts[tag.Name] = tag.Count
	}
	if tagCounts["SF"] != 3 || tagCounts["Drama"] != 2 {
		t.Fatalf("tags = %+v", first.Tags)
	}

	second := get("/api/books?page=2&pageSize=2&sort=title:asc")
	if len(second.Books) != 2 || second.Books[0].Title != "Delta" || second.Books[1].Title != "Gamma" {
		t.Fatalf("second page = %+v", second.Books)
	}

	filtered := get("/api/books?page=1&pageSize=10&author=Alice&sort=title:asc")
	if filtered.Total != 4 || filtered.Filtered != 2 {
		t.Fatalf("author filter meta = %+v", filtered)
	}
	if len(filtered.Books) != 2 || filtered.Books[0].Title != "Alpha" || filtered.Books[1].Title != "Gamma" {
		t.Fatalf("author filter books = %+v", filtered.Books)
	}

	search := get("/api/books?page=1&pageSize=10&q=delta")
	if search.Filtered != 1 || len(search.Books) != 1 || search.Books[0].Title != "Delta" {
		t.Fatalf("search = %+v", search)
	}

	rating := get("/api/books?page=1&pageSize=10&tag=SF&rating=4&sort=title:asc")
	if rating.Filtered != 2 || len(rating.Books) != 2 ||
		rating.Books[0].Title != "Alpha" || rating.Books[1].Title != "Delta" {
		t.Fatalf("tag/rating = %+v", rating)
	}

	unrated := get("/api/books?page=1&pageSize=10&rating=unrated")
	if unrated.Filtered != 1 || len(unrated.Books) != 1 || unrated.Books[0].Title != "Beta" {
		t.Fatalf("unrated = %+v", unrated)
	}

	queryOnly := get("/api/books?q=delta")
	if queryOnly.Filtered != 1 || len(queryOnly.Books) != 1 || queryOnly.Books[0].Title != "Delta" {
		t.Fatalf("query-only = %+v", queryOnly)
	}

	capped := get("/api/books?page=1&pageSize=1000")
	if capped.PageSize != maxBookPageSize {
		t.Fatalf("pageSize = %d, want %d", capped.PageSize, maxBookPageSize)
	}
}

func TestListBooksLanguageFilterAndFacet(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip": {title: A, language: zh}
  "B.zip": {title: B, language: en}
  "C.zip": {title: C}
`)
	for _, name := range []string{"A.zip", "B.zip", "C.zip"} {
		insertBook(t, d.Store, name, name, "", 1)
	}
	h := New(d)

	type pageBody struct {
		Filtered  int        `json:"filtered"`
		Books     []bookJSON `json:"books"`
		Languages []struct {
			Name  string `json:"name"`
			Count int    `json:"count"`
		} `json:"languages"`
	}
	get := func(path string) pageBody {
		t.Helper()
		rec := doRequest(t, h, http.MethodGet, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d; body=%s", path, rec.Code, rec.Body.String())
		}
		var body pageBody
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	all := get("/api/books?page=1&pageSize=10&sort=title:asc")
	counts := map[string]int{}
	for _, language := range all.Languages {
		counts[language.Name] = language.Count
	}
	if counts["zh"] != 1 || counts["en"] != 1 || counts[""] != 1 {
		t.Fatalf("languages = %+v", all.Languages)
	}

	zh := get("/api/books?page=1&pageSize=10&language=zh")
	if zh.Filtered != 1 || len(zh.Books) != 1 || zh.Books[0].Title != "A" || zh.Books[0].Language != "zh" {
		t.Fatalf("zh filter = %+v", zh)
	}
	unset := get("/api/books?page=1&pageSize=10&language=unset")
	if unset.Filtered != 1 || len(unset.Books) != 1 || unset.Books[0].Title != "C" {
		t.Fatalf("unset filter = %+v", unset)
	}

	rec := doRequest(t, h, http.MethodGet, "/api/books?language=fr")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid language status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestListBooksRejectsInvalidPagination(t *testing.T) {
	d := newTestDeps(t, "version: 1\n")
	insertBook(t, d.Store, "A.zip", "A", "", 1)
	h := New(d)

	for _, path := range []string{
		"/api/books?page=0",
		"/api/books?page=-1",
		"/api/books?page=x",
		"/api/books?pageSize=0",
		"/api/books?pageSize=x",
		"/api/books?page=1&rating=9",
		"/api/books?page=1&sort=nope:asc",
		"/api/books?page=1&sort=title:sideways",
	} {
		rec := doRequest(t, h, http.MethodGet, path)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("%s status = %d, want 400; body=%s", path, rec.Code, rec.Body.String())
		}
	}
}

func TestLibraryStatsCountsVisibleBooks(t *testing.T) {
	d := newTestDeps(t, "version: 1\n")
	insertBook(t, d.Store, "A.zip", "A", "", 1)
	insertBook(t, d.Store, "B.zip", "B", "", 1)
	if err := d.Store.MarkMissingExcept(context.Background(), []string{"A.zip"}); err != nil {
		t.Fatal(err)
	}
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/stats")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Total int `json:"total"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Total != 1 {
		t.Fatalf("total = %d, want 1", body.Total)
	}
}

func TestUpdateAuthorMetadata(t *testing.T) {
	d := newTestDeps(t, `
version: 2
books:
  "A.zip": {author: Alice}
`)
	insertBook(t, d.Store, "A.zip", "Alpha", "解析", 1)
	h := New(d)

	rec := doJSON(t, h, http.MethodPut, "/api/authors/Alice", `{"englishName":" Alice Liddell ","japaneseName":"アリス","aliases":["alice-alias","alice-alias","","Alice"]}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("update status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Name         string   `json:"name"`
		EnglishName  string   `json:"englishName"`
		JapaneseName string   `json:"japaneseName"`
		Aliases      []string `json:"aliases"`
		Count        int      `json:"count"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Name != "Alice" || body.EnglishName != "Alice Liddell" || body.JapaneseName != "アリス" || body.Count != 1 {
		t.Fatalf("updated author = %+v", body)
	}
	if len(body.Aliases) != 1 || body.Aliases[0] != "alice-alias" {
		t.Fatalf("aliases = %+v", body.Aliases)
	}
	aliasRec := doRequest(t, h, http.MethodGet, "/api/authors/alice-alias")
	if aliasRec.Code != http.StatusOK {
		t.Fatalf("alias lookup status = %d", aliasRec.Code)
	}
	snapshot := d.Library.Snapshot()
	if snapshot.Authors["Alice"].EnglishName != "Alice Liddell" {
		t.Fatalf("library authors = %+v", snapshot.Authors)
	}

	// Clearing every field removes the author entry; the derived author still loads.
	rec = doJSON(t, h, http.MethodPut, "/api/authors/Alice", `{"englishName":"","japaneseName":"","aliases":[]}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if _, exists := d.Library.Snapshot().Authors["Alice"]; exists {
		t.Fatalf("expected author entry removed, got %+v", d.Library.Snapshot().Authors)
	}
	rec = doJSON(t, h, http.MethodPut, "/api/authors/Nobody", `{"englishName":"Nobody"}`)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown author update status = %d, want 404", rec.Code)
	}
}

func TestAuthorNameWithParentheses(t *testing.T) {
	const author = "真珠貝 (Takeda Hiromitsu)"
	d := newTestDeps(t, `
version: 2
books:
  "A.zip": {author: "真珠貝 (Takeda Hiromitsu)"}
`)
	insertBook(t, d.Store, "A.zip", "Alpha", "解析", 1)
	h := New(d)

	// encodeURIComponent leaves parentheses unescaped. Go then sets URL.RawPath,
	// which chi routes on verbatim.
	path := "/api/authors/%E7%9C%9F%E7%8F%A0%E8%B2%9D%20(Takeda%20Hiromitsu)"
	rec := doRequest(t, h, http.MethodGet, path)
	if rec.Code != http.StatusOK {
		t.Fatalf("get parenthesized author status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Name  string     `json:"name"`
		Count int        `json:"count"`
		Books []bookJSON `json:"books"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Name != author || body.Count != 1 || len(body.Books) != 1 {
		t.Fatalf("author = %+v", body)
	}
	rec = doJSON(t, h, http.MethodPut, path, `{"englishName":"Takeda Hiromitsu"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("update parenthesized author status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if got := d.Library.Snapshot().Authors[author].EnglishName; got != "Takeda Hiromitsu" {
		t.Fatalf("english name = %q", got)
	}
}

func TestUpdateAuthorCapitalizesEnglishName(t *testing.T) {
	d := newTestDeps(t, `
version: 2
books:
  "A.zip": {author: "rocket monkey"}
`)
	insertBook(t, d.Store, "A.zip", "Alpha", "解析", 1)
	h := New(d)

	rec := doJSON(t, h, http.MethodPut, "/api/authors/rocket%20monkey", `{"englishName":"rocket monkey"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("update status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if got := d.Library.Snapshot().Authors["rocket monkey"].EnglishName; got != "Rocket Monkey" {
		t.Fatalf("english name = %q, want Rocket Monkey", got)
	}
}
