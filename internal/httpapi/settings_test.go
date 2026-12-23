package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestReaderSettingsDefaultsAndUpdate(t *testing.T) {
	d := newTestDeps(t, "")
	book := insertBook(t, d.Store, "A.zip", "标题", "作者", 4)
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/settings/reader")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var got readerSettingsDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Direction != "ltr" || !got.DoublePageCoverSingle {
		t.Fatalf("defaults = %+v", got)
	}

	rec = doJSON(t, h, http.MethodPut, "/api/settings/reader", `{"direction":"rtl","doublePageCoverSingle":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Direction != "rtl" || got.DoublePageCoverSingle {
		t.Fatalf("updated = %+v", got)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID))
	if rec.Code != http.StatusOK {
		t.Fatalf("book status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Direction             string `json:"direction"`
		DirectionOverride     string `json:"directionOverride"`
		DoublePageCoverSingle bool   `json:"doublePageCoverSingle"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Direction != "rtl" || body.DirectionOverride != "" || body.DoublePageCoverSingle {
		t.Fatalf("resolved book = %+v", body)
	}

	rec = doJSON(t, h, http.MethodPut, "/api/settings/reader", `{"direction":"sideways"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid direction status = %d; body=%s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, h, http.MethodPut, "/api/settings/reader", `{}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("empty patch status = %d; body=%s", rec.Code, rec.Body.String())
	}
}
