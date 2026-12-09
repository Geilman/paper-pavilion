package httpapi

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"paper-pavilion/internal/model"
)

func coverJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 182, 257))
	for y := 0; y < 257; y++ {
		for x := 0; x < 182; x++ {
			img.Set(x, y, color.RGBA{R: 180, G: 115, B: 36, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func doCoverUpload(t *testing.T, h http.Handler, id int64) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("image", "cover.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(coverJPEG(t)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/books/"+itoa64(id)+"/cover", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestUploadCoverAddsFirstPageAndRemapsReadingState(t *testing.T) {
	d := newTestDeps(t, `
version: 1
books:
  "A.zip": {title: 封面测试}
`)
	writeImageZip(t, d.Config.LibraryDir, "A.zip", 3)
	book := insertBook(t, d.Store, "A.zip", "封面测试", "作者", 3)
	ctx := context.Background()
	if err := d.Store.SetProgress(ctx, model.Progress{BookID: book.ID, Page: 2, PageName: "003.png"}); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Store.AddBookmark(ctx, model.Bookmark{BookID: book.ID, Page: 0, PageName: "001.png"}); err != nil {
		t.Fatal(err)
	}
	h := New(d)

	rec := doCoverUpload(t, h, book.ID)
	if rec.Code != http.StatusOK {
		t.Fatalf("upload status = %d; body=%s", rec.Code, rec.Body.String())
	}
	got := decodePages(t, rec.Body.Bytes())
	if got.Book.PageCount != 4 || len(got.Pages) != 4 {
		t.Fatalf("pages after cover = %+v", got)
	}
	if got.Pages[0].Name != "00.jpg" {
		t.Fatalf("first page = %q, want 00.jpg", got.Pages[0].Name)
	}
	if cover := d.Library.Snapshot().Books["A.zip"].Cover; cover != "00.jpg" {
		t.Fatalf("yaml cover = %q", cover)
	}
	progress, err := d.Store.GetProgress(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if progress.Page != 3 || progress.PageName != "003.png" {
		t.Fatalf("progress after cover = %+v", progress)
	}
	bookmarks, err := d.Store.ListBookmarks(ctx, book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(bookmarks) != 1 || bookmarks[0].Page != 1 || bookmarks[0].PageName != "001.png" {
		t.Fatalf("bookmarks after cover = %+v", bookmarks)
	}

	rec = doCoverUpload(t, h, book.ID)
	if rec.Code != http.StatusOK {
		t.Fatalf("second upload status = %d; body=%s", rec.Code, rec.Body.String())
	}
	got = decodePages(t, rec.Body.Bytes())
	if got.Pages[0].Name != "000.jpg" || got.Book.PageCount != 5 {
		t.Fatalf("pages after second cover = %+v", got)
	}
	if cover := d.Library.Snapshot().Books["A.zip"].Cover; cover != "000.jpg" {
		t.Fatalf("yaml cover after second upload = %q", cover)
	}

	rec = doRequest(t, h, http.MethodGet, "/api/books/"+itoa64(book.ID)+"/cover")
	if rec.Code != http.StatusOK {
		t.Fatalf("cover GET status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if contentType := rec.Header().Get("Content-Type"); contentType != "image/jpeg" {
		t.Fatalf("cover content type = %q", contentType)
	}
}

func TestNextCoverEntrySkipsOccupiedNames(t *testing.T) {
	pages := []model.Page{{Name: "00.jpg", RawName: "00.jpg"}, {Name: "000.jpg", RawName: "000.jpg"}}
	if got := nextCoverEntry(pages); got != "0000.jpg" {
		t.Fatalf("nextCoverEntry = %q", got)
	}
	if got := nextCoverEntry(nil, "00.jpg"); got != "000.jpg" {
		t.Fatalf("nextCoverEntry reserved = %q", got)
	}
}
