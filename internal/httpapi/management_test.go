package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

func doJSONRequest(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestBatchBooksUpdatesMetadataOnce(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    tags: [旧, 保留]
  "B.zip":
    tags: [保留]
`)
	a := insertBook(t, d.Store, "A.zip", "A", "作者A", 4)
	b := insertBook(t, d.Store, "B.zip", "B", "作者B", 5)
	h := New(d)

	rec := doJSONRequest(t, h, http.MethodPost, "/api/books/batch", `{
		"ids": [`+strconv.FormatInt(a.ID, 10)+`, `+strconv.FormatInt(b.ID, 10)+`, 999],
		"set": {"series": "测试系列", "volume": "2", "rating": 4},
		"tagsAdd": ["新"],
		"tagsRemove": ["旧"]
	}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var result batchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Updated != 2 || result.Skipped != 1 {
		t.Fatalf("result = %+v", result)
	}

	books := d.Library.Snapshot().Books
	meta := books["A.zip"]
	if meta.Series != "测试系列" || meta.Volume != "2" || meta.Rating != 4 {
		t.Fatalf("meta = %+v", meta)
	}
	if strings.Join(meta.Tags, ",") != "保留,新" {
		t.Fatalf("tags = %+v", meta.Tags)
	}
	if strings.Join(books["B.zip"].Tags, ",") != "保留,新" {
		t.Fatalf("tags = %+v", books["B.zip"].Tags)
	}
}

func TestBatchBooksRejectsEmptyPatch(t *testing.T) {
	d := newTestDeps(t, "")
	a := insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	h := New(d)
	rec := doJSONRequest(t, h, http.MethodPost, "/api/books/batch", `{"ids":[`+strconv.FormatInt(a.ID, 10)+`]}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestTagRenameAndDelete(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    tags: [旧, 保留]
  "B.zip":
    tags: [旧]
`)
	insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	insertBook(t, d.Store, "B.zip", "B", "作者", 1)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/tags")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"name":"旧","count":2`) {
		t.Fatalf("body = %s", rec.Body.String())
	}

	rec = doJSONRequest(t, h, http.MethodPost, "/api/tags/rename", `{"from":"旧","to":"新"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("rename status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if got := d.Library.Snapshot().Books["A.zip"].Tags; strings.Join(got, ",") != "新,保留" {
		t.Fatalf("tags after rename = %+v", got)
	}

	rec = doJSONRequest(t, h, http.MethodPost, "/api/tags/delete", `{"name":"新"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if got := d.Library.Snapshot().Books["B.zip"].Tags; len(got) != 0 {
		t.Fatalf("tags after delete = %+v", got)
	}
}

func TestBookPageSeriesAndCompletenessFilters(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip":
    series: 系列甲
    summary: 完整简介
    tags: [科幻]
    rating: 5
  "B.zip":
    series: 系列乙
    title: 英文标题
`)
	insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	insertBook(t, d.Store, "B.zip", "B", "未知作者", 1)
	h := New(d)

	type pageBody struct {
		Filtered int `json:"filtered"`
		Series   []struct {
			Name  string `json:"name"`
			Count int    `json:"count"`
		} `json:"series"`
		Books []bookJSON `json:"books"`
	}

	for _, tc := range []struct {
		path string
		want int
	}{
		{"/api/books?series=" + "%E7%B3%BB%E5%88%97%E7%94%B2", 1},
		{"/api/books?incomplete=1", 1},
		{"/api/books?q=" + "%E5%AE%8C%E6%95%B4%E7%AE%80%E4%BB%8B", 1},
	} {
		rec := doRequest(t, h, http.MethodGet, tc.path)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d; body=%s", tc.path, rec.Code, rec.Body.String())
		}
		var body pageBody
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if body.Filtered != tc.want {
			t.Fatalf("%s filtered = %d, want %d; body=%s", tc.path, body.Filtered, tc.want, rec.Body.String())
		}
	}
}
