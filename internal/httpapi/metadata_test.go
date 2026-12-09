package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestUpdateBookMetadata(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "A.zip", "解析标题", "解析作者", 3)
	h := New(d)

	rec := doJSON(t, h, http.MethodPatch, "/api/books/"+itoa64(book.ID)+"/metadata",
		`{"title":" 新标题 ","author":" 新作者 ","tags":["科幻"," 科幻 ","动作",""],"rating":5,"direction":"ltr","note":" 备注 "}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Title != "新标题" || got.Author != "新作者" || got.Rating != 5 || got.Direction != "ltr" {
		t.Fatalf("updated book = %+v", got)
	}
	if len(got.Tags) != 2 || got.Tags[0] != "科幻" || got.Tags[1] != "动作" {
		t.Fatalf("updated tags = %#v", got.Tags)
	}

	meta := d.Library.Snapshot().Books["A.zip"]
	if meta.Note != "备注" || meta.ReadingDirection != "ltr" {
		t.Fatalf("yaml metadata = %+v", meta)
	}
}

func TestUpdateBookMetadataClearsOverrides(t *testing.T) {
	d := newTestDeps(t, `books:
  A.zip:
    title: 旧标题
    author: 旧作者
    tags: [旧标签]
    rating: 4
    reading_direction: ltr
    note: 旧备注
`)
	book := insertBook(t, d.Store, "A.zip", "解析标题", "解析作者", 2)
	h := New(d)

	rec := doJSON(t, h, http.MethodPatch, "/api/books/"+itoa64(book.ID)+"/metadata",
		`{"title":"","author":"","tags":[],"rating":0,"direction":"","note":""}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Title != "解析标题" || got.Author != "解析作者" || got.Rating != 0 || got.Direction != "ltr" {
		t.Fatalf("cleared book = %+v", got)
	}
	if len(got.Tags) != 0 {
		t.Fatalf("cleared tags = %#v", got.Tags)
	}
}

func TestUpdateBookMetadataUncensored(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "A.zip", "普通标题", "作者", 1)
	h := New(d)
	path := "/api/books/" + itoa64(book.ID) + "/metadata"

	rec := doJSON(t, h, http.MethodPatch, path, `{"uncensored":true}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got bookJSON
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if !got.Uncensored || !d.Library.Snapshot().Books["A.zip"].Uncensored {
		t.Fatalf("uncensored not stored: %+v", got)
	}

	rec = doJSON(t, h, http.MethodPatch, path, `{"title":"标题 无修正","uncensored":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if !got.Uncensored {
		t.Fatalf("title marker should force uncensored: %+v", got)
	}
}

func TestUpdateBookMetadataRejectsInvalidValues(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 1)
	h := New(d)
	path := "/api/books/" + itoa64(book.ID) + "/metadata"

	for _, body := range []string{
		`{"rating":6}`,
		`{"rating":-1}`,
		`{"direction":"up"}`,
		`{"unknown":true}`,
	} {
		rec := doJSON(t, h, http.MethodPatch, path, body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("body %s status = %d, want 400", body, rec.Code)
		}
	}
}
